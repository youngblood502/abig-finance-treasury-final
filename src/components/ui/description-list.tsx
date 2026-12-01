import * as React from "react";
import { cn } from "@/lib/utils";

const COLUMNS = { 1: "", 2: "sm:grid-cols-2", 3: "sm:grid-cols-2 lg:grid-cols-3" } as const;

/**
 * Facts about one record. "stacked": label above value, in up to three columns (detail pages).
 * "inline": label and value on one line, value to the right (side panels, dialogs, narrow cards).
 */
export function DescriptionList({ layout = "stacked", columns = 1, className, children }: { layout?: "stacked" | "inline"; columns?: 1 | 2 | 3; className?: string; children: React.ReactNode }) {
  return (
    <dl data-slot="description-list" data-layout={layout} className={cn("group/dl m-0", layout === "stacked" ? cn("grid gap-x-6 gap-y-3", COLUMNS[columns]) : "flex flex-col", className)}>
      {children}
    </dl>
  );
}

/** One fact. Inside an inline list the rows are separated by a line. */
export function DescriptionItem({ label, children, className }: { label: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <div data-slot="description-item"
      className={cn("min-w-0 group-data-[layout=inline]/dl:flex group-data-[layout=inline]/dl:items-baseline group-data-[layout=inline]/dl:justify-between group-data-[layout=inline]/dl:gap-3 group-data-[layout=inline]/dl:border-t group-data-[layout=inline]/dl:py-1.5 group-data-[layout=inline]/dl:first:border-t-0", className)}>
      <dt className="text-xs font-semibold text-muted-foreground group-data-[layout=inline]/dl:text-sm group-data-[layout=inline]/dl:font-normal">{label}</dt>
      <dd className="m-0 min-w-0 text-sm break-words group-data-[layout=inline]/dl:text-right">{children}</dd>
    </div>
  );
}
