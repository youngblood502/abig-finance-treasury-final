import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Client } from "pg";
import { encryptSecret } from "../src/lib/crypto";
import { protectIdNumber } from "../src/lib/payees";
import { actAs, ASKU, authorized, BD_HAWASSA, BERBERO, fails, fn, integritySql, rows, S_HAWASSA, setupDb, user } from "./helpers";

// ABIG-PMS Phase 3: vendor bank accounts (migration 20261128000000_vendor_bank_accounts). Several bank accounts per supplier or person, each with a stable identity across
// its versions; the bank from the registry with its English and Amharic names; the account holder; corrections as new versions; deactivation and reactivation of the
// whole account; full numbers for any signed-in user; no duplicate active number within a payee; a request's details current for its own account; notices; audit; the
// migration of existing data from the schema before; Telebirr and one-time payees unchanged.
const DB = "abig_test_vendor_accounts", OLD = "abig_test_vendor_accounts_old", P3 = "20261128000000_vendor_bank_accounts";
const CBE_BANK = "f0000000-0000-4000-8000-000000000001", AWASH_BANK = "f0000000-0000-4000-8000-000000000002";
vi.setConfig({ testTimeout: 120_000, hookTimeout: 300_000 });

const env = vi.hoisted(() => ({ appUrl: "", actingAs: "" }));
class Redirected extends Error { constructor(public url: string) { super("redirect " + url); } }
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (n: string) => (n === "abig_dev_user" && env.actingAs ? { value: env.actingAs } : undefined), set: () => {}, delete: () => {} }), headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Redirected(url); }, notFound: () => { throw new Redirected("/404"); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/db", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/lib/db")>();
  const { Client: PgClient } = await import("pg");
  return { ...real, withUser: async <T,>(userId: string, run: (tx: import("../src/lib/db").Tx) => Promise<T>): Promise<T> => {
    const c = new PgClient({ connectionString: env.appUrl }); await c.connect();
    try { await c.query("BEGIN"); await c.query("SELECT set_config('app.user_id', $1, true)", [userId]); const out = await run({ q: async (sql, params) => (await c.query(sql, params as unknown[])).rows }); await c.query("COMMIT"); return out; }
    catch (e) { await c.query("ROLLBACK").catch(() => {}); throw e; } finally { await c.end(); }
  } };
});
const actions = await import("../src/app/actions");
const { bankAccountsOf } = await import("../src/lib/bank-accounts");
const { revealNumber } = await import("../src/lib/account-numbers");

let owner: Client; let as: Awaited<ReturnType<typeof setupDb>>["as"];
let person = "", otherPerson = "";
async function call(who: string, action: (f: FormData) => Promise<unknown>, fields: Record<string, string>) {
  env.actingAs = who; const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.append(k, v);
  try { await action(f); } catch (e) { if (e instanceof Redirected) { const u = new URL(e.url, "http://x"); return { msg: u.searchParams.get("msg"), err: u.searchParams.get("err") }; } throw e; }
  throw new Error("the action did not redirect");
}
/** Runs fn as the app role in a transaction that commits. */
async function committed<T>(who: string | null, fnc: (c: Client) => Promise<T>): Promise<T> {
  const c = new Client({ connectionString: env.appUrl }); await c.connect();
  try { await c.query("BEGIN"); if (who) await actAs(c, who); const out = await fnc(c); await c.query("COMMIT"); return out; } catch (e) { await c.query("ROLLBACK").catch(() => {}); throw e; } finally { await c.end(); }
}
const sql = (who: string | null, q: string, p: unknown[] = []) => committed(who, async (c) => (await c.query(q, p)).rows);
const refused = (who: string | null, q: string, p: unknown[] = []) => as(who, (c) => fails(c, q, p));
const enc = (n: string) => ({ enc: encryptSecret(n), last4: n.slice(-4) });
const add = (who: string, kind: "supplier" | "person", payee: string, number: string, o: { bank?: string; holder?: string; en?: string | null; am?: string | null } = {}) =>
  sql(who, `SELECT ${kind}_bank_account_add($1,$2,$3,$4,$5,$6,$7) AS id`, [payee, o.bank ?? CBE_BANK, o.en ?? null, o.am ?? null, o.holder ?? "Hawassa Packaging PLC", enc(number).last4, enc(number).enc]).then((r) => r[0].id as string);
const accountOf = async (detail: string, table = "supplier_bank_details") => (await rows(owner, `SELECT account_id FROM ${table} WHERE id = $1`, [detail]))[0].account_id as string;
const state = async (request: string) => (await rows(owner, "SELECT destination_state(r) s FROM payment_requests r WHERE id = $1", [request]))[0].s as string;

beforeAll(async () => {
  ({ owner, as, appUrl: env.appUrl } = await setupDb(DB));
  await owner.query("UPDATE banks SET name_am = 'የኢትዮጵያ ንግድ ባንክ' WHERE name = 'CBE'; UPDATE banks SET name_am = 'አዋሽ ባንክ' WHERE name = 'Awash'");
  await owner.query("INSERT INTO banks (id, name) VALUES ('f0000000-0000-4000-8000-0000000000aa', 'No Amharic Bank')");
  await owner.query("INSERT INTO banks (id, name, name_am, is_active) VALUES ('f0000000-0000-4000-8000-0000000000bb', 'Closed Bank', 'የተዘጋ ባንክ', false)");
  // The seed's supplier detail BD_HAWASSA gets a full number, as the application records it.
  await owner.query("ALTER TABLE supplier_bank_details DISABLE TRIGGER USER");
  await owner.query("UPDATE supplier_bank_details SET account_number_enc = $1 WHERE id = $2", [encryptSecret("1000555512210"), BD_HAWASSA]);
  await owner.query("ALTER TABLE supplier_bank_details ENABLE TRIGGER USER");
  const mkPerson = async (company: string, who: string, name: string, idNo: string) => { const i = protectIdNumber(idNo, company); return (await sql(who, "SELECT person_payee_create($1,$2,'0911000333',$3,$4,$5,'TRANSFER') AS id", [company, name, i.enc, i.last4, i.hash]))[0].id as string; };
  person = await mkPerson(ASKU, user.meron, "Almaz Bekele", "AB-1234567");
  otherPerson = await mkPerson(BERBERO, user.nardos, "Berhanu Tadesse", "BT-7654321");
});
afterAll(async () => { await owner?.end(); });

describe("the model after the migration (a fresh database)", () => {
  it("every existing detail belongs to an account of its payee and kind; one current version per account; Telebirr one current per kind", async () => {
    expect((await rows(owner, "SELECT count(*)::int n FROM supplier_bank_details WHERE account_id IS NULL"))[0].n).toBe(0);
    expect((await rows(owner, "SELECT d.id FROM supplier_bank_details d JOIN supplier_bank_accounts a ON a.id = d.account_id WHERE a.supplier_id <> d.supplier_id OR a.kind <> d.kind"))).toEqual([]);
    await expect(owner.query("INSERT INTO supplier_bank_details (supplier_id, kind, account_id, bank_name, account_last4, created_by) VALUES ($1, 'BANK', (SELECT id FROM supplier_bank_accounts WHERE supplier_id <> $1 LIMIT 1), 'X', '1234', $2)", [S_HAWASSA, user.meron]))
      .rejects.toThrow(/supplier_bank_details_account_fk/);
    await expect(owner.query("UPDATE supplier_bank_accounts SET kind = 'TELEBIRR_MOBILE'")).rejects.toThrow();
    await expect(owner.query("DELETE FROM supplier_bank_accounts")).rejects.toThrow();
    for (const t of ["supplier_bank_accounts", "person_payment_accounts", "person_payment_detail_status_events"]) expect(await refused(user.meron, `SELECT * FROM ${t}`)).toMatch(/permission denied/);
  });
});

describe("several bank accounts per payee", () => {
  let first = "", second = "", req = "";
  it("a supplier gets a second account; both current and active; a request on the first stays current (decision 8)", async () => {
    req = (await committed(null, (c) => authorized(c, { amounts: [500] }))).id;   // pays to BD_HAWASSA, the seed's account
    first = await accountOf(BD_HAWASSA);
    expect(await state(req)).toBe("CURRENT");
    const d2 = await add(user.meron, "supplier", S_HAWASSA, "2000300040005", { bank: AWASH_BANK, holder: "Hawassa Packaging PLC", en: "Piassa", am: "ፒያሳ" });
    second = await accountOf(d2);
    expect(second).not.toBe(first);
    expect(await state(req)).toBe("CURRENT");
    const v = (await rows(owner, "SELECT bank_id, bank_name, bank_name_am, account_holder, branch_name_en, branch_name_am, is_current, is_active, version FROM supplier_bank_details WHERE id = $1", [d2]))[0];
    expect(v).toMatchObject({ bank_id: AWASH_BANK, bank_name: "Awash", bank_name_am: "አዋሽ ባንክ", account_holder: "Hawassa Packaging PLC", branch_name_en: "Piassa", branch_name_am: "ፒያሳ", is_current: true, is_active: true });
    const list = await sql(user.meron, "SELECT account_id, is_active, account_holder FROM supplier_bank_accounts_of($1) ORDER BY created_at", [S_HAWASSA]);
    expect(list.map((a) => a.account_id)).toEqual([first, second]);
    expect(list[0].account_holder).toBeNull();   // the seed's account: recorded before Phase 3, no holder
  });
  it("the request form offers each active account's current version (no account chosen automatically)", async () => {
    const opts = await sql(user.meron, "SELECT id FROM supplier_bank_details WHERE supplier_id = $1 AND kind = 'BANK' AND is_current AND is_active ORDER BY version", [S_HAWASSA]);
    expect(opts.length).toBe(2);
  });
  it("a correction is a new version of the same account: the request on the earlier version is held for review (OUTDATED), the other account untouched", async () => {
    const d = await sql(user.lidya, "SELECT supplier_bank_account_correct($1,$2,NULL,NULL,$3,$4,$5) AS id", [first, CBE_BANK, "Hawassa Packaging P.L.C.", enc("1000555512211").last4, enc("1000555512211").enc]).then((r) => r[0].id);
    expect(await accountOf(d)).toBe(first);
    expect((await rows(owner, "SELECT is_current FROM supplier_bank_details WHERE id = $1", [BD_HAWASSA]))[0].is_current).toBe(false);
    expect(await state(req)).toBe("OUTDATED");
    // The existing request-level review: an authorized payment's destination is replaced and held for verification and authorization again.
    const v = (await rows(owner, "SELECT version FROM payment_requests WHERE id = $1", [req]))[0].version;
    await sql(user.meron, "SELECT wf_change_destination($1,$2,$3,'bank corrected the account number')", [req, v, d]);
    expect((await rows(owner, "SELECT destination_review, supplier_bank_detail_id FROM payment_requests WHERE id = $1", [req]))[0]).toEqual({ destination_review: "REVERIFY", supplier_bank_detail_id: d });
    expect((await sql(user.meron, "SELECT count(*)::int n FROM supplier_bank_details WHERE account_id = $1 AND is_current", [second]))[0].n).toBe(1);
  });
  it("a correction checks its fields: nothing changed, a bank outside the registry or without an Amharic name, a missing holder", async () => {
    expect(await refused(user.lidya, "SELECT supplier_bank_account_correct($1,$2,NULL,NULL,'Hawassa Packaging P.L.C.',NULL,NULL)", [first, CBE_BANK])).toMatch(/nothing was changed/);
    expect(await refused(user.lidya, "SELECT supplier_bank_account_correct($1,'f0000000-0000-4000-8000-0000000000aa',NULL,NULL,'X Y',NULL,NULL)", [first])).toMatch(/No Amharic Bank has no Amharic name/);
    expect(await refused(user.lidya, "SELECT supplier_bank_account_correct($1,'f0000000-0000-4000-8000-0000000000bb',NULL,NULL,'X Y',NULL,NULL)", [first])).toMatch(/choose the bank from the list/);
    expect(await refused(user.lidya, "SELECT supplier_bank_account_correct($1,$2,NULL,NULL,' ',NULL,NULL)", [first, CBE_BANK])).toMatch(/account holder/);
    expect(await refused(user.lidya, "SELECT supplier_bank_account_add($1,$2,NULL,NULL,NULL,'1234',$3)", [S_HAWASSA, CBE_BANK, enc("99990000001234").enc])).toMatch(/account holder/);
    expect(await refused(user.lidya, "SELECT supplier_bank_account_add($1,$2,'Head Office',NULL,'X Y','1234',$3)", [S_HAWASSA, CBE_BANK, enc("99990000001234").enc])).toMatch(/branch/i);
  });
  it("deactivation applies to the whole account; requests on any of its versions are DEACTIVATED; reactivation brings back exactly that", async () => {
    const cur2 = (await rows(owner, "SELECT id FROM supplier_bank_details WHERE account_id = $1 AND is_current", [second]))[0].id;
    const r2 = (await committed(null, (c) => authorized(c, { amounts: [300], bank: cur2 }))).id;   // authorized, paying to the second account
    expect(await state(r2)).toBe("CURRENT");
    expect(await refused(user.kebede, "SELECT supplier_bank_account_deactivate($1,'closed')", [second])).toMatch(/only someone who manages this supplier/);
    const open = (await sql(user.meron, "SELECT supplier_bank_account_deactivate($1,'Account closed by the supplier') AS o", [second]))[0].o;
    expect(open).toEqual({ AUTHENTICATED: 1 });
    expect(await rows(owner, "SELECT DISTINCT is_active FROM supplier_bank_details WHERE account_id = $1", [second])).toEqual([{ is_active: false }]);
    expect(await state(r2)).toBe("DEACTIVATED");
    expect(await refused(user.meron, "SELECT supplier_bank_account_correct($1,$2,NULL,NULL,'X Y',NULL,NULL)", [second, CBE_BANK])).toMatch(/reactivate it before correcting it/);
    expect(await refused(user.dawit, "SELECT wf_confirm_destination($1,(SELECT version FROM payment_requests WHERE id = $1))", [r2])).toMatch(/deactivated details cannot be confirmed/);
    // The other account is not touched.
    expect((await rows(owner, "SELECT bool_and(is_active) a FROM supplier_bank_details WHERE account_id = $1", [first]))[0].a).toBe(true);
    // Reactivation: a Finance Manager, never the person who entered the current version (meron), with a note.
    expect(await refused(user.meron, "SELECT supplier_bank_account_reactivate($1,'open again')", [second])).toMatch(/only a Finance Manager/);
    expect(await refused(user.dawit, "SELECT supplier_bank_account_reactivate($1,'')", [second])).toMatch(/explain why/);
    await sql(user.dawit, "SELECT supplier_bank_account_reactivate($1,'Supplier confirmed the account is open')", [second]);
    expect(await rows(owner, "SELECT DISTINCT is_active FROM supplier_bank_details WHERE account_id = $1", [second])).toEqual([{ is_active: true }]);
    expect(await state(r2)).toBe("CURRENT");
    const ev = await rows(owner, "SELECT action, account_id FROM supplier_bank_detail_status_events WHERE account_id = $1 ORDER BY occurred_at", [second]);
    expect(ev.map((e) => e.action)).toEqual(["DEACTIVATED", "REACTIVATED"]);
  });
  it("the legacy entry of bank details: corrects the payee's only active account, and is refused when there are several", async () => {
    expect(await refused(user.meron, "SELECT supplier_destination_add($1,'BANK','CBE','4321',$2,NULL,NULL,NULL,NULL)", [S_HAWASSA, enc("55554444334321").enc])).toMatch(/several bank accounts: choose the one/);
  });
});

describe("decision 7: no duplicate active number within a payee, through the application", () => {
  it("adding or correcting to a number already active on the payee is refused; another payee may have it (the cross-payee warning is unchanged)", async () => {
    const add1 = await call(user.meron, actions.addBankAccount, { payee_type: "SUPPLIER", payee: S_HAWASSA, bank_id: CBE_BANK, holder: "Hawassa Packaging PLC", account_number: "2000 3000 4000 5" });
    expect(add1.err).toMatch(/already one of this supplier's active bank accounts/);
    const other = (await rows(owner, "SELECT id FROM suppliers WHERE id <> $1 ORDER BY legal_name LIMIT 1", [S_HAWASSA]))[0].id;
    expect((await call(user.meron, actions.addBankAccount, { payee_type: "SUPPLIER", payee: other, bank_id: CBE_BANK, holder: "Other PLC", account_number: "2000300040005" })).err).toBeNull();
    const first = await accountOf(BD_HAWASSA);
    expect((await call(user.meron, actions.correctBankAccount, { payee_type: "SUPPLIER", account: first, bank_id: AWASH_BANK, holder: "Hawassa Packaging PLC", account_number: "2000300040005" })).err).toMatch(/already one of this supplier's active bank accounts/);
    // The same number as its own current version is not a duplicate of itself.
    expect((await call(user.meron, actions.correctBankAccount, { payee_type: "SUPPLIER", account: first, bank_id: AWASH_BANK, holder: "Hawassa Packaging PLC", account_number: "1000555512211" })).err).toBeNull();
  });
  it("two entries of the same number at once: one account, under the payee's lock", async () => {
    const before = (await rows(owner, "SELECT count(*)::int n FROM supplier_bank_accounts WHERE supplier_id = $1 AND kind = 'BANK'", [S_HAWASSA]))[0].n;
    const go = () => call(user.meron, actions.addBankAccount, { payee_type: "SUPPLIER", payee: S_HAWASSA, bank_id: CBE_BANK, holder: "Hawassa Packaging PLC", account_number: "7777666655554444" });
    const out = await Promise.all([go(), go()]);
    expect(out.filter((o) => o.err === null).length).toBe(1);
    expect((await rows(owner, "SELECT count(*)::int n FROM supplier_bank_accounts WHERE supplier_id = $1 AND kind = 'BANK'", [S_HAWASSA]))[0].n).toBe(before + 1);
  });
  it("the old payment-details form no longer adds bank accounts (they need their holder); Telebirr details are entered there as before", async () => {
    expect((await call(user.meron, actions.addBankDetail, { supplier: S_HAWASSA, kind: "BANK", bank: "CBE", account_number: "1234567890" })).err).toMatch(/added under Bank accounts, with the account holder/);
    expect((await call(user.meron, actions.addBankDetail, { supplier: S_HAWASSA, kind: "TELEBIRR_SHORT_CODE", short_code: "556677" })).err).toBeNull();
    expect((await call(user.meron, actions.addBankDetail, { supplier: S_HAWASSA, kind: "TELEBIRR_SHORT_CODE", short_code: "556678" })).err).toBeNull();
    expect((await rows(owner, "SELECT count(*)::int n FROM supplier_bank_details WHERE supplier_id = $1 AND kind = 'TELEBIRR_SHORT_CODE' AND is_current", [S_HAWASSA]))[0].n).toBe(1);   // Telebirr: one current, as before
  });
});

describe("people's bank accounts", () => {
  let acc = "", req = "";
  it("added and corrected with payee:manage in the person's company only; another company does not see the person", async () => {
    expect(await refused(user.kebede, "SELECT person_bank_account_add($1,$2,NULL,NULL,'Almaz Bekele','1234',$3)", [person, CBE_BANK, enc("10001000201234").enc])).toMatch(/may not change people/);
    expect(await refused(user.nardos, "SELECT person_bank_account_add($1,$2,NULL,NULL,'Almaz Bekele','1234',$3)", [person, CBE_BANK, enc("10001000201234").enc])).toMatch(/person not found/);
    const r = await call(user.meron, actions.addBankAccount, { payee_type: "PERSON", payee: person, bank_id: CBE_BANK, holder: "Almaz Bekele", account_number: "1000100020001234", branch_en: "Bole", branch_am: "ቦሌ" });
    expect(r.err).toBeNull();
    const a = (await bankAccountsOfAs(user.meron, person))[0]; acc = a.account_id;
    expect(a).toMatchObject({ bank_name: "CBE", bank_name_am: "የኢትዮጵያ ንግድ ባንክ", account_holder: "Almaz Bekele", branch_name_en: "Bole", branch_name_am: "ቦሌ", is_active: true });
    expect(await bankAccountsOfAs(user.nardos, person)).toEqual([]);
    expect((await call(user.meron, actions.addBankAccount, { payee_type: "PERSON", payee: person, bank_id: AWASH_BANK, holder: "Almaz Bekele", account_number: "1000100020001234" })).err).toMatch(/already one of this person's active bank accounts/);
  });
  it("deactivation for people: the whole account, DEACTIVATED requests, not choosable for a request; reactivation by a Finance Manager who did not enter it", async () => {
    const detail = (await rows(owner, "SELECT id FROM person_payment_details WHERE account_id = $1 AND is_current", [acc]))[0].id;
    req = await committed(user.meron, async (c) => { const { mk } = await import("./helpers"); const id = await mk(c, user.meron, { person, detail, amounts: [200] }); await fn(c, "wf_submit", id); return id; });
    expect(await state(req)).toBe("CURRENT");
    expect(await refused(user.kebede, "SELECT person_bank_account_deactivate($1,'closed')", [acc])).toMatch(/only someone who manages this company's people/);
    expect((await call(user.meron, actions.deactivateBankAccount, { payee_type: "PERSON", account: acc, reason: "Account closed" })).err).toBeNull();
    expect(await state(req)).toBe("DEACTIVATED");
    expect(await refused(user.meron, "SELECT wf_change_destination($1,(SELECT version FROM payment_requests WHERE id = $1),$2,'retry')", [req, detail])).toMatch(/choose the current details/);
    expect((await call(user.meron, actions.reactivateBankAccount, { payee_type: "PERSON", account: acc, note: "Open again" })).err).toMatch(/permission/i);
    expect((await call(user.dawit, actions.reactivateBankAccount, { payee_type: "PERSON", account: acc, note: "Open again, confirmed" })).err).toBeNull();
    expect(await state(req)).toBe("CURRENT");
    const audit = (await rows(owner, "SELECT action FROM audit_events WHERE entity_id = $1 AND action LIKE 'PERSON_BANK_DETAILS_%' ORDER BY occurred_at", [person])).map((a) => a.action);
    expect(audit).toEqual(["PERSON_BANK_DETAILS_DEACTIVATED", "PERSON_BANK_DETAILS_REACTIVATED"]);
    expect((await sql(user.meron, "SELECT action FROM person_bank_account_history($1) ORDER BY occurred_at", [person])).map((e) => e.action)).toEqual(["DEACTIVATED", "REACTIVATED"]);
  });
  it("a second account for a person keeps the request on the first current; a correction of the first holds it", async () => {
    await call(user.meron, actions.addBankAccount, { payee_type: "PERSON", payee: person, bank_id: AWASH_BANK, holder: "Almaz Bekele", account_number: "0131000009999" });
    expect(await state(req)).toBe("CURRENT");
    expect((await call(user.meron, actions.correctBankAccount, { payee_type: "PERSON", account: acc, bank_id: CBE_BANK, holder: "Almaz Bekele Tesfaye" })).err).toBeNull();
    expect(await state(req)).toBe("OUTDATED");
  });
});
async function bankAccountsOfAs(who: string, p: string) { return committed(who, (c) => bankAccountsOf({ q: async (q, params) => (await c.query(q, params as unknown[])).rows }, "PERSON", p)); }

describe("decision 6: full numbers for any signed-in user, never without signing in", () => {
  it("suppliers and people: a group reporter, an administrator and another company's staff see the full number; nobody without a user", async () => {
    const pd = (await rows(owner, "SELECT id FROM person_payment_details WHERE person_id = $1 AND kind = 'BANK' AND is_current ORDER BY created_at LIMIT 1", [person]))[0].id;
    const sd = (await rows(owner, "SELECT id FROM supplier_bank_details WHERE supplier_id = $1 AND kind = 'BANK' AND is_current ORDER BY version LIMIT 1", [S_HAWASSA]))[0].id;
    for (const who of [user.selam, user.admin, user.bereket, user.nardos]) {
      expect(await committed(who, (c) => revealNumber({ q: async (q, p) => (await c.query(q, p as unknown[])).rows }, "supplier", sd)), who).toMatch(/^[0-9]{6,30}$/);
      expect(await committed(who, (c) => revealNumber({ q: async (q, p) => (await c.query(q, p as unknown[])).rows }, "person", pd)), who).toMatch(/^[0-9]{6,30}$/);
      expect((await sql(who, "SELECT supplier_account_state($1) s", [sd]))[0].s).toBe("RECORDED");
    }
    expect((await sql(null, "SELECT reveal_supplier_account($1) v, reveal_person_account($2) w, supplier_account_state($1) s", [sd, pd]))[0]).toEqual({ v: null, w: null, s: "MASKED" });
    expect(await refused(user.selam, "SELECT account_number_enc FROM supplier_bank_details")).toMatch(/permission denied/);   // never read directly
  });
  it("company accounts keep their own rule (not part of this decision)", async () => {
    expect((await sql(user.bereket, "SELECT reveal_account_number('b0000000-0000-4000-8000-000000000002') v"))[0].v).toBeNull();
  });
});

describe("decision 9: notices, and the audit of every change", () => {
  it("supplier account additions, corrections, deactivations and reactivations reach the linked companies' Finance Managers", async () => {
    const d = await add(user.meron, "supplier", S_HAWASSA, "3000400050006");
    const acc = await accountOf(d);
    await sql(user.lidya, "SELECT supplier_bank_account_correct($1,$2,NULL,NULL,'Hawassa Packaging PLC (main)',NULL,NULL)", [acc, CBE_BANK]);
    await sql(user.meron, "SELECT supplier_bank_account_deactivate($1,'test notice')", [acc]);
    await sql(user.dawit, "SELECT supplier_bank_account_reactivate($1,'test notice back')", [acc]);
    const ev = await rows(owner, "SELECT id, event_type, payload FROM notification_outbox WHERE payload->>'account_id' = $1 ORDER BY created_at", [acc]);
    expect(ev.map((e) => e.event_type)).toEqual(["SUPPLIER_DESTINATION_CHANGED", "SUPPLIER_DESTINATION_CHANGED", "SUPPLIER_BANK_DETAILS_DEACTIVATED", "SUPPLIER_BANK_DETAILS_REACTIVATED"]);
    for (const e of ev) {
      const to = (await rows(owner, "SELECT user_id FROM outbox_recipients($1)", [e.id])).map((r) => r.user_id);
      expect(to, e.event_type).toEqual(expect.arrayContaining([user.dawit, user.yared]));   // ASKU's Finance Managers
    }
    const audit = await rows(owner, "SELECT action, metadata FROM audit_events WHERE entity_id = $1 AND (metadata->>'account' = $2) ORDER BY occurred_at", [S_HAWASSA, acc]);
    expect(audit.map((a) => a.action)).toEqual(["SUPPLIER_DESTINATION_CHANGED", "SUPPLIER_DESTINATION_CHANGED", "SUPPLIER_BANK_DETAILS_DEACTIVATED", "SUPPLIER_BANK_DETAILS_REACTIVATED"]);
    expect(audit[0].metadata).toMatchObject({ new_account: true, holder: [null, "Hawassa Packaging PLC"], bank_am: [null, "የኢትዮጵያ ንግድ ባንክ"] });
    expect(audit[1].metadata).toMatchObject({ new_account: false, holder: ["Hawassa Packaging PLC", "Hawassa Packaging PLC (main)"] });
  });
});

describe("versions never change; integrity", () => {
  it("a version cannot be edited or deleted; the integrity checks are clean (the seed's known gaps only)", async () => {
    await expect(owner.query("UPDATE supplier_bank_details SET account_holder = 'x' WHERE id = $1", [BD_HAWASSA])).rejects.toThrow(/cannot be edited/);
    await expect(owner.query("UPDATE person_payment_details SET account_holder = 'x' WHERE person_id = $1", [person])).rejects.toThrow(/cannot be edited/);
    await expect(owner.query("DELETE FROM person_payment_details WHERE person_id = $1", [person])).rejects.toThrow();
    const r = await owner.query(integritySql()); const list = (Array.isArray(r) ? r.at(-1)! : r).rows;
    expect(list.filter((x: { violations: string }) => Number(x.violations) !== 0)).toEqual([]);
  });
});

describe("the migration of existing data (from the schema before Phase 3)", () => {
  let old: Client, rest: () => Promise<void>, before: Record<string, unknown>[] = [], reqs: Record<string, unknown>[] = [], states: Record<string, unknown>[] = [];
  beforeAll(async () => {
    const d = await setupDb(OLD, { before: P3 }); old = d.owner; rest = d.migrateRest;
    // History as the schema before had it: a supplier corrected twice, a person with a bank account corrected and a Telebirr number, a request on each version.
    await old.query("BEGIN"); await actAs(old, user.meron);
    const i = protectIdNumber("CD-1112223", ASKU), p = (await old.query("SELECT person_payee_create($1,'Old Person','0911000444',$2,$3,$4,'TRANSFER') AS id", [ASKU, i.enc, i.last4, i.hash])).rows[0].id;
    const v1 = (await old.query("SELECT person_destination_add($1,'BANK','CBE','1111',$2,NULL,NULL,NULL,NULL) AS id", [p, encryptSecret("10001111")])).rows[0].id;
    await old.query("SELECT person_destination_add($1,'BANK','CBE','2222',$2,NULL,NULL,NULL,NULL)", [p, encryptSecret("10002222")]);
    await old.query("SELECT person_destination_add($1,'TELEBIRR',NULL,NULL,NULL,NULL,NULL,NULL,'0911 444 555')", [p]);
    await old.query("SELECT supplier_destination_add($1,'BANK','CBE','3333',$2,NULL,NULL,NULL,NULL)", [S_HAWASSA, encryptSecret("10003333")]);
    const { mk } = await import("./helpers");
    await mk(old, user.meron, { person: p, detail: v1, amounts: [100] });
    await old.query("COMMIT");
    before = (await old.query("SELECT 'S' t, to_jsonb(d) j FROM supplier_bank_details d UNION ALL SELECT 'P', to_jsonb(d) FROM person_payment_details d ORDER BY 1, 2")).rows;
    reqs = (await old.query("SELECT to_jsonb(r) j FROM payment_requests r ORDER BY id")).rows;
    states = (await old.query("SELECT id, destination_state(r) s FROM payment_requests r ORDER BY id")).rows;
    await rest();
  });
  afterAll(async () => { await old?.end(); });
  it("one account for each payee and kind; every version keeps every value it had; nothing is lost or duplicated", async () => {
    const after = (await old.query("SELECT 'S' t, to_jsonb(d) - 'account_id' - 'account_holder' - 'bank_id' - 'bank_name_am' j FROM supplier_bank_details d UNION ALL SELECT 'P', to_jsonb(d) - 'account_id' - 'account_holder' - 'bank_id' - 'bank_name_am' - 'is_active' - 'deactivated_at' - 'deactivated_by' - 'deactivation_reason' FROM person_payment_details d ORDER BY 1, 2")).rows;
    expect(after).toEqual(before);
    expect((await old.query("SELECT count(*)::int n FROM (SELECT supplier_id, kind FROM supplier_bank_details GROUP BY 1, 2) x")).rows[0].n).toBe((await old.query("SELECT count(*)::int n FROM supplier_bank_accounts")).rows[0].n);
    expect((await old.query("SELECT count(*)::int n FROM (SELECT person_id, kind FROM person_payment_details GROUP BY 1, 2) x")).rows[0].n).toBe((await old.query("SELECT count(*)::int n FROM person_payment_accounts")).rows[0].n);
    expect((await old.query("SELECT count(DISTINCT account_id)::int n FROM supplier_bank_details WHERE supplier_id = $1 AND kind = 'BANK'", [S_HAWASSA])).rows[0].n).toBe(1);   // its versions: one account
    expect((await old.query("SELECT count(*)::int n FROM person_payment_details WHERE is_active AND account_holder IS NULL")).rows[0].n).toBeGreaterThan(0);   // no holder invented
  });
  it("every request is unchanged and its destination state is the same as before", async () => {
    // Phase 4 (applied after it here) adds each request's bank account: derived from its version, tested in request-bank-accounts.test.ts.
    expect((await old.query("SELECT to_jsonb(r) - 'supplier_bank_account_id' - 'person_payment_account_id' j FROM payment_requests r ORDER BY id")).rows).toEqual(reqs);
    expect((await old.query("SELECT id, destination_state(r) s FROM payment_requests r ORDER BY id")).rows).toEqual(states);
  });
  it("the integrity checks after the migration are clean (the seed's known gaps only)", async () => {
    const r = await old.query(integritySql()); const list = (Array.isArray(r) ? r.at(-1)! : r).rows;
    expect(list.filter((x: { violations: string }) => Number(x.violations) !== 0)).toEqual([]);
  });
});
