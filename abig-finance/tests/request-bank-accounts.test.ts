import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Client } from "pg";
import { encryptSecret } from "../src/lib/crypto";
import { protectIdNumber } from "../src/lib/payees";
import { defaultDestination, type DestinationOption } from "../src/lib/destinations";
import { compose, type OutboxEvent } from "../src/lib/notification-text";
import { actAs, ASKU, AWASH, BD_ETHIO, BD_HAWASSA, fails, fn, integritySql, mk, rows, S_HAWASSA, setupDb, user } from "./helpers";

// ABIG-PMS Phase 4: payment destination integration (migration 20261129000000_request_bank_accounts). A request names the stable identity of the bank account it pays,
// derived by the database from the version chosen; the form never chooses a bank account for the user; what is posted is checked on the server and in the database; the
// identity stays through editing, the workflow, destination changes and letters; recurring payments name their bank account explicitly and never switch it; notices of
// deactivation reach whoever has open requests on the account; Telebirr short codes and one-time payees are unchanged; the migration of existing requests and templates.
const DB = "abig_test_request_accounts", OLD = "abig_test_request_accounts_old", P4 = "20261129000000_request_bank_accounts";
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
const { requestFormOptions } = await import("../src/lib/requests");
const { templateList, templateStatus } = await import("../src/lib/recurring");

let owner: Client; let as: Awaited<ReturnType<typeof setupDb>>["as"];
let vat = "", person = "";
type Fields = Record<string, string>;
async function call(who: string, action: (f: FormData) => Promise<unknown>, fields: Fields) {
  env.actingAs = who; const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.append(k, v);
  try { await action(f); } catch (e) { if (e instanceof Redirected) { const u = new URL(e.url, "http://x"); return { path: u.pathname, msg: u.searchParams.get("msg"), err: u.searchParams.get("err") }; } throw e; }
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
const addAccount = (who: string, kind: "supplier" | "person", payee: string, number: string, o: { bank?: string; holder?: string } = {}) =>
  sql(who, `SELECT ${kind}_bank_account_add($1,$2,NULL,NULL,$3,$4,$5) AS id`, [payee, o.bank ?? CBE_BANK, o.holder ?? "Hawassa Packaging PLC", enc(number).last4, enc(number).enc]).then((r) => r[0].id as string);
const accountOf = async (detail: string, table = "supplier_bank_details") => (await rows(owner, `SELECT account_id FROM ${table} WHERE id = $1`, [detail]))[0].account_id as string;
const currentOf = async (account: string, table = "supplier_bank_details") => (await rows(owner, `SELECT id FROM ${table} WHERE account_id = $1 AND is_current`, [account]))[0].id as string;
const req = async (id: string) => (await rows(owner, "SELECT workflow_state::text s, supplier_bank_detail_id sd, supplier_bank_account_id sa, person_payment_detail_id pd, person_payment_account_id pa, destination_type::text t FROM payment_requests WHERE id = $1", [id]))[0];
const state = async (id: string) => (await rows(owner, "SELECT destination_state(r) s FROM payment_requests r WHERE id = $1", [id]))[0].s as string;
const version = async (id: string) => (await rows(owner, "SELECT version FROM payment_requests WHERE id = $1", [id]))[0].version as number;
const form = (o: Fields = {}): Fields => ({ target: `${ASKU}|SUPPLIER|${S_HAWASSA}`, payment_method: "TRANSFER", account: AWASH, priority: "NORMAL", amount_input_mode: "TOTAL", entered_amount: "100", vat_rate_id: vat, due: "2027-12-31", amt: "", ...o });
const idOf = (path: string) => path.split("/").pop()!;
const today = async () => (await rows(owner, "SELECT addis_day(treasury_now())::text d"))[0].d as string;
const TEMPLATE = "SELECT recurring_template_save($1,$2,'Office rent',$3,$4,$5,$6,500,false,'MONTHLY',addis_day(treasury_now()) + 1,NULL,0,'NORMAL',NULL,$7::destination_type,$8::uuid) AS id";   // due tomorrow: generated only when a test makes it due
const saveTemplate = (who: string, o: { id?: string | null; payeeType?: string; payee?: string; method?: string; type?: string | null; account?: string | null; debit?: string }) =>
  sql(who, TEMPLATE, [o.id ?? null, ASKU, o.payeeType ?? "SUPPLIER", o.payee ?? S_HAWASSA, o.debit ?? AWASH, o.method ?? "TRANSFER", o.type === undefined ? "BANK_ACCOUNT" : o.type, o.account ?? null]).then((r) => r[0].id as string);
/** Makes a template due today and runs the generator; returns the Draft it made for that occurrence. */
async function generate(template: string) {
  await owner.query("UPDATE recurring_payment_templates SET next_date = addis_day(treasury_now()), anchor_day = extract(day FROM addis_day(treasury_now()))::int WHERE id = $1", [template]);
  await owner.query("SELECT generate_recurring_requests()");
  return (await rows(owner, "SELECT id FROM payment_requests WHERE recurring_template_id = $1 AND recurring_occurrence = $2::date", [template, await today()]))[0]?.id as string | undefined;
}

let first = "", second = "", other = "";   // Hawassa Packaging's two bank accounts; another supplier's
beforeAll(async () => {
  ({ owner, as, appUrl: env.appUrl } = await setupDb(DB));
  await owner.query("UPDATE banks SET name_am = 'የኢትዮጵያ ንግድ ባንክ' WHERE name = 'CBE'; UPDATE banks SET name_am = 'አዋሽ ባንክ' WHERE name = 'Awash'");
  vat = (await rows(owner, "SELECT id FROM tax_vat_rates WHERE is_active ORDER BY rate_percent LIMIT 1"))[0].id;
  first = await accountOf(BD_HAWASSA);
  second = await accountOf(await addAccount(user.meron, "supplier", S_HAWASSA, "2000300040005", { bank: AWASH_BANK }));
  other = await accountOf(BD_ETHIO);
  const i = protectIdNumber("AB-1234567", ASKU);
  person = (await sql(user.meron, "SELECT person_payee_create($1,'Almaz Bekele','0911000333',$2,$3,$4,'TRANSFER') AS id", [ASKU, i.enc, i.last4, i.hash]))[0].id;
});
afterAll(async () => { await owner?.end(); });

describe("decision 1: a request's bank account is derived by the database from the version chosen", () => {
  it("a request on a version names that version's account; a person's request names the person's account; a Telebirr short code names its own details' identity (one per payee and kind, Phase 3)", async () => {
    const r = await committed(user.meron, (c) => mk(c, user.meron, { amounts: [100] }));
    expect(await req(r)).toMatchObject({ sd: BD_HAWASSA, sa: first, pa: null });
    const pd = await addAccount(user.meron, "person", person, "1000100020001234", { holder: "Almaz Bekele" });
    const p = await committed(user.meron, (c) => mk(c, user.meron, { person, detail: pd, amounts: [100] }));
    expect(await req(p)).toMatchObject({ pd, pa: await accountOf(pd, "person_payment_details"), sa: null });
    const code = (await sql(user.meron, "SELECT supplier_destination_add($1,'TELEBIRR_SHORT_CODE',NULL,NULL,NULL,NULL,NULL,'889900',NULL) AS id", [S_HAWASSA]))[0].id;
    const t = await committed(user.meron, (c) => mk(c, user.meron, { bank: code, amounts: [100] }));
    expect(await req(t)).toMatchObject({ sd: code, sa: await accountOf(code), t: "TELEBIRR_SHORT_CODE" });
  });
  it("the application cannot name an account: the columns are not writable by it; the owner's forged value is replaced by the version's", async () => {
    expect(await refused(user.meron, "INSERT INTO payment_requests (debtor_company_id, supplier_id, supplier_bank_detail_id, supplier_bank_account_id, debit_account_id, created_by, total_amount) VALUES ($1,$2,$3,$4,$5,$6,1)",
      [ASKU, S_HAWASSA, BD_HAWASSA, second, AWASH, user.meron])).toMatch(/permission denied/);
    const r = await committed(user.meron, (c) => mk(c, user.meron, { amounts: [100] }));
    expect(await refused(user.meron, "UPDATE payment_requests SET supplier_bank_account_id = $2 WHERE id = $1", [r, second])).toMatch(/permission denied/);
    await owner.query("UPDATE payment_requests SET supplier_bank_account_id = $2 WHERE id = $1", [r, second]);
    expect((await req(r)).sa).toBe(first);   // derived again from the version
  });
  it("without the derivation, the keys refuse an account that is not the version's, and an account without a version", async () => {
    const r = await committed(user.meron, (c) => mk(c, user.meron, { amounts: [100] }));
    await owner.query("BEGIN");
    try {
      await owner.query("ALTER TABLE payment_requests DISABLE TRIGGER payment_requests_destination_account");
      await expect(owner.query("UPDATE payment_requests SET supplier_bank_account_id = $2 WHERE id = $1", [r, second])).rejects.toThrow(/payment_requests_supplier_account_fk/);
    } finally { await owner.query("ROLLBACK"); }
    await owner.query("BEGIN");
    try {
      await owner.query("ALTER TABLE payment_requests DISABLE TRIGGER payment_requests_destination_account");
      await expect(owner.query("UPDATE payment_requests SET supplier_bank_account_id = NULL WHERE id = $1", [r])).rejects.toThrow(/payment_requests_supplier_account_chk/);
    } finally { await owner.query("ROLLBACK"); }
    expect((await req(r)).sa).toBe(first);
  });
});

describe("decisions 3 and 5: the form never chooses a bank account; the server and the database check what is posted", () => {
  it("nothing is preselected for a bank transfer, with one bank account or several; a supplier's Telebirr short code is still preselected (decision 4)", () => {
    const bank = (id: string): DestinationOption => ({ id, type: "BANK_ACCOUNT", label: "CBE ••••1234", account: id });
    for (const p of ["SUPPLIER", "PERSON"]) {
      expect(defaultDestination(p, "TRANSFER", [bank("a")])).toBe("");
      expect(defaultDestination(p, "TRANSFER", [bank("a"), bank("b")])).toBe("");
    }
    expect(defaultDestination("SUPPLIER", "TRANSFER", [bank("a"), { id: "c", type: "TELEBIRR_SHORT_CODE", label: "Telebirr short code 889900" }])).toBe("c");
  });
  it("the options: each active account's current version, with its account, bank in both languages and the masked number only", async () => {
    const o = await committed(user.meron, (c) => requestFormOptions({ q: async (q, p) => (await c.query(q, p as unknown[])).rows }));
    const banks = o.payees.find((x: { payee_id: string }) => x.payee_id === S_HAWASSA)!.destinations.filter((d: DestinationOption) => d.type === "BANK_ACCOUNT");
    expect(banks.map((d: DestinationOption) => d.account).sort()).toEqual([first, second].sort());
    expect(banks.find((d: DestinationOption) => d.account === second)!.label).toMatch(/^Awash · አዋሽ ባንክ ••••0005 — Hawassa Packaging PLC$/);
    expect(JSON.stringify(banks)).not.toMatch(/2000300040005/);
  });
  it("a request to the second account names it; another payee's, an inactive or an outdated version is refused and nothing is saved", async () => {
    const v2 = await currentOf(second);
    const a = await call(user.meron, actions.createRequest, form({ destination: v2 })); expect(a.err).toBeNull();
    expect(await req(idOf(a.path))).toMatchObject({ s: "DRAFT", sd: v2, sa: second, t: "BANK_ACCOUNT" });
    const n = (await rows(owner, "SELECT count(*)::int n FROM payment_requests"))[0].n;
    const NOT = /Choose one of this payee's active bank accounts or current payment details/;
    expect((await call(user.meron, actions.createRequest, form({ destination: BD_ETHIO }))).err).toMatch(NOT);   // another vendor's account
    // An outdated version: the account corrected since.
    const third = await accountOf(await addAccount(user.meron, "supplier", S_HAWASSA, "3000400050006"));
    const old = await currentOf(third);
    await sql(user.lidya, "SELECT supplier_bank_account_correct($1,$2,NULL,NULL,'Hawassa Packaging P.L.C.',NULL,NULL)", [third, CBE_BANK]);
    expect((await call(user.meron, actions.createRequest, form({ destination: old }))).err).toMatch(NOT);
    // An inactive account.
    await sql(user.meron, "SELECT supplier_bank_account_deactivate($1,'Closed')", [third]);
    expect((await call(user.meron, actions.createRequest, form({ destination: await currentOf(third) }))).err).toMatch(NOT);
    expect((await rows(owner, "SELECT count(*)::int n FROM payment_requests"))[0].n).toBe(n);
  });
  it("without a choice a draft is saved without a destination; submitting says to choose the bank account, or that the payee has none active", async () => {
    const a = await call(user.meron, actions.createAndSubmitRequest, form({ destination: "" }));
    expect(await req(idOf(a.path))).toMatchObject({ s: "DRAFT", sd: null, sa: null });
    expect(a.err).toMatch(/supplier payment details are required for a bank transfer payment; cash and cheque need none\. Choose the bank account it goes to: none is chosen automatically/);
    const s = (await rows(owner, "INSERT INTO suppliers (legal_name, created_by) VALUES ('No Account Trading', $1) RETURNING id", [user.meron]))[0].id;
    await owner.query("INSERT INTO company_suppliers (company_id, supplier_id, created_by) VALUES ($1,$2,$3)", [ASKU, s, user.meron]);
    const b = await call(user.meron, actions.createAndSubmitRequest, form({ target: `${ASKU}|SUPPLIER|${s}`, destination: "" }));
    expect(b.err).toMatch(/This payee has no active bank account: add one under Suppliers or People, or choose another method or destination/);
  });
  it("editing a draft without changing its destination keeps the version and the account; changing the method or the payee clears them", async () => {
    const v2 = await currentOf(second);
    const a = await call(user.meron, actions.createRequest, form({ destination: v2 })); const id = idOf(a.path);
    const edit = (o: Fields) => call(user.meron, actions.saveDraft, { id, supplier: S_HAWASSA, ...form({ destination: v2, ...o }) });
    expect((await edit({ entered_amount: "150" })).err).toBeNull();
    expect(await req(id)).toMatchObject({ sd: v2, sa: second });
    expect((await edit({ payment_method: "CHEQUE" })).err).toBeNull();
    expect(await req(id)).toMatchObject({ sd: null, sa: null, t: null });
    expect((await edit({ destination: v2 })).err).toBeNull();
    expect(await req(id)).toMatchObject({ sd: v2, sa: second });
    // Another payee: the old payee's account is not its own and is refused; without a choice the draft has none.
    const s2 = (await rows(owner, "SELECT supplier_id FROM supplier_bank_details WHERE id = $1", [BD_ETHIO]))[0].supplier_id;
    await owner.query("INSERT INTO company_suppliers (company_id, supplier_id, created_by) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [ASKU, s2, user.meron]);
    expect((await call(user.meron, actions.saveDraft, { id, ...form({ destination: v2 }), supplier: s2 })).err).toMatch(/Choose one of this payee's active bank accounts/);
    expect(await req(id)).toMatchObject({ sd: v2, sa: second });
  });
});

describe("decisions 6 and 7: the account stays through the workflow; corrections and deactivations hold as before", () => {
  let r = "";
  it("submission, verification and authorization keep the version and the account; the audit snapshot names the account", async () => {
    const v2 = await currentOf(second);
    const a = await call(user.meron, actions.createAndSubmitRequest, form({ destination: v2 })); r = idOf(a.path); expect(a.err).toBeNull();
    await sql(user.dawit, "SELECT wf_verify($1,$2)", [r, await version(r)]);
    await sql(user.kebede, "SELECT wf_authorize($1,$2)", [r, await version(r)]);
    expect(await req(r)).toMatchObject({ s: "AUTHENTICATED", sd: v2, sa: second });
    expect((await rows(owner, "SELECT request_snapshot($1) j", [r]))[0].j).toMatchObject({ supplier_bank_detail_id: v2, supplier_bank_account_id: second, person_payment_account_id: null });
  });
  it("adding another bank account changes no request (decision 8 of Phase 3, kept)", async () => {
    const before = await rows(owner, "SELECT to_jsonb(r) j FROM payment_requests r ORDER BY id");
    const states = await rows(owner, "SELECT id, destination_state(r) s FROM payment_requests r ORDER BY id");
    await addAccount(user.meron, "supplier", S_HAWASSA, "4000500060007");
    expect(await rows(owner, "SELECT to_jsonb(r) j FROM payment_requests r ORDER BY id")).toEqual(before);
    expect(await rows(owner, "SELECT id, destination_state(r) s FROM payment_requests r ORDER BY id")).toEqual(states);
  });
  it("a correction holds it (OUTDATED); the change to the new version keeps the account and is reviewed again; deactivation and reactivation as before", async () => {
    const old = await currentOf(second);
    await sql(user.lidya, "SELECT supplier_bank_account_correct($1,$2,NULL,NULL,'Hawassa Packaging PLC (Piassa)',NULL,NULL)", [second, AWASH_BANK]);
    expect(await state(r)).toBe("OUTDATED");
    expect((await req(r)).sd).toBe(old);   // the version it was approved on stays until someone changes it
    const v3 = await currentOf(second);
    await sql(user.meron, "SELECT wf_change_destination($1,$2,$3,'account holder corrected')", [r, await version(r), v3]);
    expect(await rows(owner, "SELECT destination_review, supplier_bank_detail_id sd, supplier_bank_account_id sa FROM payment_requests WHERE id = $1", [r])).toEqual([{ destination_review: "REVERIFY", sd: v3, sa: second }]);
    await sql(user.meron, "SELECT supplier_bank_account_deactivate($1,'Closed for a while')", [second]);
    expect(await state(r)).toBe("DEACTIVATED");
    await sql(user.dawit, "SELECT supplier_bank_account_reactivate($1,'Open again, confirmed by phone')", [second]);
    expect(await state(r)).toBe("CURRENT");
    expect(await req(r)).toMatchObject({ sd: v3, sa: second });
  });
});

describe("decisions 8 to 10: recurring payments name their bank account", () => {
  it("a payment to a bank account needs one of the payee's active accounts, chosen explicitly; nothing else names one", async () => {
    expect(await refused(user.meron, TEMPLATE, [null, ASKU, "SUPPLIER", S_HAWASSA, AWASH, "TRANSFER", "BANK_ACCOUNT", null])).toMatch(/choose the bank account this recurring payment goes to; none is chosen automatically/);
    expect(await refused(user.meron, TEMPLATE, [null, ASKU, "SUPPLIER", S_HAWASSA, AWASH, "TRANSFER", "BANK_ACCOUNT", other])).toMatch(/choose one of this supplier's bank accounts/);
    const closed = await accountOf(await addAccount(user.meron, "supplier", S_HAWASSA, "5000600070008"));
    await sql(user.meron, "SELECT supplier_bank_account_deactivate($1,'Closed')", [closed]);
    expect(await refused(user.meron, TEMPLATE, [null, ASKU, "SUPPLIER", S_HAWASSA, AWASH, "TRANSFER", "BANK_ACCOUNT", closed])).toMatch(/this bank account is inactive; choose an active one/);
    expect(await refused(user.meron, TEMPLATE, [null, ASKU, "SUPPLIER", S_HAWASSA, AWASH, "TRANSFER", "TELEBIRR_SHORT_CODE", first])).toMatch(/a bank account is chosen only for a payment to a bank account/);
    expect(await refused(user.meron, TEMPLATE, [null, ASKU, "SUPPLIER", S_HAWASSA, AWASH, "CHEQUE", null, first])).toMatch(/a bank account is chosen only for a payment to a bank account/);
    // A Telebirr short code needs no account (decision 4).
    expect(await saveTemplate(user.meron, { type: "TELEBIRR_SHORT_CODE" })).toMatch(/^[0-9a-f-]{36}$/);
  });
  it("through the form: the bank account posted is saved; without one the error says to choose it", async () => {
    const t: Fields = { target: `${ASKU}|SUPPLIER|${S_HAWASSA}`, name: "Warehouse rent", account: AWASH, payment_method: "TRANSFER", amount: "900", frequency: "MONTHLY", next_date: "2027-12-01", due_days: "0", priority: "NORMAL", destination_type: "BANK_ACCOUNT" };
    expect((await call(user.meron, actions.saveRecurringTemplate, t)).err).toMatch(/choose the bank account this recurring payment goes to/);
    expect((await call(user.meron, actions.saveRecurringTemplate, { ...t, bank_account: second })).err).toBeNull();
    expect((await rows(owner, "SELECT supplier_bank_account_id a FROM recurring_payment_templates WHERE name = 'Warehouse rent'"))[0].a).toBe(second);
    // A Telebirr destination ignores a posted account.
    expect((await call(user.meron, actions.saveRecurringTemplate, { ...t, name: "Telebirr rent", destination_type: "TELEBIRR_SHORT_CODE", bank_account: second })).err).toBeNull();
  });
  it("with several active accounts the Draft pays the chosen account's current version, and follows its corrections (decision 10)", async () => {
    const t = await saveTemplate(user.meron, { account: second }), t2 = await saveTemplate(user.meron, { account: second });
    const d1 = (await generate(t))!;
    expect(await req(d1)).toMatchObject({ s: "DRAFT", sd: await currentOf(second), sa: second, t: "BANK_ACCOUNT" });
    expect((await rows(owner, "SELECT last_notice FROM recurring_payment_templates WHERE id = $1", [t]))[0].last_notice).toBeNull();
    await sql(user.lidya, "SELECT supplier_bank_account_correct($1,$2,NULL,NULL,'Hawassa Packaging PLC',NULL,NULL)", [second, AWASH_BANK]);
    const d2 = (await generate(t2))!;
    expect(await req(d2)).toMatchObject({ sd: await currentOf(second), sa: second });
  });
  it("an inactive account: the Draft has no destination, the reason is recorded, the template keeps its account and never switches (decision 9)", async () => {
    const t = await saveTemplate(user.meron, { account: second });
    await sql(user.meron, "SELECT supplier_bank_account_deactivate($1,'Closed for audit')", [second]);
    const d = (await generate(t))!;
    expect(await req(d)).toMatchObject({ s: "DRAFT", sd: null, sa: null, t: "BANK_ACCOUNT" });
    const tpl = (await rows(owner, "SELECT supplier_bank_account_id a, last_notice, last_notice_at, last_error FROM recurring_payment_templates WHERE id = $1", [t]))[0];
    expect(tpl).toMatchObject({ a: second, last_error: null, last_notice: expect.stringMatching(/^the bank account chosen for this recurring payment is inactive: the Draft was created without a destination/) });
    expect(tpl.last_notice_at).not.toBeNull();
    expect((await rows(owner, "SELECT metadata->>'destination_notice' n FROM audit_events WHERE action = 'RECURRING_DRAFT_CREATED' AND entity_id = $1", [d]))[0].n).toMatch(/inactive/);
    const listed = (await committed(user.meron, (c) => templateList({ q: async (q, p) => (await c.query(q, p as unknown[])).rows }, ASKU))).find((x) => x.id === t)!;
    expect(listed).toMatchObject({ bank_account_id: second, bank_account_active: false });
    expect(templateStatus(listed)).toBe("Needs attention");
    expect(await refused(user.meron, "SELECT wf_submit($1)", [d])).toMatch(/Choose the bank account it goes to: none is chosen automatically/);
    // Choosing an active account clears the notice.
    await saveTemplate(user.meron, { id: t, account: first });
    expect((await rows(owner, "SELECT supplier_bank_account_id a, last_notice FROM recurring_payment_templates WHERE id = $1", [t]))[0]).toEqual({ a: first, last_notice: null });
    await sql(user.dawit, "SELECT supplier_bank_account_reactivate($1,'Open again after the audit')", [second]);
  });
  it("people: a bank account chosen explicitly; an inactive one gives a Draft without a destination (the person branch checks it is active)", async () => {
    const acc = (await rows(owner, "SELECT account_id a FROM person_payment_details WHERE person_id = $1 AND kind = 'BANK' AND is_current", [person]))[0].a;
    expect(await refused(user.meron, TEMPLATE, [null, ASKU, "PERSON", person, AWASH, "TRANSFER", "BANK_ACCOUNT", null])).toMatch(/choose the bank account/);
    expect(await refused(user.meron, TEMPLATE, [null, ASKU, "PERSON", person, AWASH, "TRANSFER", "BANK_ACCOUNT", first])).toMatch(/choose one of this person's bank accounts/);
    const t = await saveTemplate(user.meron, { payeeType: "PERSON", payee: person, account: acc }), t2 = await saveTemplate(user.meron, { payeeType: "PERSON", payee: person, account: acc });
    const d1 = (await generate(t))!;
    expect(await req(d1)).toMatchObject({ pd: await currentOf(acc, "person_payment_details"), pa: acc });
    await sql(user.meron, "SELECT person_bank_account_deactivate($1,'Closed')", [acc]);
    const d2 = (await generate(t2))!;
    expect(await req(d2)).toMatchObject({ pd: null, pa: null, t: "BANK_ACCOUNT" });
    await sql(user.dawit, "SELECT person_bank_account_reactivate($1,'Open again')", [acc]);
  });
  it("a template from before Phase 4 without an account: a Draft without a destination and a notice to choose one", async () => {
    const t = await saveTemplate(user.meron, { account: first });
    await owner.query("UPDATE recurring_payment_templates SET supplier_bank_account_id = NULL WHERE id = $1", [t]);   // as the migration leaves templates
    const d = (await generate(t))!;
    expect(await req(d)).toMatchObject({ sd: null, sa: null });
    expect((await rows(owner, "SELECT last_notice FROM recurring_payment_templates WHERE id = $1", [t]))[0].last_notice).toMatch(/^no bank account is chosen for this recurring payment/);
  });
});

describe("decision 11: deactivation notices reach the creators of open requests on any version of the account", () => {
  it("suppliers: the Finance Managers and whoever has an open request on the account, older versions included; not the creators of requests on other accounts", async () => {
    const acc = await accountOf(await addAccount(user.meron, "supplier", S_HAWASSA, "6000700080009"));
    const v1 = await currentOf(acc);
    await committed(user.lidya, (c) => mk(c, user.lidya, { bank: v1, amounts: [100] }));   // Lidya: a Draft on the first version
    await sql(user.lidya, "SELECT supplier_bank_account_correct($1,$2,NULL,NULL,'Hawassa Packaging PLC (Bole)',NULL,NULL)", [acc, CBE_BANK]);
    await committed(user.meron, (c) => mk(c, user.meron, { bank: BD_HAWASSA, amounts: [100] }));   // Meron: on another account only
    await sql(user.meron, "SELECT supplier_bank_account_deactivate($1,'Closed by the supplier')", [acc]);
    const ev = (await rows(owner, "SELECT id FROM notification_outbox WHERE event_type = 'SUPPLIER_BANK_DETAILS_DEACTIVATED' AND payload->>'account_id' = $1", [acc]))[0];
    const to = (await rows(owner, "SELECT user_id FROM outbox_recipients($1)", [ev.id])).map((x) => x.user_id);
    expect(to).toEqual(expect.arrayContaining([user.lidya, user.dawit, user.yared]));
    expect(to).not.toContain(user.meron);
  });
  it("people: a notice of its own, to the company's Finance Managers and the creators of open requests on the account", async () => {
    const pd = await addAccount(user.meron, "person", person, "7000800090001", { holder: "Almaz Bekele" });
    const acc = await accountOf(pd, "person_payment_details");
    await committed(user.lidya, (c) => mk(c, user.lidya, { person, detail: pd, amounts: [100] }));
    await sql(user.meron, "SELECT person_bank_account_deactivate($1,'Account closed')", [acc]);
    const ev = (await rows(owner, "SELECT id, event_type, payload, created_at FROM notification_outbox WHERE event_type = 'PERSON_BANK_DETAILS_DEACTIVATED' AND payload->>'account_id' = $1", [acc]))[0];
    expect(ev.payload).toMatchObject({ person_id: person, person_name: "Almaz Bekele", company_id: ASKU, reason: "Account closed", path: "/payees" });
    const to = (await rows(owner, "SELECT user_id FROM outbox_recipients($1)", [ev.id])).map((x) => x.user_id);
    expect(to).toEqual(expect.arrayContaining([user.lidya, user.dawit, user.yared]));
    expect(compose(ev as OutboxEvent, "http://localhost").subject).toMatch(/Almaz Bekele: a bank account was deactivated/);
  });
});

describe("integrity", () => {
  it("the integrity checks are clean (the seed's known gaps only)", async () => {
    const r = await owner.query(integritySql()); const list = (Array.isArray(r) ? r.at(-1)! : r).rows;
    expect(list.filter((x: { violations: string }) => Number(x.violations) !== 0)).toEqual([]);
  });
});

describe("decision 2: the migration of existing requests and templates (from the schema before Phase 4)", () => {
  let old: Client, rest: () => Promise<void>;
  let reqs: Record<string, unknown>[] = [], states: Record<string, unknown>[] = [], audit = "", templates: Record<string, unknown>[] = [], history: Record<string, unknown>[] = [], details = "", tpl = "";
  beforeAll(async () => {
    const d = await setupDb(OLD, { before: P4 }); old = d.owner; rest = d.migrateRest;
    // As the schema before Phase 4 has it: two bank accounts for Hawassa Packaging, requests on each and on an earlier version, a person's, a Telebirr one, a template.
    await old.query("UPDATE banks SET name_am = 'የኢትዮጵያ ንግድ ባንክ' WHERE name = 'CBE'; UPDATE banks SET name_am = 'አዋሽ ባንክ' WHERE name = 'Awash'");
    await old.query("BEGIN"); await actAs(old, user.meron);
    const v2 = (await old.query("SELECT supplier_bank_account_add($1,$2,NULL,NULL,'Hawassa Packaging PLC',$3,$4) AS id", [S_HAWASSA, AWASH_BANK, "0005", encryptSecret("2000300040005")])).rows[0].id;
    await mk(old, user.meron, { bank: v2, amounts: [100] });
    await mk(old, user.meron, { amounts: [200] });   // on BD_HAWASSA, corrected below
    const i = protectIdNumber("CD-1112223", ASKU), p = (await old.query("SELECT person_payee_create($1,'Old Person','0911000444',$2,$3,$4,'TRANSFER') AS id", [ASKU, i.enc, i.last4, i.hash])).rows[0].id;
    const pd = (await old.query("SELECT person_bank_account_add($1,$2,NULL,NULL,'Old Person','1111',$3) AS id", [p, CBE_BANK, encryptSecret("10001111")])).rows[0].id;
    await mk(old, user.meron, { person: p, detail: pd, amounts: [300] });
    const code = (await old.query("SELECT supplier_destination_add($1,'TELEBIRR_SHORT_CODE',NULL,NULL,NULL,NULL,NULL,'889900',NULL) AS id", [S_HAWASSA])).rows[0].id;
    await mk(old, user.meron, { bank: code, amounts: [400] });
    tpl = (await old.query("SELECT recurring_template_save(NULL,$1,'Office rent','SUPPLIER',$2,$3,'TRANSFER',500,false,'MONTHLY',addis_day(treasury_now()) + 1,NULL,0,'NORMAL',NULL,'BANK_ACCOUNT') AS id", [ASKU, S_HAWASSA, AWASH])).rows[0].id;
    await actAs(old, user.lidya);
    await old.query("SELECT supplier_bank_account_correct((SELECT account_id FROM supplier_bank_details WHERE id = $1),$2,NULL,NULL,'Hawassa Packaging P.L.C.',$3,$4)", [BD_HAWASSA, CBE_BANK, "2210", encryptSecret("1000555512210")]);   // the seed's details have no full number
    await old.query("COMMIT");
    reqs = (await old.query("SELECT to_jsonb(r) j FROM payment_requests r ORDER BY id")).rows;
    states = (await old.query("SELECT id, destination_state(r) s FROM payment_requests r ORDER BY id")).rows;
    audit = (await old.query("SELECT count(*) || ':' || md5(string_agg(to_jsonb(a)::text, '|' ORDER BY id)) h FROM audit_events a")).rows[0].h;
    templates = (await old.query("SELECT to_jsonb(t) j FROM recurring_payment_templates t ORDER BY id")).rows;
    history = (await old.query("SELECT to_jsonb(h) j FROM recurring_destination_history h ORDER BY id")).rows;
    details = (await old.query("SELECT md5(string_agg(to_jsonb(d)::text, '|' ORDER BY id)) h FROM supplier_bank_details d")).rows[0].h;
    await rest();
  });
  afterAll(async () => { await old?.end(); });
  it("every request keeps every value; its new account is its version's account; destination states and the audit are unchanged", async () => {
    const after = (await old.query("SELECT to_jsonb(r) - 'supplier_bank_account_id' - 'person_payment_account_id' j FROM payment_requests r ORDER BY id")).rows;
    expect(after).toEqual(reqs);
    expect((await old.query("SELECT id, destination_state(r) s FROM payment_requests r ORDER BY id")).rows).toEqual(states);
    expect(states.map((s) => s.s).sort()).toEqual(["CURRENT", "CURRENT", "CURRENT", "OUTDATED"]);   // the corrected version's request stays held
    const wrong = await old.query(`SELECT r.id FROM payment_requests r LEFT JOIN supplier_bank_details s ON s.id = r.supplier_bank_detail_id LEFT JOIN person_payment_details p ON p.id = r.person_payment_detail_id
      WHERE r.supplier_bank_account_id IS DISTINCT FROM s.account_id OR r.person_payment_account_id IS DISTINCT FROM p.account_id`);
    expect(wrong.rows).toEqual([]);
    expect((await old.query("SELECT count(*)::int n FROM payment_requests WHERE supplier_bank_account_id IS NOT NULL OR person_payment_account_id IS NOT NULL")).rows[0].n).toBe(4);   // the Telebirr short code's too: its details' identity
    expect((await old.query("SELECT count(*) || ':' || md5(string_agg(to_jsonb(a)::text, '|' ORDER BY id)) h FROM audit_events a")).rows[0].h).toBe(audit);
    expect((await old.query("SELECT md5(string_agg(to_jsonb(d)::text, '|' ORDER BY id)) h FROM supplier_bank_details d")).rows[0].h).toBe(details);
  });
  it("templates keep every value and name no account (none is chosen for anybody); their history is unchanged", async () => {
    expect((await old.query("SELECT to_jsonb(t) - 'supplier_bank_account_id' - 'person_payment_account_id' - 'last_notice' - 'last_notice_at' j FROM recurring_payment_templates t ORDER BY id")).rows).toEqual(templates);
    expect((await old.query("SELECT supplier_bank_account_id, person_payment_account_id, last_notice FROM recurring_payment_templates WHERE id = $1", [tpl])).rows).toEqual([{ supplier_bank_account_id: null, person_payment_account_id: null, last_notice: null }]);
    expect((await old.query("SELECT to_jsonb(h) - 'bank_account_id' j FROM recurring_destination_history h ORDER BY id")).rows).toEqual(history);
  });
  it("the integrity checks after the migration are clean (the seed's known gaps only)", async () => {
    const r = await old.query(integritySql()); const list = (Array.isArray(r) ? r.at(-1)! : r).rows;
    expect(list.filter((x: { violations: string }) => Number(x.violations) !== 0)).toEqual([]);
  });
  it("such a template's next Draft has no destination and says to choose the bank account; saving it again requires one", async () => {
    await old.query("UPDATE recurring_payment_templates SET next_date = addis_day(treasury_now()), anchor_day = extract(day FROM addis_day(treasury_now()))::int WHERE id = $1", [tpl]);
    await old.query("SELECT generate_recurring_requests()");
    expect((await old.query("SELECT supplier_bank_detail_id, supplier_bank_account_id, destination_type::text t FROM payment_requests WHERE recurring_template_id = $1", [tpl])).rows).toEqual([{ supplier_bank_detail_id: null, supplier_bank_account_id: null, t: "BANK_ACCOUNT" }]);
    expect((await old.query("SELECT last_notice FROM recurring_payment_templates WHERE id = $1", [tpl])).rows[0].last_notice).toMatch(/^no bank account is chosen/);
    await old.query("BEGIN"); await actAs(old, user.meron);
    await expect(old.query("SELECT recurring_template_save($1,$2,'Office rent','SUPPLIER',$3,$4,'TRANSFER',500,false,'MONTHLY',addis_day(treasury_now()) + 40,NULL,0,'NORMAL',NULL,'BANK_ACCOUNT')", [tpl, ASKU, S_HAWASSA, AWASH])).rejects.toThrow(/choose the bank account/);
    await old.query("ROLLBACK");
  });
});
