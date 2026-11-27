import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "pg";
import { hashPassword } from "../../ops/hash.mjs";
import { buildIsolated, isolatedNextEnv, standaloneEnvFiles } from "../../ops/build-isolated.mjs";
import { ADMIN_URL, rows, setupDb, urlFor, user } from "../helpers";
import { Browser, type Page } from "./browser";

// Company onboarding, done as people do it: four people sign in to the running application in a real browser and use its screens. Nothing is put into the
// database on the way except the administrator's first password; the database is only read, to confirm what the screens did.
// Run with `npm run test:e2e`. It needs the isolated test server (npm run testdb:start) and Chrome or Edge.
const DB = "abig_test_e2e", root = join(__dirname, "../..");
const NAME = "Sheger Trading PLC", OTHER = "Second Setup PLC";
vi.setConfig({ testTimeout: 300_000, hookTimeout: 600_000 });
let owner: Client, app: ChildProcess, browser: Browser, base = "", files = "", log = "";
let admin: Page, accountant: Page, manager: Page, chief: Page;
const password = () => `Aa1-${randomBytes(12).toString("base64url")}`;   // made for this run, in this database only, and never printed
const passwords = { admin: password(), accountant: password(), manager: password(), chief: password() };
const people = { accountant: { name: "Almaz Accountant", email: "almaz@e2e.test", role: "Accountant" }, manager: { name: "Fasil Manager", email: "fasil@e2e.test", role: "Finance Manager" }, chief: { name: "Owen Owner", email: "owen@e2e.test", role: "Owner" } };
const shots = process.env.E2E_SCREENSHOTS; if (shots) mkdirSync(shots, { recursive: true });
const shot = async (p: Page, name: string) => { if (shots) await p.screenshot(join(shots, `${name}.png`)); };

beforeAll(async () => {
  // An application left running by an interrupted run would still be using this test database.
  const c = new Client({ connectionString: ADMIN_URL }); await c.connect(); await c.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1", [DB]); await c.end();
  const d = await setupDb(DB); owner = d.owner;
  await owner.query("ALTER ROLE abig_auth LOGIN PASSWORD 'auth'");
  await owner.query("UPDATE users SET password_hash = $2 WHERE id = $1", [user.admin, await hashPassword(passwords.admin)]);
  files = mkdtempSync(join(tmpdir(), "abig-e2e-files-"));
  const port = await new Promise<number>((ok) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const p = (s.address() as { port: number }).port; s.close(() => ok(p)); }); });
  base = `http://localhost:${port}`;
  // Every database variable names this test database or nothing that answers, and every other setting of .env is replaced, so none of its values is used.
  const env: Record<string, string> = isolatedNextEnv({ ...process.env }, { DATABASE_URL: urlFor(DB, ["abig_app", "app"]), AUTH_DATABASE_URL: urlFor(DB, ["abig_auth", "auth"]), WORKER_DATABASE_URL: urlFor(DB, ["abig_worker", "w"]) });
  Object.assign(env, { NODE_ENV: "production", APP_URL: base, APP_ENCRYPTION_KEY: randomBytes(32).toString("base64"), MAIL_ENCRYPTION_KEY: randomBytes(32).toString("base64"), STORAGE_DIR: files,
    SMTP_URL: "", MAIL_FROM: "", DEV_USER_ID: "", DEV_AUTO: "off", REQUIRE_MFA: "false", NEXT_TELEMETRY_DISABLED: "1", TEST_ADMIN_URL: "" });
  // The production build, made now from this code: the real sign-in (no development shortcut), secure cookies and the content security policy.
  const next = join(root, "node_modules/next/dist/bin/next"), built = buildIsolated({ worker: false });
  if (built.status !== 0) throw new Error("the application did not build:\n" + built.output.slice(-3000));
  if (standaloneEnvFiles().length) throw new Error("the build folder holds a copy of an .env file");
  app = spawn(process.execPath, [next, "start", "-p", String(port)], { cwd: root, env: env as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"] });
  for (const out of [app.stdout!, app.stderr!]) out.on("data", (x) => { log += x; if (process.env.E2E_VERBOSE) process.stderr.write(x); });
  for (let i = 0; ; i++) { try { await fetch(base + "/login"); break; } catch { if (i > 240) throw new Error("the application did not start:\n" + log.slice(-2000)); await new Promise((r) => setTimeout(r, 500)); } }
  browser = await Browser.open();
  [admin, accountant, manager, chief] = [await browser.person(base), await browser.person(base), await browser.person(base), await browser.person(base)];
});
afterAll(async () => {
  await browser?.close();
  if (app?.pid) await new Promise<void>((r) => { app.once("exit", () => r()); if (process.platform === "win32") spawn("taskkill", ["/PID", String(app.pid), "/T", "/F"], { stdio: "ignore" }); else app.kill(); setTimeout(r, 10_000); });
  await owner?.end(); if (files) rmSync(files, { recursive: true, force: true });
});

async function signIn(p: Page, email: string, pw: string) {
  await p.go("/login"); await p.fill("email", email); await p.fill("password", pw); await p.click("Sign in");
  await p.until("signing in", async () => !(await p.url()).startsWith("/login"), 120_000); await p.ready();
}
/** Signs in with the temporary password and replaces it on the screen that asks for it, as a new person must. */
async function firstSignIn(p: Page, who: keyof typeof people, temporary: string) {
  await signIn(p, people[who].email, temporary);
  await p.sees("Your administrator gave you a temporary password"); await p.ready();
  await p.fill("current", temporary); await p.fill("next", passwords[who]); await p.fill("again", passwords[who]); await p.click("Change password");
  await p.sees("Password changed", 120_000);
}
const companies = async () => { await admin.go("/admin?tab=companies"); await admin.sees("Add a company"); };
const openCompany = async (name: string) => { await companies(); await admin.click("Edit", { within: name }); await admin.sees("Company name"); };
const status = async (name: string) => { await companies(); return admin.js<string>(`[...document.querySelectorAll("tr")].find((r) => r.innerText.includes(${JSON.stringify(name)}))?.innerText.replace(/\\s+/g, " ") ?? ""`); };
const company = async (name = NAME) => (await rows(owner, "SELECT id, is_active, activated_at, activated_by, activation_version FROM companies WHERE legal_name = $1", [name]))[0];
const audit = async (id: string) => (await rows(owner, "SELECT action FROM audit_events WHERE entity_id = $1 AND entity_type = 'COMPANY' ORDER BY occurred_at", [id])).map((r) => r.action as string);
const temporary: Record<string, string> = {};

/** Adds a person on the people screen, keeps their temporary password, and gives them a role in a company on their own screen. */
async function addPerson(who: string, p: { name: string; email: string; role: string }, into: string, alsoOffered?: string) {
  await admin.go("/admin?tab=users"); await admin.click("Add a person"); await admin.fill("name", p.name); await admin.fill("email", p.email); await admin.click("Create with a temporary password");
  await admin.sees("Temporary password"); await admin.sees("Shown once");
  temporary[who] = await admin.until("the temporary password", () => admin.js<string | null>(`(/:\\s*(\\S+)$/.exec([...document.querySelectorAll("[role=status] b")].map((e) => e.innerText).find((t) => /password/i.test(t) && (t.includes(${JSON.stringify(p.name)}) || t.includes(${JSON.stringify(p.email)}))) ?? "") ?? [])[1] ?? null`));
  await admin.go("/admin?tab=users"); await admin.click("Open", { within: p.email }); await admin.sees("Add to company"); await admin.ready();
  const offered = await admin.options("company"); expect(offered).toContain(into); if (alsoOffered) expect(offered).toContain(alsoOffered);
  await admin.choose("company", into);
  await admin.js(`(() => { const f = [...document.querySelectorAll("form")].find((x) => x.querySelector("select[name=company]") && x.innerText.includes("Add to company")); const l = [...f.querySelectorAll("label")].find((x) => x.innerText.trim().startsWith(${JSON.stringify(p.role)})); l.querySelector("input[type=checkbox]").click(); })()`);
  await admin.click("Add to company", { sel: "button" }); await admin.sees("Roles saved."); await admin.sees(p.role);
  expect(await admin.js<string>("location.search")).not.toContain("msg=");   // finding 8: a same-page save does not redirect
}

describe("company onboarding in the browser", () => {
  it("1-2. an administrator signs in and adds a company, which starts as setup required", async () => {
    await signIn(admin, "admin@abig.test", passwords.admin);
    for (const [code, name, tin] of [["SHEGER", NAME, "0912345678"], ["SECOND", OTHER, "0912345679"]]) {
      await companies(); await admin.click("Add a company"); await admin.fill("code", code); await admin.fill("name", name); await admin.fill("tin", tin); await admin.fill("phone", "+251911000222");
      await admin.click("Add company"); await admin.sees("Company added. It is inactive until its setup is complete and it is activated.");
    }
    expect(await status(NAME)).toMatch(/SHEGER .* Setup required/);
    await openCompany(NAME);
    for (const m of ["an active bank account or Telebirr wallet that it owns", "a person who can create payment requests (Accountant)", "a person who can verify payment requests (Finance Manager)", "a person who can authenticate payment requests (Owner)"]) await admin.sees(m);
    expect(await admin.count("button", "Activate")).toBe(0); expect(await admin.count("button", "Reactivate")).toBe(0);
    await shot(admin, "1-setup-required");
    expect(await company()).toMatchObject({ is_active: false, activated_at: null, activation_version: 0 });
  });

  it("4. the administrator adds three people and gives each a role in the company, on the person's screen", async () => {
    for (const [who, p] of Object.entries(people)) await addPerson(who, p, `${NAME} (setup required)`);
    await openCompany(NAME); await admin.sees("Still missing:");
    expect(await admin.js<string[]>(`[...document.querySelectorAll("[role=dialog] section ul li")].map((e) => e.innerText)`)).toEqual(["the company needs an active bank account or Telebirr wallet that it owns; an account it only uses does not count"]);
    expect(await admin.count("button", "Activate")).toBe(0);
  });

  it("7a. while it is in setup, its Accountant is offered no company to create a request for", async () => {
    await firstSignIn(accountant, "accountant", temporary.accountant);
    await accountant.go("/requests/new"); await accountant.sees("You can only create requests for a company where you are an Accountant.");
    expect(await accountant.count("button", "Save as draft")).toBe(0);
    await shot(accountant, "2-accountant-no-company");
  });

  it("3. its Owner registers the company's own account, on the accounts screen", async () => {
    await firstSignIn(chief, "chief", temporary.chief);
    await chief.go("/accounts"); await chief.click("Register an account");
    expect(await chief.options("owner")).toEqual([NAME]);
    await chief.fill("label", "Sheger main account"); await chief.fill("bank", "Test Bank"); await chief.fill("account_number", "000000000000"); await chief.click("Register");
    await chief.sees("Account registered."); await chief.sees("Sheger main account");
    expect((await rows(owner, "SELECT count(*)::int n FROM company_bank_accounts WHERE account_owner_company(id) = $1", [(await company()).id]))[0].n).toBe(1);
  });

  it("5-6. the administrator activates it; the screen, the record and the audit trail agree", async () => {
    await openCompany(NAME); await admin.sees("Its setup is complete."); await shot(admin, "3-ready-to-activate");
    await admin.click("Activate"); await admin.sees(`Activate ${NAME}?`); await admin.click("Activate");
    await admin.sees("Company activated. It can now create payment requests.");
    expect(await status(NAME)).toMatch(/SHEGER .* Active/);
    await openCompany(NAME); await admin.sees(/Activated .* by System Admin\./); await shot(admin, "4-active");
    const c = await company(); expect(c).toMatchObject({ is_active: true, activated_by: user.admin, activation_version: 1 }); expect(c.activated_at).toBeInstanceOf(Date);
    expect(await audit(c.id)).toEqual(["COMPANY_CREATED", "COMPANY_ACTIVATION_CHECKED", "COMPANY_ACTIVATED"]);
    await admin.go("/reports?r=audit"); await admin.sees("company activated"); await admin.sees("company activation checked"); await shot(admin, "5-audit");
  });

  it("once active, its Accountant can create a request", async () => {
    await accountant.go("/requests/new"); await accountant.sees("Who is paid"); await accountant.ready();
    if (await accountant.js<boolean>(`document.querySelector('[name=payee_mode][value=one_time]') && !document.querySelector('[name=payee_mode][value=one_time]').checked`)) await accountant.js(`document.querySelector('[name=payee_mode][value=one_time]').click()`);
    await accountant.fill("ot_name", "Walk-in Supplier"); await accountant.choose("ot_class", "Business"); await accountant.choose("ot_type", "Bank account"); await accountant.fill("ot_bank", "Test Bank"); await accountant.fill("ot_account_number", "000000000002");
    await accountant.choose("account", "Sheger main account");
    await accountant.until("the amount", () => accountant.js<boolean>(`(() => { const l = [...document.querySelectorAll("label")].find((x) => /^(Amount before VAT|Total amount)/.test(x.innerText.trim()) && x.querySelector("input:not([type=hidden]):not([type=radio])")); if (!l) return false; const e = l.querySelector("input:not([type=hidden]):not([type=radio])"); e.focus(); e.select(); return true; })()`));
    await (accountant as unknown as { send(m: string, p: object): Promise<unknown> }).send("Input.insertText", { text: "1000" });
    if (await accountant.js<boolean>(`document.querySelector("[name=vat_rate_id]")?.value === ""`)) { const o = (await accountant.options("vat_rate_id")).find((x) => /%/.test(x))!; await accountant.choose("vat_rate_id", o); }
    await accountant.setDate("due", "2099-01-01");
    await accountant.click("Save as draft"); await accountant.until("the draft", async () => /^\/requests\/[0-9a-f-]{36}/.test(await accountant.url()), 120_000); await accountant.ready();
    expect((await rows(owner, "SELECT workflow_state::text s FROM payment_requests WHERE debtor_company_id = $1", [(await company()).id])).map((r) => r.s)).toEqual(["DRAFT"]);
    await shot(accountant, "6-draft");
  });

  it("decision 4: the screens refuse to break the active company's setup, and say why", async () => {
    await admin.go("/admin?tab=users"); await admin.click("Open", { within: people.manager.email }); await admin.sees("Company access"); await admin.ready();
    await admin.click("Remove", { within: NAME }); await admin.sees(`Remove ${NAME} access?`); await admin.click("Remove access");
    await admin.sees("is active and would lose part of its setup"); await admin.sees("Finance Manager"); await shot(admin, "7-removal-refused");
    expect((await rows(owner, "SELECT company_setup_failed($1) f", [(await company()).id]))[0].f).toEqual([]);
  });

  it("decision 2: a details form left open while the status changes does not change the status, and an old status button is refused", async () => {
    const second = await browser.person(base); await signIn(second, "admin@abig.test", passwords.admin);
    await second.go("/admin?tab=companies"); await second.click("Edit", { within: NAME }); await second.sees("Company name");          // opened while active
    await openCompany(NAME); await admin.click("Deactivate"); await admin.sees(`Deactivate ${NAME}?`); await admin.click("Deactivate");
    await admin.sees("Company deactivated. Its scheduled requests are held until it is reactivated.");
    await second.fill("phone", "+251911000333"); await second.click("Save"); await second.sees("Company saved.");
    expect(await company()).toMatchObject({ is_active: false, activation_version: 2 });
    // The other administrator's page still shows Deactivate from an even older moment: reactivate meanwhile, then press it.
    await openCompany(NAME); await admin.click("Reactivate"); await admin.sees(`Reactivate ${NAME}?`); await admin.click("Reactivate"); await admin.sees("Company reactivated.");
    await second.go("/admin?tab=companies"); await second.click("Edit", { within: NAME }); await second.click("Deactivate"); await second.sees(`Deactivate ${NAME}?`);
    await openCompany(NAME); await admin.click("Deactivate"); await admin.sees(`Deactivate ${NAME}?`); await admin.click("Deactivate"); await admin.sees("Company deactivated.");
    await second.click("Deactivate"); await second.sees("status was changed since you opened the page"); await shot(second, "8-old-page-refused");
    expect(await company()).toMatchObject({ is_active: false, activation_version: 4 });
  });

  it("7b. deactivated: its Accountant is offered nothing, and the draft made before cannot be submitted", async () => {
    await accountant.go("/requests/new"); await accountant.sees("You can only create requests for a company where you are an Accountant.");
    const id = (await rows(owner, "SELECT id FROM payment_requests WHERE debtor_company_id = $1", [(await company()).id]))[0].id;
    await accountant.go(`/requests/${id}`); await accountant.click("Submit and reserve funds"); await accountant.sees(/Submit PR-\d+\?/); await accountant.click("Submit and reserve funds");
    await accountant.sees(/not active, so it cannot create or submit payment requests/i); await shot(accountant, "9-submit-refused");
    expect((await rows(owner, "SELECT workflow_state::text s FROM payment_requests WHERE id = $1", [id]))[0].s).toBe("DRAFT");
  });

  it("8. setup required and deactivated are different on the screens, and neither becomes active by taking people (P20)", async () => {
    expect(await status(NAME)).toMatch(/SHEGER .* Inactive/); expect(await status(OTHER)).toMatch(/SECOND .* Setup required/);
    await openCompany(NAME); await admin.sees("People and roles can be added and corrected; that does not reactivate it."); expect(await admin.count("button", "Reactivate")).toBe(1); expect(await admin.count("button", "Activate")).toBe(0); await shot(admin, "10-deactivated");
    await openCompany(OTHER); await admin.sees("It cannot create payment requests until it is activated. Still missing:"); expect(await admin.count("button", "Reactivate")).toBe(0);
    await addPerson("helper", { name: "Hiwot Helper", email: "hiwot@e2e.test", role: "Finance Manager" }, `${NAME} (deactivated)`, `${OTHER} (setup required)`);
    await admin.sees("company deactivated"); expect(await status(NAME)).toMatch(/SHEGER .* Inactive/); await shot(admin, "11-added-while-deactivated");
    expect(await company()).toMatchObject({ is_active: false, activation_version: 4 });
  });

  it("reactivated with its setup complete, its Accountant is offered it again; the whole history is in the audit trail", async () => {
    await openCompany(NAME); await admin.click("Reactivate"); await admin.sees(`Reactivate ${NAME}?`); await admin.click("Reactivate"); await admin.sees("Company reactivated.");
    expect(await status(NAME)).toMatch(/SHEGER .* Active/);
    expect(await audit((await company()).id)).toEqual(["COMPANY_CREATED", "COMPANY_ACTIVATION_CHECKED", "COMPANY_ACTIVATED", "COMPANY_DEACTIVATED", "COMPANY_UPDATED", "COMPANY_ACTIVATION_CHECKED", "COMPANY_REACTIVATED", "COMPANY_DEACTIVATED", "COMPANY_ACTIVATION_CHECKED", "COMPANY_REACTIVATED"]);
    await accountant.go("/requests/new"); await accountant.sees("Who is paid");
    await firstSignIn(manager, "manager", temporary.manager); await manager.go("/approvals"); await manager.sees("Approvals");
  });

  const openPerson = async (email: string) => { await admin.go("/admin?tab=users"); await admin.click("Open", { within: email }); await admin.sees("Sign-in and status"); await admin.ready(); };
  const deactivate = async (p: { name: string; email: string }, why: string) => { await openPerson(p.email); await admin.click("Deactivate"); await admin.sees(`Deactivate ${p.name}?`); await admin.fill("reason", why); };
  it("P21: deactivating someone no company depends on deactivates no company", async () => {
    await deactivate({ name: "Hiwot Helper", email: "hiwot@e2e.test" }, "Left the company"); await admin.sees("No active company depends on them."); await admin.click("Deactivate");
    await admin.sees(/User deactivated and signed out everywhere\.(?! Also)/); expect(await status(NAME)).toMatch(/SHEGER .* Active/);
  });
  it("P21: deactivating its only Owner deactivates the company with them, said before and after; they are signed out at once", async () => {
    await chief.go("/accounts"); await chief.sees("Sheger main account");
    await deactivate(people.chief, "Suspected misuse"); await admin.sees("These companies depend on them and are deactivated at the same moment."); await admin.sees(NAME); await shot(admin, "12-deactivate-required-person");
    await admin.click("Deactivate"); await admin.sees(`Also deactivated, because they depend on them: ${NAME}.`); await shot(admin, "13-company-deactivated-with-them");
    expect(await status(NAME)).toMatch(/SHEGER .* Inactive/); await chief.go("/accounts"); await chief.sees("Sign in");
    const e = (await rows(owner, "SELECT metadata m FROM audit_events WHERE entity_id = $1 AND action = 'COMPANY_DEACTIVATED' ORDER BY occurred_at DESC LIMIT 1", [(await company()).id]))[0].m; expect(e).toMatchObject({ automatic: true, cause: "PERSON_DEACTIVATED", lost: ["AUTHORIZER"] });
    await accountant.go("/requests/new"); await accountant.sees("You can only create requests for a company where you are an Accountant.");
    await openCompany(NAME); await admin.sees("It cannot be reactivated until its setup is complete again. Missing:"); await admin.sees("a person who can authenticate payment requests (Owner)"); expect(await admin.count("button", "Reactivate")).toBe(0); await shot(admin, "14-cannot-reactivate-yet");
  });
  it("P20: a new Owner is added while it is deactivated; then, and only then, it is reactivated by its own button", async () => {
    await addPerson("second", { name: "Selamawit Owner", email: "selamawit@e2e.test", role: "Owner" }, `${NAME} (deactivated)`);
    expect(await status(NAME)).toMatch(/SHEGER .* Inactive/);
    await openCompany(NAME); await admin.click("Reactivate"); await admin.sees(`Reactivate ${NAME}?`); await admin.click("Reactivate"); await admin.sees("Company reactivated."); expect(await status(NAME)).toMatch(/SHEGER .* Active/);
    await openPerson(people.chief.email); await admin.click("Reactivate"); await admin.sees(`Reactivate ${people.chief.name}?`); await admin.click("Reactivate"); await admin.sees("User reactivated."); expect(await status(NAME)).toMatch(/SHEGER .* Active/);
    await admin.go("/reports?r=audit"); await admin.sees("role given"); await admin.sees("membership added"); await shot(admin, "15-audit");
  });

  it("the pages raised no error in the browser", () => { expect(browser.problems.filter((p) => !/React DevTools|favicon|Failed to load resource/.test(p))).toEqual([]); });
});
