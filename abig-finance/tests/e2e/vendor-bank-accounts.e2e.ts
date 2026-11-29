import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Client } from "pg";
import { hashPassword } from "../../ops/hash.mjs";
import { rows, S_HAWASSA, user } from "../helpers";
import { startApp, signIn, type App } from "./app";
import type { Page } from "./browser";

// Vendor bank accounts (ABIG-PMS Phase 3), done as people do it in a real browser on the running application: ASKU's Accountant adds a second bank account to a
// supplier and corrects the first; its Finance Manager deactivates and reactivates one. The database is only read (and given the banks' Amharic names before the
// browser starts), to confirm what the screens did.
const DB = "abig_test_e2e_vendor_accounts";
vi.setConfig({ testTimeout: 300_000, hookTimeout: 600_000 });
let app: App, owner: Client, meron: Page, dawit: Page;
const pw = { meron: "", dawit: "" };
const shots = process.env.E2E_SCREENSHOTS; if (shots) mkdirSync(shots, { recursive: true });
const shot = async (p: Page, name: string) => { if (shots) await p.screenshot(join(shots, `v-${name}.png`)); };
const accounts = async () => (await rows(owner, "SELECT a.id, d.bank_name, d.bank_name_am, d.account_holder, d.account_last4, d.is_active, d.version FROM supplier_bank_accounts a JOIN supplier_bank_details d ON d.account_id = a.id AND d.is_current WHERE a.supplier_id = $1 AND a.kind = 'BANK' ORDER BY a.created_at", [S_HAWASSA]));
/** Opens Hawassa Packaging's panel on the suppliers screen. */
async function panel(p: Page) { await p.go("/suppliers"); await p.click("Details", { within: "Hawassa Packaging PLC" }); await p.sees("Bank accounts"); await p.ready(); }
/** Opens a <details> section of the open panel by its summary text, within the element containing `within` when given. */
const expand = (p: Page, summary: string, within?: string) => p.until(`"${summary}"`, () => p.js<boolean>(`(() => { const s = [...document.querySelectorAll("[role=dialog] summary")].filter((x) => x.innerText.trim() === ${JSON.stringify(summary)} && (${JSON.stringify(within ?? "")} === "" || x.closest("li")?.innerText.includes(${JSON.stringify(within ?? "")}))); if (!s[0]) return false; s[0].closest("details").open = true; return true; })()`));
/** Fills a field inside the open <details> section that contains `scope`. */
const fillIn = (p: Page, scope: string, name: string, value: string) => p.js(`(() => { const d = [...document.querySelectorAll("[role=dialog] details[open]")].find((x) => x.innerText.includes(${JSON.stringify(scope)})); const e = d.querySelector('[name="${name}"]');
  const proto = e.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, "value").set.call(e, ${JSON.stringify(value)}); e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); })()`);

beforeAll(async () => {
  app = await startApp(DB); owner = app.owner;
  await owner.query("UPDATE banks SET name_am = 'የኢትዮጵያ ንግድ ባንክ' WHERE name = 'CBE'");
  await owner.query("UPDATE banks SET name_am = 'አዋሽ ባንክ' WHERE name = 'Awash'");
  for (const [k, id] of [["meron", user.meron], ["dawit", user.dawit]] as const) { pw[k] = `Aa1-${randomBytes(12).toString("base64url")}`; await owner.query("UPDATE users SET password_hash = $2 WHERE id = $1", [id, await hashPassword(pw[k])]); }
  [meron, dawit] = [await app.browser.person(app.base), await app.browser.person(app.base)];
  for (const [k, p] of [["meron", meron], ["dawit", dawit]] as const) await signIn(p, (await rows(owner, "SELECT email FROM users WHERE id = $1", [user[k]]))[0].email, pw[k]);
});
afterAll(async () => { await app?.stop(); });

describe("vendor bank accounts in the browser", () => {
  it("the Accountant adds a second bank account: bank from the registry, branch in both languages, account holder", async () => {
    await panel(meron);
    expect((await accounts()).length).toBe(1);   // the seed's account
    await meron.sees("Holder: not recorded");
    await expand(meron, "Add a bank account");
    const bank = (await rows(owner, "SELECT id FROM banks WHERE name = 'Awash'"))[0].id;
    await fillIn(meron, "Add bank account", "bank_id", bank); await fillIn(meron, "Add bank account", "branch_en", "Piassa"); await fillIn(meron, "Add bank account", "branch_am", "ፒያሳ");
    await fillIn(meron, "Add bank account", "holder", "Hawassa Packaging PLC"); await fillIn(meron, "Add bank account", "account_number", "0131 0000 0999 9");
    await meron.click("Add bank account", { sel: "button" }); await meron.sees("Bank account added. It can be used for payments at once.");
    const list = await accounts();
    expect(list.length).toBe(2);
    expect(list[1]).toMatchObject({ bank_name: "Awash", bank_name_am: "አዋሽ ባንክ", account_holder: "Hawassa Packaging PLC", account_last4: "9999", is_active: true, version: expect.any(Number) });
    await panel(meron); await meron.sees("Awash · አዋሽ ባንክ"); await meron.sees("Branch: Piassa · ፒያሳ"); await shot(meron, "1-two-accounts");
  });

  it("the same number again is refused; a correction of the first account is a new version of it", async () => {
    await panel(meron); await expand(meron, "Add a bank account");
    const bank = (await rows(owner, "SELECT id FROM banks WHERE name = 'CBE'"))[0].id;
    await fillIn(meron, "Add bank account", "bank_id", bank); await fillIn(meron, "Add bank account", "holder", "Hawassa Packaging PLC"); await fillIn(meron, "Add bank account", "account_number", "0131000009999");
    await meron.click("Add bank account", { sel: "button" }); await meron.sees("already one of this supplier's active bank accounts");
    expect((await accounts()).length).toBe(2);
    const first = (await accounts())[0];
    await panel(meron); await expand(meron, "Correct this account", "Holder: not recorded");
    await fillIn(meron, "Save correction", "bank_id", bank); await fillIn(meron, "Save correction", "holder", "Hawassa Packaging Private Limited Company"); await fillIn(meron, "Save correction", "account_number", "1000555512210");
    await meron.click("Save correction", { sel: "button" }); await meron.sees("Bank account corrected: the new version is the current one.");
    const after = (await accounts()).find((a) => a.id === first.id)!;
    expect(after).toMatchObject({ account_holder: "Hawassa Packaging Private Limited Company", bank_name: "CBE" }); expect(after.version).toBeGreaterThan(first.version);
    expect((await accounts()).length).toBe(2);
    await shot(meron, "2-corrected");
  });

  it("the Finance Manager deactivates the second account and, after review, it is reactivated by another Finance Manager", async () => {
    await panel(dawit);
    await dawit.click("Deactivate", { within: "Awash" }); await dawit.sees("Deactivate this bank account?");
    await dawit.fill("reason", "Supplier reported the account closed"); await dawit.click("Deactivate", { sel: "[role=alertdialog] button, [role=dialog] button" });
    await dawit.sees("Bank account deactivated.");
    expect((await accounts())[1].is_active).toBe(false);
    expect((await rows(owner, "SELECT count(*)::int n FROM supplier_bank_details d JOIN supplier_bank_accounts a ON a.id = d.account_id WHERE a.supplier_id = $1 AND d.bank_name = 'Awash' AND d.is_active", [S_HAWASSA]))[0].n).toBe(0);   // every version
    await panel(dawit); await dawit.sees("Inactive"); await shot(dawit, "3-deactivated");
    await dawit.click("Reactivate", { within: "Awash" }); await dawit.sees("Reactivate this bank account?");
    await dawit.fill("note", "Supplier confirmed it is open"); await dawit.click("Reactivate", { sel: "[role=alertdialog] button, [role=dialog] button" });
    await dawit.sees("Bank account reactivated.");
    expect((await accounts())[1].is_active).toBe(true);
    expect((await rows(owner, "SELECT action FROM supplier_bank_detail_status_events WHERE supplier_id = $1 ORDER BY occurred_at", [S_HAWASSA])).map((r) => r.action)).toEqual(["DEACTIVATED", "REACTIVATED"]);
  });
});
