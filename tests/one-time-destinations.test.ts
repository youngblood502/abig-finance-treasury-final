import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";
import { actAs, ASKU, AWASH, BERBERO, enterFigure, fails, fn, integritySql, rows, S_HAWASSA, setupDb, urlFor, user } from "./helpers";
import { protectAccountNumber } from "../src/lib/account-numbers";
import { defaultOneTime, oneTimeLabel } from "../src/lib/destinations";
import { loadRequest, reviewQueue } from "../src/lib/requests";
import { loadVoucher } from "../src/lib/voucher";

// One-time payees (docs/PHASE2-ONE-TIME-PAYEE-DESIGN.md, design A): class, separate identifiers, and corrections as new rows linked to the row they replace.
// DM1, DM2, DM5, DM7, DM8, DM10, DM11. People as in destinations.test.ts.
const DB = "abig_test_one_time_destinations", M = "20261125000400_one_time_destinations";
vi.setConfig({ testTimeout: 60_000 });
let owner: Client; let as: Awaited<ReturnType<typeof setupDb>>["as"]; let wallet: string, cash: string;
const txq = (c: Client) => ({ q: async (sql: string, p?: unknown[]) => (await c.query(sql, p as unknown[])).rows });
async function tx<T>(f: (c: Client) => Promise<T>): Promise<T> { await owner.query("BEGIN"); try { return await f(owner); } finally { await owner.query("ROLLBACK"); } }
interface Ot { name?: string | null; phone?: string | null; bank?: string | null; number?: string | null; cls?: string | null; en?: string | null; am?: string | null; mobile?: string | null; code?: string | null }
const args = (o: Ot) => { const n = o.number ? protectAccountNumber(o.number) : null; return [o.name === undefined ? "Tesfaye Girma" : o.name, o.phone ?? null, o.bank ?? null, n?.last4 ?? null, n?.enc ?? null, o.cls === undefined ? "INDIVIDUAL" : o.cls, o.en ?? null, o.am ?? null, o.mobile ?? null, o.code ?? null]; };
const FULL: Ot = { bank: "CBE", number: "100022334455", mobile: "0912 345 678", code: "665544", cls: "BUSINESS" };
const CREATE = "SELECT one_time_payee_create($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) AS id", CORRECT = "SELECT one_time_payee_correct($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) AS id", CHANGE = "SELECT wf_change_destination($1,$2,$3,$4,$5::destination_type) AS v";
const enter = async (c: Client, o: Ot = FULL, who = user.meron, company = ASKU) => { await actAs(c, who); return (await rows(c, CREATE, [company, ...args(o)]))[0].id as string; };
type State = "DRAFT" | "RESERVED" | "VERIFIED" | "AUTHENTICATED" | "SCHEDULED";
const st = async (c: Client, id: string) => (await rows(c, "SELECT workflow_state::text s, version v, one_time_payee_id p, destination_type::text t, destination_review dr, verified_by vb, destination_confirmed_against ca, scheduled_for::text sf, destination_state(r) ds FROM payment_requests r WHERE id = $1", [id]))[0];
const step = async (c: Client, who: string, f: string, id: string) => { const v = (await st(c, id)).v; await actAs(c, who); return fn(c, f, id, v); };
const refused = async (c: Client, who: string, f: string, id: string) => { const v = (await st(c, id)).v; await actAs(c, who); return fails(c, `SELECT ${f}($1,$2)`, [id, v]); };
const request = async (c: Client, state: State, o: { type?: string | null; method?: string; account?: string; ot?: Ot } = {}) => {
  const payee = await enter(c, o.ot ?? FULL), method = o.method ?? "TRANSFER";
  const id = (await rows(c, "INSERT INTO payment_requests (debtor_company_id, payee_type, one_time_payee_id, debit_account_id, created_by, total_amount, payment_method, destination_type) VALUES ($1,'ONE_TIME',$2,$3,$4,1000,$5::payment_method,$6::destination_type) RETURNING id",
    [ASKU, payee, o.account ?? AWASH, user.meron, method, o.type === undefined ? (method === "TRANSFER" || method === "TELEBIRR" ? "BANK_ACCOUNT" : null) : o.type]))[0].id as string;
  await c.query("INSERT INTO payment_installments (request_id, seq, due_date, amount) VALUES ($1,1,'2027-12-01',1000)", [id]);
  if (state === "DRAFT") return id; await actAs(c, user.meron);
  if (state === "SCHEDULED") { await c.query("SELECT wf_schedule($1, addis_day(treasury_now()) + 3)", [id]); return id; }
  await fn(c, "wf_submit", id); if (state === "RESERVED") return id; await step(c, user.dawit, "wf_verify", id); if (state === "VERIFIED") return id; await step(c, user.kebede, "wf_authorize", id); return id;
};
const correct = async (c: Client, id: string, o: Ot, who = user.meron, why = "The payee sent the right one") => { const v = (await st(c, id)).v; await actAs(c, who); return (await rows(c, CORRECT, [id, v, ...args(o), why]))[0].id as string; };
const tryCorrect = async (c: Client, id: string, o: Ot, who = user.meron, why = "The payee sent the right one") => { const v = (await st(c, id)).v; await actAs(c, who); return fails(c, CORRECT, [id, v, ...args(o), why]); };
const change = async (c: Client, id: string, payee: string, type: string | null = null, who = user.meron) => { const v = (await st(c, id)).v; await actAs(c, who); return (await rows(c, CHANGE, [id, v, payee, "The payee sent the right one", type]))[0].v as number; };
const tryChange = async (c: Client, id: string, payee: string, type: string | null = null, who = user.meron) => { const v = (await st(c, id)).v; await actAs(c, who); return fails(c, CHANGE, [id, v, payee, "The payee sent the right one", type]); };
const money = async (c: Client) => ({ a: (await rows(c, "SELECT current_balance::text c, reserved_balance::text r FROM company_bank_accounts WHERE id = $1", [AWASH]))[0], n: Number((await rows(c, "SELECT count(*) n FROM bank_balance_history"))[0].n) });
const payeeRows = async (c: Client) => JSON.stringify(await rows(c, "SELECT * FROM one_time_payees ORDER BY id"));
const integrity = async (c: Client) => (await c.query(integritySql())).rows.filter((r) => Number(r.violations) > 0);
const NEW: Ot = { ...FULL, number: "999988887777", bank: "Dashen" };

beforeAll(async () => {
  const d = await setupDb(DB); owner = d.owner; as = d.as; await owner.query("BEGIN");
  await actAs(owner, user.kebede); wallet = await fn(owner, "register_wallet_account", ASKU, "ASKU Telebirr", "0911 000 111", 0) as string; cash = await fn(owner, "register_cash_account", ASKU, "Till", 0) as string;
  await actAs(owner, user.meron); await enterFigure(owner, wallet, 500000); await enterFigure(owner, cash, 300000); await owner.query("COMMIT");
});
afterAll(async () => { await owner?.end(); });

describe("the entry", () => {
  it("says whether the payee is a business or an individual; nothing else is accepted, not even by a direct statement", async () => {
    await tx(async (c) => {
      await actAs(c, user.meron);
      for (const cls of [null, "", "PERSON", "business"]) expect(await fails(c, CREATE, [ASKU, ...args({ cls })])).toMatch(/business or an individual/);
      expect(await fails(c, "INSERT INTO one_time_payees (company_id, full_name, created_by) VALUES ($1,'X',$2)", [ASKU, user.meron])).toMatch(/classified_chk/);
      for (const cls of ["BUSINESS", "INDIVIDUAL"]) expect((await rows(c, "SELECT payee_class k FROM one_time_payees WHERE id = $1", [await enter(c, { cls })]))[0].k).toBe(cls);
    });
  });
  it("keeps the phone, the mobile, the short code and the bank account apart, each with its rule", async () => {
    await tx(async (c) => {
      const id = await enter(c, { ...FULL, phone: "011 551 2345", en: "Bole", am: "ቦሌ" });
      expect((await rows(c, "SELECT phone, telebirr_mobile m, telebirr_short_code c, bank_name b, account_last4 l, branch_name_en e, branch_name_am a FROM one_time_payees WHERE id = $1", [id]))[0]).toEqual({ phone: "+251115512345", m: "+251912345678", c: "665544", b: "CBE", l: "4455", e: "Bole", a: "ቦሌ" });
      await actAs(c, user.meron);
      for (const [o, why] of [[{ mobile: "011 551 2345" }, /Ethiopian mobile/], [{ code: "12 34" }, /without spaces/], [{ code: "12 34" }, /without spaces/], [{ en: "Bole" }, /a branch goes with bank details/], [{ bank: "CBE", number: "123456789", en: "Head Office" }, /leave the branch empty/], [{ bank: "CBE" }, /both the bank and the full account number/], [{ name: " " }, /payee name is required/]] as [Ot, RegExp][]) expect(await fails(c, CREATE, [ASKU, ...args(o)])).toMatch(why);
      expect((await rows(c, "SELECT metadata m FROM audit_events WHERE action = 'ONE_TIME_PAYEE_ENTERED' AND entity_id = $1", [id]))[0].m).toMatchObject({ class: "BUSINESS", mobile: "+251912345678", short_code: "665544", account_last4: "4455", already_in_use: false });
    });
  });
  it("DM7: a number of a registered payee or an own wallet is accepted, warned of and audited; nobody is named", async () => {
    await tx(async (c) => {
      await actAs(c, user.meron); await fn(c, "supplier_destination_add", S_HAWASSA, "TELEBIRR_SHORT_CODE", null, null, null, null, null, "665544", null);
      const a = await enter(c, { cls: "BUSINESS", code: "665544" }), b = await enter(c, { mobile: "0911 000 111" }), d = await enter(c, { mobile: "0999 111 222" });
      expect([await fn(c, "one_time_shared", a), await fn(c, "one_time_shared", b), await fn(c, "one_time_shared", d)]).toEqual([true, true, false]);
      expect(JSON.stringify((await rows(c, "SELECT metadata m FROM audit_events WHERE entity_id = $1", [a]))[0].m)).toMatch(/"already_in_use":true/); expect(JSON.stringify(await rows(c, "SELECT metadata m FROM audit_events WHERE entity_id = $1", [a]))).not.toMatch(/Hawassa/);
      await actAs(c, user.lidya); expect(await fn(c, "one_time_shared", a)).toBeNull();   // not on a request she can see
    });
  });
});

describe("routes and defaults", () => {
  it("business: short code; individual: mobile, from a wallet only; otherwise nothing (DM8)", () => {
    expect([defaultOneTime("BUSINESS", "TRANSFER"), defaultOneTime("BUSINESS", "TELEBIRR"), defaultOneTime("INDIVIDUAL", "TELEBIRR"), defaultOneTime("INDIVIDUAL", "TRANSFER"), defaultOneTime("", "TELEBIRR"), defaultOneTime("BUSINESS", "CASH")]).toEqual(["TELEBIRR_SHORT_CODE", "TELEBIRR_SHORT_CODE", "TELEBIRR_MOBILE", "", "", ""]);
    expect(oneTimeLabel("TELEBIRR_MOBILE", { payee_class: "BUSINESS", bank: null, last4: null, mobile: null, short_code: "1" })).toBeNull();
  });
  for (const [m, t, ok] of [["TRANSFER", "BANK_ACCOUNT", true], ["TRANSFER", "TELEBIRR_SHORT_CODE", true], ["TRANSFER", "TELEBIRR_MOBILE", false], ["TELEBIRR", "BANK_ACCOUNT", true], ["TELEBIRR", "TELEBIRR_SHORT_CODE", true], ["TELEBIRR", "TELEBIRR_MOBILE", true]] as const) it(`${m} to ${t}: ${ok ? "goes all the way" : "is refused"}`, async () => {
    await tx(async (c) => {
      const account = m === "TELEBIRR" ? wallet : AWASH;
      if (ok) { expect(await st(c, await request(c, "AUTHENTICATED", { type: t, method: m, account }))).toMatchObject({ s: "AUTHENTICATED", t, ds: "CURRENT" }); return; }
      const p = await enter(c); expect(await fails(c, "INSERT INTO payment_requests (debtor_company_id, payee_type, one_time_payee_id, debit_account_id, created_by, total_amount, payment_method, destination_type) VALUES ($1,'ONE_TIME',$2,$3,$4,10,'TRANSFER','TELEBIRR_MOBILE')", [ASKU, p, AWASH, user.meron])).toMatch(/cannot go to a Telebirr mobile number/);
      const d = await request(c, "DRAFT"); expect(await fails(c, "UPDATE payment_requests SET destination_type = 'TELEBIRR_MOBILE' WHERE id = $1", [d])).toMatch(/cannot go to a Telebirr mobile number/);
      const r = await request(c, "RESERVED"); expect(await tryChange(c, r, (await st(c, r)).p, "TELEBIRR_MOBILE")).toMatch(/cannot go to a Telebirr mobile number/);
    });
  });
  it("the kind is chosen, never assumed; the kind without its details is not enough; a change of method drops a kind it cannot reach", async () => {
    await tx(async (c) => {
      const none = await request(c, "DRAFT", { type: null }); expect((await st(c, none)).t).toBeNull(); await actAs(c, user.meron); expect(await fails(c, "SELECT wf_submit($1)", [none])).toMatch(/choose where the payment goes/);
      for (const [t, m, a, why] of [["BANK_ACCOUNT", "TRANSFER", AWASH, /bank and full account number are required/], ["TELEBIRR_SHORT_CODE", "TRANSFER", AWASH, /short code is required/], ["TELEBIRR_MOBILE", "TELEBIRR", wallet, /Ethiopian mobile number is required/]] as const) { const id = await request(c, "DRAFT", { type: t, method: m, account: a, ot: { cls: "BUSINESS", phone: "0911 222 333" } }); await actAs(c, user.meron); expect(await fails(c, "SELECT wf_submit($1)", [id])).toMatch(why); }
      const id = await request(c, "DRAFT", { type: "TELEBIRR_MOBILE", method: "TELEBIRR", account: wallet }); await c.query("UPDATE payment_requests SET payment_method = 'TRANSFER' WHERE id = $1", [id]); expect((await st(c, id)).t).toBeNull();
      const keep = await request(c, "DRAFT", { type: "TELEBIRR_SHORT_CODE", method: "TELEBIRR", account: wallet }); await c.query("UPDATE payment_requests SET payment_method = 'TRANSFER' WHERE id = $1", [keep]); expect((await st(c, keep)).t).toBe("TELEBIRR_SHORT_CODE");
      const none2 = await request(c, "RESERVED", { method: "CASH", account: cash, ot: { cls: "INDIVIDUAL" } }); expect(await st(c, none2)).toMatchObject({ t: null, ds: "NONE" });
    });
  });
});

describe("a correction is a new row (append-only)", () => {
  it("links to the row it replaces; no existing row changes, ever; the request still names the old one, is shown and blocked", async () => {
    await tx(async (c) => {
      const id = await request(c, "RESERVED"), before = await payeeRows(c), was = await st(c, id), m = await money(c);
      const now = await correct(c, id, NEW, user.lidya); expect(now).not.toBe(was.p);
      expect((await payeeRows(c)).length).toBeGreaterThan(before.length); for (const r of JSON.parse(before) as { id: string }[]) expect(JSON.parse(JSON.stringify((await rows(c, "SELECT * FROM one_time_payees WHERE id = $1", [r.id]))[0]))).toEqual(r);
      expect((await rows(c, "SELECT replaces_id r, replaced_reason w, created_by b FROM one_time_payees WHERE id = $1", [now]))[0]).toEqual({ r: was.p, w: "The payee sent the right one", b: user.lidya });
      expect(await st(c, id)).toMatchObject({ p: was.p, v: was.v, s: "RESERVED", ds: "OUTDATED" }); expect(await money(c)).toEqual(m);
      expect(await refused(c, user.dawit, "wf_verify", id)).toMatch(/no longer the payee's current ones/);
      for (const sql of ["UPDATE one_time_payees SET full_name = 'x' WHERE id = $1", "DELETE FROM one_time_payees WHERE id = $1"]) expect(await fails(c, sql, [now])).toMatch(/append-only/);
      expect(await fails(c, "TRUNCATE one_time_payees CASCADE")).toMatch(/append-only/);
    });
  });
  it("the audit has who, which request, why, and the old and new value of each field; no full number", async () => {
    await tx(async (c) => {
      const id = await request(c, "VERIFIED"), old = (await st(c, id)).p, now = await correct(c, id, { ...NEW, name: "Tesfaye G. Bekele", code: "778899", mobile: "0933 111 222", cls: "INDIVIDUAL", en: "Bole", phone: "0911 999 888" }, user.lidya, "Wrong account");
      expect((await rows(c, "SELECT actor_id, company_id, entity_id, metadata m FROM audit_events WHERE action = 'ONE_TIME_DESTINATION_CHANGED'"))).toMatchObject([{ actor_id: user.lidya, company_id: ASKU, entity_id: now, m: { request: id, state: "VERIFIED", previous: old, reason: "Wrong account", name: ["Tesfaye Girma", "Tesfaye G. Bekele"], phone: [null, "+251911999888"], class: ["BUSINESS", "INDIVIDUAL"], bank: ["CBE", "Dashen"], last4: ["4455", "7777"], full_number_changed: true, branch_en: [null, "Bole"], mobile: ["+251912345678", "+251933111222"], short_code: ["665544", "778899"] } }]);
      expect(JSON.stringify(await rows(c, "SELECT metadata FROM audit_events"))).not.toMatch(/999988887777|100022334455|v1:/);
    });
  });
  it("only an Accountant of the company, with a reason, on a request that is submitted or scheduled and not sent; a transfer or Telebirr", async () => {
    await tx(async (c) => {
      const id = await request(c, "RESERVED");
      for (const who of [user.dawit, user.kebede, user.selam]) expect(await tryCorrect(c, id, NEW, who)).toMatch(/only an Accountant of this company/);
      for (const who of [user.nardos, user.fikru, user.bereket]) expect(await tryCorrect(c, id, NEW, who)).toMatch(/request not found/);
      expect(await tryCorrect(c, id, NEW, user.meron, "x")).toMatch(/reason is required/); await actAs(c, user.meron); expect(await fails(c, CORRECT, [id, 99, ...args(NEW), "Old screen"])).toMatch(/the request changed/);
      expect(await tryCorrect(c, id, { ...NEW, cls: null })).toMatch(/business or an individual/); expect(await tryCorrect(c, id, { ...FULL, number: null, bank: "Awash" })).toMatch(/full account number for the new bank/);
      const draft = await request(c, "DRAFT"), c1 = await request(c, "RESERVED", { method: "CASH", account: cash }), done = await request(c, "RESERVED"); expect(await tryCorrect(c, draft, NEW)).toMatch(/a draft is edited by its creator/); expect(await tryCorrect(c, c1, NEW)).toMatch(/have no destination/);
      const dv = (await st(c, done)).v; await actAs(c, user.meron); await fn(c, "wf_cancel", done, dv, "Not needed"); expect(await tryCorrect(c, done, NEW)).toMatch(/this request is closed/); const a = await request(c, "AUTHENTICATED"); await actAs(c, user.meron); await fn(c, "record_execution", a, null, "FT-1"); expect(await tryCorrect(c, a, NEW)).toMatch(/already sent/);
      const p = await request(c, "AUTHENTICATED"); await c.query("SELECT wf_mark_paid($1,$2)", [p, user.admin]); expect(await tryCorrect(c, p, NEW)).toMatch(/this request is closed|already sent/);
    });
  });
  it("nothing different writes nothing; an empty number keeps the one that is there for the same bank; a second correction continues the chain", async () => {
    await tx(async (c) => {
      const id = await request(c, "RESERVED"), p = (await st(c, id)).p, n = Number((await rows(c, "SELECT count(*) n FROM one_time_payees"))[0].n);
      expect(await correct(c, id, { ...FULL, number: null })).toBe(p); expect(Number((await rows(c, "SELECT count(*) n FROM one_time_payees"))[0].n)).toBe(n);
      const one = await correct(c, id, { ...FULL, number: null, name: "Tesfaye G." }); expect((await rows(c, "SELECT a.account_number_enc = b.account_number_enc same FROM one_time_payees a, one_time_payees b WHERE a.id = $1 AND b.id = $2", [p, one]))[0].same).toBe(true);
      const two = await correct(c, id, NEW); expect((await rows(c, "SELECT replaces_id r FROM one_time_payees WHERE id = $1", [two]))[0].r).toBe(one); expect([await fn(c, "one_time_current", p), await fn(c, "one_time_current", one), await fn(c, "one_time_current", two)]).toEqual([two, two, two]);
      expect(await tryChange(c, id, one)).toMatch(/choose the current details/); expect(await tryChange(c, id, p)).toMatch(/choose the current details/);
      expect(await fails(c, "INSERT INTO one_time_payees (company_id, full_name, created_by, payee_class, replaces_id, replaced_reason) VALUES ($1,'x',$2,'BUSINESS',$3,'again')", [ASKU, user.meron, p])).toMatch(/replaced_once/);
      expect(await fails(c, "INSERT INTO one_time_payees (company_id, full_name, created_by, payee_class, replaces_id, replaced_reason) VALUES ($1,'x',$2,'BUSINESS',$3,'other company')", [BERBERO, user.nardos, two])).toMatch(/replaces_fkey/);
    });
  });
  it("another request's correction, or an entry that corrects nothing, cannot be put on a request", async () => {
    await tx(async (c) => {
      const a = await request(c, "RESERVED"), b = await request(c, "RESERVED"), other = await correct(c, b, NEW), loose = await enter(c, NEW);
      for (const p of [other, loose]) expect(await tryChange(c, a, p)).toMatch(/choose the current details/);
      await c.query("SELECT set_config('app.wf','on',true)"); expect(await fails(c, "UPDATE payment_requests SET one_time_payee_id = $2 WHERE id = $1", [a, other])).toMatch(/pays its own one-time payee/); await c.query("SELECT set_config('app.wf','off',true)");
    });
  });
});

describe("the request after a correction (DM1, DM2, DM5, DM10, DM11)", () => {
  for (const state of ["RESERVED", "VERIFIED"] as const) it(`${state}: chosen, it goes back to RESERVED with its reservation; whoever corrected it neither verifies nor authorizes`, async () => {
    await tx(async (c) => {
      const id = await request(c, state), old = (await st(c, id)).p, m = await money(c), now = await correct(c, id, NEW, user.yared); await c.query("DELETE FROM notification_outbox");
      await change(c, id, now, null, user.yared); expect(await st(c, id)).toMatchObject({ s: "RESERVED", p: now, t: "BANK_ACCOUNT", vb: null, ds: "CURRENT", dr: null }); expect(await money(c)).toEqual(m);
      expect(await rows(c, "SELECT field f, old_value o, new_value n, actor_id a, workflow_stage w FROM adjustment_history WHERE request_id = $1", [id])).toEqual([{ f: "one_time_payee_id", o: old, n: now, a: user.yared, w: "SUBMISSION" }]);
      expect((await rows(c, "SELECT metadata m FROM audit_events WHERE entity_id = $1 AND action = 'REQUEST_RETURNED_FOR_DESTINATION_REVIEW'", [id]))[0].m).toMatchObject({ destination: ["CBE ••••4455", "Dashen ••••7777"], previous_detail: old, new_detail: now });
      expect((await rows(c, "SELECT event_type FROM notification_outbox WHERE request_id = $1", [id])).map((r) => r.event_type)).toEqual(["REQUEST_RESTARTED"]);
      for (const f of ["wf_verify"]) expect(await refused(c, user.yared, f, id)).toMatch(/you chose where this payment goes/); await step(c, user.dawit, "wf_verify", id); expect(await refused(c, user.yared, "wf_authorize", id)).toMatch(/you chose where this payment goes/);
      await step(c, user.kebede, "wf_authorize", id); expect((await st(c, id)).s).toBe("AUTHENTICATED"); expect(await integrity(c)).toEqual([]);
    });
  });
  it("DM12: whoever entered the correction neither verifies nor authorizes, also when somebody else chose it", async () => {
    await tx(async (c) => {
      const id = await request(c, "RESERVED"), now = await correct(c, id, NEW, user.yared); await change(c, id, now, null, user.meron);
      expect(await refused(c, user.yared, "wf_verify", id)).toMatch(/you entered the payment details this payment goes to; someone else must verify it/); await step(c, user.dawit, "wf_verify", id);
      expect(await refused(c, user.yared, "wf_authorize", id)).toMatch(/you entered .* someone else must authorize it/); await step(c, user.kebede, "wf_authorize", id);
    });
  });
  it("AUTHORIZED: held, verified and authorized again by two others, with no balance entry; not changed while the entry is current", async () => {
    await tx(async (c) => {
      const id = await request(c, "AUTHENTICATED"), p = (await st(c, id)).p, m = await money(c);
      expect(await tryChange(c, id, p, "TELEBIRR_SHORT_CODE")).toMatch(/still in use/);
      const now = await correct(c, id, NEW, user.lidya); await actAs(c, user.meron); expect(await fails(c, "SELECT record_execution($1,NULL,'FT')", [id])).toMatch(/no longer the payee's current ones/);
      await change(c, id, now, "TELEBIRR_SHORT_CODE", user.lidya); expect(await st(c, id)).toMatchObject({ s: "AUTHENTICATED", p: now, t: "TELEBIRR_SHORT_CODE", dr: "REVERIFY", ds: "CURRENT" }); expect(await money(c)).toEqual(m);
      await actAs(c, user.meron); expect(await fails(c, "SELECT record_execution($1,NULL,'FT')", [id])).toMatch(/waiting to be verified/); expect(await refused(c, user.lidya, "wf_reverify_destination", id)).toMatch(/permission/);
      await step(c, user.dawit, "wf_reverify_destination", id); await step(c, user.kebede, "wf_reauthorize_destination", id); await actAs(c, user.meron); await fn(c, "record_execution", id, null, "FT"); expect(await money(c)).toEqual(m); expect(await integrity(c)).toEqual([]);
    });
  });
  it("SCHEDULED: stays Scheduled with its date, and is submitted after the change; inactive company: allowed, and it waits", async () => {
    await tx(async (c) => {
      const id = await request(c, "SCHEDULED"), was = await st(c, id), now = await correct(c, id, NEW, user.lidya); await change(c, id, now, null, user.lidya); expect(await st(c, id)).toMatchObject({ s: "SCHEDULED", sf: was.sf, p: now, ds: "CURRENT" });
      const r = await request(c, "VERIFIED"), a = await request(c, "AUTHENTICATED"); await c.query("ALTER TABLE companies DISABLE TRIGGER USER"); await c.query("UPDATE companies SET is_active = false WHERE id = $1", [ASKU]); await c.query("ALTER TABLE companies ENABLE TRIGGER USER");
      for (const x of [r, a]) await change(c, x, await correct(c, x, NEW)); expect([(await st(c, r)).s, (await st(c, a)).dr]).toEqual(["RESERVED", "REVERIFY"]);
      await actAs(c, user.meron); expect(await fails(c, "SELECT record_execution($1,NULL,'FT')", [a])).toMatch(/waiting to be verified/);
    });
  });
  it("the earlier entry confirmed instead, in each state; again if it is corrected again; ended by a change", async () => {
    await tx(async (c) => {
      const r = await request(c, "RESERVED"), v = await request(c, "VERIFIED"), a = await request(c, "AUTHENTICATED"); for (const id of [r, v, a]) await correct(c, id, NEW, user.lidya);
      for (const id of [r, v, a]) expect(await refused(c, user.meron, "wf_confirm_destination", id)).toMatch(/permission|creator/);
      const p = (await st(c, r)).p; await step(c, user.dawit, "wf_confirm_destination", r); expect(await st(c, r)).toMatchObject({ s: "VERIFIED", p, ds: "CONFIRMED" }); await step(c, user.kebede, "wf_authorize", r);
      await step(c, user.dawit, "wf_confirm_destination", v); await correct(c, v, { ...NEW, number: "555566667777" }, user.lidya); expect((await st(c, v)).ds).toBe("OUTDATED"); expect(await refused(c, user.kebede, "wf_authorize", v)).toMatch(/no longer/);
      await change(c, v, await fn(c, "one_time_current", (await st(c, v)).p) as string); expect(await st(c, v)).toMatchObject({ ca: null, s: "RESERVED", ds: "CURRENT" });
      await step(c, user.dawit, "wf_confirm_destination", a); expect(await st(c, a)).toMatchObject({ dr: "REAUTHORIZE" }); await step(c, user.kebede, "wf_reauthorize_destination", a); await actAs(c, user.meron); await fn(c, "record_execution", a, null, "FT");
    });
  });
  it("another kind of the same entry, while nothing is authorized, is a change of destination too", async () => {
    await tx(async (c) => {
      const id = await request(c, "VERIFIED"), p = (await st(c, id)).p; expect(await tryChange(c, id, p)).toMatch(/already pays to these/); expect(await tryChange(c, id, p, "BANK_ACCOUNT")).toMatch(/already pays to these/);
      await change(c, id, p, "TELEBIRR_SHORT_CODE"); expect(await st(c, id)).toMatchObject({ s: "RESERVED", p, t: "TELEBIRR_SHORT_CODE" });
      const only = await request(c, "RESERVED", { ot: { bank: "CBE", number: "123456789012" } }); expect(await tryChange(c, only, (await st(c, only)).p, "TELEBIRR_SHORT_CODE")).toMatch(/no details of the kind chosen/);
    });
  });
  it("returned to a draft while a correction waits: not submitted as it is; its creator's own edit makes it current again", async () => {
    await tx(async (c) => {
      const id = await request(c, "RESERVED"), p = (await st(c, id)).p; await correct(c, id, NEW, user.lidya); const v = (await st(c, id)).v; await actAs(c, user.dawit); await fn(c, "wf_return", id, v, "Use the corrected details");
      await actAs(c, user.meron); expect(await fails(c, "SELECT wf_submit($1)", [id])).toMatch(/no longer/);
      const mine = (await rows(c, "SELECT one_time_payee_revise($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) id", [id, ...args({ ...FULL, number: null })]))[0].id; expect(mine).not.toBe(p); expect(await st(c, id)).toMatchObject({ p: mine, ds: "CURRENT" }); await fn(c, "wf_submit", id);
    });
  });
  it("at the same moment: a correction and a verification, two corrections: the second is told the request changed or sees it", async () => {
    const open = async () => { const c = new Client({ connectionString: urlFor(DB) }); await c.connect(); return c; };
    const fresh = async () => { await owner.query("BEGIN"); const id = await request(owner, "RESERVED"); await owner.query("COMMIT"); return id; };
    for (const [first, second, out] of [["correct", "verify", /no longer the payee's current ones/], ["correct", "correct", /done/]] as const) {
      const id = await fresh(), a = await open(), b = await open();
      try {
        await a.query("BEGIN"); await correct(a, id, NEW, user.lidya); await b.query("BEGIN"); let settled = false;
        const later = (second === "verify" ? step(b, user.dawit, "wf_verify", id) : correct(b, id, { ...NEW, number: "121212121212" })).then(() => "done", (e) => String(e.message)).finally(() => { settled = true; });
        await new Promise((r) => setTimeout(r, 400)); expect({ first, second, waited: !settled }).toEqual({ first, second, waited: true }); await a.query("COMMIT"); expect(await later).toMatch(out); await b.query("COMMIT");
        // However many corrections, one chain with one end.
        const p = (await st(owner, id)).p; expect(Number((await rows(owner, "WITH RECURSIVE c(id) AS (SELECT $1::uuid UNION SELECT o.id FROM c JOIN one_time_payees o ON o.replaces_id = c.id) SELECT count(*) n FROM c", [p]))[0].n)).toBe(second === "verify" ? 2 : 3);
      } finally { await a.end(); await b.end(); }
    }
  });
});

describe("who sees what", () => {
  it("an entry, its corrections and what they replaced: the company's members who can see the request; not another company, not a group reporter, not someone else's draft", async () => {
    await tx(async (c) => {
      const id = await request(c, "RESERVED"), old = (await st(c, id)).p, now = await correct(c, id, NEW, user.lidya), draft = await request(c, "DRAFT"), dp = (await st(c, draft)).p;
      const sees = async (who: string, p: string) => { await actAs(c, who); return [await fn(c, "app_can_see_one_time", p), (await fn(c, "reveal_one_time_account", p)) !== null]; };
      for (const who of [user.meron, user.lidya, user.dawit, user.kebede, user.admin]) for (const p of [old, now]) expect({ who, r: await sees(who, p) }).toEqual({ who, r: [true, true] });
      for (const who of [user.selam, user.nardos, user.bereket]) for (const p of [old, now]) expect({ who, r: await sees(who, p) }).toEqual({ who, r: [false, false] });
      expect(await sees(user.lidya, dp)).toEqual([false, false]); await change(c, id, now); for (const p of [old, now]) expect(await sees(user.dawit, p)).toEqual([true, true]);
      expect(await rows(c, "SELECT action FROM audit_events WHERE action LIKE '%NUMBER_VIEWED'")).toEqual([]);
    });
    await owner.query("BEGIN"); const id = await request(owner, "RESERVED"), p = (await st(owner, id)).p, n = await correct(owner, id, NEW, user.lidya); await owner.query("COMMIT");
    const visible = (who: string) => as(who, async (c) => (await rows(c, "SELECT id FROM one_time_payees WHERE id = ANY($1) ORDER BY id", [[p, n]])).length);
    expect([await visible(user.dawit), await visible(user.kebede), await visible(user.selam), await visible(user.fikru)]).toEqual([2, 2, 0, 0]);
    await as(user.meron, async (c) => {
      for (const sql of ["SELECT account_number_enc FROM one_time_payees", "INSERT INTO one_time_payees (company_id, full_name, payee_class, created_by) VALUES ('" + ASKU + "','x','BUSINESS','" + user.meron + "')", "SELECT one_time_payee_insert(NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL)"]) expect(await fails(c, sql)).toMatch(/permission denied/);
    });
  });
  it("vouchers, the queue and the request page name the kind and what is paid", async () => {
    await tx(async (c) => {
      const b = await request(c, "RESERVED"), s = await request(c, "RESERVED", { type: "TELEBIRR_SHORT_CODE" }), m = await request(c, "RESERVED", { type: "TELEBIRR_MOBILE", method: "TELEBIRR", account: wallet }); await actAs(c, user.dawit);
      const q = await reviewQueue(txq(c), null), want: [string, string][] = [[b, "CBE ••••4455"], [s, "Telebirr short code 665544"], [m, "Telebirr +251912345678"]];
      for (const [id, label] of want) { expect((await loadVoucher(txq(c), id))!.destination).toBe(label); expect(q.find((r) => r.request_id === id)!.pays_to).toBe(label); expect((await loadRequest(txq(c), id))!.r).toMatchObject({ destination_state: "CURRENT", ot_class: "BUSINESS", ot_short_code: "665544" }); }
      await actAs(c, user.selam); expect((await loadRequest(txq(c), s))!.r).toMatchObject({ ot_class: null, ot_mobile: null, ot_short_code: null, ot_name: null, destination_state: null }); expect((await loadVoucher(txq(c), s))!.destination).toBeNull();
    });
  });
});

describe("the migration", () => {
  it("changes no row, classifies nobody, keeps old entries payable as they were, lists them, and stops when run again or too early", async () => {
    const d = await setupDb("abig_test_one_time_destinations_old", { before: M }), o = d.owner, sql = readFileSync(join(__dirname, "../prisma/migrations", M, "migration.sql"), "utf8");
    try {
      await o.query("BEGIN"); await actAs(o, user.kebede); const w = await fn(o, "register_wallet_account", ASKU, "T", "0911 000 111", 0) as string; await actAs(o, user.meron); await enterFigure(o, w, 10000);
      const n = protectAccountNumber("100022334455"), make = async (phone: string | null, bank: boolean, method: string, account: string) => { const p = await fn(o, "one_time_payee_create", ASKU, "Old Entry", phone, bank ? "CBE" : null, bank ? n.last4 : null, bank ? n.enc : null) as string;
        const r = (await rows(o, "INSERT INTO payment_requests (debtor_company_id, payee_type, one_time_payee_id, debit_account_id, created_by, total_amount, payment_method) VALUES ($1,'ONE_TIME',$2,$3,$4,50,$5::payment_method) RETURNING id", [ASKU, p, account, user.meron, method]))[0].id as string; await o.query("INSERT INTO payment_installments (request_id, seq, due_date, amount) VALUES ($1,1,'2027-12-01',50)", [r]); return { p, r }; };
      const tele = await make("0912 345 678", false, "TELEBIRR", w), bank = await make(null, true, "TRANSFER", AWASH), draft = await make("0912 345 678", true, "TRANSFER", AWASH); for (const x of [tele, bank]) await fn(o, "wf_submit", x.r); await o.query("COMMIT");
      const dump = async () => JSON.stringify(await rows(o, "SELECT (to_jsonb(x) - ARRAY['payee_class','telebirr_mobile','telebirr_short_code','branch_name_en','branch_name_am','replaces_id','replaced_reason','derived_from']) j FROM one_time_payees x ORDER BY id")) + JSON.stringify(await rows(o, "SELECT * FROM payment_requests ORDER BY id")), before = await dump();
      await o.query("BEGIN"); await o.query(sql); await o.query("COMMIT"); expect(await dump()).toBe(before);
      expect(await rows(o, "SELECT count(*)::int n, count(payee_class)::int k, count(telebirr_mobile)::int m FROM one_time_payees")).toEqual([{ n: 3, k: 0, m: 0 }]);
      expect((await rows(o, "SELECT convalidated v FROM pg_constraint WHERE conname = 'one_time_payees_classified_chk'"))[0].v).toBe(false); expect((await rows(o, "SELECT count(*)::int n FROM pg_trigger WHERE tgenabled = 'D' AND NOT tgisinternal"))[0].n).toBe(0);
      await expect(o.query(sql)).rejects.toThrow(/already there; stopping/);
      const list = (await o.query(readFileSync(join(__dirname, "../ops/destination-review.sql"), "utf8").replace(/^\\set.*$/m, ""))).rows.filter((x) => x.list === "one-time payee without a class (open request)"); expect(list.map((x) => x.record).sort()).toEqual([tele.p, bank.p, draft.p].sort());
      expect(await rows(o, "SELECT name, violations FROM (" + integritySql().replace(/;\s*$/, "") + ") q WHERE violations > 0")).toEqual([]);
      // Old entries go on as they were; a corrected or edited one is asked.
      await o.query("BEGIN"); for (const x of [tele, bank]) { await step(o, user.dawit, "wf_verify", x.r); await step(o, user.kebede, "wf_authorize", x.r); } expect((await st(o, tele.r)).ds).toBe("CURRENT");
      await actAs(o, user.meron); expect(await fails(o, "SELECT one_time_payee_revise($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)", [draft.r, ...args({ bank: "CBE", cls: null })])).toMatch(/business or an individual/); expect(await tryCorrect(o, bank.r, { ...NEW, cls: null })).toMatch(/business or an individual/); await o.query("ROLLBACK");
      // The previous application's way of entering one fails and writes nothing.
      await o.query("BEGIN"); await actAs(o, user.meron); expect(await fails(o, "SELECT one_time_payee_create($1,'X',NULL,NULL,NULL,NULL)", [ASKU])).toMatch(/does not exist/); await o.query("ROLLBACK");
    } finally { await o.end(); }
    const e = await setupDb("abig_test_one_time_destinations_old", { before: "20261125000300_identifier_visibility" }); try { await expect(e.owner.query(sql)).rejects.toThrow(/20261125000300_identifier_visibility has not been applied/); } finally { await e.owner.end(); }
  });
});
