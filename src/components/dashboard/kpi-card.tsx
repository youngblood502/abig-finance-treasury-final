import * as React from "react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * One headline figure: what it is, the figure with its unit, a second figure if there is one, and a short line saying exactly what it
 * counts. No trend or change is shown: the app keeps no history from which one could be computed reliably.
 */
export function KpiCard({ icon: Icon, label, value, secondary, hint, href, tone = "default" }: {
  icon: LucideIcon; label: string; value: React.ReactNode; secondary?: React.ReactNode; hint: string; href?: string; tone?: "default" | "warning" | "destructive";
}) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <span className="text-sm font-medium text-muted-foreground">{label}</span>
        <span aria-hidden="true" className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", tone === "warning" ? "bg-warning-soft text-warning" : tone === "destructive" ? "bg-destructive-soft text-destructive" : "bg-muted text-muted-foreground")}>
          <Icon className="size-4" />
        </span>
      </div>
      <div className="mt-1 text-2xl font-semibold tracking-tight tabular-nums break-words">{value}</div>
      {secondary && <div className="text-sm text-muted-foreground tabular-nums">{secondary}</div>}
      <p className="m-0 mt-2 text-xs text-muted-foreground">{hint}</p>
    </>
  );
  const frame = "flex min-w-0 flex-col rounded-xl border bg-card p-4 text-card-foreground no-underline";
  return href
    ? <Link data-slot="kpi-card" href={href} className={cn(frame, "outline-none transition-colors hover:border-input focus-visible:ring-[3px] focus-visible:ring-ring")}>{body}</Link>
    : <div data-slot="kpi-card" className={frame}>{body}</div>;
}
