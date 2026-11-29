import type { Tx } from "./db";
import type { NumberState } from "./account-numbers";
import type { BankAccountRow } from "./bank-accounts";
import { PAYMENT_METHODS } from "./format";
import { destinationOfKind, needsDestination, routeAllowed } from "./destinations";

// What the supplier and people screens read. Row-level security decides what comes back:
//   suppliers and their bank details are one list for the group, but which companies use a supplier shows only for companies the person belongs to.
//   people belong to one company and are never seen from another. Their encrypted ID number cannot be read here at all.
//   a payee's payment history comes from payment_requests, so it holds only the person's own companies' payments.
// `company` is the company switcher's choice and can only narrow a list.

export interface PaymentLine { payee_id: string; id: string; request_no: string; company: string; workflow_state: string; total_amount: string; created_at: Date }
export interface SupplierVersion { id: string; supplier_id: string; version: number; kind: string; bank_name: string | null; account_last4: string | null; telebirr_short_code: string | null; telebirr_mobile: string | null; branch_name_en: string | null; branch_name_am: string | null; is_current: boolean; shared: boolean | null; number_state: NumberState; status: string | null; created_by: string; /** Null when this person may not see who it was. */ entered_by: string | null; created_at: Date; rejection_reason: string | null; is_active: boolean; deactivation_reason: string | null; deactivated_at: Date | null }
/** One deactivation or reactivation of a version of a supplier's bank details. */
export interface SupplierDetailEvent { supplier_id: string; version: number; action: string; reason: string; actor: string; occurred_at: Date }
export interface SupplierLink { supplier_id: string; company_id: string; company: string; status: string }
export interface SupplierRow { id: string; legal_name: string; tin: string | null; phone: string | null; is_active: boolean; links: SupplierLink[]; versions: SupplierVersion[]; accounts: BankAccountRow[]; statusEvents: SupplierDetailEvent[]; history: PaymentLine[] }

/** Every bank account of each payee in one query (Phase 3): the account functions, which decide what may be read. */
const accountsOf = (tx: Tx, type: "supplier" | "person", ids: string[]) =>
  tx.q<BankAccountRow & { payee_id: string }>(`SELECT p.id AS payee_id, a.* FROM unnest($1::uuid[]) AS p(id) CROSS JOIN LATERAL ${type}_bank_accounts_of(p.id) a`, [ids]);

const history = (tx: Tx, column: "supplier_id" | "person_payee_id", ids: string[], company: string | null) => tx.q<PaymentLine>(
  `SELECT payee_id, id, request_no, company, workflow_state, total_amount, created_at FROM (
     SELECT r.${column} AS payee_id, r.id, r.request_no, c.legal_name AS company, r.workflow_state::text AS workflow_state, r.total_amount, r.created_at,
            row_number() OVER (PARTITION BY r.${column} ORDER BY r.created_at DESC, r.id) AS n
       FROM payment_requests r JOIN companies c ON c.id = r.debtor_company_id WHERE r.${column} = ANY($1::uuid[]) AND ($2::uuid IS NULL OR r.debtor_company_id = $2)) x
    WHERE n <= 10 ORDER BY created_at DESC, id`, [ids, company]);

export const supplierList = async (tx: Tx, company: string | null) => {
  const suppliers = await tx.q<Pick<SupplierRow, "id" | "legal_name" | "tin" | "phone" | "is_active">>("SELECT id, legal_name, tin, phone, is_active FROM suppliers WHERE $1::uuid IS NULL OR id IN (SELECT supplier_id FROM company_suppliers WHERE company_id = $1) ORDER BY legal_name", [company]);
  const ids = suppliers.map((s) => s.id);
  const versions = await tx.q<SupplierVersion>("SELECT id, supplier_id, version, kind, bank_name, account_last4, telebirr_short_code, telebirr_mobile, branch_name_en, branch_name_am, is_current, supplier_detail_shared(id) AS shared, supplier_account_state(id) AS number_state, status, created_by, (SELECT u.full_name FROM users u WHERE u.id = supplier_bank_details.created_by) AS entered_by, created_at, rejection_reason, is_active, deactivation_reason, deactivated_at FROM supplier_bank_details WHERE supplier_id = ANY($1::uuid[]) ORDER BY supplier_id, version DESC", [ids]);
  const statusEvents = await tx.q<SupplierDetailEvent>(
    `SELECT e.supplier_id, d.version, e.action, e.reason, u.full_name AS actor, e.occurred_at FROM supplier_bank_detail_status_events e
       JOIN supplier_bank_details d ON d.id = e.detail_id JOIN users u ON u.id = e.actor_id WHERE e.supplier_id = ANY($1::uuid[]) ORDER BY e.occurred_at DESC, e.id`, [ids]);
  const links = await tx.q<SupplierLink>("SELECT cs.supplier_id, cs.company_id, c.legal_name AS company, cs.status FROM company_suppliers cs JOIN companies c ON c.id = cs.company_id WHERE cs.supplier_id = ANY($1::uuid[]) ORDER BY c.legal_name", [ids]);
  const paid = await history(tx, "supplier_id", ids, company);
  const accounts = await accountsOf(tx, "supplier", ids);
  return suppliers.map((s): SupplierRow => ({ ...s, links: links.filter((l) => l.supplier_id === s.id), versions: versions.filter((v) => v.supplier_id === s.id), accounts: accounts.filter((a) => a.payee_id === s.id), statusEvents: statusEvents.filter((e) => e.supplier_id === s.id), history: paid.filter((p) => p.payee_id === s.id) }));
};

/** Whether this person may change a supplier's status: the same question supplier_update() asks, put to the database so the two cannot disagree. Name and TIN need supplier:manage. */
export const canChangeSupplierStatus = async (tx: Tx) => (await tx.q<{ yes: boolean }>("SELECT app_has_role_anywhere('VERIFIER') OR app_has_role_anywhere('FINANCE_MANAGER') AS yes"))[0].yes;

export interface PersonVersion { id: string; person_id: string; version: number; kind: string; bank_name: string | null; account_last4: string | null; number_state: NumberState; telebirr_phone: string | null; telebirr_short_code: string | null; branch_name_en: string | null; branch_name_am: string | null; is_current: boolean; shared: boolean | null; status: string | null; created_by: string; /** Null when this person may not see who it was. */ entered_by: string | null; created_at: Date; rejection_reason: string | null; is_active: boolean; deactivation_reason: string | null }
/** One deactivation or reactivation of a person's bank account (Phase 3). */
export interface PersonAccountEvent { person_id: string; version: number; action: string; reason: string; actor: string; occurred_at: Date }
export interface PersonRow { id: string; company_id: string; company: string; full_name: string; phone: string | null; id_last4: string; preferred_method: string; is_active: boolean; versions: PersonVersion[]; accounts: BankAccountRow[]; statusEvents: PersonAccountEvent[]; history: PaymentLine[] }

export const personList = async (tx: Tx, company: string | null) => {
  const people = await tx.q<Omit<PersonRow, "versions" | "accounts" | "statusEvents" | "history">>(
    `SELECT p.id, p.company_id, c.legal_name AS company, p.full_name, p.phone, p.id_last4, p.preferred_method::text AS preferred_method, p.is_active
       FROM person_payees p JOIN companies c ON c.id = p.company_id WHERE $1::uuid IS NULL OR p.company_id = $1 ORDER BY p.full_name`, [company]);
  const ids = people.map((p) => p.id);
  const versions = await tx.q<PersonVersion>("SELECT id, person_id, version, kind, bank_name, account_last4, person_account_state(id) AS number_state, telebirr_phone, telebirr_short_code, branch_name_en, branch_name_am, is_current, person_detail_shared(id) AS shared, status, created_by, (SELECT u.full_name FROM users u WHERE u.id = person_payment_details.created_by) AS entered_by, created_at, rejection_reason, is_active, deactivation_reason FROM person_payment_details WHERE person_id = ANY($1::uuid[]) ORDER BY person_id, version DESC", [ids]);
  const paid = await history(tx, "person_payee_id", ids, company);
  const accounts = await accountsOf(tx, "person", ids);
  const statusEvents = await tx.q<PersonAccountEvent>("SELECT p.id AS person_id, h.version, h.action, h.reason, h.actor_name AS actor, h.occurred_at FROM unnest($1::uuid[]) AS p(id) CROSS JOIN LATERAL person_bank_account_history(p.id) h ORDER BY h.occurred_at DESC", [ids]);
  return people.map((p): PersonRow => ({ ...p, versions: versions.filter((v) => v.person_id === p.id), accounts: accounts.filter((a) => a.payee_id === p.id), statusEvents: statusEvents.filter((e) => e.person_id === p.id), history: paid.filter((h) => h.payee_id === p.id) }));
};

/** The methods a person can be paid by today. Transfer and Telebirr need current details the method can reach; cash and cheque need none. */
export const readyMethods = (versions: Pick<PersonVersion, "kind" | "is_current" | "is_active">[]) => Object.keys(PAYMENT_METHODS).filter((m) => !needsDestination(m) || versions.some((v) => v.is_current && v.is_active !== false && routeAllowed(m, destinationOfKind(v.kind))));
/** A payee's usable current details: each active bank account's current version, and one of each Telebirr kind at most. */
export const currentVersions = <T extends { is_current: boolean; is_active?: boolean }>(versions: T[]) => versions.filter((v) => v.is_current && v.is_active !== false);

/** The verification a version had before 25 November 2026, when second-person verification ended. History only: it decides nothing. Later versions have none. */
export const VERSION_STATUS: Record<string, string> = { VERIFIED: "Verified", PENDING: "Never verified", REJECTED: "Rejected", SUPERSEDED: "Replaced" };
export const LIST_FILTERS = [
  { key: "status", label: "Status", options: [{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }] },
  { key: "details", label: "Payment details", options: [{ value: "some", label: "Has payment details" }, { value: "none", label: "None" }] },
];
/** The filter values for one payee. */
export const listFilters = (active: boolean, versions: { is_current: boolean; is_active?: boolean }[]) => ({ status: active ? "active" : "inactive", details: currentVersions(versions).length ? "some" : "none" });
