import { randomBytes } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { hashPassword } from "../../ops/hash.mjs";
import { actAs, ASKU, authorized, AWASH, enterFigure, fn, mk, rows, urlFor, user } from "../helpers";
import { signIn, startApp, type App } from "./app";
import type { Page } from "./browser";

vi.setConfig({ testTimeout: 240_000, hookTimeout: 300_000 });
let app: App;
const DB = "abig_test_e2e_notification_center";
const password = randomBytes(24).toString("base64url");
let manager: { email: string }, accountant: { email: string };
beforeAll(async () => {
  app = await startApp(DB);
  [manager] = await rows(app.owner, "UPDATE users SET password_hash=$2 WHERE id=$1 RETURNING email", [user.dawit, await hashPassword(password)]);
  [accountant] = await rows(app.owner, "UPDATE users SET password_hash=$2 WHERE id=$1 RETURNING email", [user.meron, await hashPassword(password)]);
});
afterAll(async () => { await app?.stop(); });

/** The worker's in-app fan-out, run now instead of waiting for its 30-second pass. */
async function fanOut() {
  const w = new Client({ connectionString: urlFor(DB, ["abig_worker", "w"]) }); await w.connect();
  try { await w.query("SELECT fan_out_notifications(500)"); } finally { await w.end(); }
}
/** Opens the bell with the keyboard, as a person using it without a mouse would. */
async function openBell(p: Page) {
  await p.js(`document.querySelector("[data-slot=notification-bell]").focus()`); await p.press("Enter");
  await p.until("the bell menu", () => p.js<boolean>(`!!document.querySelector("[role=menu]")`));
}
/** A row's own button (Open, Clear, Restore), found by its accessible name: "Clear: <the notification's title>". */
const rowButton = (p: Page, verb: string, title: string) => p.click(verb, { sel: `main button[aria-label^="${verb}: "][aria-label*=${JSON.stringify(title)}]` });
const bellLabel = (p: Page) => p.js<string>(`document.querySelector("[data-slot=notification-bell]").getAttribute("aria-label")`);

it("a Finance Manager rejects at verification and approves an Accountant's reversal request; the Accountant sees both in Notifications", async () => {
  const db = app.owner;
  await db.query("BEGIN");
  await actAs(db, user.meron);
  await enterFigure(db, AWASH, 1000000);
  const waiting = await mk(db, user.meron, { account: AWASH, amounts: [80] });
  await fn(db, "wf_submit", waiting);
  const unsent = await authorized(db, { account: AWASH, amounts: [50] });
  await db.query("COMMIT");

  // The Accountant asks; no direct reversal is offered to them.
  const acc = await app.browser.person(app.base);
  await signIn(acc, accountant.email, password);
  await acc.go(`/requests/${unsent.id}`);
  expect(await acc.text()).not.toContain("Reverse debit");
  await acc.click("Request debit reversal");
  await acc.fill("amount", "50");
  await acc.fill("reason", "Bank says the transfer bounced");
  await acc.click("Send for approval", { sel: "button[type=submit]" });
  await acc.sees("Reversal and returned-funds requests");
  await acc.sees("Waiting for approval");
  expect((await rows(db, "SELECT workflow_state::text s FROM payment_requests WHERE id=$1", [unsent.id]))[0].s).toBe("AUTHENTICATED");
  await fanOut();

  // The Finance Manager: the request is in Notifications, highlighted as needing action, and in Approvals.
  const fm = await app.browser.person(app.base);
  await signIn(fm, manager.email, password);
  await fm.go("/notifications?view=action");
  await fm.sees("Needs your action");
  await fm.sees(/asks to reverse the debit/);
  await fm.go("/approvals");
  await fm.sees("Reversal and returned-funds requests");

  // Rejects the request waiting for verification, with a reason the form insists on.
  await fm.go(`/requests/${waiting}`);
  await fm.click("Reject");
  await fm.fill("reason", "Duplicate invoice");
  await fm.click("Reject", { sel: "button[type=submit]" });
  await fm.sees("Rejected");
  expect((await rows(db, "SELECT workflow_state::text s FROM payment_requests WHERE id=$1", [waiting]))[0].s).toBe("REJECTED");

  // Approves the reversal.
  await fm.go(`/requests/${unsent.id}`);
  await fm.click("Approve request");
  await fm.click("Approve and reverse", { sel: "button[type=submit]" });
  await fm.sees("Debit reversed, account credited");
  expect((await rows(db, "SELECT workflow_state::text s FROM payment_requests WHERE id=$1", [unsent.id]))[0].s).toBe("REVERSED");
  await fanOut();

  // The Accountant's notification centre: the rejection and the approved reversal, flagged; filtering by event narrows it.
  await acc.go("/notifications");
  await acc.sees(/was rejected at verification by/);
  await acc.sees(/reversed by .*approving .*request/);
  await acc.sees("Debit reversed");
  await acc.go("/notifications?event=credits");
  const credits = await acc.text();
  expect(credits).toMatch(/reversed by/);
  expect(credits).not.toMatch(/was rejected at verification/);
  await acc.click("Mark all as read", { sel: "main button[type=submit]" });
  await acc.go("/notifications?view=unread");
  await acc.sees("Nothing unread");
});

it("the inbox: bell and page agree; open keeps it, clear and restore, clear all read, refresh without reloading, the approval stays queued; light, dark and phone", async () => {
  const db = app.owner;
  await db.query("DELETE FROM user_notifications WHERE user_id = $1", [user.dawit]);
  await db.query("BEGIN");
  await actAs(db, user.meron);
  const pending = await mk(db, user.meron, { account: AWASH, amounts: [90] });
  await fn(db, "wf_submit", pending);
  await db.query("COMMIT");
  const no = (await rows(db, "SELECT request_no FROM payment_requests WHERE id = $1", [pending]))[0].request_no as string;
  const add = (type: string, payload: object, ago: string, read: boolean, request: string | null = null) => db.query(
    `INSERT INTO user_notifications (user_id, event_type, request_id, payload, created_at, read_at, company_id) VALUES ($1,$2,$3,$4,now() - $5::interval, CASE WHEN $6 THEN now() END, $7) RETURNING id`,
    [user.dawit, type, request, payload, ago, read, ASKU]);
  await add("REQUEST_SUBMITTED", { request_no: no, actor_name: "Meron (ASKU accountant)" }, "5 minutes", false, pending);
  await add("ACCOUNT_SHORTFALL", { account_label: "E2E Shortfall Account", shortfall_amount: 1200, path: "/accounts" }, "1 hour", false);
  await add("ACCOUNT_OPENING_OVERDUE", { account_label: "E2E Opening Account", week_start: "2026-12-07", path: "/treasury" }, "3 days", true);

  const p = await app.browser.person(app.base);
  await signIn(p, manager.email, password);
  await p.go("/notifications");
  // Summary, views, groups, the action first, event icons in their colours.
  const tiles = await p.js<string[]>(`[...document.querySelectorAll("main [data-slot=stat-tile]")].map((e) => e.innerText.replace(/\\s+/g, " ").trim())`);
  expect(tiles).toEqual([expect.stringMatching(/^Inbox 3/), expect.stringMatching(/^Unread 2/), expect.stringMatching(/^Action required 2/), expect.stringMatching(/^Archived 0/)]);
  await p.sees("Inbox (3)"); await p.sees("Action required (2)");   // the request to verify, and the unread shortfall
  expect(await p.js<string[]>(`[...document.querySelectorAll("main h2")].map((e) => e.innerText)`)).toEqual(expect.arrayContaining([expect.stringMatching(/today/i), expect.stringMatching(/earlier/i)]));
  const first = await p.js<{ actionable: boolean; tone: string }>(`(() => { const e = document.querySelector("main [data-slot=notification]"); return { actionable: e.dataset.actionable === "true", tone: e.querySelector("[data-slot=event-icon]").dataset.tone }; })()`);
  expect(first).toEqual({ actionable: true, tone: "info" });
  expect(await p.js<string>(`document.querySelector("main [data-slot=event-icon][data-tone=danger]") ? "danger" : ""`)).toBe("danger");   // the shortfall, in red

  // The bell shows the same: its counts and the action first.
  expect(await bellLabel(p)).toBe("Notifications, 2 unread, 2 need your action");
  await openBell(p);
  expect(await p.js<string>(`document.querySelector("[data-slot=bell-summary]").innerText`)).toMatch(/2 unread · 2 need your action/);
  expect(await p.js<boolean>(`document.querySelector("[data-slot=bell-item]").dataset.actionable === "true"`)).toBe(true);
  await p.press("Escape");

  // Opening one marks it read, goes to its page, and it stays in the inbox.
  await rowButton(p, "Open", "E2E Shortfall Account");
  await p.until("the accounts page", async () => (await p.js<string>("location.pathname")) === "/accounts");
  expect((await rows(db, "SELECT read_at IS NOT NULL AS r FROM user_notifications WHERE user_id = $1 AND event_type = 'ACCOUNT_SHORTFALL'", [user.dawit]))[0].r).toBe(true);
  await p.go("/notifications");
  await p.sees("E2E Shortfall Account");
  expect(await bellLabel(p)).toBe("Notifications, 1 unread, 1 need your action");

  // Clear one: it moves to Archived; restore brings it back.
  await rowButton(p, "Clear", "E2E Opening Account");
  await p.sees("Archived (1)");
  expect(await p.text()).not.toContain("E2E Opening Account");
  await p.go("/notifications?view=archived");
  await p.sees("E2E Opening Account");
  await rowButton(p, "Restore", "E2E Opening Account");
  await p.sees("Nothing cleared");
  await p.go("/notifications");
  await p.sees("E2E Opening Account");

  // Clearing the approval's notification leaves the request in the approval queue.
  await rowButton(p, "Clear", no);
  await p.sees("Archived (1)");
  await p.go("/approvals");
  await p.sees(no);

  // Clear all read: the two read ones go, nothing unread does.
  await p.go("/notifications");
  await p.click("Clear all read", { sel: "main button[type=submit]" });
  await p.sees("Archived (3)");
  expect(await rows(db, "SELECT event_type, read_at IS NOT NULL AS r, archived_at IS NOT NULL AS a FROM user_notifications WHERE user_id = $1 ORDER BY event_type", [user.dawit]))
    .toEqual([{ event_type: "ACCOUNT_OPENING_OVERDUE", r: true, a: true }, { event_type: "ACCOUNT_SHORTFALL", r: true, a: true }, { event_type: "REQUEST_SUBMITTED", r: true, a: true }]);

  // A new notification arrives while nobody touches the page: within one poll (30 s) the bell, the sidebar and the list show it, with no click, key
  // press, focus change or reload. The view and filters (the address), a search typed but not sent, and the scroll position stay; the redraw does
  // not count as activity, so the session's idle clock does not move.
  for (let i = 0; i < 20; i++) await add("ACCOUNT_SHORTFALL", { account_label: `E2E Filler ${i}`, shortfall_amount: 10 }, `${2 + i} days`, false);
  const filtered = `/notifications?view=unread&company=${ASKU}`;
  await p.go(filtered);
  await p.sees("E2E Filler 0");
  await p.js(`(() => { window.__e2eSamePage = true; document.querySelector("main input[name=q]").value = "typed, not sent"; window.scrollTo(0, 400); })()`);
  const scrolled = await p.js<number>("window.scrollY");
  expect(scrolled).toBeGreaterThan(0);
  await db.query("UPDATE sessions SET last_seen_at = now() - interval '10 minutes' WHERE user_id = $1", [user.dawit]);
  const idleSince = (await rows(db, "SELECT max(last_seen_at) t FROM sessions WHERE user_id = $1", [user.dawit]))[0].t as Date;
  await add("RECONCILIATION_SUBMITTED", { week_start: "2026-12-07", account_label: "E2E New Week", path: "/treasury" }, "0 seconds", false);
  await p.until("the new notification on the page by itself", async () => (await p.text()).includes("E2E New Week"), 75_000);
  expect(await bellLabel(p)).toMatch(/^Notifications, 21 unread/);
  expect(await p.js<string>(`document.querySelector('nav a[href="/notifications"]').innerText.replace(/\\s+/g, " ")`)).toMatch(/21 unread/);
  expect(await p.js(`({ same: window.__e2eSamePage === true, at: location.pathname + location.search, typed: document.querySelector("main input[name=q]").value, y: window.scrollY, passive: document.cookie.includes("abig_passive=1") })`))
    .toEqual({ same: true, at: filtered, typed: "typed, not sent", y: scrolled, passive: false });
  expect((await rows(db, "SELECT max(last_seen_at) t FROM sessions WHERE user_id = $1", [user.dawit]))[0].t.getTime()).toBe(idleSince.getTime());
  // The bell shows it too, at once, the same way.
  await openBell(p);
  expect(await p.js<string>(`document.querySelector("[role=menu]").innerText`)).toContain("E2E New Week");
  await p.press("Escape");
  // A page the person opens does count as activity.
  await db.query("DELETE FROM user_notifications WHERE user_id = $1 AND payload->>'account_label' LIKE 'E2E Filler %'", [user.dawit]);
  await p.go("/notifications");
  await p.sees("E2E New Week");
  expect((await rows(db, "SELECT max(last_seen_at) t FROM sessions WHERE user_id = $1", [user.dawit]))[0].t.getTime()).toBeGreaterThan(idleSince.getTime());

  // Dark theme: the same page, its colours from the dark palette.
  const infoLight = await p.js<string>(`getComputedStyle(document.querySelector("main [data-slot=event-icon]")).backgroundColor`);
  await p.js(`localStorage.setItem("abig-theme", "dark")`);
  await p.go("/notifications");
  expect(await p.js<string>(`document.documentElement.dataset.theme`)).toBe("dark");
  expect(await p.js<string>(`getComputedStyle(document.querySelector("main [data-slot=event-icon]")).backgroundColor`)).not.toBe(infoLight);
  await openBell(p);
  expect(await p.js<number>(`document.querySelectorAll("[data-slot=bell-item]").length`)).toBe(1);
  await p.press("Escape");
  await p.js(`localStorage.setItem("abig-theme", "light")`);

  // Phone width: nothing wider than the screen, the bell menu included.
  await (p as unknown as { send(m: string, x: object): Promise<unknown> }).send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await p.go("/notifications");
  expect(await p.js<number>("document.documentElement.scrollWidth - window.innerWidth")).toBe(0);
  await openBell(p);
  expect(await p.js<number>(`(() => { const r = document.querySelector("[role=menu]").getBoundingClientRect(); return Math.max(0, r.right - window.innerWidth, -r.left); })()`)).toBe(0);
  await p.press("Escape");
});

it("the pages raised no error in the browser", () => { expect(app.browser.problems.filter((x) => !/React DevTools|favicon|Failed to load resource/.test(x))).toEqual([]); });
