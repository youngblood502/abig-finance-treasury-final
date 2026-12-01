import { Building2, Layers } from "lucide-react";
import type { CompanyOption } from "@/lib/company";
import { scopeText } from "@/lib/nav";
import { cn } from "@/lib/utils";

/**
 * Says, at the top of every page, which company the lists and figures follow. It changes nothing: the scope is chosen in the header's
 * company switcher and checked on the server. With one company there is no choice, so it shows only on a phone, where the header has no room for the name.
 */
export function ScopeIndicator({ companies, company }: { companies: CompanyOption[]; company: string | null }) {
  const s = scopeText(companies, company);
  if (!s) return null;
  const Icon = s.all ? Layers : Building2;
  return (
    <div data-slot="scope-indicator" className={cn("no-print mb-3 flex", companies.length === 1 && "sm:hidden")}>
      <p className="m-0 inline-flex max-w-full items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-xs text-muted-foreground">
        <Icon className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="shrink-0">Showing</span>
        <span className="truncate font-semibold text-foreground">{s.label}</span>
      </p>
    </div>
  );
}
