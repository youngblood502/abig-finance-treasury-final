import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import type { Tx } from "../src/lib/db";
import { compose } from "../src/worker/mail";
import { notificationTitle } from "../src/lib/notification-text";
import { PHASE_2, ACTIVATE, actAs, ASKU, authorized, AWASH, BERBERO, CBE, DEACTIVATE, fails, fn, mk, REACTIVATE, rows, setupDb, user } from "./helpers";

// Finance decisions P20, P21 and P22 of 24 November 2026: a deactivated company can be repaired and stays deactivated; a person can be deactivated at once,
// and every active company that depends on them with them; and who is told of a held scheduled payment.
// As the application reaches the database: the abig_app login, real transactions that commit, and two sessions at once.
const DB = "abig_test_company_repair", BEES = "c0000000-0000-4000-8000-000000000003", DAILY = "c0000000-0000-4000-8000-000000000004";
const SYSTEM = "00000000-0000-4000-8000-000000000000";
vi.setConfig({ testTimeout: 60_000 });
const env = vi.hoisted(() => ({ appUrl: "", actingAs: "", revoked: [] as string[] }));
class Redirected extends Error { constructor(public url: string) { super("redirect " + url); } }
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Redirected(url); }, notFound: () => { throw new Redirected("/404"); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/session", () => ({ COOKIE: "x", currentUserId: async () => env.actingAs }));
vi.mock("@/lib/auth", async (o) => ({ ...(await o<typeof import("../src/lib/auth")>()), revokeSessions: async (id: string) => { env.revoked.push(id); } }));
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

async function commit<T>(work: (c: Client) => Promise<T>): Promise<T> {
  await owner.query("BEGIN");
  try { const r = await work(owner); await owner.query("COMMIT"); return r; } catch (e) { await owner.query("ROLLBACK"); throw e; }
}
async function scratch<T>(work: (c: Client) => Promise<T>): Promise<T> { await owner.query("BEGIN"); try { return await work(owner); } finally { await owner.query("ROLLBACK"); } }
type Person = { id: string; membership: string };
const account = async (c: Client, company: string) => { await actAs(c, user.admin); seq += 1; return (await fn(c, "register_bank_account", company, "Awash Bank", `Account ${seq}`, String(1000 + seq).slice(-4), null, 0)) as string; };
const newUser = (name = "Test Person") => commit(async (c) => { const id = randomUUID(); await c.query("INSERT INTO users (id, email, full_name) VALUES ($1,$2,$3)", [id, `${id}@abig.test`, name]); return id; });
const member = async (c: Client, company: string, id: string, roles: string[]): Promise<Person> => {
  const m = (await rows(c, "INSERT INTO company_memberships (company_id, user_id) VALUES ($1,$2) RETURNING id", [company, id]))[0].id as string;
  await c.query("INSERT INTO membership_roles (membership_id, role_id) SELECT $1, id FROM roles WHERE code = ANY($2)", [m, roles]);
  return { id, membership: m };
};
const person = async (c: Client, company: string, roles: string[]) => { const id = randomUUID(); await c.query("INSERT INTO users (id, email, full_name) VALUES ($1,$2,'Test Person')", [id, `${id}@abig.test`]); return member(c, company, id, roles); };
const inSetup = (people: Partial<Record<"accountant" | "fm" | "own", string>> = {}) => commit(async (c) => {
  seq += 1; await actAs(c, user.admin);
  const id = (await fn(c, "admin_create_company", `CR${seq}`, `Repair ${seq} PLC`, `99900${String(seq).padStart(5, "0")}`, "+251911223344")) as string;
  const name = `Repair ${seq} PLC`, acct = await account(c, id), one = (w: keyof typeof people, role: string) => (people[w] ? member(c, id, people[w]!, [role]) : person(c, id, [role]));
  return { id, name, acct, accountant: await one("accountant", "ACCOUNTANT"), fm: await one("fm", "FINANCE_MANAGER"), own: await one("own", "OWNER") };
});
const activated = async (people?: Parameters<typeof inSetup>[0]) => { const x = await inSetup(people); await commit(async (c) => { await actAs(c, user.admin); await c.query(ACTIVATE, [x.id]); }); return x; };
const deactivated = async () => { const x = await activated(); await commit(async (c) => { await actAs(c, user.admin); await c.query(DEACTIVATE, [x.id]); }); return x; };
const active = async (id: string) => (await rows(owner, "SELECT is_active a FROM companies WHERE id = $1", [id]))[0].a as boolean;
const isOn = async (id: string) => (await rows(owner, "SELECT is_active a FROM users WHERE id = $1", [id]))[0].a as boolean;
const failed = async (id: string) => (await rows(owner, "SELECT company_setup_failed($1) f", [id]))[0].f as string[];
const auditOf = (company: string, ...actions: string[]) => rows(owner, "SELECT action, actor_id, entity_id, metadata FROM audit_events WHERE company_id = $1 AND action = ANY($2) ORDER BY occurred_at, action", [company, actions]);

async function session(who: string) {
  const c = new Client({ connectionString: env.appUrl }); await c.connect();
  await c.query("SET lock_timeout = '20s'"); await c.query("BEGIN"); await c.query("SELECT set_config('app.user_id', $1, true)", [who]);
  return c;
}
async function once(who: string, ...statements: [string, unknown[]][]): Promise<string> {
  const c = await session(who);
  try { for (const [sql, p] of statements) await c.query(sql, p); await c.query("COMMIT"); return "done"; } catch (e) { return (e as Error).message; } finally { await c.end(); }
}
type Step = [who: string, sql: string, p: unknown[]];
async function race(first: Step, second: Step, end: "COMMIT" | "ROLLBACK" = "COMMIT") {
  const a = await session(first[0]);
  try {
    await a.query(first[1], first[2]);
    let settled = false, waited = false; const later = once(second[0], [second[1], second[2]]).finally(() => { settled = true; });
    for (let i = 0; i < 100 && !waited && !settled; i++) {
      await new Promise((r) => setTimeout(r, 50));
      waited = (await rows(owner, "SELECT count(*)::int n FROM pg_stat_activity WHERE datname = $1 AND wait_event_type = 'Lock' AND usename = 'abig_app'", [DB]))[0].n > 0;
    }
    let firstResult = "done"; try { await a.query(end); } catch (e) { firstResult = (e as Error).message; }
    return { waited, first: firstResult, second: await later };
  } finally { await a.end(); }
}
const go = async (action: (f: FormData) => Promise<unknown>, fields: Record<string, string | string[]>) => {
  const f = new FormData(); for (const [k, v] of Object.entries(fields)) for (const one of [v].flat()) f.append(k, one);
  try { await action(f); throw new Error("no redirect"); } catch (e) { if (!(e instanceof Redirected)) throw e; return decodeURIComponent(e.url); }
};
const roleId = async (code: string) => (await rows(owner, "SELECT id FROM roles WHERE code = $1", [code]))[0].id as string;
const ADD = "INSERT INTO company_memberships (company_id, user_id) VALUES ($1,$2)", LEAVE = "UPDATE company_memberships SET revoked_at = now() WHERE id = $1";
const GIVE = "INSERT INTO membership_roles (membership_id, role_id) SELECT m.id, r.id FROM company_memberships m, roles r WHERE m.company_id = $1 AND m.user_id = $2 AND m.revoked_at IS NULL AND r.code = $3";
const OFF = "SELECT admin_deactivate_user($1,'Suspected misuse')", NOT_ACTIVE = /not active, so it cannot create or submit/;
const admin = user.admin;
const draftOf = (company: string, by: string): [string, unknown[]] => [`INSERT INTO payment_requests (debtor_company_id, supplier_id, supplier_bank_detail_id, created_by, invoice_ref, invoice_date, total_amount)
  VALUES ($1,'d0000000-0000-4000-8000-000000000001','e0000000-0000-4000-8000-000000000001',$2,$3,'2026-10-01',100)`, [company, by, "INV-" + randomUUID().slice(0, 8)]];

// ---------- Scheduled requests that are due now ----------
let today = "";
const day = (n: number) => { const d = new Date(today + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
beforeAll(async () => { today = (await rows(owner, "SELECT addis_day(clock_timestamp())::text AS d"))[0].d; });
const due = async (c: Client, creator = user.meron, opt: Parameters<typeof mk>[2] = {}) => {
  await actAs(c, creator); const id = await mk(c, creator, { amounts: [1000], dues: [day(20)], ...(opt as object) });
  await c.query(`CREATE OR REPLACE FUNCTION treasury_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $f$ SELECT '${day(-1)}T09:00:00+03:00'::timestamptz $f$`);
  await fn(c, "wf_schedule", id, today);
  await c.query("CREATE OR REPLACE FUNCTION treasury_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $f$ SELECT clock_timestamp() $f$");
  return id;
};
const release = async (c: Client) => Number(await fn(c, "release_scheduled_requests"));
const stateOf = async (c: Client, id: string) => (await rows(c, "SELECT workflow_state::text s FROM payment_requests WHERE id = $1", [id]))[0].s as string;
const blocked = (c: Client, id: string) => rows(c, "SELECT id, event_type, request_id, payload FROM notification_outbox WHERE request_id = $1 AND event_type = 'REQUEST_SCHEDULE_BLOCKED' ORDER BY created_at", [id]);
const told = async (c: Client, eventId: string) => (await rows(c, "SELECT email FROM outbox_recipients($1) ORDER BY 1", [eventId])).map((r) => r.email.replace("@abig.test", "") as string);

describe("P20: people are added and corrected while a company is not active", () => {
  it("a company in setup takes people; a deactivated one does too, at the screen's action and in the database, and stays deactivated", async () => {
    const { setMembershipRoles } = await import("../src/app/admin-actions"); env.actingAs = admin;
    const s = await inSetup(), d = await deactivated(), [a, b, c] = [await newUser(), await newUser(), await newUser()], fm = await roleId("FINANCE_MANAGER");
    expect(await go(setMembershipRoles, { user: a, company: s.id, roles: [fm] })).toMatch(/msg=Roles saved/);
    expect(await go(setMembershipRoles, { user: b, company: d.id, roles: [fm] })).toMatch(/msg=Roles saved/);
    expect(await once(admin, [ADD, [d.id, c]], [GIVE, [d.id, c, "OWNER"]])).toBe("done");
    expect([await active(s.id), await active(d.id)]).toEqual([false, false]);
    expect((await rows(owner, "SELECT activation_version v FROM companies WHERE id = $1", [d.id]))[0].v).toBe(2);          // no status change happened
  });
  it("assignments are replaced while it stays deactivated; those nobody touched are exactly as they were", async () => {
    const { setMembershipRoles, revokeMembership } = await import("../src/app/admin-actions"); env.actingAs = admin;
    const x = await deactivated(), next = await newUser();
    const others = () => rows(owner, "SELECT m.id, m.user_id, m.valid_from, m.revoked_at, array_agg(mr.role_id ORDER BY mr.role_id) r FROM company_memberships m LEFT JOIN membership_roles mr ON mr.membership_id = m.id WHERE m.company_id = $1 AND m.user_id <> ALL($2) GROUP BY m.id ORDER BY m.id", [x.id, [x.fm.id, next]]);
    const before = await others();
    expect(await go(revokeMembership, { user: x.fm.id, id: x.fm.membership })).toMatch(/msg=Access removed/);
    expect(await go(setMembershipRoles, { user: next, company: x.id, roles: [await roleId("FINANCE_MANAGER")] })).toMatch(/msg=Roles saved/);
    expect(await once(admin, ["UPDATE company_memberships SET revoked_at = NULL WHERE id = $1", [x.fm.membership]], [LEAVE, [x.fm.membership]])).toBe("done");      // an ended one can be given back
    expect(await others()).toEqual(before);
    expect([await active(x.id), await failed(x.id)]).toEqual([false, []]);
  });
  it("only administrators do it: the company's own people and others are refused", async () => {
    const x = await deactivated(), n = await newUser();
    for (const who of [x.own.id, x.fm.id, x.accountant.id, user.kebede]) {
      expect(await once(who, [ADD, [x.id, n]])).toMatch(/row-level security/);
      expect(await once(who, ["INSERT INTO membership_roles (membership_id, role_id) SELECT $1, id FROM roles WHERE code = 'FINANCE_MANAGER'", [x.own.membership]])).toMatch(/row-level security/);
      await once(who, [LEAVE, [x.fm.membership]], ["DELETE FROM membership_roles WHERE membership_id = $1", [x.fm.membership]]);
    }
    expect(await failed(x.id)).toEqual([]);
  });
  it("a repair never reactivates it, complete or not; reactivation fails while anything is missing and works when nothing is", async () => {
    const { reactivateCompany } = await import("../src/app/admin-actions"); env.actingAs = admin;
    const x = await deactivated(); let version = 2;
    expect(await once(x.own.id, ["SELECT deactivate_account($1,'COMPANY_DECISION',NULL)", [x.acct]])).toBe("done");
    for (const p of [x.accountant, x.fm, x.own]) expect(await once(admin, [LEAVE, [p.membership]])).toBe("done");
    expect(await failed(x.id)).toEqual(["ACCOUNT", "INPUTTER", "VERIFIER", "AUTHORIZER"]);
    const refuse = async (what: RegExp) => { expect(await go(reactivateCompany, { id: x.id, version: String(version) })).toMatch(what); expect(await once(admin, [REACTIVATE, [x.id]])).toMatch(/cannot be reactivated yet/); expect(await active(x.id)).toBe(false); };
    await refuse(/cannot be reactivated yet: .*account.*Accountant.*Finance Manager.*Owner/);
    await commit((c) => account(c, x.id)); await refuse(/Accountant.*Finance Manager.*Owner/);
    const a = await newUser(), b = await newUser(), c = await newUser();
    await once(admin, [ADD, [x.id, a]], [GIVE, [x.id, a, "ACCOUNTANT"]]); await refuse(/Finance Manager.*Owner/);
    await once(admin, [ADD, [x.id, b]], [GIVE, [x.id, b, "FINANCE_MANAGER"]], [GIVE, [x.id, b, "OWNER"]]); await refuse(/three different people are needed/);   // the three-person rule is as strict as ever
    await once(admin, [ADD, [x.id, c]], [GIVE, [x.id, c, "OWNER"]]);
    expect([await failed(x.id), await active(x.id)]).toEqual([[], false]);                                                  // complete, and still deactivated
    expect(await go(reactivateCompany, { id: x.id, version: String(version) })).toMatch(/msg=Company reactivated/); version = 3;
    expect([await active(x.id), (await rows(owner, "SELECT activation_version v FROM companies WHERE id = $1", [x.id]))[0].v]).toEqual([true, 3]);
  });
  it("until then nothing is submitted or released, however complete its setup", async () => {
    await scratch(async (c) => {
      const draft = await (async () => { await actAs(c, user.meron); return mk(c, user.meron, { amounts: [50], dues: [day(20)] }); })(), scheduled = await due(c);
      await actAs(c, admin); await c.query(DEACTIVATE, [ASKU]);
      const n = randomUUID(); await c.query("INSERT INTO users (id, email, full_name) VALUES ($1,$2,'Repair')", [n, `${n}@abig.test`]); await member(c, ASKU, n, ["FINANCE_MANAGER"]);
      expect((await rows(c, "SELECT company_setup_failed($1) f", [ASKU]))[0].f).toEqual([]);
      await actAs(c, user.meron);
      expect(await fails(c, "SELECT wf_submit($1)", [draft])).toMatch(NOT_ACTIVE); expect(await fails(c, "SELECT wf_schedule($1,$2::date)", [draft, day(2)])).toMatch(NOT_ACTIVE);
      expect(await fails(c, ...draftOf(ASKU, user.meron))).toMatch(NOT_ACTIVE);
      expect(await release(c)).toBe(0); expect(await stateOf(c, scheduled)).toBe("SCHEDULED");
    });
  });
  it("every change of a member or a role is in the audit trail with who did it, for whom, what, and the company's status", async () => {
    const x = await deactivated(), n = await newUser();
    const mine = async () => (await auditOf(x.id, "MEMBERSHIP_ADDED", "MEMBERSHIP_ENDED", "MEMBERSHIP_RESTORED", "ROLE_GIVEN", "ROLE_TAKEN")).filter((e) => e.metadata.person === n).map((e) => [e.action, e.metadata.role ?? null, e.metadata.company_status, e.actor_id]);
    await once(admin, [ADD, [x.id, n]], [GIVE, [x.id, n, "FINANCE_MANAGER"]]);
    await once(admin, [GIVE, [x.id, n, "OWNER"]]);
    await once(admin, ["DELETE FROM membership_roles mr USING company_memberships m, roles r WHERE m.id = mr.membership_id AND r.id = mr.role_id AND m.user_id = $1 AND r.code = 'OWNER'", [n]]);
    await once(admin, ["UPDATE company_memberships SET revoked_at = now() WHERE user_id = $1", [n]]);
    await once(admin, ["UPDATE company_memberships SET revoked_at = NULL WHERE user_id = $1", [n]]);
    expect((await mine()).sort()).toEqual([["MEMBERSHIP_ADDED", null, "DEACTIVATED", admin], ["MEMBERSHIP_ENDED", null, "DEACTIVATED", admin], ["MEMBERSHIP_RESTORED", null, "DEACTIVATED", admin],
      ["ROLE_GIVEN", "FINANCE_MANAGER", "DEACTIVATED", admin], ["ROLE_GIVEN", "OWNER", "DEACTIVATED", admin], ["ROLE_TAKEN", "OWNER", "DEACTIVATED", admin]].sort());
    // a change that is refused leaves no entry: the audit entry is part of the same transaction
    const y = await activated(); expect(await once(admin, [LEAVE, [y.fm.membership]])).toMatch(/would lose part of its setup/);
    expect((await auditOf(y.id, "MEMBERSHIP_ENDED"))).toEqual([]);
    // and without a signed-in person (a migration, a seed) the actor is System
    const z = await newUser(); await owner.query("BEGIN"); await owner.query("SELECT set_config('app.user_id','',true)"); await owner.query(ADD, [x.id, z]); await owner.query("COMMIT");
    expect((await auditOf(x.id, "MEMBERSHIP_ADDED")).filter((e) => e.metadata.person === z).map((e) => e.actor_id)).toEqual([SYSTEM]);
  });
  it("adding someone at the moment of deactivation or reactivation: one waits for the other, and both stand", async () => {
    const x = await activated();
    expect(await race([admin, DEACTIVATE, [x.id]], [admin, ADD, [x.id, await newUser()]])).toMatchObject({ waited: true, first: "done", second: "done" });
    expect(await active(x.id)).toBe(false);
    expect(await race([admin, LEAVE, [x.fm.membership]], [admin, REACTIVATE, [x.id]])).toMatchObject({ waited: true, first: "done", second: expect.stringMatching(/cannot be reactivated yet: .*Finance Manager/) });
    expect(await active(x.id)).toBe(false);
  });
});

describe("P21: deactivating a person", () => {
  it("someone no company depends on is deactivated and no company with them", async () => {
    const x = await activated(), spare = await commit((c) => person(c, x.id, ["FINANCE_MANAGER"])), nobody = await newUser(), statuses = await rows(owner, "SELECT id, is_active, activation_version FROM companies ORDER BY id");
    for (const id of [nobody, spare.id]) expect(await once(admin, [OFF, [id]])).toBe("done");
    expect([await isOn(nobody), await isOn(spare.id)]).toEqual([false, false]);
    expect(await rows(owner, "SELECT id, is_active, activation_version FROM companies ORDER BY id")).toEqual(statuses);
    expect(await rows(owner, "SELECT 1 FROM notification_outbox WHERE event_type = 'COMPANY_DEACTIVATED'")).toEqual([]);
  });
  it.each([["Inputter", "accountant", "INPUTTER"], ["Verifier", "fm", "VERIFIER"], ["Authorizer", "own", "AUTHORIZER"]] as const)("a company's only %s: the company is deactivated with them, and no other", async (_n, who, code) => {
    const x = await activated(), y = await activated(), others = await rows(owner, "SELECT id, is_active FROM companies WHERE id <> $1 ORDER BY id", [x.id]);
    const kept = await rows(owner, "SELECT m.id, m.revoked_at, m.valid_to, array_agg(mr.role_id) r FROM company_memberships m LEFT JOIN membership_roles mr ON mr.membership_id = m.id WHERE m.company_id = $1 GROUP BY m.id ORDER BY 1", [x.id]);
    expect(await once(admin, [OFF, [x[who].id]])).toBe("done");
    expect([await isOn(x[who].id), await active(x.id), await active(y.id), await failed(x.id)]).toEqual([false, false, true, [code]]);
    expect(await rows(owner, "SELECT id, is_active FROM companies WHERE id <> $1 ORDER BY id", [x.id])).toEqual(others);
    expect(await rows(owner, "SELECT m.id, m.revoked_at, m.valid_to, array_agg(mr.role_id) r FROM company_memberships m LEFT JOIN membership_roles mr ON mr.membership_id = m.id WHERE m.company_id = $1 GROUP BY m.id ORDER BY 1", [x.id])).toEqual(kept);   // memberships and roles are kept
    const e = await auditOf(x.id, "COMPANY_DEACTIVATED");
    expect(e).toHaveLength(1); expect(e[0]).toMatchObject({ actor_id: admin, entity_id: x.id, metadata: { active: [true, false], automatic: true, cause: "PERSON_DEACTIVATED", person: x[who].id, lost: [code] } });
    const p = await rows(owner, "SELECT a.actor_id, a.metadata, a.company_id, (SELECT count(*)::int FROM audit_events b WHERE b.correlation_id = a.correlation_id) n FROM audit_events a WHERE entity_id = $1 AND action = 'USER_DEACTIVATED'", [x[who].id]);
    expect(p).toEqual([{ actor_id: admin, company_id: null, n: 2, metadata: { reason: "Suspected misuse", companies_deactivated: [{ id: x.id, name: x.name, lost: [code] }] } }]);   // the reason, with the person; one correlation id
  });
  it("one of three people, where the two left cannot be three: the company is deactivated although every step still has someone", async () => {
    const x = await activated(); const both = await commit((c) => person(c, x.id, ["FINANCE_MANAGER", "OWNER"]));
    expect(await once(admin, [LEAVE, [x.own.membership]])).toBe("done");                                                    // now: accountant, Finance Manager, and one who is both
    expect(await once(admin, [OFF, [x.fm.id]])).toBe("done");
    expect([await active(x.id), await failed(x.id), await isOn(both.id)]).toEqual([false, ["SEPARATION"], true]);
  });
  it("one person several companies depend on: all of them and only them, each audited and told", async () => {
    const shared = await newUser("Shared Verifier"), x = await activated({ fm: shared }), y = await activated({ fm: shared }), spare = await activated({ fm: shared });
    await commit((c) => person(c, spare.id, ["FINANCE_MANAGER"]));                                                        // a member there too, but not needed
    const impact = await (async () => { const c = await session(admin); try { return (await rows(c, "SELECT company, lost FROM admin_user_deactivation_impact($1)", [shared])); } finally { await c.end(); } })();
    expect(impact.map((i) => i.company)).toEqual([x.name, y.name].sort()); expect(impact[0].lost).toMatch(/Finance Manager/);
    const { setUserActive } = await import("../src/app/admin-actions"); env.actingAs = admin; env.revoked = [];
    const url = await go(setUserActive, { user: shared, active: "0", reason: "Left the group" });
    expect(url).toMatch(/msg=User deactivated and signed out everywhere\. Also deactivated, because they depend on them: /); expect(url).toContain(x.name); expect(url).toContain(y.name); expect(url).not.toContain(spare.name);
    expect(env.revoked).toEqual([shared]);
    expect([await active(x.id), await active(y.id), await active(spare.id)]).toEqual([false, false, true]);
    for (const z of [x, y]) {
      expect(await auditOf(z.id, "COMPANY_DEACTIVATED")).toHaveLength(1);
      const n = await rows(owner, "SELECT id, event_type, request_id, payload FROM notification_outbox WHERE event_type = 'COMPANY_DEACTIVATED' AND payload->>'company_id' = $1", [z.id]);
      expect(n).toHaveLength(1); expect(n[0].payload).toMatchObject({ company_name: z.name, person_name: "Shared Verifier", reason: expect.stringMatching(/Finance Manager/) }); expect(JSON.stringify(n[0].payload)).not.toContain("Left the group");
      const to = (await rows(owner, "SELECT user_id FROM outbox_recipients($1)", [n[0].id])).map((r) => r.user_id).sort();
      expect(to).toEqual([admin, z.accountant.id, z.own.id].sort());                                                        // administrators and the company's people; not the person, not another company's
      const mail = compose(n[0] as never, "https://x.test"); expect(mail.subject).toBe(`${z.name} was deactivated`);
      expect(mail.text).toContain("Person deactivated: Shared Verifier"); expect(mail.text).toContain("nothing was cancelled or changed"); expect(mail.text).toContain("It is not reactivated by itself");
    }
    expect(await rows(owner, "SELECT 1 FROM notification_outbox WHERE event_type = 'COMPANY_DEACTIVATED' AND payload->>'company_id' = $1", [spare.id])).toEqual([]);
  });
  it("is refused to everyone but an administrator, without a reason, for oneself, for the System user and for someone already deactivated", async () => {
    const x = await activated();
    for (const who of [x.own.id, x.fm.id, user.kebede]) { expect(await once(who, [OFF, [x.accountant.id]])).toMatch(/only a system administrator can deactivate a person/); expect(await once(who, ["SELECT admin_reactivate_user($1)", [x.accountant.id]])).toMatch(/only a system administrator/); }
    expect(await once(admin, ["SELECT admin_deactivate_user($1,' x ')", [x.fm.id]])).toMatch(/explain why/); expect(await once(admin, ["SELECT admin_deactivate_user($1,NULL)", [x.fm.id]])).toMatch(/explain why/);
    expect(await once(admin, [OFF, [admin]])).toMatch(/cannot deactivate yourself/); expect(await once(admin, [OFF, [SYSTEM]])).toMatch(/already deactivated/); expect(await once(admin, [OFF, [randomUUID()]])).toMatch(/person not found/);
    const n = await newUser(); await once(admin, [OFF, [n]]); expect(await once(admin, [OFF, [n]])).toMatch(/already deactivated/);
    expect([await isOn(x.accountant.id), await active(x.id)]).toEqual([true, true]);
    const c = await session(x.own.id); try { expect(await rows(c, "SELECT * FROM admin_user_deactivation_impact($1)", [x.fm.id])).toEqual([]); } finally { await c.end(); }
  });
  it("there is no other way round it: the application cannot write the column, and the owner role's own statement does the same", async () => {
    const x = await activated();
    expect(await once(admin, ["UPDATE users SET is_active = false WHERE id = $1", [x.fm.id]])).toMatch(/permission denied/);
    expect(await once(admin, ["SELECT people_status_changed()", []])).toMatch(/permission denied|trigger functions/);
    const grants = await rows(owner, "SELECT r.rolname FROM pg_roles r WHERE r.rolname IN ('abig_app','abig_auth','abig_worker') AND (has_column_privilege(r.rolname,'users','is_active','UPDATE') OR has_table_privilege(r.rolname,'users','DELETE'))"); expect(grants).toEqual([]);
    expect(await once(admin, ["SET CONSTRAINTS ALL IMMEDIATE", []], [OFF, [x.fm.id]])).toBe("done"); expect(await active(x.id)).toBe(false);
    const y = await activated(); await commit(async (c) => { await c.query("SELECT set_config('app.user_id','',true)"); await c.query("UPDATE users SET is_active = false WHERE id = $1", [y.own.id]); });
    expect(await active(y.id)).toBe(false); expect((await auditOf(y.id, "COMPANY_DEACTIVATED"))[0].actor_id).toBe(SYSTEM);
    const z = await activated(), w = await activated(); await commit((c) => c.query("UPDATE users SET is_active = false WHERE id = ANY($1)", [[z.fm.id, w.own.id]]));      // two people in one statement
    expect([await active(z.id), await active(w.id)]).toEqual([false, false]);
  });
  it("what else is in the same transaction is not excused: a membership ended with it is still refused, and nothing is changed", async () => {
    const x = await activated(), bystander = await newUser();
    expect(await once(admin, [LEAVE, [x.fm.membership]], [OFF, [bystander]])).toMatch(/would lose part of its setup/);
    expect([await isOn(bystander), await active(x.id), await failed(x.id)]).toEqual([true, true, []]);
  });
  it("a role switched off is still refused as before: P21 is about a person's account only", async () => {
    const x = await activated(); expect(await once(admin, ["UPDATE roles SET is_active = false WHERE code = 'FINANCE_MANAGER'", []])).toMatch(/would lose part of its setup/); expect(await active(x.id)).toBe(true);
    expect(await once(x.own.id, ["SELECT deactivate_account($1,'COMPANY_DECISION',NULL)", [x.acct]])).toMatch(/would lose part of its setup/); expect(await active(x.id)).toBe(true);
  });
  it("is all or nothing: if the second company's notice cannot be written, the person, both companies and the history are as before", async () => {
    const shared = await newUser("Shared Owner"), x = await activated({ own: shared }), y = await activated({ own: shared });
    await owner.query(`CREATE FUNCTION zz_fail() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN IF NEW.event_type = 'COMPANY_DEACTIVATED' AND (SELECT count(*) FROM notification_outbox WHERE event_type = 'COMPANY_DEACTIVATED' AND payload->>'person_name' = 'Shared Owner') >= 1 THEN RAISE EXCEPTION 'disk full'; END IF; RETURN NEW; END $f$;
      CREATE TRIGGER zz_fail BEFORE INSERT ON notification_outbox FOR EACH ROW EXECUTE FUNCTION zz_fail()`);
    const facts = async () => ({ c: await rows(owner, "SELECT id, is_active, activation_version FROM companies ORDER BY id"), u: await isOn(shared), a: (await rows(owner, "SELECT count(*)::int n FROM audit_events"))[0].n, o: (await rows(owner, "SELECT count(*)::int n FROM notification_outbox"))[0].n });
    const before = await facts();
    try { expect(await once(admin, [OFF, [shared]])).toBe("disk full"); } finally { await owner.query("DROP TRIGGER zz_fail ON notification_outbox; DROP FUNCTION zz_fail()"); }
    expect(await facts()).toEqual(before);
    const { setUserActive } = await import("../src/app/admin-actions"); env.actingAs = x.fm.id; env.revoked = [];
    expect(await go(setUserActive, { user: shared, active: "0", reason: "Not allowed" })).toMatch(/err=Only a system administrator/); expect(env.revoked).toEqual([]);          // a refused one signs nobody out
    expect(await once(admin, [OFF, [shared]])).toBe("done"); expect([await active(x.id), await active(y.id)]).toEqual([false, false]);
  });
  it("requests in every state, balances, approvals and history are untouched; the company then submits and releases nothing", async () => {
    await scratch(async (c) => {
      await actAs(c, user.meron); await c.query("SELECT record_opening_balance($1, 3000000)", [AWASH]);
      const paidOut = (await authorized(c, { amounts: [100] })).id; await actAs(c, user.meron);
      const reserved = await mk(c, user.meron, { amounts: [200] }); await fn(c, "wf_submit", reserved);
      const verified = await mk(c, user.meron, { amounts: [300] }); const v = await fn(c, "wf_submit", verified); await actAs(c, user.dawit); await fn(c, "wf_verify", verified, v);
      await actAs(c, user.meron); const draft = await mk(c, user.meron, { amounts: [400], dues: [day(20)] }); const scheduled = await due(c);
      const TABLES = ["payment_requests", "payment_installments", "approval_events", "request_events", "bank_balance_history", "company_bank_accounts", "company_bank_account_access", "treasury_weeks", "reconciliation_lines", "attachments", "company_memberships", "membership_roles", "notification_outbox"];
      const sums = async () => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, (await rows(c, `SELECT md5(COALESCE(string_agg(x::text, '|' ORDER BY x::text), '')) h FROM ${t} x ${t === "notification_outbox" ? "WHERE event_type <> 'COMPANY_DEACTIVATED'" : ""}`))[0].h])));
      const before = await sums(), audits = await rows(c, "SELECT id FROM audit_events ORDER BY id");
      await actAs(c, admin); expect(await fails(c, DEACTIVATE, [ASKU])).toMatch(/waiting for approval/);                   // an ordinary deactivation is refused while work is open
      expect(await fn(c, "admin_deactivate_user", user.yared, "Left")).toEqual([]);                                         // ASKU has another Owner and another Finance Manager
      const list = await fn(c, "admin_deactivate_user", user.kebede, "Suspected misuse");
      expect(list.map((x: { name: string }) => x.name)).toContain("ASKU PLC"); await c.query("SET CONSTRAINTS ALL IMMEDIATE");
      expect(await sums()).toEqual(before);
      expect((await rows(c, "SELECT id FROM audit_events ORDER BY id")).map((r) => r.id)).toEqual(expect.arrayContaining(audits.map((r) => r.id)));
      expect((await rows(c, "SELECT metadata m FROM audit_events WHERE company_id = $1 AND action = 'COMPANY_DEACTIVATED'", [ASKU]))[0].m).toMatchObject({ scheduled_requests_held: 1, requests_waiting_for_approval: 2, authenticated_not_paid: 1 });
      await actAs(c, user.meron); expect(await fails(c, "SELECT wf_submit($1)", [draft])).toMatch(NOT_ACTIVE);
      expect(await release(c)).toBe(0); expect(await stateOf(c, scheduled)).toBe("SCHEDULED");
      expect([await stateOf(c, paidOut), await stateOf(c, reserved), await stateOf(c, verified)]).toEqual(["AUTHENTICATED", "RESERVED", "VERIFIED"]);
      // Work already under way goes on, as after any deactivation; a replacement then allows reactivation, and the held request goes on.
      await actAs(c, user.dawit); await fn(c, "wf_verify", reserved, (await rows(c, "SELECT version v FROM payment_requests WHERE id = $1", [reserved]))[0].v);
      await actAs(c, admin); expect(await fails(c, REACTIVATE, [ASKU])).toMatch(/cannot be reactivated yet: .*Owner/);
      const n = randomUUID(); await c.query("INSERT INTO users (id, email, full_name) VALUES ($1,$2,'New Owner')", [n, `${n}@abig.test`]); await member(c, ASKU, n, ["OWNER"]);
      await c.query(REACTIVATE, [ASKU]); expect(await release(c)).toBe(1); expect(await stateOf(c, scheduled)).toBe("RESERVED");
    });
  });
  it("after a replacement the company is reactivated explicitly; reactivating the person reactivates no company", async () => {
    const x = await activated(); expect(await once(admin, [OFF, [x.fm.id]])).toBe("done");
    expect(await once(admin, [REACTIVATE, [x.id]])).toMatch(/cannot be reactivated yet: .*Finance Manager/);
    const n = await newUser(); expect(await once(admin, [ADD, [x.id, n]], [GIVE, [x.id, n, "FINANCE_MANAGER"]])).toBe("done"); expect(await active(x.id)).toBe(false);
    expect(await once(admin, [REACTIVATE, [x.id]])).toBe("done"); expect(await active(x.id)).toBe(true);
    const y = await activated(); await once(admin, [OFF, [y.own.id]]);
    const { setUserActive } = await import("../src/app/admin-actions"); env.actingAs = admin;
    expect(await go(setUserActive, { user: y.own.id, active: "1" })).toMatch(/msg=User reactivated/);
    expect([await isOn(y.own.id), await active(y.id), await failed(y.id)]).toEqual([true, false, []]);
    expect((await rows(owner, "SELECT action FROM audit_events WHERE entity_id = $1 AND entity_type = 'USER' ORDER BY occurred_at", [y.own.id])).map((r) => r.action)).toEqual(["USER_DEACTIVATED", "USER_REACTIVATED"]);
  });
  it("a company already short of something is judged by what it loses with the person", async () => {
    // Daily Mart (the seed) has only its Accountant: it is active without a full setup, and loses its Inputter.
    expect(await failed(DAILY)).toEqual(["ACCOUNT", "VERIFIER", "AUTHORIZER"]);
    await scratch(async (c) => {
      const extra = randomUUID(); await c.query("INSERT INTO users (id, email, full_name) VALUES ($1,$2,'Extra')", [extra, `${extra}@abig.test`]); await member(c, DAILY, extra, ["ACCOUNTANT"]); await actAs(c, admin);
      expect(await fn(c, "admin_deactivate_user", extra, "Left")).toEqual([]);                                             // another Accountant is there
      expect((await fn(c, "admin_deactivate_user", user.bereket, "Left")).map((x: { name: string }) => x.name)).toEqual(["Daily Mart"]);
    });
  });

  describe("with something else at the same moment", () => {
    it("a replacement committed while it waited counts: the company is not deactivated needlessly", async () => {
      const x = await activated(), spare = await commit((c) => person(c, x.id, ["ACCOUNTANT"]));
      const r = await race([admin, "INSERT INTO membership_roles (membership_id, role_id) SELECT $1, id FROM roles WHERE code = 'FINANCE_MANAGER'", [spare.membership]], [admin, OFF, [x.fm.id]]);
      expect(r).toMatchObject({ waited: true, first: "done", second: "done" }); expect([await isOn(x.fm.id), await active(x.id), await failed(x.id)]).toEqual([false, true, []]);
      // also a new membership, begun after the deactivating transaction did
      const y = await activated(), n = await newUser(), a = await session(admin);
      await a.query("SELECT 1");                                                                                            // its clock starts here
      expect(await once(admin, [ADD, [y.id, n]], [GIVE, [y.id, n, "FINANCE_MANAGER"]])).toBe("done");
      await a.query(OFF, [y.fm.id]); await a.query("COMMIT"); await a.end(); expect([await active(y.id), await failed(y.id)]).toEqual([true, []]);
    });
    it("ending the last other assignment: whichever is first, the company is never active and short", async () => {
      const x = await activated(), spare = await commit((c) => person(c, x.id, ["FINANCE_MANAGER"]));
      const r = await race([admin, LEAVE, [spare.membership]], [admin, OFF, [x.fm.id]]);
      expect(r).toMatchObject({ waited: true, first: "done", second: "done" }); expect([await active(x.id), await failed(x.id)]).toEqual([false, ["VERIFIER"]]);
      const y = await activated(), s2 = await commit((c) => person(c, y.id, ["FINANCE_MANAGER"]));
      const q = await race([admin, OFF, [y.fm.id]], [admin, LEAVE, [s2.membership]]);
      expect(q).toMatchObject({ waited: true, first: "done" }); expect(q.second).toMatch(/would lose part of its setup/); expect([await active(y.id), await failed(y.id)]).toEqual([true, []]);
    });
    it("two people, each the other's replacement: the second takes the company with them", async () => {
      const x = await activated(), spare = await commit((c) => person(c, x.id, ["OWNER"]));
      expect(await race([admin, OFF, [x.own.id]], [admin, OFF, [spare.id]])).toMatchObject({ waited: true, first: "done", second: "done" });
      expect([await active(x.id), await failed(x.id)]).toEqual([false, ["AUTHORIZER"]]); expect(await auditOf(x.id, "COMPANY_DEACTIVATED")).toHaveLength(1);
    });
    it("activation, reactivation, and an administrator deactivating the company", async () => {
      const x = await inSetup(); expect(await race([admin, ACTIVATE, [x.id]], [admin, OFF, [x.fm.id]])).toMatchObject({ waited: true, first: "done", second: "done" }); expect(await active(x.id)).toBe(false);
      const y = await inSetup(); const r = await race([admin, OFF, [y.fm.id]], [admin, ACTIVATE, [y.id]]); expect(r).toMatchObject({ waited: true, first: "done" }); expect(r.second).toMatch(/cannot be activated yet/);
      const z = await deactivated(); const q = await race([admin, OFF, [z.fm.id]], [admin, REACTIVATE, [z.id]]); expect(q.second).toMatch(/cannot be reactivated yet/); expect(await active(z.id)).toBe(false);
      const w = await activated(); expect(await race([admin, "SELECT admin_deactivate_company($1,1)", [w.id]], [admin, OFF, [w.fm.id]])).toMatchObject({ first: "done", second: "done" }); expect(await auditOf(w.id, "COMPANY_DEACTIVATED")).toHaveLength(1);
      const v = await activated(); const s = await race([admin, OFF, [v.fm.id]], [admin, "SELECT admin_deactivate_company($1,1)", [v.id]]); expect(s.second).toMatch(/status was changed since/); expect(await auditOf(v.id, "COMPANY_DEACTIVATED")).toHaveLength(1);
    });
    it("a role switched off: never both a role off and a company active without it", async () => {
      const role = await commit(async (c) => { seq += 1; const id = (await rows(c, "INSERT INTO roles (code, name) VALUES ($1,$1) RETURNING id", [`R_${seq}`]))[0].id as string; await c.query("INSERT INTO role_permissions (role_id, permission_id) SELECT $1, id FROM permissions WHERE code = 'payment_request:verify'", [id]); return id; });
      const x = await activated(), spare = await commit((c) => person(c, x.id, [])); await commit((c) => c.query("INSERT INTO membership_roles (membership_id, role_id) VALUES ($1,$2)", [spare.membership, role]));
      const r = await race([admin, OFF, [x.fm.id]], [admin, "UPDATE roles SET is_active = false WHERE id = $1", [role]]);
      expect(r).toMatchObject({ waited: true, first: "done" }); expect(r.second).toMatch(/would lose part of its setup/); expect([await active(x.id), await failed(x.id)]).toEqual([true, []]);
      const role2Off = await race([admin, "UPDATE roles SET is_active = false WHERE id = $1", [role]], [admin, OFF, [x.accountant.id]], "ROLLBACK"); expect(role2Off.second).toBe("done"); expect(await active(x.id)).toBe(false);
    });
    it("a submission: it commits first and the company is deactivated after it, or it waits and is refused", async () => {
      const draft = () => commit(async (c) => { await actAs(c, user.meron); return mk(c, user.meron, { amounts: [10], dues: ["2099-01-01"] }); });
      const solo = await commit((c) => person(c, ASKU, ["OWNER"])); const others: string[] = []; await commit(async (c) => { await actAs(c, admin); for (const m of await rows(c, "SELECT m.id FROM company_memberships m JOIN membership_roles mr ON mr.membership_id = m.id JOIN roles r ON r.id = mr.role_id AND r.code = 'OWNER' WHERE m.company_id = $1 AND m.user_id <> $2 AND m.revoked_at IS NULL", [ASKU, solo.id])) { others.push(m.id); await c.query(LEAVE, [m.id]); } });
      const d1 = await draft(), a = await race([user.meron, "SELECT wf_submit($1)", [d1]], [admin, OFF, [solo.id]]);
      expect(a).toMatchObject({ waited: true, first: "done", second: "done" }); expect([await stateOf(owner, d1), await active(ASKU)]).toEqual(["RESERVED", false]);
      const n = await newUser(); await once(admin, [ADD, [ASKU, n]], [GIVE, [ASKU, n, "OWNER"]], [REACTIVATE, [ASKU]]); expect(await active(ASKU)).toBe(true);
      const d2 = await draft(), b = await race([admin, OFF, [n]], [user.meron, "SELECT wf_submit($1)", [d2]]);
      expect(b).toMatchObject({ waited: true, first: "done" }); expect(b.second).toMatch(NOT_ACTIVE); expect(await stateOf(owner, d2)).toBe("DRAFT");
      await once(admin, ["SELECT admin_reactivate_user($1)", [n]], [REACTIVATE, [ASKU]]); expect(await active(ASKU)).toBe(true);
      await commit(async (c) => { await actAs(c, admin); await c.query("UPDATE company_memberships SET revoked_at = NULL WHERE id = ANY($1)", [others]); });      // as the seed has it
    });
    it("many at once: no deadlock, and no company is left active and short", async () => {
      const shared = await newUser(), cs = [await activated({ fm: shared }), await activated({ own: shared }), await activated()];
      const spare = await commit((c) => person(c, cs[2].id, ["FINANCE_MANAGER"])), n = await newUser();
      const out = await Promise.all([once(admin, [OFF, [shared]]), once(admin, [OFF, [cs[2].fm.id]]), once(admin, [LEAVE, [spare.membership]]), once(admin, [ADD, [cs[0].id, n]], [GIVE, [cs[0].id, n, "FINANCE_MANAGER"]]),
        once(admin, [DEACTIVATE, [cs[1].id]]), once(admin, ["UPDATE roles SET is_active = false WHERE code = 'OWNER'", []]), once(cs[2].own.id, ["SELECT deactivate_account($1,'COMPANY_DECISION',NULL)", [cs[2].acct]]), once(admin, [OFF, [cs[2].accountant.id]])]);
      expect(out.filter((o) => /deadlock|lock timeout/.test(o))).toEqual([]);
      for (const x of cs) if (await active(x.id)) expect(await failed(x.id)).toEqual([]);
      expect(await isOn(shared)).toBe(false);
    });
  });
  it("leaves the working table empty", async () => { expect(await rows(owner, "SELECT * FROM company_setup_baseline")).toEqual([]); });
});

describe("P22: who is told of a held scheduled payment", () => {
  const berbero = { company: BERBERO, supplier: "d0000000-0000-4000-8000-000000000002", bank: "e0000000-0000-4000-8000-000000000002", account: CBE };
  const clear = async (c: Client, company: string) => { await c.query("SELECT set_config('app.wf','on',true)"); await c.query("UPDATE payment_requests SET workflow_state = 'CANCELLED' WHERE debtor_company_id = $1 AND workflow_state IN ('RESERVED','VERIFIED')", [company]); await c.query("SELECT set_config('app.wf','off',true)"); };
  const held = async (c: Client, company = ASKU, creator = user.meron, opt: object = {}) => { await clear(c, company); const id = await due(c, creator, opt); await actAs(c, admin); await c.query(DEACTIVATE, [company]); return id; };
  it("its creator, every Verifier and every Finance Manager of the company, and nobody else", async () => {
    await scratch(async (c) => {
      // A Verifier by a role of another name, and one whose membership has ended, one deactivated, and people of other companies.
      const role = (await rows(c, "INSERT INTO roles (code, name) VALUES ('CHECKER','Checker') RETURNING id"))[0].id; await c.query("INSERT INTO role_permissions (role_id, permission_id) SELECT $1, id FROM permissions WHERE code = 'payment_request:verify'", [role]);
      const checker = await person(c, ASKU, []); await c.query("INSERT INTO membership_roles (membership_id, role_id) VALUES ($1,$2)", [checker.membership, role]);
      const left = await person(c, ASKU, ["FINANCE_MANAGER"]); await c.query(LEAVE, [left.membership]); const off = await person(c, ASKU, ["FINANCE_MANAGER"]); await c.query("UPDATE users SET is_active = false WHERE id = $1", [off.id]);
      const id = await held(c); expect(await release(c)).toBe(0);
      const [n] = await blocked(c, id);
      expect(await told(c, n.id)).toEqual([checker.id, "dawit", "meron", "yared"].sort());
      for (const other of ["kebede", "lidya", "abebe", "samuel", "fikru", "nardos", "hana", "selam", "admin", left.id, off.id]) expect(await told(c, n.id)).not.toContain(other);
    });
  });
  it("a Finance Manager is told as Finance Manager, by the responsibility they already have for submissions, even if the role does not verify", async () => {
    await scratch(async (c) => {
      await c.query("DELETE FROM role_permissions WHERE role_id = (SELECT id FROM roles WHERE code = 'FINANCE_MANAGER') AND permission_id = (SELECT id FROM permissions WHERE code = 'payment_request:verify')");
      const id = await held(c); await release(c);
      expect((await rows(c, "SELECT company_permission_users($1,'payment_request:verify')", [ASKU]))).toEqual([]);
      expect(await told(c, (await blocked(c, id))[0].id)).toEqual(["dawit", "meron", "yared"]);
    });
  });
  it("the company that pays decides, not the company that owns the shared account", async () => {
    await scratch(async (c) => {
      const id = await held(c, BERBERO, user.nardos, berbero); expect((await rows(c, "SELECT account_owner_company($1) o", [CBE]))[0].o).toBe(BEES);
      expect(await release(c)).toBe(0); const [n] = await blocked(c, id);
      expect(n.payload).toMatchObject({ company_id: BERBERO, company_name: "Berbero Petrochemical PLC" });
      const to = await told(c, n.id); expect(to).toEqual(["fikru", "nardos"]); for (const bees of ["abebe", "samuel"]) expect(to).not.toContain(bees);
    });
    await scratch(async (c) => {                                                                                             // the owner of the account being inactive holds nothing of an active company
      await clear(c, BERBERO); const id = await due(c, user.nardos, berbero); await actAs(c, admin); await c.query(DEACTIVATE, [BEES]);
      expect(await release(c)).toBe(1); expect(await stateOf(c, id)).toBe("RESERVED"); expect(await blocked(c, id)).toEqual([]);
    });
  });
  it("says which request, company, date and why, and that nothing was executed or debited", async () => {
    await scratch(async (c) => {
      const id = await held(c); await release(c); const [n] = await blocked(c, id); const no = (await rows(c, "SELECT request_no n FROM payment_requests WHERE id = $1", [id]))[0].n as string;
      expect(n).toMatchObject({ request_id: id, payload: { request_no: no, company_name: "ASKU PLC", company_id: ASKU, scheduled_for: today, company_inactive: true, state: "SCHEDULED" } });
      const mail = compose(n as never, "https://x.test"), shown = new Date(today + "T12:00:00Z");
      expect(mail.subject).toBe(`${no} (ASKU PLC) was not submitted on its scheduled date`);
      for (const t of [`Request: ${no}`, "Company: ASKU PLC", "Reason: the company is not active, so this was not submitted", "The payment was not executed: nothing was submitted, reserved or taken from the bank account.", `/requests/${id}`]) expect(mail.text).toContain(t);
      expect(mail.text).toMatch(new RegExp(`Scheduled date: .*${shown.getUTCFullYear()}`));
      expect(mail.text.replace("was not executed", "").replace("nothing was submitted, reserved or taken from the bank account", "")).not.toMatch(/executed|debited|deducted|\bpaid\b|was submitted/i);
      expect(notificationTitle({ event_type: n.event_type, payload: n.payload })).toBe(mail.subject);
      // in the application: one notice for each of the same people, with the company and date, and without the list of recipients
      await c.query("SELECT fan_out_notifications(1000)");
      const bell = await rows(c, "SELECT u.email, n.payload FROM user_notifications n JOIN users u ON u.id = n.user_id WHERE n.event_id = $1 ORDER BY 1", [n.id]);
      expect(bell.map((b) => b.email.replace("@abig.test", ""))).toEqual(["dawit", "meron", "yared"]); expect(bell[0].payload).toMatchObject({ company_name: "ASKU PLC", scheduled_for: today }); expect(bell[0].payload).not.toHaveProperty("recipients");
    });
  });
  it("is made once however often the scheduler runs, by however many workers; the history stays", async () => {
    await scratch(async (c) => {
      const id = await held(c); for (let i = 0; i < 5; i++) await release(c);
      expect(await blocked(c, id)).toHaveLength(1); expect(await rows(c, "SELECT 1 FROM audit_events WHERE entity_id = $1 AND action = 'REQUEST_SCHEDULE_HELD'", [id])).toHaveLength(1);
      await c.query("SELECT fan_out_notifications(1000)"); await c.query("SELECT fan_out_notifications(1000)");
      expect(await rows(c, "SELECT user_id FROM user_notifications WHERE request_id = $1 AND event_type = 'REQUEST_SCHEDULE_BLOCKED'", [id])).toHaveLength(3);
      await actAs(c, admin); await c.query(REACTIVATE, [ASKU]); expect(await release(c)).toBe(1); expect(await blocked(c, id)).toHaveLength(1);         // resuming removes nothing from the record
    });
    const id = await commit((c) => held(c));
    const worker = async () => { const w = new Client({ connectionString: workerUrl }); await w.connect(); try { await w.query("SELECT release_scheduled_requests()"); } finally { await w.end(); } };
    await Promise.all([worker(), worker(), worker()]); await worker();
    expect(await blocked(owner, id)).toHaveLength(1);
    await commit(async (c) => { await actAs(c, admin); await c.query(REACTIVATE, [ASKU]); });
  });
  it("recipients are those of the moment it was held; one who is gone by delivery is left out, and nobody left is not an error", async () => {
    await scratch(async (c) => {
      const id = await held(c); await release(c); const [n] = await blocked(c, id);
      const late = await person(c, ASKU, ["FINANCE_MANAGER"]); expect(await told(c, n.id)).not.toContain(late.id);             // joined afterwards
      await c.query("UPDATE users SET is_active = false WHERE id = $1", [user.dawit]); expect(await told(c, n.id)).toEqual(["meron", "yared"]);
      await c.query("UPDATE users SET is_active = false WHERE id = ANY($1)", [[user.meron, user.yared]]); expect(await told(c, n.id)).toEqual([]);
      await c.query("SELECT fan_out_notifications(1000)"); expect(await rows(c, "SELECT 1 FROM user_notifications WHERE event_id = $1", [n.id])).toEqual([]);
    });
    await scratch(async (c) => {                                                                                             // the creator left before it was due: the others are told
      const id = await held(c); await c.query("UPDATE users SET is_active = false WHERE id = $1", [user.meron]); await release(c);
      expect(await told(c, (await blocked(c, id))[0].id)).toEqual(["dawit", "yared"]); expect(await stateOf(c, id)).toBe("SCHEDULED");
    });
    await scratch(async (c) => {                                                                                             // nobody at all: still held, recorded, with an empty list
      const id = await held(c); await c.query("UPDATE users SET is_active = false WHERE id = ANY($1)", [[user.meron, user.dawit, user.yared]]); await release(c);
      const [n] = await blocked(c, id); expect(n.payload.recipients).toEqual([]); expect(await told(c, n.id)).toEqual([]); expect(await stateOf(c, id)).toBe("SCHEDULED");
    });
  });
  it("other notices keep their own recipients", async () => {
    await scratch(async (c) => {
      const id = await due(c, user.meron, { amounts: [9_000_000] }); await release(c); expect(await stateOf(c, id)).toBe("SCHEDULED");                       // not enough funds: the creator only, as before
      const [n] = await blocked(c, id); expect(n.payload).not.toHaveProperty("recipients"); expect(await told(c, n.id)).toEqual(["meron"]);
    });
  });
});

describe("the migration", () => {
  it("changes no stored row, keeps what the application could do, and stops if it is run again or too early", async () => {
    const { readFileSync } = await import("node:fs"); const { join } = await import("node:path");
    const M = "20261124000100_company_repair_and_person_deactivation", sql = readFileSync(join(__dirname, "../prisma/migrations", M, "migration.sql"), "utf8");
    const d = await setupDb("abig_test_company_repair_old", { before: M, until: PHASE_2 });
    try {
      const tables = (await rows(d.owner, "SELECT tablename t FROM pg_tables WHERE schemaname = 'public' ORDER BY 1")).map((r) => r.t as string);
      const sums = async () => Object.fromEntries(await Promise.all(tables.map(async (t) => [t, (await rows(d.owner, `SELECT md5(COALESCE(string_agg(x::text, '|' ORDER BY x::text), '')) h FROM ${t} x`))[0].h])));
      const before = await sums(); await d.migrateRest(); expect(await sums()).toEqual(before);
      await expect(d.owner.query(sql)).rejects.toThrow(/already there; stopping before anything is changed/);
      expect((await rows(d.owner, "SELECT has_column_privilege('abig_app','company_memberships','revoked_at','UPDATE') a, has_column_privilege('abig_app','company_memberships','user_id','INSERT') b, has_column_privilege('abig_app','company_memberships','valid_to','UPDATE') c, has_column_privilege('abig_app','users','is_system_admin','UPDATE') d"))[0]).toEqual({ a: true, b: true, c: false, d: true });
    } finally { await d.owner.end(); }
    const e = await setupDb("abig_test_company_repair_old", { before: "20261124000000_company_activation_corrections" });
    try { await expect(e.owner.query(sql)).rejects.toThrow(/have not been applied; stopping before anything is changed/); } finally { await e.owner.end(); }
  });
});
