import Link from "next/link";
import { ArrowRight, CalendarClock, CircleCheckBig, Clock3, Wallet } from "lucide-react";
import { Flash, ShortfallChip } from "@/components";
import { CashPositionChart, CompanyCashChart, MonthlyActivityChart, StatusChart } from "@/components/dashboard/charts";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable, type DataColumn, type DataRow } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatGrid, StatTile } from "@/components/ui/stat-tile";
import { StatusBadge } from "@/components/ui/status-badge";
import { companyScope, myCompanies } from "@/lib/company-scope";
import {
  accountRows, ACTIVITY_MONTHS, approvalQueue, cashByCompany, dashboardSections, DECISION_LABEL, monthlyActivity, OBLIGATION_LIMIT, ownerCashHint, ownerCashLabel, OWNER_CASH_NOTE,
  recentDecisions, recentRequests, requestCounts, requestsTitle, returnedDrafts, scopeName, SHARED_REQUESTS_NOTE, SHARED_RESERVED_HINT, upcomingObligations, weekOutflow, weekRows, type QueueRow,
} from "@/lib/dashboard";
import { withUser } from "@/lib/db";
import { accountPlace, ageSince, dstr, dtime, etb } from "@/lib/format";
import { scopeText } from "@/lib/nav";
import { PAYEE_HIDDEN } from "@/lib/requests";
import { currentUserId, requireMe } from "@/lib/session";

const Section = ({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) => (
  <section className="mt-8 first:mt-0">
    <div className="mb-3"><h2 className="m-0 text-lg font-semibold">{title}</h2>{description && <p className="m-0 mt-0.5 text-sm text-muted-foreground">{description}</p>}</div>
    {children}
  </section>
);
const Panel = ({ children }: { children: React.ReactNode }) => <div className="mb-3 rounded-xl border bg-card p-4">{children}</div>;
/** A list card in the activity area: a title, an optional link to the full list, and its rows. */
const ListCard = ({ title, description, href, linkText, children }: { title: string; description: string; href?: string; linkText?: string; children: React.ReactNode }) => (
  <section className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4">
    <header className="flex items-start justify-between gap-3">
      <div><h2 className="m-0 text-base font-semibold">{title}</h2><p className="m-0 mt-0.5 text-xs text-muted-foreground">{description}</p></div>
      {href && <Link href={href} className="inline-flex shrink-0 items-center gap-1 text-sm font-medium">{linkText}<ArrowRight className="size-3.5" aria-hidden="true" /></Link>}
    </header>
    {children}
  </section>
);

const QUEUE_COLUMNS: DataColumn[] = [
  { key: "request", header: "Request", primary: true, sortable: true }, { key: "company", header: "Company", sortable: true }, { key: "payee", header: "Payee", sortable: true },
  { key: "amount", header: "Amount", align: "right", sortable: true }, { key: "waiting", header: "Waiting", sortable: true },
];
const queueTable = (list: QueueRow[], caption: string, now: Date) => {
  const rows: DataRow[] = list.map((r) => ({
    id: r.request_id, sort: { request: r.request_no, company: r.company, payee: r.payee ?? "", amount: Number(r.total_amount), waiting: r.waiting_since.getTime() },
    cells: { request: <Link href={`/requests/${r.request_id}`}>{r.request_no}</Link>, company: r.company, payee: r.payee, amount: etb(r.total_amount), waiting: ageSince(r.waiting_since, now) },
  }));
  return <DataTable caption={caption} columns={QUEUE_COLUMNS} rows={rows} pageSize={10} emptyMessage="Nothing is waiting for you." />;
};

export default async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams; const uid = await currentUserId(); const me = await requireMe();
  const companies = await myCompanies(uid);
  const company = await companyScope(uid), show = dashboardSections(me), now = new Date(), companyName = scopeName(company, companies);
  // Everything is read through row-level security, so each person sees only the companies and accounts they belong to.
  // Each figure is read only for those whose role shows the part of the dashboard it belongs to.
  const d = await withUser(uid, async (tx) => ({
    accounts: show.cash ? await accountRows(tx, company) : [],
    weeks: show.prepare ? await weekRows(tx, company) : [],
    counts: show.requests ? await requestCounts(tx, company) : [],
    queue: show.verify || show.authenticate ? await approvalQueue(tx, company) : [],
    returned: show.prepare ? await returnedDrafts(tx, company) : [],
    cash: show.cash ? await cashByCompany(tx, company) : [],
    outflow: show.authenticate ? await weekOutflow(tx, company) : null,
    months: show.requests ? await monthlyActivity(tx, company) : [],
    obligations: show.requests ? await upcomingObligations(tx, company) : [],
    recent: show.requests ? await recentRequests(tx, company) : [],
    decisions: show.requests ? await recentDecisions(tx, company) : [],
  }));
  const count = (s: string) => d.counts.find((c) => c.state === s), n = (s: string) => count(s)?.n ?? 0, amount = (s: string) => Number(count(s)?.amount ?? 0);
  const active = d.accounts.filter((a) => a.is_active);
  const total = (k: "current_balance" | "reserved_balance" | "available_balance") => active.reduce((t, a) => t + Number(a[k]), 0);
  const shortfall = active.filter((a) => Number(a.shortfall_amount) > 0), hasShared = active.some((a) => a.companies.length > 1);
  const toCheck = d.weeks.filter((w) => w.can_check), noOpening = toCheck.filter((w) => !w.has_opening);
  const outstanding = d.weeks.reduce((t, w) => t + w.outstanding_count, 0), overdue = d.weeks.reduce((t, w) => t + w.overdue_count, 0);
  const verifying = d.queue.filter((q) => q.stage === "VERIFICATION"), authenticating = d.queue.filter((q) => q.stage === "AUTHORIZATION");
  const today = dstr(now), scope = scopeText(companies, company);
  const due = d.obligations.filter((o) => o.kind === "DUE"), scheduled = d.obligations.filter((o) => o.kind === "SCHEDULED");
  const sum = (rows: { amount: string }[]) => rows.reduce((t, r) => t + Number(r.amount), 0);
  const ownerCompanies = d.cash.map((c) => c.company), ownerCash = show.authenticate ? d.cash : [];

  const accountColumns: DataColumn[] = [
    { key: "account", header: "Account", primary: true, sortable: true }, { key: "companies", header: "Companies" }, { key: "current", header: "Current", align: "right", sortable: true },
    { key: "reserved", header: "Reserved", align: "right", sortable: true }, { key: "available", header: "Available", align: "right", sortable: true }, { key: "updated", header: "Updated", sortable: true },
  ];
  const accountTable: DataRow[] = d.accounts.map((a) => ({
    id: a.id, sort: { account: a.account_label, current: Number(a.current_balance), reserved: Number(a.reserved_balance), available: Number(a.available_balance), updated: a.balance_updated_at?.getTime() ?? "" },
    cells: {
      account: <><b>{a.account_label}</b><div className="text-xs font-normal text-muted-foreground">{accountPlace({ account_kind: a.account_kind, bank_name: a.bank_name, account_last4: a.account_last4, wallet_phone: a.wallet_phone })}{!a.is_active && " · inactive"}</div><ShortfallChip amount={a.shortfall_amount} /></>,
      companies: <span className="flex flex-wrap gap-1">{a.companies.map((c) => <Badge variant="outline" key={c}>{c}</Badge>)}</span>,
      current: etb(a.current_balance), reserved: etb(a.reserved_balance), available: <b>{etb(a.available_balance)}</b>,
      updated: a.balance_updated_at ? dtime(a.balance_updated_at) : <Badge variant="warning">No balance entered</Badge>,
    },
  }));
  const checkColumns: DataColumn[] = [
    { key: "account", header: "Account", primary: true, sortable: true }, { key: "opening", header: "This week's opening" }, { key: "last", header: "Last figure", sortable: true }, { key: "outstanding", header: "Outstanding", align: "right", sortable: true },
  ];
  const checkTable: DataRow[] = toCheck.map((w) => ({
    id: w.account_id, sort: { account: w.account_label, last: w.last_figure_at?.getTime() ?? "", outstanding: w.outstanding_count },
    cells: {
      account: <Link href={`/treasury/${w.account_id}`}>{w.account_label}</Link>,
      opening: w.has_opening ? "Recorded" : <Badge variant="warning">Not recorded</Badge>,
      last: w.last_figure_at ? ageSince(w.last_figure_at, now) : "Never",
      outstanding: <>{w.outstanding_count}{w.overdue_count > 0 && <Badge variant="destructive" className="ml-2">{w.overdue_count} over 14 days</Badge>}</>,
    },
  }));

  return (
    <div data-page-wide>
      <PageHeader title="Dashboard" description={`${scope ? (scope.all ? "All your companies" : scope.label) : "Your access"} · Figures as of ${dtime(now)}. Balances are the last recorded figures, not live bank balances.`}
        action={show.newRequest ? <Button asChild><Link href="/requests/new">New payment request</Link></Button> : undefined} />
      <Flash sp={sp} />

      {(show.cash || show.requests) && (
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Key figures" role="group">
          {show.cash && <KpiCard icon={Wallet} label="Available cash" value={etb(total("available_balance"))} secondary={`of ${etb(total("current_balance"))} recorded`}
            hint={`Free to reserve after reservations and minimum buffers, on ${active.length} active account${active.length === 1 ? "" : "s"} you can see. A shared account counts once.`} href="/accounts" tone={shortfall.length > 0 ? "destructive" : "default"} />}
          {show.requests && <KpiCard icon={Clock3} label="Pending approval" value={etb(amount("RESERVED") + amount("VERIFIED"))} secondary={`${n("RESERVED") + n("VERIFIED")} request${n("RESERVED") + n("VERIFIED") === 1 ? "" : "s"}`}
            hint="Reserved or Verified: funds are reserved and the request waits for verification or authentication. Nothing is paid yet." href="/requests?state=RESERVED" />}
          {show.requests && <KpiCard icon={CircleCheckBig} label="Approved, not yet paid" value={etb(amount("AUTHENTICATED"))} secondary={`${n("AUTHENTICATED")} request${n("AUTHENTICATED") === 1 ? "" : "s"}`}
            hint="Authenticated: debited from the system balance, waiting for the bank statement to confirm payment." href="/requests?state=AUTHENTICATED" tone={n("AUTHENTICATED") > 0 ? "warning" : "default"} />}
          {show.requests && <KpiCard icon={CalendarClock} label="Scheduled obligations" value={etb(amount("SCHEDULED"))} secondary={`${n("SCHEDULED")} request${n("SCHEDULED") === 1 ? "" : "s"}`}
            hint="Scheduled: submitted automatically on their dates. Nothing is reserved or paid for them yet." href="/requests?state=SCHEDULED" />}
        </div>
      )}

      {(show.prepare || show.verify || show.authenticate) && (
        <div className="mb-8">
        {show.prepare && (
          <Section title="Your week" description="Openings, balance checks, outstanding payments and your drafts.">
            <StatGrid>
              <StatTile label="Accounts with no opening" value={noOpening.length} tone={noOpening.length > 0 ? "warning" : "default"} href="/treasury" />
              <StatTile label="Outstanding payments" value={outstanding} hint={`Authenticated, not yet Paid · ${overdue} over 14 days`} tone={overdue > 0 ? "destructive" : "default"} href="/treasury" />
              <StatTile label="Your drafts" value={n("DRAFT")} href="/requests?state=DRAFT" />
              <StatTile label="Returned to you" value={d.returned.length} tone={d.returned.length > 0 ? "warning" : "default"} href={d.returned.length > 0 ? "#returned" : undefined} />
            </StatGrid>
            {d.returned.length > 0 && <div id="returned" className="scroll-mt-20"><Panel><b>Returned requests</b>
              <ul className="m-0 mt-2 list-none p-0">{d.returned.map((r) => <li key={r.id} className="border-t py-2 text-sm first:border-t-0"><Link href={`/requests/${r.id}/edit`}>{r.request_no}</Link> <span className="text-muted-foreground">({etb(r.total_amount)}, {ageSince(r.returned_at, now)})</span><div>{r.reason}</div></li>)}</ul></Panel></div>}
            {toCheck.length > 0 && <Panel><DataTable caption="Accounts to check" columns={checkColumns} rows={checkTable} pageSize={10} /></Panel>}
          </Section>
        )}

        {show.verify && (
          <Section title="To verify" description="Reserved requests waiting for a Finance Manager.">
            <Panel>{queueTable(verifying, "Requests waiting for verification", now)}</Panel>
            {shortfall.length > 0 && <Panel><b>Accounts in shortfall</b><div className="mt-2 flex flex-col gap-1">{shortfall.map((a) => <div key={a.id} className="text-sm"><Link href="/accounts">{a.account_label}</Link> <ShortfallChip amount={a.shortfall_amount} /></div>)}</div></Panel>}
          </Section>
        )}

        {show.authenticate && (
          <Section title="To authenticate" description="Verified requests waiting for an Owner.">
            <Panel>{queueTable(authenticating, "Requests waiting for authentication", now)}</Panel>
            <StatGrid>
              <StatTile label="Outflow this week" value={etb(d.outflow?.total)} hint={`${d.outflow?.n ?? 0} authenticated since Monday`} />
              {ownerCash.map((c) => <StatTile key={c.company} label={ownerCashLabel(c.company)} value={etb(c.current)} hint={ownerCashHint(c.available)} />)}
            </StatGrid>
            {ownerCash.length > 0 && <p className="m-0 text-sm text-muted-foreground">{OWNER_CASH_NOTE}</p>}
          </Section>
        )}
        </div>
      )}

      {(show.cash || show.requests) && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
          {show.cash && <div className={show.requests ? "min-w-0 lg:col-span-3" : "min-w-0 lg:col-span-5"}><CashPositionChart accounts={d.accounts} /></div>}
          {show.requests && <div className={show.cash ? "min-w-0 lg:col-span-2" : "min-w-0 lg:col-span-5"}><StatusChart counts={d.counts} /></div>}
          {show.requests && <div className={show.cash ? "min-w-0 lg:col-span-3" : "min-w-0 lg:col-span-5"}><MonthlyActivityChart months={d.months} /></div>}
          {show.cash && <div className={show.requests ? "min-w-0 lg:col-span-2" : "min-w-0 lg:col-span-5"}><CompanyCashChart companies={d.cash} note={OWNER_CASH_NOTE} /></div>}
        </div>
      )}

      {show.requests && (
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
          <ListCard title="Upcoming obligations" description={`Next 30 days and overdue: ${etb(sum(due))} due on ${due.length} reserved installment${due.length === 1 ? "" : "s"}; ${etb(sum(scheduled))} on ${scheduled.length} scheduled request${scheduled.length === 1 ? "" : "s"}.`}
            href="/requests?state=SCHEDULED" linkText="Scheduled">
            {d.obligations.length === 0 ? <EmptyState icon={CalendarClock} title="Nothing falls due in the next 30 days" className="py-6" /> : (
              <ul className="m-0 flex list-none flex-col divide-y p-0">
                {d.obligations.slice(0, OBLIGATION_LIMIT).map((o) => (
                  <li key={`${o.kind}-${o.request_id}-${o.seq ?? 0}`} className="flex items-start justify-between gap-3 py-2 text-sm">
                    <div className="min-w-0">
                      <Link href={`/requests/${o.request_id}`} className="font-medium">{o.request_no}</Link>{o.seq !== null && <span className="text-muted-foreground"> · installment {o.seq}</span>}
                      <div className="truncate text-xs text-muted-foreground">{o.company} · {o.payee ?? PAYEE_HIDDEN}</div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="tabular-nums">{etb(o.amount)}</div>
                      <div className="text-xs text-muted-foreground">{o.kind === "SCHEDULED" ? "Submits " : o.date < today ? "Was due " : "Due "}{o.date}{o.date < today && o.kind === "DUE" && <Badge variant="destructive" className="ml-1">Overdue</Badge>}</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {d.obligations.length > OBLIGATION_LIMIT && <p className="m-0 text-xs text-muted-foreground">{d.obligations.length - OBLIGATION_LIMIT} more; the totals above include them.</p>}
          </ListCard>

          <ListCard title="Recent payment requests" description="The newest requests you can see." href="/requests" linkText="All requests">
            {d.recent.length === 0 ? <EmptyState title="No payment requests yet" className="py-6" action={show.newRequest ? <Button asChild size="sm"><Link href="/requests/new">New payment request</Link></Button> : undefined} /> : (
              <ul className="m-0 flex list-none flex-col divide-y p-0">
                {d.recent.map((r) => (
                  <li key={r.id} className="flex items-start justify-between gap-3 py-2 text-sm">
                    <div className="min-w-0">
                      <Link href={`/requests/${r.id}`} className="font-medium">{r.request_no}</Link>
                      <div className="truncate text-xs text-muted-foreground">{r.company} · {r.payee ?? PAYEE_HIDDEN}</div>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1"><span className="tabular-nums">{etb(r.total_amount)}</span><StatusBadge state={r.workflow_state} /></div>
                  </li>
                ))}
              </ul>
            )}
          </ListCard>

          <ListCard title="Approval activity" description="The latest workflow decisions on requests you can see.">
            {d.decisions.length === 0 ? <EmptyState title="No decisions yet" className="py-6" /> : (
              <ol className="m-0 flex list-none flex-col divide-y p-0">
                {d.decisions.map((e, i) => (
                  <li key={`${e.request_id}-${i}`} className="flex items-start justify-between gap-3 py-2 text-sm">
                    <div className="min-w-0">
                      <span className="font-medium">{DECISION_LABEL[e.action] ?? e.action}</span> <Link href={`/requests/${e.request_id}`}>{e.request_no}</Link>
                      <div className="truncate text-xs text-muted-foreground">{e.company}{e.actor ? ` · ${e.actor}` : ""}</div>
                    </div>
                    <div className="shrink-0 text-right"><div className="tabular-nums">{etb(e.amount)}</div><div className="text-xs text-muted-foreground">{ageSince(e.occurred_at, now)}</div></div>
                  </li>
                ))}
              </ol>
            )}
          </ListCard>
        </div>
      )}

      <div className="mt-8">
        {show.cash && (
          <Section title="Cash across your accounts" description={ownerCompanies.length > 0 ? `Accounts owned by ${ownerCompanies.join(", ")}, as far as you can see them.` : undefined}>
            <p className="m-0 mb-3 text-sm text-muted-foreground">{active.length} active account{active.length === 1 ? "" : "s"}; a shared account is counted once.{hasShared ? ` Reserved: ${SHARED_RESERVED_HINT.toLowerCase()}.` : ""}</p>
            <Panel><DataTable caption="Bank accounts" columns={accountColumns} rows={accountTable} pageSize={10} emptyMessage="No bank accounts are available to you."
              totals={{ account: "Total", current: etb(total("current_balance")), reserved: etb(total("reserved_balance")), available: etb(total("available_balance")) }} /></Panel>
          </Section>
        )}

        {show.requests && (
          <Section title={requestsTitle(companyName)}>
            <StatGrid>
              <StatTile label="Paid" value={n("PAID")} hint={etb(amount("PAID"))} href="/requests?state=PAID" />
            </StatGrid>
            {show.cash && hasShared && <p className="m-0 text-sm text-muted-foreground">{SHARED_REQUESTS_NOTE}</p>}
            <p className="m-0 mt-1 text-sm text-muted-foreground">Monthly activity covers the last {ACTIVITY_MONTHS} months.</p>
          </Section>
        )}

        {!show.requests && !show.cash && <Panel>Your role has no dashboard content. Ask an administrator to give you access.</Panel>}
      </div>
    </div>
  );
}
