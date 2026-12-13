/** One navigation link, as passed to the browser. `count` is a badge; zero shows nothing. */
export interface NavItem { path: string; label: string; count: number }

/** Whether a link is the current section. A page below it counts, so /requests/new highlights Payment requests. */
export const isCurrentPath = (path: string, pathname: string) => (path === "/" ? pathname === "/" : pathname === path || pathname.startsWith(path + "/"));

/**
 * A link in the grouped sidebar. `key` names its icon. `match` lists the sections it stands for (Vendors stands for /suppliers and /payees).
 * `tab` is for a link to one tab of a page (Companies is the Companies tab of /admin): it is current only on that tab, and the page's
 * own link is current on every other tab.
 */
export interface NavLink { key: string; href: string; label: string; count: number; match: string[]; tab?: { param: string; value: string } }
export interface NavGroup { key: string; label: string | null; links: NavLink[] }

const GROUPS: { key: string; label: string | null; keys: string[] }[] = [
  { key: "overview", label: null, keys: ["/", "/notifications"] },
  { key: "payments", label: "Payments", keys: ["/requests", "/approvals", "/recurring"] },
  { key: "treasury", label: "Cash & treasury", keys: ["/accounts", "/treasury"] },
  { key: "directory", label: "Directory", keys: ["vendors", "companies"] },
  { key: "insights", label: "Insights", keys: ["/reports"] },
  { key: "settings", label: "Settings", keys: ["/letters", "/admin"] },
];

/**
 * Arranges the links a person may see (navFor() in lib/rbac.ts decides which, and every page checks again) into labelled groups.
 * It only rearranges and relabels what it is given; it never adds a section the person was not already offered:
 *   - Vendors is one link standing for Suppliers and Individuals, shown when either is offered. It opens Suppliers when that is offered,
 *     else Individuals; both pages keep their own address and permission.
 *   - Companies is a link to the Companies tab of Administration, shown only with Administration (system administrators).
 * A group with no links is left out.
 */
export function groupNav(items: NavItem[]): NavGroup[] {
  const by = new Map(items.map((i) => [i.path, i]));
  const links = new Map<string, NavLink>();
  for (const i of items) if (i.path !== "/suppliers" && i.path !== "/payees") links.set(i.path, { key: i.path, href: i.path, label: i.label, count: i.count, match: [i.path], ...(i.path === "/admin" ? { tab: { param: "tab", value: "!companies" } } : {}) });
  const suppliers = by.get("/suppliers"), people = by.get("/payees");
  if (suppliers || people) {
    links.set("vendors", { key: "vendors", href: (suppliers ?? people)!.path, label: "Vendors", count: (suppliers?.count ?? 0) + (people?.count ?? 0), match: [...(suppliers ? ["/suppliers"] : []), ...(people ? ["/payees"] : [])] });
  }
  if (by.has("/admin")) links.set("companies", { key: "companies", href: "/admin?tab=companies", label: "Companies", count: 0, match: ["/admin"], tab: { param: "tab", value: "companies" } });
  const grouped = GROUPS.map((g) => ({ key: g.key, label: g.label, links: g.keys.map((k) => links.get(k)).filter((l): l is NavLink => !!l) }));
  // Anything not placed in a group (a module added later) still appears, at the end.
  const placed = new Set(GROUPS.flatMap((g) => g.keys));
  const rest = [...links.values()].filter((l) => !placed.has(l.key));
  if (rest.length > 0) grouped.push({ key: "more", label: "More", links: rest });
  return grouped.filter((g) => g.links.length > 0);
}

/** Whether a grouped link is the current one, from the address and its query string. */
export function isCurrentLink(link: NavLink, pathname: string, search: URLSearchParams | null): boolean {
  if (!link.match.some((p) => isCurrentPath(p, pathname))) return false;
  if (!link.tab) return true;
  const value = search?.get(link.tab.param) ?? "";
  return link.tab.value.startsWith("!") ? value !== link.tab.value.slice(1) : value === link.tab.value;
}

/** Every link of the grouped navigation, in order, for places that list them flat. */
export const flatLinks = (groups: NavGroup[]) => groups.flatMap((g) => g.links);

/**
 * What the company scope indicator says: the company the lists follow, or that they cover all of the person's companies. Display only:
 * the scope itself is chosen in the header's switcher and checked on the server (resolveCompany in lib/company.ts). null when the person
 * has no company to show.
 */
export function scopeText(companies: { id: string; name: string }[], company: string | null): { label: string; all: boolean } | null {
  if (companies.length === 0) return null;
  if (companies.length === 1) return { label: companies[0].name, all: false };
  const chosen = company ? companies.find((c) => c.id === company) : undefined;
  return chosen ? { label: chosen.name, all: false } : { label: `All my companies (${companies.length})`, all: true };
}
