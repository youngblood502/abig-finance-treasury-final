import { parseCents, sumCents } from "./tax";
import type { Tx } from "./db";
import type { NumberState } from "./account-numbers";
import { labelSql, oneTimeMobileSql, optionsSql, type DestinationOption } from "./destinations";
import { etb, PAYMENT_METHODS, STATE_LABEL } from "./format";
import type { ApprovalStage } from "./workflow";

// What the request screens read. Everything goes through row-level security: `company` is the company switcher's choice and can only narrow a list.
// Every change still goes through the existing actions and the wf_* functions, which decide what is allowed.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, DATE = /^\d{4}-\d{2}-\d{2}$/;
export const REQUEST_LIST_LIMIT = 500;

// Group reporting is read-only access to a company, not membership of it. A group reporter sees a request's number, company, amount, method, account, dates and status, but not
// who is paid or how, the invoice or its documents, who handled it, or why. Administrators count as members.
const MEMBER = "r.debtor_company_id IN (SELECT app_member_companies())";
export const PAYEE_HIDDEN = "Not shown";

export interface RequestFilters { q: string; state: string | null; method: string | null; account: string | null; from: string | null; to: string | null }

/** Reads the filters from the URL. Anything that is not a valid value is dropped, so it never reaches a query. */
export const parseRequestFilters = (sp: Record<string, string | undefined>): RequestFilters => ({
  q: (sp.q ?? "").trim().slice(0, 100),
  state: sp.state && STATE_LABEL[sp.state] ? sp.state : null,
  method: sp.method && PAYMENT_METHODS[sp.method] ? sp.method : null,
  account: sp.account && UUID.test(sp.account) ? sp.account : null,
  from: sp.from && DATE.test(sp.from) ? sp.from : null,
  to: sp.to && DATE.test(sp.to) ? sp.to : null,
});
/** A search is plain text: % and _ mean themselves. */
export const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export interface RequestListRow { id: string; request_no: string; company: string; payee: string | null; total_amount: string; workflow_state: string; priority: string; account: string | null; method: string; due: string | null; destination_state: string | null; /** An authorized payment whose changed destination waits for review. Null for a group reporter. */ held: boolean | null }
export const listRequests = (tx: Tx, f: RequestFilters, company: string | null) => tx.q<RequestListRow>(
  `SELECT r.id, r.request_no, c.legal_name AS company, CASE WHEN ${MEMBER} THEN COALESCE(s.legal_name, p.full_name, ot.full_name) END AS payee, r.total_amount, r.workflow_state::text AS workflow_state, r.priority, a.account_label AS account, r.payment_method::text AS method,
          (SELECT min(due_date) FROM payment_installments WHERE request_id = r.id) AS due,
          CASE WHEN r.workflow_state IN ('SCHEDULED','RESERVED','VERIFIED','AUTHENTICATED') THEN request_destination_state(r.id) END AS destination_state, CASE WHEN ${MEMBER} THEN r.destination_review IS NOT NULL END AS held
     FROM payment_requests r JOIN companies c ON c.id = r.debtor_company_id LEFT JOIN suppliers s ON s.id = r.supplier_id LEFT JOIN person_payees p ON p.id = r.person_payee_id LEFT JOIN one_time_payees ot ON ot.id = r.one_time_payee_id
     LEFT JOIN company_bank_accounts a ON a.id = r.debit_account_id
    WHERE ($1::text IS NULL OR r.workflow_state::text = $1) AND ($2::uuid IS NULL OR r.debtor_company_id = $2)
      AND ($3::text IS NULL OR r.request_no ILIKE $3 OR (${MEMBER} AND (COALESCE(s.legal_name, p.full_name, ot.full_name) ILIKE $3 OR r.invoice_ref ILIKE $3)))
      AND ($4::text IS NULL OR r.payment_method::text = $4) AND ($5::uuid IS NULL OR r.debit_account_id = $5)
      AND ($6::date IS NULL OR r.created_at >= $6::date) AND ($7::date IS NULL OR r.created_at < $7::date + 1)
    ORDER BY r.created_at DESC LIMIT ${REQUEST_LIST_LIMIT}`,
  [f.state, company, f.q ? likePattern(f.q) : null, f.method, f.account, f.from, f.to]);

export const filterAccounts = (tx: Tx) => tx.q<{ id: string; account_label: string }>("SELECT id, account_label FROM company_bank_accounts ORDER BY account_label");

export interface FormPayee { company_id: string; payee_type: string; payee_id: string; company: string; payee: string; destinations: DestinationOption[] }
export interface FormCompany { id: string; name: string }
export interface FormAccount { company_id: string; id: string; account_label: string; account_kind: string; wallet_phone: string | null; wallet_short_code?: string | null; bank_name: string | null; account_last4: string | null; available_balance: number; shortfall_amount: number }

/** Who a person may pay and from which accounts: only active companies where they may create requests. `companies` are those companies, for a one-time payee. */
export const requestFormOptions = async (tx: Tx) => ({
  companies: await tx.q<FormCompany>("SELECT id, legal_name AS name FROM companies WHERE is_active AND id IN (SELECT app_permitted_companies('payment_request:create')) ORDER BY legal_name"),
  payees: await tx.q<FormPayee>(
    `SELECT cs.company_id, 'SUPPLIER' AS payee_type, cs.supplier_id AS payee_id, c.legal_name AS company, s.legal_name AS payee,
            ${optionsSql("SUPPLIER", "s.id")} AS destinations
       FROM company_suppliers cs JOIN companies c ON c.id = cs.company_id JOIN suppliers s ON s.id = cs.supplier_id
      WHERE c.is_active AND cs.status = 'ACTIVE' AND s.is_active AND cs.company_id IN (SELECT app_permitted_companies('payment_request:create')) UNION ALL
     SELECT p.company_id, 'PERSON', p.id, c.legal_name, p.full_name, ${optionsSql("PERSON", "p.id")}
       FROM person_payees p JOIN companies c ON c.id = p.company_id
      WHERE c.is_active AND p.is_active AND p.company_id IN (SELECT app_permitted_companies('payment_request:create')) ORDER BY 4, 5`),
  accounts: (await tx.q<Omit<FormAccount, "available_balance" | "shortfall_amount"> & { available_balance: string; shortfall_amount: string }>(
    `SELECT gc.company_id, a.id, a.account_label, a.account_kind::text AS account_kind, app_wallet_phone(a.id) AS wallet_phone, app_wallet_short_code(a.id) AS wallet_short_code, b.name AS bank_name, a.account_last4, a.available_balance, a.shortfall_amount
       FROM company_bank_accounts a LEFT JOIN banks b ON b.id = a.bank_id CROSS JOIN LATERAL app_granted_companies(a.id, 'USE') AS gc(company_id)
      WHERE a.is_active AND gc.company_id IN (SELECT app_permitted_companies('payment_request:create')) ORDER BY a.account_label`))
    .map((a) => ({ ...a, available_balance: Number(a.available_balance), shortfall_amount: Number(a.shortfall_amount) })),
});

export interface RequestRow {
  id: string; request_no: string; version: number; workflow_state: string; created_by: string; debtor_company_id: string; supplier_id: string | null; person_payee_id: string | null;
  /** Who authenticated it: offered a self-reversal note on the reversal form. */
  authenticated_by: string | null;
  total_amount: string; priority: string; invoice_ref: string | null; invoice_date: string | null; description: string | null; payment_method: string; cheque_no: string | null; bank_reference: string | null; paid_at: Date | null;
  debit_account_id: string | null; company: string; payee: string | null; tin: string | null; bank_name: string | null; account_last4: string | null; bank_status: string | null; creator_name: string | null;
  /** SUPPLIER, PERSON or ONE_TIME. A one-time payee's details were entered on the request itself; its full account number is never loaded here. */
  payee_type: string; one_time_payee_id: string | null; ot_class: string | null; ot_mobile: string | null; ot_short_code: string | null; ot_name: string | null; ot_shared: boolean | null; ot_phone: string | null; ot_bank: string | null; ot_last4: string | null; ot_number_state: NumberState | null; supplier_phone: string | null;
  person_phone: string | null; id_last4: string | null; person_kind: string | null; person_bank: string | null; person_last4: string | null; telebirr_phone: string | null; person_detail_status: string | null;
  debit_label: string | null; account_kind: string | null; wallet_phone: string | null; wallet_short_code: string | null; debit_bank: string | null; debit_last4: string | null; debit_available: string | null; debit_current: string | null; debit_reserved: string | null; is_member: boolean;
  /** Whether the debit account is in use. An inactive account takes no new reservations, approvals or execution records. */
  debit_active: boolean | null; debit_deactivated_at: Date | null; debit_deactivation_reason: string | null;
  /** The supplier bank details on the request: whether still in use, and why not. Deactivation never removes them from the request. */
  bank_active: boolean | null; bank_deactivation_reason: string | null;
  /** Where it pays to. Kinds and codes of the details it names; `bank_status` and `person_detail_status` are history: the verification of details entered before 25 November 2026. */
  destination_type: DestinationOption["type"] | null; bank_kind: string | null; bank_short_code: string | null; bank_mobile: string | null; person_short_code: string | null; branch_en: string | null; branch_am: string | null;
  /** NONE, MISSING, CURRENT, OUTDATED, CONFIRMED or DEACTIVATED, as the database judges it. */
  destination_state: string | null;
  /** The supplier's details changed since this company's last payment to it that went through. */
  supplier_changed_at: Date | null;
  /** When it was first recorded or ticked as sent. Set for good: its destination then never changes, whatever becomes of that record. */
  first_sent_at: Date | null;
  /** HELD, OUTDATED or DEACTIVATED: what stopped it when it was first recorded or ticked as sent. */
  first_sent_stopped: string | null;
  /** A held authorized payment: its details wait for REVERIFY (a Finance Manager) or REAUTHORIZE (an Owner); otherwise null. */
  destination_review: string | null;
  /** When the bank processed it (ticked on a weekly balance check): the payment has gone out. */
  bank_processed_at: Date | null;
  // Ids and reveal states for the eye buttons. The states are the database's answer for this person; no number is loaded here.
  supplier_bank_detail_id: string | null; person_payment_detail_id: string | null; bank_number_state: NumberState | null; person_number_state: NumberState | null; debit_number_state: NumberState | null;
  /** Scheduled payments: the date it is submitted on, and why the last try on that date did not submit it. */
  scheduled_for: string | null; schedule_error: string | null; schedule_error_at: Date | null;
  /** Recurring payments: the template and occurrence it was created for, and whether its amount is an estimate still to confirm. */
  recurring_template_id: string | null; recurring_name: string | null; recurring_occurrence: string | null; amount_is_estimate: boolean; amount_confirmed_at: Date | null;
  /** The tax snapshot recorded on the request; all null for a request from before tax configuration. total_amount is the net payment. */
  amount_input_mode: "BEFORE_VAT" | "TOTAL" | null; entered_amount: string | null; vat_rate_id: string | null; vat_rate_name: string | null; vat_rate_percent: string | null;
  amount_before_vat: string | null; vat_amount: string | null; gross_amount: string | null; withholding_applied: boolean | null; withholding_rate_percent: string | null;
  withholding_threshold: string | null; withholding_amount: string | null;
}
/** The tax columns, as text so no amount passes through floating point. */
export const TAX_COLUMNS = `r.amount_input_mode, r.entered_amount::text AS entered_amount, r.vat_rate_id, r.vat_rate_name, r.vat_rate_percent::text AS vat_rate_percent,
  r.amount_before_vat::text AS amount_before_vat, r.vat_amount::text AS vat_amount, r.gross_amount::text AS gross_amount, r.withholding_applied,
  r.withholding_rate_percent::text AS withholding_rate_percent, r.withholding_threshold::text AS withholding_threshold, r.withholding_amount::text AS withholding_amount`;
export interface InstallmentRow { id: string; seq: number; due_date: string; amount: string }
export interface ApprovalRow { id: string; action: string; actor_role: string; reason: string | null; occurred_at: Date; full_name: string | null; correlation_id?: string | null; self_reversal?: boolean }
export interface AdjustmentRow { id: string; field: string; old_value: string | null; new_value: string | null; reason: string; occurred_at: Date; full_name: string | null }
export interface FileRow { id: string; kind: string; filename: string; uploaded_at: Date; replaced: number | null }

/** What a group reporter does not get. Applied to everything loadRequest returns, so no page can show it by mistake. */
const PRIVATE_FIELDS: (keyof RequestRow)[] = ["payee", "tin", "bank_name", "account_last4", "bank_status", "creator_name", "one_time_payee_id", "ot_class", "ot_mobile", "ot_short_code", "ot_name", "ot_shared", "ot_phone", "ot_bank", "ot_last4", "ot_number_state", "supplier_phone", "person_phone", "id_last4", "person_kind", "person_bank", "person_last4", "telebirr_phone", "person_detail_status", "supplier_bank_detail_id", "person_payment_detail_id", "bank_number_state", "bank_deactivation_reason", "destination_type", "bank_kind", "bank_short_code", "bank_mobile", "person_short_code", "branch_en", "branch_am", "destination_state", "supplier_changed_at", "person_number_state", "first_sent_at", "first_sent_stopped", "destination_review", "recurring_name", "recurring_template_id", "supplier_id", "person_payee_id", "bank_active", "schedule_error", "schedule_error_at", "invoice_ref", "invoice_date", "description", "cheque_no", "bank_reference", "authenticated_by"];
export const maskRequest = (r: RequestRow): RequestRow => ({ ...r, ...Object.fromEntries(PRIVATE_FIELDS.map((k) => [k, null])) });

export const loadRequest = async (tx: Tx, id: string) => {
  const row = (await tx.q<RequestRow>(
    `SELECT r.id, r.request_no, r.version, r.workflow_state::text AS workflow_state, r.created_by, r.debtor_company_id, r.supplier_id, r.person_payee_id, r.total_amount, r.priority, r.invoice_ref, r.invoice_date, r.description,
            r.payment_method::text AS payment_method, r.cheque_no, r.bank_reference, r.paid_at, r.debit_account_id,
            c.legal_name AS company, COALESCE(s.legal_name, p.full_name, ot.full_name) AS payee, s.tin, s.phone AS supplier_phone, b.bank_name, b.account_last4, b.status AS bank_status, u.full_name AS creator_name,
            r.payee_type::text AS payee_type, r.one_time_payee_id, ot.payee_class AS ot_class, ot.full_name AS ot_name, ${oneTimeMobileSql("ot")} AS ot_mobile, ot.telebirr_short_code AS ot_short_code, one_time_shared(r.one_time_payee_id) AS ot_shared, ot.phone AS ot_phone, ot.bank_name AS ot_bank, ot.account_last4 AS ot_last4, one_time_account_state(r.one_time_payee_id) AS ot_number_state,
            p.phone AS person_phone, p.id_last4, pd.kind AS person_kind, pd.bank_name AS person_bank, pd.account_last4 AS person_last4, pd.telebirr_phone, pd.status AS person_detail_status,
            da.account_label AS debit_label, da.account_kind::text AS account_kind, app_wallet_phone(da.id) AS wallet_phone, app_wallet_short_code(da.id) AS wallet_short_code, dk.name AS debit_bank, da.account_last4 AS debit_last4,
            da.available_balance AS debit_available, da.current_balance AS debit_current, da.reserved_balance AS debit_reserved, ${MEMBER} AS is_member,
            da.is_active AS debit_active, da.deactivated_at AS debit_deactivated_at, da.deactivation_reason::text AS debit_deactivation_reason,
            b.is_active AS bank_active, b.deactivation_reason AS bank_deactivation_reason, r.destination_review, r.bank_processed_at, r.first_sent_at, r.first_sent_stopped,
            r.destination_type::text AS destination_type, b.kind AS bank_kind, b.telebirr_short_code AS bank_short_code, b.telebirr_mobile AS bank_mobile, pd.telebirr_short_code AS person_short_code,
            COALESCE(b.branch_name_en, pd.branch_name_en, ot.branch_name_en) AS branch_en, COALESCE(b.branch_name_am, pd.branch_name_am, ot.branch_name_am) AS branch_am, request_destination_state(r.id) AS destination_state, request_supplier_changed(r.id) AS supplier_changed_at,
            r.supplier_bank_detail_id, r.person_payment_detail_id, supplier_account_state(r.supplier_bank_detail_id) AS bank_number_state,
            person_account_state(r.person_payment_detail_id) AS person_number_state, account_number_state(r.debit_account_id) AS debit_number_state,
            r.scheduled_for, r.schedule_error, r.schedule_error_at, r.authenticated_by,
            r.recurring_template_id, (SELECT t.name FROM recurring_payment_templates t WHERE t.id = r.recurring_template_id) AS recurring_name, r.recurring_occurrence, r.amount_is_estimate, r.amount_confirmed_at,
            ${TAX_COLUMNS}
       FROM payment_requests r JOIN companies c ON c.id = r.debtor_company_id LEFT JOIN suppliers s ON s.id = r.supplier_id LEFT JOIN person_payees p ON p.id = r.person_payee_id LEFT JOIN one_time_payees ot ON ot.id = r.one_time_payee_id
       LEFT JOIN person_payment_details pd ON pd.id = r.person_payment_detail_id LEFT JOIN supplier_bank_details b ON b.id = r.supplier_bank_detail_id LEFT JOIN users u ON u.id = r.created_by
       LEFT JOIN company_bank_accounts da ON da.id = r.debit_account_id LEFT JOIN banks dk ON dk.id = da.bank_id WHERE r.id = $1`, [id]))[0];
  if (!row) return null;
  const member = row.is_member;
  return {
    r: member ? row : maskRequest(row),
    restricted: !member,
    installments: await tx.q<InstallmentRow>("SELECT id, seq, due_date, amount FROM payment_installments WHERE request_id = $1 ORDER BY seq", [id]),
    approvals: (await tx.q<ApprovalRow>(`SELECT a.id, a.action, a.actor_role, a.reason, a.occurred_at, u.full_name, a.correlation_id,
              a.action IN ('REVERSE_DEBIT','RECORD_RETURN') AND a.actor_id = (SELECT q.authenticated_by FROM payment_requests q WHERE q.id = a.request_id) AS self_reversal
         FROM approval_events a LEFT JOIN users u ON u.id = a.actor_id WHERE a.request_id = $1 ORDER BY a.occurred_at, a.id`, [id])).map((a) => (member ? a : { ...a, reason: null, full_name: null, self_reversal: false })),
    adjustments: member ? await tx.q<AdjustmentRow>("SELECT h.id, h.field, h.old_value, h.new_value, h.reason, h.occurred_at, u.full_name FROM adjustment_history h LEFT JOIN users u ON u.id = h.actor_id WHERE h.request_id = $1 ORDER BY h.occurred_at, h.id", [id]) : [],
    files: member ? await tx.q<FileRow>("SELECT id, kind, filename, uploaded_at, (SELECT 1 FROM attachments x WHERE x.supersedes_id = attachments.id) AS replaced FROM attachments WHERE request_id = $1 ORDER BY uploaded_at", [id]) : [],
    /** The payee's current details: what a reviewer compares with, and what an Accountant can choose. */
    destinations: !member || row.payee_type === "ONE_TIME" ? [] : (await tx.q<{ o: DestinationOption[] }>(`SELECT ${row.payee_type === "SUPPLIER" ? optionsSql("SUPPLIER", "$1") : optionsSql("PERSON", "$1")} AS o`, [row.supplier_id ?? row.person_payee_id]))[0].o,
    stage: (await tx.q<{ stage: ApprovalStage }>("SELECT stage FROM app_actionable_requests() WHERE request_id = $1", [id]))[0]?.stage ?? null,
  };
};

/** A document can name the payee, so it opens only for the company's members. Null reads the same as a file that does not exist. */
export const requestDocument = async (tx: Tx, id: string) => (await tx.q<{ object_key: string; filename: string; mime_type: string }>(
  `SELECT f.object_key, f.filename, f.mime_type FROM attachments f JOIN payment_requests r ON r.id = f.request_id WHERE f.id = $1 AND ${MEMBER}`, [id]))[0] ?? null;

export interface ReviewRow {
  request_id: string; request_no: string; stage: ApprovalStage; request_version: number; total_amount: string; waiting_since: Date; company: string; payee: string | null; creator: string | null; verifier: string | null; verified_at: Date | null;
  /** SUPPLIER, PERSON or ONE_TIME, and where the money goes (masked), so a reviewer sees the destination before acting. */
  payee_type: string; pays_to: string | null; destination_state: string | null; supplier_changed_at: Date | null;
  /** The status those details had in the earlier application; null for later ones. */
  detail_status: string | null;
  method: string; account_label: string | null; current_balance: string | null; reserved_balance: string | null; document: string | null; document_name: string | null; due: string | null;
}
/** The approval queues. The database decides what waits for this person: never their own request, and never one they handled at the other stage. */
export const reviewQueue = (tx: Tx, company: string | null) => tx.q<ReviewRow>(
  `SELECT a.request_id, a.request_no, a.stage, a.request_version, a.total_amount, a.waiting_since, c.legal_name AS company, COALESCE(s.legal_name, p.full_name, ot.full_name) AS payee, u.full_name AS creator, vu.full_name AS verifier, r.verified_at,
          r.payment_method::text AS method, da.account_label, da.current_balance, da.reserved_balance, r.payee_type::text AS payee_type,
          request_destination_state(r.id) AS destination_state, request_supplier_changed(r.id) AS supplier_changed_at, COALESCE(b.status, pd.status) AS detail_status,
          CASE r.payee_type WHEN 'SUPPLIER' THEN ${labelSql("b", "telebirr_mobile")}
                            WHEN 'PERSON' THEN ${labelSql("pd", "telebirr_phone")}
                            ELSE CASE r.destination_type WHEN 'BANK_ACCOUNT' THEN ot.bank_name || ' ••••' || ot.account_last4 WHEN 'TELEBIRR_SHORT_CODE' THEN 'Telebirr short code ' || ot.telebirr_short_code WHEN 'TELEBIRR_MOBILE' THEN 'Telebirr ' || ${oneTimeMobileSql("ot")} END END AS pays_to,
          (SELECT f.id FROM attachments f WHERE f.request_id = a.request_id AND NOT EXISTS (SELECT 1 FROM attachments x WHERE x.supersedes_id = f.id) ORDER BY f.uploaded_at DESC LIMIT 1) AS document,
          (SELECT f.filename FROM attachments f WHERE f.request_id = a.request_id AND NOT EXISTS (SELECT 1 FROM attachments x WHERE x.supersedes_id = f.id) ORDER BY f.uploaded_at DESC LIMIT 1) AS document_name,
          (SELECT min(due_date) FROM payment_installments WHERE request_id = a.request_id) AS due
     FROM app_actionable_requests() a JOIN payment_requests r ON r.id = a.request_id JOIN companies c ON c.id = a.debtor_company_id
     LEFT JOIN suppliers s ON s.id = r.supplier_id LEFT JOIN person_payees p ON p.id = r.person_payee_id LEFT JOIN one_time_payees ot ON ot.id = r.one_time_payee_id LEFT JOIN users u ON u.id = r.created_by LEFT JOIN users vu ON vu.id = r.verified_by
     LEFT JOIN supplier_bank_details b ON b.id = r.supplier_bank_detail_id LEFT JOIN person_payment_details pd ON pd.id = r.person_payment_detail_id
     LEFT JOIN company_bank_accounts da ON da.id = r.debit_account_id
    WHERE $1::uuid IS NULL OR a.debtor_company_id = $1 ORDER BY a.waiting_since`, [company]);

/**
 * What a person is offered on a request. The screen only shows these: the wf_* functions make the same decisions again.
 * `stage` comes from app_actionable_requests(), so verifying and authenticating can never both be offered, and neither is offered to the request's creator.
 */
export const requestActions = (state: string, mine: boolean, stage: ApprovalStage | null, canRecord: boolean) => ({
  edit: mine && (state === "DRAFT" || state === "SCHEDULED"),
  submit: mine && state === "DRAFT",
  cancel: mine && ["DRAFT", "SCHEDULED", "RESERVED", "VERIFIED"].includes(state),
  verify: stage === "VERIFICATION",
  authenticate: stage === "AUTHORIZATION",
  returnForCorrection: stage !== null,
  reject: stage !== null,
  adjust: stage !== null,
  record: canRecord && state === "AUTHENTICATED",
});

/** What authenticating does to the account: the funds guard debits the balance and releases the reservation by the same amount. */
export const authenticateEffect = (current: unknown, reserved: unknown, amount: unknown) => [
  { label: "Balance before", value: etb(current) }, { label: "Balance after", value: etb(Number(current) - Number(amount)) },
  { label: "Reserved before", value: etb(reserved) }, { label: "Reserved after", value: etb(Number(reserved) - Number(amount)) },
];

const ACTION_LABEL: Record<string, string> = { SUBMIT: "Submitted", VERIFY: "Verified", AUTHORIZE: "Authenticated, account debited", RETURN: "Returned for correction", REJECT: "Rejected", CANCEL: "Cancelled", ADJUST: "Adjusted", INVALIDATE: "Earlier approvals cancelled",
  REVERSE_DEBIT: "Debit reversed, account credited", RECORD_RETURN: "Returned funds recorded", CREDIT_REQUESTED: "Reversal or returned funds requested", CREDIT_REJECTED: "Reversal or returned-funds request rejected" };
const FIELD_LABEL: Record<string, string> = { total_amount: "Net payment", amount: "Installment amount", entered_amount_before_vat: "Amount before VAT (entered)", entered_amount_total: "Total including VAT (entered)",
  vat_rate: "VAT rate", withholding_applied: "Withholding tax applied", amount_before_vat: "Amount before VAT", vat_amount: "VAT", gross_amount: "Total including VAT", withholding_amount: "Withholding tax", due_date: "Installment due date", priority: "Priority", invoice_ref: "Invoice reference", description: "Notes", supplier_id: "Supplier", supplier_bank_detail_id: "Payment destination", person_payment_detail_id: "Payment destination", one_time_payee_id: "One-time payee details" };
/** Which version of a payee's details: an id, which tells a reader nothing. The audit trail has both in words. */
const DETAIL_FIELDS = new Set(["supplier_bank_detail_id", "person_payment_detail_id", "one_time_payee_id"]);
const MONEY_FIELDS = new Set(["total_amount", "amount", "entered_amount_before_vat", "entered_amount_total", "amount_before_vat", "vat_amount", "gross_amount", "withholding_amount"]);

export interface HistoryEntry { key: string; when: Date; who: string; role: string | null; title: string; detail: string | null; reason: string | null; tone: "default" | "warning" | "destructive" }

/** A payment credit as payment_credits() returns it: the balance entry a reversal or return wrote. */
export interface CreditRequestRow { id: string; kind: string; amount: string; credit_date: string | null; reference: string | null; in_balance: boolean | null; reason: string; status: "PENDING" | "APPROVED" | "REJECTED";
  requested_by: string; requested_by_name: string; requested_role: string; requested_at: Date; decided_by_name: string | null; decided_role: string | null; decided_at: Date | null; decision_reason: string | null; can_decide: boolean }
export interface CreditRow { entry_id: string; kind: string; amount: string; posted: string; received: string; reference: string | null; reason: string }
const CREDIT_ACTIONS = new Set(["REVERSE_DEBIT", "RECORD_RETURN"]);

/** What came back on a payment: the original amount, everything credited back (returns, or a reversal), and the net payment that stands. */
export function creditTotals(totalAmount: string, credits: Pick<CreditRow, "amount">[]) {
  const paid = parseCents(totalAmount) ?? 0n, returned = sumCents(credits.map((c) => c.amount));
  return { paid, returned, net: paid - returned };
}

/** What a reversal or return says in the timeline: the amount, where it went, and whether the authenticator reversed their own payment. */
function creditDetail(a: ApprovalRow, credits: CreditRow[]): string | null {
  if (!CREDIT_ACTIONS.has(a.action)) return null;
  const c = credits.find((x) => x.entry_id === a.correlation_id);
  const parts = [
    c && (a.action === "REVERSE_DEBIT" ? `${etb(c.amount)} credited back to the debit account` : `${etb(c.amount)} received on ${c.received}${c.reference ? `, reference ${c.reference}` : ""}${Number(c.posted) === 0 ? ", already in the balance" : ""}`),
    a.self_reversal ? "Reversed by the person who authenticated it" : null,
  ].filter(Boolean);
  return parts.length ? parts.join(". ") : null;
}

/** One story from the two audit tables, oldest first. Nothing is left out: the audit tables stay the record. */
export function requestHistory(approvals: ApprovalRow[], adjustments: AdjustmentRow[], credits: CreditRow[] = []): HistoryEntry[] {
  const money = (field: string, v: string | null) => (v !== null && MONEY_FIELDS.has(field) ? etb(v) : v ?? "empty");
  return [
    ...approvals.map((a): HistoryEntry => ({
      key: `a${a.id}`, when: a.occurred_at, who: a.full_name ?? "Someone at the company", role: a.actor_role.toLowerCase().replace(/_/g, " "), title: ACTION_LABEL[a.action] ?? a.action, detail: creditDetail(a, credits), reason: a.reason,
      tone: a.action === "REJECT" || a.action === "CANCEL" ? "destructive" : a.action === "RETURN" || CREDIT_ACTIONS.has(a.action) ? "warning" : "default",
    })),
    ...adjustments.map((a): HistoryEntry => ({
      key: `h${a.id}`, when: a.occurred_at, who: a.full_name ?? "Someone at the company", role: null, title: `${FIELD_LABEL[a.field] ?? a.field.replace(/_/g, " ")} changed`, detail: DETAIL_FIELDS.has(a.field) ? null : `${money(a.field, a.old_value)} to ${money(a.field, a.new_value)}`, reason: a.reason, tone: "warning",
    })),
  ].sort((x, y) => x.when.getTime() - y.when.getTime());
}

/** Why a request is not moving forward, shown first: its latest return, rejection or cancellation, while it still applies. */
export function stopReason(state: string, approvals: ApprovalRow[]) {
  const wanted = state === "DRAFT" ? "RETURN" : state === "REJECTED" ? "REJECT" : state === "CANCELLED" ? "CANCEL" : null;
  if (!wanted) return null;
  const last = [...approvals].reverse().find((a) => ["SUBMIT", "RETURN", "REJECT", "CANCEL"].includes(a.action));
  if (!last || last.action !== wanted || !last.reason) return null;
  return { title: wanted === "RETURN" ? "Returned for correction" : wanted === "REJECT" ? "Rejected" : "Cancelled", reason: last.reason, who: last.full_name ?? "Someone at the company", when: last.occurred_at };
}

/** The Age filter on the approval queues. */
export const ageBucket = (since: Date, now: Date = new Date()) => { const days = (now.getTime() - since.getTime()) / 864e5; return days < 1 ? "today" : days <= 3 ? "recent" : "old"; };
export const AGE_OPTIONS = [{ value: "today", label: "Today" }, { value: "recent", label: "1 to 3 days" }, { value: "old", label: "Over 3 days" }];
