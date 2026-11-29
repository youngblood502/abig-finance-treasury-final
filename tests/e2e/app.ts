import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "pg";
import { buildIsolated, isolatedNextEnv, standaloneEnvFiles } from "../../ops/build-isolated.mjs";
import { ADMIN_URL, setupDb, urlFor } from "../helpers";
import { Browser, type Page } from "./browser";

// The running application for a browser test: the production build of this code, on a free port, against one disposable test database.
const root = join(__dirname, "../..");
export interface App { owner: Client; base: string; browser: Browser; stop: () => Promise<void> }

/** `extra` replaces settings for this run (a browser test that must encrypt data as the application does passes its APP_ENCRYPTION_KEY). */
export async function startApp(db: string, extra: Record<string, string> = {}): Promise<App> {
  // An application left running by an interrupted run would still be using this test database.
  const c = new Client({ connectionString: ADMIN_URL }); await c.connect(); await c.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1", [db]); await c.end();
  const { owner } = await setupDb(db);
  await owner.query("ALTER ROLE abig_auth LOGIN PASSWORD 'auth'");
  const files = mkdtempSync(join(tmpdir(), "abig-e2e-files-")); let log = "";
  const port = await new Promise<number>((ok) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const p = (s.address() as { port: number }).port; s.close(() => ok(p)); }); });
  const base = `http://localhost:${port}`;
  // Every database variable names this test database or nothing that answers, and every other setting of .env is replaced, so none of its values is used.
  const env: Record<string, string> = isolatedNextEnv({ ...process.env }, { DATABASE_URL: urlFor(db, ["abig_app", "app"]), AUTH_DATABASE_URL: urlFor(db, ["abig_auth", "auth"]), WORKER_DATABASE_URL: urlFor(db, ["abig_worker", "w"]) });
  Object.assign(env, { NODE_ENV: "production", APP_URL: base, APP_ENCRYPTION_KEY: randomBytes(32).toString("base64"), MAIL_ENCRYPTION_KEY: randomBytes(32).toString("base64"), STORAGE_DIR: files,
    SMTP_URL: "", MAIL_FROM: "", DEV_USER_ID: "", DEV_AUTO: "off", REQUIRE_MFA: "false", NEXT_TELEMETRY_DISABLED: "1", TEST_ADMIN_URL: "" }, extra);
  // The production build, made now from this code: the real sign-in (no development shortcut), secure cookies and the content security policy.
  const next = join(root, "node_modules/next/dist/bin/next"), built = buildIsolated({ worker: false });
  if (built.status !== 0) throw new Error("the application did not build:\n" + built.output.slice(-3000));
  if (standaloneEnvFiles().length) throw new Error("the build folder holds a copy of an .env file");
  const app: ChildProcess = spawn(process.execPath, [next, "start", "-p", String(port)], { cwd: root, env: env as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"] });
  for (const out of [app.stdout!, app.stderr!]) out.on("data", (x) => { log += x; if (process.env.E2E_VERBOSE) process.stderr.write(x); });
  for (let i = 0; ; i++) { try { await fetch(base + "/login"); break; } catch { if (i > 240) throw new Error("the application did not start:\n" + log.slice(-2000)); await new Promise((r) => setTimeout(r, 500)); } }
  const browser = await Browser.open();
  return { owner, base, browser, stop: async () => {
    await browser.close();
    if (app.pid) await new Promise<void>((r) => { app.once("exit", () => r()); if (process.platform === "win32") spawn("taskkill", ["/PID", String(app.pid), "/T", "/F"], { stdio: "ignore" }); else app.kill(); setTimeout(r, 10_000); });
    await owner.end(); rmSync(files, { recursive: true, force: true });
  } };
}

export async function signIn(p: Page, email: string, pw: string) {
  await p.go("/login"); await p.fill("email", email); await p.fill("password", pw); await p.click("Sign in");
  await p.until("signing in", async () => !(await p.url()).startsWith("/login"), 120_000); await p.ready();
}
