import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import { ADMIN_URL, ASKU, rows, user } from "./helpers";
import { assertTestDbName } from "../ops/test-db-safety.mjs";

// The notification inbox (20261213000100) and the search correction after it (20261213000200), through the real migration runner, on a new database
// and on databases at each earlier point, including one whose record of 20261213000100 holds the checksum of an edited copy of that file.
const root = join(__dirname, "..");
const dir = join(root, "prisma/migrations");
const all = readdirSync(dir).filter((d) => !d.endsWith(".toml")).sort();
const INBOX = "20261213000100_notification_inbox", SEARCH = "20261213000200_notification_search_fields";
const sql = (m: string) => readFileSync(join(dir, m, "migration.sql"), "utf8");
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const url = (db: string) => { const u = new URL(ADMIN_URL); u.pathname = "/" + assertTestDbName(db); return u.toString(); };
const childEnv = (db: string) => {
  const base: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && ["PATH", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "HOME", "USERPROFILE"].includes(k.toUpperCase())) base[k] = v;
  return { ...base, MIGRATION_DATABASE_URL: url(db) };
};
const migrate = (db: string, ...args: string[]) => spawnSync("node", [join(root, "ops", "migrate.mjs"), ...args], { env: childEnv(db), encoding: "utf8" });

const DBS = { fresh: "abig_test_nmig_fresh", before: "abig_test_nmig_before", inbox: "abig_test_nmig_inbox", edited: "abig_test_nmig_edited" } as const;
let admin: Client; const owners: Record<string, Client> = {};

/** A database built by the runner up to (not including) `upto`, with the seed and some notifications, as one in use would be. */
async function upTo(db: string, upto: string) {
  await admin.query(`DROP DATABASE IF EXISTS ${assertTestDbName(db)}`); await admin.query(`CREATE DATABASE ${db}`);
  const c = new Client({ connectionString: url(db) }); await c.connect(); owners[db] = c;
  await c.query("CREATE TABLE schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())");
  for (const m of all.filter((x) => x < upto)) { await c.query(sql(m)); await c.query("INSERT INTO schema_migrations (name, checksum) VALUES ($1,$2)", [m, sha(sql(m))]); }
  await c.query("ALTER ROLE abig_app LOGIN PASSWORD 'app'");
  await c.query(readFileSync(join(root, "prisma/seed.sql"), "utf8"));
  await c.query(`INSERT INTO user_notifications (user_id, event_type, payload, company_id) VALUES
    ($1, 'CREDIT_REQUEST_REJECTED', '{"request_no":"PR-900001","credit_kind":"DEBIT_REVERSAL","reason":"Bank confirmed it was sent","actor_name":"Dawit"}', $2),
    ($1, 'ACCOUNT_SHORTFALL', '{"account_label":"Upgrade Account","shortfall_amount":10}', $2)`, [user.meron, ASKU]);
  return c;
}
/** Everything the two migrations define, as the catalog has it: functions (with their text and privileges), columns, indexes and constraints. */
async function shape(c: Client) {
  const fns = await rows(c, `SELECT p.oid::regprocedure::text AS sig, pg_get_functiondef(p.oid) AS def, coalesce(p.proacl::text, '') AS acl
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND (p.proname LIKE '%notification%') ORDER BY 1`);
  const cols = await rows(c, "SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'user_notifications' ORDER BY column_name");
  const idx = await rows(c, "SELECT indexdef FROM pg_indexes WHERE tablename = 'user_notifications' ORDER BY indexname");
  const chk = await rows(c, "SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = 'user_notifications'::regclass ORDER BY conname");
  return { fns, cols, idx, chk };
}
const search = (c: Client, q: string) => c.query("BEGIN").then(async () => {
  try { await c.query("SET LOCAL ROLE abig_app"); await c.query("SELECT set_config('app.user_id', $1, true)", [user.meron]);
    return (await rows(c, "SELECT event_type FROM my_notification_list('INBOX', $1, null, null, null, null, 50, 0) ORDER BY 1", [q])).map((r) => r.event_type); }
  finally { await c.query("ROLLBACK"); }
});

beforeAll(async () => {
  admin = new Client({ connectionString: ADMIN_URL }); await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${DBS.fresh}`); await admin.query(`CREATE DATABASE ${DBS.fresh}`);
  owners[DBS.fresh] = new Client({ connectionString: url(DBS.fresh) }); await owners[DBS.fresh].connect();
}, 300_000);
afterAll(async () => { for (const c of Object.values(owners)) await c.end().catch(() => {}); await admin?.end(); });

describe("the notification inbox migrations", () => {
  it("are the last two, and the inbox migration is the file that was first applied (checksum c491bb…)", () => {
    expect(all.slice(-2)).toEqual([INBOX, SEARCH]);
    expect(sha(sql(INBOX))).toBe("c491bbc95c1b8777f9afbc342d28be11ed3d0e9afc364081c516ee53fa878b42");
    expect(sql(SEARCH)).toMatch(/^CREATE FUNCTION notification_search_match\(/m);
    expect(sql(SEARCH)).not.toMatch(/\b(DROP|DELETE|TRUNCATE|UPDATE)\b/);   // changes no data and removes nothing
  });
  it("a new installation: the runner applies everything, once", () => {
    const r = migrate(DBS.fresh); expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain(`applying ${SEARCH}`);
    const again = migrate(DBS.fresh); expect(again.status).toBe(0); expect(again.stdout).not.toContain("applying");
  }, 300_000);
  it("a database from before the inbox: both apply, notifications are kept, and the result is the same as a new installation", async () => {
    const c = await upTo(DBS.before, INBOX);
    const r = migrate(DBS.before); expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain(`applying ${INBOX}`); expect(r.stdout).toContain(`applying ${SEARCH}`);
    expect((await rows(c, "SELECT count(*)::int n, count(archived_at)::int a FROM user_notifications WHERE user_id = $1", [user.meron]))[0]).toEqual({ n: 2, a: 0 });
    expect(await shape(c)).toEqual(await shape(owners[DBS.fresh]));
  }, 300_000);
  it("a database with the inbox applied: only the correction applies; search then ignores internal codes; same result as a new installation", async () => {
    const c = await upTo(DBS.inbox, SEARCH);
    expect(await search(c, "DEBIT_REVERSAL")).toEqual(["CREDIT_REQUEST_REJECTED"]);   // before: the internal code matched
    const status = migrate(DBS.inbox, "--status"); expect(status.stdout).toMatch(new RegExp(`pending\\s+${SEARCH}`)); expect(status.stdout).not.toMatch(new RegExp(`pending\\s+${INBOX}`));
    const r = migrate(DBS.inbox); expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).not.toContain(`applying ${INBOX}`); expect(r.stdout).toContain(`applying ${SEARCH}`);
    expect(await search(c, "DEBIT_REVERSAL")).toEqual([]);
    expect(await search(c, "pr-900001")).toEqual(["CREDIT_REQUEST_REJECTED"]);
    expect(await search(c, "bank confirmed")).toEqual(["CREDIT_REQUEST_REJECTED"]);
    expect(await search(c, "upgrade account")).toEqual(["ACCOUNT_SHORTFALL"]);
    expect(await search(c, "asku")).toEqual(["ACCOUNT_SHORTFALL", "CREDIT_REQUEST_REJECTED"]);
    expect(await search(c, "%")).toEqual([]);
    expect(await shape(c)).toEqual(await shape(owners[DBS.fresh]));
  }, 300_000);
  it("a database that recorded an edited copy of the inbox migration is refused until its record is put back, then upgrades like any other", async () => {
    // As the development database was: the edited file's checksum recorded, and its narrower search already installed.
    const c = await upTo(DBS.edited, SEARCH);
    const edited = sql(INBOX).replace(`-- p_search looks in what the notification says`, `-- p_search looks (edited) in what the notification says`);
    await c.query("UPDATE schema_migrations SET checksum = $2 WHERE name = $1", [INBOX, sha(edited)]);
    const refused = migrate(DBS.edited); expect(refused.status).toBe(1); expect(refused.stderr).toMatch(new RegExp(`${INBOX} was changed after it was applied`));
    expect((await rows(c, "SELECT count(*)::int n FROM schema_migrations WHERE name = $1", [SEARCH]))[0].n).toBe(0);   // nothing was done
    // The repair: the record names the file as it is (only when it still holds the edited copy's checksum), then the runner applies the correction.
    const fix = await c.query("UPDATE schema_migrations SET checksum = $3 WHERE name = $1 AND checksum = $2", [INBOX, sha(edited), sha(sql(INBOX))]);
    expect(fix.rowCount).toBe(1);
    const r = migrate(DBS.edited); expect(r.status, r.stderr).toBe(0); expect(r.stdout).toContain(`applying ${SEARCH}`);
    expect(await shape(c)).toEqual(await shape(owners[DBS.fresh]));
    expect((await rows(c, "SELECT count(*)::int n FROM user_notifications"))[0].n).toBeGreaterThanOrEqual(2);
  }, 300_000);
  it("--baseline recognises a database built to the last migration, and only that", () => {
    expect(readFileSync(join(root, "ops/migrate.mjs"), "utf8")).toContain(`const BUILT = "notification_search_match(jsonb,text)"`);
  });
});
