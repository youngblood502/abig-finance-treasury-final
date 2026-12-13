"use client";
import * as React from "react";
import {
  AlarmClock, Ban, BadgeCheck, Bell, Building2, CalendarClock, CalendarX, CircleCheck, CircleX, ClipboardCheck, ClipboardX, HandCoins, Lock, PencilLine,
  RotateCcw, Send, ShieldCheck, TrendingDown, Undo2, UserRound, ArrowDownLeft, type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ageSince, dtime } from "@/lib/format";
import { FLAG_LABEL, type NotificationItem } from "@/lib/notification-view";
import { cn } from "@/lib/utils";

// The pieces the bell and the Notifications page share, so a notification looks the same in both.

export type Tone = "info" | "success" | "warning" | "danger" | "amber" | "neutral";
/** Each event's icon and colour: blue for things moving on or waiting, green when done, amber/yellow when something needs fixing or came back, red when refused or short. */
export const EVENT_STYLE: Record<string, { icon: LucideIcon; tone: Tone; label: string }> = {
  REQUEST_SUBMITTED: { icon: Send, tone: "info", label: "Submitted" },
  REQUEST_RESTARTED: { icon: RotateCcw, tone: "info", label: "Needs verification again" },
  REQUEST_VERIFIED: { icon: ShieldCheck, tone: "info", label: "Verified" },
  REQUEST_AUTHORIZED: { icon: BadgeCheck, tone: "success", label: "Authenticated" },
  REQUEST_RETURNED: { icon: Undo2, tone: "warning", label: "Returned for correction" },
  REQUEST_REJECTED: { icon: CircleX, tone: "danger", label: "Rejected" },
  REQUEST_ADJUSTED: { icon: PencilLine, tone: "info", label: "Adjusted" },
  REQUEST_CANCELLED: { icon: Ban, tone: "neutral", label: "Cancelled" },
  REQUEST_PAID: { icon: CircleCheck, tone: "success", label: "Paid" },
  REQUEST_OVERDUE: { icon: AlarmClock, tone: "warning", label: "Overdue" },
  REQUEST_SCHEDULE_BLOCKED: { icon: CalendarX, tone: "warning", label: "Not submitted on its date" },
  ACCOUNT_SHORTFALL: { icon: TrendingDown, tone: "danger", label: "Shortfall" },
  ACCOUNT_OPENING_OVERDUE: { icon: CalendarClock, tone: "warning", label: "Opening balance missing" },
  RECONCILIATION_SUBMITTED: { icon: ClipboardCheck, tone: "info", label: "Reconciliation to review" },
  RECONCILIATION_RETURNED: { icon: ClipboardX, tone: "warning", label: "Reconciliation returned" },
  RECONCILIATION_LOCKED: { icon: Lock, tone: "success", label: "Reconciliation locked" },
  SUPPLIER_BANK_DETAILS_PENDING: { icon: Building2, tone: "info", label: "Supplier details to verify" },
  PERSON_DETAILS_PENDING: { icon: UserRound, tone: "info", label: "Person's details to verify" },
  PAYMENT_REVERSED: { icon: RotateCcw, tone: "amber", label: "Debit reversed" },
  PAYMENT_FUNDS_RETURNED: { icon: ArrowDownLeft, tone: "warning", label: "Funds returned" },
  CREDIT_REQUEST_SUBMITTED: { icon: HandCoins, tone: "info", label: "Reversal or return to approve" },
  CREDIT_REQUEST_REJECTED: { icon: CircleX, tone: "danger", label: "Reversal or return request rejected" },
};
const FALLBACK = { icon: Bell, tone: "neutral" as Tone, label: "Notification" };
export const eventStyle = (type: string) => EVENT_STYLE[type] ?? FALLBACK;

const TONE_CLASS: Record<Tone, string> = {
  info: "bg-info-soft text-info", success: "bg-success-soft text-success", warning: "bg-warning-soft text-warning",
  danger: "bg-destructive-soft text-destructive", amber: "bg-amber text-amber-foreground", neutral: "bg-muted text-muted-foreground",
};

/** The event's icon in its colour. The label is for screen readers. */
export function EventIcon({ type, className }: { type: string; className?: string }) {
  const s = eventStyle(type), Icon = s.icon;
  return (
    <span data-slot="event-icon" data-tone={s.tone} className={cn("flex size-8 shrink-0 items-center justify-center rounded-full", TONE_CLASS[s.tone], className)}>
      <Icon className="size-4" aria-hidden="true" /><span className="sr-only">{s.label}</span>
    </span>
  );
}

/** "5 minutes ago", kept current while the page is open; the exact time on hover. */
export function RelativeTime({ at, className }: { at: string; className?: string }) {
  const [, tick] = React.useReducer((x: number) => x + 1, 0);
  React.useEffect(() => { const t = window.setInterval(tick, 60_000); return () => window.clearInterval(t); }, []);
  const d = new Date(at);
  // The server and the browser may be a minute apart: the words may differ, the time they stand for does not.
  return <time dateTime={at} title={dtime(d)} className={className} suppressHydrationWarning>{ageSince(d)}</time>;
}

/** Company, payment reference and who acted, then when. */
export function NotificationMeta({ n, className }: { n: NotificationItem; className?: string }) {
  const parts = [n.company_name, n.request_no, n.actor_name ? `by ${n.actor_name}` : null].filter(Boolean) as string[];
  return (
    <span className={cn("flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground", className)}>
      {parts.map((p, i) => <React.Fragment key={i}><span className="break-words">{p}</span><span aria-hidden="true">·</span></React.Fragment>)}
      <RelativeTime at={n.created_at} />
    </span>
  );
}

/** Rejected and reversed in red and amber, returns in the warning tone: the same colours as the payment's status badge. */
const FLAG_VARIANT: Record<string, "destructive" | "amber" | "warning"> = { REJECTED: "destructive", REVERSED: "amber", PARTIALLY_RETURNED: "warning", FULLY_RETURNED: "warning" };
export function NotificationBadges({ n, compact = false }: { n: NotificationItem; compact?: boolean }) {
  return (
    <>
      {n.actionable && <Badge data-slot="needs-action">{compact ? "Action" : "Needs your action"}</Badge>}
      {n.flag && <Badge variant={FLAG_VARIANT[n.flag]}>{FLAG_LABEL[n.flag]}</Badge>}
      {!compact && !n.read && <Badge variant="secondary">Unread</Badge>}
    </>
  );
}

/** The unread dot, or the same space when read, so titles line up. */
export const UnreadDot = ({ read }: { read: boolean }) => (
  <span aria-hidden="true" data-slot="unread-dot" className={cn("mt-3 size-2 shrink-0 rounded-full", read ? "bg-transparent" : "bg-primary")} />
);
