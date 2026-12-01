"use client";
import * as React from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Search, SearchX, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { controlClass } from "@/components/ui/field";
import { etb } from "@/lib/format";
import { sumRows, tableView, type TableRow } from "@/lib/table";
import { cn } from "@/lib/utils";

export interface DataColumn { key: string; header: string; align?: "left" | "right"; sortable?: boolean; /** On a phone, this cell is the card's title. */ primary?: boolean }
/** Cells may be any content, so a server component can pass links and chips. `sort`, `search` and `filters` hold the plain values behind them. */
export interface DataRow extends TableRow { id: string; cells: Record<string, React.ReactNode> }
export interface DataFilter { key: string; label: string; options: { value: string; label: string }[] }

export interface DataTableProps {
  caption: string; columns: DataColumn[]; rows: DataRow[]; filters?: DataFilter[]; searchable?: boolean; pageSize?: number;
  totals?: Record<string, React.ReactNode>; /** Money columns totalled from the rows left after searching and filtering, using each row's numeric `sort` value. Use this when the table can filter. */ sumColumns?: string[]; emptyMessage?: string;
  /** What to search, shown in the empty search box (for example "Number, payee or invoice"). */ searchPlaceholder?: string;
  /** A next step when the table has nothing at all, such as an Add button. Pass it only when the page has decided the person may take it. */ emptyAction?: React.ReactNode;
}

/**
 * A table on a wider screen, stacked cards on a phone. Sorts, searches, filters and pages the rows it was given, in the browser.
 * Rows stay <tr> elements on a wider screen, so anything that looks for a row (keyboard users, tests) finds one.
 */
export function DataTable({ caption, columns, rows, filters = [], searchable = false, pageSize = 25, totals: fixedTotals, sumColumns = [], emptyMessage = "Nothing here yet.", searchPlaceholder, emptyAction }: DataTableProps) {
  const [query, setQuery] = React.useState("");
  const [chosen, setChosen] = React.useState<Record<string, string>>({});
  const [sort, setSort] = React.useState<{ key: string | null; descending: boolean }>({ key: null, descending: false });
  const [page, setPage] = React.useState(1);
  const view = tableView(rows, { query, filters: chosen, sortKey: sort.key, descending: sort.descending, page, pageSize });
  const totals = sumColumns.length > 0 ? { ...fixedTotals, ...Object.fromEntries(sumColumns.map((k) => [k, etb(sumRows(view.matched, k))])) } : fixedTotals;
  const toggleSort = (key: string) => { setSort((s) => (s.key === key ? { key, descending: !s.descending } : { key, descending: false })); setPage(1); };
  const primary = columns.find((c) => c.primary) ?? columns[0];
  const narrowed = query.trim() !== "" || Object.values(chosen).some(Boolean);
  const clear = () => { setQuery(""); setChosen({}); setPage(1); };
  const first = (view.page - 1) * pageSize + 1, last = Math.min(view.page * pageSize, view.total);

  const empty = view.total === 0 && (narrowed
    ? <EmptyState icon={SearchX} title="Nothing matches" description="Try another search or fewer filters." className="py-6" action={<Button type="button" variant="outline" size="sm" onClick={clear}>Clear search and filters</Button>} />
    : <EmptyState title={emptyMessage} className="py-6" action={emptyAction} />);

  return (
    <div data-slot="data-table" className="flex flex-col gap-3">
      {(searchable || filters.length > 0) && (
        <div className="flex flex-wrap items-end gap-2" role="search" aria-label={`Search and filter: ${caption}`}>
          {searchable && (
            <label className="relative flex min-w-52 flex-1 flex-col gap-1">
              <span className="sr-only">Search</span>
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input type="search" value={query} placeholder={searchPlaceholder ?? "Search"} aria-label={`Search ${caption.toLowerCase()}`} className={cn(controlClass, "h-9 pl-9")}
                onChange={(e) => { setQuery(e.target.value); setPage(1); }} />
            </label>
          )}
          {filters.map((f) => (
            <label key={f.key} className="flex min-w-36 flex-col gap-1 text-xs font-medium text-muted-foreground">{f.label}
              <select value={chosen[f.key] ?? ""} className={cn(controlClass, "h-9 cursor-pointer pr-8")} onChange={(e) => { setChosen((c) => ({ ...c, [f.key]: e.target.value })); setPage(1); }}>
                <option value="">All</option>{f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
          ))}
          <div className="ml-auto flex h-9 items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
            {narrowed && <span>{view.total} of {rows.length}</span>}
            {narrowed && <Button type="button" variant="ghost" size="sm" onClick={clear}><X aria-hidden="true" />Clear</Button>}
          </div>
        </div>
      )}

      <div className="hidden overflow-x-auto rounded-lg border md:block">
        <table className="no-stack [&_tbody_tr:last-child>td]:border-b-0 [&_tbody_tr]:transition-colors [&_tbody_tr:hover]:bg-muted/40 [&_tfoot_td]:border-t [&_tfoot_td]:border-b-0 [&_th]:bg-muted/50 [&_th]:py-2.5 [&_td]:py-2.5">
          <caption className="sr-only">{caption}</caption>
          <thead><tr>{columns.map((c) => {
            const on = sort.key === c.key;
            return (
              <th key={c.key} scope="col" className={cn(c.align === "right" && "n")} aria-sort={on ? (sort.descending ? "descending" : "ascending") : undefined}>
                {c.sortable ? (
                  <Button type="button" variant="ghost" size="sm" className={cn("-mx-2 h-7 px-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase", c.align === "right" && "ml-auto", on && "text-foreground")} onClick={() => toggleSort(c.key)}>
                    {c.header}{on ? (sort.descending ? <ArrowDown /> : <ArrowUp />) : <ArrowUpDown className="opacity-50" />}
                  </Button>
                ) : c.header}
              </th>
            );
          })}</tr></thead>
          <tbody>
            {view.rows.map((r) => <tr key={r.id}>{columns.map((c) => <td key={c.key} className={cn(c.align === "right" && "n tabular-nums")}>{r.cells[c.key]}</td>)}</tr>)}
            {empty && <tr><td colSpan={columns.length}>{empty}</td></tr>}
          </tbody>
          {totals && view.total > 0 && <tfoot><tr className="bg-muted/30">{columns.map((c) => <td key={c.key} className={cn("font-semibold", c.align === "right" && "n tabular-nums")}>{totals[c.key]}</td>)}</tr></tfoot>}
        </table>
      </div>

      <div className="flex flex-col gap-2 md:hidden">
        {view.rows.map((r) => (
          <dl key={r.id} className="m-0 rounded-lg border bg-background p-3">
            <div className="mb-1 font-semibold">{r.cells[primary.key]}</div>
            {columns.filter((c) => c.key !== primary.key && r.cells[c.key] !== undefined && r.cells[c.key] !== null && r.cells[c.key] !== "").map((c) => (
              <div key={c.key} className="flex items-baseline justify-between gap-3 py-0.5">
                <dt className="text-xs font-semibold text-muted-foreground">{c.header}</dt><dd className="m-0 min-w-0 text-right text-sm">{r.cells[c.key]}</dd>
              </div>
            ))}
          </dl>
        ))}
        {empty}
        {totals && view.total > 0 && (
          <dl className="m-0 rounded-lg border bg-muted p-3">
            {columns.filter((c) => totals[c.key] !== undefined).map((c) => <div key={c.key} className="flex justify-between gap-3 py-0.5 text-sm font-semibold"><dt>{c.primary ? "" : c.header}</dt><dd className="m-0 tabular-nums">{totals[c.key]}</dd></div>)}
          </dl>
        )}
      </div>

      {view.pages > 1 && (
        <nav aria-label={`${caption}: pages`} className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
          <span>Showing {first}–{last} of {view.total}</span>
          <span className="flex items-center gap-1">
            <Button type="button" variant="outline" size="icon" aria-label="Previous page" disabled={view.page <= 1} onClick={() => setPage(view.page - 1)}><ChevronLeft /></Button>
            <span className="px-2 tabular-nums">Page {view.page} of {view.pages}</span>
            <Button type="button" variant="outline" size="icon" aria-label="Next page" disabled={view.page >= view.pages} onClick={() => setPage(view.page + 1)}><ChevronRight /></Button>
          </span>
        </nav>
      )}
    </div>
  );
}
