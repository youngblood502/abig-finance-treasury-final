import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";

import { assertTestDbName, assertTestServerUrl } from "../ops/test-db-safety.mjs";

/** The isolated test server's superuser connection, set by tests/global-setup.ts from .env.test. There is no fallback: without it, every test stops here. */
export const ADMIN_URL = assertTestServerUrl(process.env.TEST_ADMIN_URL).toString();
const root = join(__dirname, "..");
const U = (n: number) => `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const user = { admin: U(1), meron: U(2), lidya: U(3), hana: U(4), tigist: U(5), samuel: U(6), abebe: U(7), bereket: U(8), selam: U(9), dawit: U(10), kebede: U(11), yared: U(12), nardos: U(13), fikru: U(14) };
export const ASKU = "c0000000-0000-4000-8000-000000000001", BERBERO = "c0000000-0000-4000-8000-000000000002";
export const S_HAWASSA = "d0000000-0000-4000-8000-000000000001", S_ETHIO = "d0000000-0000-4000-8000-000000000002", S_ADDIS = "d0000000-0000-4000-8000-000000000003";
export const BERBERO_ID = BERBERO;
export const CBE = "b0000000-0000-4000-8000-000000000001", AWASH = "b0000000-0000-4000-8000-000000000002";
export const S_ETHIO_ID = "d0000000-0000-4000-8000-000000000002", BD_ETHIO = "e0000000-0000-4000-8000-000000000002";
export const BD_HAWASSA = "e0000000-0000-4000-8000-000000000001", BD_ADDIS = "e0000000-0000-4000-8000-000000000003";

/** The first migration after ABIG-PMS Phase 1. */
export const PHASE_2 = "20261125000000_destination_structure";
/** What the release gate asks for, as it is done in the application before it: the seed's pending details are verified by somebody who did not enter them. The gate itself: destination-corrections.test.ts. */
async function clearDetails(c: Client) {
  await c.query("SELECT set_config('app.user_id', $1, false)", [user.dawit]);
  await c.query("UPDATE supplier_bank_details SET status = 'VERIFIED' WHERE status = 'PENDING' AND id = $1", [BD_ADDIS]);
  await c.query("SELECT set_config('app.user_id', '', false)");
}
/** A connection URL on the test server (TEST_ADMIN_URL's host and port) for one scratch database, optionally as another login. */
export const urlFor = (db: string, login?: [string, string]) => { assertTestDbName(db); const u = new URL(ADMIN_URL); u.pathname = `/${db}`; if (login) { u.username = login[0]; u.password = login[1]; } return u.toString(); };

/**
 * Creates a scratch database, applies the migrations in order, then the seed. Returns the owner connection and an `as` helper.
 * With `before`, migrations from that name on are held back until `migrateRest()`, to test how existing data moves forward. With `until` as well, `migrateRest()` stops
 * before that name: what is tested is the migrations in between, not what later ones do to the same data.
 */
export async function setupDb(db: string, { before, until }: { before?: string; until?: string } = {}) {
  assertTestDbName(db);   // only abig_test_* is ever dropped or created
  const admin = new Client({ connectionString: ADMIN_URL }); await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${db}`); await admin.query(`CREATE DATABASE ${db}`); await admin.end();
  const owner = new Client({ connectionString: urlFor(db) }); await owner.connect();
  const dir = join(root, "prisma/migrations");
  const all = readdirSync(dir).filter((d) => !d.endsWith(".toml")).sort();
  const apply = async (names: string[]) => { for (const m of names) await owner.query(readFileSync(join(dir, m, "migration.sql"), "utf8")); };
  await apply(all.filter((m) => !before || m < before));
  await owner.query(`ALTER ROLE abig_app LOGIN PASSWORD 'app'`);
  await owner.query(`ALTER ROLE abig_worker LOGIN PASSWORD 'w'`);
  await owner.query(readFileSync(join(root, "prisma/seed.sql"), "utf8"));

  /** Run fn as an authenticated user inside a transaction that is always rolled back. */
  async function as<T>(id: string | null, fn: (c: Client) => Promise<T>): Promise<T> {
    const c = new Client({ connectionString: urlFor(db, ["abig_app", "app"]) }); await c.connect();
    try { await c.query("BEGIN"); if (id) await c.query("SELECT set_config('app.user_id', $1, true)", [id]); return await fn(c); }
    finally { await c.query("ROLLBACK").catch(() => {}); await c.end(); }
  }
  const migrateRest = async () => {
    for (const m of all.filter((x) => before && x >= before && (!until || x < until))) { if (m === PHASE_2) await clearDetails(owner); await apply([m]); }
    // The seed's letter configuration (its last section) is skipped on a schema from before the letters migration; once that migration is applied, add it,
    // as the seed does on a new database, so that the seed's bank transfers can still be submitted (20261126000200_letter_issuer_at_submission).
    if ((await owner.query("SELECT to_regclass('public.letter_templates') IS NOT NULL AS yes")).rows[0].yes && !(await owner.query("SELECT 1 FROM letter_templates LIMIT 1")).rows.length) {
      const seed = readFileSync(join(root, "prisma/seed.sql"), "utf8"); await owner.query(seed.slice(seed.indexOf("-- ---------- Bank transfer letters")));
    }
  };
  return { owner, as, migrateRest, appUrl: urlFor(db, ["abig_app", "app"]), workerUrl: urlFor(db, ["abig_worker", "w"]) };
}
export const rows = async (c: Client, sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows;
export async function fails(c: Client, sql: string, p: unknown[] = []) {
  await c.query("SAVEPOINT s");
  try { await c.query(sql, p); } catch (e) { await c.query("ROLLBACK TO s"); return (e as Error).message; }
  throw new Error("expected the statement to fail: " + sql);
}
/** A company's status actions, decided on its current status. $1 is the company. */
const status = (name: string) => `SELECT ${name}($1, (SELECT activation_version FROM companies WHERE id = $1))`;
export const ACTIVATE = status("admin_activate_company"), DEACTIVATE = status("admin_deactivate_company"), REACTIVATE = status("admin_reactivate_company");
/**
 * The seed's companies that do not meet the activation setup, as a company that was active before that rule may not: Berbero owns no account, Daily Mart has only
 * its Accountant and no account, and BEES has two people for the three steps. The integrity checks report them, and must report exactly these.
 */
export const SEED_SETUP_GAPS: Record<string, number> = {
  "active company without an active bank account or wallet of its own": 2, "active company without a person who can verify requests (Verifier)": 1,
  "active company without a person who can authenticate requests (Authorizer)": 1, "active company without three different people for the three steps": 2,
};
/** ops/verify-integrity.sql for a seeded test database: how far each check is from what is expected of the seed, so 0 everywhere is clean. */
export const integritySql = (gaps: Record<string, number> = SEED_SETUP_GAPS) => {
  const sql = readFileSync(join(root, "ops/verify-integrity.sql"), "utf8").replace(/^\\set.*$/m, ""), last = "SELECT name, violations FROM checks";
  if (!sql.includes(last)) throw new Error("verify-integrity.sql changed shape");
  return sql.replace(last, !Object.keys(gaps).length ? last : `SELECT name, abs(violations - CASE name ${Object.entries(gaps).map(([k, n]) => `WHEN '${k}' THEN ${n}`).join(" ")} ELSE 0 END) AS violations FROM checks`);
};
/** Switch the acting user inside an open transaction. */
export const actAs = (c: Client, id: string) => c.query("SELECT set_config('app.user_id', $1, true)", [id]);

import { randomUUID } from "node:crypto";
export const key = () => (randomUUID() + randomUUID()).replace(/-/g, "").slice(0, 64);
/** Calls a SQL function and returns its single value. */
export async function fn(c: Client, name: string, ...args: unknown[]) {
  return (await c.query(`SELECT ${name}(${args.map((_, i) => "$" + (i + 1)).join(",")}) AS v`, args)).rows[0].v;
}
/** Enters the bank's figure: the week's opening balance the first time, a balance check after that. */
export async function enterFigure(c: Client, account: string, figure: number, processed: string[] = []) {
  const opened = (await c.query("SELECT 1 FROM treasury_weeks WHERE account_id = $1 AND week_start = treasury_week_start($1) AND opening_entry_id IS NOT NULL", [account])).rowCount;
  return (await c.query(`SELECT * FROM ${opened ? "record_balance_check" : "record_opening_balance"}($1,$2,$3)`, [account, figure, processed])).rows[0];
}
export interface MkOpts { ref?: string | null; person?: string; detail?: string | null; noDocument?: boolean; company?: string; supplier?: string; bank?: string; account?: string | null; amounts?: number[]; dues?: string[]; priority?: string; method?: string }
/** Creates a complete draft (installments, invoice file) as `creator` and returns its id. Run inside as(creator, ...). */
export async function mk(c: Client, creator: string, opt: string | MkOpts = {}) {
  const o: MkOpts = typeof opt === "string" ? { ref: opt } : opt;
  const amounts = o.amounts ?? [600, 400];
  const company = o.company ?? ASKU;
  // A request names the account it is paid from: ASKU pays from its own Awash account, Berbero from the shared BEES CBE account.
  const account = o.account === undefined ? (company === BERBERO ? CBE : AWASH) : o.account;
  const ref = o.ref === undefined ? "INV-" + randomUUID().slice(0, 8) : o.ref, total = amounts.reduce((a, b) => a + b, 0);
  // The details and the method go in together: a bank transfer to a Telebirr mobile number cannot exist, not even for a moment. Schemas from before there were methods have no such column.
  const id = (o.person
    ? await c.query(`INSERT INTO payment_requests (debtor_company_id, payee_type, person_payee_id, person_payment_detail_id, debit_account_id, created_by, invoice_ref, invoice_date, total_amount, priority${o.method ? ", payment_method" : ""})
        VALUES ($1,'PERSON',$2,$3,$4,$5,$6,'2026-10-01',$7,$8${o.method ? ",$9::payment_method" : ""}) RETURNING id`, [company, o.person, o.detail ?? null, account, creator, ref, total, o.priority ?? "NORMAL", ...(o.method ? [o.method] : [])])
    : await c.query(`INSERT INTO payment_requests (debtor_company_id, supplier_id, supplier_bank_detail_id, debit_account_id, created_by, invoice_ref, invoice_date, total_amount, priority${o.method ? ", payment_method" : ""})
        VALUES ($1,$2,$3,$4,$5,$6,'2026-10-01',$7,$8${o.method ? ",$9::payment_method" : ""}) RETURNING id`, [company, o.supplier ?? S_HAWASSA, o.bank ?? BD_HAWASSA, account, creator, ref, total, o.priority ?? "NORMAL", ...(o.method ? [o.method] : [])])).rows[0].id as string;
  for (const [i, amt] of amounts.entries()) await c.query("INSERT INTO payment_installments (request_id, seq, due_date, amount) VALUES ($1,$2,$3::date,$4)", [id, i + 1, o.dues?.[i] ?? "2026-11-01", amt]);
  if (!o.noDocument) await c.query(`INSERT INTO attachments (request_id, kind, object_key, filename, mime_type, size_bytes, sha256, uploaded_by) VALUES ($1,'INVOICE',$2,'inv.pdf','application/pdf',1000,$3,$4)`, [id, key(), key(), creator]);
  return id;
}
/** Takes a new request all the way to AUTHENTICATED (debited, not yet paid). Returns the request id and its installment ids in order. */
export async function authorized(c: Client, o: MkOpts = {}) {
  const berbero = o.company === BERBERO;
  const [creator, verifier, authenticator] = berbero ? [user.nardos, user.fikru, user.hana] : [user.meron, user.dawit, user.kebede];
  await actAs(c, creator);
  const id = await mk(c, creator, { supplier: berbero ? S_ETHIO_ID : S_HAWASSA, bank: berbero ? BD_ETHIO : BD_HAWASSA, ...o });
  const v1 = await fn(c, "wf_submit", id);
  await actAs(c, verifier); const v2 = await fn(c, "wf_verify", id, v1);
  await actAs(c, authenticator); await fn(c, "wf_authorize", id, v2);
  const inst = (await c.query("SELECT id FROM payment_installments WHERE request_id=$1 ORDER BY seq", [id])).rows.map((r) => r.id as string);
  return { id, inst };
}
