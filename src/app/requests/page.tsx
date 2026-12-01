import Link from "next/link";
import { Flash } from "@/components";
import { Button } from "@/components/ui/button";
import { DataTable, type DataColumn, type DataRow } from "@/components/ui/data-table";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { FilterBar, FilterField, withoutParam } from "@/components/ui/filter-bar";
import { StatusBadge } from "@/components/ui/status-badge";
import { companyScope } from "@/lib/company-scope";
import { withUser } from "@/lib/db";
import { dstr, etb, PAYMENT_METHODS, STATUS_SHORT } from "@/lib/format";
import { canAccess, requireAccess } from "@/lib/rbac";
import { filterAccounts, listRequests, parseRequestFilters, PAYEE_HIDDEN, REQUEST_LIST_LIMIT } from "@/lib/requests";
import { currentUserId, requireMe } from "@/lib/session";

const COLUMNS: DataColumn[] = [
  { key: "no", header: "No.", primary: true, sortable: true }, { key: "company", header: "Company", sortable: true }, { key: "payee", header: "Payee", sortable: true }, { key: "amount", header: "Amount", align: "right", sortable: true },
  { key: "account", header: "Debit account", sortable: true }, { key: "method", header: "Method" }, { key: "due", header: "First due", sortable: true }, { key: "status", header: "Status", sortable: true },
];

export default async function Requests({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams; const uid = await currentUserId(); const me = await requireMe();
  requireAccess(me, "/requests");
  // The filters come from the URL, are checked, and run on the server. Row-level security decides what can be found at all.
  const f = parseRequestFilters(sp), company = await companyScope(uid);
  const d = await withUser(uid, async (tx) => ({ list: await listRequests(tx, f, company), accounts: await filterAccounts(tx) }));
  const rows: DataRow[] = d.list.map((r) => ({
    id: r.id, sort: { no: r.request_no, company: r.company, payee: r.payee ?? "", amount: Number(r.total_amount), account: r.account ?? "", due: r.due ?? "", status: r.workflow_state },
    cells: {
      no: <Link href={`/requests/${r.id}`}>{r.request_no}</Link>, company: r.company, payee: r.payee ?? <span className="text-muted-foreground">{PAYEE_HIDDEN}</span>, amount: etb(r.total_amount), account: r.account ?? "None yet", method: PAYMENT_METHODS[r.method], due: dstr(r.due),
      status: <span className="inline-flex flex-wrap gap-1"><StatusBadge state={r.workflow_state} />{r.held && <Badge variant="destructive">Held</Badge>}{(r.destination_state === "OUTDATED" || r.destination_state === "DEACTIVATED") && <Badge variant="destructive">Payment details {r.destination_state === "OUTDATED" ? "changed" : "deactivated"}</Badge>}{r.priority !== "NORMAL" && <span className="text-xs text-muted-foreground">{r.priority.toLowerCase()}</span>}</span>,
    },
  }));
  const filtered = Boolean(f.q || f.state || f.method || f.account || f.from || f.to);
  const total = d.list.reduce((s, r) => s + Number(r.total_amount), 0);
  // The filters in use, each with the address of the list without it. The parameters are the same ones the form posts.
  const params = { q: f.q || null, state: f.state, method: f.method, account: f.account, from: f.from, to: f.to };
  const accountName = d.accounts.find((a) => a.id === f.account)?.account_label;
  const active = [
    ...(f.q ? [{ label: `Search: ${f.q}`, removeHref: withoutParam("/requests", params, "q") }] : []),
    ...(f.state ? [{ label: `Status: ${STATUS_SHORT[f.state] ?? f.state}`, removeHref: withoutParam("/requests", params, "state") }] : []),
    ...(f.method ? [{ label: `Method: ${PAYMENT_METHODS[f.method]}`, removeHref: withoutParam("/requests", params, "method") }] : []),
    ...(f.account ? [{ label: `Debit account: ${accountName ?? "chosen account"}`, removeHref: withoutParam("/requests", params, "account") }] : []),
    ...(f.from ? [{ label: `Created from ${f.from}`, removeHref: withoutParam("/requests", params, "from") }] : []),
    ...(f.to ? [{ label: `Created to ${f.to}`, removeHref: withoutParam("/requests", params, "to") }] : []),
  ];
  return (
    <>
      <PageHeader title="Payment requests" description="Requests from the companies you can see." action={canAccess(me, "/requests/new") ? <Button asChild><Link href="/requests/new">New request</Link></Button> : undefined} />
      <Flash sp={sp} />
      <FilterBar label="Find requests" search={{ name: "q", value: f.q, placeholder: "Number, payee or invoice" }} active={active} clearHref="/requests" filterCount={active.filter((a) => !a.label.startsWith("Search")).length}>
        <FilterField label="Status"><select name="state" defaultValue={f.state ?? ""}><option value="">All</option>{Object.entries(STATUS_SHORT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></FilterField>
        <FilterField label="Method"><select name="method" defaultValue={f.method ?? ""}><option value="">All</option>{Object.entries(PAYMENT_METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></FilterField>
        <FilterField label="Debit account"><select name="account" defaultValue={f.account ?? ""}><option value="">All</option>{d.accounts.map((a) => <option key={a.id} value={a.id}>{a.account_label}</option>)}</select></FilterField>
        <FilterField label="Created from"><input type="date" name="from" defaultValue={f.from ?? ""} /></FilterField>
        <FilterField label="Created to"><input type="date" name="to" defaultValue={f.to ?? ""} /></FilterField>
      </FilterBar>
      <div className="rounded-xl border bg-card p-4">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="m-0 text-base font-semibold">{filtered ? "Matching requests" : "All requests"} <span className="text-sm font-normal text-muted-foreground">({d.list.length}{d.list.length === REQUEST_LIST_LIMIT ? "+" : ""})</span></h2>
          <span className="text-sm text-muted-foreground">Total <b className="text-foreground tabular-nums">{etb(total)}</b></span>
        </div>
        <DataTable caption="Payment requests" columns={COLUMNS} rows={rows} pageSize={25} emptyMessage={filtered ? "No requests match these filters." : "Nothing here yet."}
          emptyAction={!filtered && canAccess(me, "/requests/new") ? <Button asChild size="sm"><Link href="/requests/new">New request</Link></Button> : undefined}
          totals={{ no: "Total", amount: etb(total) }} />
        {d.list.length === REQUEST_LIST_LIMIT && <p className="m-0 mt-2 text-sm text-muted-foreground">Showing the latest {REQUEST_LIST_LIMIT}. Narrow the filters to see older requests.</p>}
      </div>
    </>
  );
}
