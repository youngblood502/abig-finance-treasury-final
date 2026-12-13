// What the bell (in the browser) and the Notifications page share: no server code, so the browser bundle stays small.

export type DayGroup = "TODAY" | "YESTERDAY" | "EARLIER";
export const DAY_GROUP_LABEL: Record<DayGroup, string> = { TODAY: "Today", YESTERDAY: "Yesterday", EARLIER: "Earlier" };

/** Events whose action is taken from an approval queue: the notification also offers that queue. */
export const QUEUE_EVENTS = new Set(["REQUEST_SUBMITTED", "REQUEST_RESTARTED", "REQUEST_VERIFIED", "CREDIT_REQUEST_SUBMITTED"]);

/** What a payment's flag says. */
export const FLAG_LABEL: Record<string, string> = { REJECTED: "Rejected", REVERSED: "Debit reversed", PARTIALLY_RETURNED: "Partly returned", FULLY_RETURNED: "Fully returned" };

/** One notification as the screens show it. Plain values only, so it can go to the bell in the browser. */
export interface NotificationItem {
  id: string; event_type: string; title: string; link: string; created_at: string; read: boolean; archived: boolean;
  company_name: string | null; request_no: string | null; actor_name: string | null; reason: string | null;
  actionable: boolean; flag: string | null; group: DayGroup;
}

/** Items in their day groups, in the order given. */
export function byDay(items: NotificationItem[]): { group: DayGroup; label: string; items: NotificationItem[] }[] {
  const out: { group: DayGroup; label: string; items: NotificationItem[] }[] = [];
  for (const n of items) {
    const last = out.at(-1);
    if (last?.group === n.group) last.items.push(n); else out.push({ group: n.group, label: DAY_GROUP_LABEL[n.group], items: [n] });
  }
  return out;
}
