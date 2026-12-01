import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import type { Tx } from "../src/lib/db";
import { compose } from "../src/worker/mail";
import { PHASE_2, ACTIVATE, actAs, ASKU, AWASH, BERBERO, DEACTIVATE, fails, fn, integritySql, mk, REACTIVATE, rows, SEED_SETUP_GAPS, setupDb, user } from "./helpers";

// Finance decisions of 24 November 2026 on company activation: scheduled requests of an inactive company are held (1), editing details never changes the
// status (2), and an active company keeps its setup whatever happens at the same moment (4). Who may be added where (3, widened by P20), deactivating a person
// (P21) and who is told (P22) are in company-repair.test.ts.
// The database is tested as the application reaches it: the abig_app login, real transactions that commit, and two sessions at once.
const DB = "abig_test_company_setup", DAILY = "c0000000-0000-4000-8000-000000000004";
vi.setConfig({ testTimeout: 60_000 });
const env = vi.hoisted(() => ({ appUrl: "", actingAs: "" }));
class Redirected extends Error { constructor(public url: string) { super("redirect " + url); } }
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Redirected(url); }, notFound: () => { throw new Redirected("/404"); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/session", () => ({ COOKIE: "x", currentUserId: async () => env.actingAs }));
vi.mock("@/lib/db", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/lib/db")>();
  const { Client: PgClient } = await import("pg");
  return {
    ...real,
    withUser: async <T,>(uid: string, work: (tx: Tx) => Promise<T>): Promise<T> => {
      const c = new PgClient({ connectionString: env.appUrl }); await c.connect();
      try {
        await c.query("BEGIN"); await c.query("SELECT set_config('app.user_id', $1, true)", [uid]);
        const r = await work({ q: async (sql: string, p?: unknown[]) => (await c.query(sql, p as unknown[])).rows } as unknown as Tx);
        await c.query("COMMIT"); return r;
      } catch (e) { await c.query("ROLLBACK").catch(() => {}); throw e; } finally { await c.end(); }
    },
  };
});

let owner: Client; let workerUrl: string; let seq = 0;
beforeAll(async () => { const d = await setupDb(DB); owner = d.owner; env.appUrl = d.appUrl; workerUrl = d.workerUrl; });
afterAll(async () => { await owner?.end(); });

// ---------- Committed data, made on the owner connection ----------
async function commit<T>(work: (c: Client) => Promise<T>): Promise<T> {
  await owner.query("BEGIN");
  try { const r = await work(owner); await owner.query("COMMIT"); return r; } catch (e) { await owner.query("ROLLBACK"); throw e; }
}
async function scratch<T>(work: () => Promise<T>): Promise<T> { await owner.query("BEGIN"); try { return await work(); } finally { await owner.query("ROLLBACK"); } }
type Person = { id: string; membership: string };
const person = async (c: Client, company: string, roles: string[]): Promise<Person> => {
  const id = randomUUID();
  await c.query("INSERT INTO users (id, email, full_name) VALUES ($1,$2,'Test Person')", [id, `${id}@abig.test`]);
  const m = (await rows(c, "INSERT INTO company_memberships (company_id, user_id) VALUES ($1,$2) RETURNING id", [company, id]))[0].id as string;
  await c.query("INSERT INTO membership_roles (membership_id, role_id) SELECT $1, id FROM roles WHERE code = ANY($2)", [m, roles]);
  return { id, membership: m };
};
const account = async (c: Client, company: string) => { await actAs(c, user.admin); seq += 1; return (await fn(c, "register_bank_account", company, "Awash Bank", `Account ${seq}`, String(1000 + seq).slice(-4), null, 0)) as string; };
/** A new company with everything it needs, in setup. `roles` replaces the three usual ones. */
const inSetup = (roles: [string, string, string] = ["ACCOUNTANT", "FINANCE_MANAGER", "OWNER"]) => commit(async (c) => {
  seq += 1; await actAs(c, user.admin);
  const id = (await fn(c, "admin_create_company", `CS${seq}`, `Setup ${seq} PLC`, `88800${String(seq).padStart(5, "0")}`, "+251911223344")) as string;
  const acct = await account(c, id);
  return { id, acct, accountant: await person(c, id, [roles[0]]), fm: await person(c, id, [roles[1]]), own: await person(c, id, [roles[2]]) };
});
const activated = async (roles?: [string, string, string]) => { const x = await inSetup(roles); await commit(async (c) => { await actAs(c, user.admin); await c.query(ACTIVATE, [x.id]); }); return x; };
const deactivated = async () => { const x = await activated(); await commit(async (c) => { await actAs(c, user.admin); await c.query(DEACTIVATE, [x.id]); }); return x; };
/** A role of its own, so that switching it off touches only the company of the test. */
const ownRole = (permission: string) => commit(async (c) => {
  seq += 1; const code = `ROLE_${seq}`;
  const id = (await rows(c, "INSERT INTO roles (code, name) VALUES ($1,$1) RETURNING id", [code]))[0].id as string;
  await c.query("INSERT INTO role_permissions (role_id, permission_id) SELECT $1, id FROM permissions WHERE code = $2", [id, permission]);
  return { id, code };
});
const active = async (id: string) => (await rows(owner, "SELECT is_active a FROM companies WHERE id = $1", [id]))[0].a as boolean;
const failed = async (id: string) => (await rows(owner, "SELECT company_setup_failed($1) f", [id]))[0].f as string[];
const version = async (id: string) => (await rows(owner, "SELECT activation_version v FROM companies WHERE id = $1", [id]))[0].v as number;

// ---------- Sessions as the application ----------
async function session(who: string) {
  const c = new Client({ connectionString: env.appUrl }); await c.connect();
  await c.query("SET lock_timeout = '20s'"); await c.query("BEGIN"); await c.query("SELECT set_config('app.user_id', $1, true)", [who]);
  return c;
}
/** One application transaction: "done", or the message it was refused with (which may come from the COMMIT). */
async function once(who: string, ...statements: [string, unknown[]][]): Promise<string> {
  const c = await session(who);
  try { for (const [sql, p] of statements) await c.query(sql, p); await c.query("COMMIT"); return "done"; } catch (e) { return (e as Error).message; } finally { await c.end(); }
}
type Step = [who: string, sql: string, p: unknown[]];
/** `first` runs and keeps its transaction open; `second` must be waiting for it; then `first` ends and `second` goes on to its own commit. */
async function race(first: Step, second: Step, end: "COMMIT" | "ROLLBACK" = "COMMIT") {
  const a = await session(first[0]);
  try {
    await a.query(first[1], first[2]);
    let settled = false;
    const later = once(second[0], [second[1], second[2]]).finally(() => { settled = true; });
    let waited = false;
    for (let i = 0; i < 100 && !waited && !settled; i++) {
      await new Promise((r) => setTimeout(r, 50));
      waited = (await rows(owner, "SELECT count(*)::int n FROM pg_stat_activity WHERE datname = $1 AND wait_event_type = 'Lock' AND usename = 'abig_app'", [DB]))[0].n > 0;
    }
    let firstResult = "done";
    try { await a.query(end); } catch (e) { firstResult = (e as Error).message; }
    return { waited, first: firstResult, second: await later };
  } finally { await a.end(); }
}
const REMOVE_ROLES = "DELETE FROM membership_roles WHERE membership_id = $1", LEAVE = "UPDATE company_memberships SET revoked_at = now() WHERE id = $1";
const CLOSE_ACCOUNT = "SELECT deactivate_account($1,'COMPANY_DECISION',NULL)", USER_OFF = "SELECT admin_deactivate_user($1,'Left the company')", ROLE_OFF = "UPDATE roles SET is_active = false WHERE id = $1";
const KEPT = /is active and would lose part of its setup/;
const admin = user.admin;

describe("decision 4: an active company keeps its setup", () => {
  it("its last qualifying account cannot be deactivated; nothing about the account changes", async () => {
    const x = await activated();
    expect(await once(x.own.id, [CLOSE_ACCOUNT, [x.acct]])).toMatch(/would lose part of its setup: the company needs an active bank account/);
    expect((await rows(owner, "SELECT is_active a FROM company_bank_accounts WHERE id = $1", [x.acct]))[0].a).toBe(true);
    expect(await rows(owner, "SELECT 1 FROM account_status_events WHERE account_id = $1", [x.acct])).toEqual([]);
    expect(await rows(owner, "SELECT 1 FROM notification_outbox WHERE event_type = 'ACCOUNT_DEACTIVATED' AND payload->>'account_id' = $1", [x.acct])).toEqual([]);
  });
  it("one account can be deactivated while another qualifying one remains; a cash account does not count as one", async () => {
    const x = await activated();
    await commit(async (c) => { await actAs(c, admin); await fn(c, "register_cash_account", x.id, `Cash ${seq}`, 0); });
    expect(await once(x.own.id, [CLOSE_ACCOUNT, [x.acct]])).toMatch(KEPT);
    const second = await commit((c) => account(c, x.id));
    expect(await once(x.own.id, [CLOSE_ACCOUNT, [x.acct]])).toBe("done");
    expect(await once(x.own.id, [CLOSE_ACCOUNT, [second]])).toMatch(KEPT);
    expect(await failed(x.id)).toEqual([]);
  });
  it("a required assignment cannot be taken away, the membership cannot be ended, and nobody can give it an end date", async () => {
    const x = await activated();
    for (const p of [x.accountant, x.fm, x.own]) {
      expect(await once(admin, [REMOVE_ROLES, [p.membership]])).toMatch(KEPT);
      expect(await once(admin, [LEAVE, [p.membership]])).toMatch(KEPT);
      expect(await once(admin, ["UPDATE company_memberships SET valid_to = now() - interval '1 minute' WHERE id = $1", [p.membership]])).toMatch(/permission denied/);
      await owner.query("BEGIN"); await owner.query("UPDATE company_memberships SET valid_to = now() - interval '1 minute', valid_from = now() - interval '1 day' WHERE id = $1", [p.membership]); await expect(owner.query("COMMIT")).rejects.toThrow(KEPT);
    }
    for (const col of ["valid_from", "valid_to"]) expect(await once(admin, [`INSERT INTO company_memberships (company_id, user_id, ${col}) VALUES ($1,$2,now())`, [x.id, user.selam]])).toMatch(/permission denied/);
    expect(await failed(x.id)).toEqual([]); expect(await active(x.id)).toBe(true);
  });
  it("the three must stay three: a change that leaves two people for three steps is refused", async () => {
    const x = await activated();
    const both = await commit((c) => person(c, x.id, ["FINANCE_MANAGER", "OWNER"]));
    expect(await once(admin, [LEAVE, [x.fm.membership]])).toBe("done");                                  // `both` verifies, the Owner authenticates
    expect(await once(admin, [LEAVE, [x.own.membership]])).toMatch(/three different people are needed/);      // one person cannot do both
    expect((await rows(owner, "SELECT revoked_at FROM company_memberships WHERE id = $1", [both.membership]))[0].revoked_at).toBeNull();
  });
  it("a replacement in the same transaction is allowed, in either order, also through the role form's statements", async () => {
    const x = await activated();
    const next = randomUUID(); await commit(async (c) => { await c.query("INSERT INTO users (id, email, full_name) VALUES ($1,$2,'Replacement')", [next, `${next}@abig.test`]); });
    expect(await once(admin,
      [REMOVE_ROLES, [x.fm.membership]],                                                                  // out first: the company is short until the next two statements
      ["INSERT INTO company_memberships (company_id, user_id) VALUES ($1,$2)", [x.id, next]],
      ["INSERT INTO membership_roles (membership_id, role_id) SELECT m.id, r.id FROM company_memberships m, roles r WHERE m.user_id = $1 AND m.company_id = $2 AND r.code = 'FINANCE_MANAGER'", [next, x.id]])).toBe("done");
    expect(await failed(x.id)).toEqual([]);
    // and back: in first, out second
    expect(await once(admin, ["INSERT INTO membership_roles (membership_id, role_id) SELECT $1, id FROM roles WHERE code = 'FINANCE_MANAGER'", [x.fm.membership]],
      ["UPDATE company_memberships SET revoked_at = now() WHERE user_id = $1 AND company_id = $2", [next, x.id]])).toBe("done");
    expect(await failed(x.id)).toEqual([]);
  });
  it("a role an active company depends on cannot be switched off, and cannot lose the permission; once nothing depends on it, it can", async () => {
    const role = await ownRole("payment_request:verify"), x = await activated(["ACCOUNTANT", role.code, "OWNER"]);
    expect(await once(admin, [ROLE_OFF, [role.id]])).toMatch(KEPT);
    expect(await once(admin, ["DELETE FROM role_permissions WHERE role_id = $1", [role.id]])).toMatch(KEPT);
    expect((await rows(owner, "SELECT is_active a FROM roles WHERE id = $1", [role.id]))[0].a).toBe(true);
    await commit((c) => person(c, x.id, ["FINANCE_MANAGER"]));
    expect(await once(admin, [ROLE_OFF, [role.id]])).toBe("done");
    expect(await failed(x.id)).toEqual([]);
  });
  it("a role used by several active companies is refused for any of them", async () => {
    const role = await ownRole("payment_request:verify"), x = await activated(["ACCOUNTANT", role.code, "OWNER"]), y = await activated(["ACCOUNTANT", role.code, "OWNER"]);
    await commit((c) => person(c, x.id, ["FINANCE_MANAGER"]));                                          // x no longer depends on it; y does
    expect(await once(admin, [ROLE_OFF, [role.id]])).toMatch(KEPT);
    await commit(async (c) => { await actAs(c, admin); await c.query(DEACTIVATE, [y.id]); });
    expect(await once(admin, [ROLE_OFF, [role.id]])).toBe("done");
  });
  it("after the company is deactivated, the same changes are allowed, and it cannot be reactivated without its setup", async () => {
    const x = await deactivated();
    expect(await once(x.own.id, [CLOSE_ACCOUNT, [x.acct]])).toBe("done");
    expect(await once(admin, [LEAVE, [x.fm.membership]])).toBe("done");
    expect(await failed(x.id)).toEqual(["ACCOUNT", "VERIFIER"]);
    expect(await once(admin, [REACTIVATE, [x.id]])).toMatch(/cannot be reactivated yet: the company needs an active bank account.*Finance Manager/);
    expect(await active(x.id)).toBe(false);
  });
  it("deactivating the company and making the change in one transaction is allowed; making it first is too, because it is the state at commit that counts", async () => {
    const x = await activated(), y = await activated();
    expect(await once(admin, [DEACTIVATE, [x.id]], [LEAVE, [x.fm.membership]])).toBe("done");
    expect(await once(admin, [LEAVE, [y.fm.membership]], [DEACTIVATE, [y.id]])).toBe("done");
    expect([await active(x.id), await active(y.id)]).toEqual([false, false]);
  });
  it("cannot be got round by changing when constraints are checked", async () => {
    const x = await activated();
    expect(await once(admin, ["SET CONSTRAINTS ALL IMMEDIATE", []], [LEAVE, [x.fm.membership]])).toMatch(KEPT);
    expect(await once(admin, ["SET CONSTRAINTS ALL IMMEDIATE", []], ["SET CONSTRAINTS ALL DEFERRED", []], [LEAVE, [x.fm.membership]])).toMatch(KEPT);
    const c = await session(admin);
    try { for (const sql of ["SELECT * FROM company_setup_baseline", "DELETE FROM company_setup_baseline", "SELECT company_setup_remember(NULL)"]) expect(await fails(c, sql)).toMatch(/permission denied/); } finally { await c.end(); }
    expect(await failed(x.id)).toEqual([]);
  });
  it("holds for the owner role as well, and for the database's own ways of removing a row", async () => {
    const x = await activated();
    await owner.query("BEGIN"); await owner.query("DELETE FROM membership_roles WHERE membership_id = $1", [x.fm.membership]);
    await expect(owner.query("COMMIT")).rejects.toThrow(KEPT);
    await owner.query("BEGIN"); await owner.query("UPDATE company_bank_accounts SET is_active = false, deactivated_at = now(), deactivated_by = $2, deactivation_reason = 'COMPANY_DECISION' WHERE id = $1", [x.acct, admin]);
    await expect(owner.query("COMMIT")).rejects.toThrow(KEPT);
    expect(await failed(x.id)).toEqual([]);
  });
  it("a company that was active before these rules without a full setup stays active, can be repaired, and loses nothing it has", async () => {
    // The seed: Daily Mart has only its Accountant, and Berbero owns no account.
    expect([await active(DAILY), await failed(DAILY)]).toEqual([true, ["ACCOUNT", "VERIFIER", "AUTHORIZER"]]);
    const only = (await rows(owner, "SELECT id FROM company_memberships WHERE company_id = $1 AND revoked_at IS NULL", [DAILY]))[0].id as string;
    expect(await once(admin, [LEAVE, [only]])).toMatch(/Daily Mart is active and would lose part of its setup: .*Accountant/);
    const v = await commit((c) => person(c, DAILY, ["FINANCE_MANAGER"]));                             // a repair, although it is still not complete
    expect(await once(admin, [LEAVE, [v.membership]])).toMatch(KEPT);                                 // and what was repaired stays
    const b = (await rows(owner, "SELECT m.id FROM company_memberships m JOIN users u ON u.id = m.user_id WHERE m.company_id = $1 AND u.email = 'hana@abig.test'", [BERBERO]))[0].id as string;
    expect(await failed(BERBERO)).toEqual(["ACCOUNT"]);
    expect(await once(admin, [LEAVE, [b]])).toMatch(KEPT);
  });
  it("leaves nothing behind in the working table", async () => { expect(await rows(owner, "SELECT * FROM company_setup_baseline")).toEqual([]); });
});

describe("decision 4: two sessions at once", () => {
  it("activation and closing the account: whichever is first, the other waits and the company is never active without it", async () => {
    const x = await inSetup();
    const r = await race([x.own.id, CLOSE_ACCOUNT, [x.acct]], [admin, ACTIVATE, [x.id]]);
    expect(r).toMatchObject({ waited: true, first: "done" }); expect(r.second).toMatch(/cannot be activated yet: the company needs an active bank account/);
    expect(await active(x.id)).toBe(false);
    const y = await inSetup();
    const s = await race([admin, ACTIVATE, [y.id]], [y.own.id, CLOSE_ACCOUNT, [y.acct]]);
    expect(s).toMatchObject({ waited: true, first: "done" }); expect(s.second).toMatch(KEPT);
    expect([await active(y.id), await failed(y.id)]).toEqual([true, []]);
  });
  it("activation and taking an assignment away", async () => {
    const x = await inSetup();
    const r = await race([admin, REMOVE_ROLES, [x.fm.membership]], [admin, ACTIVATE, [x.id]]);
    expect(r).toMatchObject({ waited: true, first: "done" }); expect(r.second).toMatch(/cannot be activated yet: .*Finance Manager/);
    expect(await active(x.id)).toBe(false);
    const y = await inSetup();
    const s = await race([admin, ACTIVATE, [y.id]], [admin, REMOVE_ROLES, [y.fm.membership]]);
    expect(s).toMatchObject({ waited: true, first: "done" }); expect(s.second).toMatch(KEPT);
    expect([await active(y.id), await failed(y.id)]).toEqual([true, []]);
  });
  it("activation and deactivating a person", async () => {
    const x = await inSetup();
    const r = await race([admin, USER_OFF, [x.own.id]], [admin, ACTIVATE, [x.id]]);
    expect(r).toMatchObject({ waited: true, first: "done" }); expect(r.second).toMatch(/cannot be activated yet: .*Owner/);
    const y = await inSetup();
    const s = await race([admin, ACTIVATE, [y.id]], [admin, USER_OFF, [y.own.id]]);
    expect(s).toMatchObject({ waited: true, first: "done", second: "done" });                          // the person is deactivated, and the company with them (P21)
    expect([await active(x.id), await active(y.id)]).toEqual([false, false]);
  });
  it("activation and switching a role off", async () => {
    const r1 = await ownRole("payment_request:authenticate"), x = await inSetup(["ACCOUNTANT", "FINANCE_MANAGER", r1.code]);
    const r = await race([admin, ROLE_OFF, [r1.id]], [admin, ACTIVATE, [x.id]]);
    expect(r).toMatchObject({ waited: true, first: "done" }); expect(r.second).toMatch(/cannot be activated yet/);
    const r2 = await ownRole("payment_request:authenticate"), y = await inSetup(["ACCOUNTANT", "FINANCE_MANAGER", r2.code]);
    const s = await race([admin, ACTIVATE, [y.id]], [admin, ROLE_OFF, [r2.id]]);
    expect(s).toMatchObject({ waited: true, first: "done" }); expect(s.second).toMatch(KEPT);
    expect([await active(x.id), await active(y.id), await failed(y.id)]).toEqual([false, true, []]);
  });
  it("a conflicting change that is rolled back lets the activation through", async () => {
    const x = await inSetup();
    expect(await race([admin, REMOVE_ROLES, [x.fm.membership]], [admin, ACTIVATE, [x.id]], "ROLLBACK")).toMatchObject({ waited: true, first: "done", second: "done" });
    expect([await active(x.id), await failed(x.id)]).toEqual([true, []]);
  });
  it("two people who each could leave, leaving at once: one does, the other is refused", async () => {
    const x = await activated(), spare = await commit((c) => person(c, x.id, ["FINANCE_MANAGER"]));
    const r = await race([admin, LEAVE, [x.fm.membership]], [admin, LEAVE, [spare.membership]]);
    expect(r).toMatchObject({ waited: true, first: "done" }); expect(r.second).toMatch(KEPT);
    expect(await failed(x.id)).toEqual([]);
  });
  it("two accounts closed at once: one is, the other is refused", async () => {
    const x = await activated(), second = await commit((c) => account(c, x.id));
    const r = await race([x.own.id, CLOSE_ACCOUNT, [x.acct]], [x.own.id, CLOSE_ACCOUNT, [second]]);
    expect(r).toMatchObject({ waited: true, first: "done" }); expect(r.second).toMatch(KEPT);
    expect(await failed(x.id)).toEqual([]);
  });
  it("a replacement counted on in one session while another switches that replacement off: never both", async () => {
    const x = await activated(), role = await ownRole("payment_request:verify");
    const next = randomUUID(); await commit(async (c) => { await c.query("INSERT INTO users (id, email, full_name) VALUES ($1,$2,'Replacement')", [next, `${next}@abig.test`]); });
    const SWAP = `WITH out AS (DELETE FROM membership_roles WHERE membership_id = '${x.fm.membership}')
                  INSERT INTO membership_roles (membership_id, role_id) VALUES ($1, $2)`;
    const m = await commit(async (c) => (await rows(c, "INSERT INTO company_memberships (company_id, user_id) VALUES ($1,$2) RETURNING id", [x.id, next]))[0].id as string);
    // The swap relies on `role`, which no company used until now; switching the role off must still notice it.
    const r = await race([admin, SWAP, [m, role.id]], [admin, ROLE_OFF, [role.id]]);
    expect(r).toMatchObject({ waited: true, first: "done" }); expect(r.second).toMatch(KEPT);
    expect([await active(x.id), await failed(x.id)]).toEqual([true, []]);
    // The other order: the role is off first, so the swap is refused.
    const role2 = await ownRole("payment_request:verify"), y = await activated();
    const p = await commit((c) => person(c, y.id, []));
    const s = await race([admin, ROLE_OFF, [role2.id]], [admin, SWAP.replace(x.fm.membership, y.fm.membership), [p.membership, role2.id]]);
    expect(s).toMatchObject({ waited: true, first: "done" }); expect(s.second).toMatch(KEPT);
    expect(await failed(y.id)).toEqual([]);
  });
  it("two administrators activating at once: one does, and the other is told the status changed", async () => {
    const x = await inSetup();
    const r = await race([admin, "SELECT admin_activate_company($1,0)", [x.id]], [admin, "SELECT admin_activate_company($1,0)", [x.id]]);
    expect(r).toMatchObject({ waited: true, first: "done" }); expect(r.second).toMatch(/status was changed since you opened the page/);
    expect(await rows(owner, "SELECT 1 FROM audit_events WHERE entity_id = $1 AND action = 'COMPANY_ACTIVATED'", [x.id])).toHaveLength(1);
  });
  it("many mixed changes at once never deadlock and never leave the company short", async () => {
    const x = await activated(), spares = await commit(async (c) => [await person(c, x.id, ["FINANCE_MANAGER"]), await person(c, x.id, ["OWNER"]), await person(c, x.id, ["ACCOUNTANT"])]);
    const second = await commit((c) => account(c, x.id)), role = await ownRole("payment_request:verify");
    const lock: [string, unknown[]] = ["SELECT admin_lock_company_setup($1)", [x.id]];
    const jobs = [
      () => once(admin, lock, [LEAVE, [x.fm.membership]]), () => once(admin, lock, [LEAVE, [spares[0].membership]]),
      () => once(admin, lock, [REMOVE_ROLES, [x.own.membership]]), () => once(admin, lock, [REMOVE_ROLES, [spares[1].membership]]),
      () => once(admin, [USER_OFF, [spares[2].id]]),
      () => once(x.own.id, [CLOSE_ACCOUNT, [x.acct]]), () => once(x.own.id, [CLOSE_ACCOUNT, [second]]),
      () => once(admin, [ROLE_OFF, [role.id]]), () => once(admin, ["UPDATE roles SET is_active = false WHERE code = 'FINANCE_MANAGER'", []]),
    ];
    const out = await Promise.all(jobs.map((j) => j()));
    expect(out.filter((o) => /deadlock|lock timeout/.test(o))).toEqual([]);
    for (const o of out.filter((m) => m !== "done")) expect(o).toMatch(/would lose part of its setup|only a manager of the company/);
    expect([await active(x.id), await failed(x.id)]).toEqual([true, []]);
  });
  it("an account deactivation waiting for the company does not hold the account, so a submission passes it: no deadlock is possible between them", async () => {
    const spare = await commit((c) => account(c, ASKU)); expect(spare).toBeTruthy();
    const d = await commit(async (c) => { await actAs(c, user.meron); return mk(c, user.meron, { amounts: [10], dues: ["2099-01-01"] }); });
    // Another submission (a share lock) has the company; the deactivation waits for it.
    await owner.query("BEGIN"); await owner.query("SELECT 1 FROM companies WHERE id = $1 FOR SHARE", [ASKU]);
    let closed = ""; const closing = once(user.kebede, [CLOSE_ACCOUNT, [AWASH]]).then((x) => { closed = x; });
    for (let i = 0; i < 100; i++) { await new Promise((r) => setTimeout(r, 50)); if ((await rows(owner, "SELECT count(*)::int n FROM pg_stat_activity WHERE datname = $1 AND wait_event_type = 'Lock' AND usename = 'abig_app'", [DB]))[0].n > 0) break; }
    const submitted = await Promise.race([once(user.meron, ["SELECT wf_submit($1)", [d]]), new Promise<string>((r) => setTimeout(() => r("still waiting"), 5000))]);
    expect([submitted, closed]).toEqual(["done", ""]);
    await owner.query("COMMIT"); await closing; expect(closed).toBe("done");
    expect(await once(user.kebede, ["SELECT reactivate_account($1,true,NULL)", [AWASH]])).toBe("done");
  });
});

describe("decision 2: details and status are separate", () => {
  const go = async (action: (f: FormData) => Promise<unknown>, fields: Record<string, string>) => {
    const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.set(k, v);
    try { await action(f); throw new Error("no redirect"); } catch (e) { if (!(e instanceof Redirected)) throw e; return decodeURIComponent(e.url); }
  };
  const details = (id: string, name = "Edited PLC") => ({ id, name, tin: `TIN-${id.slice(0, 8)}`, phone: "+251911223344" });
  it("an old setup form cannot deactivate a company activated meanwhile, even with the fields the old form sent", async () => {
    const { updateCompany } = await import("../src/app/admin-actions"); env.actingAs = admin;
    const x = await activated();                                                                        // the form was opened while it was in setup: no `active` field
    expect(await go(updateCompany, details(x.id))).toMatch(/msg=Company saved/);
    expect(await active(x.id)).toBe(true);
    expect(await go(updateCompany, { ...details(x.id), active: "" })).toMatch(/msg=Company saved/);
    expect([await active(x.id), await version(x.id)]).toEqual([true, 1]);
  });
  it("an old form of an active company cannot reactivate one deactivated meanwhile", async () => {
    const { updateCompany } = await import("../src/app/admin-actions"); env.actingAs = admin;
    const x = await deactivated();
    expect(await go(updateCompany, { ...details(x.id), active: "on" })).toMatch(/msg=Company saved/);
    expect([await active(x.id), await version(x.id)]).toEqual([false, 2]);
  });
  it("saving details changes the details and nothing else, in each of the three states", async () => {
    for (const x of [await inSetup(), await activated(), await deactivated()]) {
      const before = (await rows(owner, "SELECT is_active, activated_at, activated_by, activation_version FROM companies WHERE id = $1", [x.id]))[0];
      expect(await once(admin, ["SELECT admin_update_company($1,'Changed PLC',$2,'+251911000111')", [x.id, `CH-${x.id.slice(0, 8)}`]])).toBe("done");
      const after = (await rows(owner, "SELECT is_active, activated_at, activated_by, activation_version, legal_name, phone FROM companies WHERE id = $1", [x.id]))[0];
      expect(after).toEqual({ ...before, legal_name: "Changed PLC", phone: "+251911000111" });
    }
  });
  it("the details function has no way to take a status, and the old one is gone", async () => {
    const x = await inSetup();
    expect(await once(admin, ["SELECT admin_update_company($1,'X','TIN-000001','+251911000111',true)", [x.id]])).toMatch(/does not exist/);
    expect(await once(admin, ["SELECT admin_activate_company($1)", [x.id]])).toMatch(/does not exist/);
    expect((await rows(owner, "SELECT count(*)::int n FROM pg_proc WHERE proname = 'admin_update_company'"))[0].n).toBe(1);
  });
  it("only a system administrator's explicit action changes the status; the application cannot write it", async () => {
    const x = await activated();
    for (const who of [x.own.id, x.fm.id, x.accountant.id, user.kebede]) {
      expect(await once(who, ["SELECT admin_deactivate_company($1,1)", [x.id]])).toMatch(/only a system administrator can deactivate/);
      expect(await once(who, ["SELECT admin_reactivate_company($1,1)", [x.id]])).toMatch(/only a system administrator can reactivate/);
      expect(await once(who, ["SELECT admin_activate_company($1,1)", [x.id]])).toMatch(/only a system administrator can activate/);
    }
    for (const set of ["is_active = false", "activation_version = 9", "activated_at = now()"]) expect(await once(admin, [`UPDATE companies SET ${set} WHERE id = $1`, [x.id]])).toMatch(/permission denied/);
    expect(await once(admin, ["SELECT company_for_status($1,1,'x')", [x.id]])).toMatch(/permission denied/);
    await scratch(async () => {                                                                       // the number follows the status, whoever writes it
      await owner.query("UPDATE companies SET activation_version = 99 WHERE id = $1", [x.id]); expect(await version(x.id)).toBe(1);
    });
  });
  it("a status button on an old page is refused when the status has moved, even if it has come back to the same", async () => {
    const { activateCompany, deactivateCompany, reactivateCompany } = await import("../src/app/admin-actions"); env.actingAs = admin;
    const x = await activated();                                                                        // version 1
    expect(await go(deactivateCompany, { id: x.id, version: "0" })).toMatch(/err=this company's status was changed/);
    expect(await go(deactivateCompany, { id: x.id, version: "" })).toMatch(/err=Choose a company/);
    expect(await go(deactivateCompany, { id: x.id, version: "1" })).toMatch(/msg=Company deactivated/);
    expect(await go(activateCompany, { id: x.id, version: "0" })).toMatch(/err=this company's status was changed/);
    expect(await go(reactivateCompany, { id: x.id, version: "2" })).toMatch(/msg=Company reactivated/);
    expect(await go(deactivateCompany, { id: x.id, version: "1" })).toMatch(/err=this company's status was changed/);   // active then, active now, but a newer decision
    expect([await active(x.id), await version(x.id)]).toEqual([true, 3]);
  });
});

describe("decision 1: scheduled requests of an inactive company", () => {
  let today = "";
  const day = (n: number) => { const d = new Date(today + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  beforeAll(async () => { today = (await rows(owner, "SELECT addis_day(clock_timestamp())::text AS d"))[0].d; });
  const req = async (c: Client, id: string) => (await rows(c, "SELECT workflow_state::text s, version, scheduled_for::text sf, schedule_error e, schedule_error_at ea, schedule_notified_at n, total_amount::float8 t, debit_account_id d, created_by FROM payment_requests WHERE id = $1", [id]))[0];
  const reserved = async (c: Client) => Number((await rows(c, "SELECT reserved_balance r FROM company_bank_accounts WHERE id = $1", [AWASH]))[0].r);
  const blocked = (c: Client, id: string) => rows(c, "SELECT id, event_type, request_id, payload FROM notification_outbox WHERE request_id = $1 AND event_type = 'REQUEST_SCHEDULE_BLOCKED' ORDER BY created_at", [id]);
  const heldAudit = (c: Client, id: string) => rows(c, "SELECT actor_id, metadata FROM audit_events WHERE entity_id = $1 AND action = 'REQUEST_SCHEDULE_HELD'", [id]);
  const release = async (c: Client) => Number(await fn(c, "release_scheduled_requests"));
  /** A request of ASKU scheduled for today, made by the workflow with an earlier clock, so that it is due now. */
  const due = async (c: Client, amount = 1000) => {
    await actAs(c, user.meron); const id = await mk(c, user.meron, { amounts: [amount], dues: [day(20)] });
    await c.query(`CREATE OR REPLACE FUNCTION treasury_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $f$ SELECT '${day(-1)}T09:00:00+03:00'::timestamptz $f$`);
    await fn(c, "wf_schedule", id, today);
    await c.query("CREATE OR REPLACE FUNCTION treasury_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $f$ SELECT clock_timestamp() $f$");
    return id;
  };
  const off = async (c: Client) => { await actAs(c, admin); await c.query(DEACTIVATE, [ASKU]); };
  const on = async (c: Client) => { await actAs(c, admin); await c.query(REACTIVATE, [ASKU]); };
  // Requests other tests left waiting for approval would stop the deactivation.
  const clear = async (c: Client) => { await c.query("SELECT set_config('app.wf','on',true)"); await c.query("UPDATE payment_requests SET workflow_state = 'CANCELLED' WHERE debtor_company_id = $1 AND workflow_state IN ('RESERVED','VERIFIED')", [ASKU]); await c.query("SELECT set_config('app.wf','off',true)"); };

  it("an active company's is submitted as always", async () => {
    await scratch(async () => {
      const id = await due(owner), before = await reserved(owner);
      expect(await release(owner)).toBe(1);
      expect(await req(owner, id)).toMatchObject({ s: "RESERVED", e: null }); expect(await reserved(owner)).toBe(before + 1000);
      expect(await blocked(owner, id)).toEqual([]);
    });
  });
  it("an inactive company's stays Scheduled with everything it was, is not reserved, and the reason is recorded, audited and told once", async () => {
    await scratch(async () => {
      await clear(owner); const id = await due(owner), was = await req(owner, id), held = await reserved(owner); await off(owner);
      expect((await rows(owner, "SELECT metadata->>'scheduled_requests_held' n FROM audit_events WHERE entity_id = $1 AND action = 'COMPANY_DEACTIVATED' ORDER BY occurred_at DESC LIMIT 1", [ASKU]))[0].n).toBe("1");
      expect(await release(owner)).toBe(0);
      const r = await req(owner, id);
      expect(r).toMatchObject({ s: "SCHEDULED", sf: today, t: was.t, d: was.d, created_by: user.meron, n: null });
      expect(r.e).toMatch(/^the company is not active, so this was not submitted/); expect(r.ea).toBeInstanceOf(Date);
      expect(await reserved(owner)).toBe(held);
      expect(await rows(owner, "SELECT 1 FROM approval_events WHERE request_id = $1 AND action = 'SUBMIT'", [id])).toEqual([]);
      expect(await heldAudit(owner, id)).toEqual([{ actor_id: "00000000-0000-4000-8000-000000000000", metadata: { reason: "COMPANY_INACTIVE", detail: r.e, scheduled_for: today } }]);
      const n = await blocked(owner, id); expect(n).toHaveLength(1);
      expect((await rows(owner, "SELECT email FROM outbox_recipients($1)", [n[0].id])).map((x) => x.email.replace("@abig.test", ""))).toEqual(["dawit", "meron", "yared"]);   // the creator and the Finance Managers: see company-repair.test.ts
      const mail = compose(n[0] as never, "https://x.test");
      expect(mail.text).toContain("It goes on by the normal rules after the company is reactivated"); expect(mail.text).not.toContain("you can also change it");
      // Every later run leaves it alone: no notice, no audit entry, no new version.
      for (let i = 0; i < 4; i++) expect(await release(owner)).toBe(0);
      expect(await blocked(owner, id)).toHaveLength(1); expect(await heldAudit(owner, id)).toHaveLength(1); expect((await req(owner, id)).version).toBe(r.version);
    });
  });
  it("after reactivation the next run submits it once, by the normal rules, and clears the reason", async () => {
    await scratch(async () => {
      await clear(owner); const id = await due(owner), before = await reserved(owner); await off(owner); await release(owner); await on(owner);
      expect((await req(owner, id)).s).toBe("SCHEDULED");                                              // reactivating submits nothing by itself
      expect(await release(owner)).toBe(1); expect(await release(owner)).toBe(0);
      expect(await req(owner, id)).toMatchObject({ s: "RESERVED", e: null, sf: today }); expect(await reserved(owner)).toBe(before + 1000);
      expect(await rows(owner, "SELECT actor_role FROM approval_events WHERE request_id = $1 AND action = 'SUBMIT'", [id])).toEqual([{ actor_role: "SYSTEM" }]);
      expect(await rows(owner, "SELECT 1 FROM notification_outbox WHERE request_id = $1 AND event_type = 'REQUEST_SUBMITTED'", [id])).toHaveLength(1);
    });
  });
  it("reactivation bypasses nothing: one that cannot be reserved is still blocked, its creator is still told once, and a new deactivation is told again", async () => {
    await scratch(async () => {
      await clear(owner); const id = await due(owner, 9_000_000); await off(owner); await release(owner); await on(owner);
      expect(await release(owner)).toBe(0);
      const r = await req(owner, id); expect(r).toMatchObject({ s: "SCHEDULED", e: expect.stringMatching(/more than the available balance/) });
      const n = await blocked(owner, id); expect(n.map((x) => !!x.payload.company_inactive)).toEqual([true, false]);
      await off(owner); await release(owner); await release(owner);
      expect((await blocked(owner, id)).map((x) => !!x.payload.company_inactive)).toEqual([true, false, true]); expect(await heldAudit(owner, id)).toHaveLength(2);
    });
  });
  it("one held request does not stop another company's", async () => {
    await scratch(async () => {
      await clear(owner); const id = await due(owner); await off(owner);
      await actAs(owner, user.nardos); const other = await mk(owner, user.nardos, { company: BERBERO, supplier: "d0000000-0000-4000-8000-000000000002", bank: "e0000000-0000-4000-8000-000000000002", amounts: [100], dues: [day(20)] });
      await owner.query("SELECT set_config('app.wf','on',true)"); await owner.query("UPDATE payment_requests SET workflow_state = 'SCHEDULED', scheduled_for = $2::date WHERE id = $1", [other, today]); await owner.query("SELECT set_config('app.wf','off',true)");
      expect(await release(owner)).toBe(1);
      expect([(await req(owner, id)).s, (await req(owner, other)).s]).toEqual(["SCHEDULED", "RESERVED"]);
    });
  });
  it("the database boundary refuses it too, whoever moves it, and its creator can still withdraw it", async () => {
    await scratch(async () => {
      await clear(owner); const id = await due(owner); await off(owner);
      await owner.query("SELECT set_config('app.wf','on',true)");
      expect(await fails(owner, "UPDATE payment_requests SET workflow_state = 'RESERVED' WHERE id = $1", [id])).toMatch(/this company is not active/);
      await owner.query("SELECT set_config('app.wf','off',true)");
      await actAs(owner, user.meron); await owner.query("SELECT wf_cancel($1,$2,'No longer needed')", [id, (await req(owner, id)).version]);
      expect((await req(owner, id)).s).toBe("CANCELLED");
    });
  });
  it("the worker and a deactivation at the same moment, and two workers: never reserved for an inactive company, never twice", async () => {
    const worker = async () => { const w = new Client({ connectionString: workerUrl }); await w.connect(); try { return Number((await w.query("SELECT release_scheduled_requests() n")).rows[0].n); } finally { await w.end(); } };
    await commit(clear);
    const first = await commit(due);
    // The deactivation is first and still open: the worker waits for it, then holds the request.
    const a = await session(admin); await a.query(DEACTIVATE, [ASKU]);
    let settled = false; const w = worker().finally(() => { settled = true; });
    await new Promise((r) => setTimeout(r, 400)); expect(settled).toBe(false);
    await a.query("COMMIT"); await a.end(); expect(await w).toBe(0);
    expect((await req(owner, first)).s).toBe("SCHEDULED");
    // Two workers on the held request: told once.
    await Promise.all([worker(), worker()]); expect(await blocked(owner, first)).toHaveLength(1); expect(await heldAudit(owner, first)).toHaveLength(1);
    // Reactivated: two workers at once submit it exactly once.
    await commit(on); const before = await reserved(owner);
    const [p, q] = await Promise.all([worker(), worker()]); expect(p + q).toBe(1);
    expect((await req(owner, first)).s).toBe("RESERVED"); expect(await reserved(owner)).toBe(before + 1000);
    expect(await rows(owner, "SELECT 1 FROM approval_events WHERE request_id = $1 AND action = 'SUBMIT'", [first])).toHaveLength(1);
    // The worker is first: the deactivation then finds a request waiting for approval.
    expect(await once(admin, [DEACTIVATE, [ASKU]])).toMatch(/waiting for approval/);
  });
});

describe("the integrity checks", () => {
  const counts = async () => Object.fromEntries((await owner.query(integritySql({}))).rows.map((r) => [r.name, Number(r.violations)])) as Record<string, number>;
  /** What one controlled violation adds, in a rolled-back transaction, with the safeguards that would refuse it switched off as a careless administrator could. */
  async function added(violate: (x: Awaited<ReturnType<typeof activated>>) => Promise<unknown>): Promise<Record<string, number>> {
    const x = await activated(), before = await counts();
    return scratch(async () => {
      await owner.query("SET LOCAL session_replication_role = replica"); await violate(x); const after = await counts();
      return Object.fromEntries(Object.entries(after).filter(([k, v]) => v !== before[k]).map(([k, v]) => [k, v - before[k]]));
    });
  }
  const ACCOUNT = "active company without an active bank account or wallet of its own", PEOPLE = "active company without three different people for the three steps";
  const STEP = { I: "active company without a person who can create requests (Inputter)", V: "active company without a person who can verify requests (Verifier)", A: "active company without a person who can authenticate requests (Authorizer)" };
  it("report exactly the seed's known gaps, and nothing that these tests did", async () => {
    const gaps = Object.fromEntries(Object.entries(await counts()).filter(([, v]) => v > 0));
    expect(Object.keys(gaps).sort()).toEqual([ACCOUNT, STEP.A, PEOPLE].sort());           // Daily Mart was given a Verifier above
    expect((await owner.query(integritySql({ ...SEED_SETUP_GAPS, [STEP.V]: 0 }))).rows.filter((r) => Number(r.violations) > 0)).toEqual([]);
  });
  it("find an account deactivated, turned into cash, or no longer owned", async () => {
    expect(await added((x) => owner.query("UPDATE company_bank_accounts SET is_active = false WHERE id = $1", [x.acct]))).toEqual({ [ACCOUNT]: 1 });
    expect(await added(async (x) => { await owner.query("ALTER TABLE company_bank_accounts DROP CONSTRAINT company_bank_accounts_kind_chk"); await owner.query("UPDATE company_bank_accounts SET account_kind = 'CASH' WHERE id = $1", [x.acct]); })).toMatchObject({ [ACCOUNT]: 1 });
    expect(await added((x) => owner.query("UPDATE company_bank_account_access SET is_owner = false WHERE account_id = $1", [x.acct]))).toMatchObject({ [ACCOUNT]: 1 });
  });
  it("find each missing step: left, expired, not begun, deactivated, role taken away, role off, permission gone", async () => {
    expect(await added((x) => owner.query("UPDATE company_memberships SET revoked_at = now() WHERE id = $1", [x.accountant.membership]))).toEqual({ [STEP.I]: 1, [PEOPLE]: 1 });
    expect(await added((x) => owner.query("UPDATE company_memberships SET valid_to = now() - interval '1 second', valid_from = now() - interval '1 day' WHERE id = $1", [x.fm.membership]))).toEqual({ [STEP.V]: 1, [PEOPLE]: 1 });
    expect(await added((x) => owner.query("UPDATE company_memberships SET valid_from = now() + interval '1 day' WHERE id = $1", [x.own.membership]))).toEqual({ [STEP.A]: 1, [PEOPLE]: 1 });
    expect(await added((x) => owner.query("UPDATE users SET is_active = false WHERE id = $1", [x.fm.id]))).toEqual({ [STEP.V]: 1, [PEOPLE]: 1 });
    expect(await added((x) => owner.query("DELETE FROM membership_roles WHERE membership_id = $1", [x.own.membership]))).toEqual({ [STEP.A]: 1, [PEOPLE]: 1 });
    const off = await added(() => owner.query("UPDATE roles SET is_active = false WHERE code = 'FINANCE_MANAGER'")); expect(off[STEP.V]).toBeGreaterThanOrEqual(1); expect(off[PEOPLE]).toBeGreaterThanOrEqual(1);
    const gone = await added(() => owner.query("DELETE FROM role_permissions WHERE permission_id = (SELECT id FROM permissions WHERE code = 'payment_request:authenticate')")); expect(gone[STEP.A]).toBeGreaterThanOrEqual(1);
  });
  it("find three steps held by two people", async () => {
    expect(await added(async (x) => {
      await owner.query("UPDATE company_memberships SET revoked_at = now() WHERE id = $1", [x.fm.membership]);
      await owner.query("INSERT INTO membership_roles (membership_id, role_id) SELECT $1, id FROM roles WHERE code = 'FINANCE_MANAGER'", [x.own.membership]);
    })).toEqual({ [PEOPLE]: 1 });
  });
  it("find an active company with no activation record, a safeguard switched off or removed, a working table left filled, and the application given access", async () => {
    expect(await added(async (x) => { await owner.query("ALTER TABLE companies DROP CONSTRAINT companies_activation_chk, DROP CONSTRAINT companies_activated_by_chk"); await owner.query("UPDATE companies SET activated_at = NULL WHERE id = $1", [x.id]); })).toEqual({ "active company without an activation record": 1 });
    expect(await added(() => owner.query("ALTER TABLE membership_roles DISABLE TRIGGER membership_roles_setup_kept"))).toEqual({ "company setup safeguard missing or switched off": 1 });
    expect(await added(() => owner.query("DROP TRIGGER payment_requests_active_company ON payment_requests"))).toEqual({ "company setup safeguard missing or switched off": 1 });
    expect(await added((x) => owner.query("INSERT INTO company_setup_baseline (company_id, failed) VALUES ($1,'{}')", [x.id]))).toEqual({ "company setup working table is not empty": 1 });
    expect(await added(() => owner.query("GRANT DELETE ON company_setup_baseline TO abig_app"))).toEqual({ "application role can reach the company setup working table": 1 });
    expect(await added(() => owner.query("GRANT UPDATE ON companies TO abig_app"))).toEqual({ "application role can write the companies table directly": 1 });
    for (const t of ["users_companies_deactivated ON users", "company_memberships_audit ON company_memberships", "membership_roles_audit ON membership_roles"]) expect(await added(() => owner.query(`DROP TRIGGER ${t}`))).toEqual({ "company setup safeguard missing or switched off": 1 });
    const ROLE = "application role can write whether a person is active, or the dates of a membership";
    for (const g of ["UPDATE (is_active) ON users", "UPDATE (valid_to) ON company_memberships", "INSERT (valid_from) ON company_memberships"]) expect(await added(() => owner.query(`GRANT ${g} TO abig_app`))).toEqual({ [ROLE]: 1 });
  });
  it("find an audit entry that would show a company why a person was deactivated, and a rule that no longer keeps it from others", async () => {
    const RULE = "audit trail without the rule that only administrators read why a person was deactivated";
    expect(await added(async (x) => { await owner.query("ALTER TABLE audit_events DROP CONSTRAINT audit_events_restricted_chk"); await owner.query("INSERT INTO audit_events (actor_id, company_id, action, entity_type) VALUES ($1,$2,'USER_DEACTIVATED','USER')", [admin, x.id]); })).toEqual({ "audit entry of a person's deactivation that names a company": 1, [RULE]: 1 });
    for (const sql of ["ALTER TABLE audit_events DISABLE ROW LEVEL SECURITY", "DROP POLICY audit_read ON audit_events; CREATE POLICY audit_read ON audit_events FOR SELECT TO abig_app USING (actor_id = app_user_id())", "CREATE POLICY another ON audit_events FOR SELECT TO abig_app USING (true)", "ALTER POLICY audit_insert ON audit_events WITH CHECK (true)"]) expect(await added(() => owner.query(sql))).toEqual({ [RULE]: 1 });
  });
  it("find, before the day, a company that would lose a step when a membership's end date comes; not one with a replacement", async () => {
    const LAPSE = "active company whose setup will lapse with a membership that has an end date", soon = "UPDATE company_memberships SET valid_to = now() + interval '30 days' WHERE id = $1";
    for (const who of ["accountant", "fm", "own"] as const) expect(await added((x) => owner.query(soon, [x[who].membership]))).toEqual({ [LAPSE]: 1 });
    expect(await added(async (x) => { await person(owner, x.id, ["FINANCE_MANAGER"]); await owner.query(soon, [x.fm.membership]); })).toEqual({});
  });
});

describe("the migration", () => {
  it("changes no stored row, adds the version at 0, and stops if it is run again or run too early", async () => {
    const { readFileSync } = await import("node:fs"); const { join } = await import("node:path");
    const M = "20261124000000_company_activation_corrections", sql = readFileSync(join(__dirname, "../prisma/migrations", M, "migration.sql"), "utf8");
    const d = await setupDb("abig_test_company_setup_old", { before: M, until: PHASE_2 });
    try {
      const tables = (await rows(d.owner, "SELECT tablename t FROM pg_tables WHERE schemaname = 'public' ORDER BY 1")).map((r) => r.t as string);
      const sums = async () => Object.fromEntries(await Promise.all(tables.map(async (t) => [t, (await rows(d.owner, `SELECT md5(COALESCE(string_agg((to_jsonb(x) - 'activation_version')::text, '|' ORDER BY x::text), '')) h FROM ${t} x`))[0].h])));
      const before = await sums(); await d.migrateRest(); expect(await sums()).toEqual(before);
      expect(await rows(d.owner, "SELECT DISTINCT activation_version v FROM companies")).toEqual([{ v: 0 }]);
      expect(await rows(d.owner, "SELECT * FROM company_setup_baseline")).toEqual([]);
      await expect(d.owner.query(sql)).rejects.toThrow(/already there; stopping before anything is changed/);
    } finally { await d.owner.end(); }
    const e = await setupDb("abig_test_company_setup_old", { before: "20261123000000_company_activation" });
    try { await expect(e.owner.query(sql)).rejects.toThrow(/has not been applied; stopping before anything is changed/); } finally { await e.owner.end(); }
  });
});
