import type { Tx } from "./db";
import { notificationLink, notificationTitle, type OutboxEvent } from "./notification-text";
import type { DayGroup, NotificationItem } from "./notification-view";
export * from "./notification-view";

// The bell and the Notifications page. Both read the signed-in person's own notifications only, and only those about something they may still
// see: the database decides (my_notification_list, my_notification_counts, my_notification_state, app_visible_notification). Reading, clearing
// (archiving) and restoring go through functions that change only that person's rows. Whether a notification needs the person's action is worked
// out from the workflow when it is read, so an approval waits in its queue whatever happens to its notification.

/** The page's views. */
export type NotificationView = "inbox" | "unread" | "action" | "archived";
export const VIEWS: { key: NotificationView; label: string; empty: string; emptyFiltered: string; description: string }[] = [
  { key: "inbox", label: "Inbox", empty: "You are all caught up", emptyFiltered: "No notifications match", description: "You are told here when a payment you work on moves on, or when something waits for you." },
  { key: "unread", label: "Unread", empty: "Nothing unread", emptyFiltered: "No unread notifications match", description: "Everything has been read. Read ones stay in the inbox until you clear them." },
  { key: "action", label: "Action required", empty: "Nothing waits for you", emptyFiltered: "Nothing waiting for you matches", description: "Requests to verify, authenticate or decide, drafts returned to you and balances to enter show here while they wait." },
  { key: "archived", label: "Archived", empty: "Nothing cleared", emptyFiltered: "No cleared notifications match", description: "Notifications you clear are kept here, and can be restored." },
];

/** The event filter: groups of event types, in the words people use. */
export const EVENT_GROUPS: { key: string; label: string; types: string[] }[] = [
  { key: "approval", label: "Waiting for verification or authentication", types: ["REQUEST_SUBMITTED", "REQUEST_RESTARTED", "REQUEST_VERIFIED"] },
  { key: "decisions", label: "Verified, authenticated, returned or rejected", types: ["REQUEST_VERIFIED", "REQUEST_AUTHORIZED", "REQUEST_RETURNED", "REQUEST_REJECTED", "REQUEST_ADJUSTED", "REQUEST_CANCELLED"] },
  { key: "paid", label: "Paid and reconciled", types: ["REQUEST_PAID", "RECONCILIATION_SUBMITTED", "RECONCILIATION_RETURNED", "RECONCILIATION_LOCKED"] },
  { key: "credits", label: "Reversals and returned funds", types: ["PAYMENT_REVERSED", "PAYMENT_FUNDS_RETURNED", "CREDIT_REQUEST_SUBMITTED", "CREDIT_REQUEST_REJECTED"] },
  { key: "overdue", label: "Overdue and held", types: ["REQUEST_OVERDUE", "REQUEST_SCHEDULE_BLOCKED"] },
  { key: "accounts", label: "Accounts and balances", types: ["ACCOUNT_SHORTFALL", "ACCOUNT_OPENING_OVERDUE", "ACCOUNT_DEACTIVATED", "ACCOUNT_REACTIVATED"] },
  { key: "payees", label: "Payees and companies", types: ["SUPPLIER_BANK_DETAILS_PENDING", "PERSON_DETAILS_PENDING", "SUPPLIER_BANK_DETAILS_DEACTIVATED", "SUPPLIER_BANK_DETAILS_REACTIVATED", "PERSON_BANK_DETAILS_DEACTIVATED", "COMPANY_DEACTIVATED"] },
];

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const CENTER_PAGE = 25;
export interface CenterFilters { view: NotificationView; q: string | null; from: string | null; to: string | null; company: string | null; event: string | null; page: number }
/** The view and filters from the address. Anything that is not a valid value is ignored rather than refused. */
export function centerFilters(get: (key: string) => string | null | undefined): CenterFilters {
  const date = (v: string | null | undefined) => (v && DATE.test(v) && !Number.isNaN(Date.parse(v)) ? v : null);
  let from = date(get("from")), to = date(get("to"));
  if (from && to && from > to) [from, to] = [to, from];
  const company = get("company"), event = get("event"), page = Number(get("page")), q = (get("q") ?? "").replace(/\s+/g, " ").trim();
  // ?status=unread, from the first version of the page, still opens the unread view.
  const view = VIEWS.find((v) => v.key === get("view"))?.key ?? (get("status") === "unread" ? "unread" : "inbox");
  return { view, q: q ? q.slice(0, 100) : null, from, to, company: company && UUID.test(company) ? company : null, event: EVENT_GROUPS.some((g) => g.key === event) ? event! : null,
    page: Number.isInteger(page) && page > 1 && page < 10_000 ? page : 1 };
}
/** The same view and filters as a query string, for tabs, paging links and coming back after an action. */
export const centerQuery = (f: CenterFilters, over: Partial<CenterFilters> = {}) => {
  const g = { ...f, ...over }, p = new URLSearchParams();
  if (g.view !== "inbox") p.set("view", g.view);
  for (const k of ["q", "company", "event", "from", "to"] as const) if (g[k]) p.set(k, g[k]!);
  if (g.page > 1) p.set("page", String(g.page));
  const s = p.toString(); return s ? `?${s}` : "";
};
export const isFiltered = (f: CenterFilters) => !!(f.q || f.from || f.to || f.company || f.event);

export interface NotificationCounts { inbox: number; unread: number; action: number; archived: number }

type Row = { id: string; event_type: string; request_id: string | null; company_name: string | null; payload: OutboxEvent["payload"]; created_at: Date; read_at: Date | null;
  archived_at: Date | null; actionable: boolean; flag: string | null; day_group: DayGroup; total: string };
const item = (r: Row): NotificationItem => ({
  id: r.id, event_type: r.event_type, title: notificationTitle(r), link: notificationLink(r), created_at: new Date(r.created_at).toISOString(),
  read: r.read_at !== null, archived: r.archived_at !== null, company_name: r.company_name, request_no: r.payload.request_no ?? null,
  actor_name: r.payload.actor_name ?? null, reason: r.payload.reason ?? null, actionable: r.actionable, flag: r.flag, group: r.day_group,
});

async function list(tx: Tx, f: Omit<CenterFilters, "page">, limit: number, offset: number) {
  const types = f.event ? EVENT_GROUPS.find((g) => g.key === f.event)!.types : null;
  const rows = await tx.q<Row>("SELECT * FROM my_notification_list($1, $2, $3::date, $4::date, $5::uuid, $6::text[], $7, $8)",
    [f.view.toUpperCase(), f.q, f.from, f.to, f.company, types, limit, offset]);
  return { items: rows.map(item), total: rows.length ? Number(rows[0].total) : 0 };
}
export const loadCounts = async (tx: Tx): Promise<NotificationCounts> => (await tx.q<NotificationCounts>("SELECT * FROM my_notification_counts()"))[0];
/** The unread count and a token that changes whenever the person's notifications change: what the screens poll. */
export const loadState = async (tx: Tx) => (await tx.q<{ unread: number; version: string }>("SELECT * FROM my_notification_state()"))[0];

export interface Center { items: NotificationItem[]; total: number; counts: NotificationCounts; version: string }
export async function loadCenter(tx: Tx, f: CenterFilters): Promise<Center> {
  const { items, total } = await list(tx, f, CENTER_PAGE, (f.page - 1) * CENTER_PAGE);
  return { items, total, counts: await loadCounts(tx), version: (await loadState(tx)).version };
}

export interface Bell { unread: number; action: number; inbox: number; version: string; items: NotificationItem[] }
export const BELL_LIMIT = 12;
/** The bell: the latest of the inbox, what needs action first in each day, with the counts and the refresh token. */
export async function loadBell(tx: Tx, limit = BELL_LIMIT): Promise<Bell> {
  const { items } = await list(tx, { view: "inbox", q: null, from: null, to: null, company: null, event: null }, limit, 0);
  const counts = await loadCounts(tx), state = await loadState(tx);
  return { unread: counts.unread, action: counts.action, inbox: counts.inbox, version: state.version, items };
}

