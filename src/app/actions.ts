"use server";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { finish } from "@/lib/flash";
import { withUser, type Tx } from "@/lib/db";
import { saveAttachment } from "@/lib/attachments";
import { FieldError, fieldOf, message, translate, WorkflowError } from "@/lib/errors";
import { currentUserId, requireMe } from "@/lib/session";
import { assertCan } from "@/lib/rbac";
import * as t from "@/lib/treasury";
import { ALL_COMPANIES } from "@/lib/company";
import { COMPANY_COOKIE, myCompanies } from "@/lib/company-scope";
import { statementReturnPath } from "@/lib/reconciliation";
import { canChangeSupplierStatus } from "@/lib/payee-screens";
import { protectIdNumber } from "@/lib/payees";
import { DESTINATION_LABEL, destinationOfKind, needsDestination, ONE_TIME_CLASSES, routeAllowed, type DestinationType } from "@/lib/destinations";
import { protectAccountNumber } from "@/lib/account-numbers";
import { assertNotDuplicate, type PayeeType } from "@/lib/bank-accounts";
import { isUuid } from "@/lib/admin";
import { notificationLink } from "@/lib/notification-text";
import { runWorkflow, type WorkflowAction } from "@/lib/workflow";
import { centsToPlain, parseCents, taxFields } from "@/lib/tax";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (f: FormData, k: string) => { const v = Number(str(f, k)); if (!Number.isFinite(v)) throw new FieldError(k, "Please check the numbers you entered.", 400); return v; };
const dbl = async <T,>(p: Promise<T>) => p.catch(translate);
/** Translates a database refusal like translate(), and names the form field it is about when its message matches one of `fields`. */
const translateFor = (fields: [RegExp, string][]) => (e: unknown): never => {
  try { return translate(e); } catch (t) {
    const hit = t instanceof WorkflowError && !(t instanceof FieldError) ? fields.find(([re]) => re.test(t.message)) : undefined;
    throw hit ? new FieldError(hit[1], (t as WorkflowError).message, (t as WorkflowError).status) : t;
  }
};
const CREDIT_FIELDS: [RegExp, string][] = [[/^Confirm the amount/, "amount"], [/return reference has already been recorded/, "reference"], [/enter a reason/, "reason"]];

/** Runs the action, then returns to `back` with a success or error message. */
/** `okLater`, when given, words the success message from what the action found (read after it ran). */
async function act(back: string, ok: string, fn: (uid: string) => Promise<unknown>, okLater?: () => string) {
  let err: string | null = null, field: string | undefined;
  try { await fn(await currentUserId()); } catch (e) { err = message(e); field = fieldOf(e); }
  revalidatePath("/", "layout");
  return finish(back, err ? { err, field } : { msg: okLater ? okLater() : ok });   // same page: no redirect (finding 8); otherwise as before
}

/** Wraps an action so the person's role is checked first (the database checks again; this gives a clear message and stops early). */
const guard = (perms: string[], fn: (uid: string) => Promise<unknown>) => async (uid: string) => { assertCan(await requireMe(), ...perms); return fn(uid); };
/** What each workflow step needs. Verify and authenticate are different permissions held by different roles. */
const WORKFLOW_PERMS: Record<WorkflowAction, string[]> = {
  submit: ["payment_request:create"], cancel: ["payment_request:create"],
  verify: ["payment_request:verify"], authorize: ["payment_request:authenticate"],
  return: ["payment_request:verify", "payment_request:authenticate"], reject: ["payment_request:verify", "payment_request:authenticate"],
  adjust: ["payment_request:verify", "payment_request:authenticate"],
};

export async function switchUser(f: FormData) {
  if (process.env.NODE_ENV === "production") return;
  (await cookies()).set("abig_dev_user", str(f, "user"), { httpOnly: true, sameSite: "lax", path: "/" });
  (await cookies()).delete("abig_session");
  redirect("/");
}

/** Chooses the company the lists follow. Only the person's own companies are accepted; everything else leaves the choice as it was. */
export async function setCompany(f: FormData) {
  const uid = await currentUserId(), value = str(f, "company"), jar = await cookies();
  if (value === ALL_COMPANIES) jar.delete(COMPANY_COOKIE);
  else if ((await myCompanies(uid)).some((c) => c.id === value)) jar.set(COMPANY_COOKIE, value, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" });
  else redirect(`/?err=${encodeURIComponent("You do not have access to that company.")}`);
  revalidatePath("/", "layout");
}

// ---------- Payment requests ----------
/** Submits a saved draft. If the submission is refused (not enough available balance, for example) the draft is kept. */
async function submitSaved(uid: string, id: string): Promise<string | null> {
  try { await dbl(withUser(uid, (tx) => tx.q("SELECT wf_submit($1)", [id]))); return null; } catch (e) { return message(e); }
}
/** Schedules a saved draft. If it is refused (a date after the first due date, for example) the draft is kept. Nothing is reserved until the date. */
async function scheduleSaved(uid: string, id: string, date: string): Promise<string | null> {
  try { await dbl(withUser(uid, (tx) => tx.q("SELECT wf_schedule($1,$2::date)", [id, date || null]))); return null; } catch (e) { return message(e); }
}
type SaveMode = "draft" | "submit" | "schedule";
const SUBMITTED_MSG = "Request submitted. The amount is now reserved on the debit account.";
const SCHEDULED_MSG = "Request scheduled. It is submitted automatically on its date, and the amount is reserved then. Nothing is reserved now.";
const notSubmittedMsg = (why: string, mode: SaveMode = "submit") => `Saved as a draft, but not ${mode === "schedule" ? "scheduled" : "submitted"}. ${why}`;
const savedMsg = (mode: SaveMode, draft: string) => (mode === "submit" ? SUBMITTED_MSG : mode === "schedule" ? SCHEDULED_MSG : draft);
/** After saving: submit now, schedule for the chosen date, or leave it as a draft. Returns the refusal, if any. */
const afterSave = (uid: string, id: string, mode: SaveMode, f: FormData) =>
  mode === "submit" ? submitSaved(uid, id) : mode === "schedule" ? scheduleSaved(uid, id, str(f, "scheduled_for")) : Promise.resolve(null);

/**
 * Where a request pays to: what the creator chose on the form, if it is one of this payee's current details and the method can reach it. Never anything else, and nothing is
 * chosen for them: without a choice the draft is saved without one, and submitting it explains what is missing. The database checks all of it again.
 */
async function chosenDestination(tx: Tx, payee: "SUPPLIER" | "PERSON", payeeId: string, method: string, chosen: string): Promise<string | null> {
  if (!needsDestination(method) || !chosen) return null;
  const row = !UUID_RE.test(chosen) ? undefined : (await tx.q<{ kind: string }>(payee === "SUPPLIER"
    ? "SELECT kind FROM supplier_bank_details WHERE id = $1 AND supplier_id = $2 AND is_current AND is_active"
    : "SELECT kind FROM person_payment_details WHERE id = $1 AND person_id = $2 AND is_current AND is_active", [chosen, payeeId]))[0];
  if (!row) throw new WorkflowError(422, "Choose one of this payee's active bank accounts or current payment details. The one chosen is not this payee's, is inactive, or was corrected since.");
  if (!routeAllowed(method, destinationOfKind(row.kind))) throw new WorkflowError(422, "A bank transfer cannot go to a Telebirr mobile number. Pay it from a Telebirr wallet, or choose another destination.");
  return chosen;
}
/**
 * A one-time payee's details from the form, and the kind of destination chosen. The full account number is encrypted here; an empty one means none (or, on an edit, keep the
 * current one). A short code is read as typed: the database refuses any space in it.
 */
const oneTimeFields = (f: FormData, method: string) => {
  const name = str(f, "ot_name"), number = str(f, "ot_account_number"), cls = str(f, "ot_class"), type = needsDestination(method) ? str(f, "ot_type") || null : null;
  if (!name) throw new WorkflowError(422, "Enter the payee's name.");
  if (!(cls in ONE_TIME_CLASSES)) throw new WorkflowError(422, "Choose whether the payee is a business or an individual.");
  if (type && !(type in DESTINATION_LABEL)) throw new WorkflowError(422, "Choose where the payment goes.");
  if (type && !routeAllowed(method, type as DestinationType)) throw new WorkflowError(422, "A bank transfer cannot go to a Telebirr mobile number. Pay it from a Telebirr wallet, or choose another destination.");
  const n = number ? protectAccountNumber(number) : null;
  return { type, args: [name, str(f, "ot_phone") || null, str(f, "ot_bank") || null, n?.last4 ?? null, n?.enc ?? null, cls, str(f, "ot_branch_en") || null, str(f, "ot_branch_am") || null, str(f, "ot_mobile") || null, String(f.get("ot_short_code") ?? "") || null] };
};

/**
 * The amount and tax inputs and the installments of a request form, as exact strings: no floating point. The database calculates the VAT,
 * gross, withholding and net from the inputs and the current settings. With one installment its amount is the calculated net payment.
 */
function amountFields(f: FormData) {
  const t = taxFields(f);
  if (!t.enteredRaw) throw new WorkflowError(422, "Enter the amount.");
  if (t.entered === null) throw new WorkflowError(422, "Enter the amount as a number with at most two decimal places.");
  if (!t.vatRateId || !UUID_RE.test(t.vatRateId)) throw new WorkflowError(422, "Choose a VAT rate.");
  const dues = f.getAll("due").map(String), amts = f.getAll("amt").map(String);
  const rows = dues.map((d, i) => ({ d: d.trim(), raw: (amts[i] ?? "").trim() })).filter((x) => x.d);
  const inst = rows.map((x) => {
    const c = parseCents(x.raw);
    if (rows.length > 1 && (c === null || c <= 0n)) throw new WorkflowError(422, "Enter an amount for each installment, with at most two decimal places.");
    return { d: x.d, a: c === null ? null : centsToPlain(c) };
  });
  return { t, inst };
}
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Writes the installments after the request row, so a single installment takes the net the database calculated. */
async function writeInstallments(tx: Tx, id: string, inst: { d: string; a: string | null }[]) {
  const net = (await tx.q<{ n: string }>("SELECT total_amount::text AS n FROM payment_requests WHERE id = $1", [id]))[0].n;
  for (const [i, x] of inst.entries()) await tx.q("INSERT INTO payment_installments (request_id, seq, due_date, amount) VALUES ($1,$2,$3::date,$4::numeric)", [id, i + 1, x.d, inst.length === 1 ? net : x.a]);
}

// Saving and submitting are separate actions, one per button: once React has loaded, a form post does not say which button was pressed.
export async function createRequest(f: FormData) { return saveNewRequest(f, "draft"); }
export async function createAndSubmitRequest(f: FormData) { return saveNewRequest(f, "submit"); }
export async function createAndScheduleRequest(f: FormData) { return saveNewRequest(f, "schedule"); }
async function saveNewRequest(f: FormData, mode: SaveMode) {
  const uid = await currentUserId();
  let id: string | null = null; let err: string | null = null; let notSubmitted: string | null = null; let field: string | undefined;
  try {
    assertCan(await requireMe(), "payment_request:create");
    // A one-time payee is entered on the request: no supplier or person record is created for it.
    const oneTime = str(f, "payee_mode") === "one_time";
    const [companyId, payeeType, payeeId] = oneTime ? [str(f, "ot_company"), "ONE_TIME", ""] : str(f, "target").split("|");
    const person = payeeType === "PERSON", method = str(f, "payment_method") || "TRANSFER";
    const ot = oneTime ? oneTimeFields(f, method) : null;
    const { t, inst } = amountFields(f);
    const file = f.get("invoice");
    id = await dbl(withUser(uid, async (tx) => {
      const otId = ot ? (await tx.q<{ id: string }>("SELECT one_time_payee_create($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) AS id", [companyId, ...ot.args]))[0].id : null;
      const details = ot ? null : await chosenDestination(tx, person ? "PERSON" : "SUPPLIER", payeeId, method, str(f, "destination"));
      const supplier = !ot && !person;
      // total_amount is a placeholder: the database's tax trigger replaces it with the calculated net payment.
      const rid = (await tx.q<{ id: string }>(
        `INSERT INTO payment_requests (debtor_company_id, payee_type, supplier_id, person_payee_id, one_time_payee_id, supplier_bank_detail_id, person_payment_detail_id, debit_account_id, created_by, invoice_ref, invoice_date, description, priority, total_amount, payment_method,
                                       amount_input_mode, entered_amount, vat_rate_id, withholding_applied, destination_type)
         VALUES ($1,$2::payee_type,$3,$4,$15,$5,$6,$7,$8,$9,$10::date,$11,$12,$13::numeric,$14::payment_method,$16,$13::numeric,$17,$18,$19::destination_type) RETURNING id`,
        [companyId, ot ? "ONE_TIME" : person ? "PERSON" : "SUPPLIER", supplier ? payeeId : null, person ? payeeId : null, supplier ? details : null, person ? details : null, str(f, "account") || null, uid, str(f, "invoice_ref") || null, str(f, "invoice_date") || null, str(f, "description") || null, str(f, "priority") || "NORMAL", t.entered, method, otId,
         t.mode, t.vatRateId, t.withholding, ot?.type ?? null]))[0].id;
      await writeInstallments(tx, rid, inst);
      if (file instanceof File && file.size > 0) await saveAttachment(tx, uid, rid, file, "INVOICE");
      return rid;
    }));
    // Saved first, submitted (or scheduled) second: a refusal (for example, not enough available balance) must not throw the draft away.
    if (id) notSubmitted = await afterSave(uid, id, mode, f);
  } catch (e) { err = message(e); field = fieldOf(e); }
  revalidatePath("/", "layout");
  // A refusal stays on the form, which keeps what was typed and shows the message there (or, without the Form, on the page as before).
  if (err || !id) return finish("/requests/new", { err: err ?? "Something went wrong.", field });
  if (notSubmitted) redirect(`/requests/${id}?err=${encodeURIComponent(notSubmittedMsg(notSubmitted, mode))}`);
  redirect(`/requests/${id}?msg=${encodeURIComponent(savedMsg(mode, "Draft saved."))}`);
}

export async function workflowAction(f: FormData) {
  const id = str(f, "id"), action = str(f, "action") as WorkflowAction;
  const labels: Record<string, string> = { submit: "Submitted. The amount is now reserved on the debit account.", verify: "Verified. It now waits for an Owner to authenticate it.", authorize: "Authenticated. The amount was debited from the bank account and the reserved funds were released.", return: "Returned to its creator. The reserved funds were released.", reject: "Rejected. The reserved funds were released.", cancel: "Cancelled. The reserved funds were released." };
  // Actions taken from the Approvals queue go back to the queue; from a request page they stay on the request.
  return act(f.get("back") === "approvals" ? "/approvals" : `/requests/${id}`, labels[action] ?? "Done.", guard(WORKFLOW_PERMS[action] ?? ["payment_request:view"], (uid) => runWorkflow(uid, id, action, { version: Number(str(f, "version")), reason: str(f, "reason") })));
}

export async function adjustRequest(f: FormData) {
  const id = str(f, "id");
  return act(`/requests/${id}`, "Adjustment saved. Anything that needs a new review has been sent back.", guard(["payment_request:verify", "payment_request:authenticate"], (uid) => {
    const changes: Record<string, unknown> = {};
    for (const k of ["priority", "invoice_ref", "description"]) if (str(f, k) !== str(f, "orig_" + k)) changes[k] = str(f, k);
    if (str(f, "taxed") === "1") {
      // A request with a tax breakdown: the reviewer changes its inputs and the database recalculates the figures with the request's own snapshot.
      const entered = parseCents(str(f, "entered_amount"));
      if (entered === null || entered <= 0n) throw new WorkflowError(422, "Enter the amount as a number above zero with at most two decimal places.");
      if (entered !== parseCents(str(f, "orig_entered_amount"))) changes.entered_amount = centsToPlain(entered);
      if (str(f, "vat_rate_id") && str(f, "vat_rate_id") !== str(f, "orig_vat_rate_id")) changes.vat_rate_id = str(f, "vat_rate_id");
      const wht = f.get("withholding_applied") === "on";
      if (wht !== (str(f, "orig_withholding_applied") === "true")) changes.withholding_applied = wht;
    } else if (num(f, "total_amount") !== num(f, "orig_total_amount")) changes.total_amount = num(f, "total_amount");
    const seqs = f.getAll("seq").map(String), amts = f.getAll("i_amount").map(String), dues = f.getAll("i_due").map(String), oa = f.getAll("o_amount").map(String), od = f.getAll("o_due").map(String);
    const insts = seqs.flatMap((s, i) => {
      const c: Record<string, unknown> = { seq: Number(s) }; const a = parseCents(amts[i]);
      if (a === null) throw new WorkflowError(422, "Enter each installment amount with at most two decimal places.");
      if (a !== parseCents(oa[i])) c.amount = centsToPlain(a); if (dues[i] !== od[i]) c.due_date = dues[i];
      return Object.keys(c).length > 1 ? [c] : [];
    });
    if (insts.length) changes.installments = insts;
    return runWorkflow(uid, id, "adjust", { version: Number(str(f, "version")), reason: str(f, "reason"), changes });
  }));
}

// ---------- Treasury ----------
// ---------- Accounts ----------
export async function setDepositAlert(f: FormData) {
  return act("/accounts", "Account policy saved.", guard(["bank_account:manage"], (uid) => dbl(withUser(uid, (tx) => tx.q("SELECT set_large_deposit_threshold($1,$2)", [str(f, "account"), num(f, "threshold")])))));
}

// ---------- Weekly treasury ----------
const ids = (f: FormData, k: string) => f.getAll(k).map(String);
export async function recordFigure(f: FormData) {
  const accountId = str(f, "account"), opening = str(f, "opening") === "1";
  return act(`/treasury/${accountId}`, opening ? "Opening balance recorded." : "Balance check recorded.", guard(["bank_balance:update"], (uid) =>
    t.recordFigure(uid, { accountId, figure: num(f, "figure"), processed: ids(f, "processed"), shown: ids(f, "shown"), versions: f.getAll("shown_version").length === ids(f, "shown").length ? f.getAll("shown_version").map((x) => Number(x)) : null, reason: str(f, "stopped_reason"), opening })));
}
export async function undoTick(f: FormData) {
  return act(`/treasury/${str(f, "account")}`, "Tick undone. The next balance check will ask about this payment again.", guard(["bank_balance:update"], (uid) => t.undoProcessedTick(uid, { requestId: str(f, "id"), reason: str(f, "reason") })));
}
export async function startReconciliation(f: FormData) {
  const accountId = str(f, "account");
  return act(statementReturnPath(accountId, str(f, "return_week")), "Statement figures saved.", guard(["reconciliation:prepare"], (uid) => t.startReconciliation(uid, { accountId, week: str(f, "week"), closing: num(f, "closing"), deposits: num(f, "deposits") })));
}
const week = (f: FormData) => `/treasury/week/${str(f, "week")}`;
export async function matchPayment(f: FormData) {
  return act(week(f), "Payment matched. It becomes Paid when the week is locked.", guard(["reconciliation:prepare"], (uid) => t.matchPayment(uid, { week: str(f, "week"), requestId: str(f, "id"), date: str(f, "date"), reference: str(f, "reference") })));
}
export async function addReconciliationLine(f: FormData) {
  return act(week(f), "Line added.", guard(["reconciliation:prepare"], (uid) => t.addReconciliationLine(uid, { week: str(f, "week"), kind: str(f, "kind"), amount: num(f, "amount"), reason: str(f, "reason"), date: str(f, "date") || null, reference: str(f, "reference"), known: str(f, "known") === "on" })));
}
export async function removeReconciliationLine(f: FormData) {
  return act(week(f), "Removed.", guard(["reconciliation:prepare"], (uid) => t.removeReconciliationLine(uid, { line: str(f, "line"), reason: str(f, "reason") })));
}
export async function submitReconciliation(f: FormData) {
  const reasons = Object.fromEntries(ids(f, "carry").map((id) => [id, str(f, `reason_${id}`)]));
  return act(week(f), "Sent to the Finance Manager for review.", guard(["reconciliation:prepare"], (uid) => t.submitReconciliation(uid, { week: str(f, "week"), revision: num(f, "revision"), reasons, explanation: str(f, "explanation") })));
}
export async function returnReconciliation(f: FormData) {
  return act(week(f), "Returned to the Accountant.", guard(["reconciliation:lock"], (uid) => t.returnReconciliation(uid, { week: str(f, "week"), reason: str(f, "reason") })));
}
export async function lockWeek(f: FormData) {
  return act(week(f), "Week locked. Matched payments are now Paid.", guard(["reconciliation:lock"], (uid) => t.lockWeek(uid, { week: str(f, "week"), revision: num(f, "revision") })));
}

/**
 * Reverses an unsent debit or records funds returned on a paid payment. The database decides who may (payment_request:reverse through a role
 * in the paying company) and checks the amount, reason, state and version. A refusal for lack of that permission is written to the security
 * log afterwards, in its own transaction, because the refused one is rolled back.
 */
export async function creditPayment(f: FormData) {
  const id = str(f, "id");
  const kind = str(f, "kind");
  return act(`/requests/${id}`, kind === "DEBIT_REVERSAL" ? "Debit reversed." : "Returned funds recorded.", async (uid) => {
    if (!isUuid(id)) throw new WorkflowError(404, "Payment request not found.");
    try {
      await withUser(uid, (tx) => tx.q(
        "SELECT wf_credit_payment($1,$2,$3,$4,$5,$6,$7,$8)",
        [id, num(f, "version"), kind, str(f, "amount") || null, str(f, "date") || null,
          str(f, "reference"), str(f, "reason"), str(f, "in_balance") === "on"]));
    } catch (e) {
      if ((e as { code?: string }).code === "42501") await withUser(uid, (tx) => tx.q("SELECT log_payment_reversal_denied($1,$2)", [id, kind])).catch(() => undefined);
      translateFor(CREDIT_FIELDS)(e);
    }
  });
}

/**
 * An Accountant asks for a debit reversal or for returned funds to be recorded. Nothing moves until someone else approves it: the database checks the
 * permission (payment_credit:request in the paying company), the payment, the amount and that no other request is waiting.
 */
export async function requestCredit(f: FormData) {
  const id = str(f, "id"), kind = str(f, "kind");
  return act(`/requests/${id}`, "Request sent. A Finance Manager or Owner other than you approves or rejects it; nothing moves until then.", async (uid) => {
    if (!isUuid(id)) throw new WorkflowError(404, "Payment request not found.");
    await withUser(uid, (tx) => tx.q("SELECT request_payment_credit($1,$2,$3,$4,$5,$6,$7,$8)",
      [id, num(f, "version"), kind, str(f, "amount") || null, str(f, "date") || null, str(f, "reference") || null, str(f, "reason"), kind === "FUNDS_RETURNED" ? str(f, "in_balance") === "on" : null]))
      .catch(translateFor([...CREDIT_FIELDS, [/already waiting for approval/, "reason"]]));
  });
}
/** A Finance Manager or Owner approves (the credit is made now, with every check made again) or rejects (with a reason) a request they did not make. */
export async function decideCredit(f: FormData) {
  const id = str(f, "id"), credit = str(f, "credit"), approve = str(f, "decision") === "approve";
  const back = f.get("back") === "approvals" ? "/approvals" : `/requests/${id}`;
  return act(back, approve ? "Approved. The payment was credited and the requester told." : "Request rejected. Nothing was credited; the requester was told.", async (uid) => {
    if (!isUuid(credit)) throw new WorkflowError(404, "Request not found.");
    await withUser(uid, (tx) => tx.q("SELECT decide_payment_credit($1,$2,$3)", [credit, approve, str(f, "reason") || null]))
      .catch(translateFor([...CREDIT_FIELDS, [/rejected \(3 to 1000/, "reason"]]));
  });
}

export async function recordExecution(f: FormData) {
  const id = str(f, "id");
  return act(`/requests/${id}`, "Payment details saved.", guard(["payment_request:create"], (uid) => t.recordExecution(uid, { requestId: id, chequeNo: str(f, "cheque_no"), bankReference: str(f, "bank_reference") })));
}

// ---------- Suppliers ----------
export async function addSupplier(f: FormData) {
  return act("/suppliers", "Supplier added. Cash and cheque requests can be made now. For transfers and Telebirr, add payment details.", guard(["supplier:manage"], (uid) => dbl(withUser(uid, async (tx) => {
    // Bank details and phone are optional. An empty phone is stored as none; one that is entered is checked and normalised by the database.
    const sid = (await tx.q<{ id: string }>("INSERT INTO suppliers (legal_name, tin, phone, created_by) VALUES ($1,$2,$3,$4) RETURNING id", [str(f, "name"), str(f, "tin").trim() || null, str(f, "phone") || null, uid]))[0].id;
    if (str(f, "company")) await tx.q("INSERT INTO company_suppliers (company_id, supplier_id, created_by) VALUES ($1,$2,$3)", [str(f, "company"), sid, uid]);
  }))));
}
export async function linkSupplier(f: FormData) {
  return act("/suppliers", "Supplier linked to the company.", guard(["supplier:manage"], (uid) => dbl(withUser(uid, (tx) => tx.q("INSERT INTO company_suppliers (company_id, supplier_id, created_by) VALUES ($1,$2,$3)", [str(f, "company"), str(f, "supplier"), uid])))));
}
/** What a detail form posts, checked and encrypted. Only the fields of the kind chosen are read. */
function detailFields(f: FormData) {
  const kind = str(f, "kind") || "BANK", n = kind === "BANK" ? protectAccountNumber(str(f, "account_number")) : null;
  return { kind, bank: kind === "BANK" ? str(f, "bank") : null, last4: n?.last4 ?? null, enc: n?.enc ?? null, branchEn: kind === "BANK" ? str(f, "branch_en") || null : null, branchAm: kind === "BANK" ? str(f, "branch_am") || null : null,
    // Read as typed: the database refuses any space in a short code instead of quietly removing it.
    code: kind === "TELEBIRR_SHORT_CODE" ? String(f.get("short_code") ?? "") : null, phone: kind === "TELEBIRR" || kind === "TELEBIRR_MOBILE" ? str(f, "phone") : null };
}
/** Bank accounts have their own form (with the account holder and the bank from the registry, decisions 2 and 3); this one is for Telebirr details. */
const BANK_ELSEWHERE = "Bank accounts are added under Bank accounts, with the account holder. This form is for Telebirr details.";
const DETAILS_ENTERED = "New payment details entered. They are the current ones now.", SHARED_NOTE = " Note: this number is already recorded for another payee or account. Check it before paying.";
export async function addBankDetail(f: FormData) {
  let shared = false;
  return act("/suppliers", "", guard(["supplier:manage"], (uid) => dbl(withUser(uid, async (tx) => {
    const d = detailFields(f);
    if (d.kind === "BANK") throw new WorkflowError(422, BANK_ELSEWHERE);
    const id = (await tx.q<{ id: string }>("SELECT supplier_destination_add($1,$2,$3,$4,$5,$6,$7,$8,$9) AS id", [str(f, "supplier"), d.kind, d.bank, d.last4, d.enc, d.branchEn, d.branchAm, d.code, d.phone]))[0].id;
    shared = (await tx.q<{ s: boolean | null }>("SELECT supplier_detail_shared($1) AS s", [id]))[0]?.s === true;
  }))), () => DETAILS_ENTERED + (shared ? SHARED_NOTE : ""));
}
/** A bank's name in Amharic, shared by every company. Accountants and administrators; the database checks and records the old and the new name. */
export async function setBankAmharicName(f: FormData) {
  return act("/suppliers", "Amharic bank name saved.", (uid) => dbl(withUser(uid, (tx) => tx.q("SELECT bank_set_amharic_name($1,$2)", [str(f, "bank"), str(f, "name_am")]))));
}
/** Takes a version of a supplier's bank details out of use. Nothing on any request changes; the database checks who may and records why. */
export async function deactivateBankDetail(f: FormData) {
  return act("/suppliers", "Bank details deactivated. Requests that use them were left as they were and cannot go on to payment until active details are chosen.",
    guard(["supplier:manage", "payment_request:verify"], (uid) => dbl(withUser(uid, (tx) => tx.q("SELECT supplier_bank_detail_deactivate($1,$2)", [str(f, "id"), str(f, "reason")])))));
}
/** Puts deactivated bank details back in use, with the status they had. A Finance Manager only, never the person who entered them. */
export async function reactivateBankDetail(f: FormData) {
  return act("/suppliers", "Bank details reactivated.",
    guard(["payment_request:verify"], (uid) => dbl(withUser(uid, (tx) => tx.q("SELECT supplier_bank_detail_reactivate($1,$2)", [str(f, "id"), str(f, "note")])))));
}

// ---------- Vendor bank accounts (ABIG-PMS Phase 3) ----------
// A supplier or a person may have several bank accounts. Adding one starts an account; correcting one adds a version of it (requests on the version before are held
// for review, as when details changed); deactivating and reactivating apply to the whole account. The database checks who may and keeps every version and its audit.
const PAYEE_PAGE: Record<PayeeType, string> = { SUPPLIER: "/suppliers", PERSON: "/payees" };
const payeeType = (f: FormData): PayeeType => (str(f, "payee_type") === "PERSON" ? "PERSON" : "SUPPLIER");
const accountFn = (type: PayeeType, what: string) => `${type === "SUPPLIER" ? "supplier" : "person"}_bank_account_${what}`;
/** The account form, checked and encrypted. The number may be left empty on a correction (the current version's is kept). */
function accountFields(f: FormData, numberRequired: boolean) {
  const raw = str(f, "account_number"), n = raw || numberRequired ? protectAccountNumber(raw) : null, bank = str(f, "bank_id");
  if (!isUuid(bank)) throw new WorkflowError(422, "Choose the bank from the list.");
  return { raw, bank, holder: str(f, "holder"), branchEn: str(f, "branch_en") || null, branchAm: str(f, "branch_am") || null, last4: n?.last4 ?? null, enc: n?.enc ?? null };
}
/** The payee an account belongs to, as the database records it (never what the form says). */
async function accountPayee(tx: Tx, type: PayeeType, account: string): Promise<string> {
  if (!isUuid(account)) throw new WorkflowError(400, "Open the bank account again.");
  const r = await tx.q<{ p: string }>(type === "SUPPLIER" ? "SELECT supplier_id AS p FROM supplier_bank_details WHERE account_id = $1 LIMIT 1" : "SELECT person_id AS p FROM person_payment_details WHERE account_id = $1 LIMIT 1", [account]);
  if (!r[0]) throw new WorkflowError(404, "bank account not found");
  return r[0].p;
}
const manage = (type: PayeeType) => (type === "SUPPLIER" ? "supplier:manage" : "payee:manage");
export async function addBankAccount(f: FormData) {
  const type = payeeType(f);
  return act(PAYEE_PAGE[type], "Bank account added. It can be used for payments at once.", guard([manage(type)], (uid) => dbl(withUser(uid, async (tx) => {
    const a = accountFields(f, true), payee = str(f, "payee");
    if (!isUuid(payee)) throw new WorkflowError(400, "Open the payee again.");
    await assertNotDuplicate(tx, type, payee, a.raw);
    await tx.q(`SELECT ${accountFn(type, "add")}($1,$2,$3,$4,$5,$6,$7)`, [payee, a.bank, a.branchEn, a.branchAm, a.holder, a.last4, a.enc]);
  }))));
}
export async function correctBankAccount(f: FormData) {
  const type = payeeType(f);
  return act(PAYEE_PAGE[type], "Bank account corrected: the new version is the current one. Requests that name the earlier version are held until they are reviewed, as when payment details change.",
    guard([manage(type)], (uid) => dbl(withUser(uid, async (tx) => {
      const account = str(f, "account"), a = accountFields(f, false), payee = await accountPayee(tx, type, account);
      if (a.raw) await assertNotDuplicate(tx, type, payee, a.raw, account);
      await tx.q(`SELECT ${accountFn(type, "correct")}($1,$2,$3,$4,$5,$6,$7)`, [account, a.bank, a.branchEn, a.branchAm, a.holder, a.last4, a.enc]);
    }))));
}
export async function deactivateBankAccount(f: FormData) {
  const type = payeeType(f);
  return act(PAYEE_PAGE[type], "Bank account deactivated. Requests that use it were left as they were and cannot go on to payment until active details are chosen.",
    guard([manage(type), "payment_request:verify"], (uid) => dbl(withUser(uid, async (tx) => {
      await accountPayee(tx, type, str(f, "account"));
      await tx.q(`SELECT ${accountFn(type, "deactivate")}($1,$2)`, [str(f, "account"), str(f, "reason")]);
    }))));
}
export async function reactivateBankAccount(f: FormData) {
  const type = payeeType(f);
  return act(PAYEE_PAGE[type], "Bank account reactivated.", guard(["payment_request:verify"], (uid) => dbl(withUser(uid, async (tx) => {
    await accountPayee(tx, type, str(f, "account"));
    await tx.q(`SELECT ${accountFn(type, "reactivate")}($1,$2)`, [str(f, "account"), str(f, "note")]);
  }))));
}

// ---------- Where a request pays to ----------
/**
 * An Accountant changes where a request in progress pays to. Reserved or verified: it goes back to verification, the reservation stays. Authorized (already debited): only if its
 * details can no longer be used; it is held until two other people verified and authorized it again. Scheduled: it stays scheduled, with its date. The database decides all of it.
 */
export async function changeDestination(f: FormData) {
  const id = str(f, "id");
  let state = "";
  return act(`/requests/${id}`, "", guard(["payment_request:update"], async (uid) => {
    if (!UUID_RE.test(id)) throw new WorkflowError(404, "Request not found.");
    if (!UUID_RE.test(str(f, "detail"))) throw new WorkflowError(422, "Choose where the payment goes.");
    await dbl(withUser(uid, async (tx) => {
      state = (await tx.q<{ s: string }>("SELECT workflow_state::text AS s FROM payment_requests WHERE id = $1", [id]))[0]?.s ?? "";
      await tx.q("SELECT wf_change_destination($1,$2,$3,$4)", [id, Number(str(f, "version")), str(f, "detail"), str(f, "reason")]);
    }));
  }), () => state === "AUTHENTICATED" ? "Destination changed. The payment is held until someone else verifies it and an Owner authorizes it again." : state === "SCHEDULED" ? "Destination changed. It is still scheduled for the same date." : "Destination changed. The request goes back to verification; its funds stay reserved.");
}
/** A Finance Manager confirms details that are no longer the payee's current ones. It is the request's verification; its authorization follows. Deactivated details cannot be confirmed. */
export async function confirmDestination(f: FormData) {
  const id = str(f, "id");
  return act(`/requests/${id}`, "The earlier payment details are confirmed. An Owner must now authorize.", guard(["payment_request:verify"], (uid) => dbl(withUser(uid, (tx) => tx.q("SELECT wf_confirm_destination($1,$2)", [id, Number(str(f, "version"))])))));
}
/**
 * The details entered for a one-time payee were wrong: the right ones are recorded as a new entry that replaces them (the earlier one stays), and the request is moved to it, in one
 * transaction. A change of kind alone moves the request without a new entry. The database decides who, when and what happens to the request.
 */
export async function correctOneTime(f: FormData) {
  const id = str(f, "id");
  let state = "";
  return act(`/requests/${id}`, "", guard(["payment_request:update"], async (uid) => {
    if (!UUID_RE.test(id)) throw new WorkflowError(404, "Request not found.");
    await dbl(withUser(uid, async (tx) => {
      const r = (await tx.q<{ s: string; m: string }>("SELECT workflow_state::text AS s, payment_method::text AS m FROM payment_requests WHERE id = $1", [id]))[0];
      if (!r) throw new WorkflowError(404, "Request not found.");
      state = r.s;
      const ot = oneTimeFields(f, r.m), version = Number(str(f, "version")), reason = str(f, "reason");
      if (!ot.type) throw new WorkflowError(422, "Choose where the payment goes.");
      const now = (await tx.q<{ id: string }>("SELECT one_time_payee_correct($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) AS id", [id, version, ...ot.args, reason]))[0].id;
      await tx.q("SELECT wf_change_destination($1,$2,$3,$4,$5::destination_type)", [id, version, now, reason, ot.type]);
    }));
  }), () => state === "AUTHENTICATED" ? "Corrected. The payment is held until someone else verifies it and an Owner authorizes it again." : state === "SCHEDULED" ? "Corrected. It is still scheduled for the same date." : "Corrected. The request goes back to verification; its funds stay reserved.");
}
export async function reverifyDestination(f: FormData) {
  const id = str(f, "id");
  return act(`/requests/${id}`, "New payment details verified. An Owner must now authorize them.", guard(["payment_request:verify"], (uid) => dbl(withUser(uid, (tx) => tx.q("SELECT wf_reverify_destination($1,$2)", [id, Number(str(f, "version"))])))));
}
export async function reauthorizeDestination(f: FormData) {
  const id = str(f, "id");
  return act(`/requests/${id}`, "Payment details authorized again. The payment can be sent to them.", guard(["payment_request:authenticate"], (uid) => dbl(withUser(uid, (tx) => tx.q("SELECT wf_reauthorize_destination($1,$2)", [id, Number(str(f, "version"))])))));
}

// ---------- Editing a draft ----------
export async function saveDraft(f: FormData) { return saveExistingDraft(f, "draft"); }
export async function saveAndSubmitDraft(f: FormData) { return saveExistingDraft(f, "submit"); }
export async function saveAndScheduleDraft(f: FormData) { return saveExistingDraft(f, "schedule"); }

/** Writes the edit form onto a draft the caller created, in the caller's transaction. Row-level security allows only the creator's own drafts. */
async function applyDraftEdits(tx: Tx, uid: string, f: FormData, id: string) {
  const { t, inst } = amountFields(f);
  const file = f.get("invoice");
  const cur = (await tx.q<{ debtor_company_id: string; payee_type: string; person_payee_id: string | null }>("SELECT debtor_company_id, payee_type::text AS payee_type, person_payee_id FROM payment_requests WHERE id = $1", [id]))[0];
  if (!cur) throw new WorkflowError(404, "Request not found.");
  const person = cur.payee_type === "PERSON", oneTime = cur.payee_type === "ONE_TIME", method = str(f, "payment_method") || "TRANSFER";
  const supplierId = person || oneTime ? null : str(f, "supplier");
  // A one-time payee is corrected by pointing the draft at newly entered details; the earlier ones stay on record and the change is audited.
  const ot = oneTime ? oneTimeFields(f, method) : null;
  if (ot) await tx.q("SELECT one_time_payee_revise($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)", [id, ...ot.args]);
  const details = oneTime ? null : await chosenDestination(tx, person ? "PERSON" : "SUPPLIER", person ? cur.person_payee_id! : supplierId!, method, str(f, "destination"));
  // Saving a draft takes a fresh snapshot of the current tax settings (app.tax_refresh); the trigger recalculates and sets the net total.
  await tx.q("SELECT set_config('app.tax_refresh', 'on', true)");
  const n = await tx.q("UPDATE payment_requests SET supplier_id = $2, supplier_bank_detail_id = $3, person_payment_detail_id = $11, invoice_ref = $4, invoice_date = $5::date, description = $6, priority = $7, debit_account_id = $9, payment_method = $10::payment_method, amount_input_mode = $12, entered_amount = $8::numeric, vat_rate_id = $13, withholding_applied = $14, destination_type = $15::destination_type WHERE id = $1 RETURNING id",
    [id, supplierId, person || oneTime ? null : details, str(f, "invoice_ref") || null, str(f, "invoice_date") || null, str(f, "description") || null, str(f, "priority") || "NORMAL", t.entered, str(f, "account") || null, method, person ? details : null, t.mode, t.vatRateId, t.withholding, ot ? ot.type : null]);
  await tx.q("SELECT set_config('app.tax_refresh', 'off', true)");
  if (!n.length) throw new WorkflowError(403, "This request can no longer be edited by you.");
  await tx.q("DELETE FROM payment_installments WHERE request_id = $1", [id]);
  await writeInstallments(tx, id, inst);
  if (file instanceof File && file.size > 0) {
    const old = (await tx.q<{ id: string }>("SELECT a.id FROM attachments a WHERE a.request_id = $1 AND a.kind = 'INVOICE' AND NOT EXISTS (SELECT 1 FROM attachments b WHERE b.supersedes_id = a.id) ORDER BY a.uploaded_at DESC LIMIT 1", [id]))[0];
    await saveAttachment(tx, uid, id, file, "INVOICE", old?.id);
  }
}

async function saveExistingDraft(f: FormData, mode: SaveMode) {
  const id = str(f, "id"); const uid = await currentUserId(); let err: string | null = null; let notSubmitted: string | null = null; let field: string | undefined;
  try {
    assertCan(await requireMe(), "payment_request:create");
    await dbl(withUser(uid, (tx) => applyDraftEdits(tx, uid, f, id)));
    notSubmitted = await afterSave(uid, id, mode, f);
  } catch (e) { err = message(e); field = fieldOf(e); }
  revalidatePath("/", "layout");
  if (err) return finish(`/requests/${id}/edit`, { err, field });
  if (notSubmitted) redirect(`/requests/${id}?err=${encodeURIComponent(notSubmittedMsg(notSubmitted, mode))}`);
  redirect(`/requests/${id}?msg=${encodeURIComponent(savedMsg(mode, "Changes saved."))}`);
}

/**
 * Changes a Scheduled request: back to a draft, edited, and scheduled again, in one transaction. If anything is refused (a date after the first due
 * date, a supplier no longer verified...) nothing changes and it stays Scheduled as it was. The database records the details before and after.
 */
export async function saveScheduledChanges(f: FormData) {
  const id = str(f, "id"); const uid = await currentUserId(); let err: string | null = null; let field: string | undefined;
  try {
    assertCan(await requireMe(), "payment_request:create");
    await dbl(withUser(uid, async (tx) => {
      await tx.q("SELECT wf_unschedule($1,$2)", [id, Number(str(f, "version"))]);
      await applyDraftEdits(tx, uid, f, id);
      await tx.q("SELECT wf_schedule($1,$2::date)", [id, str(f, "scheduled_for") || null]);
    }));
  } catch (e) { err = message(e); field = fieldOf(e); }
  revalidatePath("/", "layout");
  if (err) return finish(`/requests/${id}/edit`, { err, field });
  redirect(`/requests/${id}?msg=${encodeURIComponent("Changes saved. It is still scheduled, and is submitted automatically on its date.")}`);
}

// ---------- People who are paid ----------
const PERSON_MSG = "Person added. Cash and cheque can be used now. Transfer and Telebirr need payment details.";
export async function addPerson(f: FormData) {
  const company = str(f, "company");
  return act(str(f, "back") === "request" ? "/requests/new" : "/payees", PERSON_MSG, guard(["payee:manage"], (uid) => dbl(withUser(uid, (tx) => {
    const id = protectIdNumber(str(f, "id_number"), company);
    return tx.q("SELECT person_payee_create($1,$2,$3,$4,$5,$6,$7::payment_method)", [company, str(f, "name"), str(f, "phone"), id.enc, id.last4, id.hash, str(f, "preferred") || "TRANSFER"]);
  }))));
}
export async function updatePerson(f: FormData) {
  const company = str(f, "company");
  return act("/payees", "Person updated.", guard(["payee:manage"], (uid) => dbl(withUser(uid, (tx) => {
    const id = str(f, "id_number") ? protectIdNumber(str(f, "id_number"), company) : null;
    return tx.q("SELECT person_payee_update($1,$2,$3,$4::payment_method,$5,$6,$7,$8)", [str(f, "id"), str(f, "name"), str(f, "phone"), str(f, "preferred"), str(f, "active") === "on", id?.enc ?? null, id?.last4 ?? null, id?.hash ?? null]);
  }))));
}
export async function addPersonDetail(f: FormData) {
  let shared = false;
  return act("/payees", "", guard(["payee:manage"], (uid) => dbl(withUser(uid, async (tx) => {
    const d = detailFields(f);
    if (d.kind === "BANK") throw new WorkflowError(422, BANK_ELSEWHERE);
    const id = (await tx.q<{ id: string }>("SELECT person_destination_add($1,$2,$3,$4,$5,$6,$7,$8,$9) AS id", [str(f, "person"), d.kind, d.bank, d.last4, d.enc, d.branchEn, d.branchAm, d.code, d.phone]))[0].id;
    shared = (await tx.q<{ s: boolean | null }>("SELECT person_detail_shared($1) AS s", [id]))[0]?.s === true;
  }))), () => DETAILS_ENTERED + (shared ? SHARED_NOTE : ""));
}

// ---------- Supplier corrections ----------
export async function updateSupplier(f: FormData) {
  // Only those who decide the status are sent the field. Without it the status stays as it is.
  const active = str(f, "status_shown") === "1" ? str(f, "active") === "on" : null;
  return act("/suppliers", "Supplier updated.", guard(["supplier:manage"], (uid) => dbl(withUser(uid, async (tx) => {
    if (active !== null && !(await canChangeSupplierStatus(tx))) throw new WorkflowError(403, "Only a Verifier or Finance Manager can change a supplier's status.");
    await tx.q("SELECT supplier_update($1,$2,$3,$4)", [str(f, "id"), str(f, "name"), str(f, "tin"), active]);
    return tx.q("SELECT supplier_set_phone($1,$2)", [str(f, "id"), str(f, "phone") || null]);
  }))));
}

// ---------- Account administration (account owner) ----------
export async function registerAccount(f: FormData) {
  const kind = str(f, "kind"), buffer = Number(str(f, "buffer") || 0);
  return act("/accounts", "Account registered. Enter its current balance before it is used.", guard(["bank_account:manage"], (uid) => dbl(withUser(uid, (tx) => {
    const n = kind === "CASH" || kind === "WALLET" ? null : protectAccountNumber(str(f, "account_number"));
    return kind === "CASH" ? tx.q("SELECT register_cash_account($1,$2,$3)", [str(f, "owner"), str(f, "label"), buffer])
      : kind === "WALLET" ? tx.q("SELECT register_wallet_account($1,$2,$3,$4,$5)", [str(f, "owner"), str(f, "label"), str(f, "phone") || null, String(f.get("short_code") ?? "") || null, buffer])
      : tx.q("SELECT register_bank_account($1,$2,$3,$4,$5,$6)", [str(f, "owner"), str(f, "bank"), str(f, "label"), n!.last4, n!.enc, buffer]);
  }))));
}
/** The full number of an existing bank account, entered or corrected by the owner's managers. Encrypted here; only it and its last four digits change. */
export async function setAccountNumber(f: FormData) {
  return act("/accounts", "Account number saved.", guard(["bank_account:manage"], (uid) => dbl(withUser(uid, (tx) => {
    const n = protectAccountNumber(str(f, "account_number"));
    return tx.q("SELECT set_account_number($1,$2,$3,$4)", [str(f, "account"), n.last4, n.enc, str(f, "replace_last4") === "on"]);
  }))));
}
/** The branch of a company's own bank account, in English and Amharic. Empty prints Head Office. An Accountant or a manager of the owner; audited by the database. */
export async function setAccountBranch(f: FormData) {
  return act("/accounts", "Branch saved.", (uid) => dbl(withUser(uid, (tx) => tx.q("SELECT account_set_branch($1,$2,$3)", [str(f, "account"), str(f, "branch_en") || null, str(f, "branch_am") || null]))));
}
/** Takes an account out of use at once, whatever is outstanding on it. Nothing on it is changed or released; the database records why and who. */
export async function deactivateAccount(f: FormData) {
  return act("/accounts", "Account deactivated. Nothing new can use it; anything still outstanding on it is listed on the account.", guard(["bank_account:manage"], (uid) => dbl(withUser(uid, (tx) =>
    tx.q("SELECT deactivate_account($1,$2,$3)", [str(f, "account"), str(f, "reason"), str(f, "note") || null])))));
}
/** Puts an inactive account back in use once the owner confirms it was restored. Nothing waiting on it is submitted, approved or released. */
export async function reactivateAccount(f: FormData) {
  return act("/accounts", "Account reactivated. Requests waiting on it were left as they were.", guard(["bank_account:manage"], (uid) => dbl(withUser(uid, (tx) =>
    tx.q("SELECT reactivate_account($1,$2,$3)", [str(f, "account"), str(f, "restored") === "on", str(f, "note") || null])))));
}
export async function setAccountPolicy(f: FormData) {
  return act("/accounts", "Account policy saved.", guard(["bank_account:manage"], (uid) => dbl(withUser(uid, (tx) => tx.q("SELECT set_account_policy($1,$2)", [str(f, "account"), Number(str(f, "buffer") || 0)])))));
}
export async function grantAccess(f: FormData) {
  const perms = ["USE", ...(str(f, "snapshot") === "on" ? ["RECORD_SNAPSHOT"] : [])];
  return act("/accounts", "Access granted.", guard(["bank_account:manage"], (uid) => dbl(withUser(uid, (tx) => tx.q("INSERT INTO company_bank_account_access (account_id, company_id, permissions, granted_by) VALUES ($1,$2,$3,$4)", [str(f, "account"), str(f, "company"), perms, uid])))));
}
export async function revokeAccess(f: FormData) {
  return act("/accounts", "Access withdrawn.", guard(["bank_account:manage"], (uid) => dbl(withUser(uid, (tx) => tx.q("UPDATE company_bank_account_access SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL", [str(f, "id")])))));
}

// ---------- Recurring payments ----------
// Saving and turning on or off are checked again in the database (recurring_payment:manage in the template's company).
export async function saveRecurringTemplate(f: FormData) {
  const [company, payeeType, payee] = str(f, "target").split("|");
  const id = str(f, "id") || null;
  return act("/recurring", id ? "Recurring payment saved. Changes apply to the Drafts created from now on." : "Recurring payment added. A Draft is created on each date; nothing is submitted or reserved automatically.",
    guard(["recurring_payment:manage"], (uid) => dbl(withUser(uid, (tx) => tx.q("SELECT recurring_template_save($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::date,$12::date,$13,$14,$15,$16,$17)", [
      id, company || null, str(f, "name"), payeeType || null, payee || null, str(f, "account") || null, str(f, "payment_method") || "TRANSFER", num(f, "amount"),
      str(f, "estimate") === "on", str(f, "frequency") || "MONTHLY", str(f, "next_date") || null, str(f, "end_date") || null, Number(str(f, "due_days") || 0),
      str(f, "priority") || "NORMAL", str(f, "description") || null, needsDestination(str(f, "payment_method") || "TRANSFER") ? str(f, "destination_type") || null : null,
      needsDestination(str(f, "payment_method") || "TRANSFER") && str(f, "destination_type") === "BANK_ACCOUNT" && UUID_RE.test(str(f, "bank_account")) ? str(f, "bank_account") : null,
    ])))));
}
export async function setRecurringActive(f: FormData) {
  const on = str(f, "active") === "1";
  return act("/recurring", on ? "Recurring payment turned on." : "Recurring payment turned off. No more Drafts are created from it.",
    guard(["recurring_payment:manage"], (uid) => dbl(withUser(uid, (tx) => tx.q("SELECT recurring_template_set_active($1,$2)", [str(f, "id"), on])))));
}
/** The creator confirms a Draft's estimated amount (after correcting it if needed). Until then it cannot be submitted or scheduled. */
export async function confirmRequestAmount(f: FormData) {
  const id = str(f, "id");
  return act(`/requests/${id}`, "Amount confirmed. The request can now be submitted or scheduled.",
    guard(["payment_request:create"], (uid) => dbl(withUser(uid, (tx) => tx.q("SELECT confirm_request_amount($1)", [id])))));
}

// ---------- In-app notifications ----------
// Only the signed-in person's own notifications change: the database functions match on app_user_id().
/** Marks one notification read and opens what it is about. The link is taken from the person's own notification, never from the form. */
export async function openNotification(f: FormData) {
  const id = str(f, "id"); const uid = await currentUserId(); let to = "/";
  try {
    to = await dbl(withUser(uid, async (tx) => {
      await tx.q("SELECT mark_notification_read($1)", [id]);
      const n = (await tx.q<{ event_type: string; request_id: string | null; payload: Record<string, string> }>("SELECT event_type, request_id, payload FROM user_notifications WHERE id = $1", [id]))[0];
      return n ? notificationLink(n) : "/";
    }));
  } catch { to = "/"; }
  revalidatePath("/", "layout");
  redirect(to.startsWith("/") && !to.startsWith("//") ? to : "/");
}
/** Marks one of the person's own notifications read and stays where they are (the notification centre). */
export async function markNotificationRead(f: FormData) {
  const back = str(f, "back"); const uid = await currentUserId();
  await dbl(withUser(uid, (tx) => tx.q("SELECT mark_notification_read($1)", [str(f, "id")]))).catch(() => {});
  revalidatePath("/", "layout");
  redirect(back.startsWith("/") && !back.startsWith("//") ? back : "/notifications");
}
export async function markAllNotificationsRead(f: FormData) {
  const back = str(f, "back"); const uid = await currentUserId();
  await dbl(withUser(uid, (tx) => tx.q("SELECT mark_all_notifications_read()"))).catch(() => {});
  revalidatePath("/", "layout");
  redirect(back.startsWith("/") && !back.startsWith("//") ? back : "/");
}
/** Clearing, restoring and "clear all read" (notifications archive): only the person's own notifications, by the database functions. Each comes
 *  back to the page it was used on, so the bell and the Notifications page show the same state at once. */
async function notificationChange(f: FormData, sql: string, args: unknown[]) {
  const back = str(f, "back"); const uid = await currentUserId();
  await dbl(withUser(uid, (tx) => tx.q(sql, args))).catch(() => {});
  revalidatePath("/", "layout");
  redirect(back.startsWith("/") && !back.startsWith("//") ? back : "/notifications");
}
export async function archiveNotification(f: FormData) { await notificationChange(f, "SELECT archive_notification($1)", [str(f, "id")]); }
export async function restoreNotification(f: FormData) { await notificationChange(f, "SELECT restore_notification($1)", [str(f, "id")]); }
export async function clearReadNotifications(f: FormData) { await notificationChange(f, "SELECT archive_read_notifications()", []); }
