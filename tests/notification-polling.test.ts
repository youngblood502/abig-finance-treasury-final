import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { Client } from "pg";
import { rows, setupDb, urlFor, user } from "./helpers";

// The screen polls /api/notifications/state to keep the bell, the sidebar and the Notifications page current. Polling must never count as activity:
// a screen left open must still reach the 30-minute idle sign-out. Run under production settings (no development sign-in shortcut).
const jar = { token: "", passive: false };
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => {
  if (name === "abig_passive") return jar.passive ? { value: "1" } : undefined;
  return jar.token ? { value: jar.token } : undefined;
} }) }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`REDIRECT ${to}`); } }));

const DB = "abig_test_notification_polling";
const PASSWORD = "a-long-test-password-2026";
let owner: Client;
let auth: typeof import("../src/lib/auth");
let route: typeof import("../src/app/api/notifications/state/route");
let session: typeof import("../src/lib/session");

beforeAll(async () => {
  owner = (await setupDb(DB)).owner;
  await owner.query("ALTER ROLE abig_auth LOGIN PASSWORD 'auth'");
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("APP_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
  vi.stubEnv("AUTH_DATABASE_URL", urlFor(DB, ["abig_auth", "auth"]));
  vi.stubEnv("DATABASE_URL", urlFor(DB, ["abig_app", "app"]));
  const g = globalThis as { authPool?: unknown; pool?: unknown };
  g.authPool = undefined; g.pool = undefined;
  auth = await import("../src/lib/auth");
  route = await import("../src/app/api/notifications/state/route");
  session = await import("../src/lib/session");
  const { hashPassword } = await import("../src/lib/crypto");
  await owner.query("UPDATE users SET password_hash = $1, must_change_password = false, totp_enabled = false, totp_secret_enc = NULL, failed_logins = 0, locked_until = NULL WHERE id = $2",
    [await hashPassword(PASSWORD), user.dawit]);
  // Two notifications for Dawit, one read, and one for Hana (another company), straight into the table.
  await owner.query(`INSERT INTO user_notifications (user_id, event_type, payload, read_at) VALUES ($1,'ACCOUNT_SHORTFALL','{"account_label":"Awash"}',NULL), ($1,'ACCOUNT_SHORTFALL','{"account_label":"Awash"}',now()), ($2,'ACCOUNT_SHORTFALL','{"account_label":"CBE"}',NULL)`, [user.dawit, user.hana]);
});
afterAll(async () => {
  const g = globalThis as { authPool?: { end: () => Promise<void> }; pool?: { end: () => Promise<void> } };
  await g.authPool?.end(); await g.pool?.end(); g.authPool = undefined; g.pool = undefined;
  vi.unstubAllEnvs(); await owner?.end();
});

const lastSeen = async () => (await rows(owner, "SELECT last_seen_at FROM sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1", [user.dawit]))[0].last_seen_at as Date;
const ageSession = (minutes: number) => owner.query("UPDATE sessions SET last_seen_at = now() - make_interval(mins => $2) WHERE user_id = $1", [user.dawit, minutes]);

describe("polling the notification state", () => {
  it("signed out: 401 and nothing else", async () => {
    jar.token = "";
    const r = await route.GET();
    expect(r.status).toBe(401);
    expect(r.headers.get("cache-control")).toBe("private, no-store");
  });
  it("answers with the person's own unread count and a token, and does not count as activity", async () => {
    const login = await auth.login({ email: (await rows(owner, "SELECT email FROM users WHERE id = $1", [user.dawit]))[0].email, password: PASSWORD });
    if (!login.ok) throw new Error(login.error);
    jar.token = login.token;
    await ageSession(10);
    const before = await lastSeen();
    const r = await route.GET();
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body).toEqual({ unread: 1, version: expect.stringMatching(/^[0-9a-f]{32}$/) });   // Hana's notification is not counted
    expect((await lastSeen()).getTime()).toBe(before.getTime());
    // Opening a page does count: the normal check still moves it on.
    expect(await auth.validateSession(jar.token)).toBeTruthy();
    expect((await lastSeen()).getTime()).toBeGreaterThan(before.getTime());
  });
  it("an automatic redraw of the page (the passive cookie) is not activity either; a page the person opens is", async () => {
    await ageSession(10);
    const before = await lastSeen();
    jar.passive = true;
    expect(await session.getSession()).toEqual({ id: user.dawit, mustChange: false });   // the redraw is still signed in
    expect((await lastSeen()).getTime()).toBe(before.getTime());
    jar.passive = false;
    expect(await session.getSession()).toEqual({ id: user.dawit, mustChange: false });
    expect((await lastSeen()).getTime()).toBeGreaterThan(before.getTime());
    // The cookie cannot keep a session alive: an idle one is refused with it as without it.
    await ageSession(31); jar.passive = true;
    expect(await session.getSession()).toBeNull();
    jar.passive = false; await ageSession(0);
  });
  it("a screen left open for 30 minutes is signed out, however often it polled", async () => {
    await ageSession(29);
    for (let i = 0; i < 3; i++) expect((await route.GET()).status).toBe(200);
    await ageSession(31);
    expect((await route.GET()).status).toBe(401);
    expect(await auth.validateSession(jar.token)).toBeNull();
  });
  it("the token changes when a notification arrives, is read, cleared or restored, and not otherwise", async () => {
    const state = async () => (await rows(owner, "SELECT * FROM (SELECT set_config('app.user_id', $1, true)) s, my_notification_state()", [user.dawit]))[0] as { unread: number; version: string };
    await owner.query("BEGIN");
    try {
      const v0 = (await state()).version;
      expect((await state()).version).toBe(v0);
      const [n] = await rows(owner, "INSERT INTO user_notifications (user_id, event_type, payload, created_at) VALUES ($1,'ACCOUNT_SHORTFALL','{}', now() + interval '1 second') RETURNING id", [user.dawit]);
      const v1 = await state(); expect(v1.version).not.toBe(v0); expect(v1.unread).toBe(2);
      await owner.query("SELECT mark_notification_read($1)", [n.id]);
      const v2 = await state(); expect(v2.version).not.toBe(v1.version); expect(v2.unread).toBe(1);
      await owner.query("SELECT archive_notification($1)", [n.id]);
      const v3 = await state(); expect(v3.version).not.toBe(v2.version);
      await owner.query("SELECT restore_notification($1)", [n.id]);
      const v4 = await state(); expect(v4.version).not.toBe(v3.version);
      // Someone else's notifications do not move Dawit's token.
      await owner.query("INSERT INTO user_notifications (user_id, event_type, payload) VALUES ($1,'ACCOUNT_SHORTFALL','{}')", [user.hana]);
      expect((await state()).version).toBe(v4.version);
    } finally { await owner.query("ROLLBACK"); }
  });
});
