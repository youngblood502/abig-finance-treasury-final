import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";
import { actAs, ADMIN_URL, ASKU, AWASH, BD_ADDIS, enterFigure, fn, mk, rows, setupDb, urlFor, user } from "./helpers";
import { protectAccountNumber } from "../src/lib/account-numbers";
import { protectIdNumber } from "../src/lib/payees";

// Searches instead of examples (after the independent review of Phase 2). Random sequences of everything people can do, checked against a record kept here, outside the database:
//   DM12: nobody who entered or chose anything the payment goes to verifies or authorizes it.  DM11: a payment once sent never goes anywhere else.  DM13: no unverified details become current.
// Each sequence runs in a transaction that is rolled back. The seed is printed, so a failure can be repeated with SEARCH_SEED.
vi.setConfig({ testTimeout: 900_000, hookTimeout: 120_000 });
const DB = "abig_test_destination_search", SEED = Number(process.env.SEARCH_SEED ?? Date.now() % 100000), ROUNDS = Number(process.env.SEARCH_ROUNDS ?? 120);
let rnd = SEED; const random = () => ((rnd = (rnd * 1103515245 + 12345) % 2147483648) / 2147483648); const pick = <T,>(a: readonly T[]) => a[Math.floor(random() * a.length)];
let owner: Client, supplier: string, person: string, wallet: string;
const n = (x: string) => protectAccountNumber(x);
let seq = 0; const number = () => `8${String(100000000000 + ++seq).slice(1)}`;
async function attempt<T>(c: Client, f: () => Promise<T>): Promise<T | null> { await c.query("SAVEPOINT s"); try { const r = await f(); await c.query("RELEASE s"); return r; } catch { await c.query("ROLLBACK TO s"); return null; } }
const st = async (c: Client, id: string) => (await rows(c, "SELECT workflow_state::text s, version v, destination_review dr, created_by, COALESCE(supplier_bank_detail_id, person_payment_detail_id, one_time_payee_id) d, destination_type::text t, supplier_id sup FROM payment_requests WHERE id = $1", [id]))[0];
const as = async (c: Client, who: string) => actAs(c, who);
const ACCOUNTANTS = [user.meron, user.lidya, user.yared, user.admin], VERIFIERS = [user.dawit, user.yared, user.admin], AUTHORIZERS = [user.kebede, user.yared, user.admin];
const ot = (o: { number?: string; phone?: string; mobile?: string }) => { const x = o.number ? n(o.number) : null; return ["Search Payee", o.phone ?? null, x ? "Dashen" : null, x?.last4 ?? null, x?.enc ?? null, "BUSINESS", null, null, o.mobile ?? null, null]; };

beforeAll(async () => {
  console.log(`search seed ${SEED}, ${ROUNDS} rounds`);
  owner = (await setupDb(DB)).owner; await owner.query("BEGIN");
  await actAs(owner, user.kebede); wallet = await fn(owner, "register_wallet_account", ASKU, "W", "0911 000 111", 0) as string; await actAs(owner, user.meron); await enterFigure(owner, wallet, 900000000); await enterFigure(owner, AWASH, 900000000);
  supplier = (await rows(owner, "INSERT INTO suppliers (legal_name, created_by) VALUES ('Search PLC',$1) RETURNING id", [user.meron]))[0].id; await owner.query("INSERT INTO company_suppliers (company_id, supplier_id, created_by) VALUES ($1,$2,$3)", [ASKU, supplier, user.meron]);
  const i = protectIdNumber("ET-9999 0000", ASKU); person = (await rows(owner, "SELECT person_payee_create($1,'Search Person','0911234567',$2,$3,$4,'TRANSFER') AS id", [ASKU, i.enc, i.last4, i.hash]))[0].id; await owner.query("COMMIT");
});
afterAll(async () => { await owner?.end(); });

type Payee = "SUPPLIER" | "PERSON" | "ONE_TIME";
/** The record kept here: who entered each detail or entry, which entry each came from, and who chose which. */
interface Book { entered: Map<string, string>; parents: Map<string, string[]>; chose: Map<string, Set<string>>; reactivated: Map<string, Set<string>>; setters: Set<string> }
const lineage = (b: Book, d: string) => { const out = new Set<string>(), todo = [d]; while (todo.length) { const x = todo.pop()!; if (out.has(x)) continue; out.add(x); todo.push(...(b.parents.get(x) ?? [])); } return out; };
/** Who must be refused: whoever entered, chose or reactivated anything of what the request pays now. */
const barred = (b: Book, d: string | null, creator: string) => { const s = new Set<string>([creator]); if (!d) return s; for (const x of lineage(b, d)) { const e = b.entered.get(x); if (e) s.add(e); for (const u of b.chose.get(x) ?? []) s.add(u); for (const u of b.reactivated.get(x) ?? []) s.add(u); } for (const u of b.setters) s.add(u); return s; };
const chosen = (b: Book, d: string, who: string) => { if (!b.chose.has(d)) b.chose.set(d, new Set()); b.chose.get(d)!.add(who); };

async function newDetail(c: Client, payee: Payee, who: string, b: Book) {
  await as(c, who); const x = n(number());
  const d = payee === "SUPPLIER" ? await fn(c, "supplier_destination_add", supplier, "BANK", "Awash", x.last4, x.enc, null, null, null, null) as string : await fn(c, "person_destination_add", person, "BANK", "Awash", x.last4, x.enc, null, null, null, null) as string;
  b.entered.set(d, who); return d;
}
const current = async (c: Client, payee: Payee) => (await rows(c, payee === "SUPPLIER" ? "SELECT id FROM supplier_bank_details WHERE supplier_id = $1 AND kind = 'BANK' AND is_current" : "SELECT id FROM person_payment_details WHERE person_id = $1 AND kind = 'BANK' AND is_current", [payee === "SUPPLIER" ? supplier : person]))[0]?.id as string | undefined;

describe("DM12, searched", () => {
  it.each(["SUPPLIER", "PERSON", "ONE_TIME"] as const)("%s: nobody who entered, chose or reactivated what the payment goes to verifies or authorizes it", async (payee) => {
    let checks = 0; const found: string[] = [];
    for (let round = 0; round < ROUNDS; round++) {
      await owner.query("BEGIN"); const c = owner, b: Book = { entered: new Map(), parents: new Map(), chose: new Map(), reactivated: new Map(), setters: new Set() };
      try {
        let id: string;
        if (payee === "ONE_TIME") { await as(c, user.meron); const p = (await rows(c, "SELECT one_time_payee_create($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) AS id", [ASKU, ...ot({ number: number() })]))[0].id as string; b.entered.set(p, user.meron);
          id = (await rows(c, "INSERT INTO payment_requests (debtor_company_id, payee_type, one_time_payee_id, debit_account_id, created_by, total_amount, payment_method, destination_type) VALUES ($1,'ONE_TIME',$2,$3,$4,100,'TRANSFER','BANK_ACCOUNT') RETURNING id", [ASKU, p, AWASH, user.meron]))[0].id;
          await c.query("INSERT INTO payment_installments (request_id, seq, due_date, amount) VALUES ($1,1,'2027-12-31',100)", [id]); }
        else { const d0 = await newDetail(c, payee, pick(ACCOUNTANTS), b); await as(c, user.meron); id = await mk(c, user.meron, { amounts: [100], dues: ["2027-12-31"], account: AWASH, ...(payee === "SUPPLIER" ? { supplier, bank: d0 } : { person, detail: d0 }) }); }
        await as(c, user.meron); await fn(c, "wf_submit", id);
        for (let k = 0; k < 4 + Math.floor(random() * 6); k++) {
          const r = await st(c, id), who = pick([...ACCOUNTANTS, ...VERIFIERS, user.kebede]), op = pick(["enter", "change", "adjust", "return", "verify", "reactivate", "correct", "revise"] as const);
          if (op === "enter" && payee !== "ONE_TIME") await attempt(c, () => newDetail(c, payee, who, b));
          if (op === "change" && payee !== "ONE_TIME") { const d = await current(c, payee); if (d && await attempt(c, async () => { await as(c, who); return fn(c, "wf_change_destination", id, r.v, d, "Search") as Promise<number>; })) chosen(b, d, who); }
          if (op === "adjust" && payee === "SUPPLIER") { const d = await current(c, payee); if (d && await attempt(c, async () => { await as(c, who); return c.query("SELECT wf_adjust($1,$2,$3::jsonb,'Search')", [id, r.v, JSON.stringify({ supplier_bank_detail_id: d })]); })) chosen(b, d, who); }
          if (op === "reactivate" && payee === "SUPPLIER" && r.d) { const ok = await attempt(c, async () => { await as(c, pick(VERIFIERS)); await fn(c, "supplier_bank_detail_deactivate", r.d, "Search"); await as(c, who); return fn(c, "supplier_bank_detail_reactivate", r.d, "Search again"); }); if (ok !== null) { if (!b.reactivated.has(r.d)) b.reactivated.set(r.d, new Set()); b.reactivated.get(r.d)!.add(who); } }
          if (op === "correct" && payee === "ONE_TIME") { const from = (await rows(c, "SELECT one_time_current($1) AS x", [r.d]))[0].x as string; const x = await attempt(c, async () => { await as(c, who); return (await rows(c, "SELECT one_time_payee_correct($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) AS id", [id, r.v, ...ot(random() < 0.5 ? { number: number() } : { phone: "0911 222 333", mobile: "0911 222 334" }), "Search"]))[0].id as string; });
            if (x) { b.entered.set(x, who); b.parents.set(x, [from]); if (random() < 0.7) { const mover = pick(ACCOUNTANTS); if (await attempt(c, async () => { await as(c, mover); return fn(c, "wf_change_destination", id, (await st(c, id)).v, x, "Search", null); })) chosen(b, x, mover); } } }
          if (op === "return") await attempt(c, async () => { await as(c, pick(VERIFIERS)); await fn(c, "wf_return", id, r.v, "Search"); await as(c, user.meron); return fn(c, "wf_submit", id); });
          if (op === "revise" && payee === "ONE_TIME") { const ok = await attempt(c, async () => { await as(c, pick(VERIFIERS)); await fn(c, "wf_return", id, r.v, "Search"); const before = (await st(c, id)).d; await as(c, user.meron); const x = (await rows(c, "SELECT one_time_payee_revise($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) AS id", [id, ...ot({ phone: `0911 2${String(seq++).padStart(2, "0").slice(-2)} 333` })]))[0].id as string; await fn(c, "wf_submit", id); return [before, x]; });
            if (ok && ok[1] !== ok[0]) { b.entered.set(ok[1], user.meron); b.parents.set(ok[1], [ok[0]]); } }
          if (op === "verify") await attempt(c, async () => { await as(c, pick(VERIFIERS.filter((u) => !barred(b, r.d, r.created_by).has(u)))); return fn(c, "wf_verify", id, r.v); });
        }
        // Every reviewer who may act at the stage it is at: one who is barred must be refused.
        const r = await st(c, id), stage = r.s === "RESERVED" ? "wf_verify" : r.s === "VERIFIED" ? "wf_authorize" : null;
        if (stage) for (const u of stage === "wf_verify" ? VERIFIERS : AUTHORIZERS) { const ok = await attempt(c, async () => { await as(c, u); return fn(c, stage, id, r.v); }); checks++;
          if (ok !== null && barred(b, r.d, r.created_by).has(u)) found.push(`round ${round}: ${stage} by ${u} on ${r.d}`); }
      } finally { await owner.query("ROLLBACK"); }
    }
    console.log(`DM12 ${payee}: ${checks} checks`); expect(found).toEqual([]); expect(checks).toBeGreaterThan(ROUNDS);
  });
});

describe("DM11, searched", () => {
  it.each(["SUPPLIER", "PERSON", "ONE_TIME"] as const)("%s: once recorded, ticked or found on the statement, it never goes anywhere else, whatever follows", async (payee) => {
    const found: string[] = []; let sent = 0;
    const monday = (await rows(owner, "SELECT week_monday(addis_day(clock_timestamp()))::text AS d"))[0].d as string, day = (o: number) => { const d = new Date(monday + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + o); return d.toISOString().slice(0, 10); };
    for (let round = 0; round < ROUNDS; round++) {
      await owner.query("BEGIN"); const c = owner, b: Book = { entered: new Map(), parents: new Map(), chose: new Map(), reactivated: new Map(), setters: new Set() };
      try {
        let id: string;
        if (payee === "ONE_TIME") { await as(c, user.meron); const p = (await rows(c, "SELECT one_time_payee_create($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) AS id", [ASKU, ...ot({ number: number() })]))[0].id;
          id = (await rows(c, "INSERT INTO payment_requests (debtor_company_id, payee_type, one_time_payee_id, debit_account_id, created_by, total_amount, payment_method, destination_type) VALUES ($1,'ONE_TIME',$2,$3,$4,100,'TRANSFER','BANK_ACCOUNT') RETURNING id", [ASKU, p, AWASH, user.meron]))[0].id;
          await c.query("INSERT INTO payment_installments (request_id, seq, due_date, amount) VALUES ($1,1,'2027-12-31',100)", [id]); }
        else { const d0 = await newDetail(c, payee, user.meron, b); id = await mk(c, user.meron, { amounts: [100], dues: ["2027-12-31"], account: AWASH, ...(payee === "SUPPLIER" ? { supplier, bank: d0 } : { person, detail: d0 }) }); }
        await as(c, user.meron); let v = await fn(c, "wf_submit", id) as number; await as(c, user.dawit); v = await fn(c, "wf_verify", id, v) as number; await as(c, user.kebede); await fn(c, "wf_authorize", id, v);
        let at: { d: string; t: string; sup: string } | null = null, w: string | null = null;
        for (let k = 0; k < 4 + Math.floor(random() * 8); k++) {
          const r = await st(c, id), op = pick(["record", "unrecord", "tick", "untick", "match", "unmatch", "renew", "change", "correct", "confirm", "review"] as const);
          if (op === "record") await attempt(c, async () => { await as(c, user.meron); return fn(c, "record_execution", id, null, `FT${k}`); });
          if (op === "unrecord") await attempt(c, async () => { await as(c, user.meron); return fn(c, "record_execution", id, null, null); });
          if (op === "tick") await attempt(c, async () => { await as(c, user.meron); const s = await rows(c, "SELECT id, version FROM payment_requests WHERE debit_account_id = $1 AND workflow_state = 'AUTHENTICATED' AND bank_processed_at IS NULL", [AWASH]); const bal = (await rows(c, "SELECT current_balance b FROM company_bank_accounts WHERE id = $1", [AWASH]))[0].b;
            return c.query("SELECT record_balance_check($1,$2,$3::uuid[],$4::uuid[],$5::int[],$6)", [AWASH, bal, [id], s.map((x) => x.id), s.map((x) => x.version), "The bank shows it"]); });
          if (op === "untick") await attempt(c, async () => { await as(c, user.meron); return c.query("SELECT undo_processed_tick($1,'Reversed')", [id]); });
          if (op === "match") await attempt(c, async () => { if (!w) { await c.query(`CREATE OR REPLACE FUNCTION treasury_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $f$ SELECT '${day(0)}T08:30:00+03:00'::timestamptz $f$`); await as(c, user.meron); const bal = (await rows(c, "SELECT current_balance b FROM company_bank_accounts WHERE id = $1", [AWASH]))[0].b; await c.query("SELECT * FROM record_opening_balance($1,$2)", [AWASH, bal]); w = await fn(c, "start_reconciliation", AWASH, day(0), bal, 0) as string; }
            await as(c, user.meron); return fn(c, "match_payment", w, id, day(6), "FT-STATEMENT"); });
          if (op === "unmatch") await attempt(c, async () => { const l = (await rows(c, "SELECT id FROM reconciliation_lines WHERE request_id = $1 AND kind = 'PAYMENT' AND voided_at IS NULL", [id]))[0]; if (!l) return null; await as(c, user.meron); return fn(c, "remove_reconciliation_line", l.id, "Wrong one"); });
          if (op === "renew" && payee !== "ONE_TIME") await attempt(c, () => newDetail(c, payee, user.lidya, b));
          if (op === "change" && payee !== "ONE_TIME") { const d = await current(c, payee); if (d) await attempt(c, async () => { await as(c, user.lidya); return fn(c, "wf_change_destination", id, r.v, d, "Search"); }); }
          if (op === "correct" && payee === "ONE_TIME") await attempt(c, async () => { await as(c, user.lidya); const x = (await rows(c, "SELECT one_time_payee_correct($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) AS id", [id, r.v, ...ot({ number: number() }), "Search"]))[0].id; return fn(c, "wf_change_destination", id, (await st(c, id)).v, x, "Search", null); });
          if (op === "confirm") await attempt(c, async () => { await as(c, user.yared); return fn(c, "wf_confirm_destination", id, r.v); });
          if (op === "review") await attempt(c, async () => { await as(c, user.yared); return fn(c, r.dr === "REAUTHORIZE" ? "wf_reauthorize_destination" : "wf_reverify_destination", id, r.v); });
          const now = await st(c, id), isSent = (await rows(c, "SELECT first_sent_at IS NOT NULL AS s FROM payment_requests WHERE id = $1", [id]))[0].s;
          if (isSent && !at) { at = { d: now.d, t: now.t, sup: now.sup }; sent++; }
          if (at && (now.d !== at.d || now.t !== at.t || now.sup !== at.sup)) found.push(`round ${round}, after ${op}: it went from ${at.d} to ${now.d}`);
        }
      } finally { await owner.query("ROLLBACK"); }
    }
    console.log(`DM11 ${payee}: ${sent} sent payments followed`); expect(found).toEqual([]); expect(sent).toBeGreaterThan(ROUNDS / 4);
  });
});

describe("DM13, searched", () => {
  const dir = join(__dirname, "../prisma/migrations"), ALL = readdirSync(dir).filter((x) => !x.endsWith(".toml")).sort(), FIRST = "20261125000000_destination_structure";
  const sqlOf = (m: string) => readFileSync(join(dir, m, "migration.sql"), "utf8"), sha = (s: string) => createHash("sha256").update(s).digest("hex");
  const admin = async (q: string) => { const c = new Client({ connectionString: ADMIN_URL }); await c.connect(); try { await c.query(q); } finally { await c.end(); } };
  it("random old data: the preflight, the runner, the migrations by hand and the backfill agree, and nothing unverified becomes current", async () => {
    const OLD = "abig_test_search_old"; const d = await setupDb(OLD, { before: FIRST }); await d.owner.query("CREATE TABLE schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())");
    for (const m of ALL.filter((x) => x < FIRST)) await d.owner.query("INSERT INTO schema_migrations (name, checksum) VALUES ($1,$2)", [m, sha(sqlOf(m))]); await d.owner.query("SELECT set_config('app.user_id', $1, false)", [user.dawit]); await d.owner.query("UPDATE supplier_bank_details SET status = 'VERIFIED' WHERE id = $1", [BD_ADDIS]); await d.owner.end();
    const pre = readFileSync(join(__dirname, "../ops/destination-preflight.sql"), "utf8").replace(/^\\set.*$/m, ""), results: string[] = [];
    for (let round = 0; round < 12; round++) {
      const db = `abig_test_search_g${round}`; await admin(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`); await admin(`CREATE DATABASE ${db} TEMPLATE ${OLD}`); const c = new Client({ connectionString: urlFor(db) }); await c.connect();
      try {
        await c.query("SELECT set_config('app.user_id', $1, false)", [user.meron]); await c.query("ALTER TABLE supplier_bank_details DISABLE TRIGGER USER"); await c.query("ALTER TABLE person_payment_details DISABLE TRIGGER USER");
        const clean = round % 2 === 0;   // every other round: what the old application leaves when everything was verified or replaced by verified details
        for (let s = 0; s < 10; s++) { const sup = (await rows(c, "INSERT INTO suppliers (legal_name, created_by) VALUES ($1,$2) RETURNING id", [`S${round}-${s}`, user.meron]))[0].id; let verified = false; const nv = 1 + Math.floor(random() * 4);
          for (let v = 1; v <= nv; v++) { let status = clean ? (v === nv ? "VERIFIED" : "SUPERSEDED") : pick(["PENDING", "REJECTED", "SUPERSEDED", "VERIFIED"]); if (status === "VERIFIED") { if (verified) status = "SUPERSEDED"; verified = true; }
            const active = random() > 0.2; await c.query("INSERT INTO supplier_bank_details (supplier_id, version, bank_name, account_last4, created_by, status, is_active, deactivated_at, deactivated_by, deactivation_reason) VALUES ($1,$2,'Awash','1234',$3,$4,$5,$6,$7,$8)", [sup, v, user.meron, status, active, active ? null : new Date(), active ? null : user.dawit, active ? null : "Closed"]); } }
        for (let p = 0; p < 6; p++) { const idn = protectIdNumber(`SR-${round}-${p}`, ASKU), pid = (await rows(c, "SELECT person_payee_create($1,$2,$3,$4,$5,$6,'TRANSFER') AS id", [ASKU, `P${round}-${p}`, `0911${String(1000000 + seq++).slice(1)}`, idn.enc, idn.last4, idn.hash]))[0].id;
          // At most one VERIFIED version of a kind, as the old application allowed (person_detail_one_verified), like the suppliers above.
          const nv = Math.floor(random() * 3); let pv = false;
          for (let v = 1; v <= nv; v++) { let status = clean ? (v === nv ? "VERIFIED" : "SUPERSEDED") : pick(["PENDING", "REJECTED", "VERIFIED", "SUPERSEDED"]); if (status === "VERIFIED") { if (pv) status = "SUPERSEDED"; pv = true; }
            await c.query("INSERT INTO person_payment_details (person_id, version, kind, bank_name, account_last4, created_by, status) VALUES ($1,$2,'BANK','CBE','1111',$3,$4)", [pid, v, user.meron, status]); } }
        await c.query("ALTER TABLE supplier_bank_details ENABLE TRIGGER USER"); await c.query("ALTER TABLE person_payment_details ENABLE TRIGGER USER");
        const stop = (await c.query(pre)).rows.filter((r) => r.list.startsWith("STOP")).length, r = spawnSync(process.execPath, [join(__dirname, "../ops/migrate.mjs")], { env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, MIGRATION_DATABASE_URL: urlFor(db) } as any, encoding: "utf8" });
        const applied = (await rows(c, "SELECT count(*)::int n FROM schema_migrations WHERE name >= $1", [FIRST]))[0].n, bad = applied ? (await rows(c, "SELECT (SELECT count(*)::int FROM supplier_bank_details WHERE is_current AND status IN ('PENDING','REJECTED')) + (SELECT count(*)::int FROM person_payment_details WHERE is_current AND status IN ('PENDING','REJECTED')) AS n"))[0].n : 0;
        results.push(`${stop}/${r.status}/${applied}/${bad}`); expect({ round, stop: stop > 0, refused: r.status === 1, applied: applied > 0, bad }).toEqual({ round, stop: stop > 0, refused: stop > 0, applied: stop === 0, bad: 0 });
      } finally { await c.end(); await admin(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`); }
    }
    console.log("DM13 rounds (stop rows/exit/applied/unverified current):", results.join(" ")); expect(results.some((x) => x.startsWith("0/"))).toBe(true); expect(results.some((x) => !x.startsWith("0/"))).toBe(true);
  });
});
