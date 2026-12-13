import Link from "next/link";
import { DetailStatus } from "@/components/payees/detail-status";
import { AccountNumber, AccountPlaceNumber } from "@/components/ui/reveal-number";
import { notFound } from "next/navigation";
import { Flash } from "@/components";
import { changeDestination, confirmDestination, correctOneTime, creditPayment, decideCredit, requestCredit, recordExecution, workflowAction, confirmRequestAmount, reauthorizeDestination, reverifyDestination } from "../../actions";
import { AdjustForm } from "@/components/requests/adjust-form";
import { centsToPlain, etbCents, parseCents, sumCents } from "@/lib/tax";
import { TaxBreakdown } from "@/components/requests/amount-entry";
import { loadTaxOptions } from "@/lib/tax";
import { taxLines } from "@/lib/voucher";
import { ReviewActions } from "@/components/requests/review-actions";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DataTable, type DataColumn, type DataRow } from "@/components/ui/data-table";
import { PageHeader } from "@/components/ui/page-header";
import { SidePanel } from "@/components/ui/side-panel";
import { StatusBadge } from "@/components/ui/status-badge";
import { StatusTracker } from "@/components/ui/status-tracker";
import { SubmitButton } from "@/components/ui/submit-button";
import { Timeline } from "@/components/ui/timeline";
import { withUser } from "@/lib/db";
import { DESTINATION_LABEL, DESTINATION_WARNING, oneTimeLabel, ONE_TIME_CLASSES, optionText, usableDestinations } from "@/lib/destinations";
import { OneTimeFields } from "@/components/requests/destination-field";
import { DEACTIVATION_REASONS, dstr, dtime, etb, INACTIVE_ACCOUNT_NOTE, PAYMENT_METHODS } from "@/lib/format";
import { maskId, revealIdNumber } from "@/lib/payees";
import { requireAccess } from "@/lib/rbac";
import { creditTotals, loadRequest, requestActions, requestHistory, stopReason, type CreditRequestRow, type CreditRow } from "@/lib/requests";
import { currentUserId, hasPermission, requireMe } from "@/lib/session";
import { lettersOf } from "@/lib/transfer-letter";
import { Form } from "@/components/ui/form";

const Card = ({ title, children }: { title: string; children: React.ReactNode }) => <section className="rounded-xl border bg-card p-4"><h2 className="m-0 mb-3 text-base font-semibold">{title}</h2>{children}</section>;
const Fact = ({ label, children }: { label: string; children: React.ReactNode }) => <div className="min-w-0"><dt className="text-xs font-semibold text-muted-foreground">{label}</dt><dd className="m-0 text-sm break-words">{children}</dd></div>;
/** What has to happen to an open request whose details can no longer be used as they are, by state. Closed requests keep theirs. */
const DETAILS_NOTE: Record<string, string> = {
  DRAFT: "It cannot be submitted with them. Edit the draft and choose the payee's current details.",
  SCHEDULED: "It is not submitted on its date with them. An Accountant chooses the current details; it stays scheduled for the same date.",
  RESERVED: "It cannot be verified with them. An Accountant chooses the current details; it is then verified and authorized.",
  VERIFIED: "It cannot be authorized with them. An Accountant chooses the current details; it then goes back to verification, and the reservation stays.",
  AUTHENTICATED: "The amount is debited, but the payment cannot be sent to them. An Accountant chooses the current details; someone else verifies them and an Owner authorizes them.",
};
const INSTALLMENTS: DataColumn[] = [{ key: "seq", header: "Installment", primary: true }, { key: "due", header: "Due" }, { key: "amount", header: "Amount", align: "right" }];

export default async function RequestDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params; const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const uid = await currentUserId(); const me = await requireMe();
  requireAccess(me, "/requests");
  // Row-level security decides whether this request can be read. Another company's request is simply not found.
  const d = await withUser(uid, async (tx) => {
    const found = await loadRequest(tx, id);
    if (!found) return null;
    const enc = found.r.person_payee_id && !found.restricted ? (await tx.q<{ v: string | null }>("SELECT reveal_person_id($1) AS v", [id]))[0].v : null;   // logged; empty if this person may not see it
    const credits = found.restricted ? [] : await tx.q<CreditRow>(
      "SELECT entry_id, kind, amount, posted, received::text, reference, reason FROM payment_credits($1)", [id]);
    const creditable = found.r.workflow_state === "AUTHENTICATED" || found.r.workflow_state === "PAID";
    // The database's own rule (app_can_credit): a role of this person's in the paying company grants payment_request:reverse (an authenticated
    // payment) or payment_request:record_return (a paid one). Administrators need such a role too.
    const mayCredit = creditable && !found.restricted && (await tx.q<{ ok: boolean }>(
      `SELECT app_can_credit($1, CASE $2::text WHEN 'PAID' THEN 'FUNDS_RETURNED' ELSE 'DEBIT_REVERSAL' END)
          AND ($2::text = 'PAID' OR NOT EXISTS (SELECT 1 FROM reconciliation_lines
            WHERE request_id = $1 AND kind = 'PAYMENT' AND voided_at IS NULL)) AS ok`,
      [id, found.r.workflow_state]))[0].ok;
    // Reversal and returned-funds requests: the paying company's members see them; the database says who may ask and who may decide.
    const creditRequests = found.restricted ? [] : await tx.q<CreditRequestRow>(
      `SELECT id, kind, amount, credit_date::text AS credit_date, reference, in_balance, reason, status, requested_by, requested_by_name, requested_role, requested_at,
              decided_by_name, decided_role, decided_at, decision_reason, can_decide FROM payment_credit_requests_of($1)`, [id]);
    const reconMatched = found.r.workflow_state === "AUTHENTICATED" && (await tx.q<{ m: boolean }>("SELECT EXISTS (SELECT 1 FROM reconciliation_lines WHERE request_id = $1 AND kind = 'PAYMENT' AND voided_at IS NULL) AS m", [id]))[0].m;
    const mayRequestCredit = creditable && !found.restricted && (await tx.q<{ ok: boolean }>("SELECT app_can_request_credit($1) AS ok", [id]))[0].ok;
    return { ...found, credits, mayCredit, creditRequests, mayRequestCredit, reconMatched, fullId: enc ? revealIdNumber(enc) : null, tax: found.stage ? await loadTaxOptions(tx) : null, letters: found.restricted ? [] : await lettersOf(tx, id) };
  });
  if (!d) notFound();
  const { r } = d, mine = r.created_by === me.id;
  const can = requestActions(r.workflow_state, mine, d.stage, hasPermission(me, "payment_request:create", r.debtor_company_id));
  const holds = r.workflow_state === "RESERVED" || r.workflow_state === "VERIFIED";
  const stopped = stopReason(r.workflow_state, d.approvals);
  const field = (action: string) => ({ id, version: String(r.version), action });
  const instRows: DataRow[] = d.installments.map((i) => ({ id: String(i.seq), cells: { seq: i.seq, due: dstr(i.due_date), amount: etb(i.amount) } }));
  const oneTime = r.payee_type === "ONE_TIME";
  const otLabel = oneTimeLabel(r.destination_type, { payee_class: r.ot_class, bank: r.ot_bank, last4: r.ot_last4, mobile: r.ot_mobile, short_code: r.ot_short_code });
  const payTo = oneTime ? (r.destination_type === "BANK_ACCOUNT" && r.ot_bank ? <>{r.ot_bank} <AccountNumber kind="one_time" id={r.one_time_payee_id} last4={r.ot_last4} state={r.ot_number_state} /></> : otLabel ?? (r.payment_method === "CASH" || r.payment_method === "CHEQUE" ? "Not needed for this method" : "Not set"))
    : r.person_kind === "BANK" ? <>{r.person_bank} <AccountNumber kind="person" id={r.person_payment_detail_id} last4={r.person_last4} state={r.person_number_state} /></>
    : r.person_kind ? (r.person_kind === "TELEBIRR_SHORT_CODE" ? `Telebirr short code ${r.person_short_code}` : `Telebirr ${r.telebirr_phone}`)
    : r.bank_kind === "BANK" ? <>{r.bank_name} <AccountNumber kind="supplier" id={r.supplier_bank_detail_id} last4={r.account_last4} state={r.bank_number_state} /></>
    : r.bank_kind ? (r.bank_kind === "TELEBIRR_SHORT_CODE" ? `Telebirr short code ${r.bank_short_code}` : `Telebirr ${r.bank_mobile}`)
    : r.payment_method === "CASH" || r.payment_method === "CHEQUE" ? "Not needed for this method" : "Not set";
  const payToText = oneTime ? otLabel ?? "" : r.person_kind ? (r.person_kind === "BANK" ? `${r.person_bank} ••••${r.person_last4}` : r.person_kind === "TELEBIRR_SHORT_CODE" ? `Telebirr short code ${r.person_short_code}` : `Telebirr ${r.telebirr_phone}`)
    : r.bank_kind === "BANK" ? `${r.bank_name} ••••${r.account_last4}` : r.bank_kind === "TELEBIRR_SHORT_CODE" ? `Telebirr short code ${r.bank_short_code}` : r.bank_mobile ? `Telebirr ${r.bank_mobile}` : "";
  const sent = !!(r.cheque_no || r.bank_reference || r.bank_processed_at), everSent = sent || r.first_sent_at !== null, open = ["DRAFT", "SCHEDULED", "RESERVED", "VERIFIED", "AUTHENTICATED"].includes(r.workflow_state);
  const bad = r.destination_state === "OUTDATED" || r.destination_state === "DEACTIVATED", detailId = r.supplier_bank_detail_id ?? r.person_payment_detail_id;
  const reverse = r.workflow_state === "AUTHENTICATED" && !r.bank_processed_at;
  const totals = creditTotals(r.total_amount, d.credits), remaining = totals.net;
  const pendingCredit = d.creditRequests.find((q) => q.status === "PENDING") ?? null;
  const creditOpen = reverse || (r.workflow_state === "PAID" && remaining > 0n);
  const offerCredit = d.mayCredit && creditOpen;
  const creditLabel = reverse ? "Reverse debit" : "Record returned funds";
  // An Accountant asks instead of acting; someone holding the direct permission as well (several roles) acts directly.
  const offerCreditRequest = d.mayRequestCredit && !d.mayCredit && creditOpen && !pendingCredit && (reverse ? !d.reconMatched : true);
  const requestLabel = reverse ? "Request debit reversal" : "Request returned funds";
  const mayRecord = can.record && !r.destination_review && (!bad || sent), canDoSomething = offerCredit || offerCreditRequest || !!pendingCredit?.can_decide || Object.entries(can).some(([k, v]) => (k === "record" ? mayRecord : v));
  // What an Accountant can choose instead. The database decides again, with the reason when it refuses.
  const choices = oneTime ? [] : (r.payment_method === "CASH" || r.payment_method === "CHEQUE" ? d.destinations : usableDestinations(r.payment_method, d.destinations)).filter((o) => o.id !== detailId);
  const mayChange = !oneTime && !d.restricted && detailId !== null && choices.length > 0 && hasPermission(me, "payment_request:update", r.debtor_company_id)
    && (["SCHEDULED", "RESERVED", "VERIFIED"].includes(r.workflow_state) || (r.workflow_state === "AUTHENTICATED" && !everSent && (bad || r.destination_state === "CONFIRMED")));
  const mayConfirm = r.destination_state === "OUTDATED" && !mine && !sent && ["RESERVED", "VERIFIED", "AUTHENTICATED"].includes(r.workflow_state) && hasPermission(me, "payment_request:verify", r.debtor_company_id);
  const mayCorrect = oneTime && !d.restricted && (r.payment_method === "TRANSFER" || r.payment_method === "TELEBIRR") && !everSent && ["SCHEDULED", "RESERVED", "VERIFIED", "AUTHENTICATED"].includes(r.workflow_state) && hasPermission(me, "payment_request:update", r.debtor_company_id);
  const correct = mayCorrect && (
    <SidePanel title="Correct where this payment goes" description={r.workflow_state === "AUTHENTICATED" ? "The debit stays as it is. The payment is held until someone else verifies the corrected details and an Owner authorizes it." : r.workflow_state === "SCHEDULED" ? "It stays scheduled for the same date." : "The request goes back to verification. Its funds stay reserved."} trigger={<Button size="sm" variant="outline">Correct the payee&apos;s details</Button>}>
      <Form action={correctOneTime} className="mt-3 flex flex-col gap-3"><input type="hidden" name="id" value={id} /><input type="hidden" name="version" value={r.version} />
        <label className="f">Payee name<input name="ot_name" required maxLength={200} defaultValue={r.ot_name ?? ""} /></label>
        <OneTimeFields method={r.payment_method} initial={{ payeeClass: r.ot_class, type: r.destination_type, phone: r.ot_phone, bank: r.ot_bank, last4: r.ot_last4, branchEn: r.branch_en, branchAm: r.branch_am, mobile: r.ot_mobile, code: r.ot_short_code }} />
        <label className="f">Reason (required)<textarea name="reason" rows={2} required minLength={3} /></label>
        <p className="m-0 text-sm text-muted-foreground">What was entered before stays on record. Nothing is changed on it.</p>
        <div><SubmitButton>Save the corrected details</SubmitButton></div></Form>
    </SidePanel>
  );
  const change = mayChange && (
    <ConfirmDialog title="Change where this payment goes?" description={r.workflow_state === "AUTHENTICATED" ? "The debit stays as it is. The payment is held until someone else verifies the new destination and an Owner authorizes it." : r.workflow_state === "SCHEDULED" ? "It stays scheduled for the same date, and is verified and authorized after it is submitted." : "The request goes back to verification. Its funds stay reserved."}
      confirmLabel="Change the destination" cancelLabel="Not now" action={changeDestination} fields={{ id, version: String(r.version) }} trigger={<Button size="sm" variant={bad ? "default" : "outline"}>Change where it goes</Button>}>
      <label className="f">Pay to<select name="detail" required defaultValue=""><option value="" disabled>Choose one of the payee&apos;s current details</option>{choices.map((o) => <option key={o.id} value={o.id}>{optionText(o)}</option>)}</select></label>
      <label className="f">Reason (required)<textarea name="reason" rows={2} required minLength={3} /></label>
    </ConfirmDialog>
  );
  return (
    <>
      <Breadcrumbs items={[{ label: d.stage ? "Approvals" : "Payment requests", href: d.stage ? "/approvals" : "/requests" }, { label: r.request_no }]} />
      <PageHeader title={`${r.request_no}: ${r.payee ?? (d.restricted ? "Payee not shown" : "No payee")}`} description={`${r.company}, entered by ${r.creator_name ?? "someone at the company"}`} action={<StatusBadge state={r.workflow_state} />} />
      <div className="no-print mb-4 flex flex-wrap gap-2">
        <Button asChild variant="outline" size="sm"><Link href={`/requests/${id}/print`} target="_blank" rel="noopener">Print</Link></Button>
        <Button asChild variant="outline" size="sm"><a href={`/requests/${id}/voucher/pdf`}>Export PDF</a></Button>
        <Button asChild variant="outline" size="sm"><a href={`/requests/${id}/voucher/xlsx`}>Export Excel</a></Button>
      </div>
      <Flash sp={sp} />
      {/* What needs attention, most serious first as the workflow states it: each message keeps its wording, its role and its controls. */}
      <div className="mb-4 flex flex-col gap-3 empty:hidden">
        {stopped && (
          <Alert variant="warning" role="status" title={stopped.title}>
            <div>{stopped.reason}</div><div className="text-xs text-muted-foreground">{stopped.who}, {dtime(stopped.when)}</div>
          </Alert>
        )}
        {r.workflow_state === "AUTHENTICATED" && <Alert variant="neutral" role="note">The account has been debited. This payment stays Authenticated until reconciliation finds it on the bank statement, and it can no longer be cancelled.</Alert>}
        {r.amount_is_estimate && !r.amount_confirmed_at && (
          <Alert variant="warning" role="alert">
            <b>The amount is an estimate</b> from a recurring payment. Check it, correct it if needed by editing the draft, then confirm it. It cannot be submitted or scheduled until it is confirmed.
            {mine && r.workflow_state === "DRAFT" && <div className="mt-2"><ConfirmDialog title={`Confirm ${etb(r.total_amount)}?`} description="This confirms the amount for this request. You can still change the draft before you submit it." confirmLabel="Confirm the amount" cancelLabel="Not yet" action={confirmRequestAmount} fields={{ id }} trigger={<Button size="sm">Confirm the amount</Button>} /></div>}
          </Alert>
        )}
        {r.debit_active === false && INACTIVE_ACCOUNT_NOTE[r.workflow_state] && (
          <Alert variant="danger" role="alert">
            <b>The debit account {r.debit_label} is inactive</b>{r.debit_deactivated_at ? ` since ${dtime(r.debit_deactivated_at)}` : ""}{r.debit_deactivation_reason ? ` (${DEACTIVATION_REASONS[r.debit_deactivation_reason] ?? r.debit_deactivation_reason})` : ""}. {INACTIVE_ACCOUNT_NOTE[r.workflow_state]}
          </Alert>
        )}
        {r.destination_review && r.workflow_state === "AUTHENTICATED" && (
          <Alert variant="danger" role="alert">
            <b>The payment details wait to be {r.destination_review === "REVERIFY" ? "verified by a Finance Manager" : "authorized by an Owner"}.</b> The payment cannot be sent until then; the debit stays as it is.
            {r.destination_review === "REVERIFY" && !bad && !mine && hasPermission(me, "payment_request:verify", r.debtor_company_id) && (
              <div className="mt-2"><ConfirmDialog title="Verify the new payment details?" description={`${payToText}. An Owner authorizes them next. Whoever chose them cannot verify them.`} confirmLabel="Verify" cancelLabel="Not yet" action={reverifyDestination} fields={{ id, version: String(r.version) }} trigger={<Button size="sm">Verify the new details</Button>} /></div>
            )}
            {r.destination_review === "REAUTHORIZE" && !bad && !mine && hasPermission(me, "payment_request:authenticate", r.debtor_company_id) && (
              <div className="mt-2"><ConfirmDialog title="Authorize the payment details?" description={`${payToText}. The payment can then be sent to them.`} confirmLabel="Authorize" cancelLabel="Not yet" action={reauthorizeDestination} fields={{ id, version: String(r.version) }} trigger={<Button size="sm">Authorize the details</Button>} /></div>
            )}
          </Alert>
        )}
        {bad && open && !sent && (
          <Alert variant="danger" role="alert">
            <b>{DESTINATION_WARNING[r.destination_state!]} ({payToText}).</b>{r.destination_state === "DEACTIVATED" && r.bank_deactivation_reason ? ` ${r.bank_deactivation_reason}.` : ""} They stay on the request and in its history. {everSent ? "This payment was recorded or ticked as sent before, so where it goes cannot be changed, even if that was a mistake. It needs a correction or reversal by Finance." : DETAILS_NOTE[r.workflow_state]}
            {r.destination_state === "OUTDATED" && r.workflow_state !== "DRAFT" && r.workflow_state !== "SCHEDULED" && " Or a Finance Manager confirms them, and an Owner authorizes."}
            {d.destinations.length > 0 ? <div className="mt-1">Current details: {d.destinations.map((o) => optionText(o)).join("; ")}.</div> : <div className="mt-1">The payee has no current payment details. An Accountant can enter them on the {r.supplier_id ? "Suppliers" : "Individuals"} page (under Vendors).</div>}
            <div className="mt-2 flex flex-wrap gap-2">
              {change}
              {mayConfirm && <ConfirmDialog title="Confirm the earlier details?" description={`${payToText}. They are no longer the payee's current ones. Confirming them is your verification of this payment to them; an Owner authorizes next.`} confirmLabel="Confirm them" cancelLabel="Not now" action={confirmDestination} fields={{ id, version: String(r.version) }} trigger={<Button size="sm" variant="outline">Confirm the earlier details</Button>} />}
            </div>
          </Alert>
        )}
        {r.destination_state === "CONFIRMED" && open && <Alert variant="info" role="status">The payment details on this request are no longer the payee&apos;s current ones; they were confirmed for this payment.</Alert>}
        {((!bad && change) || correct) && <div className="flex flex-wrap gap-2">{!bad && change}{correct}</div>}
        {r.ot_shared && open && <Alert variant="warning" role="note">This payee&apos;s short code or mobile number is already recorded for a registered payee or an account. Check it before paying.</Alert>}
        {r.supplier_changed_at && open && <Alert variant="warning" role="alert">{["PENDING", "REJECTED"].includes(r.bank_status ?? "") ? <b>This request pays to details that nobody accepted in the earlier application.</b> : <><b>This supplier&apos;s payment details changed on {dtime(r.supplier_changed_at)}</b>, after your company&apos;s last payment to it.</>} Check where this payment goes.{d.destinations.length > 0 ? ` Current details: ${d.destinations.map((o) => optionText(o)).join("; ")}.` : ""}</Alert>}
        {r.workflow_state === "SCHEDULED" && (
          <Alert variant={r.schedule_error ? "danger" : "info"} role={r.schedule_error ? "alert" : "status"}>
            <b>Scheduled for {dstr(r.scheduled_for)}.</b> It is submitted for verification automatically on that date, and the amount is reserved then. Nothing is reserved now.
            {r.schedule_error && <div className="mt-1">Not submitted yet{r.schedule_error_at ? ` (last tried ${dtime(r.schedule_error_at)})` : ""}: {r.schedule_error} It is tried again automatically; its creator can change it or cancel it.</div>}
          </Alert>
        )}
        {mine && r.workflow_state === "RESERVED" && <Alert variant="neutral" role="note">The funds are reserved and it is waiting for a Finance Manager. You cannot approve your own request.</Alert>}
        {d.restricted && <Alert variant="neutral" role="note">With group reporting you see this request's amount, account, dates and status. Who is paid, the invoice and its documents, and who handled it show only to the company's members.</Alert>}
      </div>
      {d.credits.length > 0 && <Card title="Payment credits">
        <ul>{d.credits.map((c) => <li key={c.entry_id}>
          <strong>{c.kind === "DEBIT_REVERSAL" ? "Debit reversed" : "Funds returned"} · {etb(c.amount)}</strong>
          {" · "}{c.received}{c.reference && ` · ${c.reference}`}. {c.reason}
          {Number(c.posted) === 0 && " Already included in the account balance."}
        </li>)}</ul>
        {r.workflow_state === "PAID" && <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 border-t pt-3 text-sm">
          <dt>Paid</dt><dd className="text-right tabular-nums">{etbCents(totals.paid)}</dd>
          <dt>Returned so far</dt><dd className="text-right tabular-nums">{etbCents(totals.returned)}</dd>
          <dt className="font-semibold">Net payment</dt><dd className="text-right font-semibold tabular-nums">{etbCents(totals.net)}</dd>
        </dl>}
      </Card>}
      {d.creditRequests.length > 0 && <Card title="Reversal and returned-funds requests">
        <ul className="m-0 flex list-none flex-col gap-3 p-0">{d.creditRequests.map((q) => <li key={q.id} className="text-sm">
          <div className="flex flex-wrap items-center gap-2"><strong>{q.kind === "DEBIT_REVERSAL" ? "Debit reversal" : "Returned funds"} · {etb(q.amount)}</strong>
            <Badge variant={q.status === "PENDING" ? "warning" : q.status === "APPROVED" ? "secondary" : "destructive"}>{q.status === "PENDING" ? "Waiting for approval" : q.status === "APPROVED" ? "Approved" : "Rejected"}</Badge></div>
          {q.kind === "FUNDS_RETURNED" && <div className="text-muted-foreground">Received {q.credit_date}, reference {q.reference}{q.in_balance ? ", already in the recorded balance" : ""}</div>}
          <div>Asked by {q.requested_by_name} ({q.requested_role.toLowerCase().replace(/_/g, " ")}), {dtime(q.requested_at)}. {q.reason}</div>
          {q.decided_at && <div className="text-muted-foreground">{q.status === "APPROVED" ? "Approved" : "Rejected"} by {q.decided_by_name} ({(q.decided_role ?? "").toLowerCase().replace(/_/g, " ")}), {dtime(q.decided_at)}{q.decision_reason ? `: ${q.decision_reason}` : "."}</div>}
          {q.status === "PENDING" && q.requested_by === me.id && <div className="text-muted-foreground">You asked for this. A Finance Manager or Owner other than you decides it.</div>}
        </li>)}</ul>
      </Card>}
      <section className="mb-4 rounded-xl border bg-card p-4"><StatusTracker state={r.workflow_state} /></section>
      {/* Actions beside the record on a wide screen, first on a phone; the record and its history in the main column. */}
      <div className={canDoSomething ? "grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]" : undefined}>
        {canDoSomething && <aside aria-label="Actions" className="min-w-0 lg:sticky lg:top-20 lg:col-start-2 lg:row-start-1">
          {canDoSomething && (
            <Card title="What you can do">
              {d.stage && <ReviewActions stage={d.stage} target={{ id, requestNo: r.request_no, version: r.version, amount: r.total_amount, current: r.debit_current, reserved: r.debit_reserved }} />}
              {can.adjust && (
                <div className="mt-2">
                  <SidePanel title={`Adjust ${r.request_no}`} description="Corrections made during review." trigger={<Button variant="outline">Adjust this request</Button>}>
                    <AdjustForm id={id} version={r.version} priority={r.priority} invoiceRef={r.invoice_ref ?? ""} description={r.description ?? ""} totalAmount={Number(r.total_amount)}
                      installments={d.installments.map((i) => ({ seq: i.seq, dueDate: dstr(i.due_date), amount: String(i.amount) }))} vatRates={d.tax?.vat ?? []}
                      tax={r.amount_input_mode ? { mode: r.amount_input_mode, entered: r.entered_amount!, vatRateId: r.vat_rate_id!, vatRateName: r.vat_rate_name!, vatPercent: r.vat_rate_percent!, withholding: !!r.withholding_applied, whtPercent: r.withholding_rate_percent!, whtThreshold: r.withholding_threshold } : null} />
                  </SidePanel>
                </div>
              )}
              {(can.edit || can.cancel) && (
                <div className="flex flex-wrap gap-2">
                  {can.edit && <Button asChild variant="outline"><Link href={`/requests/${id}/edit`}>Edit request</Link></Button>}
                  {can.submit && <ConfirmDialog title={`Submit ${r.request_no}?`} description="This reserves the amount on the debit account, so it cannot be used twice. A Finance Manager verifies it next." confirmLabel="Submit and reserve funds"
                    effect={[{ label: "To reserve", value: etb(r.total_amount) }, { label: "Available on the account", value: etb(r.debit_available) }]} action={workflowAction} fields={field("submit")} trigger={<Button>Submit and reserve funds</Button>} />}
                  {can.cancel && <ConfirmDialog title={`Cancel ${r.request_no}?`} description="This is final. Any reserved funds are released." confirmLabel="Cancel my request" cancelLabel="Keep it" destructive action={workflowAction} fields={field("cancel")} trigger={<Button variant="destructive">Cancel my request</Button>}>
                    <label className="f">Reason<textarea name="reason" rows={3} required minLength={3} /></label></ConfirmDialog>}
                </div>
              )}
              {offerCredit && <ConfirmDialog title={creditLabel} confirmLabel={creditLabel} action={creditPayment}
                description={reverse ? `Confirm the transfer never went out. This restores ${etb(r.total_amount)} to the debit account and closes the request.${r.authenticated_by === me.id ? " You authenticated this payment: the reversal is recorded as a self-reversal." : ""}` : `Record money received back on the original account. Up to ${etbCents(remaining)} remains returnable.`}
                fields={{ id, version: String(r.version), kind: reverse ? "DEBIT_REVERSAL" : "FUNDS_RETURNED" }}
                trigger={<Button variant="outline">{creditLabel}</Button>}>
                {reverse && <label className="f">Confirm the amount (ETB)<input name="amount" type="number" step="0.01" min={centsToPlain(parseCents(r.total_amount) ?? 0n)} max={centsToPlain(parseCents(r.total_amount) ?? 0n)} required
                  aria-describedby="reverse-amount-help" /><span id="reverse-amount-help" className="text-xs text-muted-foreground">Type the full debit, {etb(r.total_amount)}, to confirm.</span></label>}
                {!reverse && <>
                  <label className="f">Amount received (ETB)<input name="amount" type="number" step="0.01" min="0.01" max={centsToPlain(remaining)} required /></label>
                  <label className="f">Date received<input name="date" type="date" required /></label>
                  <label className="f">Return reference<input name="reference" maxLength={128} required /></label>
                  <label><input name="in_balance" type="checkbox" /> This return is already included in the recorded account balance.</label>
                </>}
                <label className="f">Reason<textarea name="reason" minLength={3} maxLength={1000} required /></label>
              </ConfirmDialog>}
              {offerCreditRequest && <ConfirmDialog title={requestLabel} confirmLabel="Send for approval" action={requestCredit}
                description={reverse ? `Ask a Finance Manager or Owner to reverse this debit because the transfer never went out. Nothing moves until someone other than you approves it; it would restore ${etb(r.total_amount)} to the debit account and close the request.` : `Ask a Finance Manager or Owner to record money received back on the original account. Nothing moves until someone other than you approves it. Up to ${etbCents(remaining)} remains returnable.`}
                fields={{ id, version: String(r.version), kind: reverse ? "DEBIT_REVERSAL" : "FUNDS_RETURNED" }}
                trigger={<Button variant="outline">{requestLabel}</Button>}>
                {reverse && <label className="f">Confirm the amount (ETB)<input name="amount" type="number" step="0.01" min={centsToPlain(parseCents(r.total_amount) ?? 0n)} max={centsToPlain(parseCents(r.total_amount) ?? 0n)} required
                  aria-describedby="request-reverse-help" /><span id="request-reverse-help" className="text-xs text-muted-foreground">Type the full debit, {etb(r.total_amount)}, to confirm.</span></label>}
                {!reverse && <>
                  <label className="f">Amount received (ETB)<input name="amount" type="number" step="0.01" min="0.01" max={centsToPlain(remaining)} required /></label>
                  <label className="f">Date received<input name="date" type="date" required /></label>
                  <label className="f">Return reference<input name="reference" maxLength={128} required /></label>
                  <label><input name="in_balance" type="checkbox" /> This return is already included in the recorded account balance.</label>
                </>}
                <label className="f">Reason<textarea name="reason" minLength={3} maxLength={1000} required /></label>
              </ConfirmDialog>}
              {pendingCredit?.can_decide && <div className="mt-2 flex flex-wrap gap-2">
                <ConfirmDialog title={`Approve ${pendingCredit.requested_by_name}'s request?`} confirmLabel={pendingCredit.kind === "DEBIT_REVERSAL" ? "Approve and reverse" : "Approve and record"} action={decideCredit}
                  description={pendingCredit.kind === "DEBIT_REVERSAL" ? "The debit is reversed now: the amount goes back to the debit account and the request closes as Debit reversed. Every check is made again first." : "The returned funds are recorded now. The payment stays Paid. Every check is made again first."}
                  effect={[{ label: "Amount", value: etb(pendingCredit.amount) }, ...(pendingCredit.kind === "FUNDS_RETURNED" ? [{ label: "Reference", value: pendingCredit.reference ?? "" }] : [])]}
                  fields={{ id, credit: pendingCredit.id, decision: "approve" }} trigger={<Button>Approve request</Button>}>
                  <label className="f">Note (optional)<textarea name="reason" maxLength={1000} rows={2} /></label>
                </ConfirmDialog>
                <ConfirmDialog title={`Reject ${pendingCredit.requested_by_name}'s request?`} confirmLabel="Reject request" destructive action={decideCredit}
                  description="Nothing is credited and the payment stays as it is. The requester is told, with your reason." fields={{ id, credit: pendingCredit.id, decision: "reject" }}
                  trigger={<Button variant="destructive">Reject request</Button>}>
                  <label className="f">Why it is rejected<textarea name="reason" rows={3} required minLength={3} maxLength={1000} /></label>
                </ConfirmDialog>
              </div>}
              {mayRecord && (
                <Form action={recordExecution} className="mt-3 grid gap-3 border-t pt-3"><input type="hidden" name="id" value={id} />
                  {r.payment_method === "CHEQUE" && <label className="f">Cheque number (optional)<input name="cheque_no" maxLength={64} defaultValue={r.cheque_no ?? ""} /></label>}
                  <label className="f">Bank reference (optional)<input name="bank_reference" maxLength={128} defaultValue={r.bank_reference ?? ""} /></label>
                  <div><SubmitButton variant="outline">Save payment details</SubmitButton></div>
                  <p className="m-0 text-xs text-muted-foreground">Once saved, where this payment goes can no longer be changed, even if the record is corrected or removed.</p></Form>
              )}
            </Card>
          )}
        </aside>}
        <div className="flex min-w-0 flex-col gap-4 lg:col-start-1 lg:row-start-1">
          <Card title="Details">
            <dl className="m-0 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Fact label={r.amount_input_mode ? "Net payment" : "Total"}><b>{etb(r.total_amount)}</b>{r.amount_is_estimate && <Badge variant={r.amount_confirmed_at ? "outline" : "warning"} className="ml-2">{r.amount_confirmed_at ? "Estimate confirmed" : "Estimate"}</Badge>}</Fact>
              {r.recurring_occurrence && <Fact label="Recurring payment">{r.recurring_name ? <Link href="/recurring">{r.recurring_name}</Link> : "A recurring payment"}<div className="text-xs text-muted-foreground">Created for {dstr(r.recurring_occurrence)}</div></Fact>}
              {d.restricted ? null : r.supplier_id ? <Fact label="Supplier">{r.payee}{(r.tin || r.supplier_phone) && <div className="text-xs text-muted-foreground">{[r.tin && `TIN ${r.tin}`, r.supplier_phone].filter(Boolean).join(", ")}</div>}</Fact>
                : oneTime ? <Fact label="One-time payee">{r.payee} <Badge variant="outline">Not registered</Badge><div className="text-xs text-muted-foreground">{r.ot_phone ?? "No phone recorded"}. {r.ot_class ? `${ONE_TIME_CLASSES[r.ot_class]}. ` : "Not classified (entered before this was asked). "}Entered on this request; no supplier or person record.</div></Fact>
                : <Fact label="Person">{r.payee}<div className="text-xs text-muted-foreground">{r.person_phone ? `${r.person_phone}, ` : ""}ID {d.fullId ?? maskId(r.id_last4 ?? "")}</div></Fact>}
              {!d.restricted && <Fact label="Pays to">{payTo}{r.branch_en || r.branch_am ? <div className="text-xs text-muted-foreground">Branch: {[r.branch_en, r.branch_am].filter(Boolean).join(" · ")}</div> : null} <DetailStatus status={r.bank_status ?? r.person_detail_status} /></Fact>}
              {r.destination_type && !d.restricted && <Fact label="Kind of destination">{DESTINATION_LABEL[r.destination_type]}</Fact>}
              <Fact label="Debit account">{r.debit_label && r.debit_account_id ? <>{r.debit_label} · <AccountPlaceNumber a={{ id: r.debit_account_id, account_kind: r.account_kind ?? undefined, bank_name: r.debit_bank, account_last4: r.debit_last4, wallet_phone: r.wallet_phone, wallet_short_code: r.wallet_short_code, number_state: r.debit_number_state }} /></> : "Not chosen"} {holds && <Badge variant="secondary">Funds reserved</Badge>}</Fact>
              <Fact label="Payment method">{PAYMENT_METHODS[r.payment_method] ?? r.payment_method}</Fact>
              <Fact label="Priority">{r.priority.toLowerCase()}</Fact>
              {!d.restricted && <Fact label="Invoice">{r.invoice_ref ?? "None"}{r.invoice_date ? `, ${dstr(r.invoice_date)}` : ""} {d.files.length === 0 && <Badge variant="warning">No document</Badge>}</Fact>}
              {r.cheque_no && <Fact label="Cheque number">{r.cheque_no}</Fact>}
              {r.bank_reference && <Fact label="Bank reference">{r.bank_reference}</Fact>}
              {r.paid_at && <Fact label="Paid">{dtime(r.paid_at)}</Fact>}
              {r.description && <Fact label="Notes">{r.description}</Fact>}
            </dl>
          </Card>

          <Card title="Amount and tax">
            {r.amount_input_mode ? <div className="max-w-md"><TaxBreakdown lines={taxLines(r)} />
              <p className="mb-0 mt-2 text-xs text-muted-foreground">Recorded on the request ({r.amount_input_mode === "BEFORE_VAT" ? "entered as the amount before VAT" : "entered as the total including VAT"}). Later changes to the tax settings do not change it. The net payment is what is reserved and paid; VAT and withholding are recorded for reporting.</p></div>
              : <p className="m-0 text-sm text-muted-foreground">No tax breakdown recorded: this request was created before tax configuration{r.recurring_template_id ? ", or by a recurring payment" : ""}. Its total is the amount paid.</p>}
          </Card>
          <Card title="Installments"><DataTable caption="Installments" columns={INSTALLMENTS} rows={instRows} /></Card>
          {!d.restricted && r.payment_method === "TRANSFER" && (r.destination_type === "BANK_ACCOUNT" || r.destination_type === "TELEBIRR_SHORT_CODE") && (
            <Card title="Bank transfer letters">
              <p className="mt-0 text-sm text-muted-foreground">One letter per installment, issued by the owner of the source account, once the payment is authorized. Wallet payments use their voucher instead.</p>
              <ul className="m-0 list-none p-0 text-sm">{d.installments.map((i) => { const l = d.letters.find((x) => x.installment_id === i.id && !x.superseded_at); return (
                <li key={i.id} className="mb-1">Installment {i.seq}, {etb(i.amount)}: {l ? <><b>{l.number_text}</b> ({l.ethiopian_date}) · <a className="underline" href={`/requests/${id}/letters/file/${l.id}`}>Download</a> · </> : "no letter yet · "}
                  <Link className="underline" href={`/requests/${id}/letters/${i.id}`}>{l ? "Details" : "Preview"}</Link></li>); })}</ul>
            </Card>
          )}
          {!d.restricted && (
            <Card title="Documents">
              {d.files.length === 0 ? <p className="m-0 text-sm text-muted-foreground">No files.</p> : <ul className="m-0 list-none p-0">{d.files.map((f) => <li key={f.id} className="text-sm"><a href={`/api/attachments/${f.id}`}>{f.filename}</a> <span className="text-muted-foreground">{f.kind.toLowerCase()}, {dtime(f.uploaded_at)}{f.replaced ? ", replaced" : ""}</span></li>)}</ul>}
            </Card>
          )}
          <Card title="History"><Timeline entries={requestHistory(d.approvals, d.adjustments, d.credits)} /></Card>
        </div>
      </div>
    </>
  );
}
