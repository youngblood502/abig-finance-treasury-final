"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ArrowRight, Bell as BellIcon, CheckCheck, LoaderCircle, Archive, X } from "lucide-react";
import { archiveNotification, clearReadNotifications, markAllNotificationsRead, openNotification } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Form } from "@/components/ui/form";
import { SubmitButton, useSubmitGuard } from "@/components/ui/submit-button";
import { EventIcon, NotificationBadges, NotificationMeta, UnreadDot } from "@/components/notifications/notification-parts";
import { useLiveUnread, useNotificationRefresh } from "@/components/notifications/notification-store";
import { byDay, type NotificationItem } from "@/lib/notification-view";
import { cn } from "@/lib/utils";

/** The bell's data, from the server (lib/notifications.ts loadBell). */
export interface BellData { unread: number; action: number; inbox: number; version: string; items: NotificationItem[] }

/** A submit button that is also a menu item: guarded like every other submit button, with a spinner while it runs. */
const MenuSubmit = React.forwardRef<HTMLButtonElement, React.ComponentProps<"button"> & { busyLabel?: string; spinnerOnly?: boolean }>(
  function MenuSubmit({ children, onClick, className, busyLabel = "Opening…", spinnerOnly = false, ...props }, ref) {
    const g = useSubmitGuard(onClick);
    const busy = g.pending && g.pressed;
    return (
      <button ref={ref} {...props} type="submit" disabled={g.pending} aria-busy={busy || undefined} onClick={g.guard} className={className}>
        {busy && spinnerOnly ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : children}
        {busy && !spinnerOnly && <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground"><LoaderCircle className="size-3 animate-spin" aria-hidden="true" />{busyLabel}</span>}
      </button>
    );
  });

function Row({ n, back }: { n: NotificationItem; back: string }) {
  return (
    <li data-slot="bell-item" data-actionable={n.actionable || undefined} data-read={n.read || undefined}
      className={cn("group/row relative flex items-stretch gap-1 rounded-md", n.actionable && "bg-accent/40 before:absolute before:inset-y-1 before:left-0 before:w-[3px] before:rounded-full before:bg-primary")}>
      <Form action={openNotification} className="min-w-0 flex-1">
        <input type="hidden" name="id" value={n.id} />
        <DropdownMenuItem asChild onSelect={(e) => e.preventDefault()}>
          <MenuSubmit className="flex w-full items-start gap-2.5 py-2 pr-1 pl-2.5 text-left whitespace-normal disabled:opacity-60" aria-label={`${n.read ? "" : "Unread: "}${n.title}`}>
            <UnreadDot read={n.read} />
            <EventIcon type={n.event_type} />
            <span className="min-w-0 flex-1">
              <span className={cn("block text-sm leading-snug", n.read ? "text-muted-foreground" : "font-semibold text-foreground")}>{n.title}</span>
              <NotificationMeta n={n} className="mt-0.5" />
              {(n.actionable || n.flag) && <span className="mt-1 flex flex-wrap gap-1"><NotificationBadges n={n} compact /></span>}
            </span>
          </MenuSubmit>
        </DropdownMenuItem>
      </Form>
      <Form action={archiveNotification} className="flex shrink-0 items-start">
        <input type="hidden" name="id" value={n.id} /><input type="hidden" name="back" value={back} />
        <DropdownMenuItem asChild onSelect={(e) => e.preventDefault()}>
          <MenuSubmit spinnerOnly aria-label={`Clear: ${n.title}`} title="Clear (moves it to Archived)"
            className="mt-1.5 size-8 justify-center p-0 text-muted-foreground hover:text-foreground disabled:opacity-60">
            <X className="size-4" aria-hidden="true" />
          </MenuSubmit>
        </DropdownMenuItem>
      </Form>
    </li>
  );
}

/** The bell: the latest notifications, what needs action first in each day. Opening one marks it read and keeps it in the list. */
export function NotificationBell({ bell }: { bell: BellData }) {
  // useSearchParams needs a Suspense boundary; until it is ready, actions come back to the page without its query.
  return <React.Suspense fallback={<BellMenu bell={bell} search="" />}><WithSearch bell={bell} /></React.Suspense>;
}
function WithSearch({ bell }: { bell: BellData }) { const s = useSearchParams(); return <BellMenu bell={bell} search={s.size ? `?${s.toString()}` : ""} />; }

function BellMenu({ bell, search }: { bell: BellData; search: string }) {
  const back = `${usePathname()}${search}`;
  useNotificationRefresh(bell.version, bell.unread);
  const live = useLiveUnread();
  const unread = live ?? bell.unread;
  const count = unread > 99 ? "99+" : String(unread);
  const readInInbox = Math.max(0, bell.inbox - bell.unread);
  const label = ["Notifications", unread > 0 ? `${unread} unread` : null, bell.action > 0 ? `${bell.action} need your action` : null].filter(Boolean).join(", ");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={label} data-slot="notification-bell">
          <BellIcon />
          {unread > 0 && <span aria-hidden="true" data-slot="bell-count" className="absolute top-1 right-1 min-w-4 rounded-full bg-destructive px-1 text-[10px] leading-4 font-semibold text-destructive-foreground">{count}</span>}
          {unread === 0 && bell.action > 0 && <span aria-hidden="true" className="absolute top-1.5 right-1.5 size-2 rounded-full bg-primary" />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="flex w-[min(26rem,calc(100vw-1rem))] flex-col p-0" aria-label="Notifications">
        <div className="flex items-start justify-between gap-2 px-3 pt-3 pb-2">
          <div className="min-w-0">
            <p className="m-0 text-sm font-semibold">Notifications</p>
            <p className="m-0 text-xs text-muted-foreground" data-slot="bell-summary">
              {unread} unread{bell.action > 0 ? <> · <span className="font-medium text-primary">{bell.action} need{bell.action === 1 ? "s" : ""} your action</span></> : null}
            </p>
          </div>
          {unread > 0 && (
            <Form action={markAllNotificationsRead}>
              <input type="hidden" name="back" value={back} />
              <SubmitButton size="sm" variant="ghost" pendingText="Marking…" className="h-8 px-2 text-xs"><CheckCheck aria-hidden="true" />Mark all as read</SubmitButton>
            </Form>
          )}
        </div>
        <DropdownMenuSeparator className="mx-0 my-0" />
        <div className="max-h-[min(28rem,65vh)] overflow-y-auto p-1">
          {bell.items.length === 0
            ? <div className="flex flex-col items-center gap-1 px-4 py-8 text-center"><BellIcon className="size-6 text-muted-foreground" aria-hidden="true" /><p className="m-0 text-sm font-semibold">You are all caught up</p><p className="m-0 text-xs text-muted-foreground">New notifications show here.</p></div>
            : byDay(bell.items).map((g) => (
              <section key={g.group} aria-label={g.label}>
                <DropdownMenuLabel className="px-2.5 pt-2 pb-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{g.label}</DropdownMenuLabel>
                <ul className="m-0 flex list-none flex-col gap-0.5 p-0">{g.items.map((n) => <Row key={n.id} n={n} back={back} />)}</ul>
              </section>
            ))}
        </div>
        <DropdownMenuSeparator className="mx-0 my-0" />
        <div className="flex items-center justify-between gap-2 p-1">
          <DropdownMenuItem asChild className="w-auto font-medium text-primary">
            <Link href="/notifications">View all notifications<ArrowRight aria-hidden="true" /></Link>
          </DropdownMenuItem>
          {readInInbox > 0 && (
            <Form action={clearReadNotifications}>
              <input type="hidden" name="back" value={back} />
              <DropdownMenuItem asChild onSelect={(e) => e.preventDefault()}>
                <MenuSubmit busyLabel="Clearing…" className="w-auto text-muted-foreground"><Archive aria-hidden="true" />Clear all read</MenuSubmit>
              </DropdownMenuItem>
            </Form>
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
