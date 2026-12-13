import Link from "next/link";
import { Archive, ArchiveRestore, ArrowRight, BellRing, Check, CheckCheck, ListChecks, Search, X } from "lucide-react";
import { Flash } from "@/components";
import { archiveNotification, clearReadNotifications, markAllNotificationsRead, markNotificationRead, openNotification, restoreNotification } from "@/app/actions";
import { TabLinks } from "@/components/layout/tab-links";
import { EventIcon, NotificationBadges, NotificationMeta, UnreadDot } from "@/components/notifications/notification-parts";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterField } from "@/components/ui/filter-bar";
import { Form } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page-header";
import { StatTile } from "@/components/ui/stat-tile";
import { SubmitButton } from "@/components/ui/submit-button";
import { myCompanies } from "@/lib/company-scope";
import { withUser } from "@/lib/db";
import { byDay, CENTER_PAGE, centerFilters, centerQuery, EVENT_GROUPS, isFiltered, loadCenter, QUEUE_EVENTS, VIEWS, type NotificationItem, type NotificationView } from "@/lib/notifications";
import { requireAccess } from "@/lib/rbac";
import { requireMe } from "@/lib/session";
import { cn } from "@/lib/utils";

/** One notification. The title and Open open it (and mark it read); it stays in the list until cleared. */
function Item({ n, back }: { n: NotificationItem; back: string }) {
  const hidden = <><input type="hidden" name="id" value={n.id} /><input type="hidden" name="back" value={back} /></>;
  return (
    <li data-slot="notification" data-actionable={n.actionable || undefined} data-read={n.read || undefined} data-archived={n.archived || undefined}
      className={cn("relative flex flex-col gap-3 p-3 sm:flex-row sm:items-start sm:p-4", n.actionable && "bg-accent/40 before:absolute before:inset-y-2 before:left-0 before:w-1 before:rounded-full before:bg-primary")}>
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <UnreadDot read={n.read} />
        <EventIcon type={n.event_type} className="size-9" />
        <div className="min-w-0 flex-1">
          <Form action={openNotification}>
            {hidden}
            <SubmitButton plain pendingText="Opening…" className={cn("cursor-pointer border-0 bg-transparent p-0 text-left text-sm leading-snug text-foreground underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-none", n.read ? "font-normal" : "font-semibold")}>
              {n.title}
            </SubmitButton>
          </Form>
          <NotificationMeta n={n} className="mt-1" />
          <div className="mt-1.5 flex flex-wrap gap-1.5 empty:hidden"><NotificationBadges n={n} /></div>
          {n.reason && <p className="m-0 mt-1.5 text-sm break-words text-muted-foreground">Reason: {n.reason}</p>}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 pl-16 sm:pl-0">
        <Form action={openNotification}>{hidden}<SubmitButton size="sm" variant="outline" pendingText="Opening…" aria-label={`Open: ${n.title}`}>Open<ArrowRight aria-hidden="true" /></SubmitButton></Form>
        {n.actionable && QUEUE_EVENTS.has(n.event_type) && <Button asChild size="sm" variant="ghost"><Link href="/approvals"><ListChecks aria-hidden="true" />Approvals</Link></Button>}
        {!n.read && !n.archived && (
          <Form action={markNotificationRead}>{hidden}<SubmitButton size="sm" variant="ghost" pendingText="Marking…" aria-label={`Mark as read: ${n.title}`}><Check aria-hidden="true" />Mark read</SubmitButton></Form>
        )}
        {n.archived
          ? <Form action={restoreNotification}>{hidden}<SubmitButton size="sm" variant="ghost" pendingText="Restoring…" aria-label={`Restore: ${n.title}`}><ArchiveRestore aria-hidden="true" />Restore</SubmitButton></Form>
          : <Form action={archiveNotification}>{hidden}<SubmitButton size="sm" variant="ghost" pendingText="Clearing…" aria-label={`Clear: ${n.title}`} title="Clear (moves it to Archived)"><X aria-hidden="true" />Clear</SubmitButton></Form>}
      </div>
    </li>
  );
}

export default async function Notifications({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams; const me = await requireMe(); requireAccess(me, "/notifications");
  const f = centerFilters((k) => sp[k]);
  const [center, companies] = await Promise.all([withUser(me.id, (tx) => loadCenter(tx, f)), myCompanies(me.id)]);
  const { counts } = center;
  const back = `/notifications${centerQuery(f)}`;
  const pages = Math.max(1, Math.ceil(center.total / CENTER_PAGE));
  const filtered = isFiltered(f);
  const view = VIEWS.find((v) => v.key === f.view)!;
  const readInInbox = Math.max(0, counts.inbox - counts.unread);
  const viewHref = (key: NotificationView) => `/notifications${centerQuery(f, { view: key, page: 1 })}`;
  const plainView = `/notifications${f.view !== "inbox" ? `?view=${f.view}` : ""}`;
  return (
    <>
      <PageHeader title="Notifications" description="What happened to the payments and accounts you work on, and what waits for you. Opening one marks it read; clear it when you are done."
        action={(counts.unread > 0 || readInInbox > 0) ? (
          <div className="flex flex-wrap gap-2">
            {counts.unread > 0 && <Form action={markAllNotificationsRead}><input type="hidden" name="back" value={back} /><SubmitButton variant="outline" pendingText="Marking…"><CheckCheck aria-hidden="true" />Mark all as read</SubmitButton></Form>}
            {readInInbox > 0 && <Form action={clearReadNotifications}><input type="hidden" name="back" value={back} /><SubmitButton variant="outline" pendingText="Clearing…"><Archive aria-hidden="true" />Clear all read</SubmitButton></Form>}
          </div>
        ) : undefined} />
      <Flash sp={sp} />
      <div data-slot="stat-grid" className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Inbox" value={counts.inbox} hint="Not cleared" href={viewHref("inbox")} />
        <StatTile label="Unread" value={counts.unread} href={viewHref("unread")} />
        <StatTile label="Action required" value={counts.action} hint={counts.action > 0 ? "Waiting for you" : "Nothing waiting"} href={viewHref("action")} tone={counts.action > 0 ? "warning" : "default"} />
        <StatTile label="Archived" value={counts.archived} hint="Cleared, can be restored" href={viewHref("archived")} />
      </div>
      <TabLinks label="Notification views" active={f.view} tabs={VIEWS.map((v) => ({ key: v.key, href: viewHref(v.key), title: `${v.label} (${counts[v.key]})` }))} />
      <Form method="get" action="/notifications" aria-label="Search and filter notifications" className="mb-3 grid grid-cols-2 gap-3 rounded-xl border bg-card p-3 sm:p-4 lg:grid-cols-6">
        {f.view !== "inbox" && <input type="hidden" name="view" value={f.view} />}
        <FilterField label="Search" className="col-span-2">
          <span className="relative block">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input type="search" name="q" defaultValue={f.q ?? ""} maxLength={100} placeholder="Reference, person, payee or reason" className="h-9 w-full pl-8" />
          </span>
        </FilterField>
        <FilterField label="Company" className="col-span-2 sm:col-span-1"><select name="company" defaultValue={f.company ?? ""}><option value="">All my companies</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></FilterField>
        <FilterField label="Event" className="col-span-2 sm:col-span-1"><select name="event" defaultValue={f.event ?? ""}><option value="">All events</option>{EVENT_GROUPS.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}</select></FilterField>
        <FilterField label="From"><input type="date" name="from" defaultValue={f.from ?? ""} /></FilterField>
        <FilterField label="To"><input type="date" name="to" defaultValue={f.to ?? ""} /></FilterField>
        <div className="col-span-2 flex items-end gap-2 lg:col-span-6"><Button type="submit">Apply</Button>{filtered && <Button asChild variant="ghost"><Link href={plainView}>Clear filters</Link></Button>}</div>
      </Form>
      <p className="m-0 mb-3 text-sm text-muted-foreground" role="status" aria-live="polite">
        {center.total} in {view.label}{filtered ? " match" : ""}{pages > 1 ? ` · page ${f.page} of ${pages}` : ""}
      </p>
      {center.items.length === 0
        ? <EmptyState icon={f.view === "archived" ? Archive : BellRing} title={filtered ? view.emptyFiltered : view.empty} description={filtered ? "Try other filters, or clear them." : view.description} />
        : f.view === "archived"
          ? <section aria-label="Cleared notifications"><ul className="m-0 list-none divide-y overflow-hidden rounded-xl border bg-card p-0">{center.items.map((n) => <Item key={n.id} n={n} back={back} />)}</ul></section>
          : <div className="flex flex-col gap-4">
            {byDay(center.items).map((g) => (
              <section key={g.group} aria-labelledby={`day-${g.group}`}>
                <h2 id={`day-${g.group}`} className="m-0 mb-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase">{g.label}</h2>
                <ul className="m-0 list-none divide-y overflow-hidden rounded-xl border bg-card p-0">{g.items.map((n) => <Item key={n.id} n={n} back={back} />)}</ul>
              </section>
            ))}
          </div>}
      {pages > 1 && (
        <nav aria-label="Pages" className="mt-3 flex items-center justify-between gap-2 text-sm">
          {f.page > 1 ? <Button asChild variant="outline" size="sm"><Link href={`/notifications${centerQuery(f, { page: f.page - 1 })}`}>Newer</Link></Button> : <span />}
          <span className="text-muted-foreground">Page {f.page} of {pages}</span>
          {f.page < pages ? <Button asChild variant="outline" size="sm"><Link href={`/notifications${centerQuery(f, { page: f.page + 1 })}`}>Older</Link></Button> : <span />}
        </nav>
      )}
    </>
  );
}
