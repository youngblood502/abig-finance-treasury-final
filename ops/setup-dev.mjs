#!/usr/bin/env node
// One-step DEVELOPMENT setup of the Payment Management System (PMS) on a developer's PC (Windows, Linux or macOS). Never for a server: use ops/install-server.sh there.
//
//   cd <application folder>   (the root of a clone of the app repository, or abig-finance/ in the parent working repository)
//   node ops/setup-dev.mjs
//
// Needs Node.js 20.9+ (22 recommended; Next.js 16 needs 20.9) and a local PostgreSQL 18 server (and its postgres password). It installs the packages if needed, creates
// .env (or uses the one that is there), creates the database, applies the migrations, and on an empty database offers the demo companies, people
// and requests with the password demo-password-2026 (or creates a first administrator instead). Safe to run again: it never overwrites .env and
// never loads demo data into a database that already has people.
//
// Without questions: POSTGRES_PASSWORD=... node ops/setup-dev.mjs --yes   (also uses DB_HOST, DB_PORT, DB_NAME when set; loads the demo data)
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ENV = join(root, ".env");
const args = process.argv.slice(2);
const YES = args.includes("--yes");
if (args.some((a) => a !== "--yes")) { console.error(`Unknown option: ${args.filter((a) => a !== "--yes").join(" ")}. Use --yes or nothing.`); process.exit(2); }

const step = (n, s) => console.log(`\n\x1b[1m==> ${n}/5 ${s}\x1b[0m`);
const ok = (s) => console.log(`    ok: ${s}`);
const warn = (s) => console.log(`    WARNING: ${s}`);
const die = (s) => { console.error(`\n\x1b[1mSETUP STOPPED:\x1b[0m ${s}`); process.exit(1); };
process.on("unhandledRejection", (e) => die(e?.message ?? String(e)));
const interactive = process.stdin.isTTY && !YES;

function prompt(q, hidden) {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  rl.on("SIGINT", () => { process.stdout.write("\n"); process.exit(130); });   // Ctrl+C stops the setup instead of hanging the prompt
  if (hidden) rl._writeToOutput = (s) => { if (s.startsWith(q)) process.stdout.write(q); else if (/[\r\n]/.test(s)) process.stdout.write("\n"); };
  return new Promise((res) => rl.question(q, (a) => { rl.close(); res(a); }));
}
const ask = async (q, def = "") => (interactive ? (await prompt(`    ${q}${def ? ` [${def}]` : ""}: `)).trim() : "") || def;
const askHidden = (q) => prompt(`    ${q}: `, true);
const yesno = async (q, def) => /^y/i.test(await ask(`${q} (y/n)`, def ? "y" : "n"));
/** KEY=VALUE lines of a .env file; # comments and blank lines ignored, surrounding quotes removed. */
const parseEnv = (text) => Object.fromEntries(text.split(/\r?\n/).filter((l) => /^[A-Z_][A-Z0-9_]*=/.test(l)).map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).trim().replace(/^(['"])(.*)\1$/, "$2")]; }));
const node = (script, argv, env) => spawnSync(process.execPath, [join("ops", script), ...argv], { cwd: root, stdio: "inherit", env: { ...process.env, ...env } }).status === 0;

// ---------------------------------------------------------------- 1. Tools
step(1, "Checking Node.js and the packages");
if (process.env.NODE_ENV === "production") die("NODE_ENV is production. This script is for development only.");
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 20 || (major === 20 && minor < 9)) die(`Node.js ${process.versions.node} is too old: install Node.js 22 (20.9 at least) from https://nodejs.org and run this again.`);
ok(`Node.js ${process.versions.node}`);
if (!existsSync(join(root, "node_modules", "pg")) || !existsSync(join(root, "node_modules", "next"))) {
  console.log("    Installing the packages (npm ci), a few minutes the first time ...");
  if (spawnSync("npm ci", { cwd: root, stdio: "inherit", shell: true }).status !== 0) die("npm ci failed; read the messages above. (On Windows: stop 'npm run dev' and editors that lock node_modules, then run this again.)");
}
ok("packages installed");
const { default: pg } = await import("pg");

// ---------------------------------------------------------------- 2. .env
step(2, "Configuration (.env)");
let created = false;
if (existsSync(ENV)) {
  ok(".env exists and is used as it is");
} else {
  const example = join(root, ".env.example");
  if (!existsSync(example)) die(".env.example is missing; run this from a full copy of the repository.");
  if (!interactive && process.env.POSTGRES_PASSWORD === undefined) die("no .env yet and no terminal to ask in. Run it in a terminal, or with: POSTGRES_PASSWORD=... node ops/setup-dev.mjs --yes");
  console.log("    Your local PostgreSQL 18 server:");
  const host = process.env.DB_HOST || await ask("Host", "localhost");
  const port = process.env.DB_PORT || await ask("Port", "5432");
  const db = process.env.DB_NAME || await ask("Database name (created if missing)", "abig");
  const pw = process.env.POSTGRES_PASSWORD ?? await askHidden("Password of the 'postgres' user (not shown)");
  const skipSignIn = await yesno("Skip the sign-in screen while developing (signed in as a demo accountant)?", true);
  const pwApp = randomBytes(24).toString("hex"), pwAuth = randomBytes(24).toString("hex"), pwWorker = randomBytes(24).toString("hex");
  const hp = `${host.includes(":") ? `[${host}]` : host}:${port}/${db}`;
  const values = {
    MIGRATION_DATABASE_URL: `postgresql://postgres:${encodeURIComponent(pw)}@${hp}`,
    DATABASE_URL: `postgresql://abig_app:${pwApp}@${hp}`, AUTH_DATABASE_URL: `postgresql://abig_auth:${pwAuth}@${hp}`, WORKER_DATABASE_URL: `postgresql://abig_worker:${pwWorker}@${hp}`,
    APP_DB_PASSWORD: pwApp, AUTH_DB_PASSWORD: pwAuth, WORKER_DB_PASSWORD: pwWorker,
  };
  const text = readFileSync(example, "utf8").split(/\r?\n/).map((l) => {
    const k = l.match(/^([A-Z_][A-Z0-9_]*)=/)?.[1];
    if (k && k in values) return `${k}=${values[k]}`;
    if (k === "DEV_USER_ID" && !skipSignIn) return `# ${l}`;
    return l;
  }).join("\n").replace(/^# Local development\. Copy to \.env\./m, "# Local development. Created by ops/setup-dev.mjs. Never commit this file.");
  writeFileSync(ENV, text, { mode: 0o600, flag: "wx" });   // wx: never replaces a .env that appeared meanwhile
  created = true;
  ok(".env created with new passwords for the three application roles");
}
const env = parseEnv(readFileSync(ENV, "utf8"));
for (const k of ["MIGRATION_DATABASE_URL", "DATABASE_URL", "AUTH_DATABASE_URL", "WORKER_DATABASE_URL"]) if (!env[k]) die(`.env has no ${k}. Compare it with .env.example.`);
if (env.MIGRATION_DATABASE_URL.includes("CHANGE_ME")) die("MIGRATION_DATABASE_URL in .env still says CHANGE_ME: put your local postgres password there (or delete .env and run this again to be asked).");

// ---------------------------------------------------------------- 3. Database
step(3, "Database");
let url;
try { url = new URL(env.MIGRATION_DATABASE_URL); } catch { die("MIGRATION_DATABASE_URL in .env is not a valid URL (a special character in the password must be %-encoded)."); }
const host = url.hostname.replace(/^\[|\]$/g, ""), port = url.port || "5432", dbName = decodeURIComponent(url.pathname.slice(1));
if (!["localhost", "127.0.0.1", "::1"].includes(host)) die(`.env points at ${host}. This script only sets up a database on this PC.`);
if (port === "55432") die("port 55432 is the automated tests' own server (npm run testdb:*). Use your normal local PostgreSQL server.");
if (!/^[a-z_][a-z0-9_]*$/.test(dbName)) die(`the database name '${dbName}' must be lower-case letters, digits and _.`);
for (const k of ["DATABASE_URL", "AUTH_DATABASE_URL", "WORKER_DATABASE_URL"]) {
  try { const u = new URL(env[k]); if (u.port !== url.port || u.pathname !== url.pathname) warn(`${k} points at another server or database than MIGRATION_DATABASE_URL.`); } catch { die(`${k} in .env is not a valid URL.`); }
}
const admin = new URL(url); admin.pathname = "/postgres";
const c = new pg.Client({ connectionString: admin.toString() });
try { await c.connect(); }
catch (e) {
  die(e.code === "ECONNREFUSED" ? `no PostgreSQL server answers on ${host}:${port}. Install PostgreSQL 18 (https://www.postgresql.org/download/) and start it.`
    : e.code === "28P01" ? "the postgres password is wrong. Correct it in MIGRATION_DATABASE_URL in .env (or delete .env and run this again)." : `cannot connect: ${e.message}`);
}
try {
  const version = Number((await c.query("SHOW server_version_num")).rows[0].server_version_num);
  if (Math.floor(version / 10000) !== 18) die(`this PostgreSQL server is version ${Math.floor(version / 10000)}; PMS needs PostgreSQL 18.`);
  ok("PostgreSQL 18 answers");
  if (created) {
    const roles = (await c.query("SELECT string_agg(rolname, ', ') AS r FROM pg_roles WHERE rolname IN ('abig_app','abig_auth','abig_worker')")).rows[0].r;
    if (roles) {
      warn(`this PostgreSQL server already has the roles ${roles} (from another ABIG database). Roles belong to the whole server:`);
      warn("the migration step gives them the new passwords in .env, so any other .env on this PC that uses them stops working.");
      if (!(await yesno("Continue and change their passwords?", false))) {
        unlinkSync(ENV);   // the .env made a moment ago: otherwise the next run would use it and change the passwords without asking
        die("stopped; nothing was changed. Copy your other .env (it names the same roles), change the database name in its four URLs, and run this again; or run this again and answer yes.");
      }
    }
  }
  if ((await c.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName])).rowCount) ok(`database ${dbName} exists`);
  else { await c.query(`CREATE DATABASE "${dbName}"`); ok(`database ${dbName} created`); }
} finally { await c.end(); }

// ---------------------------------------------------------------- 4. Migrations
step(4, "Building the tables (migrations)");
if (!node("migrate.mjs", [], env)) die("the migrations stopped; read the message above (manual §18.3).");

// ---------------------------------------------------------------- 5. Demo data or a first administrator
step(5, "Demo data");
const d = new pg.Client({ connectionString: env.MIGRATION_DATABASE_URL }); await d.connect();
let demo = false, loaded = false, people = 0;
try {
  // The migrations create one inactive system user (system@abig.invalid) for automatic actions: it is not a person.
  const { total, test } = (await d.query("SELECT count(*)::int AS total, count(*) FILTER (WHERE email LIKE '%@abig.test')::int AS test FROM users WHERE email NOT LIKE '%@abig.invalid'")).rows[0];
  people = total;
  if (total === 0) {
    if (await yesno("The database is empty. Load the demo companies, people and requests?", true)) {
      // Both files in one transaction: a failure leaves the database empty, so this can simply be run again.
      try {
        await d.query("BEGIN");
        for (const f of ["seed.sql", "demo.sql"]) await d.query(readFileSync(join(root, "prisma", f), "utf8"));
        await d.query("COMMIT");
      } catch (e) { await d.query("ROLLBACK").catch(() => {}); die(`the demo data could not be loaded, nothing of it was kept: ${e.message}`); }
      ok("loaded prisma/seed.sql and prisma/demo.sql");
      demo = loaded = true;
    }
  } else if (test === total) { ok("demo data is already loaded"); demo = true; }
  else ok(`the database already has ${total} people; no demo data loaded`);
} finally { await d.end(); }
if (loaded && !node("demo-passwords.mjs", [], env)) warn("the demo passwords could not be set: run  node --env-file=.env ops/demo-passwords.mjs");

let adminCreated = false;
if (!demo && people === 0) {
  // No demo data and nobody in the database: without a first administrator nobody could sign in.
  const email = process.env.ADMIN_EMAIL || await ask("Email of a first system administrator (Enter to skip)");
  if (email) {
    const name = process.env.ADMIN_NAME || await ask("Full name", "Administrator");
    adminCreated = node("bootstrap-admin.mjs", [email, name], env);
    if (!adminCreated) warn("the administrator could not be created; see the message above.");
  }
  if (!adminCreated) ok("no administrator created. Later: node --env-file=.env ops/bootstrap-admin.mjs you@company.com \"Your Name\"");
}

const devUser = !!env.DEV_USER_ID && env.DEV_AUTO !== "off";   // the same test as src/lib/session.ts
if (devUser && !demo) warn("DEV_USER_ID in .env names a demo person, who is not in this database. Comment out that line in .env, or the app cannot sign you in.");
console.log(`
=====================================================================
 Ready. Start the app with:

   npm run dev

 and open http://localhost:3000${devUser && demo ? "\n You are signed in automatically as a demo accountant (DEV_USER_ID in .env).\n Comment out that line in .env to use the real sign-in screen." : ""}${demo ? "\n Demo sign-ins: e.g. admin@abig.test, meron@abig.test, dawit@abig.test, kebede@abig.test\n Password for all of them: demo-password-2026  (list: docs/TEST-GUIDE.md)" : ""}${adminCreated ? "\n Sign in with the administrator's email and the temporary password shown above." : ""}

 Optional, to send notifications (printed in its window without SMTP):
   npm run build:worker
   node --env-file=.env dist/worker.js
=====================================================================`);
