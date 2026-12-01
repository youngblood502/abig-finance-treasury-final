import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";
import { actAs, ADMIN_URL, ASKU, AWASH, BD_ADDIS, BERBERO, enterFigure, fails, fn, integritySql, mk, rows, S_HAWASSA, setupDb, urlFor, user } from "./helpers";
import { protectAccountNumber } from "../src/lib/account-numbers";
import { protectIdNumber } from "../src/lib/payees";
import { loadRequest } from "../src/lib/requests";
import { accountDetail, accountList } from "../src/lib/treasury-screens";
import { loadVoucher } from "../src/lib/voucher";

// What the independent review of Phase 2 proved, and the decisions that followed (docs/PHASE2-INDEPENDENT-REVIEW.md). Each test failed before its correction.
// People as in destinations.test.ts: Meron and Lidya are ASKU Accountants, Dawit its Finance Manager, Kebede its Owner, Yared holds all three roles. Nardos is Berbero's Accountant.
vi.setConfig({ testTimeout: 90_000, hookTimeout: 120_000 });
const DB = "abig_test_destination_defects", root = join(__dirname, "..");
let owner: Client; let as: Awaited<ReturnType<typeof setupDb>>["as"]; let supplier: string, person: string, sBank: string, sCode: string, pBank: string, wallet: string, monday = "";
const txq = (c: Client) => ({ q: async (sql: string, p?: unknown[]) => (await c.query(sql, p as unknown[])).rows }) as any;
async function tx<T>(f: (c: Client) => Promise<T>): Promise<T> { await owner.query("BEGIN"); try { return await f(owner); } finally { await owner.query("ROLLBACK"); } }
const n = (x: string) => protectAccountNumber(x);
const addS = async (c: Client, sup: string, number: string, who = user.meron) => { await actAs(c, who); const x = n(number); return fn(c, "supplier_destination_add", sup, "BANK", "Awash", x.last4, x.enc, null, null, null, null) as Promise<string>; };
const addP = async (c: Client, number: string, who = user.meron) => { await actAs(c, who); const x = n(number); return fn(c, "person_destination_add", person, "BANK", "Awash", x.last4, x.enc, null, null, null, null) as Promise<string>; };
const st = async (c: Client, id: string) => (await rows(c, "SELECT workflow_state::text s, version v, destination_review dr, destination_state(r) ds, first_sent_at IS NOT NULL AS sent, COALESCE(supplier_bank_detail_id, person_payment_detail_id, one_time_payee_id) d FROM payment_requests r WHERE id = $1", [id]))[0];
const step = async (c: Client, who: string, f: string, id: string) => { const v = (await st(c, id)).v; await actAs(c, who); return fn(c, f, id, v); };
const refused = async (c: Client, who: string, f: string, id: string) => { const v = (await st(c, id)).v; await actAs(c, who); return fails(c, `SELECT ${f}($1,$2)`, [id, v]); };
const CHANGE = "SELECT wf_change_destination($1,$2,$3,'The payee gave us a new one',$4::destination_type)";
const change = async (c: Client, id: string, d: string, who = user.meron, t: string | null = null) => { const v = (await st(c, id)).v; await actAs(c, who); await c.query(CHANGE, [id, v, d, t]); };
const tryChange = async (c: Client, id: string, d: string, who = user.meron) => { const v = (await st(c, id)).v; await actAs(c, who); return fails(c, CHANGE, [id, v, d, null]); };
interface Ot { phone?: string | null; bank?: string | null; number?: string | null; mobile?: string | null; code?: string | null }
const args = (o: Ot) => { const x = o.number ? n(o.number) : null; return ["Tesfaye Girma", o.phone ?? null, o.bank ?? null, x?.last4 ?? null, x?.enc ?? null, "BUSINESS", null, null, o.mobile ?? null, o.code ?? null]; };
const CORRECT = "SELECT one_time_payee_correct($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) AS id";
const correct = async (c: Client, id: string, o: Ot, who = user.meron) => { const v = (await st(c, id)).v; await actAs(c, who); return (await rows(c, CORRECT, [id, v, ...args(o), "The payee sent the right one"]))[0].id as string; };
const revise = async (c: Client, id: string, o: Ot, who = user.meron) => { await actAs(c, who); return (await rows(c, "SELECT one_time_payee_revise($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) AS id", [id, ...args(o)]))[0].id as string; };
type Payee = "SUPPLIER" | "PERSON" | "ONE_TIME"; type State = "DRAFT" | "RESERVED" | "VERIFIED" | "AUTHENTICATED";
const request = async (c: Client, payee: Payee, state: State, to?: string, method?: string) => {
  await actAs(c, user.meron); let id: string;
  if (payee === "ONE_TIME") {
    const p = (await rows(c, "SELECT one_time_payee_create($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) AS id", [ASKU, ...args({ bank: "CBE", number: "100022334455" })]))[0].id;
    id = (await rows(c, "INSERT INTO payment_requests (debtor_company_id, payee_type, one_time_payee_id, debit_account_id, created_by, total_amount, payment_method, destination_type) VALUES ($1,'ONE_TIME',$2,$3,$4,1000,'TRANSFER','BANK_ACCOUNT') RETURNING id", [ASKU, p, AWASH, user.meron]))[0].id;
    await c.query("INSERT INTO payment_installments (request_id, seq, due_date, amount) VALUES ($1,1,'2027-12-31',1000)", [id]);
  } else id = await mk(c, user.meron, { amounts: [1000], dues: ["2027-12-31"], account: AWASH, method, ...(payee === "SUPPLIER" ? { supplier, bank: to ?? sBank } : { person, detail: to ?? pBank }) });
  if (state === "DRAFT") return id; await fn(c, "wf_submit", id); if (state === "RESERVED") return id; await step(c, user.dawit, "wf_verify", id); if (state === "VERIFIED") return id; await step(c, user.kebede, "wf_authorize", id); return id;
};
const back = async (c: Client, id: string) => { const v = (await st(c, id)).v; await actAs(c, user.dawit); await fn(c, "wf_return", id, v, "Please correct it"); };
let seq = 0;
const renew = async (c: Client, payee: Payee, id: string, who = user.meron) => { seq += 1; const x = `60010000${1000 + seq}`; return payee === "SUPPLIER" ? addS(c, supplier, x, who) : payee === "PERSON" ? addP(c, x, who) : correct(c, id, { bank: "Dashen", number: x }, who); };
const PAYEES: [string, Payee][] = [["a supplier", "SUPPLIER"], ["a person", "PERSON"], ["a one-time payee", "ONE_TIME"]];
const day = (o: number) => { const d = new Date(monday + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + o); return d.toISOString().slice(0, 10); };
const balance = async (c: Client) => Number((await rows(c, "SELECT current_balance b FROM company_bank_accounts WHERE id = $1", [AWASH]))[0].b);
/** The week's reconciliation, opened on the statement. */
const week = async (c: Client) => { await c.query(`CREATE OR REPLACE FUNCTION treasury_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $f$ SELECT '${day(0)}T08:30:00+03:00'::timestamptz $f$`); await actAs(c, user.meron); const b = await balance(c); await c.query("SELECT * FROM record_opening_balance($1,$2,$3)", [AWASH, b + 1000, []]); return await fn(c, "start_reconciliation", AWASH, day(0), b, 0) as string; };

beforeAll(async () => {
  const d = await setupDb(DB); owner = d.owner; as = d.as; monday = (await rows(owner, "SELECT week_monday(addis_day(clock_timestamp()))::text AS d"))[0].d; await owner.query("BEGIN");
  await actAs(owner, user.kebede); wallet = await fn(owner, "register_wallet_account", ASKU, "ASKU Telebirr", "0911 000 111", "700700", 0) as string; await actAs(owner, user.meron); await enterFigure(owner, wallet, 500000);
  supplier = (await rows(owner, "INSERT INTO suppliers (legal_name, created_by) VALUES ('Defects PLC',$1) RETURNING id", [user.meron]))[0].id; await owner.query("INSERT INTO company_suppliers (company_id, supplier_id, created_by) VALUES ($1,$2,$3)", [ASKU, supplier, user.meron]);
  sBank = await addS(owner, supplier, "100011112222"); sCode = await fn(owner, "supplier_destination_add", supplier, "TELEBIRR_SHORT_CODE", null, null, null, null, null, "889900", null) as string;
  const i = protectIdNumber("ET-1234 5678", ASKU); person = (await rows(owner, "SELECT person_payee_create($1,'Almaz Bekele','0911234567',$2,$3,$4,'TRANSFER') AS id", [ASKU, i.enc, i.last4, i.hash]))[0].id; pBank = await addP(owner, "100033334444"); await owner.query("COMMIT");
});
afterAll(async () => { await owner?.end(); });

// ---------- A and B ----------
const dir = join(root, "prisma/migrations"), ALL = readdirSync(dir).filter((x) => !x.endsWith(".toml")).sort(), FIRST = "20261125000000_destination_structure", P2 = ALL.filter((m) => m >= FIRST);
const sqlOf = (m: string) => readFileSync(join(dir, m, "migration.sql"), "utf8"), sha = (s: string) => createHash("sha256").update(s).digest("hex");
const admin = async (q: string) => { const c = new Client({ connectionString: ADMIN_URL }); await c.connect(); try { await c.query(q); } finally { await c.end(); } };
const open = async (db: string) => { const c = new Client({ connectionString: urlFor(db) }); await c.connect(); return c; };
const env = (db: string) => ({ PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, MIGRATION_DATABASE_URL: urlFor(db) }) as unknown as NodeJS.ProcessEnv;
const run = (db: string, ...a: string[]) => { const r = spawnSync(process.execPath, [join(root, "ops/migrate.mjs"), ...a], { env: env(db), encoding: "utf8" }); return { status: r.status, out: r.stdout + r.stderr }; };
describe("the release gate", () => {
  const OLD = "abig_test_defects_old"; let k = 0; const made: string[] = [];
  beforeAll(async () => {
    const d = await setupDb(OLD, { before: FIRST }); await d.owner.query("CREATE TABLE schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())");
    for (const m of ALL.filter((x) => x < FIRST)) await d.owner.query("INSERT INTO schema_migrations (name, checksum) VALUES ($1,$2)", [m, sha(sqlOf(m))]);
    await d.owner.query("SELECT set_config('app.user_id', $1, false)", [user.dawit]); await d.owner.query("UPDATE supplier_bank_details SET status = 'VERIFIED' WHERE id = $1", [BD_ADDIS]); await d.owner.end();
  });
  afterAll(async () => { for (const d of made) await admin(`DROP DATABASE IF EXISTS ${d} WITH (FORCE)`).catch(() => {}); });
  const copy = async () => { const db = `abig_test_defects_g${++k}`; await admin(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`); await admin(`CREATE DATABASE ${db} TEMPLATE ${OLD}`); made.push(db); return db; };
  const acting = (c: Client, who: string) => c.query("SELECT set_config('app.user_id', $1, false)", [who]);
  const pending = async (c: Client, s: string, number: string) => { await acting(c, user.meron); const x = n(number); return fn(c, "supplier_bank_detail_add", s, "Awash", x.last4, x.enc) as Promise<string>; };
  const sup = async (c: Client, name: string) => { await acting(c, user.meron); return (await rows(c, "INSERT INTO suppliers (legal_name, created_by) VALUES ($1,$2) RETURNING id", [name, user.meron]))[0].id as string; };
  const verify = async (c: Client, d: string) => { await acting(c, user.dawit); await c.query("UPDATE supplier_bank_details SET status = 'VERIFIED' WHERE id = $1", [d]); };
  const unverifiedCurrent = async (c: Client) => (await rows(c, "SELECT 1 FROM information_schema.columns WHERE column_name = 'is_current' AND table_name = 'supplier_bank_details'")).length === 0 ? 0
    : (await rows(c, "SELECT (SELECT count(*)::int FROM supplier_bank_details WHERE is_current AND status IN ('PENDING','REJECTED')) + (SELECT count(*)::int FROM person_payment_details WHERE is_current AND status IN ('PENDING','REJECTED')) AS n"))[0].n;
  it.each(["supplier", "person"])("A: a %s's details being saved by the earlier application while the migrations start do not become current: nothing is applied", async (who) => {
    const db = await copy(), c = await open(db), s = await sup(c, "Race PLC"); await verify(c, await pending(c, s, "300000000001"));
    await acting(c, user.meron); const i = protectIdNumber("AB-1234567", ASKU), p = (await rows(c, "SELECT person_payee_create($1,'Race Person','0911000333',$2,$3,$4,'TRANSFER') AS id", [ASKU, i.enc, i.last4, i.hash]))[0].id;
    for (const upTo of [0, 2]) {   // before any of them; and, as with a release that stopped half-way, before the third
      const b = await open(db); for (const m of P2.slice(0, upTo)) if (!(await rows(c, "SELECT 1 FROM schema_migrations WHERE name = $1", [m])).length) { await c.query("BEGIN"); await c.query(sqlOf(m)); await c.query("INSERT INTO schema_migrations (name, checksum) VALUES ($1,$2)", [m, sha(sqlOf(m))]); await c.query("COMMIT"); }
      await b.query("BEGIN"); if (who === "supplier") await pending(b, s, `30000000000${2 + upTo}`); else { await acting(b, user.meron); await fn(b, "person_detail_add", p, upTo ? "TELEBIRR" : "BANK", ...(upTo ? [null, null, "0911000444"] : ["CBE", "1111", null])); }
      const child = spawn(process.execPath, [join(root, "ops/migrate.mjs")], { env: env(db) }); let out = ""; child.stdout.on("data", (x) => (out += x)); child.stderr.on("data", (x) => (out += x)); const done = new Promise<number | null>((ok) => child.on("close", ok));
      const t = Date.now(); while (Date.now() - t < 15_000 && !(await rows(c, "SELECT 1 FROM pg_stat_activity WHERE datname = $1 AND wait_event_type = 'Lock'", [db])).length) await new Promise((r) => setTimeout(r, 100));
      await b.query("COMMIT"); await b.end(); expect({ code: await done, gate: /never verified or were rejected/.test(out) }).toEqual({ code: 1, gate: true });
      expect(await unverifiedCurrent(c)).toBe(0); expect(await rows(c, "SELECT 1 FROM schema_migrations WHERE name = $1", [P2[2]])).toEqual([]);
      if (who === "supplier") { await verify(c, (await rows(c, "SELECT id FROM supplier_bank_details WHERE supplier_id = $1 ORDER BY version DESC LIMIT 1", [s]))[0].id); } else { const d = (await rows(c, "SELECT id FROM person_payment_details WHERE person_id = $1 AND status = 'PENDING'", [p]))[0].id; await acting(c, user.dawit); await fn(c, "person_detail_decide", d, true, null); }
    }
    expect(run(db).status).toBe(0); await c.end();
  });
  it("A: the database itself never holds such details as current, whoever writes them", async () => {
    for (const [t, sets] of [["supplier_bank_details", "status = 'PENDING'"], ["supplier_bank_details", "status = 'REJECTED', rejection_reason = 'x'"], ["person_payment_details", "status = 'PENDING'"], ["person_payment_details", "status = 'REJECTED', rejection_reason = 'x'"]])
      await tx(async (c) => { await c.query(`ALTER TABLE ${t} DISABLE TRIGGER USER`); expect(await fails(c, `UPDATE ${t} SET ${sets} WHERE is_current`)).toMatch(/current_verified_chk/); await c.query(`UPDATE ${t} SET status = 'VERIFIED' WHERE is_current`); });
  });
  it("B: run by hand with psql, errors ignored or not, in one transaction or not: no such details become current", async () => {
    const psql = existsSync("C:/Program Files/PostgreSQL/18/bin/psql.exe") ? "C:/Program Files/PostgreSQL/18/bin/psql.exe" : "psql";
    for (const a of [[], ["-v", "ON_ERROR_STOP=1"], ["-1"], ["-1", "-v", "ON_ERROR_STOP=1"]]) {
      const db = await copy(), c = await open(db), s = await sup(c, "By hand PLC"); await verify(c, await pending(c, s, "300000000001")); await pending(c, s, "300000000002");
      for (const m of P2) spawnSync(psql, [urlFor(db), "-X", "-q", ...a, "-f", join(dir, m, "migration.sql")], { encoding: "utf8" });
      expect({ a, n: await unverifiedCurrent(c) }).toEqual({ a, n: 0 }); await c.end();
    }
  });
  it("the five are applied together: a failure in the last leaves none, and the earlier application goes on", async () => {
    const db = await copy(), c = await open(db); await c.query("CREATE FUNCTION payment_stopped(uuid) RETURNS text LANGUAGE sql AS 'SELECT NULL::text'"); const r = run(db); expect(r.status).toBe(1); expect(r.out).toContain(`applying ${P2[4]} ... FAILED`);
    expect(await rows(c, "SELECT 1 FROM schema_migrations WHERE name >= $1", [FIRST])).toEqual([]); expect(await rows(c, "SELECT 1 FROM pg_type WHERE typname = 'destination_type'")).toEqual([]); expect(await rows(c, "SELECT 1 FROM pg_proc WHERE proname = 'person_detail_decide'")).toHaveLength(1);
    await c.query("DROP FUNCTION payment_stopped(uuid)"); expect(run(db)).toMatchObject({ status: 0 }); await c.end();
  });
  it("an unknown word is refused; --baseline is refused on a database that is not built to the last migration, or already has a record", async () => {
    const db = await copy(), c = await open(db); for (const w of ["--force", "--dry-run", "baseline"]) { const r = run(db, w); expect({ w, s: r.status, m: /unknown option/i.test(r.out) }).toEqual({ w, s: 2, m: true }); }
    expect(await rows(c, "SELECT 1 FROM schema_migrations WHERE name >= $1", [FIRST])).toEqual([]);
    let r = run(db, "--baseline"); expect(r.status).toBe(1); await c.query("DELETE FROM schema_migrations"); r = run(db, "--baseline"); expect(r.status).toBe(1); expect(r.out).toMatch(/not built/i); expect(await rows(c, "SELECT 1 FROM schema_migrations")).toEqual([]); await c.end();
    const full = await copy(), f = await open(full); expect(run(full)).toMatchObject({ status: 0 }); await f.query("DELETE FROM schema_migrations"); expect(run(full, "--baseline")).toMatchObject({ status: 0 }); expect((await rows(f, "SELECT count(*)::int n FROM schema_migrations"))[0].n).toBe(ALL.length); await f.end();
  });
  it("the preflight names every other reason the migrations would stop, and the runner asks for those too before anything is applied", async () => {
    const db = await copy(), c = await open(db); await acting(c, user.kebede); const w = await fn(c, "register_wallet_account", ASKU, "W", "0911 000 111", 0) as string; await acting(c, user.meron);
    const p = (await rows(c, "SELECT one_time_payee_create($1,'Old Entry','011 551 2345',NULL,NULL,NULL) AS id", [ASKU]))[0].id, r = (await rows(c, "INSERT INTO payment_requests (debtor_company_id, payee_type, one_time_payee_id, debit_account_id, created_by, total_amount, payment_method) VALUES ($1,'ONE_TIME',$2,$3,$4,50,'TELEBIRR') RETURNING id", [ASKU, p, w, user.meron]))[0].id;
    await c.query("ALTER TABLE payment_requests DISABLE TRIGGER USER"); await c.query("UPDATE payment_requests SET workflow_state = 'SCHEDULED', scheduled_for = now()::date WHERE id = $1", [r]); await c.query("ALTER TABLE payment_requests ENABLE TRIGGER USER");
    const x = run(db); expect(x.status).toBe(1); expect(x.out).toMatch(/Nothing was applied/); expect(x.out).toContain(r); expect(await rows(c, "SELECT 1 FROM schema_migrations WHERE name >= $1", [FIRST])).toEqual([]); await c.end();
  });
  it("details that were deactivated before the release can be reactivated if nothing newer was entered; not over newer ones, and never unverified ones", async () => {
    const db = await copy(), c = await open(db), make = async (name: string) => { const s = await sup(c, name); await c.query("INSERT INTO company_suppliers (company_id, supplier_id, created_by) VALUES ($1,$2,$3)", [ASKU, s, user.meron]); return s; }, off = async (d: string) => { await acting(c, user.dawit); await fn(c, "supplier_bank_detail_deactivate", d, "Closed"); };
    const a = await make("Off PLC"), a1 = await pending(c, a, "300000000001"); await verify(c, a1); await off(a1); const b = await make("Newer PLC"), b1 = await pending(c, b, "300000000002"); await verify(c, b1); await off(b1); const b2 = await pending(c, b, "300000000003"); await verify(c, b2); const u = await make("Unverified PLC"), u1 = await pending(c, u, "300000000004"); await off(u1);
    expect(run(db)).toMatchObject({ status: 0 }); await acting(c, user.dawit); const re = "SELECT supplier_bank_detail_reactivate($1,'The bank reopened it')"; await c.query("BEGIN"); expect(await fails(c, re, [b1])).toMatch(/newer details/); expect(await fails(c, re, [u1])).toMatch(/never verified/); await c.query("COMMIT");
    await c.query(re, [a1]); expect((await rows(c, "SELECT is_active, is_current FROM supplier_bank_details WHERE id = $1", [a1]))[0]).toEqual({ is_active: true, is_current: true }); await c.end();
  });
  it("the migrations give up rather than wait for ever", async () => {
    const db = await copy(), c = await open(db); await c.query("BEGIN"); await c.query("SELECT 1 FROM supplier_bank_details LIMIT 1"); const t = Date.now(), r = await new Promise<{ code: number | null; out: string }>((ok) => { const p = spawn(process.execPath, [join(root, "ops/migrate.mjs")], { env: { ...env(db), MIGRATION_LOCK_TIMEOUT: "2s" } }); let out = ""; p.stdout.on("data", (x) => (out += x)); p.stderr.on("data", (x) => (out += x)); p.on("close", (code) => ok({ code, out })); setTimeout(() => p.kill(), 40_000); });
    expect(r.code).toBe(1); expect(r.out).toMatch(/lock timeout/); expect(Date.now() - t).toBeLessThan(35_000); await c.query("ROLLBACK"); expect(await rows(c, "SELECT 1 FROM schema_migrations WHERE name >= $1", [FIRST])).toEqual([]); await c.end();
  });
});

// ---------- C ----------
describe("C: a payment found on the bank statement was sent: its destination never changes", () => {
  const WAS = /was recorded or ticked as sent before|already sent/;
  it.each(PAYEES)("%s: while matched, after the match is removed, and after the reconciliation is returned", async (_n, p) => {
    await tx(async (c) => {
      const id = await request(c, p, "AUTHENTICATED"), w = await week(c), line = await fn(c, "match_payment", w, id, day(6), "FT-STATEMENT") as string; expect((await st(c, id)).sent).toBe(true);
      const tryAll = async () => { if (p === "ONE_TIME") { const v = (await st(c, id)).v; await actAs(c, user.lidya); expect(await fails(c, CORRECT, [id, v, ...args({ bank: "Dashen", number: "999988887777" }), "Right one"])).toMatch(WAS); } else { const d = await renew(c, p, id); expect(await tryChange(c, id, d, user.lidya)).toMatch(WAS); expect(await tryChange(c, id, d, user.admin)).toMatch(WAS); } };
      await tryAll(); await actAs(c, user.meron); await fn(c, "remove_reconciliation_line", line, "Wrong one"); await tryAll(); expect((await st(c, id)).sent).toBe(true);
    });
  });
  it("structurally: no statement and no function moves a payment that was sent, not even the owner's with the workflow's settings; what was never sent still moves", async () => {
    await tx(async (c) => {
      const id = await request(c, "SUPPLIER", "AUTHENTICATED"); await actAs(c, user.meron); await fn(c, "record_execution", id, null, "FT1"); await fn(c, "record_execution", id, null, null); await c.query("SELECT set_config('app.wf', 'on', true), set_config('app.paid', 'on', true), set_config('app.sent', 'on', true)");
      for (const set of [`supplier_bank_detail_id = '${sCode}'`, "supplier_bank_detail_id = NULL", `supplier_id = '${S_HAWASSA}'`, "payment_method = 'CHEQUE'", "destination_type = 'TELEBIRR_SHORT_CODE'", `one_time_payee_id = gen_random_uuid()`, "payee_type = 'PERSON'"]) expect({ set, why: await fails(c, `UPDATE payment_requests SET ${set} WHERE id = $1`, [id]) }).toEqual({ set, why: expect.stringMatching(/was sent|recorded or ticked as sent/) });
      await c.query("UPDATE payment_requests SET first_sent_at = NULL WHERE id = $1", [id]); expect((await st(c, id)).sent).toBe(true);
      const free = await request(c, "SUPPLIER", "RESERVED"); await change(c, free, sCode); expect((await st(c, free)).d).toBe(sCode);
    });
  });
  it("a line that is not a payment found on the statement sends nothing", async () => {
    await tx(async (c) => { const id = await request(c, "SUPPLIER", "AUTHENTICATED"), w = await week(c); await actAs(c, user.meron); await fn(c, "add_reconciliation_line", w, "BANK_CHARGE", 10, "Fee", day(6), null, false); expect((await st(c, id)).sent).toBe(false); });
  });
});

// ---------- D and E ----------
describe("D: DM12 and a one-time payee's draft", () => {
  it("what a draft's edit carries over still has the one who entered it, and the one who chose it", async () => {
    await tx(async (c) => {
      const id = await request(c, "ONE_TIME", "RESERVED"), n1 = await correct(c, id, { bank: "Dashen", number: "999988887777" }, user.yared); await change(c, id, n1, user.meron); await back(c, id); const n2 = await revise(c, id, { bank: "Dashen", phone: "0911 222 333" });
      expect((await rows(c, "SELECT a.account_number_enc = b.account_number_enc AS same FROM one_time_payees a, one_time_payees b WHERE a.id = $1 AND b.id = $2", [n1, n2]))[0].same).toBe(true); await actAs(c, user.meron); await fn(c, "wf_submit", id);
      expect(await refused(c, user.yared, "wf_verify", id)).toMatch(/you entered/); await actAs(c, user.yared); expect(await rows(c, "SELECT 1 FROM app_actionable_requests() WHERE request_id = $1", [id])).toEqual([]); await step(c, user.dawit, "wf_verify", id); expect(await refused(c, user.yared, "wf_authorize", id)).toMatch(/you entered/); await step(c, user.kebede, "wf_authorize", id);
    });
    await tx(async (c) => {
      const id = await request(c, "ONE_TIME", "RESERVED"), n1 = await correct(c, id, { bank: "Dashen", number: "999988887777" }, user.meron); await change(c, id, n1, user.yared); const n2 = await correct(c, id, { bank: "Dashen", phone: "0911 222 444" }, user.meron); await change(c, id, n2, user.meron); await back(c, id); await revise(c, id, { bank: "Dashen", phone: "0911 222 333" }); await revise(c, id, { bank: "Dashen", mobile: "0911 222 335" }); await actAs(c, user.meron); await fn(c, "wf_submit", id);
      expect(await refused(c, user.yared, "wf_verify", id)).toMatch(/you chose|you entered/); await step(c, user.dawit, "wf_verify", id);
    });
  });
});
describe("E: DM12 and a recurring payment's destination, set by several people", () => {
  const SAVE = "SELECT recurring_template_save($1,$2,'Rent','SUPPLIER',$3,$4,$5,$6,false,'MONTHLY',addis_day(treasury_now()),NULL,0,'NORMAL',NULL,$7::destination_type, CASE WHEN $7::destination_type = 'BANK_ACCOUNT' AND $5 IN ('TRANSFER','TELEBIRR') THEN (SELECT account_id FROM supplier_bank_details WHERE supplier_id = $3 AND kind = 'BANK' AND is_current AND is_active ORDER BY version LIMIT 1) END) AS id";   // Phase 4: a bank transfer names the payee's bank account, chosen explicitly
  const save = async (c: Client, id: string | null, who: string, type: string | null, o: { amount?: number; payee?: string } = {}) => { await actAs(c, who); return (await rows(c, SAVE, [id, ASKU, o.payee ?? supplier, AWASH, "TRANSFER", o.amount ?? 100, type]))[0].id as string; };
  const draft = async (c: Client, t: string) => { await c.query("SELECT generate_recurring_requests()"); const id = (await rows(c, "SELECT id FROM payment_requests WHERE recurring_template_id = $1", [t]))[0].id as string; await actAs(c, user.meron); await fn(c, "wf_submit", id); return id; };
  it("everybody who ever set the destination it has now; not whoever set another one, or only an amount", async () => {
    await tx(async (c) => { const t = await save(c, null, user.meron, "BANK_ACCOUNT"); await save(c, t, user.yared, "TELEBIRR_SHORT_CODE"); await save(c, t, user.meron, "BANK_ACCOUNT"); await save(c, t, user.meron, "TELEBIRR_SHORT_CODE"); const id = await draft(c, t); expect(await refused(c, user.yared, "wf_verify", id)).toMatch(/you chose where this payment goes/); await step(c, user.dawit, "wf_verify", id); });
    await tx(async (c) => { const t = await save(c, null, user.meron, "BANK_ACCOUNT"); await save(c, t, user.yared, "TELEBIRR_SHORT_CODE"); await save(c, t, user.meron, "BANK_ACCOUNT"); await save(c, t, user.yared, "BANK_ACCOUNT", { amount: 120 }); await step(c, user.yared, "wf_verify", await draft(c, t)); });
  });
  it("the record of who set it is kept for good and out of the application's reach", async () => {
    await tx(async (c) => { const t = await save(c, null, user.meron, "BANK_ACCOUNT"); for (const q of ["DELETE FROM recurring_destination_history WHERE template_id = $1", "UPDATE recurring_destination_history SET set_by = NULL WHERE template_id = $1"]) expect(await fails(c, q, [t])).not.toBe(""); expect(await rows(c, "SELECT set_by FROM recurring_destination_history WHERE template_id = $1", [t])).toEqual([{ set_by: user.meron }]); });
    await as(user.meron, async (c) => { for (const q of ["SELECT * FROM recurring_destination_history", "INSERT INTO recurring_destination_history DEFAULT VALUES"]) expect(await fails(c, q)).toMatch(/permission denied/); });
  });
});

// ---------- The tick ----------
describe("ticking a payment whose destination changed since the page was opened, or that is held", () => {
  const shown = async (c: Client) => rows(c, "SELECT id, version FROM payment_requests WHERE debit_account_id = $1 AND workflow_state = 'AUTHENTICATED' AND bank_processed_at IS NULL", [AWASH]);
  const CHECK = "SELECT record_balance_check($1,$2,$3::uuid[],$4::uuid[],$5::int[],$6)";
  it("a page opened before the change is refused, also when the change commits while the check waits", async () => {
    await owner.query("BEGIN"); const id = await request(owner, "SUPPLIER", "AUTHENTICATED"); await owner.query("COMMIT"); const a = await open(DB), b = await open(DB);
    try {
      const s = await shown(owner), d = await (async () => { await owner.query("BEGIN"); const x = await addS(owner, supplier, "500099990001"); await owner.query("COMMIT"); return x; })(), v = (await st(owner, id)).v; await owner.query("BEGIN"); await actAs(owner, user.meron); await enterFigure(owner, AWASH, await balance(owner)); await owner.query("COMMIT");
      for (const [c, who] of [[a, user.lidya], [b, user.meron]] as const) await c.query("SELECT set_config('app.user_id', $1, false)", [who]);
      const p = [AWASH, await balance(owner), [id], s.map((x) => x.id), s.map((x) => x.version), "The bank paid it"]; await a.query("BEGIN"); await a.query(CHANGE, [id, v, d, null]); const y = b.query(CHECK, p).then(() => "accepted", (e) => String(e.message)); await new Promise((r) => setTimeout(r, 600)); await a.query("COMMIT");
      expect(await y).toMatch(/changed since this page was opened/); expect(await b.query(CHECK, p).then(() => "accepted", (e) => String(e.message))).toMatch(/changed since this page was opened/); expect((await st(owner, id)).sent).toBe(false);
    } finally { await a.end(); await b.end(); sBank = (await rows(owner, "SELECT id FROM supplier_bank_details WHERE supplier_id = $1 AND kind = 'BANK' AND is_current", [supplier]))[0].id; }
  });
  it("a held, outdated or deactivated one is ticked only with a reason, which is audited; others need none; the voucher says it was ticked while held", async () => {
    await tx(async (c) => {
      const held = await request(c, "SUPPLIER", "AUTHENTICATED"), d = await renew(c, "SUPPLIER", held); await change(c, held, d, user.lidya); const out = await request(c, "SUPPLIER", "AUTHENTICATED", sCode); await actAs(c, user.meron); await fn(c, "supplier_destination_add", supplier, "TELEBIRR_SHORT_CODE", null, null, null, null, null, "889901", null); const plain = await request(c, "PERSON", "AUTHENTICATED"); await actAs(c, user.meron); await enterFigure(c, AWASH, await balance(c));
      const check = async (ids: string[], why: string | null) => { const s = await shown(c); await actAs(c, user.meron); return [AWASH, await balance(c), ids, s.map((x) => x.id), s.map((x) => x.version), why]; };
      for (const x of [held, out]) for (const why of [null, " ", "ab"]) expect(await fails(c, CHECK, await check([x], why))).toMatch(/say why/); await c.query(CHECK, await check([plain], null)); await c.query(CHECK, await check([held, out], "The statement shows it"));
      expect((await rows(c, "SELECT entity_id, metadata->>'reason' r FROM audit_events WHERE action = 'STOPPED_PAYMENT_TICKED' ORDER BY 1")).map((r) => [r.entity_id, r.r])).toEqual([held, out].sort().map((x) => [x, "The statement shows it"]));
      for (const x of [held, out]) { await actAs(c, user.meron); expect((await loadVoucher(txq(c), x))!.notice).toMatch(/was held|no longer the payee's current/); }
      await step(c, user.yared, "wf_reverify_destination", held); await step(c, user.kebede, "wf_reauthorize_destination", held); await actAs(c, user.meron); expect((await loadVoucher(txq(c), held))!.notice).toMatch(/recorded as processed by the bank while it was held/); expect((await loadVoucher(txq(c), plain))!.notice).toBeNull();
    });
  });
  it("the page has the versions, also of another company's payments for whoever records the account's checks", async () => {
    await tx(async (c) => { const id = await request(c, "SUPPLIER", "AUTHENTICATED"); await actAs(c, user.meron); const p = (await accountDetail(txq(c), AWASH))!.payments as any[]; expect(p.find((x) => x.id === id).version).toBe((await st(c, id)).v); });
  });
});

// ---------- Decisions 4, 5, 7; masks; kinds ----------
describe("decisions of 26 November 2026", () => {
  it("4: whoever reactivated the details neither verifies nor authorizes a payment to them", async () => {
    await tx(async (c) => {
      const id = await request(c, "SUPPLIER", "RESERVED"); await actAs(c, user.yared); await fn(c, "supplier_bank_detail_deactivate", sBank, "Closed"); await actAs(c, user.yared); await fn(c, "supplier_bank_detail_reactivate", sBank, "Open again");
      expect(await refused(c, user.yared, "wf_verify", id)).toMatch(/you chose where this payment goes|you reactivated/); await actAs(c, user.yared); expect(await rows(c, "SELECT 1 FROM app_actionable_requests() WHERE request_id = $1", [id])).toEqual([]); await step(c, user.dawit, "wf_verify", id); expect(await refused(c, user.yared, "wf_authorize", id)).toMatch(/reactivated|you chose/); await step(c, user.kebede, "wf_authorize", id);
    });
  });
  it("5: a reviewer who moves a cheque or cash to another payee neither verifies nor authorizes it", async () => {
    await tx(async (c) => {
      await actAs(c, user.meron); const id = (await rows(c, "INSERT INTO payment_requests (debtor_company_id, supplier_id, debit_account_id, created_by, total_amount, payment_method) VALUES ($1,$2,$3,$4,1000,'CHEQUE') RETURNING id", [ASKU, supplier, AWASH, user.meron]))[0].id as string; await c.query("INSERT INTO payment_installments (request_id, seq, due_date, amount) VALUES ($1,1,'2027-12-01',1000)", [id]); await fn(c, "wf_submit", id);
      await actAs(c, user.dawit); await c.query("SELECT wf_adjust($1,$2,$3::jsonb,'Other payee')", [id, (await st(c, id)).v, JSON.stringify({ supplier_id: S_HAWASSA })]); expect(await refused(c, user.dawit, "wf_verify", id)).toMatch(/you chose where this payment goes/); await step(c, user.yared, "wf_verify", id);
    });
  });
  it("7: a shared wallet's number and short code are for whoever has full access; others see the last digits; one that is not shared is as before", async () => {
    const seen = async (who: string) => as(who, async (c) => { const a = (await accountList(txq(c), null) as any[]).find((x) => x.id === wallet); return a ? [a.wallet_phone, a.wallet_short_code] : null; });
    expect(await seen(user.meron)).toEqual(["+251911000111", "700700"]);
    await owner.query("INSERT INTO company_bank_account_access (account_id, company_id, is_owner, permissions, granted_by) VALUES ($1,$2,false,ARRAY['USE'],$3)", [wallet, BERBERO, user.kebede]);
    try {
      expect(await seen(user.meron)).toEqual(["+251911000111", "700700"]); expect(await seen(user.nardos)).toEqual(["••••0111", "••••00"]); const raw = await as(user.nardos, async (c) => [await fails(c, "SELECT wallet_phone FROM company_bank_accounts"), await fails(c, "SELECT wallet_short_code FROM company_bank_accounts")]); for (const r of raw) expect(r).toMatch(/permission denied/);
    } finally { await owner.query("UPDATE company_bank_account_access SET revoked_at = now() WHERE account_id = $1 AND company_id = $2", [wallet, BERBERO]); }
  });
  it("a group reporter is told neither that a payment is held nor the name of its recurring payment", async () => {
    await tx(async (c) => { const id = await request(c, "SUPPLIER", "AUTHENTICATED"), d = await renew(c, "SUPPLIER", id); await change(c, id, d, user.lidya); await actAs(c, user.selam); const r = (await loadRequest(txq(c), id))!; expect(r.restricted).toBe(true); for (const k of ["destination_review", "recurring_name", "supplier_id", "person_payee_id", "bank_active"] as const) expect({ k, v: (r.r as any)[k] }).toEqual({ k, v: null }); });
  });
  it("a reviewer's adjustment of the destination is audited with the old and the new one in words", async () => {
    await tx(async (c) => { const id = await request(c, "SUPPLIER", "RESERVED"); await actAs(c, user.dawit); await c.query("SELECT wf_adjust($1,$2,$3::jsonb,'Pay the code')", [id, (await st(c, id)).v, JSON.stringify({ supplier_bank_detail_id: sCode })]); const m = (await rows(c, "SELECT metadata m FROM audit_events WHERE entity_id = $1 AND action = 'REQUEST_DESTINATION_ADJUSTED'", [id])); expect(m).toHaveLength(1); expect(m[0].m.destination[1]).toBe("Telebirr short code 889900"); expect(m[0].m.kind).toEqual(["BANK", "TELEBIRR_SHORT_CODE"]); });
  });
  it("a draft's voucher says so too when its details are no longer current", async () => {
    await tx(async (c) => { const id = await request(c, "SUPPLIER", "DRAFT"); await renew(c, "SUPPLIER", id); await actAs(c, user.meron); expect((await loadVoucher(txq(c), id))!.notice).toMatch(/NOT PAYABLE/); });
  });
  it("the integrity checks find nothing", async () => { expect((await owner.query(integritySql())).rows.filter((r) => Number(r.violations) > 0)).toEqual([]); });
});
