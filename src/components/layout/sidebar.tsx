import type { NavGroup } from "@/lib/nav";
import { branding } from "@/lib/branding";
import { Brand } from "./brand";
import { RailTooltips } from "./rail-tooltips";
import { SidebarNav } from "./sidebar-nav";
import { SidebarToggle } from "./sidebar-toggle";

/**
 * The sidebar from 768px: the full list, or a rail of icons. The toggle at the top switches between them and the choice is kept;
 * without a choice it is a rail on a tablet and full from 1024px. On a phone the same links open from the header's menu button.
 */
export function Sidebar({ groups }: { groups: NavGroup[] }) {
  return (
    <aside id="app-sidebar" aria-label="Sidebar" className="sticky top-0 hidden h-dvh min-w-0 flex-col gap-4 overflow-x-hidden overflow-y-auto border-r bg-card px-3 py-4 md:flex rail:px-2">
      <div className="flex items-center justify-between gap-2 rail:flex-col rail:justify-start">
        <Brand brand={branding()} variant="responsive" />
        <SidebarToggle />
      </div>
      <SidebarNav groups={groups} variant="responsive" />
      <RailTooltips />
    </aside>
  );
}
