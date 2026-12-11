#!/usr/bin/env node
// Applies the SQL migrations in prisma/migrations in order, once each, and refuses to continue if an applied one was edited.
//   node ops/migrate.mjs            apply what is pending
//   node ops/migrate.mjs --status   show what is applied
//   node ops/migrate.mjs --baseline mark every migration as applied: only for an empty record and a database that is already built to the last migration (a restore)
// Any other word is refused. MIGRATION_LOCK_TIMEOUT (default 30s): how long a migration waits for a table before it gives up and applies nothing.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const flag = process.argv[2];
if (process.argv.length > 3 || (flag !== undefined && flag !== "--status" && flag !== "--baseline")) { console.error(`Unknown option: ${process.argv.slice(2).join(" ")}. Use no option, --status or --baseline.`); process.exit(2); }
const url = process.env.MIGRATION_DATABASE_URL;
if (!url) { console.error("Set MIGRATION_DATABASE_URL (the owner role)."); process.exit(2); }
const lockTimeout = process.env.MIGRATION_LOCK_TIMEOUT ?? "30s";
if (!/^\d+(ms|s|min)?$/.test(lockTimeout)) { console.error("MIGRATION_LOCK_TIMEOUT must look like 30s, 500ms or 2min."); process.exit(2); }
const root = join(dirname(fileURLToPath(import.meta.url)), ".."), dir = join(root, "prisma", "migrations");
const files = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const sha = (s) => createHash("sha256").update(s).digest("hex");
// The destination model (Phase 2) is released as one: all five or none, under the release gate (DM13), with the tables it reads locked from the gate to the end.
const RELEASE = ["20261125000000_destination_structure", "20261125000100_destination_routes", "20261125000200_current_destinations", "20261125000300_identifier_visibility", "20261125000400_one_time_destinations"];
// What the last migration creates: --baseline is refused on a database that does not have it. Change it with every new migration (tests/destination-defects.test.ts checks it).
const BUILT = "log_payment_reversal_denied(uuid,text)";
const preflight = () => readFileSync(join(root, "ops", "destination-preflight.sql"), "utf8").replace(/^\\set.*$/m, "");
const c = new pg.Client({ connectionString: url }); await c.connect();

/** The preflight's STOP rows, or none when the schema is past the point where they matter. */
async function stops() {
  const old = (await c.query("SELECT to_regclass('public.person_payment_details') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'supplier_bank_details' AND column_name = 'is_active') AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'supplier_bank_details' AND column_name = 'is_current') AS yes")).rows[0].yes;
  return old ? (await c.query(preflight())).rows.filter((r) => r.list.startsWith("STOP")) : [];
}
function refuse(stop) {
  const details = stop.filter((r) => / details that are /.test(r.list)).length;
  if (details) console.error(`STOP: ${details} version(s) of payment details were never verified or were rejected, and would become current.`);
  if (stop.length > details) console.error(`STOP: ${stop.length - details} request(s) cannot be moved to the destination model as they are.`);
  console.error("Nothing was applied.");
  for (const r of stop) console.error(`  ${[r.list, r.company, r.record, r.what].filter(Boolean).join(" | ")}`);
  console.error("Verify the details, or enter others and have those verified, and correct the requests, in the application; then run this again.");
  process.exit(1);
}
async function apply(names) {
  const release = names.some((n) => RELEASE.includes(n));
  try {
    await c.query("BEGIN");
    if (release) {
      await c.query("LOCK TABLE payment_requests, supplier_bank_details, person_payment_details IN SHARE ROW EXCLUSIVE MODE");
      const stop = await stops(); if (stop.length) { await c.query("ROLLBACK"); refuse(stop); }
    }
    for (const name of names) {
      process.stdout.write(`applying ${name} ... `);
      const sql = readFileSync(join(dir, name, "migration.sql"), "utf8");
      try { await c.query(sql); } catch (e) { console.log("FAILED"); throw e; }
      await c.query("INSERT INTO schema_migrations (name, checksum) VALUES ($1,$2)", [name, sha(sql)]); console.log(names.length > 1 ? "ready" : "done");
    }
    await c.query("COMMIT"); if (names.length > 1) console.log(`committed: ${names.length} migrations together`);
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    console.error(`${e.message}\n${names.length > 1 ? `Nothing of these ${names.length} migrations was applied.` : ""}`); process.exit(1);
  }
}

try {
  await c.query(`SET lock_timeout = '${lockTimeout}'`);
  await c.query("CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())");
  const applied = new Map((await c.query("SELECT name, checksum FROM schema_migrations")).rows.map((r) => [r.name, r.checksum]));
  for (const name of files) if (applied.has(name) && applied.get(name) !== sha(readFileSync(join(dir, name, "migration.sql"), "utf8"))) { console.error(`STOP: ${name} was changed after it was applied. Never edit an applied migration; add a new one.`); process.exit(1); }
  const pending = files.filter((n) => !applied.has(n));
  if (flag === "--status") { for (const n of files) console.log(`${applied.has(n) ? "applied " : "pending "} ${n}`); }
  else if (flag === "--baseline") {
    if (applied.size > 0) { console.error("STOP: --baseline is only for a database without any record of its migrations; this one has a record. Nothing was changed."); process.exit(1); }
    if (!(await c.query("SELECT to_regprocedure($1) IS NOT NULL AS yes", [`public.${BUILT}`])).rows[0].yes) { console.error(`STOP: this database is not built to the last migration (${files.at(-1)}); --baseline would mark migrations as applied that are not. Nothing was changed.`); process.exit(1); }
    for (const n of pending) { await c.query("INSERT INTO schema_migrations (name, checksum) VALUES ($1,$2)", [n, sha(readFileSync(join(dir, n, "migration.sql"), "utf8"))]); console.log(`baselined ${n}`); }
  } else {
    // The release gate, asked before anything is applied, so that the earlier application still runs when it stops. Asked again, under lock, with the release itself.
    if (pending.some((n) => RELEASE.includes(n))) { const stop = await stops(); if (stop.length) refuse(stop); }
    for (const n of pending.filter((x) => !RELEASE.includes(x) && x < RELEASE[0])) await apply([n]);
    const release = pending.filter((x) => RELEASE.includes(x)); if (release.length) await apply(release);
    for (const n of pending.filter((x) => !RELEASE.includes(x) && x > RELEASE[0])) await apply([n]);
    // Optional: give the three application roles their login passwords (safe to repeat). Use long random values.
    for (const [role, envName] of [["abig_app", "APP_DB_PASSWORD"], ["abig_auth", "AUTH_DB_PASSWORD"], ["abig_worker", "WORKER_DB_PASSWORD"]]) {
      const pw = process.env[envName]; if (!pw) continue;
      if (pw.length < 16) { console.error(`${envName} must be at least 16 characters.`); process.exit(1); }
      await c.query(`ALTER ROLE ${role} LOGIN PASSWORD ${c.escapeLiteral(pw)}`); console.log(`login enabled for ${role}`);
    }
    console.log("Database is up to date.");
  }
} finally { await c.end(); }
