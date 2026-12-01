import type { CompanyOption } from "@/lib/company";
import type { NavGroup } from "@/lib/nav";
import { CompanySwitcher } from "./company-switcher";
import { MobileNav } from "./mobile-nav";
import { NotificationBell } from "./notification-bell";
import type { Bell } from "@/lib/notifications";
import { UserMenu } from "./user-menu";
import { branding } from "@/lib/branding";

export function Header({ groups, name, details, companies, company, bell = null }: { groups: NavGroup[]; name: string; details: string[]; companies: CompanyOption[]; company: string | null; bell?: Bell | null }) {
  const b = branding();
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-card px-3 md:px-6 lg:px-8">
      {groups.length > 0 && <MobileNav groups={groups} brand={{ appName: b.appName, fullName: b.fullName, orgName: b.orgName, orgLabel: b.orgLabel, logoUrl: b.logoUrl }} />}
      {companies.length < 2 && <span className="text-sm font-semibold md:hidden">{b.shortLabel}</span>}
      <CompanySwitcher companies={companies} current={company} />
      <div className="ml-auto flex shrink-0 items-center gap-1">{bell && <NotificationBell bell={bell} />}<UserMenu name={name} details={details} /></div>
    </header>
  );
}
