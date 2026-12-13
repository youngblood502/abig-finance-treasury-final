"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useLiveUnread } from "@/components/notifications/notification-store";
import { Bell, Building2, CalendarCheck, ChartColumn, CircleCheckBig, FileText, Handshake, Landmark, LayoutDashboard, LayoutGrid, Repeat, ScrollText, Settings, type LucideIcon } from "lucide-react";
import { isCurrentLink, type NavGroup } from "@/lib/nav";
import { cn } from "@/lib/utils";

/** One icon per section, used everywhere the section is linked. */
export const NAV_ICONS: Record<string, LucideIcon> = {
  "/": LayoutDashboard, "/notifications": Bell, "/requests": FileText, "/approvals": CircleCheckBig, "/recurring": Repeat, "/accounts": Landmark, "/treasury": CalendarCheck,
  vendors: Handshake, companies: Building2, "/reports": ChartColumn, "/letters": ScrollText, "/admin": Settings,
};

/**
 * Draws the groups it is given: which links a person may see is decided once, by navFor() in lib/rbac.ts, and arranged by groupNav() in lib/nav.ts.
 * "responsive" is the desktop sidebar: icons, labels and group names, or icons only while it is a rail (the `rail:` variant in globals.css).
 * "full" is the phone menu: always icons, labels and group names.
 */
function Nav({ groups, variant, onNavigate, search }: { groups: NavGroup[]; variant: "responsive" | "full"; onNavigate?: () => void; search: URLSearchParams | null }) {
  const pathname = usePathname();
  const rail = variant === "responsive";
  // The Notifications count follows the bell's, which refreshes itself, so the two never disagree.
  const liveUnread = useLiveUnread();
  return (
    <nav aria-label="Main" className="flex flex-col gap-4">
      {groups.map((g, gi) => (
        <div key={g.key} role="group" aria-label={g.label ?? "Overview"} className={cn("flex flex-col gap-0.5", rail && gi > 0 && "rail:border-t rail:pt-3")}>
          {g.label && <div aria-hidden="true" className={cn("mb-1 px-3 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase", rail && "rail:hidden")}>{g.label}</div>}
          {g.links.map((link) => {
            const current = isCurrentLink(link, pathname, search), Icon = NAV_ICONS[link.key] ?? LayoutGrid;
            const count = link.key === "/notifications" && liveUnread !== null ? liveUnread : link.count;
            return (
              <Link key={link.key} href={link.href} onClick={onNavigate} aria-current={current ? "page" : undefined} data-rail-tip={rail ? link.label : undefined}
                className={cn("relative flex min-h-9 items-center gap-3 rounded-md px-3 py-2 text-sm no-underline outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring",
                  rail && "rail:justify-center rail:px-0",
                  current ? "bg-accent font-semibold text-accent-foreground before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-full before:bg-primary" : "font-medium text-foreground hover:bg-muted")}>
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                <span className={cn("flex-1 truncate", rail && "rail:sr-only")}>{link.label}</span>
                {count > 0 && (
                  <span className={cn("min-w-5 rounded-full px-1.5 text-center text-xs leading-5 font-semibold", current ? "bg-primary text-primary-foreground" : "bg-accent text-accent-foreground",
                    rail && "rail:absolute rail:top-0 rail:right-0.5 rail:min-w-4 rail:px-1 rail:text-[10px] rail:leading-4")}>
                    {count > 99 ? "99+" : count}<span className="sr-only">{link.key === "/notifications" ? " unread" : " waiting"}</span>
                  </span>
                )}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

function WithSearch(props: { groups: NavGroup[]; variant: "responsive" | "full"; onNavigate?: () => void }) {
  return <Nav {...props} search={useSearchParams()} />;
}

export function SidebarNav({ groups, variant = "full", onNavigate }: { groups: NavGroup[]; variant?: "responsive" | "full"; onNavigate?: () => void }) {
  // useSearchParams needs a Suspense boundary; until it is ready the links are drawn without knowing the tab.
  return <React.Suspense fallback={<Nav groups={groups} variant={variant} onNavigate={onNavigate} search={null} />}><WithSearch groups={groups} variant={variant} onNavigate={onNavigate} /></React.Suspense>;
}
