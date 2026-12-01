import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Client } from "pg";
import { hashPassword } from "../../ops/hash.mjs";
import { ASKU, AWASH, BD_HAWASSA, CBE, rows, S_HAWASSA, user } from "../helpers";
import { startApp, signIn, type App } from "./app";
import type { Page } from "./browser";

// Where payments go (ABIG-PMS Phase 2), done as people do it: an Accountant, a Finance Manager and an Owner of ASKU in a real browser, on the running application.
// The database is only read, to confirm what the screens did.
const DB = "abig_test_e2e_destinations";
vi.setConfig({ testTimeout: 300_000, hookTimeout: 600_000 });
let app: App, owner: Client, meron: Page, dawit: Page, kebede: Page;
const pw = { meron: "", dawit: "", kebede: "" };
const shots = process.env.E2E_SCREENSHOTS; if (shots) mkdirSync(shots, { recursive: true });
const shot = async (p: Page, name: string) => { if (shots) await p.screenshot(join(shots, `d-${name}.png`)); };
const state = async (id: string) => (await rows(owner, "SELECT workflow_state::text s, destination_type::text t, destination_review dr, supplier_bank_detail_id d, one_time_payee_id o, bank_reference b FROM payment_requests WHERE id = $1", [id]))[0];
const current = async (kind: string) => (await rows(owner, "SELECT id, telebirr_short_code c, version v FROM supplier_bank_details WHERE supplier_id = $1 AND kind = $2 AND is_current", [S_HAWASSA, kind]))[0];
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
async function newRequest(method = "Transfer", to?: string) {
  await meron.go("/requests/new"); await meron.sees("Who is paid"); await meron.ready(); await payee(meron, "Hawassa Packaging PLC");
  if (method !== "Transfer") await meron.choose("payment_method", method);
  if (to) await meron.choose("destination", to);
  await meron.choose("account", "ASKU Awash"); await amount(meron, "1000"); await meron.click("Save and submit (reserve funds)"); return opened(meron);
}
const panel = async (p: Page) => { await p.go("/suppliers"); await p.click("Details", { within: "Hawassa Packaging PLC" }); await p.sees("Payment details"); await p.ready(); };
async function enterCode(code: string) { await panel(meron); await meron.choose("kind", "Telebirr short code"); await meron.fill("short_code", code); await meron.click("Save payment details"); }
async function verify(id: string) { await dawit.go(`/requests/${id}`); await dawit.click("Verify"); await dawit.sees("The funds stay reserved"); await dawit.click("Verify"); await dawit.sees("Verified."); }
async function authenticate(id: string) { await kebede.go(`/requests/${id}`); await kebede.click("Authenticate"); await kebede.sees("It can no longer be cancelled"); await kebede.click("Authenticate"); await kebede.sees("Authenticated. The amount was debited"); }

beforeAll(async () => {
  app = await startApp(DB); owner = app.owner;
  for (const [k, id] of [["meron", user.meron], ["dawit", user.dawit], ["kebede", user.kebede]] as const) { pw[k] = `Aa1-${randomBytes(12).toString("base64url")}`; await owner.query("UPDATE users SET password_hash = $2 WHERE id = $1", [id, await hashPassword(pw[k])]); }
  [meron, dawit, kebede] = [await app.browser.person(app.base), await app.browser.person(app.base), await app.browser.person(app.base)];
  for (const [k, p] of [["meron", meron], ["dawit", dawit], ["kebede", kebede]] as const) await signIn(p, (await rows(owner, "SELECT email FROM users WHERE id = $1", [user[k]]))[0].email, pw[k]);
});
afterAll(async () => { await app?.stop(); });

let id = "", second = "", third = "";
describe("where payments go, in the browser", () => {
  it("an Accountant enters a short code: refused with a space, current at once without; nobody is offered to verify anything (DM2)", async () => {
    await enterCode("88 99"); await meron.sees("without spaces"); expect(await current("TELEBIRR_SHORT_CODE")).toBeUndefined();
    await enterCode("889900"); await meron.sees("They are the current ones now."); expect((await current("TELEBIRR_SHORT_CODE")).c).toBe("889900");
    await panel(meron); await meron.sees("Telebirr short code 889900"); await meron.sees("Current"); await shot(meron, "1-supplier");
    for (const p of [meron, dawit]) { await panel(p); expect([await p.count("button", "Verify"), await p.count("button", "Reject")]).toEqual([0, 0]); }
    expect((await rows(owner, "SELECT payload->'recipients' r FROM notification_outbox WHERE event_type = 'SUPPLIER_DESTINATION_CHANGED'"))[0].r.sort()).toEqual([user.dawit, user.yared].sort());
  });
  it("the same number for another payee is accepted and warned of, without saying whose (DM7)", async () => {
    await meron.go("/suppliers"); await meron.click("Details", { within: "Addis Hardware Traders" }); await meron.sees("Payment details"); await meron.ready();
    await meron.choose("kind", "Telebirr short code"); await meron.fill("short_code", "889900"); await meron.click("Save payment details"); await meron.sees("already recorded for another payee or account"); await shot(meron, "2-shared-number");
  });
  it("a request form offers what the method can reach, preselects a supplier's short code, and nothing where there is none (DM8)", async () => {
    await meron.go("/requests/new"); await meron.sees("Who is paid"); await meron.ready(); await payee(meron, "Hawassa Packaging PLC");
    expect(await selected(meron, "destination")).toBe("Telebirr short code 889900");
    expect((await meron.options("destination")).some((x) => /mobile/i.test(x))).toBe(false); await shot(meron, "3-form");
    await meron.choose("payment_method", "Cash"); expect(await selected(meron, "destination")).toBe("no field"); await meron.choose("payment_method", "Cheque"); expect(await selected(meron, "destination")).toBe("no field");
    await owner.query("BEGIN"); await owner.query("SELECT set_config('app.user_id', $1, true)", [user.meron]); const s = (await rows(owner, "INSERT INTO suppliers (legal_name, created_by) VALUES ('Bank Only PLC',$1) RETURNING id", [user.meron]))[0].id; await owner.query("INSERT INTO company_suppliers (company_id, supplier_id, created_by) VALUES ($1,$2,$3)", [ASKU, s, user.meron]); await owner.query("SELECT supplier_bank_detail_add($1,'CBE','5566','v1:x')", [s]); await owner.query("COMMIT");
    await meron.go("/requests/new"); await meron.ready(); await payee(meron, "Bank Only PLC"); expect(await selected(meron, "destination")).toMatch(/^Choose where it goes/); expect(await meron.options("destination")).toHaveLength(2);
  });
  it("to the short code, all the way: the reviewers see where it goes before they act", async () => {
    id = await newRequest(); expect(await state(id)).toMatchObject({ s: "RESERVED", t: "TELEBIRR_SHORT_CODE" });
    await dawit.go("/approvals"); const no = (await rows(owner, "SELECT request_no n FROM payment_requests WHERE id = $1", [id]))[0].n; await dawit.click("Review", { within: no }); await dawit.sees("Telebirr short code 889900"); await shot(dawit, "4-review");
    second = await newRequest("Transfer", "Bank account"); third = await newRequest();
    await verify(id); await authenticate(id); expect((await state(id)).s).toBe("AUTHENTICATED");
  });
  it("the details change: the request keeps them, says so, and cannot be sent or approved (DM2)", async () => {
    await enterCode("889911"); await meron.sees("They are the current ones now.");
    await meron.go(`/requests/${id}`); await meron.sees("no longer the payee's current ones"); await meron.sees("Telebirr short code 889911"); expect(await meron.count("button", "Save payment details")).toBe(0); await shot(meron, "5-outdated");
    await dawit.go(`/requests/${third}`); await dawit.sees("no longer the payee's current ones"); await dawit.click("Verify"); await dawit.sees("The funds stay reserved"); await dawit.click("Verify"); await dawit.sees("no longer the payee's current ones"); expect((await state(third)).s).toBe("RESERVED");
    await meron.go("/requests"); await meron.sees("Payment details changed");
  });
  it("authorized: the Accountant chooses, it is held, two others verify and authorize it, and only then it is sent (DM1, DM10, DM11)", async () => {
    const debit = async () => (await rows(owner, "SELECT current_balance::text c, reserved_balance::text r FROM company_bank_accounts WHERE id = $1", [AWASH]))[0], before = await debit();
    await dawit.go(`/requests/${id}`); expect(await dawit.count("button", "Change where it goes")).toBe(0);
    await meron.go(`/requests/${id}`); await meron.click("Change where it goes"); await meron.choose("detail", "Telebirr short code"); await meron.fill("reason", "The supplier has a new code"); await meron.click("Change the destination"); await meron.sees("Destination changed. The payment is held"); expect(await state(id)).toMatchObject({ s: "AUTHENTICATED", dr: "REVERIFY" }); await shot(meron, "6-held");
    expect(await meron.count("button", "Save payment details")).toBe(0);
    // Its voucher is not payable and names nobody who did not review this destination; the list says it is held.
    await meron.go(`/requests/${id}/print`); await meron.sees("NOT PAYABLE: the payment is held."); expect(await meron.js<string>(`document.querySelector(".voucher-signatures").innerText`)).not.toMatch(/Dawit|Kebede/); await shot(meron, "12-voucher-held");
    await meron.go("/requests"); await meron.sees("Held");
    await dawit.go(`/requests/${id}`); await dawit.click("Verify the new details"); await dawit.sees("Whoever chose them cannot verify them"); await dawit.click("Verify"); await dawit.sees("New payment details verified.");
    await kebede.go(`/requests/${id}`); await kebede.click("Authorize the details"); await kebede.sees("The payment can then be sent"); await kebede.click("Authorize"); await kebede.sees("Payment details authorized again."); expect(await debit()).toEqual(before);
    await meron.go(`/requests/${id}`); await meron.fill("bank_reference", "FT-E2E-1"); await meron.click("Save payment details"); await meron.sees("Payment details saved."); expect((await state(id)).b).toBe("FT-E2E-1");
    // Finding 8: the save stays on the page (no redirect to ?msg=) and the page shows the saved value from the refreshed data.
    expect(await meron.js<string>("location.pathname + location.search")).toBe(`/requests/${id}`);
    expect(await meron.js<string>(`document.querySelector("[name=bank_reference]")?.value ?? ""`)).toBe("FT-E2E-1");
    await meron.go(`/requests/${id}/print`); await meron.sees("PAYMENT VOUCHER"); expect(await meron.js<string>("document.body.innerText")).not.toMatch(/NOT PAYABLE/); expect(await meron.js<string>(`document.querySelector(".voucher-signatures").innerText`)).toMatch(/Dawit[\s\S]*Kebede/);
    expect(await meron.count("button", "Change where it goes")).toBe(0);
  });
  it("sent once: the record removed and the details changed, its destination still cannot be changed, and it says why (DM11)", async () => {
    await meron.go(`/requests/${id}`); await meron.sees("Once saved, where this payment goes can no longer be changed"); await meron.fill("bank_reference", ""); await meron.click("Save payment details"); await meron.sees("Payment details saved."); expect((await state(id)).b).toBeNull();
    await enterCode("889922"); await meron.sees("They are the current ones now."); await meron.go(`/requests/${id}`); await meron.sees("This payment was recorded or ticked as sent before"); expect(await meron.count("button", "Change where it goes")).toBe(0);
  });
  // Rejected details can no longer be current (supplier_bank_details_current_verified_chk), so the earlier application's rejected version is an older one that a request still points to.
  it("details that were rejected in the earlier application: named in the queue and on the request, never offered in the form, not listed as current", async () => {
    const d = (await current("TELEBIRR_SHORT_CODE")).id; const r = await newRequest("Transfer", "Telebirr short code");
    await owner.query("ALTER TABLE supplier_bank_details DISABLE TRIGGER USER"); await owner.query("UPDATE supplier_bank_details SET is_current = false, status = 'REJECTED', rejection_reason = 'Not theirs' WHERE id = $1", [d]); await owner.query("ALTER TABLE supplier_bank_details ENABLE TRIGGER USER");
    try {
      await expect(owner.query("UPDATE supplier_bank_details SET is_current = true WHERE id = $1", [d])).rejects.toThrow();
      await dawit.go("/approvals"); await dawit.sees("Was rejected"); await dawit.go(`/requests/${r}`); await dawit.sees("Was rejected"); await meron.go("/requests/new"); await meron.ready(); await payee(meron, "Hawassa Packaging PLC"); expect((await meron.options("destination")).some((x) => /was rejected/.test(x))).toBe(false);
      // The supplier's panel lists its current details only: the rejected version is not among them, so it is neither shown nor offered for deactivation there.
      await panel(dawit); await dawit.sees("Entered by"); expect(await dawit.js<string>("document.body.innerText")).not.toMatch(/Was rejected/); await shot(dawit, "13-rejected");
    } finally { await owner.query("ALTER TABLE supplier_bank_details DISABLE TRIGGER USER"); await owner.query("UPDATE supplier_bank_details SET status = NULL, rejection_reason = NULL, is_current = true WHERE id = $1", [d]); await owner.query("ALTER TABLE supplier_bank_details ENABLE TRIGGER USER"); }
  });
  it("reserved: the Accountant changes it to the bank account and it waits for verification again; another keeps its code, which is confirmed", async () => {
    await meron.go(`/requests/${second}`); await meron.click("Change where it goes"); await meron.choose("detail", "Telebirr short code"); await meron.fill("reason", "Pay the code instead"); await meron.click("Change the destination"); await meron.sees("Destination changed. The request goes back"); expect(await state(second)).toMatchObject({ s: "RESERVED", t: "TELEBIRR_SHORT_CODE" });
    await dawit.go(`/requests/${third}`); await dawit.click("Confirm the earlier details"); await dawit.sees("Confirming them is your verification"); await dawit.click("Confirm them"); await dawit.sees("The earlier payment details are confirmed."); expect((await state(third)).s).toBe("VERIFIED"); await shot(dawit, "7-confirmed");
    await authenticate(third); expect((await state(third)).s).toBe("AUTHENTICATED");
  });
  it("a one-time payee: class and kind are chosen; corrected by a new entry, and back to verification", async () => {
    await meron.go("/requests/new"); await meron.ready(); await meron.js(`document.querySelector('[name=payee_mode][value=one_time]').click()`); await meron.fill("ot_name", "Walk-in Trader");
    await meron.choose("ot_class", "Individual"); expect(await selected(meron, "ot_type")).toMatch(/^Choose where it goes/); expect((await meron.options("ot_type")).some((x) => /mobile/i.test(x))).toBe(false);
    await meron.choose("ot_class", "Business"); expect(await selected(meron, "ot_type")).toBe("Telebirr short code"); await meron.fill("ot_short_code", "303030"); await shot(meron, "8-one-time");
    await meron.choose("account", "ASKU Awash"); await amount(meron, "500"); await meron.click("Save and submit (reserve funds)"); const o = await opened(meron), was = await state(o); expect(was).toMatchObject({ s: "RESERVED", t: "TELEBIRR_SHORT_CODE" });
    await verify(o); await meron.go(`/requests/${o}`); await meron.click("Correct the payee's details"); await meron.sees("What was entered before stays on record."); await meron.fill("ot_short_code", "313131"); await meron.fill("reason", "Wrong code"); await meron.click("Save the corrected details"); await meron.sees("Corrected. The request goes back");
    const now = await state(o); expect(now.s).toBe("RESERVED"); expect(now.o).not.toBe(was.o); expect(await rows(owner, "SELECT id, telebirr_short_code c, replaces_id r FROM one_time_payees WHERE id = ANY($1) ORDER BY created_at, replaces_id NULLS FIRST", [[was.o, now.o]])).toEqual([{ id: was.o, c: "303030", r: null }, { id: now.o, c: "313131", r: was.o }]);
    await meron.go(`/requests/${o}`); await meron.sees("Telebirr short code 313131"); await meron.sees("Business."); await shot(meron, "9-corrected");
  });
  it("numbers: the account that is not shared shows its eye, the shared one does not to someone without full access (DM4); branch and bank names are entered", async () => {
    await owner.query("UPDATE company_bank_accounts SET account_number_enc = 'v1:AAAA' WHERE id = ANY($1)", [[AWASH, CBE]]);
    await meron.go("/accounts"); await meron.ready();
    const eye = (label: string) => meron.js<number>(`[...document.querySelectorAll("tr")].find((r) => r.innerText.includes(${JSON.stringify(label)})).querySelectorAll('button[aria-label="Show the full account number"]').length`);
    expect(await eye("BEES CBE current")).toBe(0); expect(await eye("ASKU Awash current")).toBeGreaterThan(0);
    await meron.click("Details", { within: "ASKU Awash current" }); await meron.sees("Branch"); await meron.fill("branch_en", "Bole"); await meron.click("Save branch"); await meron.sees("Branch saved.");
    await meron.go("/suppliers"); await meron.click("Bank names in Amharic"); await meron.sees("One list for the whole group"); await shot(meron, "10-bank-names");
    await dawit.go("/suppliers"); expect(await dawit.count("button", "Bank names in Amharic")).toBe(0);
  });
  it("at phone width nothing is wider than the screen", async () => {
    for (const path of ["/requests/new", `/requests/${second}`, "/suppliers", "/payees"]) {
      await (meron as unknown as { send(m: string, x: object): Promise<unknown> }).send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
      await meron.go(path); await meron.ready(); expect({ path, over: await meron.js<number>("document.documentElement.scrollWidth - window.innerWidth") }).toEqual({ path, over: 0 });
    }
    await shot(meron, "11-phone");
  });
  it("the pages raised no error in the browser", () => { expect(app.browser.problems.filter((p) => !/React DevTools|favicon|Failed to load resource/.test(p))).toEqual([]); });
});
void BD_HAWASSA;
