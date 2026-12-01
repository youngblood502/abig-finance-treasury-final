import * as React from "react";
import type { LucideIcon } from "lucide-react";

/** The body of the error and not-found pages: a calm message, what to do, and a way back. Uses no data, so it can always be drawn. */
export function StatusPage({ icon: Icon, code, title, children, actions }: { icon: LucideIcon; code?: string; title: string; children: React.ReactNode; actions: React.ReactNode }) {
  return (
    <div data-slot="status-page" className="mx-auto flex max-w-lg flex-col items-center gap-4 px-4 py-12 text-center">
      <span aria-hidden="true" className="flex size-14 items-center justify-center rounded-full bg-accent text-accent-foreground"><Icon className="size-7" /></span>
      <div>
        {code && <p className="m-0 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{code}</p>}
        <h1 className="m-0 mt-1 text-2xl font-bold tracking-tight">{title}</h1>
        <div className="mt-2 text-sm text-muted-foreground">{children}</div>
      </div>
      <div className="flex flex-wrap justify-center gap-2">{actions}</div>
    </div>
  );
}
