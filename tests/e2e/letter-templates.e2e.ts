import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "pg";
import { hashPassword } from "../../ops/hash.mjs";
import { encryptSecret } from "../../src/lib/crypto";
import { ASKU, AWASH, BD_HAWASSA, authorized, rows, urlFor, user } from "../helpers";
import { makePng } from "../images";
import { startApp, signIn, type App } from "./app";
import type { Page } from "./browser";

// Letter templates (ABIG-PMS updated requirements, Phase 1), done as people do it in a real browser on the running application: the System Administrator sets
// ASKU's letterhead under Administration, Companies; ASKU's Finance Manager creates, edits, previews and deletes templates; its Accountant chooses one of two
// templates and generates the letter. The database is only read (and, before the browser starts, given an authorized payment), to confirm what the screens did.
const DB = "abig_test_e2e_letters";
vi.setConfig({ testTimeout: 300_000, hookTimeout: 600_000 });
let app: App, owner: Client, admin: Page, dawit: Page, meron: Page, req: { id: string; inst: string[] };
const pw = { admin: "", dawit: "", meron: "" };
const KEY = randomBytes(32).toString("base64");
const shots = process.env.E2E_SCREENSHOTS; if (shots) mkdirSync(shots, { recursive: true });
const shot = async (p: Page, name: string) => { if (shots) await p.screenshot(join(shots, `l-${name}.png`)); };
const raw = (p: Page) => p as unknown as { send(m: string, x?: object): Promise<any> };
/** Puts a file into the file input that `selector` finds, as choosing it in the browser's file dialog does. */
async function attach(p: Page, selector: string, file: string) {
  await p.until(`the file field ${selector}`, () => p.js<boolean>(`!!document.querySelector(${JSON.stringify(selector)})`));
  const { root } = await raw(p).send("DOM.getDocument", { depth: 0 });
  const { nodeId } = await raw(p).send("DOM.querySelector", { nodeId: root.nodeId, selector });
  await raw(p).send("DOM.setFileInputFiles", { nodeId, files: [file] });
}
/** What an address serves to this signed-in person: its status and type. */
const fetched = (p: Page, path: string) => p.js<{ status: number; type: string; size: number }>(`fetch(${JSON.stringify(path)}).then(async (r) => ({ status: r.status, type: r.headers.get("content-type"), size: (await r.arrayBuffer()).byteLength }))`);
const templates = async () => (await rows(owner, "SELECT id, name, description, revision, deleted_at IS NOT NULL AS deleted FROM letter_templates WHERE company_id = $1 ORDER BY version", [ASKU]));

beforeAll(async () => {
  process.env.APP_ENCRYPTION_KEY = KEY;   // the application's key for this run: the account numbers below are encrypted with it, as the application does
  app = await startApp(DB, { APP_ENCRYPTION_KEY: KEY }); owner = app.owner;
  for (const [k, id] of [["admin", user.admin], ["dawit", user.dawit], ["meron", user.meron]] as const) { pw[k] = `Aa1-${randomBytes(12).toString("base64url")}`; await owner.query("UPDATE users SET password_hash = $2 WHERE id = $1", [id, await hashPassword(pw[k])]); }
  // What a letter prints: Amharic bank and branch names (DM9) and full account numbers.
  await owner.query("UPDATE banks SET name_am = 'የኢትዮጵያ ንግድ ባንክ' WHERE name = 'CBE'; UPDATE banks SET name_am = 'አዋሽ ባንክ' WHERE name = 'Awash'");
  await owner.query("ALTER TABLE company_bank_accounts DISABLE TRIGGER USER"); await owner.query("UPDATE company_bank_accounts SET account_number_enc = $2, branch_name_am = 'ቦሌ' WHERE id = $1", [AWASH, encryptSecret("0131000001032")]); await owner.query("ALTER TABLE company_bank_accounts ENABLE TRIGGER USER");
  await owner.query("ALTER TABLE supplier_bank_details DISABLE TRIGGER USER"); await owner.query("UPDATE supplier_bank_details SET account_number_enc = $2, branch_name_am = 'ሀዋሳ' WHERE id = $1", [BD_HAWASSA, encryptSecret("1000555512210")]); await owner.query("ALTER TABLE supplier_bank_details ENABLE TRIGGER USER");
  const c = new Client({ connectionString: urlFor(DB, ["abig_app", "app"]) }); await c.connect();
  try { await c.query("BEGIN"); req = await authorized(c, { amounts: [2500] }); await c.query("COMMIT"); } finally { await c.end(); }
  [admin, dawit, meron] = [await app.browser.person(app.base), await app.browser.person(app.base), await app.browser.person(app.base)];
  await signIn(admin, "admin@abig.test", pw.admin);
  for (const [k, p] of [["dawit", dawit], ["meron", meron]] as const) await signIn(p, (await rows(owner, "SELECT email FROM users WHERE id = $1", [user[k]]))[0].email, pw[k]);
});
afterAll(async () => { await app?.stop(); });

describe("letter templates in the browser", () => {
  it("the System Administrator sets ASKU's letterhead under Administration, Companies; the abbreviation is shown there", async () => {
    const dir = mkdtempSync(join(tmpdir(), "abig-e2e-letterhead-")), file = join(dir, "letterhead.png"); writeFileSync(file, makePng(900, 140, { rgb: [20, 60, 140] }));
    await admin.go("/admin?tab=companies"); await admin.click("Edit", { within: "ASKU PLC" }); await admin.sees("Bank transfer letters");
    await admin.sees("Letter abbreviation: ASKU");
    await attach(admin, `[role=dialog] form:has(input[name=kind][value=LETTERHEAD]) input[name=image]`, file);
    await admin.click("Upload", { within: "Upload a letterhead" }); await admin.sees("Letterhead saved. Letters this company issues from now on use it.");
    const id = (await rows(owner, "SELECT letterhead_asset_id AS id FROM companies WHERE id = $1", [ASKU]))[0].id; expect(id).toBeTruthy();
    expect(await fetched(admin, `/letters/images/${id}`)).toMatchObject({ status: 200, type: "image/png" });
    expect((await rows(owner, "SELECT action FROM audit_events WHERE company_id = $1 AND action = 'COMPANY_LETTERHEAD_SET'", [ASKU])).length).toBe(1);
    await admin.sees("900 × 140 pixels"); await shot(admin, "1-company-letter-settings");   // the panel stays open after a same-page save, now showing the image
  });

  it("ASKU's Finance Manager sees the list, creates a second template from a Finance sample, edits and previews it", async () => {
    await dawit.go("/letters"); await dawit.sees("Bank transfer letter"); await dawit.sees("letterhead set");
    expect(await dawit.count("button", "Approve")).toBe(0);   // no template approval any more
    await dawit.click("New template"); await dawit.sees("New letter template");
    await dawit.choose("company", "ASKU PLC"); await dawit.choose("starter", "Daily Mart"); await dawit.click("Fill the form");
    await dawit.until("the sample's text", () => dawit.js<boolean>(`document.querySelector("textarea[name=opening]")?.value.includes("{sourceAccount}")`));
    await dawit.fill("name", "Second letter"); await dawit.fill("description", "Daily Mart's wording, for comparison");
    await dawit.click("Create template"); await dawit.sees("Template created. It can be used for letters now.");
    const second = (await templates()).find((t) => t.name === "Second letter")!; expect(second).toMatchObject({ revision: 1, deleted: false });
    await dawit.go(`/letters/${second.id}/edit`); await dawit.sees("Edit \"Second letter\"");
    await dawit.fill("description", "Daily Mart's wording, edited"); await dawit.click("Save changes"); await dawit.sees("Template saved.");
    expect((await templates()).find((t) => t.id === second.id)).toMatchObject({ revision: 2, description: "Daily Mart's wording, edited" });
    expect(await fetched(dawit, `/letters/${second.id}/preview`)).toMatchObject({ status: 200, type: "application/pdf" });
    expect(await fetched(meron, `/letters/${second.id}/preview`)).toMatchObject({ status: 403 });   // an Accountant has no access to templates
    await dawit.go("/letters"); await shot(dawit, "2-template-list");
  });

  it("the Finance Manager saves the standard wording directly (no approval); the history shows who saved it", async () => {
    await dawit.go("/letters"); expect(await dawit.count("button", "Approve this wording")).toBe(0); expect(await dawit.count("button", "Propose a copy for approval")).toBe(0);
    await dawit.click("Edit standard wording (all companies)"); await dawit.sees("Version 2 is in use."); await dawit.sees("This is the standard wording of every company in the group.");
    await dawit.sees("Large numbers (scales)"); await dawit.sees("Amounts up to 999,999,999.99 birr");
    await dawit.fill("closing", "ብቻ።"); await dawit.fill("scale_9", "ቢሊዮን");   // TEST ONLY words
    await dawit.fill("note", "e2e: closing word changed"); await dawit.click("Save standard wording for all companies");
    await dawit.sees("Standard wording saved."); await dawit.sees("Version 3 is in use."); await dawit.sees("Amounts up to 999,999,999,999.99 birr"); await dawit.sees("saved by Dawit"); await dawit.sees("e2e: closing word changed");
    expect(await rows(owner, "SELECT version, status, entries->>'closing' AS closing FROM letter_wording_versions WHERE version >= 2 ORDER BY version")).toEqual([{ version: 2, status: "RETIRED", closing: "ብቻ" }, { version: 3, status: "CURRENT", closing: "ብቻ።" }]);
    expect((await rows(owner, "SELECT entries->'scales' AS scales, entries ?| ARRAY['thousand','million','billion'] AS legacy FROM letter_wording_versions WHERE version = 3"))[0])
      .toEqual({ scales: [{ power: 3, word: "ሺህ" }, { power: 6, word: "ሚሊዮን" }, { power: 9, word: "ቢሊዮን" }], legacy: false });
    expect((await rows(owner, "SELECT actor_id FROM audit_events WHERE action = 'LETTER_WORDING_SAVED'"))[0].actor_id).toBe(user.dawit);
    await shot(dawit, "2b-standard-wording");
  });

  it("ASKU's Accountant must choose between the two templates; the letter is generated with the one chosen", async () => {
    const page = `/requests/${req.id}/letters/${req.inst[0]}`, second = (await templates()).find((t) => t.name === "Second letter")!;
    await meron.go(page); await meron.sees("ASKU PLC has 2 letter templates. Choose the one for this letter");
    await meron.sees("has several letter templates; choose the one to use");
    expect(await meron.count("button", "Generate the letter")).toBe(0); await shot(meron, "3-choose-template");
    await meron.choose("template", "Second letter"); await meron.click("Use this template");
    await meron.sees("Template: Second letter (revision 2)");
    expect(await fetched(meron, `${page}/pdf?template=${second.id}`)).toMatchObject({ status: 200, type: "application/pdf" });
    expect((await rows(owner, "SELECT count(*)::int n FROM letter_numbers"))[0].n).toBe(0);   // a preview never allocates a number
    await meron.click("Generate the letter"); await meron.sees(/Letter ASKU-PMS-001\/\d{4} generated\./);
    const l = (await rows(owner, "SELECT template_id, snapshot FROM transfer_letters WHERE installment_id = $1", [req.inst[0]]))[0];
    expect(l.template_id).toBe(second.id); expect(l.snapshot).toMatchObject({ template: second.id, templateName: "Second letter", templateRevision: 2, wordingVersion: 3 });
    expect(l.snapshot.printed.words.endsWith("ብቻ።")).toBe(true);   // the latest saved wording
    await shot(meron, "4-generated");
  });

  it("the Finance Manager deletes the template used; the letter generated with it is unchanged and still downloads", async () => {
    await dawit.go("/letters"); await dawit.click("Delete", { within: "Second letter" }); await dawit.sees("Delete \"Second letter\"?"); await dawit.sees("keep their PDF and history");
    await dawit.click("Delete template"); await dawit.sees("Template deleted.");
    expect((await templates()).find((t) => t.name === "Second letter")).toMatchObject({ deleted: true });
    const letter = (await rows(owner, "SELECT id FROM transfer_letters WHERE installment_id = $1", [req.inst[0]]))[0].id;
    expect(await fetched(meron, `/requests/${req.id}/letters/file/${letter}`)).toMatchObject({ status: 200, type: "application/pdf" });
    await meron.go(`/requests/${req.id}/letters/${req.inst[0]}`); await meron.sees("Template: Bank transfer letter");   // one template again: chosen automatically
  });
});
