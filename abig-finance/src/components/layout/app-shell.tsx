import type { CompanyOption } from "@/lib/company";
import { groupNav, type NavItem } from "@/lib/nav";
import type { Bell } from "@/lib/notifications";
import { DevBanner } from "./dev-banner";
import { Header } from "./header";
import { ScopeIndicator } from "./scope-indicator";
import { Sidebar } from "./sidebar";

export interface ShellProps { items: NavItem[]; name: string; details: string[]; companies: CompanyOption[]; company: string | null; devUsers: { id: string; full_name: string }[]; userId: string; bell?: Bell | null; children: React.ReactNode }

/**
 * The frame around every signed-in page: the sidebar (full, or a rail of icons as the person chooses; a drawer on a phone), the header and the
 * company scope. min-w-0 lets a wide table scroll inside the page instead of stretching it. The print rules in globals.css rely on the
 * header and aside elements and the min-h-dvh wrapper below.
 */
export function AppShell({ items, name, details, companies, company, devUsers, userId, bell = null, children }: ShellProps) {
  const groups = groupNav(items);
  return (
    <div data-slot="app-shell" className="min-h-dvh">
      <Sidebar groups={groups} />
      <div className="flex min-w-0 flex-col">
        {devUsers.length > 0 && <DevBanner users={devUsers} current={userId} />}
        <Header groups={groups} name={name} details={details} companies={companies} company={company} bell={bell} />
        <main className="w-full max-w-[1150px] p-4 md:px-6 md:py-6 lg:px-8">
          <ScopeIndicator companies={companies} company={company} />
          {children}
        </main>
      </div>
    </div>
  );
}
