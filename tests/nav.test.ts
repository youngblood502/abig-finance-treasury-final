import { describe, expect, it } from "vitest";
import type { Me } from "../src/lib/session";
import { canAccess, navFor } from "../src/lib/rbac";
import { flatLinks, groupNav, isCurrentLink, scopeText, type NavLink } from "../src/lib/nav";

// The grouped sidebar only rearranges what navFor() offers: it must never show a section a person could not already open.
// Permission sets as in rbac.test.ts (the ones the migrations give the built-in roles).
const ACCOUNTANT = ["dashboard:view", "bank_account:view", "bank_balance:update", "transaction:manage", "payment_request:view", "payment_request:create", "payment_request:update", "payment_request:delete", "payment_request:schedule", "recurring_payment:view", "recurring_payment:manage", "supplier:view", "supplier:manage", "report:view", "reconciliation:view"];
const FINANCE_MANAGER = ["dashboard:view", "bank_account:view", "payment_request:view", "payment_request:verify", "payment_request:reject", "approval:view", "recurring_payment:view", "supplier:view", "supplier:manage", "company:view", "report:view"];
const OWNER = ["dashboard:view", "bank_account:view", "payment_request:view", "approval:view", "recurring_payment:view", "supplier:view", "company:view", "report:view", "payment_request:authenticate", "payment_request:reject", "bank_account:manage"];
const me = (over: Partial<Me> & { perms?: string[] } = {}): Me => ({
  id: "u", name: "U", isAdmin: false, groupReport: false, restricted: false,
  memberships: over.perms ? [{ company_id: "c1", company: "C1", roles: [], permissions: over.perms }] : [], ...over });
const groupsFor = (m: Me) => groupNav(navFor(m).map((x) => ({ path: x.path, label: x.label, count: 0 })));
const keys = (m: Me) => flatLinks(groupsFor(m)).map((l) => l.key);
const link = (m: Me, key: string) => flatLinks(groupsFor(m)).find((l) => l.key === key);
/** Every address the sidebar links to (and every section a link stands for) must be one the person may open. */
const allOpen = (m: Me) => flatLinks(groupsFor(m)).every((l) => canAccess(m, l.href.split("?")[0]) && l.match.every((p) => canAccess(m, p)));

describe("the grouped navigation, by role", () => {
  it("Accountant: Vendors opens Suppliers; no Approvals, no Companies, no Settings", () => {
    const m = me({ perms: ACCOUNTANT });
    expect(keys(m)).toEqual(["/", "/notifications", "/requests", "/recurring", "/accounts", "/treasury", "vendors", "/reports"]);
    expect(link(m, "vendors")).toMatchObject({ href: "/suppliers", match: ["/suppliers"] });
    expect(groupsFor(m).map((g) => g.key)).toEqual(["overview", "payments", "treasury", "directory", "insights"]);
    expect(allOpen(m)).toBe(true);
  });
  it("Finance Manager and Owner: Approvals under Payments, Vendors, never Companies or Administration", () => {
    for (const m of [me({ perms: FINANCE_MANAGER }), me({ perms: OWNER })]) {
      expect(keys(m)).toContain("/approvals"); expect(keys(m)).toContain("vendors");
      expect(keys(m)).not.toContain("companies"); expect(keys(m)).not.toContain("/admin");
      expect(allOpen(m)).toBe(true);
    }
  });
  it("Administrator: everything, with Companies pointing at the Companies tab of Administration", () => {
    const m = me({ isAdmin: true });
    expect(keys(m)).toEqual(["/", "/notifications", "/requests", "/approvals", "/recurring", "/accounts", "/treasury", "vendors", "companies", "/reports", "/letters", "/admin"]);
    expect(link(m, "companies")).toMatchObject({ href: "/admin?tab=companies", label: "Companies" });
    expect(link(m, "vendors")).toMatchObject({ href: "/suppliers", match: ["/suppliers", "/payees"] });
    expect(allOpen(m)).toBe(true);
  });
  it("Companies appears only with Administration: a company:view permission does not add it", () => {
    expect(keys(me({ perms: ["dashboard:view", "company:view", "company:manage"] }))).not.toContain("companies");
  });
  it("only individuals: Vendors opens Individuals, and never Suppliers", () => {
    const m = me({ perms: ["dashboard:view", "payee:view"] });
    expect(link(m, "vendors")).toMatchObject({ href: "/payees", match: ["/payees"] });
    expect(canAccess(m, "/suppliers")).toBe(false); expect(allOpen(m)).toBe(true);
  });
  it("no supplier or individual permission: no Vendors and no empty Directory group", () => {
    const m = me({ groupReport: true });
    expect(keys(m)).toEqual(["/", "/notifications", "/requests", "/accounts", "/reports"]);
    expect(groupsFor(m).map((g) => g.key)).not.toContain("directory");
  });
  it("only the dashboard: a single group, without a heading, with Notifications (everyone has their own)", () => {
    expect(groupsFor(me({ perms: ["dashboard:view"] }))).toEqual([{ key: "overview", label: null, links: [expect.objectContaining({ key: "/" }), expect.objectContaining({ key: "/notifications" })] }]);
  });
  it("keeps the badges: waiting approvals and accounts to check", () => {
    const g = groupNav([{ path: "/", label: "Dashboard", count: 0 }, { path: "/approvals", label: "Approvals", count: 4 }, { path: "/treasury", label: "Weekly treasury", count: 2 }]);
    expect(flatLinks(g).map((l) => [l.key, l.count])).toEqual([["/", 0], ["/approvals", 4], ["/treasury", 2]]);
  });
  it("labels the payee list Individuals", () => { expect(navFor(me({ isAdmin: true })).find((m) => m.path === "/payees")!.label).toBe("Individuals"); });
});

describe("the current link", () => {
  const admin = flatLinks(groupsFor(me({ isAdmin: true })));
  const at = (path: string, query = "") => admin.filter((l: NavLink) => isCurrentLink(l, path, new URLSearchParams(query))).map((l) => l.key);
  it("Vendors on both of its pages, and below them", () => { expect(at("/suppliers")).toEqual(["vendors"]); expect(at("/payees")).toEqual(["vendors"]); });
  it("Companies only on the Companies tab; Administration on every other tab", () => {
    expect(at("/admin", "tab=companies")).toEqual(["companies"]); expect(at("/admin")).toEqual(["/admin"]); expect(at("/admin", "tab=roles")).toEqual(["/admin"]); expect(at("/admin/people/1")).toEqual(["/admin"]);
  });
  it("one link at a time elsewhere", () => { expect(at("/")).toEqual(["/"]); expect(at("/requests/new")).toEqual(["/requests"]); expect(at("/treasury/week/1")).toEqual(["/treasury"]); });
  it("without the query string known yet, Administration is current on its page", () => { expect(admin.filter((l) => isCurrentLink(l, "/admin", null)).map((l) => l.key)).toEqual(["/admin"]); });
});

describe("the company scope indicator", () => {
  const two = [{ id: "a", name: "Alpha PLC" }, { id: "b", name: "Beta SC" }];
  it("names the chosen company", () => { expect(scopeText(two, "b")).toEqual({ label: "Beta SC", all: false }); });
  it("says all companies when none is chosen", () => { expect(scopeText(two, null)).toEqual({ label: "All my companies (2)", all: true }); });
  it("ignores a company that is not the person's own", () => { expect(scopeText(two, "zzz")).toEqual({ label: "All my companies (2)", all: true }); });
  it("one company: its name; none: nothing", () => { expect(scopeText([two[0]], null)).toEqual({ label: "Alpha PLC", all: false }); expect(scopeText([], null)).toBeNull(); });
});
