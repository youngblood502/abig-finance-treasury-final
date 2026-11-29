import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Client } from "pg";
import { randomUUID } from "node:crypto";
import { actAs, ASKU, AWASH, BD_HAWASSA, BERBERO, CBE, enterFigure, fails, fn, integritySql, mk, rows, S_ETHIO, S_HAWASSA, setupDb, urlFor, user } from "./helpers";
import { protectAccountNumber } from "../src/lib/account-numbers";
import { defaultDestination, destinationOfKind, ROUTES, routeAllowed, usableDestinations, validShortCode, type DestinationOption, type DestinationType } from "../src/lib/destinations";
import { protectIdNumber } from "../src/lib/payees";
import { listRequests, loadRequest, parseRequestFilters, requestFormOptions, reviewQueue } from "../src/lib/requests";
import { loadVoucher } from "../src/lib/voucher";
import { compose, type OutboxEvent } from "../src/lib/notification-text";

// Where payments go (ABIG-PMS Phase 2): routes, current details, changed destinations, notices and warnings. Register section 12b, DM1-DM11.
// People: Meron and Lidya are ASKU Accountants, Dawit its Finance Manager, Kebede its Owner, Yared holds all three roles. Nardos and Fikru are Berbero's Accountant and Finance Manager.
const DB = "abig_test_destinations";
vi.setConfig({ testTimeout: 60_000 });
let owner: Client; let as: Awaited<ReturnType<typeof setupDb>>["as"]; let workerUrl: string;
let wallet: string, cash: string, person: string, supplier: string;
let sBank: string, sCode: string, sMobile: string, pBank: string, pMobile: string, pCode: string;
const txq = (c: Client) => ({ q: async (sql: string, p?: unknown[]) => (await c.query(sql, p as unknown[])).rows });
async function tx<T>(f: (c: Client) => Promise<T>): Promise<T> { await owner.query("BEGIN"); try { return await f(owner); } finally { await owner.query("ROLLBACK"); } }
const bankOf = (n: string) => protectAccountNumber(n);
const addS = async (c: Client, sup: string, kind: string, v: { bank?: string; number?: string; code?: string; mobile?: string; en?: string; am?: string }, who = user.meron) => {
  await actAs(c, who); const n = v.number ? bankOf(v.number) : null;
  return fn(c, "supplier_destination_add", sup, kind, v.bank ?? null, n?.last4 ?? null, n?.enc ?? null, v.en ?? null, v.am ?? null, v.code ?? null, v.mobile ?? null) as Promise<string>;
};
const addP = async (c: Client, p: string, kind: string, v: { bank?: string; number?: string; code?: string; mobile?: string }, who = user.meron) => {
  await actAs(c, who); const n = v.number ? bankOf(v.number) : null;
  return fn(c, "person_destination_add", p, kind, v.bank ?? null, n?.last4 ?? null, n?.enc ?? null, null, null, v.code ?? null, v.mobile ?? null) as Promise<string>;
};
const newPerson = async (c: Client, company: string, name: string, phone: string, idno: string, who: string) => { await actAs(c, who); const id = protectIdNumber(idno, company); return (await rows(c, "SELECT person_payee_create($1,$2,$3,$4,$5,$6,'TRANSFER') id", [company, name, phone, id.enc, id.last4, id.hash]))[0].id as string; };
const st = async (c: Client, id: string) => (await rows(c, `SELECT workflow_state::text s, version v, COALESCE(supplier_bank_detail_id, person_payment_detail_id) d, destination_type::text t, destination_review dr, verified_by vb, destination_confirmed_against ca,
  scheduled_for::text sf, destination_state(r) ds FROM payment_requests r WHERE id = $1`, [id]))[0];
const money = async (c: Client, a = AWASH) => ({ acc: (await rows(c, "SELECT current_balance::text c, reserved_balance::text r FROM company_bank_accounts WHERE id = $1", [a]))[0], log: Number((await rows(c, "SELECT count(*) n FROM bank_balance_history"))[0].n) });
const integrity = async (c: Client) => (await c.query(integritySql())).rows.filter((r) => Number(r.violations) > 0);
const CHANGE = "SELECT wf_change_destination($1,$2,$3,$4)", CONFIRM = "SELECT wf_confirm_destination($1,$2)";
const change = async (c: Client, id: string, detail: string, who = user.meron, why = "The payee gave us a new one") => { await actAs(c, who); return fn(c, "wf_change_destination", id, (await st(c, id)).v, detail, why) as Promise<number>; };
const tryChange = async (c: Client, id: string, detail: string, who = user.meron, why = "The payee gave us a new one") => { const v = (await st(c, id)).v; await actAs(c, who); return fails(c, CHANGE, [id, v, detail, why]); };
const submit = async (c: Client, id: string, who = user.meron) => { await actAs(c, who); return fn(c, "wf_submit", id) as Promise<number>; };
const verify = async (c: Client, id: string, who = user.dawit) => { const v = (await st(c, id)).v; await actAs(c, who); return fn(c, "wf_verify", id, v) as Promise<number>; };
const authorize = async (c: Client, id: string, who = user.kebede) => { const v = (await st(c, id)).v; await actAs(c, who); return fn(c, "wf_authorize", id, v) as Promise<number>; };
const refused = async (c: Client, who: string, f: string, id: string) => { const v = (await st(c, id)).v; await actAs(c, who); return fails(c, `SELECT ${f}($1,$2)`, [id, v]); };
const step = async (c: Client, who: string, f: string, id: string) => { const v = (await st(c, id)).v; await actAs(c, who); return fn(c, f, id, v); };

/** The two payees every rule must treat alike: a request to each, and how each gets new details of the same kind. */
const PAYEES = [["a supplier", "SUPPLIER"], ["a person", "PERSON"]] as const;
type Payee = "SUPPLIER" | "PERSON";
const request = async (c: Client, payee: Payee, to: string, state: "DRAFT" | "RESERVED" | "VERIFIED" | "AUTHENTICATED" | "SCHEDULED", o: { method?: string; account?: string } = {}) => {
  await actAs(c, user.meron);
  const id = await mk(c, user.meron, { amounts: [1000], dues: ["2027-12-31"], method: o.method, account: o.account ?? AWASH, ...(payee === "SUPPLIER" ? { supplier, bank: to } : { person, detail: to }) });
  if (state === "DRAFT") return id;
  if (state === "SCHEDULED") { await actAs(c, user.meron); await c.query("SELECT wf_schedule($1, addis_day(treasury_now()) + 3)", [id]); return id; }
  await submit(c, id); if (state === "RESERVED") return id;
  await verify(c, id); if (state === "VERIFIED") return id;
  await authorize(c, id); return id;
};
let seq = 0;
const bankDetail = (payee: Payee) => (payee === "SUPPLIER" ? sBank : pBank);
const codeDetail = (payee: Payee) => (payee === "SUPPLIER" ? sCode : pCode);
const renew = (c: Client, payee: Payee, who = user.meron) => { seq += 1; const number = `90010000${1000 + seq}`; return payee === "SUPPLIER" ? addS(c, supplier, "BANK", { bank: "Awash", number }, who) : addP(c, person, "BANK", { bank: "Awash", number }, who); };
const deactivate = async (c: Client, d: string) => { await actAs(c, user.dawit); await fn(c, "supplier_bank_detail_deactivate", d, "The bank closed it"); };

beforeAll(async () => {
  const d = await setupDb(DB); owner = d.owner; as = d.as; workerUrl = d.workerUrl;
  await owner.query("BEGIN");
  await actAs(owner, user.kebede);
  wallet = await fn(owner, "register_wallet_account", ASKU, "ASKU Telebirr", "0911 000 111", 0) as string; cash = await fn(owner, "register_cash_account", ASKU, "ASKU petty cash", 0) as string;
  await actAs(owner, user.meron); await enterFigure(owner, wallet, 500000); await enterFigure(owner, cash, 300000);
  supplier = (await rows(owner, "INSERT INTO suppliers (legal_name, created_by) VALUES ('Destination Trading PLC',$1) RETURNING id", [user.meron]))[0].id;
  await owner.query("INSERT INTO company_suppliers (company_id, supplier_id, created_by) VALUES ($1,$2,$3)", [ASKU, supplier, user.meron]);
  sBank = await addS(owner, supplier, "BANK", { bank: "CBE", number: "100011112222" }); sCode = await addS(owner, supplier, "TELEBIRR_SHORT_CODE", { code: "889900" }); sMobile = await addS(owner, supplier, "TELEBIRR_MOBILE", { mobile: "0911 777 001" });
  person = await newPerson(owner, ASKU, "Almaz Bekele", "0911 234 567", "ET-1234 5678", user.meron);
  pBank = await addP(owner, person, "BANK", { bank: "CBE", number: "100033334444" }); pMobile = await addP(owner, person, "TELEBIRR", { mobile: "0911 777 002" }); pCode = await addP(owner, person, "TELEBIRR_SHORT_CODE", { code: "445500" });
  await owner.query("COMMIT");
});
afterAll(async () => { await owner?.end(); });

describe("routes (01 section 2)", () => {
  const TYPES: DestinationType[] = ["BANK_ACCOUNT", "TELEBIRR_SHORT_CODE", "TELEBIRR_MOBILE"];
  const allowed = (m: string, t: DestinationType | null) => (m === "TRANSFER" ? t === "BANK_ACCOUNT" || t === "TELEBIRR_SHORT_CODE" : m === "TELEBIRR" ? t !== null : t === null);
  const detailOf = (p: Payee, t: DestinationType) => (p === "SUPPLIER" ? { BANK_ACCOUNT: sBank, TELEBIRR_SHORT_CODE: sCode, TELEBIRR_MOBILE: sMobile } : { BANK_ACCOUNT: pBank, TELEBIRR_SHORT_CODE: pCode, TELEBIRR_MOBILE: pMobile })[t];
  const account = (m: string) => (m === "TELEBIRR" ? wallet : m === "CASH" ? cash : AWASH);
  it("the rule itself, in the database and in the application, for every method and kind", async () => {
    for (const m of ["TRANSFER", "TELEBIRR", "CASH", "CHEQUE"]) for (const t of [...TYPES, null]) {
      expect({ m, t, ok: (await rows(owner, "SELECT destination_route_ok($1::payment_method, $2::destination_type) ok", [m, t]))[0].ok ?? false }).toEqual({ m, t, ok: allowed(m, t) });
      if (t && ROUTES[m]) expect(routeAllowed(m, t)).toBe(allowed(m, t)); else if (t) expect(routeAllowed(m, t)).toBe(false);
    }
  });
  describe.each(PAYEES)("%s", (_n, payee) => {
    for (const m of ["TRANSFER", "TELEBIRR"]) for (const t of TYPES) it(`${m} to ${t}: ${allowed(m, t) ? "goes all the way" : "is refused at every layer"}`, async () => {
      await tx(async (c) => {
        if (allowed(m, t)) { const id = await request(c, payee, detailOf(payee, t), "AUTHENTICATED", { method: m, account: account(m) }); expect(await st(c, id)).toMatchObject({ s: "AUTHENTICATED", t, d: detailOf(payee, t) }); return; }
        await actAs(c, user.meron);
        const [col, own] = payee === "SUPPLIER" ? ["supplier_bank_detail_id", "supplier_id"] : ["person_payment_detail_id", "person_payee_id"], who = payee === "SUPPLIER" ? supplier : person;
        const sql = `INSERT INTO payment_requests (debtor_company_id, payee_type, ${own}, ${col}, debit_account_id, created_by, total_amount, payment_method) VALUES ($1,$2::payee_type,$3,$4,$5,$6,10,'TRANSFER') RETURNING id`;
        expect(await fails(c, sql, [ASKU, payee, who, detailOf(payee, t), AWASH, user.meron])).toMatch(/cannot go to a Telebirr mobile number/);
        // Not by changing a draft's method, its details, or its kind; not past a switched-off trigger either.
        const ok = await request(c, payee, detailOf(payee, "BANK_ACCOUNT"), "DRAFT");
        expect(await fails(c, `UPDATE payment_requests SET ${col} = $2 WHERE id = $1`, [ok, detailOf(payee, t)])).toMatch(/cannot go to a Telebirr mobile number/);
        expect(await fails(c, "UPDATE payment_requests SET destination_type = 'TELEBIRR_MOBILE' WHERE id = $1", [ok])).toMatch(/does not match the payment details/);
        const w = await request(c, payee, detailOf(payee, t), "DRAFT", { method: "TELEBIRR", account: wallet });
        expect(await fails(c, "UPDATE payment_requests SET payment_method = 'TRANSFER' WHERE id = $1", [w])).toMatch(/cannot go to a Telebirr mobile number/);
        await c.query("ALTER TABLE payment_requests DISABLE TRIGGER payment_requests_destination_type");
        expect(await fails(c, "UPDATE payment_requests SET payment_method = 'TRANSFER' WHERE id = $1", [w])).toMatch(/payment_requests_route_chk/);
        // Nor later: neither an Accountant's change of destination nor a reviewer's adjustment.
        await c.query("ALTER TABLE payment_requests ENABLE TRIGGER payment_requests_destination_type"); await submit(c, ok);
        expect(await tryChange(c, ok, detailOf(payee, t))).toMatch(/cannot go to a Telebirr mobile number/);
        if (payee === "SUPPLIER") { const v = (await st(c, ok)).v; await actAs(c, user.dawit); expect(await fails(c, "SELECT wf_adjust($1,$2,$3::jsonb,'Other account')", [ok, v, JSON.stringify({ supplier_bank_detail_id: detailOf(payee, t) })])).toMatch(/cannot go to a Telebirr mobile number/); }
      });
    });
    for (const m of ["CASH", "CHEQUE"]) it(`${m} has no kind of destination, and drops one when the method becomes ${m}`, async () => {
      await tx(async (c) => {
        const id = await request(c, payee, detailOf(payee, "BANK_ACCOUNT"), "DRAFT"); expect((await st(c, id)).t).toBe("BANK_ACCOUNT");
        await c.query("UPDATE payment_requests SET payment_method = $2::payment_method, debit_account_id = $3 WHERE id = $1", [id, m, account(m)]);
        expect((await st(c, id)).t).toBeNull();
        expect(await fails(c, "UPDATE payment_requests SET destination_type = 'BANK_ACCOUNT' WHERE id = $1", [id])).toMatch(/have no destination|route_chk/);
        await submit(c, id); await verify(c, id); await authorize(c, id); expect((await st(c, id)).s).toBe("AUTHENTICATED");
      });
    });
    it("without details a draft is saved, and neither submitted nor scheduled", async () => {
      await tx(async (c) => {
        const id = await request(c, payee, detailOf(payee, "BANK_ACCOUNT"), "DRAFT");
        await c.query("UPDATE payment_requests SET supplier_bank_detail_id = NULL, person_payment_detail_id = NULL, destination_type = NULL WHERE id = $1", [id]);
        expect((await st(c, id)).t).toBeNull(); await actAs(c, user.meron);
        expect(await fails(c, "SELECT wf_submit($1)", [id])).toMatch(/payment details are required for a bank transfer/);
        expect(await fails(c, "SELECT wf_schedule($1, addis_day(treasury_now()) + 2)", [id])).toMatch(/payment details are required/);
        // The kind alone is not a destination.
        await c.query("UPDATE payment_requests SET destination_type = 'BANK_ACCOUNT' WHERE id = $1", [id]);
        expect(await fails(c, "SELECT wf_submit($1)", [id])).toMatch(/payment details are required for a bank transfer/);
      });
    });
  });
  it("behind the functions: a submitted transfer or Telebirr request without a kind of destination cannot exist, not even by a direct statement of the owner", async () => {
    for (const state of ["RESERVED", "VERIFIED", "AUTHENTICATED", "SCHEDULED"] as const) await tx(async (c) => {
      const id = await request(c, "PERSON", pBank, state); await c.query("SELECT set_config('app.wf', 'on', true)");
      expect(await fails(c, "UPDATE payment_requests SET person_payment_detail_id = NULL, destination_type = NULL WHERE id = $1", [id])).toMatch(/payment_requests_destination_chk/);
    });
  });
  it("a bank account cannot pay by Telebirr, nor a wallet by transfer, whatever the destination (existing rule)", async () => {
    await tx(async (c) => {
      const a = await request(c, "SUPPLIER", sCode, "DRAFT", { method: "TELEBIRR", account: AWASH }); await actAs(c, user.meron); expect(await fails(c, "SELECT wf_submit($1)", [a])).toMatch(/must come from a Telebirr wallet/);
      const b = await request(c, "SUPPLIER", sCode, "DRAFT", { method: "TRANSFER", account: wallet }); expect(await fails(c, "SELECT wf_submit($1)", [b])).toMatch(/must come from a bank account/);
    });
  });
  it("recurring payments: each kind generates drafts to the current details of that kind; a prohibited one is not saved, nor kept past the check", async () => {
    await tx(async (c) => {
      // Phase 4: a bank transfer names the payee's bank account, chosen explicitly.
      const acct = { SUPPLIER: (await rows(c, "SELECT account_id a FROM supplier_bank_details WHERE id = $1", [sBank]))[0].a, PERSON: (await rows(c, "SELECT account_id a FROM person_payment_details WHERE id = $1", [pBank]))[0].a };
      const save = (t: string | null, m = "TRANSFER", a = AWASH, payee: Payee = "SUPPLIER") => [null, ASKU, "Rent", payee, payee === "SUPPLIER" ? supplier : person, a, m, 100, false, "MONTHLY", (new Date(Date.now() + 864e5)).toISOString().slice(0, 10), null, 0, "NORMAL", null, t, t === "BANK_ACCOUNT" && (m === "TRANSFER" || m === "TELEBIRR") ? acct[payee] : null];
      await actAs(c, user.meron); const sql = "SELECT recurring_template_save($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::date,$12::date,$13,$14,$15,$16,$17)";
      expect(await fails(c, sql, save("TELEBIRR_MOBILE"))).toMatch(/cannot go to a Telebirr mobile number/); expect(await fails(c, sql, save(null))).toMatch(/choose where the payment goes/); expect(await fails(c, sql, save("BANK_ACCOUNT", "CASH", cash))).toMatch(/have no destination/);
      const ids: Record<string, string> = {};
      for (const [k, t, m, a, p] of [["sb", "BANK_ACCOUNT", "TRANSFER", AWASH, "SUPPLIER"], ["sc", "TELEBIRR_SHORT_CODE", "TRANSFER", AWASH, "SUPPLIER"], ["pm", "TELEBIRR_MOBILE", "TELEBIRR", wallet, "PERSON"], ["cash", null, "CASH", cash, "PERSON"]] as const) ids[k] = (await rows(c, sql + " AS id", save(t, m, a, p)))[0].id;
      expect(await fails(c, "UPDATE recurring_payment_templates SET destination_type = 'TELEBIRR_MOBILE' WHERE id = $1", [ids.sb])).toMatch(/route_chk/);
      const newer = await renew(c, "SUPPLIER");   // the drafts take what is current when they are made
      await c.query("UPDATE recurring_payment_templates SET next_date = addis_day(treasury_now()), anchor_day = 1 WHERE id = ANY($1)", [Object.values(ids)]);
      await c.query("SELECT generate_recurring_requests()");
      const made = async (k: string) => (await rows(c, "SELECT COALESCE(supplier_bank_detail_id, person_payment_detail_id) d, destination_type::text t FROM payment_requests WHERE recurring_template_id = $1", [ids[k]]))[0];
      expect([await made("sb"), await made("sc"), await made("pm"), await made("cash")]).toEqual([{ d: newer, t: "BANK_ACCOUNT" }, { d: sCode, t: "TELEBIRR_SHORT_CODE" }, { d: pMobile, t: "TELEBIRR_MOBILE" }, { d: null, t: null }]);
    });
  });
  it("what the form offers: only current details the method can reach; the default kind or nothing (DM8)", async () => {
    const o = (type: DestinationType): DestinationOption => ({ id: type, type, label: "x" }), all = TYPES.map(o);
    expect(usableDestinations("TRANSFER", all).map((x) => x.type)).toEqual(["BANK_ACCOUNT", "TELEBIRR_SHORT_CODE"]); expect(usableDestinations("TELEBIRR", all)).toHaveLength(3); for (const m of ["CASH", "CHEQUE"]) expect(usableDestinations(m, all)).toEqual([]);
    expect([defaultDestination("SUPPLIER", "TRANSFER", all), defaultDestination("SUPPLIER", "TELEBIRR", all), defaultDestination("PERSON", "TELEBIRR", all)]).toEqual(["TELEBIRR_SHORT_CODE", "TELEBIRR_SHORT_CODE", "TELEBIRR_MOBILE"]);
    // The default is not there, or the method cannot reach it: nothing, even with a single other choice.
    for (const [p, m, has] of [["SUPPLIER", "TRANSFER", ["BANK_ACCOUNT"]], ["SUPPLIER", "TELEBIRR", ["BANK_ACCOUNT", "TELEBIRR_MOBILE"]], ["PERSON", "TRANSFER", TYPES], ["PERSON", "TELEBIRR", ["BANK_ACCOUNT"]], ["ONE_TIME", "TRANSFER", TYPES], ["SUPPLIER", "CASH", TYPES]] as const) expect({ p, m, d: defaultDestination(p, m, (has as readonly DestinationType[]).map(o)) }).toEqual({ p, m, d: "" });
    expect(["BANK", "TELEBIRR_SHORT_CODE", "TELEBIRR", "TELEBIRR_MOBILE", "PIGEON"].map(destinationOfKind)).toEqual(["BANK_ACCOUNT", "TELEBIRR_SHORT_CODE", "TELEBIRR_MOBILE", "TELEBIRR_MOBILE", undefined]);
    await tx(async (c) => {
      await renew(c, "SUPPLIER"); await deactivate(c, sCode); await actAs(c, user.meron);
      const f = await requestFormOptions(txq(c)), s = f.payees.find((p) => p.payee_id === supplier)!;
      expect(s.destinations.map((x) => x.type).sort()).toEqual(["BANK_ACCOUNT", "TELEBIRR_MOBILE"]); expect(s.destinations.some((x) => x.id === sBank || x.id === sCode)).toBe(false);
      expect(JSON.stringify(f.payees)).not.toContain("100011112222");
    });
  });
});

describe("identifiers", () => {
  it("short code: required and without any whitespace; no length, prefix or number rule (R4), the same in the application", async () => {
    for (const good of ["1", "889900", "12345678", "1234567890", "AB-12/x", "０１", "9".repeat(60)]) expect({ good, db: (await rows(owner, "SELECT valid_short_code($1) v", [good]))[0].v, app: validShortCode(good) }).toEqual({ good, db: true, app: true });
    for (const bad of ["", " ", "12 34", " 1234", "1234 ", "12\t34", "12\n34", "12 34", "12​34", "12 34", "12　34", "﻿1234", "12⁠34"]) expect({ bad, db: (await rows(owner, "SELECT valid_short_code($1) v", [bad]))[0].v, app: validShortCode(bad) }).toEqual({ bad, db: false, app: false });
    await tx(async (c) => {
      await actAs(c, user.meron);
      for (const bad of [null, "", "12 34", "12 34"]) expect(await fails(c, "SELECT supplier_destination_add($1,'TELEBIRR_SHORT_CODE',NULL,NULL,NULL,NULL,NULL,$2,NULL)", [supplier, bad])).toMatch(/without spaces/);
      expect(await fails(c, "INSERT INTO supplier_bank_details (supplier_id, kind, telebirr_short_code, created_by) VALUES ($1,'TELEBIRR_SHORT_CODE','1 2',$2)", [supplier, user.meron])).toMatch(/kind_chk/);
    });
  });
  it("the three identifiers are kept apart: a row has the identifier of its kind and no other", async () => {
    await tx(async (c) => {
      for (const [cols, vals] of [["kind, telebirr_short_code, telebirr_mobile", "'TELEBIRR_SHORT_CODE','11','+251911000000'"], ["kind, telebirr_short_code, bank_name, account_last4", "'TELEBIRR_SHORT_CODE','11','CBE','1111'"], ["kind, telebirr_mobile", "'TELEBIRR_MOBILE','0911000000'"],
        ["kind, bank_name", "'BANK','CBE'"], ["kind, bank_name, account_last4, telebirr_short_code", "'BANK','CBE','1111','11'"], ["kind", "'TELEBIRR_MOBILE'"]]) expect(await fails(c, `INSERT INTO supplier_bank_details (supplier_id, created_by, ${cols}) VALUES ($1,$2,${vals})`, [supplier, user.meron])).toMatch(/kind_chk/);
      for (const [cols, vals] of [["kind, telebirr_phone, telebirr_short_code", "'TELEBIRR','+251911000000','11'"], ["kind, telebirr_short_code, telebirr_phone", "'TELEBIRR_SHORT_CODE','11','+251911000000'"], ["kind, bank_name, account_last4, telebirr_short_code", "'BANK','CBE','1111','11'"], ["kind, telebirr_phone", "'TELEBIRR','0911000000'"]])
        expect(await fails(c, `INSERT INTO person_payment_details (person_id, version, created_by, ${cols}) VALUES ($1,0,$2,${vals})`, [person, user.meron])).toMatch(/kind_chk/);
    });
  });
  it("a company's own wallet: a mobile, a short code or both; each unique among own wallets (DM7)", async () => {
    await tx(async (c) => {
      await actAs(c, user.kebede); const W = "SELECT register_wallet_account($1,$2,$3,$4,0)";
      expect(await fails(c, W, [ASKU, "None", null, null])).toMatch(/mobile number or a short code/); expect(await fails(c, W, [ASKU, "Spaces", null, "1 2"])).toMatch(/no spaces/);
      await c.query(W, [ASKU, "By code", null, "700700"]); await c.query(W, [ASKU, "Both", "0911 000 222", "700701"]);
      expect(await fails(c, W, [ASKU, "Again", null, "700700"])).toMatch(/wallet_short_code/); expect(await fails(c, W, [ASKU, "Again", "0911 000 222", "700702"])).toMatch(/wallet_phone/);
      await actAs(c, user.meron); expect(await fails(c, W, [ASKU, "Not mine", null, "700709"])).toMatch(/may not register accounts/);
    });
  });
});

describe("current details (DM2) and their audit", () => {
  it("one current of each kind; entering one replaces only that kind, keeps the one before, and says what it replaces", async () => {
    await tx(async (c) => {
      const b = await renew(c, "SUPPLIER"), code = await addS(c, supplier, "TELEBIRR_SHORT_CODE", { code: "889901" });
      expect((await rows(c, "SELECT id FROM supplier_bank_details WHERE supplier_id = $1 AND is_current ORDER BY version", [supplier])).map((r) => r.id).sort()).toEqual([b, code, sMobile].sort());
      expect(await rows(c, "SELECT id, replaces_id, is_current FROM supplier_bank_details WHERE id = ANY($1) ORDER BY version", [[sBank, b]])).toEqual([{ id: sBank, replaces_id: null, is_current: false }, { id: b, replaces_id: sBank, is_current: true }]);
      expect(await fails(c, "SELECT supplier_destination_add($1,'TELEBIRR_SHORT_CODE',NULL,NULL,NULL,NULL,NULL,'889901',NULL)", [supplier])).toMatch(/already the supplier's current details/);
      for (const who of [user.kebede, user.dawit, user.selam]) { await actAs(c, who); expect(await fails(c, "SELECT supplier_destination_add($1,'TELEBIRR_SHORT_CODE',NULL,NULL,NULL,NULL,NULL,'55',NULL)", [supplier])).toMatch(/may not enter bank details/); }
      expect(await integrity(c)).toEqual([]);
    });
  });
  it("two people entering details for one supplier at the same moment: one after the other, one current, both on record", async () => {
    const a = new Client({ connectionString: urlFor(DB) }), b = new Client({ connectionString: urlFor(DB) }); await a.connect(); await b.connect();
    try {
      for (const [n, f] of [["supplier_bank_details", (c: Client, x: number, who: string) => addS(c, supplier, "BANK", { bank: "Awash", number: `7100000000${x}` }, who)], ["person_payment_details", (c: Client, x: number, who: string) => addP(c, person, "BANK", { bank: "Awash", number: `7100000000${x}` }, who)]] as const) {
        await a.query("BEGIN"); await b.query("BEGIN");
        const first = await f(a, 10, user.meron); const second = f(b, 11, user.lidya); await new Promise((r) => setTimeout(r, 300)); await a.query("COMMIT"); const s = await second; await b.query("COMMIT");
        expect((await rows(owner, `SELECT id, is_current FROM ${n} WHERE id = ANY($1) ORDER BY version`, [[first, s]]))).toEqual([{ id: first, is_current: false }, { id: s, is_current: true }]);
      }
      // ten at once
      const all = await Promise.allSettled(Array.from({ length: 10 }, async (_, i) => { const c = new Client({ connectionString: urlFor(DB) }); await c.connect(); try { await c.query("BEGIN"); const id = await addS(c, supplier, "BANK", { bank: "Dashen", number: `72000000${10 + i}` }); await c.query("COMMIT"); return id; } finally { await c.end(); } }));
      expect(all.filter((x) => x.status === "fulfilled")).toHaveLength(10);
      expect(Number((await rows(owner, "SELECT count(*) n FROM supplier_bank_details WHERE supplier_id = $1 AND kind = 'BANK' AND is_current", [supplier]))[0].n)).toBe(1);
      expect(await integrity(owner)).toEqual([]);
    } finally { await a.end(); await b.end(); }
    // the rest of the file pays to these
    sBank = (await rows(owner, "SELECT id FROM supplier_bank_details WHERE supplier_id = $1 AND kind = 'BANK' AND is_current", [supplier]))[0].id; pBank = (await rows(owner, "SELECT id FROM person_payment_details WHERE person_id = $1 AND kind = 'BANK' AND is_current", [person]))[0].id;
  });
  it("the audit has who, when, the kind, and the old and new value of each field; never a full account number", async () => {
    await tx(async (c) => {
      const one = await addS(c, supplier, "BANK", { bank: "Awash", number: "123456780001", en: "Bole", am: "ቦሌ" }), two = await addS(c, supplier, "BANK", { bank: "Dashen", number: "123456780002", en: "Piassa" }, user.lidya);
      const code = await addS(c, supplier, "TELEBIRR_SHORT_CODE", { code: "889955" });
      const a = await rows(c, "SELECT actor_id, company_id, entity_id, metadata m FROM audit_events WHERE action = 'SUPPLIER_DESTINATION_CHANGED' AND metadata->>'detail' = ANY($1) ORDER BY (metadata->>'version')::int", [[two, code]]);
      expect(a[0]).toMatchObject({ actor_id: user.lidya, company_id: null, entity_id: supplier, m: { kind: "BANK", previous_detail: one, bank: ["Awash", "Dashen"], last4: ["0001", "0002"], branch_en: ["Bole", "Piassa"], branch_am: ["ቦሌ", null], full_number: [true, true], already_in_use: false } });
      expect(a[1]).toMatchObject({ actor_id: user.meron, m: { kind: "TELEBIRR_SHORT_CODE", previous_detail: sCode, short_code: ["889900", "889955"] } });
      const p = await addP(c, person, "TELEBIRR", { mobile: "0911 777 999" });
      expect((await rows(c, "SELECT actor_id, company_id, metadata m FROM audit_events WHERE action = 'PERSON_DESTINATION_CHANGED' AND metadata->>'detail' = $1", [p]))[0]).toMatchObject({ actor_id: user.meron, company_id: ASKU, m: { mobile: ["+251911777002", "+251911777999"], previous_detail: pMobile } });
      expect(JSON.stringify(await rows(c, "SELECT metadata FROM audit_events"))).not.toMatch(/12345678000|v1:/);
      // Also when a row is written without the function.
      await actAs(c, user.meron); const raw = (await rows(c, "INSERT INTO supplier_bank_details (supplier_id, bank_name, account_last4, created_by) VALUES ($1,'Abay','9999',$2) RETURNING id", [supplier, user.meron]))[0].id;
      expect(Number((await rows(c, "SELECT count(*) n FROM audit_events WHERE metadata->>'detail' = $1", [raw]))[0].n)).toBe(1);
    });
  });
  it("branches in English and Amharic; Head Office is never stored; only with bank details", async () => {
    await tx(async (c) => {
      await actAs(c, user.meron); const n = bankOf("998877665544");
      for (const [en, am] of [["Head Office", null], ["  head   office ", null], [null, "ዋና መስሪያ ቤት"]]) expect(await fails(c, "SELECT supplier_destination_add($1,'BANK','CBE',$2,$3,$4,$5,NULL,NULL)", [supplier, n.last4, n.enc, en, am])).toMatch(/leave the branch empty for the Head Office/);
      expect(await fails(c, "INSERT INTO supplier_bank_details (supplier_id, kind, telebirr_short_code, branch_name_en, created_by) VALUES ($1,'TELEBIRR_SHORT_CODE','5','Bole',$2)", [supplier, user.meron])).toMatch(/branch_chk/);
      await fn(c, "account_set_branch", AWASH, "  Bole   Road ", "ቦሌ");
      expect((await rows(c, "SELECT branch_name_en e, branch_name_am a FROM company_bank_accounts WHERE id = $1", [AWASH]))[0]).toEqual({ e: "Bole Road", a: "ቦሌ" });
      expect((await rows(c, "SELECT metadata m, actor_id FROM audit_events WHERE action = 'ACCOUNT_BRANCH_SET'"))[0]).toEqual({ actor_id: user.meron, m: { branch_en: [null, "Bole Road"], branch_am: [null, "ቦሌ"] } });
      expect(await fails(c, "SELECT account_set_branch($1,'Head Office',NULL)", [AWASH])).toMatch(/leave the branch empty/); expect(await fails(c, "SELECT account_set_branch($1,'Bole Road','ቦሌ')", [AWASH])).toMatch(/nothing was changed/);
      await fn(c, "account_set_branch", AWASH, null, null); expect((await rows(c, "SELECT branch_name_en e FROM company_bank_accounts WHERE id = $1", [AWASH]))[0].e).toBeNull();
      for (const who of [user.dawit, user.nardos, user.selam]) { await actAs(c, who); expect(await fails(c, "SELECT account_set_branch($1,'X',NULL)", [AWASH])).toMatch(/only an Accountant or a manager/); }
      await actAs(c, user.meron); expect(await fails(c, "SELECT account_set_branch($1,'X',NULL)", [CBE])).toMatch(/only an Accountant or a manager/); expect(await fails(c, "SELECT account_set_branch($1,'X',NULL)", [wallet])).toMatch(/only a bank account/);
    });
  });
  it("DM9: a bank's Amharic name by Accountants of any company and administrators, old and new audited; also a bank known only from details", async () => {
    await tx(async (c) => {
      await addS(c, supplier, "BANK", { bank: "Only On Details Bank", number: "111122223333" });
      for (const who of [user.dawit, user.kebede, user.selam]) { await actAs(c, who); expect(await fails(c, "SELECT bank_set_amharic_name('CBE','ንግድ ባንክ')")).toMatch(/only an Accountant or a system administrator/); }
      await actAs(c, user.nardos); await c.query("SELECT bank_set_amharic_name('Only On Details Bank','አንድ ባንክ')"); await actAs(c, user.admin); await c.query("SELECT bank_set_amharic_name('Only On Details Bank',' ሌላ   ባንክ ')");
      expect((await rows(c, "SELECT actor_id, metadata m FROM audit_events WHERE action = 'BANK_AMHARIC_NAME_SET' ORDER BY occurred_at, metadata->'name_am'->>0 NULLS FIRST"))).toEqual([{ actor_id: user.nardos, m: { bank: "Only On Details Bank", name_am: [null, "አንድ ባንክ"] } }, { actor_id: user.admin, m: { bank: "Only On Details Bank", name_am: ["አንድ ባንክ", "ሌላ ባንክ"] } }]);
      for (const [n, a, why] of [["Nowhere Bank", "ባንክ", /bank not found/], ["Only On Details Bank", "  ", /enter the bank's name/], ["Only On Details Bank", "ሌላ ባንክ", /nothing was changed/]] as const) expect(await fails(c, "SELECT bank_set_amharic_name($1,$2)", [n, a])).toMatch(why);
    });
    await as(user.meron, async (c) => { expect((await rows(c, "SELECT name FROM bank_names()")).length).toBeGreaterThan(0); expect(await fails(c, "UPDATE banks SET name_am = 'x'")).toMatch(/permission denied/); });
  });
});

describe("the same number for two payees (DM7)", () => {
  it("is accepted, warned of, and audited, across suppliers, people of any company and own wallets; a bank account number is not compared", async () => {
    await tx(async (c) => {
      const other = (await rows(c, "INSERT INTO suppliers (legal_name, created_by) VALUES ('Second Trader',$1) RETURNING id", [user.meron]))[0].id, stranger = await newPerson(c, BERBERO, "Berhanu Private", "0922 555 111", "B-99 001", user.nardos);
      const warned = async (d: string) => (await rows(c, "SELECT metadata->'already_in_use' w FROM audit_events WHERE metadata->>'detail' = $1", [d]))[0].w;
      const a = await addS(c, other, "TELEBIRR_SHORT_CODE", { code: "889900" }); expect([await fn(c, "supplier_detail_shared", a), await warned(a)]).toEqual([true, true]);
      const b = await addP(c, stranger, "TELEBIRR", { mobile: "0911 777 002" }, user.nardos); expect([await fn(c, "person_detail_shared", b), await warned(b)]).toEqual([true, true]);   // Almaz, whom Nardos cannot see
      const w = await addS(c, other, "TELEBIRR_MOBILE", { mobile: "0911 000 111" }); expect(await fn(c, "supplier_detail_shared", w)).toBe(true);   // an own wallet, by its mobile
      await actAs(c, user.kebede); await c.query("SELECT register_wallet_account($1,'By code',NULL,'700700',0)", [ASKU]); const wc = await addS(c, other, "TELEBIRR_SHORT_CODE", { code: "700700" }); expect([await fn(c, "supplier_detail_shared", wc), await warned(wc)]).toEqual([true, true]);   // and by its short code
      const a2 = await addS(c, other, "TELEBIRR_SHORT_CODE", { code: "889900" }); expect(await fn(c, "supplier_detail_shared", a2)).toBe(true);
      const free = await addP(c, stranger, "TELEBIRR_SHORT_CODE", { code: "555666" }, user.nardos); expect([await fn(c, "person_detail_shared", free), await warned(free)]).toEqual([false, false]);
      // No longer current elsewhere: not in use. The same payee's own earlier number: not another payee.
      await addS(c, supplier, "TELEBIRR_SHORT_CODE", { code: "889977" }); expect(await fn(c, "supplier_detail_shared", a2)).toBe(false);
      const back = await addS(c, supplier, "TELEBIRR_SHORT_CODE", { code: "889978" }); expect(await fn(c, "supplier_detail_shared", back)).toBe(false);
      const bank = await addS(c, other, "BANK", { bank: "CBE", number: "100033334444" }); expect(await fn(c, "supplier_detail_shared", bank)).toBe(false);
    });
  });
  it("says yes or no and nothing else, and only about details the person may read", async () => {
    await tx(async (c) => {
      const stranger = await newPerson(c, BERBERO, "Berhanu Private", "0922 555 111", "B-99 001", user.nardos), b = await addP(c, stranger, "TELEBIRR", { mobile: "0911 777 002" }, user.nardos);
      expect((await rows(c, "SELECT pg_typeof(person_detail_shared($1))::text t", [b]))[0].t).toBe("boolean");
      await actAs(c, user.meron); expect(await fn(c, "person_detail_shared", b)).toBeNull();        // another company's person
      await actAs(c, user.nardos); expect(await fn(c, "person_detail_shared", pMobile)).toBeNull();
      const audit = JSON.stringify(await rows(c, "SELECT metadata FROM audit_events WHERE metadata->>'detail' = $1", [b])); expect(audit).not.toMatch(/Almaz|Destination Trading/); expect(audit).not.toContain(person);
    });
    await as(user.nardos, async (c) => { expect(await fails(c, "SELECT destination_in_use('TELEBIRR_MOBILE','+251911777002',NULL,NULL)")).toMatch(/permission denied/); });
  });
});

describe("the Finance Managers of every linked company are told of a supplier's change (DM3)", () => {
  const told = async (c: Client, detail: string) => { const e = (await rows(c, "SELECT id, event_type, payload FROM notification_outbox WHERE event_type = 'SUPPLIER_DESTINATION_CHANGED' AND payload->>'detail_id' = $1", [detail])); expect(e).toHaveLength(1); return { e: e[0] as OutboxEvent, to: (await rows(c, "SELECT user_id FROM outbox_recipients($1)", [e[0].id])).map((r) => r.user_id).sort() }; };
  it("each once, in every state of the link and the company; by any role that is a Finance Manager's; nobody else", async () => {
    await tx(async (c) => {
      for (const [co, status] of [[BERBERO, "BLOCKED"]] as const) await c.query("INSERT INTO company_suppliers (company_id, supplier_id, created_by, status) VALUES ($1,$2,$3,$4)", [co, supplier, user.nardos, status]);
      const add = async (company: string, roles: string[], o: { active?: boolean; ended?: boolean } = {}) => {
        const id = randomUUID(); await c.query("INSERT INTO users (id, email, full_name, is_active) VALUES ($1,$2,'X',$3)", [id, `${id}@abig.test`, o.active ?? true]);
        const m = (await rows(c, "INSERT INTO company_memberships (company_id, user_id, revoked_at) VALUES ($1,$2,$3) RETURNING id", [company, id, o.ended ? new Date() : null]))[0].id;
        await c.query("INSERT INTO membership_roles (membership_id, role_id) SELECT $1, id FROM roles WHERE code = ANY($2)", [m, roles]); return id;
      };
      await c.query("INSERT INTO roles (code, name, is_system) VALUES ('OWNER_FM','Owner and Finance Manager', false)");
      const combined = await add(ASKU, ["OWNER_FM"]); await add(ASKU, ["OWNER"]); await add(ASKU, ["ACCOUNTANT"]); await add(ASKU, ["FINANCE_MANAGER"], { active: false }); await add(BERBERO, ["FINANCE_MANAGER"], { ended: true });
      const both = await add(ASKU, ["FINANCE_MANAGER"]); const m = (await rows(c, "INSERT INTO company_memberships (company_id, user_id) VALUES ($1,$2) RETURNING id", [BERBERO, both]))[0].id; await c.query("INSERT INTO membership_roles (membership_id, role_id) SELECT $1, id FROM roles WHERE code = 'FINANCE_MANAGER'", [m]);
      const d = await renew(c, "SUPPLIER"), t = await told(c, d);
      expect(t.to).toEqual([user.dawit, user.yared, user.fikru, combined, both].sort());
      expect(t.e.payload).toMatchObject({ supplier_name: "Destination Trading PLC", kind: "BANK", first: false }); expect(JSON.stringify(t.e.payload)).not.toMatch(/v1:|last4|900100/);
      const mail = compose(t.e, "https://x.test"); expect(mail.subject).toBe("Destination Trading PLC: payment details were changed"); expect(mail.text).toMatch(/https:\/\/x\.test\/suppliers/);
      const other = (await rows(c, "INSERT INTO suppliers (legal_name, created_by) VALUES ('Nobody Pays PLC',$1) RETURNING id", [user.meron]))[0].id, x = await addS(c, other, "TELEBIRR_SHORT_CODE", { code: "1" });
      expect(await told(c, x)).toMatchObject({ to: [], e: { payload: { first: true, recipients: [] } } });
    });
  });
  it("a change that is undone tells nobody and leaves no audit", async () => {
    await owner.query("BEGIN"); const d = await renew(owner, "SUPPLIER"); await owner.query("ROLLBACK");
    expect(Number((await rows(owner, "SELECT (SELECT count(*) FROM notification_outbox WHERE payload->>'detail_id' = $1) + (SELECT count(*) FROM audit_events WHERE metadata->>'detail' = $1) n", [d]))[0].n)).toBe(0);
  });
  it("the request says when the details changed after this company's last payment that went through", async () => {
    await tx(async (c) => {
      const at = async (id: string, who = user.dawit) => { await actAs(c, who); return (await rows(c, "SELECT request_supplier_changed($1) t", [id]))[0].t; };
      const first = await request(c, "SUPPLIER", sBank, "RESERVED"); expect(await at(first)).toBeNull();                    // never paid before
      const paid = await request(c, "SUPPLIER", sBank, "AUTHENTICATED"); await c.query("SELECT wf_mark_paid($1,$2)", [paid, user.admin]); expect(await at(first)).toBeNull();
      await c.query("UPDATE supplier_bank_details SET created_at = created_at WHERE false"); await c.query("ALTER TABLE payment_requests DISABLE TRIGGER USER"); await c.query("UPDATE payment_requests SET authenticated_at = now() - interval '1 hour' WHERE id = $1", [paid]); await c.query("ALTER TABLE payment_requests ENABLE TRIGGER USER");
      await renew(c, "SUPPLIER"); expect(await at(first)).toBeInstanceOf(Date);
      const q = (await (async () => { await actAs(c, user.dawit); return reviewQueue(txq(c), null); })()).find((r) => r.request_id === first)!; expect(q).toMatchObject({ destination_state: "OUTDATED" }); expect(q.supplier_changed_at).toBeInstanceOf(Date);
      expect(await at(first, user.selam)).toBeNull(); expect(await at(first, user.fikru)).toBeNull();                         // a group reporter and another company are told nothing
      const p = await request(c, "PERSON", pBank, "RESERVED"); expect(await at(p)).toBeNull();
      // Another company's payment does not count for this one.
      await c.query("INSERT INTO company_suppliers (company_id, supplier_id, created_by) VALUES ($1,$2,$3)", [BERBERO, supplier, user.nardos]); await actAs(c, user.nardos);
      const b = await mk(c, user.nardos, { company: BERBERO, supplier, bank: (await rows(c, "SELECT id FROM supplier_bank_details WHERE supplier_id = $1 AND kind = 'BANK' AND is_current", [supplier]))[0].id, amounts: [5] }); await submit(c, b, user.nardos); expect(await at(b, user.fikru)).toBeNull();
    });
  });
});

describe.each(PAYEES)("changing the destination of a request to %s (DM1, DM2, DM5, DM10, DM11)", (_n, payee) => {
  for (const state of ["RESERVED", "VERIFIED"] as const) it(`${state}: back to RESERVED with its reservation, audited; whoever changed it neither verifies nor authorizes`, async () => {
    await tx(async (c) => {
      const id = await request(c, payee, bankDetail(payee), state), before = await money(c), code = codeDetail(payee);
      // DM10: an Accountant of the company, and nobody else.
      for (const who of [user.dawit, user.kebede]) expect(await tryChange(c, id, code, who)).toMatch(/only an Accountant of this company/);
      for (const who of [user.nardos, user.fikru, user.hana]) expect(await tryChange(c, id, code, who)).toMatch(/request not found/);
      expect(await tryChange(c, id, code, user.selam)).toMatch(/only an Accountant/); expect(await tryChange(c, id, code, user.meron, " x ")).toMatch(/reason is required/);
      await c.query("DELETE FROM notification_outbox"); await change(c, id, code, user.yared, "Pay the short code instead");
      expect(await st(c, id)).toMatchObject({ s: "RESERVED", d: code, t: "TELEBIRR_SHORT_CODE", vb: null, dr: null, ds: "CURRENT" }); expect(await money(c)).toEqual(before);
      expect(await rows(c, "SELECT old_value o, new_value n, actor_id a, actor_role r, workflow_stage w, reason FROM adjustment_history WHERE request_id = $1", [id])).toEqual([{ o: bankDetail(payee), n: code, a: user.yared, r: "ACCOUNTANT", w: "SUBMISSION", reason: "Pay the short code instead" }]);
      expect((await rows(c, "SELECT metadata m FROM audit_events WHERE entity_id = $1 AND action = 'REQUEST_RETURNED_FOR_DESTINATION_REVIEW'", [id]))[0].m).toMatchObject({ previous_detail: bankDetail(payee), new_detail: code, state, destination: [expect.stringMatching(/••••/), expect.stringMatching(/short code/)] });
      expect((await rows(c, "SELECT action, stage FROM approval_events WHERE request_id = $1 ORDER BY occurred_at, action", [id])).slice(-(state === "VERIFIED" ? 2 : 1)).map((r) => r.action)).toEqual(state === "VERIFIED" ? ["ADJUST", "INVALIDATE"] : ["ADJUST"]);
      expect(await rows(c, "SELECT event_type FROM notification_outbox WHERE request_id = $1", [id])).toEqual([{ event_type: "REQUEST_RESTARTED" }]);
      expect(await refused(c, user.yared, "wf_verify", id)).toMatch(/you chose where this payment goes/); await verify(c, id);
      expect(await refused(c, user.yared, "wf_authorize", id)).toMatch(/you chose where this payment goes/); await authorize(c, id);
      expect(await st(c, id)).toMatchObject({ s: "AUTHENTICATED", d: code }); expect(await integrity(c)).toEqual([]);
    });
  });
  it("AUTHORIZED: only if its details are unusable; held, verified and authorized again by two others; no balance entry", async () => {
    await tx(async (c) => {
      const id = await request(c, payee, bankDetail(payee), "AUTHENTICATED"), before = await money(c);
      // DM11: while its details are current and active, a correction starts with the payee.
      expect(await tryChange(c, id, codeDetail(payee))).toMatch(/still in use; to correct them, enter the right ones on the payee first/);
      const newer = await renew(c, payee); expect((await st(c, id)).ds).toBe("OUTDATED");
      await actAs(c, user.meron); expect(await fails(c, "SELECT record_execution($1,NULL,'FT-1')", [id])).toMatch(/no longer the payee's current ones/);
      expect(await tryChange(c, id, bankDetail(payee))).toMatch(/choose the current details|already pays/);
      await change(c, id, newer, user.yared); expect(await st(c, id)).toMatchObject({ s: "AUTHENTICATED", d: newer, dr: "REVERIFY", ds: "CURRENT" }); expect(await money(c)).toEqual(before);
      await actAs(c, user.meron); expect(await fails(c, "SELECT record_execution($1,NULL,'FT-1')", [id])).toMatch(/waiting to be verified/);
      expect(await refused(c, user.yared, "wf_reverify_destination", id)).toMatch(/you chose where this payment goes|authentication stage/); expect(await refused(c, user.meron, "wf_reverify_destination", id)).toMatch(/permission|creator/);
      await step(c, user.dawit, "wf_reverify_destination", id); expect(await refused(c, user.yared, "wf_reauthorize_destination", id)).toMatch(/you chose where this payment goes/);
      await actAs(c, user.meron); expect(await fails(c, "SELECT record_execution($1,NULL,'FT-1')", [id])).toMatch(/waiting to be authorized/);
      await step(c, user.kebede, "wf_reauthorize_destination", id); expect(await st(c, id)).toMatchObject({ s: "AUTHENTICATED", dr: null }); expect(await money(c)).toEqual(before);
      expect(await rows(c, "SELECT count(*)::int n FROM bank_balance_history WHERE request_id = $1", [id])).toEqual([{ n: 1 }]);
      await actAs(c, user.meron); await fn(c, "record_execution", id, null, "FT-2"); expect(await integrity(c)).toEqual([]);
    });
  });
  it("AUTHORIZED and sent: never, in each way it can have been sent; what it says stays", async () => {
    for (const how of ["reference", "processed"] as const) await tx(async (c) => {
      const id = await request(c, payee, bankDetail(payee), "AUTHENTICATED"); await actAs(c, user.meron);
      if (how === "reference") await fn(c, "record_execution", id, null, "FT-9"); else await enterFigure(c, AWASH, Number((await money(c)).acc.c), [id]);
      const newer = await renew(c, payee); expect(await tryChange(c, id, newer)).toMatch(/already sent/); expect(await refused(c, user.dawit, "wf_confirm_destination", id)).toMatch(/already sent/);
      await actAs(c, user.meron); await fn(c, "record_execution", id, null, "FT-10"); expect((await st(c, id)).d).toBe(bankDetail(payee));   // its record can be corrected, as before
    });
  });
  it("held, and the details change once more: verified and authorized only once they are current again; the Accountant chooses again", async () => {
    await tx(async (c) => {
      const id = await request(c, payee, bankDetail(payee), "AUTHENTICATED"), one = await renew(c, payee); await change(c, id, one);
      const two = await renew(c, payee); expect(await refused(c, user.dawit, "wf_reverify_destination", id)).toMatch(/no longer the payee's current ones/);
      await change(c, id, two); await step(c, user.dawit, "wf_reverify_destination", id);
      const three = await renew(c, payee); expect(await refused(c, user.kebede, "wf_reauthorize_destination", id)).toMatch(/no longer the payee's current ones/);
      await change(c, id, three); expect(await st(c, id)).toMatchObject({ dr: "REVERIFY", d: three }); await step(c, user.dawit, "wf_reverify_destination", id); await step(c, user.kebede, "wf_reauthorize_destination", id);
    });
  });
  it("only the edited request changes; the others keep everything, are shown, and neither approved nor sent", async () => {
    await tx(async (c) => {
      const ids = { d: await request(c, payee, bankDetail(payee), "DRAFT"), s: await request(c, payee, bankDetail(payee), "SCHEDULED"), r: await request(c, payee, bankDetail(payee), "RESERVED"), v: await request(c, payee, bankDetail(payee), "VERIFIED"), a: await request(c, payee, bankDetail(payee), "AUTHENTICATED"), edited: await request(c, payee, bankDetail(payee), "VERIFIED") };
      const snap = () => rows(c, "SELECT id, workflow_state, version, supplier_bank_detail_id, person_payment_detail_id, destination_type, verified_by, authenticated_by, total_amount, updated_at FROM payment_requests WHERE id = ANY($1) ORDER BY id", [Object.entries(ids).filter(([k]) => k !== "edited").map(([, v]) => v)]);
      const before = await snap(), m = await money(c), newer = await renew(c, payee); await change(c, ids.edited, newer);
      expect(await snap()).toEqual(before); expect(await money(c)).toEqual(m);
      for (const k of ["d", "s", "r", "v", "a"] as const) expect({ k, ds: (await st(c, ids[k])).ds }).toEqual({ k, ds: "OUTDATED" });
      await actAs(c, user.dawit); const list = await listRequests(txq(c), parseRequestFilters({}), null); for (const k of ["s", "r", "v", "a"] as const) expect(list.find((x) => x.id === ids[k])).toMatchObject({ destination_state: "OUTDATED" });
      const d = (await loadRequest(txq(c), ids.r))!; expect(d.r).toMatchObject({ destination_state: "OUTDATED", payee_type: payee }); expect(d.destinations.some((o) => o.id === newer)).toBe(true);
      await actAs(c, user.meron); expect(await fails(c, "SELECT wf_submit($1)", [ids.d])).toMatch(/no longer the payee's current ones/); expect(await fails(c, "SELECT record_execution($1,NULL,'FT')", [ids.a])).toMatch(/no longer the payee's current ones/);
      expect(await refused(c, user.dawit, "wf_verify", ids.r)).toMatch(/no longer the payee's current ones/); expect(await refused(c, user.kebede, "wf_authorize", ids.v)).toMatch(/no longer the payee's current ones/);
      // What ends a request, or returns it, stays possible.
      const v = (await st(c, ids.r)).v; await actAs(c, user.dawit); await fn(c, "wf_return", ids.r, v, "Choose the new details"); expect((await st(c, ids.r)).s).toBe("DRAFT");
      expect(await integrity(c)).toEqual([]);
    });
  });
  it("the earlier details confirmed: by verification and authorization, in each state; not by the creator or whoever changed it; again if they change again", async () => {
    await tx(async (c) => {
      const r = await request(c, payee, bankDetail(payee), "RESERVED"), v = await request(c, payee, bankDetail(payee), "VERIFIED"), a = await request(c, payee, bankDetail(payee), "AUTHENTICATED");
      expect(await refused(c, user.dawit, "wf_confirm_destination", r)).toMatch(/nothing to confirm/);
      await renew(c, payee); const m = await money(c);
      for (const id of [r, v, a]) { expect(await refused(c, user.meron, "wf_confirm_destination", id)).toMatch(/permission|creator/); expect(await refused(c, user.lidya, "wf_confirm_destination", id)).toMatch(/permission/); }
      // Reserved: confirming is the verification.
      await step(c, user.dawit, "wf_confirm_destination", r); expect(await st(c, r)).toMatchObject({ s: "VERIFIED", vb: user.dawit, ds: "CONFIRMED", d: bankDetail(payee) });
      expect(await refused(c, user.dawit, "wf_authorize", r)).toMatch(/permission|verification stage/); await authorize(c, r); await actAs(c, user.meron); await fn(c, "record_execution", r, null, "FT-R");
      // Verified before they changed: verified again by confirming, then authorized.
      expect(await refused(c, user.kebede, "wf_authorize", v)).toMatch(/no longer/); await step(c, user.yared, "wf_confirm_destination", v); expect(await st(c, v)).toMatchObject({ s: "VERIFIED", vb: user.yared, ds: "CONFIRMED" });
      // ... and they change once more before the authorization: the confirmation was for what was current then.
      await renew(c, payee); expect((await st(c, v)).ds).toBe("OUTDATED"); expect(await refused(c, user.kebede, "wf_authorize", v)).toMatch(/no longer/); await step(c, user.dawit, "wf_confirm_destination", v); await authorize(c, v);
      // Authorized: held until it is authorized again.
      expect((await st(c, r)).s).toBe("AUTHENTICATED"); await step(c, user.dawit, "wf_confirm_destination", a); expect(await st(c, a)).toMatchObject({ s: "AUTHENTICATED", dr: "REAUTHORIZE", ds: "CONFIRMED" });
      await actAs(c, user.meron); expect(await fails(c, "SELECT record_execution($1,NULL,'FT')", [a])).toMatch(/waiting to be authorized/); await step(c, user.kebede, "wf_reauthorize_destination", a); await actAs(c, user.meron); await fn(c, "record_execution", a, null, "FT-A");
      expect((await money(c)).acc.r).not.toBe(m.acc.r);   // only the two authorizations moved money
      expect((await rows(c, "SELECT count(*)::int n FROM audit_events WHERE action = 'PAYMENT_DESTINATION_CONFIRMED' AND entity_id = ANY($1)", [[r, v, a]]))[0].n).toBe(4); expect(await integrity(c)).toEqual([]);
    });
  });
  it("a confirmation ends with the details it was for, and when the request becomes a draft again", async () => {
    await tx(async (c) => {
      const one = await request(c, payee, bankDetail(payee), "RESERVED"), two = await request(c, payee, bankDetail(payee), "RESERVED"), newer = await renew(c, payee);
      await step(c, user.dawit, "wf_confirm_destination", one); await change(c, one, newer); expect(await st(c, one)).toMatchObject({ ca: null, s: "RESERVED", ds: "CURRENT" });
      await step(c, user.dawit, "wf_confirm_destination", two); const v = (await st(c, two)).v; await actAs(c, user.kebede); await fn(c, "wf_return", two, v, "Use the new details"); expect(await st(c, two)).toMatchObject({ ca: null, s: "DRAFT", ds: "OUTDATED" });
      await actAs(c, user.meron); expect(await fails(c, "SELECT wf_submit($1)", [two])).toMatch(/no longer/);
    });
  });
  it("SCHEDULED: stays Scheduled with its date, audited; its release is refused while outdated, tried again, and submitted once after the change", async () => {
    await tx(async (c) => {
      const id = await request(c, payee, bankDetail(payee), "SCHEDULED"), before = await st(c, id), newer = await renew(c, payee), m = await money(c);
      await c.query("ALTER TABLE payment_requests DISABLE TRIGGER USER"); await c.query("UPDATE payment_requests SET scheduled_for = addis_day(treasury_now()) WHERE id = $1", [id]); await c.query("ALTER TABLE payment_requests ENABLE TRIGGER USER");
      expect(Number((await rows(c, "SELECT release_scheduled_requests() n"))[0].n)).toBe(0); expect((await rows(c, "SELECT schedule_error e FROM payment_requests WHERE id = $1", [id]))[0].e).toMatch(/no longer the payee's current ones/); expect(await st(c, id)).toMatchObject({ s: "SCHEDULED", d: bankDetail(payee) }); expect(await money(c)).toEqual(m);
      await c.query("ALTER TABLE payment_requests DISABLE TRIGGER USER"); await c.query("UPDATE payment_requests SET scheduled_for = $2::date WHERE id = $1", [id, before.sf]); await c.query("ALTER TABLE payment_requests ENABLE TRIGGER USER");
      expect(await refused(c, user.dawit, "wf_confirm_destination", id)).toMatch(/only a reserved, verified or authorized/);
      await change(c, id, newer, user.lidya); expect(await st(c, id)).toMatchObject({ s: "SCHEDULED", sf: before.sf, d: newer, dr: null, ds: "CURRENT" }); expect(await money(c)).toEqual(m);
      expect(await rows(c, "SELECT count(*)::int n FROM request_events WHERE request_id = $1 AND from_state = 'SCHEDULED'", [id])).toEqual([{ n: 0 }]);
      expect((await rows(c, "SELECT actor_id, metadata m FROM audit_events WHERE entity_id = $1 AND action = 'SCHEDULED_DESTINATION_CHANGED'", [id]))[0]).toMatchObject({ actor_id: user.lidya, m: { previous_detail: bankDetail(payee), new_detail: newer } });
      await c.query("ALTER TABLE payment_requests DISABLE TRIGGER USER"); await c.query("UPDATE payment_requests SET scheduled_for = addis_day(treasury_now()) WHERE id = $1", [id]); await c.query("ALTER TABLE payment_requests ENABLE TRIGGER USER");
      expect(Number((await rows(c, "SELECT release_scheduled_requests() n"))[0].n)).toBe(1); expect((await st(c, id)).s).toBe("RESERVED");
      expect(await refused(c, user.lidya, "wf_verify", id)).toMatch(/permission/); await verify(c, id); await authorize(c, id);
    });
  });
  it("while the company is inactive: allowed in every state; it waits, and nothing goes to details that were not reviewed (DM5)", async () => {
    await tx(async (c) => {
      const ids = { SCHEDULED: await request(c, payee, bankDetail(payee), "SCHEDULED"), RESERVED: await request(c, payee, bankDetail(payee), "RESERVED"), VERIFIED: await request(c, payee, bankDetail(payee), "VERIFIED"), AUTHENTICATED: await request(c, payee, bankDetail(payee), "AUTHENTICATED") };
      const newer = await renew(c, payee); await c.query("ALTER TABLE companies DISABLE TRIGGER USER"); await c.query("UPDATE companies SET is_active = false WHERE id = $1", [ASKU]); await c.query("ALTER TABLE companies ENABLE TRIGGER USER");
      if ((await rows(c, "SELECT is_active a FROM companies WHERE id = $1", [ASKU]))[0].a) throw new Error("the company is still active");
      for (const [k, id] of Object.entries(ids)) { await change(c, id, newer); expect({ k, s: (await st(c, id)).s }).toEqual({ k, s: k === "VERIFIED" ? "RESERVED" : k }); }
      await actAs(c, user.meron); expect(await fails(c, "SELECT record_execution($1,NULL,'FT')", [ids.AUTHENTICATED])).toMatch(/waiting to be verified/);
      for (const f of ["wf_reverify_destination", "wf_reauthorize_destination"] as const) await step(c, f === "wf_reverify_destination" ? user.dawit : user.kebede, f, ids.AUTHENTICATED);
      await actAs(c, user.meron); await fn(c, "record_execution", ids.AUTHENTICATED, null, "FT"); expect((await st(c, ids.SCHEDULED)).s).toBe("SCHEDULED");
    });
  });
  it("a draft is its creator's to edit, and closed requests keep theirs", async () => {
    await tx(async (c) => {
      const d = await request(c, payee, bankDetail(payee), "DRAFT"), x = await request(c, payee, bankDetail(payee), "RESERVED"), p = await request(c, payee, bankDetail(payee), "AUTHENTICATED");
      const v = (await st(c, x)).v; await actAs(c, user.meron); await fn(c, "wf_cancel", x, v, "Not needed"); await c.query("SELECT wf_mark_paid($1,$2)", [p, user.admin]); const newer = await renew(c, payee);
      expect(await tryChange(c, d, newer)).toMatch(/a draft is edited by its creator/); for (const id of [x, p]) expect(await tryChange(c, id, newer)).toMatch(/this request is closed/);
      const old = (await st(c, d)).v; await actAs(c, user.meron); const ok = await request(c, payee, newer, "RESERVED"); expect(await fails(c, CHANGE, [ok, old + 50, codeDetail(payee), "Old screen"])).toMatch(/the request changed/);
    });
  });
});

describe.each(PAYEES)("DM12: whoever entered or chose where a payment to %s goes neither verifies nor authorizes it", (_n, payee) => {
  it("entered: refused at each step, whatever else they are; not offered it; someone else does it", async () => {
    await tx(async (c) => {
      const mine = await renew(c, payee, user.yared), r = await request(c, payee, mine, "RESERVED");   // Yared is an Accountant, a Finance Manager and an Owner
      expect(await refused(c, user.yared, "wf_verify", r)).toMatch(/you entered the payment details this payment goes to; someone else must verify it/);
      const offered = async (who: string) => { await actAs(c, who); return (await rows(c, "SELECT 1 FROM app_actionable_requests() WHERE request_id = $1", [r])).length; };
      expect([await offered(user.yared), await offered(user.dawit)]).toEqual([0, 1]); await verify(c, r); expect([await offered(user.yared), await offered(user.kebede)]).toEqual([0, 1]);
      expect(await refused(c, user.yared, "wf_authorize", r)).toMatch(/you entered .* someone else must authorize it/); await authorize(c, r);
      // Held afterwards: the same for the two reviews and for confirming.
      const next = await renew(c, payee, user.yared); expect((await st(c, r)).ds).toBe("OUTDATED"); expect(await refused(c, user.yared, "wf_confirm_destination", r)).toMatch(/you entered|authentication stage/);
      await change(c, r, next, user.lidya); expect(await refused(c, user.yared, "wf_reverify_destination", r)).toMatch(/you entered/); await step(c, user.dawit, "wf_reverify_destination", r); expect(await refused(c, user.yared, "wf_reauthorize_destination", r)).toMatch(/you entered/); await step(c, user.kebede, "wf_reauthorize_destination", r);
      // Other details, which they did not enter: not barred any more.
      const other = await request(c, payee, codeDetail(payee), "RESERVED"); await verify(c, other, user.yared);
    });
  });
  it("an administrator is not exempt; a cheque, which goes to no details, is not concerned", async () => {
    await tx(async (c) => {
      const mine = await renew(c, payee, payee === "PERSON" ? user.admin : user.yared), r = await request(c, payee, mine, "RESERVED"), who = payee === "PERSON" ? user.admin : user.yared;
      expect(await refused(c, who, "wf_verify", r)).toMatch(/you entered/);
      const q = await request(c, payee, mine, "DRAFT"); await c.query("UPDATE payment_requests SET payment_method = 'CHEQUE' WHERE id = $1", [q]); await submit(c, q); await verify(c, q, who);
    });
  });
});
describe("DM12 and a reviewer's adjustment", () => {
  it("a Finance Manager who moves a request to other details does not verify it; an Owner who does does not authorize it; the other reviewers do", async () => {
    await tx(async (c) => {
      const r = await request(c, "SUPPLIER", sBank, "RESERVED"), v = await request(c, "SUPPLIER", sBank, "VERIFIED"), adjust = async (id: string, who: string) => { const n = (await st(c, id)).v; await actAs(c, who); await c.query("SELECT wf_adjust($1,$2,$3::jsonb,'Pay the code')", [id, n, JSON.stringify({ supplier_bank_detail_id: sCode })]); };
      await adjust(r, user.dawit); expect(await refused(c, user.dawit, "wf_verify", r)).toMatch(/you chose where this payment goes; someone else must verify it/); await verify(c, r, user.yared); await authorize(c, r);
      await adjust(v, user.kebede); await verify(c, v); expect(await refused(c, user.kebede, "wf_authorize", v)).toMatch(/you chose where this payment goes; someone else must authorize it/); await authorize(c, v, user.yared);
      // An adjustment of something else bars nobody.
      const p = await request(c, "SUPPLIER", sBank, "RESERVED"), n = (await st(c, p)).v; await actAs(c, user.dawit); await c.query("SELECT wf_adjust($1,$2,'{\"priority\":\"HIGH\"}'::jsonb,'Urgent')", [p, n]); await verify(c, p);
    });
  });
});

describe("deactivated details (DM2, DM11): refused, and never confirmed", () => {
  it("in every state; a current detail must be chosen; an authorized request may change because its details are unusable", async () => {
    await tx(async (c) => {
      const r = await request(c, "SUPPLIER", sBank, "RESERVED"), v = await request(c, "SUPPLIER", sBank, "VERIFIED"), a = await request(c, "SUPPLIER", sBank, "AUTHENTICATED"); await deactivate(c, sBank);
      for (const id of [r, v, a]) { expect((await st(c, id)).ds).toBe("DEACTIVATED"); expect(await refused(c, user.dawit, "wf_confirm_destination", id)).toMatch(/deactivated details cannot be confirmed/); }
      expect(await refused(c, user.dawit, "wf_verify", r)).toMatch(/were deactivated/); expect(await refused(c, user.kebede, "wf_authorize", v)).toMatch(/were deactivated/);
      await change(c, a, sCode); expect(await st(c, a)).toMatchObject({ dr: "REVERIFY", d: sCode, t: "TELEBIRR_SHORT_CODE" });
      // No longer current and deactivated: still deactivated.
      await renew(c, "SUPPLIER"); expect((await st(c, r)).ds).toBe("DEACTIVATED"); expect(await refused(c, user.dawit, "wf_confirm_destination", r)).toMatch(/deactivated details cannot be confirmed/);
    });
  });
  it("a confirmed detail that is deactivated afterwards is refused again", async () => {
    await tx(async (c) => {
      const r = await request(c, "SUPPLIER", sBank, "RESERVED"); await renew(c, "SUPPLIER"); await step(c, user.dawit, "wf_confirm_destination", r); await deactivate(c, sBank);
      expect((await st(c, r)).ds).toBe("DEACTIVATED"); expect(await refused(c, user.kebede, "wf_authorize", r)).toMatch(/were deactivated/);
    });
  });
});

describe("at the same moment", () => {
  const open = async () => { const c = new Client({ connectionString: urlFor(DB) }); await c.connect(); await c.query("SET lock_timeout = '20s'"); return c; };
  const fresh = async (state: "RESERVED" | "VERIFIED" | "AUTHENTICATED" | "DRAFT") => { await owner.query("BEGIN"); const id = await request(owner, "SUPPLIER", sBank, state); await owner.query("COMMIT"); return id; };
  const race = async (first: (c: Client) => Promise<unknown>, second: (c: Client) => Promise<unknown>) => {
    const a = await open(), b = await open();
    try {
      await a.query("BEGIN"); await first(a); await b.query("BEGIN"); let settled = false;
      const later = second(b).then(() => "done", (e) => String(e.message)).finally(() => { settled = true; }); await new Promise((r) => setTimeout(r, 400)); const waited = !settled;
      await a.query("COMMIT"); const out = await later; if (out === "done") await b.query("COMMIT"); else await b.query("ROLLBACK"); return { waited, out };
    } finally { await a.end(); await b.end(); }
  };
  const restore = async () => { sBank = (await rows(owner, "SELECT id FROM supplier_bank_details WHERE supplier_id = $1 AND kind = 'BANK' AND is_current", [supplier]))[0].id; };
  it("new details and an authorization, a submission, a record of sending: one waits for the other, and none goes through to details that are no longer current", async () => {
    for (const [state, f] of [["VERIFIED", (c: Client, id: string) => authorize(c, id)], ["RESERVED", (c: Client, id: string) => verify(c, id)], ["DRAFT", (c: Client, id: string) => submit(c, id)], ["AUTHENTICATED", async (c: Client, id: string) => { await actAs(c, user.meron); await fn(c, "record_execution", id, null, "FT-RACE"); }]] as const) {
      const id = await fresh(state); const r = await race((c) => renew(c, "SUPPLIER"), (c) => f(c, id)); expect({ state, ...r }).toMatchObject({ state, waited: true, out: expect.stringMatching(/no longer the payee's current ones/) }); await restore();
      const id2 = await fresh(state); const r2 = await race((c) => f(c, id2), (c) => renew(c, "SUPPLIER")); expect({ state, ...r2 }).toMatchObject({ state, waited: true, out: "done" }); await restore();
    }
    expect(await integrity(owner)).toEqual([]);
  });
  it("two changes of one request, a change and a verification, a change and a confirmation: the second is told the request changed", async () => {
    for (const [f, g] of [[(c: Client, id: string) => change(c, id, sCode), (c: Client, id: string, v: number) => (async () => { await actAs(c, user.lidya); await fn(c, "wf_change_destination", id, v, sCode, "Also me"); })()], [(c: Client, id: string) => change(c, id, sCode), (c: Client, id: string, v: number) => (async () => { await actAs(c, user.dawit); await fn(c, "wf_verify", id, v); })()], [(c: Client, id: string) => verify(c, id), (c: Client, id: string, v: number) => (async () => { await actAs(c, user.lidya); await fn(c, "wf_change_destination", id, v, sCode, "Late"); })()]] as const) {
      const id = await fresh("RESERVED"), v = (await st(owner, id)).v; const r = await race((c) => f(c, id), (c) => g(c, id, v)); expect(r).toMatchObject({ waited: true, out: expect.stringMatching(/the request changed/) });
    }
  });
  it("the details chosen are replaced while the change waits: it is refused", async () => {
    const id = await fresh("RESERVED"); const a = await open(), b = await open();
    try {
      await a.query("BEGIN"); const n = await addS(a, supplier, "TELEBIRR_SHORT_CODE", { code: `77${Date.now()}` }); await b.query("BEGIN");
      const later = change(b, id, sCode).then(() => "done", (e) => String(e.message)); await new Promise((r) => setTimeout(r, 400)); await a.query("COMMIT"); expect(await later).toMatch(/choose the current details/); sCode = n;
    } finally { await a.end(); await b.end(); }
  });
});

describe("what is shown", () => {
  it("vouchers, queues and the request say the kind and the identifier; a group reporter sees none of it", async () => {
    await tx(async (c) => {
      const ids = [await request(c, "SUPPLIER", sCode, "RESERVED"), await request(c, "SUPPLIER", sMobile, "RESERVED", { method: "TELEBIRR", account: wallet }), await request(c, "PERSON", pCode, "RESERVED"), await request(c, "PERSON", pMobile, "RESERVED", { method: "TELEBIRR", account: wallet }), await request(c, "SUPPLIER", sBank, "RESERVED")];
      const code = (await rows(c, "SELECT telebirr_short_code x FROM supplier_bank_details WHERE id = $1", [sCode]))[0].x; await actAs(c, user.dawit);
      const want = [`Telebirr short code ${code}`, "Telebirr +251911777001", "Telebirr short code 445500", "Telebirr +251911777002", expect.stringMatching(/ ••••\d{4}$/)];
      for (const [i, id] of ids.entries()) expect((await loadVoucher(txq(c), id))!.destination).toEqual(want[i]);
      const q = await reviewQueue(txq(c), null); for (const [i, id] of ids.entries()) expect(q.find((r) => r.request_id === id)!.pays_to).toEqual(want[i]);
      await actAs(c, user.selam); for (const id of ids) { expect((await loadVoucher(txq(c), id))!.destination).toBeNull(); const d = (await loadRequest(txq(c), id))!; expect([d.r.destination_type, d.r.bank_short_code, d.r.person_short_code, d.r.destination_state, d.destinations]).toEqual([null, null, null, null, []]); }
    });
  });
  it("nobody outside the application's functions: no privilege, for each new function and column", async () => {
    for (const f of ["destination_in_use(destination_type,text,uuid,uuid)", "destination_state(payment_requests)", "destination_current(payment_requests)", "assert_request_destination(payment_requests)", "supplier_change_recipients(uuid)", "request_detail_label(payment_requests)", "destination_choosers(payment_requests)", "destination_enterers(payment_requests)", "assert_never_sent(payment_requests)", "destination_bars(payment_requests,uuid)", "assert_destination_independent(payment_requests,text)", "one_time_payee_insert(uuid,text,text,text,text,text,text,text,text,text,text,uuid,text,uuid)", "payment_stop_reason(payment_requests)", "record_figure_checks(uuid,uuid[],uuid[],integer[],text)", "one_time_lineage(uuid)", "destination_reactivators(payment_requests)", "recurring_destination_setters(recurring_payment_templates)", "payment_request_sent_kept()", "payment_request_matched()", "adjustment_destination_audited()", "one_time_same(one_time_payees,text,text,text,text,text,text,text,text,text,text)", "assert_destination_route(payment_method,destination_type)"])
      for (const r of ["abig_app", "abig_worker", "abig_auth", "public"]) expect({ f, r, x: (await rows(owner, r === "public" ? "SELECT EXISTS (SELECT 1 FROM aclexplode((SELECT proacl FROM pg_proc WHERE oid = to_regprocedure($1))) a WHERE a.grantee = 0) x" : "SELECT has_function_privilege($2, $1, 'EXECUTE') x", r === "public" ? [f] : [f, r]))[0].x }).toEqual({ f, r, x: false });
    await as(user.meron, async (c) => {
      for (const sql of ["UPDATE payment_requests SET destination_review = NULL", "UPDATE payment_requests SET destination_confirmed_against = NULL", "UPDATE supplier_bank_details SET is_current = true", "INSERT INTO supplier_bank_details (supplier_id, kind, telebirr_short_code, created_by) VALUES ('" + S_HAWASSA + "','TELEBIRR_SHORT_CODE','1','" + user.meron + "')", "INSERT INTO person_payment_details (person_id, version, kind, telebirr_short_code, created_by) VALUES ('" + person + "',0,'TELEBIRR_SHORT_CODE','1','" + user.meron + "')", "UPDATE company_bank_accounts SET branch_name_en = 'x'"]) expect(await fails(c, sql)).toMatch(/permission denied/);
      expect(await fails(c, CHANGE, [randomUUID(), 1, BD_HAWASSA, "Nothing there"])).toMatch(/request not found/); expect(await fails(c, CONFIRM, [randomUUID(), 1])).toMatch(/request not found/);
    });
    await as(null, async (c) => { expect(await fails(c, CHANGE, [randomUUID(), 1, BD_HAWASSA, "Nobody"])).toMatch(/not authenticated/); expect(await fails(c, "SELECT supplier_destination_add($1,'BANK','CBE','1111',NULL,NULL,NULL,NULL,NULL)", [S_ETHIO])).toMatch(/may not/); });
    const w = new Client({ connectionString: workerUrl }); await w.connect(); try { for (const sql of ["SELECT wf_change_destination(gen_random_uuid(),1,gen_random_uuid(),'worker')", "SELECT bank_set_amharic_name('CBE','x')"]) await expect(w.query(sql)).rejects.toThrow(/permission denied/); } finally { await w.end(); }
  });
});
