import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import type { Tx } from "../src/lib/db";
import { activity } from "../src/lib/admin";
import { auditRows } from "../src/lib/reports";
import { compose } from "../src/worker/mail";
import { ACTIVATE, actAs, ASKU, authorized, AWASH, BERBERO, CBE, DEACTIVATE, fails, fn, mk, PHASE_2, REACTIVATE, rows, S_HAWASSA, setupDb, urlFor, user } from "./helpers";

// The closing fixes of ABIG-PMS Phase 1 (migration 20261124000200): several people in one statement and what happens at the same moment, exactly who is told of a
// person's deactivation, who can read why, what goes on while a company is inactive, and the hold and retry of scheduled requests.
const DB = "abig_test_phase1_closure", SYSTEM = "00000000-0000-4000-8000-000000000000", BEES = "c0000000-0000-4000-8000-000000000003";
vi.setConfig({ testTimeout: 60_000 });
const env = vi.hoisted(() => ({ appUrl: "", actingAs: "" }));
class Redirected extends Error { constructor(public url: string) { super("redirect " + url); } }
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (n: string) => (n === "abig_dev_user" && env.actingAs ? { value: env.actingAs } : undefined), set: () => {}, delete: () => {} }), headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Redirected(url); }, notFound: () => { throw new Redirected("/404"); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", async (o) => ({ ...(await o<typeof import("../src/lib/auth")>()), revokeSessions: async () => {} }));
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

let owner: Client; let watcher: Client; let workerUrl: string; let seq = 0; let today = "";
const admin = user.admin;
beforeAll(async () => { const d = await setupDb(DB); owner = d.owner; watcher = new Client({ connectionString: urlFor(DB) }); await watcher.connect(); env.appUrl = d.appUrl; workerUrl = d.workerUrl; today = (await rows(owner, "SELECT addis_day(clock_timestamp())::text AS d"))[0].d; });
afterAll(async () => { await watcher?.end(); await owner?.end(); });

async function commit<T>(work: (c: Client) => Promise<T>): Promise<T> { await owner.query("BEGIN"); try { const r = await work(owner); await owner.query("COMMIT"); return r; } catch (e) { await owner.query("ROLLBACK"); throw e; } }
async function scratch<T>(work: (c: Client) => Promise<T>): Promise<T> { await owner.query("BEGIN"); try { return await work(owner); } finally { await owner.query("ROLLBACK"); } }
type Person = { id: string; membership: string };
const newUser = async (c: Client, name = "Test Person", sysAdmin = false) => { const id = randomUUID(); await c.query("INSERT INTO users (id, email, full_name, is_system_admin) VALUES ($1,$2,$3,$4)", [id, `${id}@abig.test`, name, sysAdmin]); return id; };
const member = async (c: Client, company: string, id: string, roles: string[]): Promise<Person> => {
  const m = (await rows(c, "INSERT INTO company_memberships (company_id, user_id) VALUES ($1,$2) RETURNING id", [company, id]))[0].id as string;
  await c.query("INSERT INTO membership_roles (membership_id, role_id) SELECT $1, id FROM roles WHERE code = ANY($2)", [m, roles]); return { id, membership: m };
};
const person = async (c: Client, company: string, roles: string[], name?: string) => member(c, company, await newUser(c, name), roles);
/** A company with an account and one person for each entry of `team`, active unless said otherwise. An entry may name an existing person. */
const companyWith = async (c: Client, team: (string[] | [string[], string])[], activate = true) => {
  seq += 1; await actAs(c, admin); const n = seq;
  const id = (await fn(c, "admin_create_company", `PC${n}`, `Closure ${n} PLC`, `55500${String(n).padStart(5, "0")}`, "+251911223344")) as string;
  const acct = (await fn(c, "register_bank_account", id, "Awash Bank", `Account ${n}`, String(1000 + n).slice(-4), null, 0)) as string;
  const people: Person[] = []; for (const t of team) people.push(typeof t[1] === "string" && Array.isArray(t[0]) ? await member(c, id, t[1], t[0]) : await person(c, id, t as string[]));
  if (activate) await c.query(ACTIVATE, [id]);
  return { id, name: `Closure ${n} PLC`, acct, p: people };
};
const USUAL = [["ACCOUNTANT"], ["FINANCE_MANAGER"], ["OWNER"]];
const make = (team: (string[] | [string[], string])[] = USUAL, activate = true) => commit((c) => companyWith(c, team, activate));
const active = async (id: string) => (await rows(owner, "SELECT is_active a FROM companies WHERE id = $1", [id]))[0].a as boolean;
const isOn = async (id: string) => (await rows(owner, "SELECT is_active a FROM users WHERE id = $1", [id]))[0].a as boolean;
const failed = async (id: string) => (await rows(owner, "SELECT company_setup_failed($1) f", [id]))[0].f as string[];
/** The invariant: no active company lacks anything because someone in it is inactive, whatever happened. */
const sound = async () => expect(await rows(owner, "SELECT legal_name FROM companies WHERE is_active AND id NOT IN ($1,$2,$3,$4) AND cardinality(company_setup_failed(id)) > 0", [ASKU, BERBERO, BEES, "c0000000-0000-4000-8000-000000000004"])).toEqual([]);

async function session(who: string) {
  const c = new Client({ connectionString: env.appUrl }); await c.connect();
  await c.query("SET lock_timeout = '20s'"); await c.query("BEGIN"); await c.query("SELECT set_config('app.user_id', $1, true)", [who]); return c;
}
async function once(who: string, ...statements: [string, unknown[]][]): Promise<string> {
  const c = await session(who);
  try { for (const [sql, p] of statements) await c.query(sql, p); await c.query("COMMIT"); return "done"; } catch (e) { return (e as Error).message; } finally { await c.end(); }
}
const waiting = async () => (await rows(watcher, "SELECT count(*)::int n FROM pg_stat_activity WHERE datname = $1 AND wait_event_type = 'Lock'", [DB]))[0].n as number;
/** `first` keeps its transaction open; `second` starts; then `first` commits. */
async function race(first: [string, string, unknown[]], second: () => Promise<string>) {
  const a = await session(first[0]);
  try {
    await a.query(first[1], first[2]); let settled = false, waited = false; const later = second().finally(() => { settled = true; });
    for (let i = 0; i < 100 && !waited && !settled; i++) { await new Promise((r) => setTimeout(r, 50)); waited = (await waiting()) > 0; }
    let f = "done"; try { await a.query("COMMIT"); } catch (e) { f = (e as Error).message; }
    return { waited, first: f, second: await later };
  } finally { await a.end(); }
}
const OFF = "SELECT admin_deactivate_user($1,$2)", off = (id: string, why = "Left the company"): [string, unknown[]] => [OFF, [id, why]], LEAVE = "UPDATE company_memberships SET revoked_at = now() WHERE id = $1";
const offAll = (ids: string[]) => commit((c) => c.query("UPDATE users SET is_active = false WHERE id = ANY($1)", [ids])).then(() => "done", (e) => (e as Error).message);
const auditOf = (company: string) => rows(owner, "SELECT actor_id, metadata, correlation_id FROM audit_events WHERE company_id = $1 AND action = 'COMPANY_DEACTIVATED' ORDER BY occurred_at", [company]);
const day = (n: number) => { const d = new Date(today + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

describe("issue 1: several people in one statement, and what happens at the same moment", () => {
  it("two people, neither of whom alone makes the difference: the company is deactivated, not the statement refused", async () => {
    // One person holds every role; with both of the others gone nobody can be the other two, and either one back would still not be enough.
    const x = await make([["ACCOUNTANT", "FINANCE_MANAGER", "OWNER"], ["FINANCE_MANAGER"], ["OWNER"]]);
    expect(await offAll([x.p[1].id, x.p[2].id])).toBe("done");
    expect([await isOn(x.p[1].id), await isOn(x.p[2].id), await active(x.id), await failed(x.id)]).toEqual([false, false, false, ["SEPARATION"]]);
    const [e] = await auditOf(x.id); expect(e.metadata).toMatchObject({ cause: "PERSON_DEACTIVATED", people: [x.p[1].id, x.p[2].id].sort(), lost: ["SEPARATION"] }); expect(e.metadata).not.toHaveProperty("person");
    const who = await rows(owner, "SELECT entity_id, metadata, correlation_id FROM audit_events WHERE action = 'USER_DEACTIVATED' AND entity_id = ANY($1)", [[x.p[1].id, x.p[2].id]]);
    expect(who).toHaveLength(2); for (const w of who) { expect(w.correlation_id).toBe(e.correlation_id); expect(w.metadata.companies_deactivated).toEqual([{ id: x.id, name: x.name, lost: ["SEPARATION"] }]); }
    expect(await auditOf(x.id)).toHaveLength(1);
  });
  it("a large statement over several companies: each is judged on its own, each person is told about their own", async () => {
    const all = await make(), spare = await make([...USUAL, ["FINANCE_MANAGER"], ["OWNER"]]), one = await make([...USUAL, ["ACCOUNTANT"]]), none = await make();
    const ids = [...all.p.map((p) => p.id), spare.p[1].id, spare.p[2].id, one.p[0].id, one.p[2].id];
    expect(await offAll(ids)).toBe("done");
    expect([await active(all.id), await active(spare.id), await active(one.id), await active(none.id)]).toEqual([false, true, false, true]);
    expect(await failed(all.id)).toEqual(["INPUTTER", "VERIFIER", "AUTHORIZER"]); expect(await failed(one.id)).toEqual(["AUTHORIZER"]);
    expect((await auditOf(all.id))[0].metadata.people).toEqual(all.p.map((p) => p.id).sort()); expect((await auditOf(one.id))[0].metadata.people).toEqual([one.p[0].id, one.p[2].id].sort());
    const of = async (id: string) => (await rows(owner, "SELECT metadata m FROM audit_events WHERE action = 'USER_DEACTIVATED' AND entity_id = $1", [id]))[0].m.companies_deactivated.map((c: { name: string }) => c.name);
    expect(await of(all.p[1].id)).toEqual([all.name]); expect(await of(spare.p[1].id)).toEqual([]); expect(await of(one.p[2].id)).toEqual([one.name]); await sound();
  });
  it.each([["every account of a company at once", (t: string) => `UPDATE users u SET is_active = false WHERE id IN (SELECT user_id FROM company_memberships WHERE company_id = '${t}')`],
    ["a common table expression", (t: string) => `WITH gone AS (UPDATE users SET is_active = false WHERE id IN (SELECT user_id FROM company_memberships WHERE company_id = '${t}') RETURNING id) SELECT count(*) FROM gone`],
    ["INSERT … ON CONFLICT DO UPDATE", (t: string) => `INSERT INTO users (id, email, full_name) SELECT u.id, u.email, u.full_name FROM users u JOIN company_memberships m ON m.user_id = u.id WHERE m.company_id = '${t}' ON CONFLICT (id) DO UPDATE SET is_active = false`],
    ["MERGE", (t: string) => `MERGE INTO users u USING (SELECT user_id FROM company_memberships WHERE company_id = '${t}') s ON u.id = s.user_id WHEN MATCHED THEN UPDATE SET is_active = false`]])("%s", async (_n, sql) => {
    const x = await make(), y = await make(); await commit((c) => c.query(sql(x.id)));
    expect([await active(x.id), await active(y.id)]).toEqual([false, true]); expect((await auditOf(x.id))[0].metadata.people).toHaveLength(3);
  });
  it("one statement that deactivates some and reactivates others is judged by its result", async () => {
    const x = await make([...USUAL, ["FINANCE_MANAGER"]]); await commit((c) => c.query("UPDATE users SET is_active = false WHERE id = $1", [x.p[3].id])); expect(await active(x.id)).toBe(true);
    await commit((c) => c.query("UPDATE users SET is_active = NOT is_active WHERE id = ANY($1)", [[x.p[1].id, x.p[3].id]]));          // one Verifier out, the other back
    expect([await isOn(x.p[1].id), await isOn(x.p[3].id), await active(x.id), await failed(x.id)]).toEqual([false, true, true, []]);
    expect((await rows(owner, "SELECT action FROM audit_events WHERE entity_id = $1 AND entity_type = 'USER' ORDER BY occurred_at", [x.p[3].id])).map((r) => r.action)).toEqual(["USER_DEACTIVATED", "USER_REACTIVATED"]);
  });
  it("several people one after another in one transaction: the company goes with the one who breaks it, once", async () => {
    const x = await make([...USUAL, ["FINANCE_MANAGER"], ["OWNER"]]);
    expect(await once(admin, off(x.p[1].id), off(x.p[2].id), off(x.p[3].id), off(x.p[4].id))).toBe("done");
    expect([await active(x.id), (await auditOf(x.id)).length]).toEqual([false, 1]); expect((await auditOf(x.id))[0].metadata).toMatchObject({ person: x.p[3].id, lost: ["VERIFIER"] });
  });
  it("is refused as a whole when the same transaction also ends an assignment of a company that stays active", async () => {
    const x = await make([...USUAL, ["FINANCE_MANAGER"]]), y = await make();
    expect(await commit(async (c) => { await c.query("UPDATE users SET is_active = false WHERE id = $1", [x.p[1].id]); await c.query(LEAVE, [x.p[3].membership]); }).then(() => "done", (e) => (e as Error).message)).toMatch(/would lose part of its setup/);
    expect(await commit(async (c) => { await c.query("UPDATE users SET is_active = false WHERE id = $1", [x.p[1].id]); await c.query(LEAVE, [y.p[1].membership]); }).then(() => "done", (e) => (e as Error).message)).toMatch(/would lose part of its setup/);
    expect([await isOn(x.p[1].id), await active(x.id), await failed(x.id), await failed(y.id)]).toEqual([true, true, [], []]);
    // The same statement doing both, in either table
    expect(await commit((c) => c.query(`WITH a AS (UPDATE users SET is_active = false WHERE id = '${x.p[0].id}') UPDATE company_memberships SET revoked_at = now() WHERE id = '${y.p[2].membership}'`)).then(() => "done", (e) => (e as Error).message)).toMatch(/would lose part of its setup/);
    expect([await isOn(x.p[0].id), await active(x.id), await failed(y.id)]).toEqual([true, true, []]);
  });
  it("updates of other columns, also of many people, deactivate nothing and write no entry", async () => {
    const x = await make(), n = async () => (await rows(owner, "SELECT count(*)::int n FROM audit_events"))[0].n, before = await n();
    await commit(async (c) => { await c.query("UPDATE users SET failed_logins = failed_logins + 1"); await c.query("UPDATE users SET is_active = is_active"); await c.query("UPDATE users SET is_active = false WHERE false"); });
    expect([await n(), await active(x.id)]).toEqual([before, true]);
    const auth = new Client({ connectionString: env.appUrl.replace("abig_app:app", "abig_auth:auth") }); await owner.query("ALTER ROLE abig_auth LOGIN PASSWORD 'auth'"); await auth.connect();
    try { await auth.query("UPDATE users SET failed_logins = 0 WHERE id = $1", [x.p[0].id]); } finally { await auth.end(); }           // a sign-in still works
  });
  it("a company created, staffed and activated while a person's deactivation is open waits for it, and is refused", async () => {
    const shared = await commit((c) => newUser(c, "Shared"));
    const second = () => commit(async (c) => { await companyWith(c, [["ACCOUNTANT"], [["FINANCE_MANAGER"], shared], ["OWNER"]]); return "activated"; }).catch((e) => (e as Error).message);
    const r = await race([admin, OFF, [shared, "Left the company"]], second);
    expect(r).toMatchObject({ waited: true, first: "done" }); expect(r.second).toMatch(/cannot be activated yet: .*Finance Manager/); await sound();
  });
  it("the same, when only its activation, only its new member, or only a direct statement falls in that moment", async () => {
    for (const how of ["activate", "member", "direct", "reactivate"] as const) {
      const shared = await commit((c) => newUser(c, "Shared")), team: (string[] | [string[], string])[] = [["ACCOUNTANT"], [["FINANCE_MANAGER"], shared], ["OWNER"]];
      const x = await commit((c) => companyWith(c, how === "member" ? [["ACCOUNTANT"], ["OWNER"]] : team, how === "reactivate")); if (how === "reactivate") await commit(async (c) => { await actAs(c, admin); await c.query(DEACTIVATE, [x.id]); });
      const then = how === "activate" ? () => once(admin, [ACTIVATE, [x.id]]) : how === "reactivate" ? () => once(admin, [REACTIVATE, [x.id]])
        : how === "member" ? () => once(admin, ["INSERT INTO company_memberships (company_id, user_id) VALUES ($1,$2)", [x.id, shared]], ["INSERT INTO membership_roles (membership_id, role_id) SELECT m.id, r.id FROM company_memberships m, roles r WHERE m.user_id = $1 AND r.code = 'FINANCE_MANAGER'", [shared]], [ACTIVATE, [x.id]])
        : () => { const o = new Client({ connectionString: env.appUrl.replace(/\/\/[^@]+@/, new URL(process.env.TEST_ADMIN_URL!).href.match(/\/\/[^@]+@/)![0]) }); return o.connect().then(() => o.query("UPDATE companies SET is_active = true, activated_at = now() WHERE id = $1", [x.id])).then(() => "done", (e) => (e as Error).message).finally(() => o.end()); };
      const r = await race([admin, OFF, [shared, "Left the company"]], then);
      expect({ how, waited: r.waited, first: r.first }).toEqual({ how, waited: true, first: "done" }); expect(r.second).toMatch(/cannot be (re)?activated yet: .*Finance Manager/); expect(await active(x.id)).toBe(false);
    }
    await sound();
  });
  it("two people of one company at once, each needed with the other's help; a person and their replacement; a person and a role", async () => {
    const x = await make([["ACCOUNTANT", "FINANCE_MANAGER", "OWNER"], ["FINANCE_MANAGER"], ["OWNER"], ["FINANCE_MANAGER"], ["OWNER"]]);
    expect((await race([admin, OFF, [x.p[1].id, "Left"]], () => once(admin, off(x.p[3].id)))).second).toBe("done"); expect(await active(x.id)).toBe(false); await sound();
    const y = await make(), n = await commit((c) => newUser(c));
    const add = () => once(admin, ["INSERT INTO company_memberships (company_id, user_id) VALUES ($1,$2)", [y.id, n]], ["INSERT INTO membership_roles (membership_id, role_id) SELECT m.id, r.id FROM company_memberships m, roles r WHERE m.user_id = $1 AND r.code = 'OWNER'", [n]]);
    expect(await race([admin, OFF, [y.p[2].id, "Left"]], add)).toMatchObject({ waited: true, first: "done", second: "done" }); expect([await active(y.id), await failed(y.id)]).toEqual([false, []]);        // too late to keep it active: reactivated explicitly
    expect(await once(admin, [REACTIVATE, [y.id]])).toBe("done");
    const z = await make(), r = await race([admin, OFF, [z.p[1].id, "Left"]], () => once(admin, ["UPDATE roles SET is_active = false WHERE code = 'OWNER'", []])); expect(r.second).toMatch(/would lose part of its setup/); await sound();
  });
  it("a submission and the release of scheduled requests: they finish first and stay, or wait and are held or refused", async () => {
    const only = await commit(async (c) => { await actAs(c, admin); const p = await person(c, ASKU, ["OWNER"]); for (const m of await rows(c, "SELECT m.id FROM company_memberships m JOIN membership_roles mr ON mr.membership_id = m.id JOIN roles r ON r.id = mr.role_id AND r.code = 'OWNER' WHERE m.company_id = $1 AND m.user_id <> $2 AND m.revoked_at IS NULL", [ASKU, p.id])) await c.query(LEAVE, [m.id]); return p; });
    const sched = await commit(async (c) => { await actAs(c, user.meron); const id = await mk(c, user.meron, { amounts: [10], dues: [day(20)] }); await c.query("SELECT set_config('app.wf','on',true)"); await c.query("UPDATE payment_requests SET workflow_state = 'SCHEDULED', scheduled_for = $2::date WHERE id = $1", [id, today]); await c.query("SELECT set_config('app.wf','off',true)"); return id; });
    const worker = async () => { const w = new Client({ connectionString: workerUrl }); await w.connect(); try { return String((await w.query("SELECT release_scheduled_requests() n")).rows[0].n); } finally { await w.end(); } };
    const r = await race([admin, OFF, [only.id, "Left"]], worker); expect(r).toMatchObject({ waited: true, first: "done", second: "0" });
    expect((await rows(owner, "SELECT workflow_state::text s FROM payment_requests WHERE id = $1", [sched]))[0].s).toBe("SCHEDULED");
    await once(admin, ["SELECT admin_reactivate_user($1)", [only.id]], [REACTIVATE, [ASKU]]); expect(await active(ASKU)).toBe(true);
    // the worker first: it holds the company until it has finished, and the request it reserved stays reserved
    const w = new Client({ connectionString: workerUrl }); await w.connect(); await w.query("BEGIN"); expect((await w.query("SELECT release_scheduled_requests() n")).rows[0].n).toBe(1);
    let done = false; const later = once(admin, off(only.id)).finally(() => { done = true; }); await new Promise((x) => setTimeout(x, 400)); expect(done).toBe(false); await w.query("COMMIT"); await w.end(); expect(await later).toBe("done");
    expect([(await rows(owner, "SELECT workflow_state::text s FROM payment_requests WHERE id = $1", [sched]))[0].s, await active(ASKU)]).toEqual(["RESERVED", false]);
    await commit(async (c) => { await actAs(c, admin); await c.query("SELECT admin_reactivate_user($1)", [only.id]); await c.query(REACTIVATE, [ASKU]); await c.query("UPDATE company_memberships SET revoked_at = NULL WHERE company_id = $1 AND user_id = ANY($2)", [ASKU, [user.kebede, user.yared]]); await c.query(LEAVE, [only.membership]); });
  });
  it("two administrators who deactivate each other at once: the second is no longer one when their turn comes, and one stays", async () => {
    const other = await commit((c) => newUser(c, "Other Administrator", true)), gone = await commit((c) => newUser(c)); await commit((c) => c.query("UPDATE users SET is_active = false WHERE id = $1", [gone]));
    const who = async () => (await rows(owner, "SELECT id FROM users WHERE is_active AND is_system_admin AND id = ANY($1)", [[admin, other]])).map((r) => r.id);
    expect(await race([admin, OFF, [other, "Left the company"]], () => once(other, off(admin)))).toMatchObject({ waited: true, first: "done", second: expect.stringMatching(/only a system administrator can deactivate/) });
    expect(await who()).toEqual([admin]);
    expect(await once(admin, ["SELECT admin_reactivate_user($1)", [other]])).toBe("done");
    expect(await race([admin, OFF, [other, "Left the company"]], () => once(other, ["SELECT admin_reactivate_user($1)", [gone]]))).toMatchObject({ waited: true, first: "done", second: expect.stringMatching(/only a system administrator can reactivate/) });
    expect([await who(), await isOn(gone)]).toEqual([[admin], false]);
  });
  it("forty mixed changes at once: no deadlock, and no company active and short", async () => {
    const shared = await commit((c) => newUser(c)), cs = []; for (let i = 0; i < 4; i++) cs.push(await make([["ACCOUNTANT"], [["FINANCE_MANAGER"], shared], ["OWNER"], ["FINANCE_MANAGER"], ["OWNER"]]));
    const jobs = cs.flatMap((x, i) => [() => once(admin, off(x.p[2].id)), () => once(admin, off(x.p[3].id)), () => once(admin, [LEAVE, [x.p[4].membership]]), () => once(admin, [DEACTIVATE, [x.id]]), () => once(x.p[2].id, ["SELECT deactivate_account($1,'COMPANY_DECISION',NULL)", [x.acct]]),
      () => once(admin, [REACTIVATE, [x.id]]), () => offAll([x.p[0].id, x.p[4].id]).catch((e) => String(e)), () => once(admin, ["DELETE FROM membership_roles WHERE membership_id = $1", [x.p[3].membership]])].slice(0, i < 2 ? 8 : 7));
    jobs.push(() => once(admin, off(shared)), () => once(admin, ["UPDATE roles SET is_active = false WHERE code = 'OWNER'", []]));
    // offAll uses the one owner connection, so those run in turn; everything else runs at once
    const viaOwner = jobs.filter((j) => String(j).includes("offAll")), rest = jobs.filter((j) => !String(j).includes("offAll"));
    const [a, b] = await Promise.all([Promise.all(rest.map((j) => j())), (async () => { const o: string[] = []; for (const j of viaOwner) o.push(await j()); return o; })()]);
    expect([...a, ...b].filter((m) => /deadlock|lock timeout/.test(m))).toEqual([]); await sound(); expect(await isOn(shared)).toBe(false);
  });
});

describe("issue 2: exactly who is told that a company was deactivated with a person", () => {
  const told = async (company: string) => { const n = await rows(owner, "SELECT id, payload FROM notification_outbox WHERE event_type = 'COMPANY_DEACTIVATED' AND payload->>'company_id' = $1 ORDER BY created_at", [company]); expect(n).toHaveLength(1); expect(n[0].payload.recipients).toHaveLength(new Set(n[0].payload.recipients).size); return { stored: [...n[0].payload.recipients].sort(), delivered: (await rows(owner, "SELECT user_id FROM outbox_recipients($1)", [n[0].id])).map((r) => r.user_id as string).sort(), payload: n[0].payload }; };
  it("administrators, Inputters, Verifiers, Authorizers and Finance Managers of that company who are active, each once; nobody else", async () => {
    const w = await commit(async (c) => {
      const second = await newUser(c, "Second admin", true), gone = await newUser(c, "Gone admin", true); await c.query("UPDATE users SET is_active = false WHERE id = $1", [gone]);
      const role = async (code: string, ...perms: string[]) => { const id = (await rows(c, "INSERT INTO roles (code, name) VALUES ($1,$1) RETURNING id", [code]))[0].id as string; await c.query("INSERT INTO role_permissions (role_id, permission_id) SELECT $1, id FROM permissions WHERE code = ANY($2)", [id, perms]); return id; };
      const inputRole = await role("ENTERS", "payment_request:create"), authRole = await role("APPROVES", "payment_request:authenticate"), viewRole = await role("LOOKS", "payment_request:view", "report:view", "bank_account:view");
      const x = await companyWith(c, [...USUAL, ["ACCOUNTANT"], ["FINANCE_MANAGER", "OWNER"], ["FINANCE_MANAGER"], ["ACCOUNTANT"], ["OWNER"], [], [], []]);
      const give = (p: Person, r: string) => c.query("INSERT INTO membership_roles (membership_id, role_id) VALUES ($1,$2)", [p.membership, r]);
      await give(x.p[8], inputRole); await give(x.p[9], authRole); await give(x.p[10], viewRole);
      await c.query("UPDATE users SET is_active = false WHERE id = $1", [x.p[5].id]);                                           // an inactive Finance Manager
      await c.query(LEAVE, [x.p[6].membership]);                                                                                // an Accountant who left
      await c.query("UPDATE company_memberships SET valid_from = now() + interval '1 day' WHERE id = $1", [x.p[7].membership]); // an Owner who has not begun
      const y = await companyWith(c, USUAL); return { second, gone, x, y };
    });
    // Everyone who creates is deactivated in turn until the company goes: p0, p3 and p8 are its three Inputters.
    expect(await once(admin, off(w.x.p[0].id), off(w.x.p[3].id))).toBe("done"); expect(await active(w.x.id)).toBe(true);
    expect(await once(admin, off(w.x.p[8].id))).toBe("done"); expect(await active(w.x.id)).toBe(false);
    const t = await told(w.x.id), expected = [admin, w.second, w.x.p[1].id, w.x.p[2].id, w.x.p[4].id, w.x.p[9].id].sort();
    expect(t.stored).toEqual(expected); expect(t.delivered).toEqual(expected);
    for (const [why, id] of Object.entries({ "the person": w.x.p[8].id, "an inactive administrator": w.gone, "an inactive Finance Manager": w.x.p[5].id, "left": w.x.p[6].id, "not begun": w.x.p[7].id, "only looks": w.x.p[10].id, "another company's": w.y.p[1].id, "group reporting": user.selam, "System": SYSTEM })) expect({ why, told: t.stored.includes(id) }).toEqual({ why, told: false });
  });
  it("includes active Inputters when there are some: the Verifier is the one deactivated", async () => {
    const x = await make([...USUAL, ["ACCOUNTANT"]]); expect(await once(admin, off(x.p[1].id))).toBe("done");
    const admins = (await rows(owner, "SELECT id FROM users WHERE is_system_admin AND is_active")).map((r) => r.id as string);
    expect((await told(x.id)).stored).toEqual([...admins, x.p[0].id, x.p[2].id, x.p[3].id].sort());
  });
  it("a Finance Manager is told as one even if the role does not verify, and an administrator who is also a member is told once", async () => {
    await scratch(async (c) => {
      await c.query("DELETE FROM role_permissions WHERE role_id = (SELECT id FROM roles WHERE code = 'FINANCE_MANAGER') AND permission_id = (SELECT id FROM permissions WHERE code = 'payment_request:verify')");
      const role = (await rows(c, "INSERT INTO roles (code, name) VALUES ('VERIFIES_ONLY','V') RETURNING id"))[0].id; await c.query("INSERT INTO role_permissions (role_id, permission_id) SELECT $1, id FROM permissions WHERE code = 'payment_request:verify'", [role]);
      const x = await companyWith(c, [["ACCOUNTANT"], ["FINANCE_MANAGER"], ["OWNER"], []], false); await c.query("INSERT INTO membership_roles (membership_id, role_id) VALUES ($1,$2)", [x.p[3].membership, role]);
      const checker = await person(c, x.id, []); await c.query("INSERT INTO membership_roles (membership_id, role_id) VALUES ($1,$2)", [checker.membership, role]);      // a Verifier by another role, and not a Finance Manager
      const both = await newUser(c, "Admin and Owner", true); await member(c, x.id, both, ["OWNER"]); await c.query(ACTIVATE, [x.id]); await actAs(c, admin); await fn(c, "admin_deactivate_user", x.p[2].id, "Left"); expect((await rows(c, "SELECT is_active a FROM companies WHERE id = $1", [x.id]))[0].a).toBe(true);   // `both` is an Owner too
      await fn(c, "admin_deactivate_user", x.p[0].id, "Left");
      const r = (await rows(c, "SELECT payload->'recipients' r FROM notification_outbox WHERE event_type = 'COMPANY_DEACTIVATED' AND payload->>'company_id' = $1", [x.id]))[0].r as string[];
      const admins = (await rows(c, "SELECT id FROM users WHERE is_system_admin AND is_active")).map((y) => y.id as string); expect(admins).toContain(both);
      expect(r).toEqual([...new Set([...admins, x.p[1].id, x.p[3].id, checker.id])].sort());
    });
  });
  it("a company with nobody active left in a group, or in any, still tells the others", async () => {
    const x = await make(); expect(await offAll(x.p.map((p) => p.id))).toBe("done");
    const admins = (await rows(owner, "SELECT id FROM users WHERE is_system_admin AND is_active")).map((r) => r.id as string).sort(); expect((await told(x.id)).stored).toEqual(admins);
    const y = await make(); expect(await offAll([y.p[0].id, y.p[1].id])).toBe("done"); expect((await told(y.id)).stored).toEqual([...admins, y.p[2].id].sort());
  });
  it("one person in several companies: each company tells its own; someone in both gets one notice for each, with its own company", async () => {
    const [shared, common] = await commit(async (c) => [await newUser(c, "Shared"), await newUser(c, "Common Owner")]);
    const team = (): (string[] | [string[], string])[] => [["ACCOUNTANT"], [["FINANCE_MANAGER"], shared], [["OWNER"], common]]; const x = await make(team()), y = await make(team()), z = await make(team()); await commit((c) => person(c, z.id, ["FINANCE_MANAGER"]));
    expect(await once(admin, off(shared))).toBe("done");
    const a = await told(x.id), b = await told(y.id); expect([a.payload.company_name, b.payload.company_name]).toEqual([x.name, y.name]);
    expect([a, b].map((t) => t.stored.includes(common))).toEqual([true, true]); expect(a.stored).not.toContain(y.p[0].id); expect(b.stored).not.toContain(x.p[0].id);
    expect(await rows(owner, "SELECT 1 FROM notification_outbox WHERE event_type = 'COMPANY_DEACTIVATED' AND payload->>'company_id' = $1", [z.id])).toEqual([]);
    await commit((c) => c.query("SELECT fan_out_notifications(1000)"));
    expect((await rows(owner, "SELECT payload->>'company_name' n FROM user_notifications WHERE user_id = $1 AND event_type = 'COMPANY_DEACTIVATED' ORDER BY 1", [common])).map((r) => r.n)).toEqual([x.name, y.name].sort());
  });
  it("is decided at the moment of the notice: someone added while the transaction waited is told, someone added afterwards is not, someone inactive by delivery is left out", async () => {
    const x = await make(), a = await session(admin); await a.query("SELECT 1");
    const during = await commit((c) => person(c, x.id, ["ACCOUNTANT"])); await a.query(OFF, [x.p[1].id, "Left"]); await a.query("COMMIT"); await a.end();
    const after = await commit((c) => person(c, x.id, ["OWNER"])); const t = await told(x.id); expect([t.stored.includes(during.id), t.stored.includes(after.id)]).toEqual([true, false]);
    await commit((c) => c.query("UPDATE users SET is_active = false WHERE id = $1", [during.id])); const n = (await rows(owner, "SELECT id FROM notification_outbox WHERE event_type = 'COMPANY_DEACTIVATED' AND payload->>'company_id' = $1", [x.id]))[0].id;
    expect((await rows(owner, "SELECT user_id FROM outbox_recipients($1)", [n])).map((r) => r.user_id)).not.toContain(during.id);
  });
  it("is not P22's list: the two differ for the same company", async () => {
    await scratch(async (c) => {
      await actAs(c, user.meron); const id = await mk(c, user.meron, { amounts: [10], dues: [day(20)] });
      const p22 = (await fn(c, "schedule_hold_recipients", id)) as string[], p21 = (await fn(c, "company_deactivation_recipients", ASKU)) as string[];
      expect(p22).toEqual([user.meron, user.dawit, user.yared].sort()); for (const u of [admin, user.lidya, user.kebede]) { expect(p21).toContain(u); expect(p22).not.toContain(u); }
    });
  });
});

describe("issue 3: why a person was deactivated is read by system administrators only", () => {
  const WHY = "ZZ-SECRET-REASON-7f3a";
  let x: Awaited<ReturnType<typeof make>>, exAdmin = "", offAdmin = "", auditor = "", target = "";
  beforeAll(async () => {
    [exAdmin, offAdmin, auditor] = await commit(async (c) => [await newUser(c, "Former admin", true), await newUser(c, "Inactive admin", true), await newUser(c, "Group reader")]);
    x = await make([...USUAL, ["FINANCE_MANAGER"], ["OWNER"]]); target = x.p[0].id;
    await commit((c) => c.query("INSERT INTO group_permission_grants (user_id, permission, company_id) VALUES ($1,'GROUP_REPORT_VIEW',$2)", [auditor, x.id]));
    expect(await once(exAdmin, [OFF, [target, WHY]])).toBe("done"); expect(await active(x.id)).toBe(false);
    await commit(async (c) => { await c.query("UPDATE users SET is_system_admin = false WHERE id = $1", [exAdmin]); await c.query("UPDATE users SET is_active = false WHERE id = $1", [offAdmin]); await c.query("SELECT fan_out_notifications(1000)"); });
  });
  const others = () => ({ "the Finance Manager": x.p[1].id, "another Finance Manager": x.p[3].id, "the Owner": x.p[2].id, "another Owner": x.p[4].id, "the person themself, if signed in": target, "the administrator who wrote it, no longer one": exAdmin, "an inactive administrator": offAdmin, "a group reporting reader": auditor, "another company's Finance Manager": user.dawit, "another company's Accountant": user.meron, "a stranger": randomUUID() });
  const as = async <T,>(who: string | null, work: (c: Client) => Promise<T>) => { const c = new Client({ connectionString: env.appUrl }); await c.connect(); try { await c.query("BEGIN"); if (who) await c.query("SELECT set_config('app.user_id', $1, true)", [who]); return await work(c); } finally { await c.query("ROLLBACK").catch(() => {}); await c.end(); } };
  const tx = (c: Client): Tx => ({ q: async (sql, p) => (await c.query(sql, p as unknown[])).rows });
  it("the audit entry keeps the administrator, the reason, the companies, the time and the correlation, and an administrator reads it", async () => {
    await as(admin, async (c) => {
      const e = await rows(c, "SELECT actor_id, company_id, entity_id, occurred_at, correlation_id, metadata FROM audit_events WHERE action = 'USER_DEACTIVATED' AND entity_id = $1", [target]);
      expect(e).toHaveLength(1); expect(e[0]).toMatchObject({ actor_id: exAdmin, company_id: null, metadata: { reason: WHY, companies_deactivated: [{ id: x.id, name: x.name, lost: ["INPUTTER"] }] } }); expect(e[0].occurred_at).toBeInstanceOf(Date);
      const co = await rows(c, "SELECT actor_id, metadata FROM audit_events WHERE correlation_id = $1 AND company_id = $2", [e[0].correlation_id, x.id]); expect(co).toHaveLength(1); expect(co[0].actor_id).toBe(exAdmin); expect(JSON.stringify(co)).not.toContain(WHY);
      expect(JSON.stringify(await auditRows(tx(c), { q: "user_deactivated" }, 5000))).toContain(WHY); expect(JSON.stringify(await activity(tx(c)))).toContain(WHY);
    });
  });
  it("nobody else reads it, in the database, the reports, the activity list or by the correlation id", async () => {
    const corr = (await rows(owner, "SELECT correlation_id c FROM audit_events WHERE action = 'USER_DEACTIVATED' AND entity_id = $1", [target]))[0].c;
    for (const [who, id] of Object.entries({ ...others(), nobody: null as string | null })) await as(id, async (c) => {
      expect({ who, n: await rows(c, "SELECT id FROM audit_events WHERE action = 'USER_DEACTIVATED'") }).toEqual({ who, n: [] });
      expect({ who, n: (await rows(c, "SELECT action FROM audit_events WHERE correlation_id = $1", [corr])).filter((r) => r.action !== "COMPANY_DEACTIVATED") }).toEqual({ who, n: [] });
      for (const out of [await auditRows(tx(c), { q: null }, 5000), await auditRows(tx(c), { q: null }, 5000, x.id), await activity(tx(c))]) expect({ who, leak: JSON.stringify(out).includes(WHY) }).toEqual({ who, leak: false });
    });
    // the company's Finance Manager does read that the company was deactivated, by whom, and what it lost
    await as(x.p[1].id, async (c) => { const e = await rows(c, "SELECT actor_id, metadata FROM audit_events WHERE action = 'COMPANY_DEACTIVATED' AND company_id = $1", [x.id]); expect(e[0]).toMatchObject({ actor_id: exAdmin, metadata: { cause: "PERSON_DEACTIVATED", lost: ["INPUTTER"] } }); });
  });
  it("no column of any table that a non-administrator can select holds it, for any of them; it is in exactly one place", async () => {
    const tables = (await rows(owner, "SELECT tablename t FROM pg_tables WHERE schemaname = 'public' ORDER BY 1")).map((r) => r.t as string), where: string[] = [];
    for (const t of tables) if ((await rows(owner, `SELECT 1 FROM ${t} x WHERE x::text LIKE '%${WHY}%' LIMIT 1`)).length) where.push(t);
    expect(where).toEqual(["audit_events"]); expect((await rows(owner, `SELECT count(*)::int n FROM audit_events x WHERE x::text LIKE '%${WHY}%'`))[0].n).toBe(1);
    for (const [who, id] of Object.entries(others())) await as(id, async (c) => {
      for (const t of tables) {
        const cols = (await rows(c, "SELECT column_name n FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 AND has_column_privilege(current_user, $1, column_name, 'SELECT')", [t])).map((r) => r.n as string);
        if (!cols.length) continue;
        await c.query("SAVEPOINT s");
        try { expect({ who, t, n: (await rows(c, `SELECT 1 FROM (SELECT ${cols.map((n) => `"${n}"`).join(", ")} FROM ${t}) x WHERE x::text LIKE '%${WHY}%'`)).length }).toEqual({ who, t, n: 0 }); } catch (e) { if (!/permission denied/.test((e as Error).message)) throw e; await c.query("ROLLBACK TO s"); }
      }
    });
  });
  it("other logins of the application cannot read the audit trail at all, and no function reads it for anyone", async () => {
    for (const login of ["abig_auth:auth", "abig_worker:w"]) { const c = new Client({ connectionString: env.appUrl.replace("abig_app:app", login) }); await owner.query("ALTER ROLE abig_auth LOGIN PASSWORD 'auth'"); await c.connect(); try { await expect(c.query("SELECT 1 FROM audit_events")).rejects.toThrow(/permission denied/); } finally { await c.end(); } }
    expect(await rows(owner, "SELECT proname FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND prosrc ~* '(from|join|table)\\s+(public\\.)?audit_events'")).toEqual([]);
    expect(await rows(owner, "SELECT viewname FROM pg_views WHERE schemaname = 'public'")).toEqual([]);
    expect((await rows(owner, "SELECT relrowsecurity r FROM pg_class WHERE relname = 'audit_events'"))[0].r).toBe(true);
  });
  it("the download of the audit report gives it to an administrator and to nobody else", async () => {
    const mod = await import("../src/app/reports/export/[kind]/route"); const get = async (id: string) => { env.actingAs = id; try { const r = await (mod.GET as (q: Request, p: unknown) => Promise<Response>)(new Request("http://localhost/reports/export/audit?r=audit"), { params: Promise.resolve({ kind: "audit" }) }); return { status: r.status, text: await r.text() }; } catch (e) { if (e instanceof Redirected) return { status: 302, text: e.url }; throw e; } };
    const a = await get(admin); expect(a.status).toBe(200); expect(a.text).toContain(WHY);
    for (const id of [x.p[1].id, x.p[3].id, x.p[2].id, exAdmin, auditor, user.dawit]) { const r = await get(id); expect({ id, leak: r.text.includes(WHY) }).toEqual({ id, leak: false }); }
  });
  it("notices, mails, the bell and refusals do not carry it", async () => {
    const n = await rows(owner, "SELECT id, event_type, request_id, payload FROM notification_outbox WHERE payload->>'company_id' = $1", [x.id]); expect(n).toHaveLength(1); expect(JSON.stringify(n)).not.toContain(WHY); expect(compose(n[0] as never, "https://x.test").text).not.toContain(WHY);
    expect((await rows(owner, "SELECT 1 FROM user_notifications WHERE event_id = $1", [n[0].id])).length).toBeGreaterThan(0); expect(JSON.stringify(await rows(owner, "SELECT * FROM user_notifications"))).not.toContain(WHY);
    const y = await make(); for (const [who, id] of [[y.p[1].id, y.p[0].id], [admin, admin], [admin, target]] as const) expect(await once(who, [OFF, [id, WHY]])).not.toContain(WHY);
    const c = await session(admin); await c.query(OFF, [y.p[0].id, WHY]); expect((await c.query("SELECT current_setting('app.person_status_reason', true) s")).rows[0].s).toBe(""); await c.query("ROLLBACK"); await c.end();      // not left in the session
    const { setUserActive } = await import("../src/app/admin-actions"); env.actingAs = admin; const f = new FormData(); f.set("user", y.p[0].id); f.set("active", "0"); f.set("reason", WHY);
    const url = await setUserActive(f).then(() => "", (e) => (e as Redirected).url); expect(decodeURIComponent(url)).toMatch(/User deactivated/); expect(decodeURIComponent(url)).not.toContain(WHY);
  });
  it("the entry is written by the database only, never belongs to a company, and cannot be changed or removed", async () => {
    await as(admin, async (c) => { expect(await fails(c, "INSERT INTO audit_events (actor_id, action, entity_type, metadata) VALUES ($1,'USER_DEACTIVATED','USER','{}')", [admin])).toMatch(/row-level security/); });
    await as(x.p[1].id, async (c) => { expect(await fails(c, "INSERT INTO audit_events (actor_id, company_id, action, entity_type, metadata) VALUES ($1,$2,'USER_DEACTIVATED','USER','{}')", [x.p[1].id, x.id])).toMatch(/row-level security|audit_events_restricted_chk/); });
    await scratch(async (c) => {
      expect(await fails(c, "INSERT INTO audit_events (actor_id, company_id, action, entity_type, metadata) VALUES ($1,$2,'USER_DEACTIVATED','USER','{}')", [admin, x.id])).toMatch(/audit_events_restricted_chk/);
      expect(await fails(c, "UPDATE audit_events SET metadata = '{}' WHERE action = 'USER_DEACTIVATED'")).toMatch(/./); expect(await fails(c, "DELETE FROM audit_events WHERE action = 'USER_DEACTIVATED'")).toMatch(/./);
    });
    expect(await once(admin, ["SELECT admin_deactivate_user($1,'')", [x.p[1].id]])).toMatch(/explain why/); expect(await once(admin, ["SELECT admin_deactivate_user($1,NULL)", [x.p[1].id]])).toMatch(/explain why/);      // mandatory
  });
  it("other audit entries are read exactly as before by those who acted and by the company's Finance Managers", async () => {
    await as(exAdmin, async (c) => { expect((await rows(c, "SELECT action FROM audit_events WHERE actor_id = $1 AND action = 'COMPANY_DEACTIVATED'", [exAdmin])).length).toBeGreaterThan(0); });
    await as(x.p[1].id, async (c) => { expect((await rows(c, "SELECT action FROM audit_events WHERE company_id = $1", [x.id])).length).toBeGreaterThan(5); });
  });
});

describe("issue 4: what goes on while a company is inactive", () => {
  const NOT_ACTIVE = /not active, so it cannot create or submit/;
  const version = async (c: Client, id: string) => (await rows(c, "SELECT version v FROM payment_requests WHERE id = $1", [id]))[0].v as number;
  const st = async (c: Client, id: string) => (await rows(c, "SELECT workflow_state::text s FROM payment_requests WHERE id = $1", [id]))[0].s as string;
  const funds = async (c: Client, a = AWASH) => { const r = (await rows(c, "SELECT current_balance::float8 c, reserved_balance::float8 r FROM company_bank_accounts WHERE id = $1", [a]))[0]; return [r.c, r.r]; };
  /** ASKU with a request in every state, then inactive because its two Owners were deactivated; a new Owner is put in (a repair) and it stays inactive. */
  const inactive = async (c: Client) => {
    await actAs(c, user.meron); await c.query("SELECT record_opening_balance($1, 3000000)", [AWASH]);
    const make = async (amount: number) => { await actAs(c, user.meron); return mk(c, user.meron, { amounts: [amount], dues: [day(20)] }); };
    const draft = await make(100), reserved = await make(200), reserved2 = await make(250), verified = await make(300), verified2 = await make(350);
    for (const id of [reserved, reserved2, verified, verified2]) await fn(c, "wf_submit", id);
    await actAs(c, user.dawit); for (const id of [verified, verified2]) await fn(c, "wf_verify", id, await version(c, id));
    const authd = (await authorized(c, { amounts: [400], method: "CHEQUE" })).id;
    await actAs(c, user.meron); const scheduled = await make(500); await c.query("SELECT set_config('app.wf','on',true)"); await c.query("UPDATE payment_requests SET workflow_state = 'SCHEDULED', scheduled_for = $2::date WHERE id = $1", [scheduled, today]); await c.query("SELECT set_config('app.wf','off',true)");
    const before = { funds: await funds(c), approvals: await rows(c, "SELECT * FROM approval_events ORDER BY id"), requests: await rows(c, "SELECT to_jsonb(r) j FROM payment_requests r ORDER BY id"), history: await rows(c, "SELECT * FROM bank_balance_history ORDER BY id") };
    await actAs(c, admin); await fn(c, "admin_deactivate_user", user.yared, "Left"); await fn(c, "admin_deactivate_user", user.kebede, "Left"); expect((await rows(c, "SELECT is_active a FROM companies WHERE id = $1", [ASKU]))[0].a).toBe(false);
    expect({ funds: await funds(c), approvals: await rows(c, "SELECT * FROM approval_events ORDER BY id"), requests: await rows(c, "SELECT to_jsonb(r) j FROM payment_requests r ORDER BY id"), history: await rows(c, "SELECT * FROM bank_balance_history ORDER BY id") }).toEqual(before);      // nothing cancelled, released, invalidated or rewritten
    const boss = await person(c, ASKU, ["OWNER"], "New Owner");
    return { draft, reserved, reserved2, verified, verified2, authd, scheduled, boss: boss.id };
  };
  it("RESERVED → VERIFIED → AUTHENTICATED → executed → reconciled → PAID, by the usual people, with the usual checks", async () => {
    await scratch(async (c) => {
      const x = await inactive(c), [cur0, res0] = await funds(c);
      await actAs(c, user.meron); expect(await fails(c, "SELECT wf_verify($1,$2)", [x.reserved, await version(c, x.reserved)])).toMatch(/creator|permission/);
      await actAs(c, user.samuel); expect(await fails(c, "SELECT wf_verify($1,$2)", [x.reserved, await version(c, x.reserved)])).toMatch(/not found|permission/);      // another company's
      await actAs(c, user.dawit); expect(await fails(c, "SELECT wf_verify($1,$2)", [x.reserved, 999])).toMatch(/./); await fn(c, "wf_verify", x.reserved, await version(c, x.reserved)); expect(await st(c, x.reserved)).toBe("VERIFIED");
      expect(await fails(c, "SELECT wf_authorize($1,$2)", [x.reserved, await version(c, x.reserved)])).toMatch(/permission|verification stage/);                          // the verifier does not authenticate
      await actAs(c, user.kebede); expect(await fails(c, "SELECT wf_authorize($1,$2)", [x.reserved, await version(c, x.reserved)])).toMatch(/./);                         // the deactivated Owner does not
      await actAs(c, x.boss); await fn(c, "wf_authorize", x.reserved, await version(c, x.reserved)); await fn(c, "wf_authorize", x.verified, await version(c, x.verified));
      expect([await st(c, x.reserved), await st(c, x.verified)]).toEqual(["AUTHENTICATED", "AUTHENTICATED"]); expect(await funds(c)).toEqual([cur0 - 500, res0 - 500]);
      expect(await fails(c, "SELECT wf_authorize($1,$2)", [x.verified, await version(c, x.verified)])).toMatch(/./); expect(await funds(c)).toEqual([cur0 - 500, res0 - 500]);     // once only
      await actAs(c, user.meron); expect(await fails(c, "SELECT record_execution($1,'CHQ-X','FT-X')", [x.verified2])).toMatch(/./);                                      // not authenticated yet
      await c.query("SELECT record_execution($1,'CHQ-CL-1','REF-CL-1')", [x.authd]); for (const [i, id] of [x.reserved, x.verified].entries()) await c.query("SELECT record_execution($1,NULL,$2)", [id, `FT-CL-${i}`]);
      const figure = (await funds(c))[0]; await c.query("SELECT record_balance_check($1,$2,$3)", [AWASH, figure, [x.authd, x.reserved, x.verified]]);
      const mon = (await rows(c, "SELECT week_monday(addis_day(clock_timestamp()))::text d"))[0].d, week = await fn(c, "start_reconciliation", AWASH, mon, figure, 0); for (const id of [x.authd, x.reserved, x.verified]) await c.query("SELECT match_payment($1,$2,$3,$4)", [week, id, today, `ST-${id.slice(0, 6)}`]);
      const rev = async () => (await rows(c, "SELECT revision r FROM treasury_weeks WHERE id = $1", [week]))[0].r;
      await c.query("SELECT submit_reconciliation($1,$2)", [week, await rev()]); await actAs(c, user.dawit); await c.query("SELECT lock_week($1,$2)", [week, await rev()]);
      for (const id of [x.authd, x.reserved, x.verified]) expect(await st(c, id)).toBe("PAID");
      expect((await rows(c, "SELECT is_active a FROM companies WHERE id = $1", [ASKU]))[0].a).toBe(false);
      for (const id of [x.authd, x.reserved, x.verified]) expect(await rows(c, "SELECT 1 FROM bank_balance_history WHERE request_id = $1", [id])).toHaveLength(1);       // debited once
    });
  });
  it("what may end a request still may: return, rejection, cancellation and adjustment release exactly what was reserved; a returned one is a draft and waits", async () => {
    await scratch(async (c) => {
      const x = await inactive(c), [, res0] = await funds(c);
      await actAs(c, user.dawit); await c.query("SELECT wf_return($1,$2,'Wrong amount')", [x.reserved, await version(c, x.reserved)]); expect([await st(c, x.reserved), (await funds(c))[1]]).toEqual(["DRAFT", res0 - 200]);
      await actAs(c, user.meron); expect(await fails(c, "SELECT wf_submit($1)", [x.reserved])).toMatch(NOT_ACTIVE); expect(await fails(c, "SELECT wf_schedule($1,$2::date)", [x.reserved, day(2)])).toMatch(NOT_ACTIVE);
      await c.query("SELECT wf_cancel($1,$2,'Not needed')", [x.reserved2, await version(c, x.reserved2)]); expect([await st(c, x.reserved2), (await funds(c))[1]]).toEqual(["CANCELLED", res0 - 450]);
      await actAs(c, x.boss); await c.query("SELECT wf_reject($1,$2,'Not approved')", [x.verified, await version(c, x.verified)]); expect([await st(c, x.verified), (await funds(c))[1]]).toEqual(["REJECTED", res0 - 750]);
      expect(await fails(c, "SELECT wf_cancel($1,$2,'x no')", [x.authd, await version(c, x.authd)])).toMatch(/./); expect(await st(c, x.authd)).toBe("AUTHENTICATED");
      await actAs(c, user.meron); await c.query("SELECT wf_cancel($1,$2,'Not needed')", [x.scheduled, await version(c, x.scheduled)]); expect(await st(c, x.scheduled)).toBe("CANCELLED");
      await actAs(c, x.boss); await c.query("SELECT wf_adjust($1,$2,$3,'Priority')", [x.verified2, await version(c, x.verified2), JSON.stringify({ priority: "HIGH" })]); expect(["RESERVED", "VERIFIED"]).toContain(await st(c, x.verified2));
    });
  });
  it("nothing new: no request is created, submitted, scheduled or released, by anyone, and no recurring draft is made", async () => {
    await scratch(async (c) => {
      const x = await inactive(c), before = await rows(c, "SELECT id, workflow_state::text s FROM payment_requests ORDER BY id"), f = await funds(c);
      for (const who of [user.meron, admin]) { await actAs(c, who); expect(await fails(c, `INSERT INTO payment_requests (debtor_company_id, supplier_id, supplier_bank_detail_id, created_by, invoice_ref, invoice_date, total_amount) VALUES ('${ASKU}','${S_HAWASSA}','e0000000-0000-4000-8000-000000000001','${who}','N-1','2026-10-01',1)`)).toMatch(NOT_ACTIVE); }
      await actAs(c, user.meron); expect(await fails(c, "SELECT wf_submit($1)", [x.draft])).toMatch(NOT_ACTIVE); expect(await fails(c, "SELECT wf_schedule($1,$2::date)", [x.draft, day(3)])).toMatch(NOT_ACTIVE);
      expect(await fn(c, "release_scheduled_requests")).toBe(0); expect(await fn(c, "generate_recurring_requests")).toBe(0);
      await c.query("SELECT set_config('app.wf','on',true)"); for (const [id, to] of [[x.draft, "RESERVED"], [x.draft, "SCHEDULED"], [x.scheduled, "RESERVED"]]) expect(await fails(c, "UPDATE payment_requests SET workflow_state = $2::payment_request_status, scheduled_for = COALESCE(scheduled_for, $3::date) WHERE id = $1", [id, to, today])).toMatch(/not active/); await c.query("SELECT set_config('app.wf','off',true)");
      expect(await rows(c, "SELECT id, workflow_state::text s FROM payment_requests ORDER BY id")).toEqual(before); expect(await funds(c)).toEqual(f);
    });
  });
  it("the controls on money stay: an inactive account, too little balance and withdrawn access still stop what they stopped", async () => {
    await scratch(async (c) => {
      const x = await inactive(c); await actAs(c, x.boss);
      await c.query("SAVEPOINT s"); await c.query("SELECT set_config('session_replication_role','replica',true)"); await c.query("UPDATE company_bank_accounts SET current_balance = 100 WHERE id = $1", [AWASH]); await c.query("SELECT set_config('session_replication_role','origin',true)");
      expect(await fails(c, "SELECT wf_authorize($1,$2)", [x.verified, await version(c, x.verified)])).toMatch(/lower than the amount/); await c.query("ROLLBACK TO s");
      await fn(c, "deactivate_account", AWASH, "PROVIDER_SUSPENDED", null);                                                    // allowed: the company is not active (CA4)
      expect(await fails(c, "SELECT wf_authorize($1,$2)", [x.verified, await version(c, x.verified)])).toMatch(/inactive|not available/); await actAs(c, user.dawit); expect(await fails(c, "SELECT wf_verify($1,$2)", [x.reserved, await version(c, x.reserved)])).toMatch(/inactive|not available/);
      expect([await st(c, x.verified), await st(c, x.reserved)]).toEqual(["VERIFIED", "RESERVED"]);
    });
  });
  it("a shared account: the owner inactive does not stop the company that uses it, and the user inactive does not stop the owner", async () => {
    const b = { company: BERBERO, account: CBE };
    await scratch(async (c) => {
      const a1 = (await authorized(c, b)).id; await actAs(c, admin); await c.query(DEACTIVATE, [BEES]);                          // BEES owns the account; Berbero pays from it
      await actAs(c, user.nardos); const id = await mk(c, user.nardos, { ...b, supplier: "d0000000-0000-4000-8000-000000000002", bank: "e0000000-0000-4000-8000-000000000002", amounts: [50] }); await fn(c, "wf_submit", id);
      await actAs(c, user.fikru); await fn(c, "wf_verify", id, await version(c, id)); await actAs(c, user.hana); await fn(c, "wf_authorize", id, await version(c, id)); await actAs(c, user.nardos); await c.query("SELECT record_execution($1,NULL,'FT-SH-1')", [id]); await c.query("SELECT record_execution($1,NULL,'FT-SH-2')", [a1]); expect(await st(c, id)).toBe("AUTHENTICATED");
      await actAs(c, user.samuel); await c.query("SELECT record_opening_balance($1,$2)", [CBE, 4000000]);
    });
    await scratch(async (c) => {
      const a1 = (await authorized(c, b)).id; await actAs(c, admin); for (const u of [user.fikru, user.hana]) await fn(c, "admin_deactivate_user", u, "Left"); expect((await rows(c, "SELECT is_active a FROM companies WHERE id = $1", [BERBERO]))[0].a).toBe(false);
      await actAs(c, user.nardos); await c.query("SELECT record_execution($1,NULL,'FT-SH-3')", [a1]); await actAs(c, user.samuel); await c.query("SELECT record_opening_balance($1,$2)", [CBE, 4000000]); expect(await st(c, a1)).toBe("AUTHENTICATED"); expect((await rows(c, "SELECT is_active a FROM companies WHERE id = $1", [BEES]))[0].a).toBe(true);
    });
  });
  it("the workers do their other work: reminders, expiry and notices of requests under way", async () => {
    await scratch(async (c) => {
      const x = await inactive(c); await actAs(c, user.dawit); await fn(c, "wf_verify", x.reserved, await version(c, x.reserved));
      const n = await rows(c, "SELECT id FROM notification_outbox WHERE request_id = $1 AND event_type = 'REQUEST_VERIFIED'", [x.reserved]); expect(n).toHaveLength(1);
      expect((await rows(c, "SELECT user_id FROM outbox_recipients($1)", [n[0].id])).map((r) => r.user_id)).toContain(x.boss);                                          // the new Owner is asked to authenticate
      await c.query("SELECT fan_out_notifications(1000)"); expect((await rows(c, "SELECT 1 FROM user_notifications WHERE user_id = $1 AND request_id = $2", [x.boss, x.reserved])).length).toBe(1);
    });
  });
});

describe("issue 5: hold and retry of scheduled requests", () => {
  const due = async (c: Client, opt: object = {}, creator = user.meron) => { await actAs(c, creator); const id = await mk(c, creator, { amounts: [1000], dues: [day(20)], ...opt }); await c.query("SELECT set_config('app.wf','on',true)"); await c.query("UPDATE payment_requests SET workflow_state = 'SCHEDULED', scheduled_for = $2::date WHERE id = $1", [id, today]); await c.query("SELECT set_config('app.wf','off',true)"); return id; };
  const clear = async (c: Client) => { await c.query("SELECT set_config('app.wf','on',true)"); await c.query("UPDATE payment_requests SET workflow_state = 'CANCELLED' WHERE debtor_company_id = $1 AND workflow_state IN ('RESERVED','VERIFIED','SCHEDULED')", [ASKU]); await c.query("SELECT set_config('app.wf','off',true)"); };
  const set = async (c: Client, sql: string) => { await actAs(c, admin); await c.query(sql, [ASKU]); };
  const release = async (c: Client) => Number(await fn(c, "release_scheduled_requests"));
  const req = async (c: Client, id: string) => (await rows(c, "SELECT workflow_state::text s, schedule_error e, schedule_held_version h, scheduled_for::text f, version v FROM payment_requests WHERE id = $1", [id]))[0];
  const notes = (c: Client, id: string, type = "REQUEST_SCHEDULE_BLOCKED") => rows(c, "SELECT id, payload FROM notification_outbox WHERE request_id = $1 AND event_type = $2 ORDER BY created_at", [id, type]);
  const reserved = async (c: Client) => Number((await rows(c, "SELECT reserved_balance r FROM company_bank_accounts WHERE id = $1", [AWASH]))[0].r);
  it("held: not reserved, not executed, still Scheduled, reason recorded, told once however often the worker runs", async () => {
    await scratch(async (c) => {
      await clear(c); const id = await due(c), r0 = await reserved(c), h0 = (await rows(c, "SELECT count(*)::int n FROM bank_balance_history"))[0].n; await set(c, DEACTIVATE); for (let i = 0; i < 6; i++) expect(await release(c)).toBe(0);
      const v = (await rows(c, "SELECT activation_version v FROM companies WHERE id = $1", [ASKU]))[0].v; expect(await req(c, id)).toMatchObject({ s: "SCHEDULED", f: today, h: v, e: expect.stringMatching(/not active, so this was not submitted/) });
      expect([await reserved(c), (await rows(c, "SELECT count(*)::int n FROM bank_balance_history"))[0].n]).toEqual([r0, h0]); expect(await rows(c, "SELECT 1 FROM approval_events WHERE request_id = $1 AND action = 'SUBMIT'", [id])).toEqual([]);
      const n = await notes(c, id); expect(n).toHaveLength(1); expect([...n[0].payload.recipients].sort()).toEqual([user.meron, user.dawit, user.yared].sort());
    });
  });
  it("one notice for each time it is inactive, also when no worker ran in between; the next run after reactivation submits it once", async () => {
    await scratch(async (c) => {
      await clear(c); const id = await due(c), r0 = await reserved(c);
      await set(c, DEACTIVATE); await release(c); await set(c, REACTIVATE); await set(c, DEACTIVATE); await release(c); await release(c); expect(await notes(c, id)).toHaveLength(2);
      expect(await rows(c, "SELECT 1 FROM audit_events WHERE entity_id = $1 AND action = 'REQUEST_SCHEDULE_HELD'", [id])).toHaveLength(2);
      await set(c, REACTIVATE); expect(await release(c)).toBe(1); for (let i = 0; i < 3; i++) expect(await release(c)).toBe(0);
      expect(await req(c, id)).toMatchObject({ s: "RESERVED", e: null }); expect(await reserved(c)).toBe(r0 + 1000); expect(await notes(c, id)).toHaveLength(2); expect(await notes(c, id, "REQUEST_SUBMITTED")).toHaveLength(1);
      expect(await rows(c, "SELECT actor_id FROM approval_events WHERE request_id = $1 AND action = 'SUBMIT'", [id])).toEqual([{ actor_id: SYSTEM }]);
    });
  });
  it("a reason overwritten in between gives no second notice while the company stays inactive", async () => {
    await scratch(async (c) => {
      await clear(c); const id = await due(c); await set(c, DEACTIVATE); await release(c); await c.query("SELECT set_config('app.wf','on',true)"); await c.query("UPDATE payment_requests SET schedule_error = 'something else' WHERE id = $1", [id]); await c.query("SELECT set_config('app.wf','off',true)");
      await release(c); await release(c); expect(await notes(c, id)).toHaveLength(1);
    });
  });
  it("the retry goes through every ordinary check: not enough money, an account closed meanwhile, a creator who may no longer submit", async () => {
    for (const [change, why] of [["UPDATE suppliers SET is_active = false WHERE id = '" + S_HAWASSA + "'", /supplier is not active/], [`UPDATE company_memberships SET revoked_at = now() WHERE user_id = '${user.meron}'`, /can no longer submit/]] as const) await scratch(async (c) => {
      await clear(c); const id = await due(c); await set(c, DEACTIVATE); await release(c); await c.query(change); await set(c, REACTIVATE); expect(await release(c)).toBe(0); expect(await req(c, id)).toMatchObject({ s: "SCHEDULED", e: expect.stringMatching(why) });
    });
    await scratch(async (c) => { await clear(c); const id = await due(c, { amounts: [9_000_000] }); await set(c, DEACTIVATE); await release(c); await set(c, REACTIVATE); expect(await release(c)).toBe(0); expect(await req(c, id)).toMatchObject({ s: "SCHEDULED", e: expect.stringMatching(/more than the available balance/) }); expect((await notes(c, id)).map((n) => !!n.payload.company_inactive)).toEqual([true, false]); });
  });
  it("a request whose notice cannot be written does not stop the others, and is tried again", async () => {
    await scratch(async (c) => {
      await clear(c); const a = await due(c), b = await due(c); await set(c, DEACTIVATE);
      await c.query(`CREATE FUNCTION zz_f() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN IF NEW.request_id = '${a}' AND NEW.payload ? 'company_inactive' THEN RAISE EXCEPTION 'disk full'; END IF; RETURN NEW; END $f$; CREATE TRIGGER zz_f BEFORE INSERT ON notification_outbox FOR EACH ROW EXECUTE FUNCTION zz_f()`);
      expect(await release(c)).toBe(0); expect([(await req(c, a)).s, (await req(c, b)).s, (await req(c, a)).h, (await notes(c, b)).length]).toEqual(["SCHEDULED", "SCHEDULED", null, 1]);
      await c.query("DROP TRIGGER zz_f ON notification_outbox; DROP FUNCTION zz_f()"); await release(c); expect((await notes(c, a)).filter((n) => n.payload.company_inactive)).toHaveLength(1);
    });
  });
  it("with committed data and the worker's own login: three workers at once hold once, and after reactivation submit once", async () => {
    await commit(clear); const id = await commit((c) => due(c)); await commit((c) => set(c, DEACTIVATE));
    const worker = async () => { const w = new Client({ connectionString: workerUrl }); await w.connect(); try { return Number((await w.query("SELECT release_scheduled_requests() n")).rows[0].n); } finally { await w.end(); } };
    await Promise.all([worker(), worker(), worker()]); expect(await notes(owner, id)).toHaveLength(1);
    await commit((c) => set(c, REACTIVATE)); const r0 = await reserved(owner); expect((await Promise.all([worker(), worker(), worker()])).reduce((a, b) => a + b, 0)).toBe(1); expect(await reserved(owner)).toBe(r0 + 1000); expect(await notes(owner, id, "REQUEST_SUBMITTED")).toHaveLength(1);
  });
});

describe("issue 7: the previous application on this schema", () => {
  it("what it did that is no longer allowed fails, changes nothing, and bypasses nothing", async () => {
    const x = await make(), facts = async () => [await rows(owner, "SELECT * FROM companies ORDER BY id"), await rows(owner, "SELECT id, is_active FROM users ORDER BY id"), (await rows(owner, "SELECT count(*)::int n FROM audit_events"))[0].n], before = await facts();
    // The statements of the released application (HEAD 45348ef), as it sends them.
    expect(await once(admin, ["UPDATE users SET is_active = $2 WHERE id = $1", [x.p[1].id, false]], ["INSERT INTO audit_events (actor_id, action, entity_type, entity_id, metadata) VALUES ($1,'USER_DEACTIVATED','USER',$2,'{}')", [admin, x.p[1].id]])).toMatch(/permission denied for table users/);
    expect(await once(admin, ["SELECT admin_update_company($1,$2,$3,$4,$5)", [x.id, "X", "TIN-123456", "+251911000000", false]])).toMatch(/does not exist/);
    expect(await once(admin, ["SELECT admin_update_company($1,$2,$3,$4,$5)", [x.id, "X", "TIN-123456", "+251911000000", true]])).toMatch(/does not exist/);
    expect(await facts()).toEqual(before);
  });
  it("what it did that is still allowed works: people, roles, requests", async () => {
    const x = await make(), n = await commit((c) => newUser(c));
    expect(await once(admin, ["INSERT INTO company_memberships (company_id, user_id) VALUES ($1,$2) RETURNING id", [x.id, n]], ["INSERT INTO membership_roles (membership_id, role_id) SELECT m.id, r.id FROM company_memberships m, roles r WHERE m.user_id = $1 AND r.code = 'OWNER' ON CONFLICT DO NOTHING", [n]],
      ["INSERT INTO audit_events (actor_id, action, entity_type, entity_id, metadata) VALUES ($1,'MEMBERSHIP_SET','USER',$2,'{}')", [admin, n]], ["UPDATE users SET is_system_admin = $2 WHERE id = $1", [n, false]], ["UPDATE company_memberships SET revoked_at = now() WHERE user_id = $1", [n]])).toBe("done");
    expect((await rows(owner, "SELECT count(*)::int n FROM company_directory()"))[0].n).toBeGreaterThanOrEqual(0);
  });
  it("the migration changes no stored row, adds one empty column, and stops if run again, too early, or over an entry that names a company", async () => {
    const { readFileSync } = await import("node:fs"); const { join } = await import("node:path"); const M = "20261124000200_person_deactivation_hardening", sql = readFileSync(join(__dirname, "../prisma/migrations", M, "migration.sql"), "utf8");
    const d = await setupDb("abig_test_phase1_closure_old", { before: M, until: PHASE_2 });
    try {
      await d.owner.query("INSERT INTO audit_events (actor_id, action, entity_type, entity_id, metadata) VALUES ($1,'USER_DEACTIVATED','USER',$1,'{}')", [admin]);       // an entry of the released application
      const tables = (await rows(d.owner, "SELECT tablename t FROM pg_tables WHERE schemaname = 'public' ORDER BY 1")).map((r) => r.t as string);
      const sums = async () => Object.fromEntries(await Promise.all(tables.map(async (t) => [t, (await rows(d.owner, `SELECT md5(COALESCE(string_agg((to_jsonb(x) - 'schedule_held_version')::text, '|' ORDER BY x::text), '')) h FROM ${t} x`))[0].h])));
      const before = await sums(); await d.migrateRest(); expect(await sums()).toEqual(before); await expect(d.owner.query(sql)).rejects.toThrow(/already there; stopping/);
    } finally { await d.owner.end(); }
    const e = await setupDb("abig_test_phase1_closure_old", { before: M });
    try { await e.owner.query("INSERT INTO audit_events (actor_id, company_id, action, entity_type, metadata) VALUES ($1,$2,'USER_DEACTIVATED','USER','{}')", [admin, ASKU]); await expect(e.migrateRest()).rejects.toThrow(/names a company; look into it/); expect(await rows(e.owner, "SELECT 1 FROM pg_proc WHERE proname = 'audit_restricted'")).toEqual([]); } finally { await e.owner.end(); }
    const f = await setupDb("abig_test_phase1_closure_old", { before: "20261124000100_company_repair_and_person_deactivation" });
    try { await expect(f.owner.query(sql)).rejects.toThrow(/has not been applied; stopping/); } finally { await f.owner.end(); }
  });
});
