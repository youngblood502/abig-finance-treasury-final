import * as React from "react";
import Link from "next/link";
import { BarChart3, Landmark, PieChart, Wallet } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { compactEtb, monthLabel, niceMax, pct, ticks } from "@/lib/chart";
import { cashParts, STATE_ORDER, type AccountRow, type CompanyCash, type MonthActivity, type StateCount } from "@/lib/dashboard";
import { dtime, etb, STATUS_SHORT } from "@/lib/format";
import { cn } from "@/lib/utils";
import { HoverTips } from "./hover-tips";

// The dashboard's charts: plain HTML drawn on the server from figures the page already read through row-level security. No chart library.
// Colours: chart-1..3 in fixed order (validated for colour-blind separation in both themes). Every chart has a legend when it has two or
// more series, a tooltip on hover and keyboard focus, and its figures in a table underneath, so nothing depends on colour alone.

const SERIES = { 1: "var(--chart-1)", 2: "var(--chart-2)", 3: "var(--chart-3)", track: "var(--chart-track)" } as const;

function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <ul aria-label="Legend" className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-xs text-muted-foreground">
      {items.map((i) => <li key={i.label} className="flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5 rounded-[3px]" style={{ background: i.color }} />{i.label}</li>)}
    </ul>
  );
}

/** A chart's frame: what it shows, its legend, the chart, a note on the figures, and the figures as a table. */
export function ChartCard({ title, description, legend, table, note, className, children }: {
  title: string; description: string; legend?: { label: string; color: string }[]; table?: React.ReactNode; note?: React.ReactNode; className?: string; children: React.ReactNode;
}) {
  return (
    <section data-slot="chart-card" className={cn("@container flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4", className)}>
      <header>
        <h2 className="m-0 text-base font-semibold">{title}</h2>
        <p className="m-0 mt-0.5 text-xs text-muted-foreground">{description}</p>
      </header>
      {legend && legend.length > 1 && <Legend items={legend} />}
      <HoverTips className="min-w-0">{children}</HoverTips>
      {note && <p className="m-0 text-xs text-muted-foreground">{note}</p>}
      {table && (
        <details className="text-sm">
          <summary className="w-fit rounded-sm text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring">Show the figures</summary>
          <div className="mt-2 overflow-x-auto">{table}</div>
        </details>
      )}
    </section>
  );
}

function FigureTable({ caption, head, rows }: { caption: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <table className="no-stack text-xs">
      <caption className="sr-only">{caption}</caption>
      <thead><tr>{head.map((h, i) => <th key={h} scope="col" className={i > 0 ? "n" : undefined}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={j > 0 ? "n tabular-nums" : undefined}>{c}</td>)}</tr>)}</tbody>
    </table>
  );
}

/** A row of a horizontal bar chart: its name, the bar, and its figure. Focusable, so the tooltip opens from the keyboard too. */
function BarRow({ label, tip, value, children }: { label: React.ReactNode; tip: string; value: React.ReactNode; children: React.ReactNode }) {
  return (
    <div role="img" tabIndex={0} aria-label={tip.replace(/\n/g, ", ")} data-tip={tip}
      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-md px-1 py-1 outline-none hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring @lg:grid-cols-[9.5rem_minmax(0,1fr)_auto]">
      <span className="col-start-1 row-start-1 truncate text-sm font-medium">{label}</span>
      <span className="col-span-2 col-start-1 row-start-2 min-w-0 @lg:col-span-1 @lg:col-start-2 @lg:row-start-1">{children}</span>
      <span className="col-start-2 row-start-1 text-right text-sm tabular-nums text-muted-foreground @lg:col-start-3">{value}</span>
    </div>
  );
}

const CASH_LEGEND = [{ label: "Available", color: SERIES[1] }, { label: "Reserved for requests", color: SERIES[2] }, { label: "Minimum buffer", color: SERIES[3] }];
const MAX_ACCOUNTS = 8;

/**
 * Each active account's last recorded balance, split into available, reserved and the minimum buffer. Recorded balances are entered by
 * Accountants at balance checks: they are not live bank balances, and the chart says how old the oldest one is.
 */
export function CashPositionChart({ accounts }: { accounts: AccountRow[] }) {
  const active = accounts.filter((a) => a.is_active).map((a) => ({ a, ...cashParts(a) })).sort((x, y) => y.current - x.current);
  const shown = active.slice(0, MAX_ACCOUNTS), max = Math.max(0, ...shown.map((r) => r.current));
  const dated = active.map((r) => r.a.balance_updated_at).filter((d): d is Date => d instanceof Date).sort((x, y) => x.getTime() - y.getTime());
  const never = active.filter((r) => !r.a.balance_updated_at).length;
  return (
    <ChartCard title="Cash position by account" description="Last recorded balance of each active account you can see, and how much of it is reserved, kept as a buffer, or still available."
      legend={CASH_LEGEND}
      note={active.length === 0 ? undefined : <>Recorded balances, not live bank balances.{dated.length > 0 && <> Oldest update {dtime(dated[0])}.</>}{never > 0 && <> {never} account{never === 1 ? " has" : "s have"} no balance entered.</>}{active.length > MAX_ACCOUNTS && <> The {MAX_ACCOUNTS} largest are drawn; all {active.length} are in the figures and on <Link href="/accounts">Accounts</Link>.</>}</>}
      table={active.length === 0 ? undefined : <FigureTable caption="Cash position by account" head={["Account", "Current", "Reserved", "Buffer", "Available"]}
        rows={active.map((r) => [r.a.account_label, etb(r.current), etb(r.reserved), etb(r.buffer), etb(r.available)])} />}>
      {shown.length === 0 ? <EmptyState icon={Wallet} title="No active accounts" description="No active bank accounts are available to you." /> : (
        <div className="flex flex-col gap-1">
          {shown.map(({ a, current, reserved, buffer, available }) => {
            const tip = `${a.account_label}\nCurrent ${etb(current)}\nAvailable ${etb(available)}\nReserved ${etb(reserved)}\nMinimum buffer ${etb(buffer)}`;
            return (
              <BarRow key={a.id} label={a.account_label} tip={tip} value={a.balance_updated_at ? compactEtb(current) : "No balance"}>
                {current > 0 ? (
                  <span className="flex h-3.5 overflow-hidden rounded-r-[4px]" style={{ width: pct(current, max) }}>
                    {[[available, SERIES[1]], [reserved, SERIES[2]], [buffer, SERIES[3]]].map(([v, c], i) => Number(v) > 0 && (
                      <span key={i} className="h-full border-r-2 border-card last:border-r-0" style={{ width: pct(Number(v), current), background: String(c) }} />
                    ))}
                  </span>
                ) : <span className="block h-3.5 w-full rounded-r-[4px]" style={{ background: SERIES.track }} />}
              </BarRow>
            );
          })}
        </div>
      )}
    </ChartCard>
  );
}

/** How many requests are in each state, in the order a request moves through them. States are never merged. */
export function StatusChart({ counts }: { counts: StateCount[] }) {
  const rows = STATE_ORDER.map((s) => ({ state: s, n: counts.find((c) => c.state === s)?.n ?? 0, amount: Number(counts.find((c) => c.state === s)?.amount ?? 0) }));
  const total = rows.reduce((t, r) => t + r.n, 0), max = Math.max(0, ...rows.map((r) => r.n));
  return (
    <ChartCard title="Payment requests by status" description="Requests you can see in each workflow state, with their total amount. Drafts count only your own."
      table={total === 0 ? undefined : <FigureTable caption="Payment requests by status" head={["Status", "Requests", "Amount"]} rows={rows.map((r) => [STATUS_SHORT[r.state] ?? r.state, r.n, etb(r.amount)])} />}>
      {total === 0 ? <EmptyState icon={PieChart} title="No payment requests yet" description="Requests appear here once they are created." /> : (
        <div className="flex flex-col gap-0.5">
          {rows.map((r) => (
            <React.Fragment key={r.state}>
              {r.state === "REJECTED" && <div aria-hidden="true" className="my-1 border-t" />}
              <BarRow label={<Link href={`/requests?state=${r.state}`} tabIndex={-1} className="text-foreground no-underline hover:underline">{STATUS_SHORT[r.state] ?? r.state}</Link>}
                tip={`${STATUS_SHORT[r.state] ?? r.state}\n${r.n} request${r.n === 1 ? "" : "s"}\n${etb(r.amount)}`} value={<><span className="font-semibold text-foreground">{r.n}</span><span> · {compactEtb(r.amount)}</span></>}>
                <span className="block h-3.5 rounded-r-[4px]" style={{ width: r.n > 0 ? `max(${pct(r.n, max)}, 4px)` : 0, background: SERIES[1] }} />
              </BarRow>
            </React.Fragment>
          ))}
        </div>
      )}
    </ChartCard>
  );
}

const ACTIVITY_LEGEND = [{ label: "First submitted", color: SERIES[1] }, { label: "Authenticated (debited)", color: SERIES[2] }, { label: "Confirmed paid", color: SERIES[3] }];

/**
 * Amounts per month: requests first submitted, requests authenticated (the account was debited in the system; the bank may not have paid
 * yet), and requests confirmed Paid by reconciliation with the bank statement. Requested amounts are not cash outflows.
 */
export function MonthlyActivityChart({ months }: { months: MonthActivity[] }) {
  const data = months.map((m) => ({ m, v: [Number(m.submitted_amount), Number(m.authenticated_amount), Number(m.paid_amount)], n: [m.submitted_n, m.authenticated_n, m.paid_n] }));
  const top = niceMax(Math.max(0, ...data.flatMap((d) => d.v))), any = data.some((d) => d.n.some((x) => x > 0));
  const span = months.length > 0 ? `${monthLabel(months[0].month)} to ${monthLabel(months[months.length - 1].month)}` : "";
  return (
    <ChartCard title="Monthly payment activity" description={`Amounts by calendar month, ${span}. A submitted amount is a request, not money paid out.`} legend={ACTIVITY_LEGEND}
      note="Authenticated means approved and debited from the system balance; Confirmed paid means matched on the bank statement during reconciliation. The system does not send payments itself."
      table={!any ? undefined : <FigureTable caption="Monthly payment activity" head={["Month", "First submitted", "Authenticated", "Confirmed paid"]}
        rows={data.map((d) => [monthLabel(d.m.month), `${etb(d.v[0])} (${d.n[0]})`, `${etb(d.v[1])} (${d.n[1]})`, `${etb(d.v[2])} (${d.n[2]})`])} />}>
      {!any ? <EmptyState icon={BarChart3} title="No activity in these months" description="Submitted, authenticated and paid requests appear here by month." /> : (
        <div className="grid grid-cols-[3.75rem_minmax(0,1fr)] gap-x-2 pt-2">
          <div className="relative h-48 text-[11px] text-muted-foreground tabular-nums" aria-hidden="true">
            {ticks(top).map((t) => <span key={t} className="absolute right-0 -translate-y-1/2" style={{ bottom: pct(t, top) }}>{compactEtb(t).replace("ETB ", "")}</span>)}
          </div>
          <div className="relative h-48">
            {ticks(top).map((t) => <span key={t} aria-hidden="true" className="absolute inset-x-0 border-t" style={{ bottom: pct(t, top) }} />)}
            <div className="absolute inset-0 flex items-end justify-around gap-1">
              {data.map((d) => {
                const tip = `${monthLabel(d.m.month)}\nFirst submitted ${etb(d.v[0])} (${d.n[0]})\nAuthenticated ${etb(d.v[1])} (${d.n[1]})\nConfirmed paid ${etb(d.v[2])} (${d.n[2]})`;
                return (
                  <div key={d.m.month} role="img" tabIndex={0} aria-label={tip.replace(/\n/g, ", ")} data-tip={tip}
                    className="flex h-full min-w-0 flex-1 items-end justify-center gap-[2px] rounded-sm outline-none hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring">
                    {d.v.map((v, i) => <span key={i} className="w-full max-w-4 rounded-t-[4px]" style={{ height: v > 0 ? `max(${pct(v, top)}, 2px)` : 0, background: SERIES[(i + 1) as 1 | 2 | 3] }} />)}
                  </div>
                );
              })}
            </div>
          </div>
          <span />
          <div className="mt-1 flex justify-around gap-1 text-[11px] text-muted-foreground" aria-hidden="true">
            {data.map((d) => <span key={d.m.month} className="flex-1 text-center">{monthLabel(d.m.month, true)}</span>)}
          </div>
        </div>
      )}
    </ChartCard>
  );
}

const COMPANY_LEGEND = [{ label: "Available", color: SERIES[1] }, { label: "Rest of the recorded balance", color: SERIES.track }];

/**
 * Cash by the company that legally owns each account (a shared account counts once, for its owner), only over the accounts this person can
 * see: for someone who sees part of a company's accounts this is not that company's whole position, and the note says so.
 */
export function CompanyCashChart({ companies, note }: { companies: CompanyCash[]; note: string }) {
  const rows = companies.map((c) => ({ c, current: Number(c.current), available: Math.max(0, Number(c.available)) })).sort((x, y) => y.current - x.current);
  const max = Math.max(0, ...rows.map((r) => r.current));
  return (
    <ChartCard title="Cash by owning company" description="Last recorded balances of the active accounts you can see, grouped by each account's legal owner." legend={COMPANY_LEGEND} note={note}
      table={rows.length === 0 ? undefined : <FigureTable caption="Cash by owning company" head={["Company", "Current", "Available"]} rows={rows.map((r) => [r.c.company, etb(r.current), etb(r.available)])} />}>
      {rows.length === 0 ? <EmptyState icon={Landmark} title="No accounts to compare" description="No active bank accounts are available to you." /> : (
        <div className="flex flex-col gap-1">
          {rows.map((r) => (
            <BarRow key={r.c.company} label={r.c.company} tip={`${r.c.company}\nAvailable ${etb(r.available)}\nCurrent ${etb(r.current)}`}
              value={<><span className="font-semibold text-foreground">{compactEtb(r.available)}</span><span> of {compactEtb(r.current)}</span></>}>
              <span className="flex h-3.5 overflow-hidden rounded-r-[4px]" style={{ width: r.current > 0 ? pct(r.current, max) : "100%", background: SERIES.track }}>
                <span className="h-full border-r-2 border-card" style={{ width: pct(r.available, r.current), background: SERIES[1] }} />
              </span>
            </BarRow>
          ))}
        </div>
      )}
    </ChartCard>
  );
}
