import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { Client } from "pg";
import { rows, setupDb, urlFor, user } from "./helpers";

// Two-step verification is optional in every environment, production included. Run here under production settings, with the old REQUIRE_MFA
// switch still set to "true" as an old .env might have it: it must change nothing. Whoever turned two-step on must still give a valid code.
const jar = { token: "" };
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => (jar.token ? { value: jar.token } : undefined) }) }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`REDIRECT ${to}`); } }));

const DB = "abig_test_mfa";
const PASSWORD = "a-long-test-password-2026";
let owner: Client;
let auth: typeof import("../src/lib/auth");
let session: typeof import("../src/lib/session");
let crypto: typeof import("../src/lib/crypto");

beforeAll(async () => {
  owner = (await setupDb(DB)).owner;
  await owner.query("ALTER ROLE abig_auth LOGIN PASSWORD 'auth'");
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("REQUIRE_MFA", "true");
  vi.stubEnv("APP_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
  vi.stubEnv("AUTH_DATABASE_URL", urlFor(DB, ["abig_auth", "auth"]));
  (globalThis as { authPool?: unknown }).authPool = undefined;
  auth = await import("../src/lib/auth"); session = await import("../src/lib/session"); crypto = await import("../src/lib/crypto");
  const hash = await crypto.hashPassword(PASSWORD);
  await owner.query("UPDATE users SET password_hash = $1, must_change_password = false, totp_enabled = false, totp_secret_enc = NULL, totp_last_step = NULL, failed_logins = 0, locked_until = NULL WHERE id = ANY($2::uuid[])",
    [hash, [user.admin, user.meron, user.lidya, user.hana]]);
});
afterAll(async () => {
  await (globalThis as { authPool?: { end: () => Promise<void> } }).authPool?.end();
  (globalThis as { authPool?: unknown }).authPool = undefined;
  vi.unstubAllEnvs(); vi.useRealTimers();
  await owner?.end();
});

const emailOf = async (id: string) => (await rows(owner, "SELECT email FROM users WHERE id = $1", [id]))[0].email as string;
const lastEvent = async (id: string) => (await rows(owner, "SELECT event FROM auth_events WHERE user_id = $1 ORDER BY occurred_at DESC LIMIT 1", [id]))[0]?.event;
const atStep = (step: number) => vi.setSystemTime(step * 30_000 + 5_000);

describe("two-step verification is optional", () => {
  it("no longer exports a switch that makes it required", () => {
    expect("mfaRequired" in session).toBe(false);
  });

  it("people without it, finance roles and administrators alike, sign in with their password and are sent nowhere to set it up", async () => {
    for (const id of [user.meron, user.lidya, user.hana, user.admin]) {   // Accountant, Finance Manager, Owner (seed roles) and the administrator
      const r = await auth.login({ email: await emailOf(id), password: PASSWORD });
      expect(r.ok).toBe(true);
      jar.token = r.ok ? r.token : "";
      expect(await session.getSession()).toEqual({ id, mustChange: false });
      expect(await session.currentUserId()).toBe(id);   // would throw "REDIRECT /account/security" if it were still required
    }
  });

  it("a wrong password still fails, and the account still locks after repeated failures", async () => {
    const email = await emailOf(user.hana);
    for (let i = 0; i < auth.MAX_FAILS; i++) expect((await auth.login({ email, password: "wrong" })).ok).toBe(false);
    expect(await auth.login({ email, password: PASSWORD })).toEqual({ ok: false, error: "Too many attempts. Try again in a few minutes." });
    await owner.query("UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = $1", [user.hana]);
  });
});

describe("with two-step verification turned on", () => {
  const base = Math.floor(Date.UTC(2026, 11, 1, 9) / 30_000);
  let secret = "";

  it("anyone can turn it on voluntarily", async () => {
    vi.useFakeTimers({ toFake: ["Date"] }); atStep(base);
    await auth.startTotp(user.meron);
    secret = (await auth.pendingTotp(user.meron))!.secret;
    expect(await auth.enableTotp(user.meron, "000000" === crypto.totpAt(secret, base) ? "111111" : "000000")).toBe(false);
    expect(await auth.enableTotp(user.meron, crypto.totpAt(secret, base))).toBe(true);
    expect((await rows(owner, "SELECT totp_enabled FROM users WHERE id = $1", [user.meron]))[0].totp_enabled).toBe(true);
  });

  it("sign-in without a code, with a wrong code or with a used code is refused, in production as anywhere", async () => {
    const email = await emailOf(user.meron);
    atStep(base + 1);
    expect((await auth.login({ email, password: PASSWORD })).ok).toBe(false);
    expect(await lastEvent(user.meron)).toBe("MFA_FAILED");
    expect((await auth.login({ email, password: PASSWORD, code: crypto.totpAt(secret, base) })).ok).toBe(false);   // already used to turn it on
    expect((await auth.login({ email, password: PASSWORD, code: crypto.totpAt(secret, base + 5) })).ok).toBe(false);
    const r = await auth.login({ email, password: PASSWORD, code: crypto.totpAt(secret, base + 1) });
    expect(r.ok).toBe(true);
    jar.token = r.ok ? r.token : "";
    expect(await session.getSession()).toEqual({ id: user.meron, mustChange: false });
  });

  it("signing in and reading the session never turn it off", async () => {
    expect((await rows(owner, "SELECT totp_enabled, totp_secret_enc IS NOT NULL AS has_secret FROM users WHERE id = $1", [user.meron]))[0]).toEqual({ totp_enabled: true, has_secret: true });
  });

  it("is turned off only by the person, with their password and a current code", async () => {
    atStep(base + 2);
    expect(await auth.disableTotp(user.meron, "wrong", crypto.totpAt(secret, base + 2))).toBe(false);
    expect(await auth.disableTotp(user.meron, PASSWORD, crypto.totpAt(secret, base + 1))).toBe(false);   // a code already used
    expect(await auth.disableTotp(user.meron, PASSWORD, crypto.totpAt(secret, base + 2))).toBe(true);
    expect(await lastEvent(user.meron)).toBe("MFA_DISABLED");
    expect((await auth.login({ email: await emailOf(user.meron), password: PASSWORD })).ok).toBe(true);
  });

  it("or reset by an administrator (the existing authorized process)", async () => {
    atStep(base + 10);
    await auth.startTotp(user.lidya);
    const s = (await auth.pendingTotp(user.lidya))!.secret;
    expect(await auth.enableTotp(user.lidya, crypto.totpAt(s, base + 10))).toBe(true);
    await expect(auth.adminResetTotp(user.meron, user.lidya)).rejects.toThrow();   // not an administrator
    expect((await rows(owner, "SELECT totp_enabled FROM users WHERE id = $1", [user.lidya]))[0].totp_enabled).toBe(true);
    await auth.adminResetTotp(user.admin, user.lidya);
    expect((await rows(owner, "SELECT totp_enabled FROM users WHERE id = $1", [user.lidya]))[0].totp_enabled).toBe(false);
  });
});
