import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { Client } from "pg";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { actAs, ASKU, AWASH, enterFigure, fails, fn, integritySql, mk, rows, S_ADDIS, setupDb, user } from "./helpers";
import { protectAccountNumber } from "../src/lib/account-numbers";
import { optionText } from "../src/lib/destinations";
import { protectIdNumber } from "../src/lib/payees";
import { personList, supplierList } from "../src/lib/payee-screens";
import { accountDetail, startsTicked } from "../src/lib/treasury-screens";
import { listRequests, loadRequest, parseRequestFilters, requestFormOptions, reviewQueue } from "../src/lib/requests";
import { loadVoucher } from "../src/lib/voucher";
import { voucherPdf } from "../src/lib/voucher-pdf";
import { voucherXlsx } from "../src/lib/voucher-xlsx";
import { VersionList } from "../src/components/payees/payee-parts";

// The corrections after the independent review of Phase 2 (docs/PHASE2-REVIEW-REPORT.md). Each test failed before its correction.
// People as in destinations.test.ts: Meron and Lidya are ASKU Accountants, Dawit its Finance Manager, Kebede its Owner, Yared holds all three roles.
vi.setConfig({ testTimeout: 60_000 });
const DB = "abig_test_destination_corrections";
let owner: Client; let as: Awaited<ReturnType<typeof setupDb>>["as"]; let wallet: string, supplier: string, person: string, sBank: string, sCode: string, pBank: string;
const txq = (c: Client) => ({ q: async (sql: string, p?: unknown[]) => (await c.query(sql, p as unknown[])).rows }) as any;
async function tx<T>(f: (c: Client) => Promise<T>): Promise<T> { await owner.query("BEGIN"); try { return await f(owner); } finally { await owner.query("ROLLBACK"); } }
const n = (x: string) => protectAccountNumber(x);
const addS = async (c: Client, sup: string, number: string, who = user.meron) => { await actAs(c, who); const x = n(number); return fn(c, "supplier_destination_add", sup, "BANK", "Awash", x.last4, x.enc, null, null, null, null) as Promise<string>; };
const addP = async (c: Client, number: string, who = user.meron) => { await actAs(c, who); const x = n(number); return fn(c, "person_destination_add", person, "BANK", "Awash", x.last4, x.enc, null, null, null, null) as Promise<string>; };
const st = async (c: Client, id: string) => (await rows(c, "SELECT workflow_state::text s, version v, destination_review dr, destination_state(r) ds, bank_reference br, bank_processed_at IS NOT NULL AS ticked, COALESCE(supplier_bank_detail_id, person_payment_detail_id, one_time_payee_id) d FROM payment_requests r WHERE id = $1", [id]))[0];
const step = async (c: Client, who: string, f: string, id: string) => { const v = (await st(c, id)).v; await actAs(c, who); return fn(c, f, id, v); };
const refused = async (c: Client, who: string, f: string, id: string) => { const v = (await st(c, id)).v; await actAs(c, who); return fails(c, `SELECT ${f}($1,$2)`, [id, v]); };
const CHANGE = "SELECT wf_change_destination($1,$2,$3,'The payee gave us a new one',$4::destination_type)";
const change = async (c: Client, id: string, d: string, who = user.meron, t: string | null = null) => { const v = (await st(c, id)).v; await actAs(c, who); await c.query(CHANGE, [id, v, d, t]); };
const tryChange = async (c: Client, id: string, d: string, who = user.meron, t: string | null = null) => { const v = (await st(c, id)).v; await actAs(c, who); return fails(c, CHANGE, [id, v, d, t]); };
const record = async (c: Client, id: string, ref: string | null) => { await actAs(c, user.meron); return fn(c, "record_execution", id, null, ref); };
type Payee = "SUPPLIER" | "PERSON" | "ONE_TIME"; type State = "DRAFT" | "RESERVED" | "VERIFIED" | "AUTHENTICATED";
interface Ot { phone?: string | null; bank?: string | null; number?: string | null; mobile?: string | null; code?: string | null }
const args = (o: Ot) => { const x = o.number ? n(o.number) : null; return ["Tesfaye Girma", o.phone ?? null, o.bank ?? null, x?.last4 ?? null, x?.enc ?? null, "BUSINESS", null, null, o.mobile ?? null, o.code ?? null]; };
const correct = async (c: Client, id: string, o: Ot, who = user.meron) => { const v = (await st(c, id)).v; await actAs(c, who); return (await rows(c, "SELECT one_time_payee_correct($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) AS id", [id, v, ...args(o), "The payee sent the right one"]))[0].id as string; };
const request = async (c: Client, payee: Payee, state: State, to?: string) => {
  await actAs(c, user.meron); let id: string;
  if (payee === "ONE_TIME") {
    const p = (await rows(c, "SELECT one_time_payee_create($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) AS id", [ASKU, ...args({ bank: "CBE", number: "100022334455" })]))[0].id;
    id = (await rows(c, "INSERT INTO payment_requests (debtor_company_id, payee_type, one_time_payee_id, debit_account_id, created_by, total_amount, payment_method, destination_type) VALUES ($1,'ONE_TIME',$2,$3,$4,1000,'TRANSFER','BANK_ACCOUNT') RETURNING id", [ASKU, p, AWASH, user.meron]))[0].id;
    await c.query("INSERT INTO payment_installments (request_id, seq, due_date, amount) VALUES ($1,1,'2027-12-31',1000)", [id]);
  } else id = await mk(c, user.meron, { amounts: [1000], dues: ["2027-12-31"], account: AWASH, ...(payee === "SUPPLIER" ? { supplier, bank: to ?? sBank } : { person, detail: to ?? pBank }) });
  if (state === "DRAFT") return id; await fn(c, "wf_submit", id); if (state === "RESERVED") return id; await step(c, user.dawit, "wf_verify", id); if (state === "VERIFIED") return id; await step(c, user.kebede, "wf_authorize", id); return id;
};
let seq = 0;
/** New details of the same kind for the payee of a request; for a one-time payee, its correction. The request is then no longer current. */
const renew = async (c: Client, payee: Payee, id: string, who = user.meron) => { seq += 1; const x = `70010000${1000 + seq}`; return payee === "SUPPLIER" ? addS(c, supplier, x, who) : payee === "PERSON" ? addP(c, x, who) : correct(c, id, { bank: "Dashen", number: x }, who); };
const PAYEES: [string, Payee][] = [["a supplier", "SUPPLIER"], ["a person", "PERSON"], ["a one-time payee", "ONE_TIME"]];
const integrity = async (c: Client) => (await c.query(integritySql())).rows.filter((r) => Number(r.violations) > 0);
/** A status from the old application on a row of today: what the release gate keeps from happening. */
const oldStatus = async (c: Client, table: string, d: string, status: string) => { await c.query(`ALTER TABLE ${table} DISABLE TRIGGER USER`); await c.query(`UPDATE ${table} SET status = $2, rejection_reason = CASE WHEN $2 = 'REJECTED' THEN 'Not theirs' END WHERE id = $1`, [d, status]); await c.query(`ALTER TABLE ${table} ENABLE TRIGGER USER`); };

beforeAll(async () => {
  const d = await setupDb(DB); owner = d.owner; as = d.as; await owner.query("BEGIN");
  await actAs(owner, user.kebede); wallet = await fn(owner, "register_wallet_account", ASKU, "ASKU Telebirr", "0911 000 111", 0) as string; await actAs(owner, user.meron); await enterFigure(owner, wallet, 500000);
  supplier = (await rows(owner, "INSERT INTO suppliers (legal_name, created_by) VALUES ('Corrections PLC',$1) RETURNING id", [user.meron]))[0].id; await owner.query("INSERT INTO company_suppliers (company_id, supplier_id, created_by) VALUES ($1,$2,$3)", [ASKU, supplier, user.meron]);
  sBank = await addS(owner, supplier, "100011112222"); sCode = await fn(owner, "supplier_destination_add", supplier, "TELEBIRR_SHORT_CODE", null, null, null, null, null, "889900", null) as string;
  const i = protectIdNumber("ET-1234 5678", ASKU); person = (await rows(owner, "SELECT person_payee_create($1,'Almaz Bekele','0911234567',$2,$3,$4,'TRANSFER') AS id", [ASKU, i.enc, i.last4, i.hash]))[0].id; pBank = await addP(owner, "100033334444");
  await owner.query("COMMIT");
});
afterAll(async () => { await owner?.end(); });

describe("1. the voucher of a payment whose destination changed after it was authorized", () => {
  const voucher = async (c: Client, id: string, who = user.meron) => { await actAs(c, who); return (await loadVoucher(txq(c), id))!; };
  const signs = (v: any) => v.signatories.map((s: any) => s.name);
  const pdfText = async (v: any) => [...(await voucherPdf(v, { compress: false })).toString("latin1").matchAll(/\[((?:<[0-9a-fA-F]*>|[\s\d.-])*)\]\s*TJ/g)].map((m) => [...m[1].matchAll(/<([0-9a-fA-F]*)>/g)].map((h) => Buffer.from(h[1], "hex").toString("latin1")).join("")).join(" ");
  const xlsxText = async (v: any) => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await voucherXlsx(v) as any); const out: string[] = []; wb.worksheets[0].eachRow((r) => r.eachCell((x) => out.push(String(x.value)))); return out.join(" "); };
  const NOT = /NOT PAYABLE/;
  it("an ordinary one has no notice, and names who verified and authorized it", async () => {
    await tx(async (c) => { for (const [, p] of PAYEES) { const v: any = await voucher(c, await request(c, p, "AUTHENTICATED")); expect(v.notice).toBeNull(); expect(signs(v)).toEqual(["Meron (ASKU accountant)", "Dawit (ASKU finance manager)", "Kebede (ASKU owner)"]); expect(await pdfText(v)).not.toMatch(NOT); expect(await xlsxText(v)).not.toMatch(NOT); } });
  });
  it.each(PAYEES)("%s: held, it says it is not payable and names nobody who did not review this destination; then only those who did", async (_n, p) => {
    await tx(async (c) => {
      const id = await request(c, p, "AUTHENTICATED"), d = await renew(c, p, id); let v: any = await voucher(c, id); expect(v.notice).toMatch(/NOT PAYABLE.*no longer the payee's current/);   // not changed yet: still the destination that was reviewed
      expect(signs(v)).toEqual(["Meron (ASKU accountant)", "Dawit (ASKU finance manager)", "Kebede (ASKU owner)"]);
      await change(c, id, d, user.lidya); v = await voucher(c, id); expect(v.notice).toMatch(/NOT PAYABLE.*verified and authorized again/); expect(signs(v)).toEqual(["Meron (ASKU accountant)", null, null]); expect(v.signatories.slice(1).map((s: any) => s.when)).toEqual([null, null]);
      expect(await pdfText(v)).toMatch(NOT); expect(await xlsxText(v)).toMatch(NOT); expect(await pdfText(v)).not.toMatch(/Dawit|Kebede/); expect(await xlsxText(v)).not.toMatch(/Dawit|Kebede/);
      await step(c, user.yared, "wf_reverify_destination", id); v = await voucher(c, id); expect(v.notice).toMatch(/NOT PAYABLE.*authorized again/); expect(signs(v)[1]).toMatch(/Yared/); expect(signs(v)[2]).toBeNull();
      await step(c, user.kebede, "wf_reauthorize_destination", id); v = await voucher(c, id); expect(v.notice).toBeNull(); expect(signs(v)[1]).toMatch(/Yared/); expect(signs(v)[2]).toBe("Kebede (ASKU owner)"); expect(v.signatories[2].when).not.toBeNull();
    });
  });
  it("the earlier details confirmed: by whom, and authorized again by whom; a deactivated one is not payable", async () => {
    await tx(async (c) => {
      const id = await request(c, "SUPPLIER", "AUTHENTICATED"); await renew(c, "SUPPLIER", id); await step(c, user.yared, "wf_confirm_destination", id);
      let v: any = await voucher(c, id); expect(v.notice).toMatch(NOT); expect(signs(v)[1]).toMatch(/Yared/); expect(signs(v)[2]).toBeNull();
      await step(c, user.kebede, "wf_reauthorize_destination", id); v = await voucher(c, id); expect(v.notice).toBeNull(); expect(signs(v)[2]).toBe("Kebede (ASKU owner)");
      const off = await request(c, "SUPPLIER", "AUTHENTICATED", sCode); await actAs(c, user.dawit); await fn(c, "supplier_bank_detail_deactivate", sCode, "Closed"); v = await voucher(c, off); expect(v.notice).toMatch(/NOT PAYABLE.*deactivated/);
    });
  });
  it("sent before its details changed: nothing to hold; paid by reconciliation while held: it says nobody reviewed this destination", async () => {
    await tx(async (c) => {
      const sent = await request(c, "SUPPLIER", "AUTHENTICATED"); await record(c, sent, "FT1"); const held = await request(c, "SUPPLIER", "AUTHENTICATED"), d = await renew(c, "SUPPLIER", held);
      expect((await voucher(c, sent) as any).notice).toBeNull(); await change(c, held, d, user.lidya); await c.query("SELECT wf_mark_paid($1,$2)", [held, user.admin]);
      const v: any = await voucher(c, held); expect(v.notice).toMatch(/not verified and authorized again before/); expect(v.notice).not.toMatch(NOT); expect(signs(v).slice(1)).toEqual([null, null]);
    });
  });
  it("a group reporter is told nothing more than before", async () => {
    await tx(async (c) => { const id = await request(c, "SUPPLIER", "AUTHENTICATED"), d = await renew(c, "SUPPLIER", id); await change(c, id, d); const v: any = await voucher(c, id, user.selam); expect(v.restricted).toBe(true); expect(v.notice ?? null).toBeNull(); expect(signs(v)).toEqual([null, null, null]); });
  });
});

describe("2. once a payment was recorded or ticked as sent, its destination never changes (DM11, decision of 25 November 2026)", () => {
  const WAS = /was recorded or ticked as sent before/;
  it.each(PAYEES)("%s: the record removed, before or after the details changed, opens nothing", async (_n, p) => {
    await tx(async (c) => {
      const id = await request(c, p, "AUTHENTICATED"); await record(c, id, "FT1"); await record(c, id, null); expect((await st(c, id)).br).toBeNull();
      if (p === "ONE_TIME") { const v = (await st(c, id)).v; await actAs(c, user.meron); expect(await fails(c, "SELECT one_time_payee_correct($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)", [id, v, ...args({ bank: "Dashen", number: "999988887777" }), "Right one"])).toMatch(WAS); return; }
      const d = await renew(c, p, id); expect((await st(c, id)).ds).toBe("OUTDATED"); expect(await tryChange(c, id, d)).toMatch(WAS); expect(await tryChange(c, id, d, user.admin)).toMatch(WAS);
      const other = await request(c, p, "AUTHENTICATED", d); await record(c, other, "FT2"); const d2 = await renew(c, p, other); await record(c, other, null); expect(await tryChange(c, other, d2)).toMatch(WAS);
    });
  });
  it("a tick that was undone opens nothing; nor does a cheque number that was removed", async () => {
    await tx(async (c) => {
      const id = await request(c, "SUPPLIER", "AUTHENTICATED"); await actAs(c, user.meron); await enterFigure(c, AWASH, Number((await rows(c, "SELECT current_balance b FROM company_bank_accounts WHERE id = $1", [AWASH]))[0].b), [id]); expect((await st(c, id)).ticked).toBe(true);
      const d = await renew(c, "SUPPLIER", id); await actAs(c, user.meron); await c.query("SELECT undo_processed_tick($1,'Bank reversed it')", [id]); expect((await st(c, id)).ticked).toBe(false); expect(await tryChange(c, id, d)).toMatch(WAS);
      const q = await mk(c, user.meron, { amounts: [100], dues: ["2027-12-31"], supplier, bank: d, account: AWASH, method: "CHEQUE" }); await actAs(c, user.meron); await fn(c, "wf_submit", q); await step(c, user.dawit, "wf_verify", q); await step(c, user.kebede, "wf_authorize", q);
      await actAs(c, user.meron); await fn(c, "record_execution", q, "000123", null); await fn(c, "record_execution", q, null, null); await actAs(c, user.dawit); await fn(c, "supplier_bank_detail_deactivate", d, "Closed"); expect(await tryChange(c, q, await addS(c, supplier, "500011112222"))).toMatch(WAS);
    });
  });
  it("what it was cannot be unmade: not by the functions, not by a statement with the workflow's setting, not by the application's role", async () => {
    await tx(async (c) => {
      const id = await request(c, "SUPPLIER", "AUTHENTICATED"); await record(c, id, "FT1"); await record(c, id, null); const at = async () => (await rows(c, "SELECT first_sent_at t FROM payment_requests WHERE id = $1", [id]))[0].t; const was = await at(); expect(was).toBeInstanceOf(Date);
      await c.query("SELECT set_config('app.wf', 'on', true)"); await c.query("UPDATE payment_requests SET first_sent_at = NULL WHERE id = $1", [id]); expect(await at()).toEqual(was); await record(c, id, "FT9"); expect(await at()).toEqual(was); expect(await integrity(c)).toEqual([]);
      const never = await request(c, "SUPPLIER", "AUTHENTICATED"); expect((await rows(c, "SELECT first_sent_at t FROM payment_requests WHERE id = $1", [never]))[0].t).toBeNull();
    });
    await as(user.meron, async (c) => { expect(await fails(c, "UPDATE payment_requests SET first_sent_at = NULL")).toMatch(/permission denied/); });
  });
  it("what stays possible: correcting the record, confirming the same destination, and changing one that was never sent", async () => {
    await tx(async (c) => {
      const id = await request(c, "SUPPLIER", "AUTHENTICATED"); await record(c, id, "FT1"); await record(c, id, "FT2"); await record(c, id, null); await renew(c, "SUPPLIER", id);
      await step(c, user.dawit, "wf_confirm_destination", id); await step(c, user.kebede, "wf_reauthorize_destination", id); await record(c, id, "FT3"); expect(await st(c, id)).toMatchObject({ br: "FT3", ds: "CONFIRMED", d: sBank });
      const free = await request(c, "SUPPLIER", "AUTHENTICATED", (await rows(c, "SELECT id FROM supplier_bank_details WHERE supplier_id = $1 AND kind = 'BANK' AND is_current", [supplier]))[0].id), d = await renew(c, "SUPPLIER", free); await change(c, free, d); expect((await st(c, free)).dr).toBe("REVERIFY");
    });
  });
});

describe("3. DM12, one-time payees: everybody who entered something of the request's chain", () => {
  it("a number that a later correction carried over still has the one who entered it", async () => {
    await tx(async (c) => {
      const id = await request(c, "ONE_TIME", "RESERVED"); await correct(c, id, { bank: "Dashen", number: "999988887777" }, user.yared); const n2 = await correct(c, id, { bank: "Dashen", phone: "0911 222 333" }, user.meron); await change(c, id, n2, user.meron);
      expect((await rows(c, "SELECT account_last4 l, created_by = $2 AS m FROM one_time_payees WHERE id = $1", [n2, user.meron]))[0]).toEqual({ l: "7777", m: true });
      expect(await refused(c, user.yared, "wf_verify", id)).toMatch(/you entered/); await actAs(c, user.yared); expect(await rows(c, "SELECT 1 FROM app_actionable_requests() WHERE request_id = $1", [id])).toEqual([]);
      await step(c, user.dawit, "wf_verify", id); expect(await refused(c, user.yared, "wf_authorize", id)).toMatch(/you entered/); await step(c, user.kebede, "wf_authorize", id);
    });
  });
  it("held: at both reviews; a correction that was not chosen yet bars nobody from what the request pays now", async () => {
    await tx(async (c) => {
      const id = await request(c, "ONE_TIME", "AUTHENTICATED"); await correct(c, id, { bank: "Dashen", number: "999988887777" }, user.yared); const n2 = await correct(c, id, { bank: "Dashen", mobile: "0911 222 333" }, user.meron); await change(c, id, n2, user.lidya);
      expect(await refused(c, user.yared, "wf_reverify_destination", id)).toMatch(/you entered/); await step(c, user.dawit, "wf_reverify_destination", id); expect(await refused(c, user.yared, "wf_reauthorize_destination", id)).toMatch(/you entered/);
      const other = await request(c, "ONE_TIME", "RESERVED"); await correct(c, other, { bank: "Dashen", number: "999988886666" }, user.lidya); await step(c, user.yared, "wf_confirm_destination", other);   // Yared entered nothing of it
    });
  });
});

describe("4. DM12, recurring payments: whoever last set the template's destination", () => {
  const SAVE = "SELECT recurring_template_save($1,$2,'Rent','SUPPLIER',$3,$4,$5,$6,false,'MONTHLY',addis_day(treasury_now()),NULL,0,'NORMAL',NULL,$7::destination_type, CASE WHEN $7::destination_type = 'BANK_ACCOUNT' AND $5 IN ('TRANSFER','TELEBIRR') THEN (SELECT account_id FROM supplier_bank_details WHERE supplier_id = $3 AND kind = 'BANK' AND is_current AND is_active ORDER BY version LIMIT 1) END) AS id";   // Phase 4: a bank transfer names the payee's bank account, chosen explicitly
  const save = async (c: Client, id: string | null, who: string, type: string | null, o: { method?: string; amount?: number; payee?: string } = {}) => { await actAs(c, who); return (await rows(c, SAVE, [id, ASKU, o.payee ?? supplier, AWASH, o.method ?? "TRANSFER", o.amount ?? 100, type]))[0].id as string; };
  const draft = async (c: Client, t: string) => { await c.query("SELECT generate_recurring_requests()"); const id = (await rows(c, "SELECT id FROM payment_requests WHERE recurring_template_id = $1 AND created_by = $2", [t, user.meron]))[0].id as string; await actAs(c, user.meron); await fn(c, "wf_submit", id); return id; };
  it("neither verifies nor authorizes what it made, and is not offered it; somebody else does it", async () => {
    await tx(async (c) => {
      const t = await save(c, null, user.meron, "BANK_ACCOUNT"); await save(c, t, user.yared, "TELEBIRR_SHORT_CODE"); const id = await draft(c, t); expect((await st(c, id)).d).toBe(sCode);
      expect(await refused(c, user.yared, "wf_verify", id)).toMatch(/you chose where this payment goes/); await actAs(c, user.yared); expect(await rows(c, "SELECT 1 FROM app_actionable_requests() WHERE request_id = $1", [id])).toEqual([]);
      await step(c, user.dawit, "wf_verify", id); expect(await refused(c, user.yared, "wf_authorize", id)).toMatch(/you chose where this payment goes/); await step(c, user.kebede, "wf_authorize", id);
    });
  });
  it("another payee or method is another destination; an amount or a date is not", async () => {
    await tx(async (c) => {
      const t = await save(c, null, user.meron, "BANK_ACCOUNT"); await save(c, t, user.yared, "BANK_ACCOUNT", { amount: 120 }); await step(c, user.yared, "wf_verify", await draft(c, t));
      const other = (await rows(c, "INSERT INTO suppliers (legal_name, created_by) VALUES ('Other Trader',$1) RETURNING id", [user.meron]))[0].id as string; await c.query("INSERT INTO company_suppliers (company_id, supplier_id, created_by) VALUES ($1,$2,$3)", [ASKU, other, user.meron]); await addS(c, other, "600011112222");
      const u = await save(c, null, user.meron, "BANK_ACCOUNT"); await save(c, u, user.yared, "BANK_ACCOUNT", { payee: other }); expect(await refused(c, user.yared, "wf_verify", await draft(c, u))).toMatch(/you chose where this payment goes/);
    });
  });
  it("cash and cheque go to no details: nobody is barred", async () => {
    await tx(async (c) => { const t = await save(c, null, user.meron, "BANK_ACCOUNT"); await save(c, t, user.yared, null, { method: "CHEQUE" }); await step(c, user.yared, "wf_verify", await draft(c, t)); });
  });
});

describe("5. the release gate: details that were pending or rejected never become current by the migration", () => {
  const PRE = () => readFileSync(join(__dirname, "../ops/destination-preflight.sql"), "utf8").replace(/^\\set.*$/m, "");
  const NAMES = ["20261125000000_destination_structure", "20261125000100_destination_routes", "20261125000200_current_destinations"], sqlOf = (m: string) => readFileSync(join(__dirname, "../prisma/migrations", m, "migration.sql"), "utf8");
  const GATE = /(\d+) version\(s\) of payment details that were never verified or were rejected would become current/;
  let o: Client;
  beforeAll(async () => { o = (await setupDb("abig_test_destination_gate", { before: NAMES[0] })).owner; });
  afterAll(async () => { await o?.end(); });
  const old = async (f: (c: Client) => Promise<unknown>) => { await o.query("BEGIN"); try { await f(o); } finally { await o.query("ROLLBACK"); } };
  const attempt = async (c: Client, upTo = 3) => { await c.query("SAVEPOINT g"); try { for (const m of NAMES.slice(0, upTo)) await c.query(sqlOf(m)); await c.query("ROLLBACK TO g"); return "applied"; } catch (e) { await c.query("ROLLBACK TO g"); return String((e as Error).message); } };
  const listed = async (c: Client) => (await c.query(PRE())).rows.filter((r) => /^STOP/.test(r.list)).map((r) => r.record).sort();
  const sup = async (c: Client, name: string) => { await actAs(c, user.meron); return (await rows(c, "INSERT INTO suppliers (legal_name, created_by) VALUES ($1,$2) RETURNING id", [name, user.meron]))[0].id as string; };
  const v = async (c: Client, s: string, number: string, to: "PENDING" | "VERIFIED" | "REJECTED") => { await actAs(c, user.meron); const x = n(number), d = await fn(c, "supplier_bank_detail_add", s, "Awash", x.last4, x.enc) as string; if (to !== "PENDING") { await actAs(c, user.dawit); await c.query("UPDATE supplier_bank_details SET status = $2, rejection_reason = $3 WHERE id = $1", [d, to, to === "REJECTED" ? "Wrong name" : null]); } return d; };
  const clearSeed = async (c: Client) => { await actAs(c, user.dawit); await c.query("UPDATE supplier_bank_details SET status = 'VERIFIED' WHERE status = 'PENDING'"); };
  it("the seed's own pending details stop the first of the migrations, before anything is changed; verified in the old application, they all go on", async () => {
    await old(async (c) => {
      const addis = (await rows(c, "SELECT id FROM supplier_bank_details WHERE supplier_id = $1", [S_ADDIS]))[0].id; expect(await attempt(c, 1)).toMatch(GATE); expect(await listed(c)).toEqual([addis]);
      await clearSeed(c); expect(await listed(c)).toEqual([]); expect(await attempt(c)).toBe("applied");
    });
  });
  it("a supplier: pending or rejected above a verified one, or alone; not one that is deactivated or below a verified one", async () => {
    await old(async (c) => {
      await clearSeed(c); const s = await sup(c, "Gate PLC"), a = await v(c, s, "100000000001", "VERIFIED"); expect(await attempt(c)).toBe("applied");
      const p = await v(c, s, "100000000002", "PENDING"); expect(await attempt(c, 1)).toMatch(/^1 version/); expect(await listed(c)).toEqual([p]);
      await actAs(c, user.dawit); await c.query("UPDATE supplier_bank_details SET status = 'REJECTED', rejection_reason = 'Wrong' WHERE id = $1", [p]); expect(await attempt(c, 1)).toMatch(GATE); expect(await listed(c)).toEqual([p]);
      await v(c, s, "100000000003", "VERIFIED"); expect(await listed(c)).toEqual([]); expect(await attempt(c)).toBe("applied");                                  // replaced by verified details
      const alone = await sup(c, "Alone PLC"), q = await v(c, alone, "200000000001", "PENDING"); expect(await attempt(c, 1)).toMatch(GATE); await actAs(c, user.dawit); await c.query("INSERT INTO company_suppliers (company_id, supplier_id, created_by) VALUES ($1,$2,$3)", [ASKU, alone, user.meron]); await fn(c, "supplier_bank_detail_deactivate", q, "Never confirmed"); expect(await attempt(c)).toBe("applied");
      expect((await rows(c, "SELECT status FROM supplier_bank_details WHERE id = $1", [a]))[0].status).toBe("SUPERSEDED");                                            // nothing was changed by stopping
    });
  });
  it("a person, for each kind", async () => {
    await old(async (c) => {
      await clearSeed(c); await actAs(c, user.meron); const i = protectIdNumber("AB-1234567", ASKU), p = (await rows(c, "SELECT person_payee_create($1,'Almaz Test','0911000333',$2,$3,$4,'TRANSFER') AS id", [ASKU, i.enc, i.last4, i.hash]))[0].id;
      const det = async (kind: string, a: unknown[]) => { await actAs(c, user.meron); return fn(c, "person_detail_add", p, kind, ...a) as Promise<string>; }, decide = async (d: string, ok: boolean) => { await actAs(c, user.dawit); await fn(c, "person_detail_decide", d, ok, ok ? null : "Wrong"); };
      const b = await det("BANK", ["CBE", "1111", null]), t = await det("TELEBIRR", [null, null, "0911 000 444"]); expect(await attempt(c, 1)).toMatch(/^2 version/); expect(await listed(c)).toEqual([b, t].sort());
      await decide(b, true); expect(await listed(c)).toEqual([t]); await decide(t, false); expect(await attempt(c, 1)).toMatch(/^1 version/); await decide(await det("TELEBIRR", [null, null, "0911 000 555"]), true); expect(await listed(c)).toEqual([]); expect(await attempt(c)).toBe("applied");
    });
  });
  it("again at the migration that makes them current, whatever was entered in between", async () => {
    await old(async (c) => {
      await clearSeed(c); for (const m of NAMES.slice(0, 2)) await c.query(sqlOf(m)); const s = await sup(c, "Late PLC"); await v(c, s, "300000000001", "PENDING");
      await c.query("SAVEPOINT g"); expect(await c.query(sqlOf(NAMES[2])).then(() => "applied", (e) => String(e.message))).toMatch(GATE); await c.query("ROLLBACK TO g"); expect(await rows(c, "SELECT 1 FROM information_schema.columns WHERE column_name = 'is_current'")).toEqual([]);
    });
  });
  it("the preflight changes nothing, shows no full number, and says what else will wait or stop", async () => {
    await old(async (c) => {
      const s = await sup(c, "Waits PLC"); await c.query("INSERT INTO company_suppliers (company_id, supplier_id, created_by) VALUES ($1,$2,$3)", [ASKU, s, user.meron]); const a = await v(c, s, "400000000001", "VERIFIED"); await actAs(c, user.meron); const r = await mk(c, user.meron, { amounts: [10], dues: ["2027-12-31"], supplier: s, bank: a, account: AWASH }); await fn(c, "wf_submit", r); await v(c, s, "400000000002", "VERIFIED");
      const before = JSON.stringify(await rows(c, "SELECT * FROM supplier_bank_details ORDER BY id")), out = (await c.query(PRE())).rows; expect(JSON.stringify(await rows(c, "SELECT * FROM supplier_bank_details ORDER BY id"))).toBe(before);
      expect(out.find((x) => x.record === r)?.list).toMatch(/will wait/); expect(JSON.stringify(out)).not.toMatch(/v1:|400000000/);
    });
  });
});

describe("6. what reviewers and creators see of details from the old application, and DM3's warning", () => {
  it("a status that was pending or rejected is shown in the approvals queue, on the request and in the form", async () => {
    await tx(async (c) => {
      for (const [status, text] of [["REJECTED", /was rejected/i], ["PENDING", /never verified/i]] as const) {
        // Since the release gate is a rule of the tables (the independent review, finding B), such details are never current: a request can name them only as earlier ones.
        const d = await renew(c, "SUPPLIER", ""), id = await request(c, "SUPPLIER", "RESERVED", d), pd = await renew(c, "PERSON", ""), pid = await request(c, "PERSON", "RESERVED", pd); await renew(c, "SUPPLIER", ""); await renew(c, "PERSON", "");
        await oldStatus(c, "supplier_bank_details", d, status); await oldStatus(c, "person_payment_details", pd, status);
        await actAs(c, user.dawit); const q = await reviewQueue(txq(c), null); for (const x of [id, pid]) { expect((q.find((r) => r.request_id === x) as any).detail_status).toBe(status); }
        expect((await loadRequest(txq(c), id))!.r.bank_status).toBe(status);
        expect(optionText({ id: "x", type: "BANK_ACCOUNT", label: "Awash ••••0002", status })).toMatch(text);   // the form offers current details only, which never have it now
      }
      const ok = await renew(c, "SUPPLIER", ""), id = await request(c, "SUPPLIER", "RESERVED", ok); await actAs(c, user.dawit); expect(((await reviewQueue(txq(c), null)).find((r) => r.request_id === id) as any).detail_status).toBeNull();
      await actAs(c, user.meron); expect(optionText((await requestFormOptions(txq(c))).payees.find((x) => x.payee_id === supplier)!.destinations.find((x) => x.type === "BANK_ACCOUNT")!)).not.toMatch(/rejected|verified/i);
    });
    // One badge for all of them, used where people approve.
    const { DetailStatus } = await import("../src/components/payees/detail-status"); expect(renderToStaticMarkup(createElement(DetailStatus, { status: "REJECTED" }))).toMatch(/Was rejected/); expect(renderToStaticMarkup(createElement(DetailStatus, { status: "PENDING" }))).toMatch(/Was never verified/); for (const s of ["VERIFIED", "SUPERSEDED", null]) expect(renderToStaticMarkup(createElement(DetailStatus, { status: s }))).toBe("");
    for (const p of ["approvals/page.tsx", "requests/[id]/page.tsx"]) expect(readFileSync(join(__dirname, "../src/app", p), "utf8")).toMatch(/<DetailStatus status=/);
  });
  it("DM3: details entered before the last payment and accepted after it have changed since; nothing is said when nothing changed", async () => {
    const warned = async (c: Client, id: string) => { await actAs(c, user.dawit); return (await rows(c, "SELECT request_supplier_changed($1) IS NOT NULL AS w", [id]))[0].w; };
    const set = async (c: Client, d: string, sets: string) => { await c.query("ALTER TABLE supplier_bank_details DISABLE TRIGGER USER"); await c.query(`UPDATE supplier_bank_details SET ${sets} WHERE id = $1`, [d]); await c.query("ALTER TABLE supplier_bank_details ENABLE TRIGGER USER"); };
    await tx(async (c) => {
      await set(c, sBank, "created_at = now() - interval '90 days'"); await set(c, sCode, "created_at = now() - interval '90 days'"); const paid = await request(c, "SUPPLIER", "AUTHENTICATED", sCode); await c.query("SELECT wf_mark_paid($1,$2)", [paid, user.admin]);
      await c.query("ALTER TABLE payment_requests DISABLE TRIGGER USER"); await c.query("UPDATE payment_requests SET authenticated_at = now() - interval '10 days' WHERE id = $1", [paid]); await c.query("ALTER TABLE payment_requests ENABLE TRIGGER USER");
      const first = await request(c, "SUPPLIER", "RESERVED"); expect(await warned(c, first)).toBe(false);
      const d = await renew(c, "SUPPLIER", ""); await set(c, d, `created_at = now() - interval '30 days', status = 'VERIFIED', verified_by = '${user.dawit}', verified_at = now() - interval '1 day'`); const id = await request(c, "SUPPLIER", "RESERVED", d); expect(await warned(c, id)).toBe(true);
      await set(c, d, "verified_at = now() - interval '20 days'"); expect(await warned(c, id)).toBe(false);
      await renew(c, "SUPPLIER", ""); await oldStatus(c, "supplier_bank_details", d, "REJECTED"); expect(await warned(c, id)).toBe(true);   // it names details that nobody accepted, whenever they were entered
    });
  });
});

describe("7. every current version can be deactivated on the screen", () => {
  const item = (o: object) => ({ id: "x", version: 2, label: "Awash ••••0002", status: null, is_current: true, is_active: true, created_by: user.meron, rejection_reason: null, ...o }) as any;
  const html = (o: object, can = true) => renderToStaticMarkup(createElement(VersionList, { versions: [item(o)], userId: user.dawit, activation: { canDeactivate: can, canReactivate: true, deactivate: async () => {}, reactivate: async () => {} } }));
  it("also one that was rejected; not a replaced one, a deactivated one, or for someone who may not", () => {
    for (const status of ["REJECTED", "PENDING", "VERIFIED", null]) expect({ status, offered: /Deactivate/.test(html({ status })) }).toEqual({ status, offered: true });
    for (const o of [{ status: "REJECTED", is_current: false }, { status: "SUPERSEDED", is_current: false }, { status: "REJECTED", is_active: false }]) expect(html(o)).not.toMatch(/>Deactivate</); expect(html({ status: "REJECTED" }, false)).not.toMatch(/>Deactivate</);
  });
  it("and the database takes it: an earlier rejected version named by a request is deactivated, and the request cannot go on; a current one cannot be rejected at all", async () => {
    await tx(async (c) => { const d = await renew(c, "SUPPLIER", ""), id = await request(c, "SUPPLIER", "RESERVED", d); await renew(c, "SUPPLIER", ""); await oldStatus(c, "supplier_bank_details", d, "REJECTED"); await actAs(c, user.dawit); await fn(c, "supplier_bank_detail_deactivate", d, "Was rejected"); expect(await refused(c, user.dawit, "wf_verify", id)).toMatch(/deactivated/);
      const cur = await renew(c, "SUPPLIER", ""); await c.query("SAVEPOINT r"); expect(await oldStatus(c, "supplier_bank_details", cur, "REJECTED").then(() => "rejected", (e) => String(e.message))).toMatch(/current_verified_chk/); await c.query("ROLLBACK TO r"); });
  });
});

describe("9. DM12: everybody who ever chose the destination the request names", () => {
  it("chosen, changed away and back by somebody else: the first still chose it; whoever chose another destination did not choose this one", async () => {
    await tx(async (c) => {
      const id = await request(c, "SUPPLIER", "RESERVED"); await change(c, id, sCode, user.yared); await change(c, id, sBank, user.meron); await change(c, id, sCode, user.meron);
      expect(await refused(c, user.yared, "wf_verify", id)).toMatch(/you chose where this payment goes/); await step(c, user.dawit, "wf_verify", id); expect(await refused(c, user.yared, "wf_authorize", id)).toMatch(/you chose/); await step(c, user.kebede, "wf_authorize", id);
      const other = await request(c, "SUPPLIER", "RESERVED"); await change(c, other, sCode, user.yared); await change(c, other, sBank, user.meron); await step(c, user.yared, "wf_verify", other);
    });
  });
  it("a one-time payee: of any row of its chain", async () => {
    await tx(async (c) => {
      const id = await request(c, "ONE_TIME", "RESERVED"); const n1 = await correct(c, id, { bank: "Dashen", number: "999988887777" }, user.meron); await change(c, id, n1, user.yared); const n2 = await correct(c, id, { bank: "Dashen", phone: "0911 222 333" }, user.meron); await change(c, id, n2, user.meron);
      expect(await refused(c, user.yared, "wf_verify", id)).toMatch(/you chose where this payment goes/); await step(c, user.dawit, "wf_verify", id);
    });
  });
});

describe("10. payment details are entered through the functions only, with a full number", () => {
  it("the application's role cannot insert a supplier's details", async () => {
    await as(user.meron, async (c) => { expect(await fails(c, "INSERT INTO supplier_bank_details (supplier_id, bank_name, account_last4, created_by) VALUES ($1,'Any Bank','zzzz',$2)", [supplier, user.meron])).toMatch(/permission denied/); });
    expect(await rows(owner, "SELECT 1 FROM pg_policies WHERE tablename = 'supplier_bank_details' AND cmd = 'INSERT'")).toEqual([]);
  });
  it("a bank account needs its full number, for a supplier and for a person; what is there without one stays usable", async () => {
    await tx(async (c) => {
      await actAs(c, user.meron); expect(await fails(c, "SELECT supplier_destination_add($1,'BANK','Awash','1234',NULL,NULL,NULL,NULL,NULL)", [supplier])).toMatch(/full account number/); expect(await fails(c, "SELECT supplier_bank_detail_add($1,'Awash','1234',NULL)", [supplier])).toMatch(/full account number/);
      expect(await fails(c, "SELECT person_destination_add($1,'BANK','Awash','1234',NULL,NULL,NULL,NULL,NULL)", [person])).toMatch(/full account number/); expect(await fails(c, "SELECT person_detail_add($1,'BANK','Awash','1234',NULL)", [person])).toMatch(/full account number/);
      const id = await mk(c, user.meron, { amounts: [5], dues: ["2027-12-31"] }); await actAs(c, user.meron); await fn(c, "wf_submit", id); await step(c, user.dawit, "wf_verify", id);   // the seed's details have no number
    });
  });
});

describe("11. a correction of a one-time entry belongs to its own request", () => {
  it("cannot be put on another request, also by the one who entered it, so the request it corrects is never blocked by it", async () => {
    await tx(async (c) => {
      const INS = "INSERT INTO payment_requests (debtor_company_id, payee_type, one_time_payee_id, debit_account_id, created_by, total_amount, payment_method, destination_type) VALUES ($1,'ONE_TIME',$2,$3,$4,1,'TRANSFER','BANK_ACCOUNT') RETURNING id";
      const id = await request(c, "ONE_TIME", "RESERVED"), x = await correct(c, id, { bank: "Dashen", number: "999988887777" }, user.lidya); await actAs(c, user.lidya);
      expect(await fails(c, INS, [ASKU, x, AWASH, user.lidya])).toMatch(/belongs to the request/);
      const own = (await rows(c, "SELECT one_time_payee_create($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) AS id", [ASKU, ...args({ bank: "CBE", number: "100099998888" })]))[0].id, d = (await rows(c, INS, [ASKU, own, AWASH, user.lidya]))[0].id;
      expect(await fails(c, "UPDATE payment_requests SET one_time_payee_id = $2 WHERE id = $1", [d, x])).toMatch(/belongs to the request/);
      await change(c, id, x); expect((await st(c, id)).d).toBe(x);
    });
  });
});

describe("12. a held payment is marked where payments are listed", () => {
  it("in the request list, and where a balance check is recorded; not for a group reporter", async () => {
    await tx(async (c) => {
      const id = await request(c, "SUPPLIER", "AUTHENTICATED"), d = await renew(c, "SUPPLIER", id), out = await request(c, "SUPPLIER", "AUTHENTICATED", d), d2 = await renew(c, "SUPPLIER", id); await change(c, id, d2);
      const plain = await request(c, "SUPPLIER", "AUTHENTICATED", sCode), list = async (who: string) => { await actAs(c, who); const l = await listRequests(txq(c), parseRequestFilters({}), null) as any[]; return [id, plain].map((x) => l.find((r) => r.id === x)?.held ?? null); };
      expect(await list(user.meron)).toEqual([true, false]); expect(await list(user.selam)).toEqual([null, null]);
      await actAs(c, user.meron); const p = (await accountDetail(txq(c), AWASH))!.payments as any[]; expect([id, out, plain].map((x) => p.find((r) => r.id === x).stopped)).toEqual(["HELD", "OUTDATED", null]);
      // Decision of 25 November 2026: they do not start ticked, because a tick would keep where they go for good. One that was ticked before stays as it is.
      expect([id, out, plain].map((x) => startsTicked(p.find((r) => r.id === x)))).toEqual([false, false, startsTicked({ ...p.find((r) => r.id === plain), stopped: null })]); expect(startsTicked({ default_processed: true, tick_undone: false, stopped: "HELD" })).toBe(false); expect(startsTicked({ default_processed: true, tick_undone: false, stopped: null })).toBe(true);
      await actAs(c, user.selam); const q = (await accountDetail(txq(c), AWASH))?.payments as any[] | undefined; expect((q ?? []).every((r) => r.stopped === null)).toBe(true);
    });
    for (const p of ["src/app/requests/page.tsx", "src/components/treasury/balance-check-form.tsx"]) expect(readFileSync(join(__dirname, "..", p), "utf8")).toMatch(/r\.held|p\.stopped|stopped/);
  });
});

describe("13. who entered a version, and when", () => {
  it("for suppliers and people, to those who may see them; a person of another company is not named to those who may not see them", async () => {
    await tx(async (c) => {
      const d = await addS(c, supplier, "800011112222", user.lidya), p = await addP(c, "800033334444", user.lidya); await actAs(c, user.dawit);
      const s = (await supplierList(txq(c), null)).find((x: any) => x.id === supplier)!.versions.find((v: any) => v.id === d) as any, q = (await personList(txq(c), null)).find((x: any) => x.id === person)!.versions.find((v: any) => v.id === p) as any;
      for (const v of [s, q]) { expect(v.entered_by).toMatch(/Lidya/); expect(v.created_at).toBeInstanceOf(Date); }
      const html = renderToStaticMarkup(createElement(VersionList, { versions: [{ ...s, label: "x" }], userId: user.dawit })); expect(html).toMatch(/Entered by .*Lidya/);
      expect(renderToStaticMarkup(createElement(VersionList, { versions: [{ ...s, label: "x", entered_by: null }], userId: user.dawit }))).toMatch(/Entered by someone at another company/);
    });
    await as(user.nardos, async (c) => { const v = (await supplierList(txq(c), null)).find((x: any) => x.id === supplier)?.versions[0] as any; expect(v.entered_by).toBeNull(); });   // Berbero's Accountant sees the supplier, not ASKU's people
  });
});

describe("16. the queries of an approvals row have an index", () => {
  it("by supplier, for paid requests and for status events", async () => {
    const d = (await rows(owner, "SELECT indexdef FROM pg_indexes WHERE tablename IN ('payment_requests','supplier_bank_detail_status_events')")).map((r) => r.indexdef).join("\n");
    expect(d).toMatch(/payment_requests USING btree \(supplier_id, debtor_company_id\) WHERE \(workflow_state = 'PAID'/); expect(d).toMatch(/supplier_bank_detail_status_events USING btree \(supplier_id, occurred_at\)/);
  });
});
