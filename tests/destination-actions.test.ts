import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Client } from "pg";
import { actAs, ASKU, AWASH, BD_ETHIO, BD_HAWASSA, enterFigure, fn, rows, S_HAWASSA, setupDb, user } from "./helpers";
import { protectIdNumber } from "../src/lib/payees";

// The server's own checks on where a payment goes, called as the application calls them: whatever a form posts, a request pays only to current details of its payee that the
// method can reach, chosen by its creator. The real actions, session lookup and database functions as abig_app; only Next.js's request helpers are replaced.
const DB = "abig_test_destination_actions";
const env = vi.hoisted(() => ({ appUrl: "", actingAs: "" }));
class Redirected extends Error { constructor(public url: string) { super("redirect " + url); } }
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (n: string) => (n === "abig_dev_user" && env.actingAs ? { value: env.actingAs } : undefined), set: () => {}, delete: () => {} }) }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Redirected(url); }, notFound: () => { throw new Redirected("/404"); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/db", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/lib/db")>();
  const { Client: PgClient } = await import("pg");
  return {
    ...real,
    // The same transaction shape as the real withUser, on the test server's scratch database.
    withUser: async <T,>(userId: string, run: (tx: import("../src/lib/db").Tx) => Promise<T>): Promise<T> => {
      const c = new PgClient({ connectionString: env.appUrl }); await c.connect();
      try {
        await c.query("BEGIN"); await c.query("SELECT set_config('app.user_id', $1, true)", [userId]);
        const out = await run({ q: async (sql, params) => (await c.query(sql, params as unknown[])).rows });
        await c.query("COMMIT"); return out;
      } catch (e) { await c.query("ROLLBACK").catch(() => {}); throw e; } finally { await c.end(); }
    },
  };
});
const actions = await import("../src/app/actions");

let owner: Client; let wallet = "", person = "", pBank = "", pMobile = "", sCode = "", vat = "";
type Fields = Record<string, string | string[]>;
async function call(who: string, action: (f: FormData) => Promise<unknown>, fields: Fields) {
  env.actingAs = who; const f = new FormData(); for (const [k, v] of Object.entries(fields)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  try { await action(f); } catch (e) { if (e instanceof Redirected) { const u = new URL(e.url, "http://x"); return { path: u.pathname, msg: u.searchParams.get("msg"), err: u.searchParams.get("err") }; } throw e; }
  throw new Error("the action did not redirect");
}
const form = (o: Fields = {}): Fields => ({ target: `${ASKU}|SUPPLIER|${S_HAWASSA}`, payment_method: "TRANSFER", account: AWASH, priority: "NORMAL", amount_input_mode: "TOTAL", entered_amount: "100", vat_rate_id: vat, due: "2027-12-31", amt: "", ...o });
const saved = async (path: string) => (await rows(owner, "SELECT workflow_state::text s, supplier_bank_detail_id sd, person_payment_detail_id pd, destination_type::text t FROM payment_requests WHERE id = $1", [path.split("/").pop()]))[0];
const count = async () => Number((await rows(owner, "SELECT count(*) n FROM payment_requests"))[0].n);

beforeAll(async () => {
  const d = await setupDb(DB); owner = d.owner; env.appUrl = d.appUrl;
  await owner.query("BEGIN");
  await actAs(owner, user.kebede); wallet = await fn(owner, "register_wallet_account", ASKU, "ASKU Telebirr", "0911 000 111", 0) as string;
  await actAs(owner, user.meron); await enterFigure(owner, wallet, 100000);
  const idn = protectIdNumber("AB-1234567", ASKU); person = (await rows(owner, "SELECT person_payee_create($1,'Almaz Test','0911000333',$2,$3,$4,'TRANSFER') AS id", [ASKU, idn.enc, idn.last4, idn.hash]))[0].id;
  pBank = await fn(owner, "person_detail_add", person, "BANK", "CBE", "1111", null, "v1:x") as string; pMobile = await fn(owner, "person_detail_add", person, "TELEBIRR", null, null, "0911 222 333") as string;
  sCode = await fn(owner, "supplier_destination_add", S_HAWASSA, "TELEBIRR_SHORT_CODE", null, null, null, null, null, "667788", null) as string;
  vat = (await rows(owner, "SELECT id FROM tax_vat_rates WHERE is_active ORDER BY rate_percent LIMIT 1"))[0].id;
  await owner.query("COMMIT");
}, 60_000);
afterAll(async () => { await owner?.end(); });

describe("creating a request", { timeout: 60_000 }, () => {
  const toPerson = () => `${ASKU}|PERSON|${person}`;
  it("pays to what was chosen, and submits", async () => {
    const a = await call(user.meron, actions.createAndSubmitRequest, form({ destination: BD_HAWASSA })); expect(a.err).toBeNull(); expect(await saved(a.path)).toEqual({ s: "RESERVED", sd: BD_HAWASSA, pd: null, t: "BANK_ACCOUNT" });
    const b = await call(user.meron, actions.createAndSubmitRequest, form({ destination: sCode })); expect(b.err).toBeNull(); expect(await saved(b.path)).toEqual({ s: "RESERVED", sd: sCode, pd: null, t: "TELEBIRR_SHORT_CODE" });
    const c = await call(user.meron, actions.createAndSubmitRequest, form({ target: toPerson(), payment_method: "TELEBIRR", account: wallet, destination: pMobile })); expect(c.err).toBeNull(); expect(await saved(c.path)).toEqual({ s: "RESERVED", sd: null, pd: pMobile, t: "TELEBIRR_MOBILE" });
  });
  it("chooses nothing by itself: without a choice it is a draft without a destination, and submitting says what is missing (DM8)", async () => {
    for (const o of [{}, { destination: "" }] as Fields[]) {
      const a = await call(user.meron, actions.createAndSubmitRequest, form(o)); expect(a.err).toMatch(/^Saved as a draft, but not submitted\. supplier payment details are required/i);
      expect(await saved(a.path)).toEqual({ s: "DRAFT", sd: null, pd: null, t: null });
    }
  });
  it("cash and cheque drop whatever was posted", async () => {
    const a = await call(user.meron, actions.createAndSubmitRequest, form({ payment_method: "CHEQUE", destination: BD_HAWASSA })); expect(a.err).toBeNull(); expect(await saved(a.path)).toEqual({ s: "RESERVED", sd: null, pd: null, t: null });
  });
  it("refuses what a form should never post, and saves nothing: a prohibited route, another payee's details, earlier or deactivated ones, or nonsense", async () => {
    const n = await count(), NOT = "Choose one of this payee's active bank accounts or current payment details. The one chosen is not this payee's, is inactive, or was corrected since.";   // Phase 4 wording
    expect((await call(user.meron, actions.createRequest, form({ target: toPerson(), destination: pMobile }))).err).toMatch(/cannot go to a Telebirr mobile number/);
    for (const destination of [BD_ETHIO, pBank, "a0000000-0000-4000-8000-00000000ffff", "nothing", "' OR 1=1 --"]) expect({ destination, err: (await call(user.meron, actions.createRequest, form({ destination }))).err }).toEqual({ destination, err: NOT });
    const older = sCode; await owner.query("BEGIN"); await actAs(owner, user.meron); sCode = await fn(owner, "supplier_destination_add", S_HAWASSA, "TELEBIRR_SHORT_CODE", null, null, null, null, null, "667799", null) as string; await owner.query("COMMIT");
    expect((await call(user.meron, actions.createRequest, form({ destination: older }))).err).toBe(NOT);
    await owner.query("BEGIN"); await actAs(owner, user.dawit); await fn(owner, "supplier_bank_detail_deactivate", sCode, "Not theirs"); await owner.query("COMMIT");
    expect((await call(user.meron, actions.createRequest, form({ destination: sCode }))).err).toBe(NOT);
    await owner.query("BEGIN"); await actAs(owner, user.dawit); await fn(owner, "supplier_bank_detail_reactivate", sCode, "It is theirs"); await owner.query("COMMIT");
    expect(await count()).toBe(n);
  });
  it("an edit follows the same rules: the choice, the method and the payee together", async () => {
    const a = await call(user.meron, actions.createRequest, form({ destination: BD_HAWASSA })), id = a.path.split("/").pop()!, edit = (o: Fields) => form({ id, supplier: S_HAWASSA, ...o });
    expect((await call(user.meron, actions.saveDraft, edit({ destination: BD_ETHIO }))).err).toMatch(/current payment details/); expect((await saved(a.path)).sd).toBe(BD_HAWASSA);
    expect((await call(user.meron, actions.saveDraft, edit({ destination: sCode }))).err).toBeNull(); expect(await saved(a.path)).toMatchObject({ sd: sCode, t: "TELEBIRR_SHORT_CODE" });
    expect((await call(user.meron, actions.saveDraft, edit({ payment_method: "CHEQUE", destination: sCode }))).err).toBeNull(); expect(await saved(a.path)).toMatchObject({ sd: null, t: null });
    expect((await call(user.meron, actions.saveDraft, edit({}))).err).toBeNull(); expect(await saved(a.path)).toMatchObject({ sd: null, t: null });
  });
});

describe("entering details", { timeout: 60_000 }, () => {
  it("each kind with its own fields only; a wrong one is refused with its reason", async () => {
    expect(await call(user.meron, actions.addBankDetail, { supplier: S_HAWASSA, kind: "TELEBIRR_MOBILE", phone: "0911 555 666", bank: "Ignored", account_number: "123456789", short_code: "9" })).toMatchObject({ msg: "New payment details entered. They are the current ones now.", err: null });
    expect((await rows(owner, "SELECT kind, telebirr_mobile m, bank_name b, telebirr_short_code c FROM supplier_bank_details WHERE supplier_id = $1 ORDER BY version DESC LIMIT 1", [S_HAWASSA]))[0]).toEqual({ kind: "TELEBIRR_MOBILE", m: "+251911555666", b: null, c: null });
    for (const short_code of ["12 34", " 1234", "", "12 34"]) expect({ short_code, err: (await call(user.meron, actions.addBankDetail, { supplier: S_HAWASSA, kind: "TELEBIRR_SHORT_CODE", short_code })).err }).toMatchObject({ short_code, err: expect.stringMatching(/without spaces/) });
    expect((await call(user.meron, actions.addBankDetail, { supplier: S_HAWASSA, kind: "BANK", bank: "CBE", account_number: "12" })).err).toMatch(/full account number/);
    expect((await call(user.meron, actions.addBankDetail, { supplier: S_HAWASSA, kind: "PIGEON" })).err).toMatch(/choose a bank account/);
    // Since Phase 3 a bank account is added with its holder under Bank accounts (decision 3): this form refuses it, and the branch rule is checked by the account form.
    expect((await call(user.meron, actions.addBankDetail, { supplier: S_HAWASSA, kind: "BANK", bank: "CBE", account_number: "1234567890", branch_en: "Head Office" })).err).toMatch(/added under Bank accounts, with the account holder/);
    await owner.query("UPDATE banks SET name_am = 'አዋሽ ባንክ' WHERE name = 'Awash'");   // Awash: CBE's Amharic name is set through the screen below
    expect((await call(user.meron, actions.addBankAccount, { payee_type: "SUPPLIER", payee: S_HAWASSA, bank_id: "f0000000-0000-4000-8000-000000000002", holder: "Hawassa Packaging PLC", account_number: "1234567890", branch_en: "Head Office" })).err).toMatch(/leave the br/);
    expect(await call(user.kebede, actions.addBankDetail, { supplier: S_HAWASSA, kind: "BANK", bank: "CBE", account_number: "1234567890" })).toMatchObject({ err: "You do not have permission to do that." });
  });
  it("warns of a number that is already recorded elsewhere, without saying whose (DM7)", async () => {
    const r = await call(user.meron, actions.addPersonDetail, { person, kind: "TELEBIRR_SHORT_CODE", short_code: "667799" }); expect(r.err).toBeNull(); expect(r.msg).toMatch(/already recorded for another payee or account/); expect(r.msg).not.toMatch(/Hawassa/);
    const q = await call(user.meron, actions.addPersonDetail, { person, kind: "TELEBIRR_SHORT_CODE", short_code: "101010" }); expect(q.err).toBeNull(); expect(q.msg).not.toMatch(/already recorded/);
  });
  it("nobody verifies: the actions are gone; bank names, branches and wallets go through the database's own checks", async () => {
    for (const gone of ["verifyBankDetail", "rejectBankDetail", "verifyPersonDetail", "rejectPersonDetail", "useActiveBankDetails"]) expect(gone in actions).toBe(false);
    expect((await call(user.meron, actions.setBankAmharicName, { bank: "CBE", name_am: "የኢትዮጵያ ንግድ ባንክ" })).err).toBeNull(); expect((await call(user.dawit, actions.setBankAmharicName, { bank: "CBE", name_am: "ሌላ" })).err).toMatch(/only an Accountant or a system administrator/);
    expect((await call(user.meron, actions.setAccountBranch, { account: AWASH, branch_en: "Bole", branch_am: "ቦሌ" })).err).toBeNull(); expect((await call(user.dawit, actions.setAccountBranch, { account: AWASH, branch_en: "X" })).err).toMatch(/only an Accountant or a manager/);
    expect((await call(user.kebede, actions.registerAccount, { kind: "WALLET", owner: ASKU, label: "By code", short_code: "303030" })).err).toBeNull(); expect((await call(user.kebede, actions.registerAccount, { kind: "WALLET", owner: ASKU, label: "Again", short_code: "303030" })).err).toBe("A Telebirr wallet with that short code already exists.");
    expect((await call(user.kebede, actions.registerAccount, { kind: "WALLET", owner: ASKU, label: "Neither" })).err).toMatch(/mobile number or a short code/);
  });
  it("a recurring payment names its kind; cash and cheque have none, whatever is posted", async () => {
    const t = { target: `${ASKU}|SUPPLIER|${S_HAWASSA}`, name: "Rent", account: AWASH, payment_method: "TRANSFER", amount: "10", frequency: "MONTHLY", next_date: "2027-12-01" };
    expect((await call(user.meron, actions.saveRecurringTemplate, t)).err).toMatch(/choose where the payment goes/); expect((await call(user.meron, actions.saveRecurringTemplate, { ...t, destination_type: "TELEBIRR_MOBILE" })).err).toMatch(/cannot go to a Telebirr mobile/);
    expect((await call(user.meron, actions.saveRecurringTemplate, { ...t, destination_type: "TELEBIRR_SHORT_CODE" })).err).toBeNull(); expect((await call(user.meron, actions.saveRecurringTemplate, { ...t, payment_method: "CHEQUE", destination_type: "BANK_ACCOUNT" })).err).toBeNull();
    expect((await call(user.meron, actions.saveRecurringTemplate, { ...t, destination_type: "PIGEON" })).err).not.toBeNull();
    expect(await rows(owner, "SELECT payment_method::text m, destination_type::text t FROM recurring_payment_templates ORDER BY created_at")).toEqual([{ m: "TRANSFER", t: "TELEBIRR_SHORT_CODE" }, { m: "CHEQUE", t: null }]);
  });
});

describe("a one-time payee", { timeout: 60_000 }, () => {
  const ot = (o: Fields = {}) => form({ payee_mode: "one_time", ot_company: ASKU, ot_name: "Tesfaye Girma", ot_class: "BUSINESS", ot_type: "TELEBIRR_SHORT_CODE", ot_short_code: "909090", ...o });
  const row = async (path: string) => (await rows(owner, "SELECT r.id, r.version v, r.workflow_state::text s, r.destination_type::text t, r.destination_review dr, o.id p, o.payee_class k, o.telebirr_short_code c, o.telebirr_mobile m, o.account_last4 l, o.replaces_id x FROM payment_requests r JOIN one_time_payees o ON o.id = r.one_time_payee_id WHERE r.id = $1", [path.split("/").pop()]))[0];
  it("is entered with its class and kind, and submitted; without a kind it is a draft; cash has none", async () => {
    const a = await call(user.meron, actions.createAndSubmitRequest, ot()); expect(a.err).toBeNull(); expect(await row(a.path)).toMatchObject({ s: "RESERVED", t: "TELEBIRR_SHORT_CODE", k: "BUSINESS", c: "909090" });
    const b = await call(user.meron, actions.createAndSubmitRequest, ot({ ot_type: "" })); expect(b.err).toMatch(/choose where the payment goes/); expect(await row(b.path)).toMatchObject({ s: "DRAFT", t: null });
    const c = await call(user.meron, actions.createAndSubmitRequest, ot({ payment_method: "CHEQUE" })); expect(c.err).toBeNull(); expect(await row(c.path)).toMatchObject({ s: "RESERVED", t: null });
    const d = await call(user.meron, actions.createAndSubmitRequest, ot({ payment_method: "TELEBIRR", account: wallet, ot_class: "INDIVIDUAL", ot_type: "TELEBIRR_MOBILE", ot_mobile: "0912 345 678" })); expect(d.err).toBeNull(); expect(await row(d.path)).toMatchObject({ t: "TELEBIRR_MOBILE", m: "+251912345678" });
  });
  it("refuses a missing class, a prohibited or unknown kind, and a short code with spaces; saves nothing", async () => {
    const n = await count();
    for (const [o, why] of [[{ ot_class: "" }, /business or an individual/], [{ ot_class: "PERSON" }, /business or an individual/], [{ ot_type: "TELEBIRR_MOBILE", ot_mobile: "0912345678" }, /cannot go to a Telebirr mobile number/], [{ ot_type: "PIGEON" }, /Choose where the payment goes/], [{ ot_short_code: "90 90" }, /without spaces/], [{ ot_bank: "CBE" }, /both the bank and the full account number/], [{ ot_name: "" }, /payee's name/]] as [Fields, RegExp][]) expect((await call(user.meron, actions.createRequest, ot(o))).err).toMatch(why);
    expect(await count()).toBe(n);
  });
  it("is corrected by an Accountant: a new entry linked to the earlier one, the request moved to it in the same step; refused as a whole otherwise (DM10, DM11)", async () => {
    const a = await call(user.meron, actions.createAndSubmitRequest, ot()), was = await row(a.path), fields = (o: Fields = {}) => ({ id: was.id, version: String(was.v), ot_name: "Tesfaye Girma", ot_class: "BUSINESS", ot_type: "TELEBIRR_SHORT_CODE", ot_short_code: "919191", reason: "Wrong code", ...o });
    for (const who of [user.dawit, user.kebede]) expect(await call(who, actions.correctOneTime, fields())).toMatchObject({ err: "You do not have permission to do that." });
    expect((await call(user.nardos, actions.correctOneTime, fields())).err).toMatch(/Request not found/); expect((await call(user.lidya, actions.correctOneTime, fields({ ot_type: "" }))).err).toMatch(/Choose where/);
    const entries = async () => Number((await rows(owner, "SELECT count(*) n FROM one_time_payees"))[0].n), n = await entries();
    expect((await call(user.lidya, actions.correctOneTime, fields({ ot_type: "BANK_ACCOUNT" }))).err).toMatch(/no details of the kind chosen/); expect(await entries()).toBe(n);   // the new entry is undone with the rest
    expect((await call(user.lidya, actions.correctOneTime, fields({ version: "99" }))).err).toMatch(/request changed/);
    const r = await call(user.lidya, actions.correctOneTime, fields()); expect(r).toMatchObject({ err: null, msg: expect.stringMatching(/goes back to verification/) }); expect(await row(a.path)).toMatchObject({ s: "RESERVED", c: "919191", x: was.p }); expect((await rows(owner, "SELECT telebirr_short_code c FROM one_time_payees WHERE id = $1", [was.p]))[0].c).toBe("909090");
    const same = await row(a.path); expect((await call(user.lidya, actions.correctOneTime, fields({ version: String(same.v) }))).err).toMatch(/already pays to these/);
  });
});
