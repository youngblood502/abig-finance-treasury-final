import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "pg";
import { ACTIVATE, actAs, ADMIN_URL, ASKU, authorized, AWASH, DEACTIVATE, fails, fn, integritySql, mk, REACTIVATE, rows, S_HAWASSA, setupDb, urlFor, user } from "./helpers";
import { protectAccountNumber } from "../src/lib/account-numbers";

// A rehearsal of docs/RECOVERY.md on the disposable test server: back up, migrate with the real runner, verify, meet a failed migration, and restore.
// The migrations are forward-only. Going back means restoring a verified backup into a new database; nothing here undoes a migration.
vi.setConfig({ testTimeout: 240_000, hookTimeout: 240_000 });
const root = join(__dirname, ".."), DB = "abig_test_recovery", FAILED = "abig_test_recovery_failed", RESTORED = "abig_test_recovery_restored", LATER = "abig_test_recovery_later";
const FIRST = "20261123000000_company_activation", SECOND = "20261124000000_company_activation_corrections", FOURTH = "20261124000200_person_deactivation_hardening", PHASE_2 = ["20261125000000_destination_structure", "20261125000100_destination_routes", "20261125000200_current_destinations", "20261125000300_identifier_visibility", "20261125000400_one_time_destinations"], THIRD = "20261124000100_company_repair_and_person_deactivation", BEES = "c0000000-0000-4000-8000-000000000003";
const DESTINATION_COLUMNS = ["first_sent_at", "first_sent_stopped", "derived_from", "destination_set_by", "destination_type", "destination_confirmed_against", "telebirr_short_code", "telebirr_mobile", "branch_name_en", "branch_name_am", "is_current", "replaces_id", "wallet_short_code", "name_am", "payee_class", "telebirr_mobile", "replaced_reason"];
const tool = (n: string) => { const p = `C:/Program Files/PostgreSQL/18/bin/${n}.exe`; return existsSync(p) ? p : n; };
const run = (cmd: string, args: string[], env: Record<string, string> = {}) => {
  const keep = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(PATH|SYSTEMROOT|TEMP|TMP|HOME|USERPROFILE)$/i.test(k))) as Record<string, string>;
  const r = spawnSync(cmd, args, { encoding: "utf8", env: { ...keep, ...env } as unknown as NodeJS.ProcessEnv, maxBuffer: 1 << 26 }); return { status: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") };
};
/** Git's bash on Windows, never WSL's. Its tar takes C: for a host name, so paths are given the way bash writes them. */
const BASH = existsSync("C:/Program Files/Git/bin/bash.exe") ? "C:/Program Files/Git/bin/bash.exe" : "bash";
const unix = (p: string) => (process.platform === "win32" ? p.replace(/\\/g, "/").replace(/^([A-Za-z]):/, (_m, d) => `/${d.toLowerCase()}`) : p);
const script = (name: string, env: Record<string, string>) => run(BASH, ["-c", `${process.platform === "win32" ? "PATH='/c/Program Files/PostgreSQL/18/bin':\"$PATH\"; " : ""}bash '${unix(join(root, "ops", name))}'`], env);
const migrate = (db: string, ...args: string[]) => run(process.execPath, [join(root, "ops/migrate.mjs"), ...args], { MIGRATION_DATABASE_URL: urlFor(db) });
const backup = (db: string, file: string) => { const r = run(tool("pg_dump"), ["--format=custom", "--no-owner", `--file=${file}`, urlFor(db)]); expect(r).toMatchObject({ status: 0 }); };
const newDatabase = async (db: string) => { const c = new Client({ connectionString: ADMIN_URL }); await c.connect(); urlFor(db); await c.query(`DROP DATABASE IF EXISTS ${db}`); await c.query(`CREATE DATABASE ${db}`); await c.end(); };
const restore = async (file: string, db: string) => { await newDatabase(db); return run(tool("pg_restore"), ["--no-owner", "--exit-on-error", `--dbname=${urlFor(db)}`, file]); };
const open = async (db: string) => { const c = new Client({ connectionString: urlFor(db) }); await c.connect(); return c; };
/** Every table's rows, as a checksum: the records a restore must bring back unchanged. */
/** What the bank transfer letters migration (20261126000000) adds: new, empty tables and the companies' abbreviation columns. */
/** What the vendor bank accounts migration (20261128000000) adds: new tables, and new columns on the tables named (compared everywhere else). */
const ACCOUNT_TABLES = ["supplier_bank_accounts", "person_payment_accounts", "person_payment_detail_status_events"];
const ACCOUNT_COLUMNS: Record<string, string[]> = {
  bank_balance_history: ["credit_request_id", "credit_amount", "credit_date", "credit_reason", "credit_reference"],
  supplier_bank_details: ["account_id", "account_holder", "bank_id", "bank_name_am"], supplier_bank_detail_status_events: ["account_id"],
  person_payment_details: ["account_id", "account_holder", "bank_id", "bank_name_am", "is_active", "deactivated_at", "deactivated_by", "deactivation_reason"],
  payment_requests: ["supplier_bank_account_id", "person_payment_account_id"], recurring_payment_templates: ["supplier_bank_account_id", "person_payment_account_id", "last_notice", "last_notice_at"], recurring_destination_history: ["bank_account_id"] };   // Phase 4
const LETTER_TABLES = ["letter_wording_versions", "letter_templates", "letter_assets", "letter_number_registers", "letter_numbers", "transfer_letters"], LETTER_COLUMNS = ["letter_abbrev", "letter_abbrev_set_by", "letter_abbrev_set_at", "letter_abbrev_locked_at"];
async function contents(c: Client, ignore: string[] = [], added: string[] = []) {
  const tables = (await rows(c, "SELECT tablename t FROM pg_tables WHERE schemaname = 'public' ORDER BY 1")).map((r) => r.t as string).filter((t) => !ignore.includes(t));
  return Object.fromEntries(await Promise.all(tables.map(async (t) => [t, (await rows(c, `SELECT count(*) || ':' || md5(COALESCE(string_agg((to_jsonb(x) - $1::text[])::text, '|' ORDER BY (to_jsonb(x) - $1::text[])::text), '')) h FROM ${t} x`, [added.length ? [...added, ...(t === "supplier_bank_details" ? ["kind"] : []), ...(ACCOUNT_COLUMNS[t] ?? [])] : added]))[0].h])));   // `kind` is new only on suppliers' details
}
/** Functions, triggers, constraints, policies and privileges: the safeguards. Brackets in constraints are ignored: PostgreSQL writes (a AND b) AND c as a AND b AND c when it reads a dump. */
const safeguards = async (c: Client) => (await rows(c, `SELECT md5(string_agg(x, '|' ORDER BY x)) h FROM (
   SELECT pg_get_functiondef(oid) x FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND prokind = 'f' UNION ALL SELECT pg_get_triggerdef(oid) || tgenabled::text FROM pg_trigger WHERE NOT tgisinternal
   UNION ALL SELECT conrelid::regclass::text || translate(pg_get_constraintdef(oid), '()', '') FROM pg_constraint WHERE connamespace = 'public'::regnamespace AND conrelid <> 0 UNION ALL SELECT tablename || policyname || COALESCE(qual, '') || COALESCE(with_check, '') FROM pg_policies
   UNION ALL SELECT table_name || grantee || privilege_type FROM information_schema.role_table_grants WHERE table_schema = 'public' AND grantee LIKE 'abig%' AND grantee <> current_user) s`))[0].h as string;
const violations = async (c: Client) => (await c.query(integritySql())).rows.filter((r) => Number(r.violations) > 0);
const sha = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");

const verifyDetails = async (c: Client) => { await c.query("BEGIN"); await actAs(c, user.dawit); await c.query("UPDATE supplier_bank_details SET status = 'VERIFIED' WHERE status = 'PENDING'"); await c.query("COMMIT"); };
let dir = "", db: Client; let before: Record<string, string>, beforeGuards = "", dump = "", dumpSha = "", paid = "";
beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "abig-recovery-"));
  const d = await setupDb(DB, { before: FIRST }); db = d.owner;
  // The database as it was before Phase 1, with the runner's own record of what is applied, and some financial history.
  await db.query("CREATE TABLE schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())");
  for (const n of readdirSync(join(root, "prisma/migrations")).filter((x) => x < FIRST && !x.endsWith(".toml")))
    await db.query("INSERT INTO schema_migrations (name, checksum) VALUES ($1,$2)", [n, createHash("sha256").update(readFileSync(join(root, "prisma/migrations", n, "migration.sql"), "utf8")).digest("hex")]);
  await db.query("BEGIN"); paid = (await authorized(db, { amounts: [600, 400] })).id; await db.query("UPDATE companies SET is_active = false WHERE id = $1", [BEES]); await db.query("COMMIT");
  // What the release gate asks for, done in the application before the release; 1b shows the gate.
  await verifyDetails(db);
  before = await contents(db); beforeGuards = await safeguards(db);
});
afterAll(async () => { await db?.end(); if (dir) rmSync(dir, { recursive: true, force: true }); });

describe("the recovery procedure", () => {
  it("1. backs up before migrating, and proves the backup by restoring it", async () => {
    dump = join(dir, "before.dump"); backup(DB, dump); dumpSha = sha(dump);
    expect(statSync(dump).size).toBeGreaterThan(50_000); expect(run(tool("pg_restore"), ["--list", dump]).out).toMatch(/TABLE DATA public audit_events/);
    expect(await restore(dump, RESTORED)).toMatchObject({ status: 0 });
    const c = await open(RESTORED);
    try { expect(await contents(c)).toEqual(before); expect(await safeguards(c)).toBe(beforeGuards); } finally { await c.end(); }
  });

  it("1b. the release gate: over details that were never verified or were rejected the runner applies nothing at all, names them, and goes on when they are verified", async () => {
    expect(await restore(dump, FAILED)).toMatchObject({ status: 0 });
    const c = await open(FAILED);
    try {
      const x = protectAccountNumber("100077778888"); await c.query("BEGIN"); await actAs(c, user.meron); const d = await fn(c, "supplier_bank_detail_add", S_HAWASSA, "Awash", x.last4, x.enc) as string; await c.query("COMMIT"); const was = await contents(c), guards = await safeguards(c);
      for (const status of ["PENDING", "REJECTED"]) {
        if (status === "REJECTED") { await c.query("BEGIN"); await actAs(c, user.dawit); await c.query("UPDATE supplier_bank_details SET status = 'REJECTED', rejection_reason = 'Not theirs' WHERE id = $1", [d]); await c.query("COMMIT"); }
        const now = status === "PENDING" ? was : await contents(c), r = migrate(FAILED); expect(r.status).toBe(1); expect(r.out).toMatch(/STOP: 1 version\(s\) of payment details were never verified or were rejected[\s\S]*Nothing was applied/); expect(r.out).toContain(d); expect(r.out).not.toMatch(/applying|7777/);
        expect(migrate(FAILED, "--status").out).toMatch(new RegExp(`pending\\s+${FIRST}`)); expect(await contents(c)).toEqual(now); expect(await safeguards(c)).toBe(guards);
      }
      const y = protectAccountNumber("100077779999"); await c.query("BEGIN"); await actAs(c, user.meron); await fn(c, "supplier_bank_detail_add", S_HAWASSA, "Awash", y.last4, y.enc); await c.query("COMMIT"); expect(migrate(FAILED).status).toBe(1);   // replaced, but not by verified ones
      await verifyDetails(c); expect(migrate(FAILED)).toMatchObject({ status: 0 }); expect((await rows(c, "SELECT status FROM supplier_bank_details WHERE id = $1", [d]))[0].status).toBe("REJECTED"); expect(await rows(c, "SELECT DISTINCT status FROM supplier_bank_details WHERE is_current")).toEqual([{ status: "VERIFIED" }]);
    } finally { await c.end(); }
  });

  it("2. shows what is pending, applies it once, and verifies it", async () => {
    expect(migrate(DB, "--status").out).toMatch(new RegExp(`pending\\s+${FIRST}[\\s\\S]*pending\\s+${SECOND}[\\s\\S]*pending\\s+${THIRD}`));
    const r = migrate(DB); expect(r).toMatchObject({ status: 0 }); expect(r.out).toContain(`applying ${FIRST} ... done`); expect(r.out).toContain(`applying ${SECOND} ... done`); expect(r.out).toContain(`applying ${THIRD} ... done`); expect(r.out).toContain(`applying ${FOURTH} ... done`); for (const m of PHASE_2) expect(r.out).toContain(`applying ${m} ... ready`); expect(r.out).toContain("committed: 5 migrations together");   // the destination model is applied as one
    expect(migrate(DB, "--status").out).not.toContain("pending"); expect(migrate(DB).out).not.toContain("applying");
    // Every financial and access record is what it was; only the activation columns and one audit row per company are new.
    const after = await contents(db, ["companies", "audit_events", "schema_migrations", "company_setup_baseline", "recurring_destination_history", ...LETTER_TABLES, ...ACCOUNT_TABLES, "payment_credit_requests", "permissions", "role_permissions"], ["schedule_held_version", ...DESTINATION_COLUMNS, ...LETTER_COLUMNS]);   // the tables and columns the later migrations add; what they hold is tested in destinations-migration.test.ts
    const { companies: _c, audit_events: _a, schema_migrations: _m, permissions: _p, role_permissions: _rp, ...rest } = before; expect(after).toEqual(rest);
    // Permissions: only the two letter template permissions are new, granted to the Finance Manager role (the System Administrator acts by its own rights). The
    // letter migration's two wording permissions are removed again by 20261127000100_standard_letter_wording (the standard wording is saved without approval).
    expect((await rows(db, "SELECT code FROM permissions WHERE code LIKE 'letter_%' ORDER BY 1")).map((r2) => r2.code)).toEqual(["letter_template:approve", "letter_template:edit"]);
    expect(await rows(db, "SELECT r.code AS role, p.code AS perm FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id WHERE p.code LIKE 'letter_%' ORDER BY 1, 2")).toEqual([{ role: "FINANCE_MANAGER", perm: "letter_template:approve" }, { role: "FINANCE_MANAGER", perm: "letter_template:edit" }]);
    expect(await contents(db, [], [])).toMatchObject({ permissions: expect.stringMatching(/^34:/), role_permissions: expect.stringMatching(/^58:/) });   // 28 + 2 letter + 2 payment credit + 2 credit request, and 49 + 2 letter + 4 payment credit (Finance Manager and Owner) + 3 credit request (request: Accountant; approve: Finance Manager and Owner)
    expect(await rows(db, "SELECT is_active, count(*)::int n, bool_and(activated_at = created_at AND activated_by IS NULL AND activation_version = 0) ok FROM companies GROUP BY 1 ORDER BY 1")).toEqual([{ is_active: false, n: 1, ok: true }, { is_active: true, n: 3, ok: true }]);
    expect((await rows(db, "SELECT count(*)::int n FROM audit_events WHERE action = 'COMPANY_ACTIVATION_BACKFILLED'"))[0].n).toBe(4);
    // BEES is deactivated here, so one of the seed's known gaps (its people) is not an active company's.
    expect((await violations(db)).map((r2) => [r2.name, Number(r2.violations)])).toEqual([["active company without three different people for the three steps", 1]]);
  });

  it("2b. a failure in one of the five destination migrations leaves none of them applied: the old control is all there, the earlier application goes on; after the cause is removed it goes on", async () => {
    expect(await restore(dump, FAILED)).toMatchObject({ status: 0 });
    const c = await open(FAILED);
    try {
      await c.query("CREATE FUNCTION wf_confirm_destination(uuid, integer) RETURNS integer LANGUAGE sql AS 'SELECT 1'");
      const r = migrate(FAILED); expect(r.status).toBe(1); expect(r.out).toContain(`applying ${FOURTH} ... done`); expect(r.out).toMatch(new RegExp(`applying ${PHASE_2[2]} \.\.\. FAILED`)); expect(r.out).not.toContain(PHASE_2[3]); expect(r.out).toContain("Nothing of these 5 migrations was applied");
      expect((await rows(c, "SELECT name FROM schema_migrations WHERE name >= $1", [PHASE_2[0]]))).toEqual([]); expect(await rows(c, "SELECT 1 FROM pg_type WHERE typname = 'destination_type'")).toEqual([]);
      // None of the five: the old control (one verified row, who may set it) is all there, and none of the new one. Phase 1's migrations stay applied.
      expect(await rows(c, "SELECT (SELECT count(*)::int FROM pg_indexes WHERE indexname = 'supplier_bank_one_verified') o, (SELECT count(*)::int FROM pg_policies WHERE policyname = 'bank_verify') p, has_column_privilege('abig_app','supplier_bank_details','status','UPDATE') u, (SELECT count(*)::int FROM information_schema.columns WHERE column_name = 'is_current') n, (SELECT count(*)::int FROM pg_trigger WHERE tgenabled = 'D' AND NOT tgisinternal) d")).toEqual([{ o: 1, p: 1, u: true, n: 0, d: 0 }]);
      await c.query("DROP FUNCTION wf_confirm_destination(uuid, integer)");
      expect(migrate(FAILED)).toMatchObject({ status: 0 }); expect(await safeguards(c)).toBe(await safeguards(db));
    } finally { await c.end(); }
  });

  it("3. a migration that fails changes nothing of its own, names itself, and goes on after the cause is removed", async () => {
    expect(await restore(dump, FAILED)).toMatchObject({ status: 0 });
    const c = await open(FAILED);
    try {
      await c.query("CREATE TABLE company_setup_baseline (x int)");                                            // something unexpected is in the way
      const r = migrate(FAILED); expect(r.status).toBe(1); expect(r.out).toContain(`applying ${FIRST} ... done`); expect(r.out).toMatch(new RegExp(`applying ${SECOND} \\.\\.\\. FAILED[\\s\\S]*already there; stopping before anything is changed`));
      expect((await rows(c, "SELECT name FROM schema_migrations WHERE name >= $1", [FIRST])).map((x) => x.name)).toEqual([FIRST]);     // the one before it stays applied
      expect(await rows(c, "SELECT 1 FROM information_schema.columns WHERE table_name = 'companies' AND column_name = 'activation_version'")).toEqual([]);
      expect(await rows(c, "SELECT 1 FROM pg_trigger WHERE tgname = 'users_setup_lock'")).toEqual([]);
      await c.query("DROP TABLE company_setup_baseline");                                                      // decision: the cause is understood and removed, so go forward
      expect(migrate(FAILED)).toMatchObject({ status: 0 }); expect(await safeguards(c)).toBe(await safeguards(db)); expect((await violations(c)).length).toBe(1);
    } finally { await c.end(); }
  });

  it("4. restores the verified backup into a new database when going forward is not possible; the old database is left for examination", async () => {
    expect(sha(dump)).toBe(dumpSha);
    expect(await restore(dump, RESTORED)).toMatchObject({ status: 0 });
    const c = await open(RESTORED);
    try {
      expect(await contents(c)).toEqual(before); expect(await safeguards(c)).toBe(beforeGuards);
      expect((await rows(c, "SELECT workflow_state::text s FROM payment_requests WHERE id = $1", [paid]))[0].s).toBe("AUTHENTICATED");
      await c.query("BEGIN"); expect(await fails(c, "UPDATE audit_events SET action = 'X'")).toMatch(/./); expect(await fails(c, "DELETE FROM approval_events")).toMatch(/./); await c.query("ROLLBACK");     // history is append-only again
      expect(migrate(RESTORED, "--status").out).toMatch(new RegExp(`pending\\s+${FIRST}`)); expect(migrate(RESTORED)).toMatchObject({ status: 0 });
      expect(await safeguards(c)).toBe(await safeguards(db));
      expect((await rows(db, "SELECT count(*)::int n FROM audit_events"))[0].n).toBeGreaterThan(0);              // the migrated one was not touched
    } finally { await c.end(); }
  });

  it("5. a backup taken after activations keeps them: statuses, versions, activation history, financial records and the safeguards", async () => {
    await db.query("BEGIN"); await actAs(db, user.admin);
    const id = (await fn(db, "admin_create_company", "RECOV", "Recovery PLC", "REC-000001", "+251911000001")) as string;
    const acct = await fn(db, "register_bank_account", id, "Awash Bank", "Recovery account", "1111", null, 0); expect(acct).toBeTruthy();
    for (const [n, role] of [["a", "ACCOUNTANT"], ["b", "FINANCE_MANAGER"], ["c", "OWNER"]]) {
      const u = (await rows(db, "INSERT INTO users (email, full_name) VALUES ($1,'Recovery Person') RETURNING id", [`${n}@recovery.test`]))[0].id;
      const m = (await rows(db, "INSERT INTO company_memberships (company_id, user_id) VALUES ($1,$2) RETURNING id", [id, u]))[0].id; await db.query("INSERT INTO membership_roles (membership_id, role_id) SELECT $1, id FROM roles WHERE code = $2", [m, role]);
    }
    await db.query(ACTIVATE, [id]); await db.query(DEACTIVATE, [id]); await db.query(REACTIVATE, [id]); await db.query("COMMIT");
    const now = await contents(db), file = join(dir, "after.dump"); backup(DB, file);
    expect(await restore(file, LATER)).toMatchObject({ status: 0 });
    const c = await open(LATER);
    try {
      expect(await contents(c)).toEqual(now); expect(await safeguards(c)).toBe(await safeguards(db));
      expect(await rows(c, "SELECT is_active, activated_by, activation_version FROM companies WHERE id = $1", [id])).toEqual([{ is_active: true, activated_by: user.admin, activation_version: 3 }]);
      expect((await rows(c, "SELECT action FROM audit_events WHERE entity_id = $1 ORDER BY action", [id])).map((r) => r.action)).toEqual(["COMPANY_ACTIVATED", "COMPANY_CREATED", "COMPANY_DEACTIVATED", "COMPANY_REACTIVATED"]);
      expect((await violations(c)).length).toBe(1); expect(migrate(LATER, "--status").out).not.toContain("pending");
      // The safeguards work in the restored database, not only exist.
      await c.query("BEGIN"); await c.query("UPDATE company_memberships SET revoked_at = now() WHERE user_id = (SELECT id FROM users WHERE email = 'b@recovery.test')"); await expect(c.query("COMMIT")).rejects.toThrow(/would lose part of its setup/);
      await c.query("BEGIN"); expect(await fails(c, "UPDATE companies SET activated_at = now() WHERE id = $1", [id])).toMatch(/activation record cannot be changed/); await c.query("ROLLBACK");
      expect(Number((await rows(c, "SELECT current_balance b FROM company_bank_accounts WHERE id = $1", [AWASH]))[0].b)).toBe(Number((await rows(db, "SELECT current_balance b FROM company_bank_accounts WHERE id = $1", [AWASH]))[0].b));
      expect((await rows(c, "SELECT is_active a FROM companies WHERE id = $1", [ASKU]))[0].a).toBe(true);
    } finally { await c.end(); }
  });

  it("6. the uploaded files: backed up by the real script, proved against their checksums, restored, and compared with the database that names them", async () => {
    const store = join(dir, "storage"), back = join(dir, "backups"), again = join(dir, "storage-restored"); for (const d of [store, back, again]) mkdirSync(d);
    // Files as the application stores them: a random name, and the size and checksum in the database.
    const put = (data: Buffer) => { const key = randomBytes(32).toString("hex"); writeFileSync(join(store, key), data); return { key, size: data.length, sum: createHash("sha256").update(data).digest("hex") }; };
    const invoice = put(Buffer.from("%PDF-1.4 a test invoice")), logo = put(randomBytes(4096)); writeFileSync(join(store, "left-by-an-interrupted-upload"), "x");
    // The attachments made by the earlier steps name files that were never written: they are the missing ones below.
    const kept = await rows(db, "SELECT object_key FROM attachments"); expect(kept.length).toBeGreaterThan(0);
    const att = await (async () => {
      await db.query("BEGIN"); await actAs(db, user.meron); const draft = await mk(db, user.meron, { amounts: [10], noDocument: true });
      const id = (await rows(db, "INSERT INTO attachments (request_id, kind, object_key, filename, mime_type, size_bytes, sha256, uploaded_by) VALUES ($1,'SUPPORTING',$2,'invoice.pdf','application/pdf',$3,$4,$5) RETURNING id", [draft, invoice.key, invoice.size, invoice.sum, user.meron]))[0].id as string;
      await db.query("INSERT INTO company_logos (company_id, object_key, mime_type, size_bytes, sha256, width, height, uploaded_by) VALUES ($1,$2,'image/png',$3,$4,100,100,$5)", [ASKU, logo.key, logo.size, logo.sum, user.admin]);
      await db.query("COMMIT"); return id;
    })();
    const verify = (folder: string, name = DB) => run(process.execPath, [join(root, "ops/verify-files.mjs")], { MIGRATION_DATABASE_URL: urlFor(name), STORAGE_DIR: folder });
    const first = verify(store); expect(first.status).toBe(1); expect(first.out).toContain(`${kept.length + 2} files named by the database: 2 as recorded, ${kept.length} not. 1 file(s) nothing names.`);

    const b = script("backup.sh", { MIGRATION_DATABASE_URL: urlFor(DB), BACKUP_DIR: unix(back), STORAGE_DIR: unix(store) }); expect(b.out).toContain("Backup written"); expect(b.status).toBe(0);
    const made = readdirSync(back).sort(); expect(made.map((f) => f.replace(/\d{8}T\d{6}Z/, "STAMP"))).toEqual(["SHA256SUMS-STAMP", "abig-db-STAMP.dump", "abig-files-STAMP.tar.gz", "abig-manifest-STAMP.txt"]);
    for (const line of readFileSync(join(back, made[0]), "utf8").trim().split("\n")) { const [sum, file] = line.split(/\s+\*?/); expect(sha(join(back, file))).toBe(sum); }

    // Everything on the server is lost: a new database and a new folder from the backup alone.
    expect(await restore(join(back, made[1]), LATER)).toMatchObject({ status: 0 });
    expect(run(BASH, ["-c", `tar -C '${unix(again)}' -xzf '${unix(join(back, made[2]))}'`]).status).toBe(0);
    expect(readdirSync(again).sort()).toEqual(readdirSync(store).sort()); for (const f of readdirSync(store)) expect(sha(join(again, f))).toBe(sha(join(store, f)));
    const c = await open(LATER); try { expect(await contents(c)).toEqual(await contents(db)); } finally { await c.end(); }
    expect(verify(again, LATER).out).toBe(first.out);                                                                          // the same files as recorded, the same ones missing
    // A file changed or lost on the way is found, and named by its record only.
    writeFileSync(join(again, invoice.key), "%PDF-1.4 a test invoicX"); const changed = verify(again, LATER); expect(changed.status).toBe(1); expect(changed.out).toContain(`different  attachment ${att}`); expect(changed.out).not.toContain("invoice.pdf");
    rmSync(join(again, logo.key)); expect(verify(again, LATER).out).toMatch(/missing    company logo/);
  });
});
