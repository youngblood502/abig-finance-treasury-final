import * as React from "react";
import Link from "next/link";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Form } from "@/components/ui/form";

/**
 * Filters that live in the address (a GET form), for lists the server filters. The search box is always shown; the other fields sit under
 * "Filters", open whenever one of them is in use. Each active filter shows as a chip that removes just that one. Field names are the page's
 * own query parameters, so the addresses stay exactly as they were.
 */
export interface ActiveFilter { label: string; removeHref: string }

export function FilterBar({ label, search, children, active, clearHref, filterCount }: {
  label: string; search: { name: string; value?: string | null; placeholder: string }; children: React.ReactNode; active: ActiveFilter[]; clearHref: string; filterCount: number;
}) {
  return (
    <Form method="get" aria-label={label} data-slot="filter-bar" className="mb-3 flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-52 flex-1">
          <span className="sr-only">Search</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input type="search" name={search.name} defaultValue={search.value ?? ""} placeholder={search.placeholder} aria-label="Search"
            className="h-9 w-full rounded-md border border-input bg-field py-2 pr-3 pl-9 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40" />
        </label>
        <Button type="submit">Apply filters</Button>
        {active.length > 0 && <Button asChild variant="ghost"><Link href={clearHref}><X aria-hidden="true" />Clear</Link></Button>}
      </div>
      <details className="group" open={filterCount > 0}>
        <summary className="inline-flex w-fit cursor-pointer list-none items-center gap-1.5 rounded-sm text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          <SlidersHorizontal className="size-4" aria-hidden="true" />Filters{filterCount > 0 && <span className="rounded-full bg-accent px-1.5 text-xs text-accent-foreground">{filterCount}</span>}
        </summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">{children}</div>
      </details>
      {active.length > 0 && (
        <ul aria-label="Active filters" className="m-0 flex list-none flex-wrap gap-2 p-0">
          {active.map((a) => (
            <li key={a.label}>
              <Link href={a.removeHref} aria-label={`Remove filter: ${a.label}`}
                className="inline-flex items-center gap-1 rounded-full border bg-muted px-2.5 py-0.5 text-xs font-medium text-foreground no-underline outline-none hover:border-input focus-visible:ring-[3px] focus-visible:ring-ring">
                {a.label}<X className="size-3" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Form>
  );
}

/** A labelled control inside the filter bar. The control keeps its own name. */
export function FilterField({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return <label className={cn("flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground [&>input]:h-9 [&>input]:w-full [&>select]:h-9 [&>select]:w-full", className)}>{label}{children}</label>;
}

/** The address of a list without one of its filters (and back on the first page). */
export function withoutParam(path: string, params: Record<string, string | null | undefined>, drop: string): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (k !== drop && v) q.set(k, v);
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}
