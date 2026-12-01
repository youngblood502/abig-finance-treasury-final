import { IDLE_MINUTES, LOCK_MINUTES, MAX_FAILS, SESSION_HOURS } from "./auth";
import { branding } from "./branding";
import type { Tx } from "./db";
import { TIME_ZONE } from "./format";

// What the administration screens read. Row-level security limits people, roles and sign-in activity to system administrators. Every change goes through admin-actions.ts,
// which checks that in the database again before it does anything.

/** `activated_at` is null until the company's first activation; `missing` is what its setup lacks while it is not active; `activation_version` is the status a status action is decided on. */
export interface AdminCompany { id: string; code: string; legal_name: string; is_active: boolean; tin_number: string | null; phone: string | null; activated_at: Date | null; activated_by_name: string | null; activation_version: number; missing: { code: string; message: string }[] }
export interface AdminUser { id: string; email: string; full_name: string; is_system_admin: boolean; is_active: boolean; must_change_password: boolean; totp_enabled: boolean; locked_until: Date | null }
export interface AdminMembership { id: string; user_id: string; company_id: string; company: string; roles: string[]; role_ids: string[] }
export interface AdminGrant { id: string; user_id: string; company: string }
export interface AdminRole { id: string; code: string; name: string; description: string | null; max_companies: number | null; is_active: boolean; is_system: boolean; people: number }
export interface AdminPermission { id: string; code: string; resource: string; action: string; description: string | null }

export const companyList = (tx: Tx) => tx.q<AdminCompany>(`SELECT d.id, d.code, d.legal_name, d.is_active, d.tin_number, d.phone, s.activated_at, s.activated_by_name, s.activation_version, COALESCE(s.missing, '[]'::jsonb) AS missing
   FROM company_directory() d LEFT JOIN admin_company_setup() s ON s.company_id = d.id ORDER BY d.legal_name`);
/** Setup required: added but never activated. Inactive: activated once and deactivated since. */
export const companyStatus = (c: Pick<AdminCompany, "is_active" | "activated_at">) => (c.is_active ? "ACTIVE" : c.activated_at ? "INACTIVE" : "SETUP_REQUIRED") as "ACTIVE" | "INACTIVE" | "SETUP_REQUIRED";
/** The companies a person can be given access to: every one they are not in. One in setup needs people before it can be activated, and a deactivated one may be repaired; neither becomes active by it. */
export const joinableCompanies = <C extends Pick<AdminCompany, "id">>(companies: C[], already: string[]) => companies.filter((c) => !already.includes(c.id));
/** A company's name with its status, where a list would otherwise hide that it is not active. */
export const companyLabel = (c: Pick<AdminCompany, "legal_name" | "is_active" | "activated_at">) => c.legal_name + { ACTIVE: "", SETUP_REQUIRED: " (setup required)", INACTIVE: " (deactivated)" }[companyStatus(c)];
export interface DeactivationImpact { company_id: string; company: string; lost: string }
/** The active companies that would be deactivated with this person, and what each would lack. Administrators only: anyone else gets nothing. */
export const deactivationImpact = (tx: Tx, user: string) => tx.q<DeactivationImpact>("SELECT company_id, company, lost FROM admin_user_deactivation_impact($1)", [user]);
export const roleList = (tx: Tx) => tx.q<AdminRole>("SELECT r.id, r.code, r.name, r.description, r.max_companies, r.is_active, r.is_system, (SELECT count(*) FROM membership_roles mr JOIN company_memberships m ON m.id = mr.membership_id AND m.revoked_at IS NULL WHERE mr.role_id = r.id)::int AS people FROM roles r ORDER BY r.is_system DESC, r.name");
export const permissionList = async (tx: Tx) => ({
  permissions: await tx.q<AdminPermission>("SELECT id, code, resource, action, description FROM permissions ORDER BY resource, action"),
  held: await tx.q<{ role_id: string; permission_id: string }>("SELECT role_id, permission_id FROM role_permissions"),
});

const USER = "SELECT id, email, full_name, is_system_admin, is_active, must_change_password, totp_enabled, locked_until FROM users";
const MEMBERS = `SELECT m.id, m.user_id, m.company_id, c.legal_name AS company, COALESCE((SELECT array_agg(r.name ORDER BY r.name) FROM membership_roles mr JOIN roles r ON r.id = mr.role_id WHERE mr.membership_id = m.id), '{}') AS roles,
                        COALESCE((SELECT array_agg(mr.role_id) FROM membership_roles mr WHERE mr.membership_id = m.id), '{}') AS role_ids
                   FROM company_memberships m JOIN companies c ON c.id = m.company_id WHERE m.revoked_at IS NULL`;
const GRANTS = "SELECT g.id, g.user_id, c.legal_name AS company FROM group_permission_grants g JOIN companies c ON c.id = g.company_id WHERE g.revoked_at IS NULL";

export const peopleList = async (tx: Tx) => ({
  users: await tx.q<AdminUser>(`${USER} ORDER BY full_name`),
  members: await tx.q<AdminMembership>(`${MEMBERS} ORDER BY c.legal_name`),
  grants: await tx.q<AdminGrant>(`${GRANTS} ORDER BY c.legal_name`),
});
/** One person, or null when there is no such person or the caller may not read them. */
export const personDetail = async (tx: Tx, id: string) => {
  const user = (await tx.q<AdminUser>(`${USER} WHERE id = $1`, [id]))[0];
  if (!user) return null;
  return { user, members: await tx.q<AdminMembership>(`${MEMBERS} AND m.user_id = $1 ORDER BY c.legal_name`, [id]), grants: await tx.q<AdminGrant>(`${GRANTS} AND g.user_id = $1 ORDER BY c.legal_name`, [id]) };
};

export interface AdminChange { occurred_at: Date; actor: string | null; action: string; metadata: unknown }
export interface SignInEvent { occurred_at: Date; email: string | null; event: string; ip: string | null; detail: string | null }
export const activity = async (tx: Tx) => ({
  changes: await tx.q<AdminChange>("SELECT e.occurred_at, u.full_name AS actor, e.action, e.metadata FROM audit_events e LEFT JOIN users u ON u.id = e.actor_id WHERE e.action ~ '^(ROLE_|MEMBERSHIP_|ADMIN_|COMPANY_|USER_|GROUP_|EMAIL_|TAX_)' ORDER BY e.occurred_at DESC LIMIT 50"),
  signIns: await tx.q<SignInEvent>("SELECT occurred_at, email, event, ip, detail FROM auth_events ORDER BY occurred_at DESC LIMIT 50"),
});

// ---------- Tax settings ----------
// Read through an admin-only database function, inactive VAT rates included.
export interface AdminTaxRow { kind: "VAT" | "WITHHOLDING"; id: string | null; name: string; rate_percent: string; is_active: boolean; is_default: boolean; threshold_amount: string | null; updated_at: Date; updated_by_name: string | null }
export const taxSettings = async (tx: Tx) => {
  const rows = await tx.q<AdminTaxRow>("SELECT kind, id, name, rate_percent::text AS rate_percent, is_active, is_default, threshold_amount::text AS threshold_amount, updated_at, updated_by_name FROM admin_tax_settings()");
  return { vat: rows.filter((r) => r.kind === "VAT"), withholding: rows.find((r) => r.kind === "WITHHOLDING")! };
};

// ---------- Email settings ----------
// Read through an admin-only database function. The password never comes back: only whether one is saved.
export interface AdminEmailSettings { smtp_host: string; smtp_port: number; smtp_username: string | null; password_set: boolean; security: string; tls_verify: boolean; sender_name: string; sender_email: string; updated_at: Date; updated_by_name: string }
export const emailSettings = async (tx: Tx) => (await tx.q<AdminEmailSettings>("SELECT * FROM admin_email_settings()"))[0] ?? null;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: string) => UUID.test(v);
/** Where a change to a person goes back to. The value comes from a form, so it only ever chooses a person's page by id. */
export const adminBackPath = (user: string) => (isUuid(user) ? `/admin/people/${user}` : "/admin?tab=users");
export const roleLimit = (max: number | null) => (max ? `${max} ${max === 1 ? "company" : "companies"} at most` : "Any number of companies");
export const signedInLocked = (u: Pick<AdminUser, "locked_until">, now = new Date()) => !!u.locked_until && new Date(u.locked_until) > now;

// ---------- Notifications ----------
// Read through admin-only database functions: the application role has no access to the outbox tables themselves.

export const NOTIFICATION_STATUSES: Record<string, string> = { OPEN: "Waiting or retrying", WAITING: "Waiting", RETRYING: "Retrying", DEAD: "Failed", NO_RECIPIENTS: "Nobody to send to", DELIVERED: "Delivered" };
export const NOTIFICATION_EVENTS: Record<string, string> = {
  REQUEST_SUBMITTED: "Request waiting for verification", REQUEST_RESTARTED: "Request changed, verify again", REQUEST_VERIFIED: "Request waiting for authorization",
  REQUEST_AUTHORIZED: "Request authorized", REQUEST_RESCHEDULE_NEEDED: "Request due date changed", REQUEST_RETURNED: "Request returned", REQUEST_REJECTED: "Request rejected",
  REQUEST_ADJUSTED: "Request adjusted", REQUEST_CANCELLED: "Request cancelled", REQUEST_OVERDUE: "Request overdue", REQUEST_PAID: "Request paid",
  ACCOUNT_SHORTFALL: "Account in shortfall", ACCOUNT_OPENING_OVERDUE: "Opening balance not entered", RECONCILIATION_SUBMITTED: "Reconciliation to review",
  RECONCILIATION_RETURNED: "Reconciliation returned", RECONCILIATION_LOCKED: "Reconciliation locked", SUPPLIER_BANK_DETAILS_PENDING: "Supplier bank details to verify",
  PERSON_DETAILS_PENDING: "Person's payment details to verify", ACCOUNT_ACCESS_GRANTED: "Account access given", ACCOUNT_ACCESS_WITHDRAWN: "Account access withdrawn",
  USER_LOCKED: "Account locked", PASSWORD_RESET_COMPLETED: "Password reset completed",
  COMPANY_DEACTIVATED: "Company deactivated with a person", ACCOUNT_DEACTIVATED: "Account deactivated", ACCOUNT_REACTIVATED: "Account reactivated",
  SUPPLIER_BANK_DETAILS_DEACTIVATED: "Supplier bank details deactivated", SUPPLIER_BANK_DETAILS_REACTIVATED: "Supplier bank details reactivated",
  PERSON_BANK_DETAILS_DEACTIVATED: "Person's bank account deactivated",
};
export const RETRYABLE = new Set(["DEAD", "NO_RECIPIENTS"]);

export interface NotificationSummary { waiting: number; due: number; retrying: number; dead: number; no_recipients: number; delivered_24h: number; oldest_waiting: Date | null }
export interface NotificationDelivery { email: string; status: string; attempts: number; sent_at: string | null; last_error: string | null }
export interface NotificationRow {
  id: string; event_type: string; request_id: string | null; request_no: string | null; account_label: string | null; week_start: string | null; supplier_name: string | null; person_name: string | null; company_name: string | null;
  created_at: Date; available_at: Date; attempts: number; status: string; delivered_at: Date | null; dead_at: Date | null; last_error: string | null; deliveries: NotificationDelivery[];
}
export interface NotificationFilters { status: string | null; type: string | null; q: string | null; from: string | null; to: string | null }

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A real calendar day only: JavaScript accepts 2026-02-30 and rolls it over, the database would refuse it. */
const day = (v: string | null | undefined) => {
  if (!v || !DAY.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v ? v : null;
};
/** Filters from the URL. Anything not recognised is ignored rather than passed on (own keys only, so `constructor` is not a status). */
export function notificationFilters(get: (key: string) => string | null | undefined): NotificationFilters {
  const status = get("nstatus"), type = get("ntype");
  return { status: status && Object.hasOwn(NOTIFICATION_STATUSES, status) ? status : null, type: type && Object.hasOwn(NOTIFICATION_EVENTS, type) ? type : null,
           q: (get("nq") ?? "").trim().slice(0, 100) || null, from: day(get("nfrom")), to: day(get("nto")) };
}
/** What an event is about, in a few words: the request, account, supplier, person or company it names. */
export const notificationSubject = (n: Pick<NotificationRow, "request_no" | "account_label" | "supplier_name" | "person_name" | "company_name" | "week_start">) =>
  [n.request_no, n.company_name, n.account_label, n.supplier_name, n.person_name, n.week_start ? `week of ${n.week_start}` : null].filter(Boolean).join(" · ");

export const notificationSummary = async (tx: Tx) => (await tx.q<NotificationSummary>("SELECT * FROM admin_notification_summary()"))[0];
export const notificationList = (tx: Tx, f: NotificationFilters) =>
  tx.q<NotificationRow>("SELECT * FROM admin_notification_list($1,$2,$3,$4::date,$5::date,200)", [f.status, f.type, f.q, f.from, f.to]);

/**
 * What the running system is set to. These come from the environment and the code, so they are shown and not edited here. A setting that holds a secret shows only whether it
 * is set: no value from the environment reaches this list.
 */
export function systemSettings(env: Record<string, string | undefined> = process.env, emailSaved = false) {
  const set = (k: string) => (env[k] ? "Set" : "Not set");
  return [
    { label: "Environment", value: env.NODE_ENV === "production" ? "Production" : "Not production" },
    { label: "Application", value: branding(env).fullName },
    { label: "Two-step sign-in", value: "Optional for everyone. Whoever has turned it on must enter a code at every sign-in" },
    { label: "Session length", value: `${SESSION_HOURS} hours, or ${IDLE_MINUTES} minutes idle` },
    { label: "Account lock", value: `${LOCK_MINUTES} minutes after ${MAX_FAILS} failed sign-ins` },
    { label: "Time zone", value: TIME_ZONE },
    { label: "Encryption key for ID numbers", value: set("APP_ENCRYPTION_KEY") },
    { label: "Encryption key for the SMTP password", value: set("MAIL_ENCRYPTION_KEY") },
    { label: "Email sending", value: emailSaved ? "Configured in Administration" : env.SMTP_URL ? "Configured" : "Not configured" },
    { label: "Document storage folder", value: set("STORAGE_DIR") },
  ];
}
