import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Client } from "pg";
import { hashPassword } from "../../ops/hash.mjs";
import { encryptSecret } from "../../src/lib/crypto";
import { ASKU, BD_HAWASSA, rows, S_HAWASSA, user } from "../helpers";
import { startApp, signIn, type App } from "./app";
import type { Page } from "./browser";

// Payment destination integration (ABIG-PMS Phase 4), done as people do it in a real browser on the running application: ASKU's Accountant pays a supplier with two
// bank accounts. Nothing is chosen for her; without a choice the request stays a draft and says what to do; the account she chooses is the one the request names; a
// recurring payment to a bank account needs its account chosen too. The database is only read (and given a second bank account before the browser starts).
const DB = "abig_test_e2e_request_accounts";
vi.setConfig({ testTimeout: 300_000, hookTimeout: 600_000 });
let app: App, owner: Client, meron: Page;
let first = "", second = "", company = "";
const pw = { meron: "" };
const shots = process.env.E2E_SCREENSHOTS; if (shots) mkdirSync(shots, { recursive: true });
const shot = async (p: Page, name: string) => { if (shots) await p.screenshot(join(shots, `r-${name}.png`)); };
const state = async (id: string) => (await rows(owner, "SELECT workflow_state::text s, supplier_bank_detail_id d, supplier_bank_account_id a, destination_type::text t FROM payment_requests WHERE id = $1", [id]))[0];
const selected = (p: Page, name: string) => p.js<string>(`(() => { const e = document.querySelector('main [name="${name}"], [role=dialog] [name="${name}"]'); return e ? e.options[e.selectedIndex].text : "no field"; })()`);

/** Chooses a payee in the search field, by typing its name and clicking it. */
async function payee(p: Page, name: string) {
  await p.until("the payee field", () => p.js<boolean>(`(() => { const e = document.querySelector('main [role=combobox]'); if (!e) return false; e.focus(); return true; })()`));
  await (p as unknown as { send(m: string, x: object): Promise<unknown> }).send("Input.insertText", { text: name });
  await p.until(`${name} in the list`, () => p.js<boolean>(`(() => { const o = [...document.querySelectorAll('[role=option]')].find((x) => x.innerText.startsWith(${JSON.stringify(name)})); if (!o) return false; o.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true })); return true; })()`));
}
async function amount(p: Page, value: string) {
  await p.until("the amount", () => p.js<boolean>(`(() => { const l = [...document.querySelectorAll("label")].find((x) => /^(Amount before VAT|Total amount)/.test(x.innerText.trim()) && x.querySelector("input:not([type=hidden]):not([type=radio])")); if (!l) return false; const e = l.querySelector("input:not([type=hidden]):not([type=radio])"); e.focus(); e.select(); return true; })()`));
  await (p as unknown as { send(m: string, x: object): Promise<unknown> }).send("Input.insertText", { text: value });
  if (await p.js<boolean>(`document.querySelector("[name=vat_rate_id]")?.value === ""`)) { const o = (await p.options("vat_rate_id")).find((x) => /%/.test(x))!; await p.choose("vat_rate_id", o); }
  await p.setDate("due", "2099-01-01");
}
const opened = async (p: Page) => { await p.until("the request", async () => /^\/requests\/[0-9a-f-]{36}/.test(await p.url()), 120_000); await p.ready(); return (await p.url()).split("/")[2].split("?")[0]; };
async function form() { await meron.go("/requests/new"); await meron.sees("Who is paid"); await meron.ready(); await payee(meron, "Hawassa Packaging PLC"); }

beforeAll(async () => {
  app = await startApp(DB); owner = app.owner;
  await owner.query("UPDATE banks SET name_am = 'የኢትዮጵያ ንግድ ባንክ' WHERE name = 'CBE'; UPDATE banks SET name_am = 'አዋሽ ባንክ' WHERE name = 'Awash'");
  // Hawassa Packaging's second bank account, at Awash, as an Accountant adds it on the suppliers screen (tested in vendor-bank-accounts.e2e.ts).
  await owner.query("BEGIN"); await owner.query("SELECT set_config('app.user_id', $1, true)", [user.meron]);
  const d = (await rows(owner, "SELECT supplier_bank_account_add($1,(SELECT id FROM banks WHERE name = 'Awash'),'Piassa','ፒያሳ','Hawassa Packaging PLC','0005',$2) AS id", [S_HAWASSA, encryptSecret("2000300040005")]))[0].id;
  await owner.query("COMMIT");
  second = (await rows(owner, "SELECT account_id a FROM supplier_bank_details WHERE id = $1", [d]))[0].a;
  first = (await rows(owner, "SELECT account_id a FROM supplier_bank_details WHERE id = $1", [BD_HAWASSA]))[0].a;
  company = (await rows(owner, "SELECT legal_name n FROM companies WHERE id = $1", [ASKU]))[0].n;
  pw.meron = `Aa1-${randomBytes(12).toString("base64url")}`; await owner.query("UPDATE users SET password_hash = $2 WHERE id = $1", [user.meron, await hashPassword(pw.meron)]);
  meron = await app.browser.person(app.base);
  await signIn(meron, (await rows(owner, "SELECT email FROM users WHERE id = $1", [user.meron]))[0].email, pw.meron);
});
afterAll(async () => { await app?.stop(); });

describe("choosing the bank account a payment goes to, in the browser", () => {
  it("the form offers both active accounts, masked, and preselects neither", async () => {
    await form();
    expect(await selected(meron, "destination")).toMatch(/^Choose where it goes/);
    const opts = await meron.options("destination");
    expect(opts).toHaveLength(3);
    expect(opts.some((o) => /^Bank account: Awash · አዋሽ ባንክ ••••0005 — Hawassa Packaging PLC, Piassa branch$/.test(o))).toBe(true);
    expect(opts.some((o) => /^Bank account: CBE( · \S+.*)? ••••2210/.test(o))).toBe(true);
    expect(await meron.js<string>("document.body.innerText")).not.toMatch(/2000300040005/);
    await shot(meron, "1-two-accounts");
  });
  it("submitted without a choice: saved as a draft without a destination, saying to choose the bank account", async () => {
    await form(); await meron.choose("account", "ASKU Awash"); await amount(meron, "1000");
    await meron.click("Save and submit (reserve funds)"); const id = await opened(meron);
    await meron.sees("Choose the bank account it goes to: none is chosen automatically");
    expect(await state(id)).toMatchObject({ s: "DRAFT", d: null, a: null });
    await shot(meron, "2-not-chosen");
  });
  it("the account chosen is the one the request names, all the way to the reserved funds", async () => {
    await form(); await meron.choose("destination", "Bank account: Awash · አዋሽ ባንክ ••••0005"); await meron.choose("account", "ASKU Awash"); await amount(meron, "1000");
    await meron.click("Save and submit (reserve funds)"); const id = await opened(meron);
    expect(await state(id)).toMatchObject({ s: "RESERVED", a: second, t: "BANK_ACCOUNT" });
    await meron.sees("••••0005");
    expect(first).not.toBe(second);
    await shot(meron, "3-reserved");
  });
  it("a recurring payment to a bank account needs its account chosen; the one chosen is saved", async () => {
    await meron.go("/recurring"); await meron.ready(); await meron.click("Add a recurring payment"); await meron.sees("A Draft is created on each date, in your name.");
    await meron.fill("name", "Packaging retainer");
    await meron.choose("target", `${company} · Hawassa Packaging PLC`); await meron.choose("account", `${company} · ASKU Awash`); await meron.choose("destination_type", "Bank account");
    expect(await selected(meron, "bank_account")).toMatch(/^Choose the bank account/);
    await meron.fill("amount", "2500"); await meron.setDate("next_date", "2099-01-01");
    await meron.click("Add recurring payment", { sel: "button" }); await meron.sees("choose the bank account this recurring payment goes to; none is chosen automatically");
    expect((await rows(owner, "SELECT count(*)::int n FROM recurring_payment_templates WHERE name = 'Packaging retainer'"))[0].n).toBe(0);
    await meron.go("/recurring"); await meron.ready(); await meron.click("Add a recurring payment"); await meron.sees("A Draft is created on each date, in your name.");
    await meron.fill("name", "Packaging retainer");
    await meron.choose("target", `${company} · Hawassa Packaging PLC`); await meron.choose("account", `${company} · ASKU Awash`); await meron.choose("destination_type", "Bank account");
    await meron.choose("bank_account", `${company} · Hawassa Packaging PLC · Awash · አዋሽ ባንክ ••••0005`); await meron.fill("amount", "2500"); await meron.setDate("next_date", "2099-01-01");
    await meron.click("Add recurring payment", { sel: "button" }); await meron.sees("Recurring payment added.");
    expect((await rows(owner, "SELECT supplier_bank_account_id a, company_id c FROM recurring_payment_templates WHERE name = 'Packaging retainer'"))).toEqual([{ a: second, c: ASKU }]);
    await meron.go("/recurring"); await meron.ready(); await meron.click("Details", { within: "Packaging retainer" }); await meron.sees("Awash ••••0005");
    await shot(meron, "4-recurring");
  });
});
