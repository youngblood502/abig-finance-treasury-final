import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";
import { actAs, ASKU, AWASH, BD_ADDIS, BD_HAWASSA, enterFigure, fails, fn, integritySql, mk, rows, S_ADDIS, S_HAWASSA, setupDb, user } from "./helpers";
import { protectAccountNumber } from "../src/lib/account-numbers";
import { protectIdNumber } from "../src/lib/payees";

// How existing data moves to the destination model (03 sections 1-5): what the five migrations fill in, what they leave exactly as it was, what they list for a person,
// and when they stop. The data is made with the functions of the schema before them.
const DB = "abig_test_destinations_migration", FIRST = "20261125000000_destination_structure";
const NAMES = [FIRST, "20261125000100_destination_routes", "20261125000200_current_destinations", "20261125000300_identifier_visibility", "20261125000400_one_time_destinations"];
const sqlOf = (m: string) => readFileSync(join(__dirname, "../prisma/migrations", m, "migration.sql"), "utf8");
vi.setConfig({ testTimeout: 60_000 });
let owner: Client; let as: Awaited<ReturnType<typeof setupDb>>["as"]; let migrateRest: () => Promise<void>;
let wallet: string, cash: string;
const id: Record<string, string> = {};
const enc = (n: string) => protectAccountNumber(n);
const supplierOf = async (name: string) => { await actAs(owner, user.meron); const s = (await rows(owner, "INSERT INTO suppliers (legal_name, created_by) VALUES ($1,$2) RETURNING id", [name, user.meron]))[0].id as string; await owner.query("INSERT INTO company_suppliers (company_id, supplier_id, created_by) VALUES ($1,$2,$3)", [ASKU, s, user.meron]); return s; };
const version = async (s: string, number: string, status: "PENDING" | "VERIFIED" | "REJECTED" = "PENDING") => {
  await actAs(owner, user.meron); const n = enc(number), d = await fn(owner, "supplier_bank_detail_add", s, "Awash", n.last4, n.enc) as string;
  if (status !== "PENDING") { await actAs(owner, user.dawit); await owner.query("UPDATE supplier_bank_details SET status = $2, rejection_reason = $3 WHERE id = $1", [d, status, status === "REJECTED" ? "Wrong name" : null]); }
  return d;
};
const oneTime = async (method: string, account: string, phone: string | null, number: string | null) => {
  await actAs(owner, user.meron); const n = number ? enc(number) : null, p = await fn(owner, "one_time_payee_create", ASKU, "Abebe Once", phone, number ? "CBE" : null, n?.last4 ?? null, n?.enc ?? null);
  const r = (await rows(owner, "INSERT INTO payment_requests (debtor_company_id, payee_type, one_time_payee_id, debit_account_id, created_by, total_amount, payment_method) VALUES ($1,'ONE_TIME',$2,$3,$4,50,$5::payment_method) RETURNING id", [ASKU, p, account, user.meron, method]))[0].id as string;
  await owner.query("INSERT INTO payment_installments (request_id, seq, due_date, amount) VALUES ($1,1,'2027-12-01',50)", [r]); return r;
};
const go = async (r: string, upTo: "RESERVED" | "VERIFIED" | "AUTHENTICATED") => { await actAs(owner, user.meron); let v = await fn(owner, "wf_submit", r); if (upTo === "RESERVED") return r; await actAs(owner, user.dawit); v = await fn(owner, "wf_verify", r, v); if (upTo === "VERIFIED") return r; await actAs(owner, user.kebede); await fn(owner, "wf_authorize", r, v); return r; };
const sRequest = async (s: string, d: string | null, o: { method?: string; account?: string } = {}) => { await actAs(owner, user.meron); return mkOld(s, d, o); };
/** The seed helper of today writes the method with the row; on the old schema the same columns exist. */
const mkOld = async (s: string, d: string | null, o: { method?: string; account?: string }) => {
  const r = (await rows(owner, "INSERT INTO payment_requests (debtor_company_id, supplier_id, supplier_bank_detail_id, debit_account_id, created_by, total_amount, payment_method) VALUES ($1,$2,$3,$4,$5,100,$6::payment_method) RETURNING id", [ASKU, s, d, o.account ?? AWASH, user.meron, o.method ?? "TRANSFER"]))[0].id as string;
  await owner.query("INSERT INTO payment_installments (request_id, seq, due_date, amount) VALUES ($1,1,'2027-12-01',100)", [r]); return r;
};
const pRequest = async (p: string, d: string | null, method: string, account: string) => { await actAs(owner, user.meron);
  const r = (await rows(owner, "INSERT INTO payment_requests (debtor_company_id, payee_type, person_payee_id, person_payment_detail_id, debit_account_id, created_by, total_amount, payment_method) VALUES ($1,'PERSON',$2,$3,$4,$5,70,$6::payment_method) RETURNING id", [ASKU, p, d, account, user.meron, method]))[0].id as string;
  await owner.query("INSERT INTO payment_installments (request_id, seq, due_date, amount) VALUES ($1,1,'2027-12-01',70)", [r]); return r; };
const NEW_COLUMNS: Record<string, string[]> = { payment_requests: ["destination_type", "destination_confirmed_against", "first_sent_at", "first_sent_stopped", "destination_set_by"], recurring_payment_templates: ["destination_type", "destination_set_by"], supplier_bank_details: ["kind", "telebirr_short_code", "telebirr_mobile", "branch_name_en", "branch_name_am", "is_current", "replaces_id"],
  person_payment_details: ["telebirr_short_code", "branch_name_en", "branch_name_am", "is_current", "replaces_id"], company_bank_accounts: ["wallet_short_code", "branch_name_en", "branch_name_am"], banks: ["name_am"], one_time_payees: ["payee_class", "telebirr_mobile", "telebirr_short_code", "branch_name_en", "branch_name_am", "replaces_id", "replaced_reason", "derived_from"] };
/** Every row of every table, without the columns these migrations add. */
const everything = async () => {
  const out: Record<string, string> = {};
  for (const t of (await rows(owner, "SELECT c.relname AS t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY 1")).map((r) => r.t as string))
    out[t] = JSON.stringify((await rows(owner, `SELECT (to_jsonb(x) - $1::text[]) AS j FROM "${t}" x ORDER BY (to_jsonb(x) - $1::text[])::text`, [NEW_COLUMNS[t] ?? []])).map((r) => r.j));
  return out;
};
let before: Record<string, string>, gate = "";

beforeAll(async () => {
  // The five destination migrations only: the letters migration (20261126000000) adds company columns.
  const d = await setupDb(DB, { before: FIRST, until: "20261126000000_transfer_letters" }); owner = d.owner; as = d.as; migrateRest = d.migrateRest;
  await owner.query("BEGIN");
  await actAs(owner, user.kebede); wallet = await fn(owner, "register_wallet_account", ASKU, "ASKU Telebirr", "0911 000 111", 0) as string; cash = await fn(owner, "register_cash_account", ASKU, "ASKU petty cash", 0) as string;
  await actAs(owner, user.meron); for (const a of [wallet, cash]) await owner.query("SELECT record_opening_balance($1,100000,'{}')", [a]);
  // Suppliers: replaced then verified; verified then pending; verified then rejected; verified and deactivated; verified, with a deactivated pending one; never verified (Addis).
  id.sReplaced = await supplierOf("Replaced PLC"); id.r1 = await version(id.sReplaced, "100000000001", "VERIFIED"); id.rReqOld = await go(await sRequest(id.sReplaced, id.r1), "AUTHENTICATED"); id.r2 = await version(id.sReplaced, "100000000002", "VERIFIED");
  id.sPending = await supplierOf("Pending PLC"); id.p1 = await version(id.sPending, "200000000001", "VERIFIED"); id.p2 = await version(id.sPending, "200000000002");
  id.sRejected = await supplierOf("Rejected PLC"); id.j1 = await version(id.sRejected, "300000000001", "VERIFIED"); id.j2 = await version(id.sRejected, "300000000002", "REJECTED");
  id.sOff = await supplierOf("Deactivated PLC"); id.o1 = await version(id.sOff, "400000000001", "VERIFIED"); id.offReq = await go(await sRequest(id.sOff, id.o1), "AUTHENTICATED"); await actAs(owner, user.dawit); await fn(owner, "supplier_bank_detail_deactivate", id.o1, "Closed by the bank");
  id.sHalf = await supplierOf("Half PLC"); id.h1 = await version(id.sHalf, "500000000001", "VERIFIED"); id.h2 = await version(id.sHalf, "500000000002"); await actAs(owner, user.dawit); await fn(owner, "supplier_bank_detail_deactivate", id.h2, "A mistake");
  // Replaced, and what replaced it deactivated: the replaced one does not come back.
  id.sRetired = await supplierOf("Retired PLC"); id.q1 = await version(id.sRetired, "700000000001", "VERIFIED"); id.q2 = await version(id.sRetired, "700000000002", "VERIFIED"); await actAs(owner, user.dawit); await fn(owner, "supplier_bank_detail_deactivate", id.q2, "Closed by the bank");
  // A person with a replaced bank detail, a newer pending one, and a verified mobile.
  await actAs(owner, user.meron); const idn = protectIdNumber("AB-1234567", ASKU); id.person = (await rows(owner, "SELECT person_payee_create($1,'Almaz Test','0911000333',$2,$3,$4,'TRANSFER') AS id", [ASKU, idn.enc, idn.last4, idn.hash]))[0].id;
  const det = async (kind: string, a: unknown[]) => { await actAs(owner, user.meron); return fn(owner, "person_detail_add", id.person, kind, ...a) as Promise<string>; }, ok = async (d2: string) => { await actAs(owner, user.dawit); await fn(owner, "person_detail_decide", d2, true, null); };
  id.b1 = await det("BANK", ["CBE", "1111", null]); await ok(id.b1); id.b2 = await det("BANK", ["CBE", "2222", null]); await ok(id.b2); id.b3 = await det("BANK", ["CBE", "3333", null]); id.t1 = await det("TELEBIRR", [null, null, "0911 000 444"]); await ok(id.t1);
  // Requests of each kind and state.
  id.sDraft = await sRequest(id.sPending, id.p1); id.sEmpty = await sRequest(id.sPending, null); id.sReserved = await go(await sRequest(id.sPending, id.p1), "RESERVED"); id.sTele = await go(await sRequest(id.sHalf, id.h1, { method: "TELEBIRR", account: wallet }), "VERIFIED"); id.sCash = await go(await sRequest(id.sHalf, null, { method: "CASH", account: cash }), "AUTHENTICATED"); id.sCheque = await go(await sRequest(id.sHalf, null, { method: "CHEQUE" }), "RESERVED");
  id.paid = await go(await sRequest(id.sHalf, id.h1), "AUTHENTICATED"); await owner.query("SELECT wf_mark_paid($1,$2)", [id.paid, user.admin]);
  id.cancelled = await sRequest(id.sHalf, null); await actAs(owner, user.meron); await fn(owner, "wf_cancel", id.cancelled, (await rows(owner, "SELECT version v FROM payment_requests WHERE id=$1", [id.cancelled]))[0].v, "Not needed");
  id.rejected = await go(await sRequest(id.sHalf, id.h1), "VERIFIED"); await actAs(owner, user.kebede); await fn(owner, "wf_reject", id.rejected, (await rows(owner, "SELECT version v FROM payment_requests WHERE id=$1", [id.rejected]))[0].v, "Wrong");
  id.scheduled = await sRequest(id.sHalf, id.h1); await actAs(owner, user.meron); await owner.query("SELECT wf_schedule($1, addis_day(treasury_now()) + 5)", [id.scheduled]);
  id.pBank = await go(await pRequest(id.person, id.b2, "TRANSFER", AWASH), "AUTHENTICATED"); id.pTele = await go(await pRequest(id.person, id.t1, "TELEBIRR", wallet), "RESERVED"); id.pEmpty = await pRequest(id.person, null, "TELEBIRR", wallet);
  id.oBank = await go(await oneTime("TRANSFER", AWASH, null, "600000000001"), "RESERVED"); id.oTele = await go(await oneTime("TELEBIRR", wallet, "0912 345 678", null), "RESERVED"); id.oLandline = await oneTime("TELEBIRR", wallet, "011 551 2345", null); id.oCash = await oneTime("CASH", cash, null, null);
  // A held authorized payment, and a recurring payment to each kind of payee.
  id.held = await go(await sRequest(id.sReplaced, id.r2), "AUTHENTICATED"); await actAs(owner, user.meron); const n3 = enc("100000000003"); id.r3 = await fn(owner, "supplier_bank_detail_add", id.sReplaced, "Awash", n3.last4, n3.enc) as string; await actAs(owner, user.dawit); await fn(owner, "supplier_bank_detail_deactivate", id.r2, "Closed");
  await owner.query("UPDATE supplier_bank_details SET status = 'VERIFIED' WHERE id = $1", [id.r3]); await actAs(owner, user.dawit); await fn(owner, "wf_replace_destination", id.held, (await rows(owner, "SELECT version v FROM payment_requests WHERE id=$1", [id.held]))[0].v, id.r3, "New account");
  const save = async (type: string, payee: string, m: string, a: string) => { await actAs(owner, user.meron); return (await rows(owner, "SELECT recurring_template_save(NULL,$1,'Rent',$2,$3,$4,$5,100,false,'MONTHLY',addis_day(treasury_now()) + 1,NULL,0,'NORMAL',NULL) id", [ASKU, type, payee, a, m]))[0].id as string; };
  id.tS = await save("SUPPLIER", id.sHalf, "TRANSFER", AWASH); id.tST = await save("SUPPLIER", id.sHalf, "TELEBIRR", wallet); id.tP = await save("PERSON", id.person, "TELEBIRR", wallet); id.tC = await save("SUPPLIER", id.sHalf, "CASH", cash);
  // Sent once and corrected since: the record removed, the tick undone; and one still recorded. A template that somebody else changed.
  const back = async (k: string) => (id[k] = await go(await sRequest(id.sHalf, id.h1), "AUTHENTICATED")); await back("sentRemoved"); await back("sentKept"); await back("neverSent"); await actAs(owner, user.meron);
  await fn(owner, "record_execution", id.sentRemoved, null, "FT-OLD"); await fn(owner, "record_execution", id.sentRemoved, null, null); await fn(owner, "record_execution", id.sentKept, null, "FT-KEPT");
  await back("tickUndone"); await actAs(owner, user.meron); await enterFigure(owner, AWASH, 1000000, [id.tickUndone]); await owner.query("SELECT undo_processed_tick($1,'Reversed')", [id.tickUndone]);
  await actAs(owner, user.yared); await owner.query("SELECT recurring_template_save($1,$2,'Rent','SUPPLIER',$3,$4,'TRANSFER',100,false,'MONTHLY',addis_day(treasury_now()) + 1,NULL,0,'NORMAL',NULL)", [id.tS, ASKU, id.sHalf, AWASH]);
  await owner.query("COMMIT");
  // The release gate (DM13; destination-corrections.test.ts): it stops here, over the pending and the rejected ones. They are verified, or replaced by verified ones, in the application before.
  await owner.query("BEGIN"); gate = await owner.query(sqlOf(FIRST)).then(() => "ran", (e) => String(e.message)); await owner.query("ROLLBACK");
  await owner.query("BEGIN"); const verify = async (d2: string) => { await actAs(owner, user.dawit); await owner.query("UPDATE supplier_bank_details SET status = 'VERIFIED' WHERE id = $1", [d2]); };
  await verify(id.p2); await verify(BD_ADDIS); id.j3 = await version(id.sRejected, "300000000003", "VERIFIED"); await ok(id.b3); await owner.query("COMMIT");
  before = await everything();
});
afterAll(async () => { await owner?.end(); });

describe("stopping before anything is changed", () => {
  it("over details that were never verified or were rejected and would become current (DM13)", () => { expect(gate).toMatch(/^4 version\(s\) of payment details that were never verified or were rejected would become current/); });   // Pending, Rejected, the person's bank account, Addis
  const stops = async (names: string[], why: RegExp, prepare?: () => Promise<unknown>) => {
    await owner.query("BEGIN");
    try { if (prepare) await prepare(); for (const n of names.slice(0, -1)) await owner.query(sqlOf(n)); await owner.query("SAVEPOINT s"); expect(await owner.query(sqlOf(names[names.length - 1])).then(() => "ran", (e) => String(e.message))).toMatch(why); } finally { await owner.query("ROLLBACK"); }
  };
  const raw = async (sql: string, p: unknown[]) => { await owner.query("ALTER TABLE payment_requests DISABLE TRIGGER USER"); await owner.query(sql, p); await owner.query("ALTER TABLE payment_requests ENABLE TRIGGER USER"); };
  it("out of order, or twice", async () => {
    for (const [i, why] of [[1, /20261125000000_destination_structure has not been applied/], [2, /20261125000100_destination_routes has not been applied/], [3, /20261125000200_current_destinations has not been applied/], [4, /20261125000300_identifier_visibility has not been applied/]] as const) await stops([NAMES[i]], why);
    await stops([NAMES[0], NAMES[0]], /already there/); await stops([NAMES[0], NAMES[1], NAMES[1]], /already there/); await stops([...NAMES.slice(0, 3), NAMES[2]], /already there/); await stops([...NAMES.slice(0, 4), NAMES[3]], /already there/); await stops([...NAMES, NAMES[4]], /already there/);
  });
  it("over a submitted request whose destination cannot be read from what it points to: never guessed", async () => {
    await stops([NAMES[0]], /1 submitted request\(s\) have a destination that cannot be read/, () => raw("UPDATE payment_requests SET workflow_state = 'SCHEDULED', scheduled_for = now()::date WHERE id = $1", [id.oLandline]));
    await stops([NAMES[0]], /cannot be read/, () => raw("UPDATE payment_requests SET workflow_state = 'SCHEDULED', scheduled_for = now()::date WHERE id = $1", [id.pEmpty]));
    await stops([NAMES[0]], /1 bank transfer\(s\) point to a Telebirr mobile/, () => raw("UPDATE payment_requests SET payment_method = 'TRANSFER' WHERE id = $1 AND workflow_state = 'DRAFT'", [id.pEmpty]).then(() => raw("UPDATE payment_requests SET person_payment_detail_id = $2 WHERE id = $1", [id.pEmpty, id.t1])));
  });
  it("a failure in the middle of one leaves nothing of it, and it can be run afterwards", async () => {
    for (const i of [0, 1, 2, 3, 4]) {
      await owner.query("BEGIN");
      try {
        for (const n of NAMES.slice(0, i)) await owner.query(sqlOf(n));
        const shape = async () => JSON.stringify([await rows(owner, "SELECT count(*) n FROM pg_proc WHERE pronamespace = 'public'::regnamespace"), await rows(owner, "SELECT table_name, column_name, is_nullable FROM information_schema.columns WHERE table_schema = 'public' ORDER BY 1,2"), await rows(owner, "SELECT conname FROM pg_constraint ORDER BY 1"), await rows(owner, "SELECT tgname, tgenabled FROM pg_trigger WHERE NOT tgisinternal ORDER BY 1,2"), await rows(owner, "SELECT policyname FROM pg_policies ORDER BY 1")]), was = await shape();
        await owner.query("SAVEPOINT s"); expect(await owner.query(sqlOf(NAMES[i]) + "\nSELECT 1/0;").then(() => "ran", (e) => String(e.message))).toMatch(/division by zero/); await owner.query("ROLLBACK TO s"); expect(await shape()).toBe(was);
        await owner.query(sqlOf(NAMES[i]));
      } finally { await owner.query("ROLLBACK"); }
    }
    expect(await everything()).toEqual(before);
  });
});

describe("after the five migrations", () => {
  beforeAll(async () => { await owner.query("BEGIN"); try { await migrateRest(); await owner.query("COMMIT"); } catch (e) { await owner.query("ROLLBACK"); throw e; } });
  it("no value that was there has changed: requests with their versions and dates, approvals, balances, history, audit, details with their status", async () => {
    const after = await everything(); for (const t of Object.keys(before)) expect({ t, same: after[t] === before[t] }).toEqual({ t, same: true }); expect(Object.keys(after).filter((t) => t !== "recurring_destination_history").sort()).toEqual(Object.keys(before).sort());   // the one new table: who set a recurring payment's destination
    expect((await rows(owner, "SELECT count(*)::int n FROM pg_trigger WHERE tgenabled = 'D' AND NOT tgisinternal"))[0].n).toBe(0);
  });
  it("each request has the kind its details have (03 section 1); where they have none, none", async () => {
    const t = async (k: string) => (await rows(owner, "SELECT destination_type::text t FROM payment_requests WHERE id = $1", [id[k]]))[0].t;
    for (const [k, want] of Object.entries({ sDraft: "BANK_ACCOUNT", sEmpty: "BANK_ACCOUNT", sReserved: "BANK_ACCOUNT", sTele: "BANK_ACCOUNT", sCash: null, sCheque: null, paid: "BANK_ACCOUNT", cancelled: "BANK_ACCOUNT", rejected: "BANK_ACCOUNT", scheduled: "BANK_ACCOUNT", held: "BANK_ACCOUNT", pBank: "BANK_ACCOUNT", pTele: "TELEBIRR_MOBILE", pEmpty: null, oBank: "BANK_ACCOUNT", oTele: "TELEBIRR_MOBILE", oLandline: null, oCash: null })) expect({ k, t: await t(k) }).toEqual({ k, t: want });
    expect((await rows(owner, "SELECT id, destination_type::text t FROM recurring_payment_templates")).sort((a, b) => a.id.localeCompare(b.id))).toEqual([{ id: id.tS, t: "BANK_ACCOUNT" }, { id: id.tST, t: "BANK_ACCOUNT" }, { id: id.tP, t: "TELEBIRR_MOBILE" }, { id: id.tC, t: null }].sort((a, b) => a.id.localeCompare(b.id)));
  });
  it("the current version of each payee and kind (03 section 4): the newest that is active and was not replaced; after the release gate, a verified one", async () => {
    const cur = async (s: string) => (await rows(owner, "SELECT id FROM supplier_bank_details WHERE supplier_id = $1 AND is_current", [s])).map((r) => r.id);
    expect([await cur(id.sReplaced), await cur(id.sPending), await cur(id.sRejected), await cur(id.sOff), await cur(id.sHalf), await cur(S_HAWASSA), await cur(id.sRetired)]).toEqual([[id.r3], [id.p2], [id.j3], [], [id.h1], [BD_HAWASSA], []]);
    expect((await rows(owner, "SELECT status FROM supplier_bank_details WHERE id = ANY($1) ORDER BY version", [[id.j1, id.j2, id.j3]])).map((r) => r.status)).toEqual(["SUPERSEDED", "REJECTED", "VERIFIED"]);   // the rejected one stays rejected, and is not current
    expect((await rows(owner, "SELECT DISTINCT status FROM supplier_bank_details WHERE is_current UNION SELECT DISTINCT status FROM person_payment_details WHERE is_current")).map((r) => r.status)).toEqual(["VERIFIED"]);
    expect((await rows(owner, "SELECT id FROM person_payment_details WHERE person_id = $1 AND is_current ORDER BY kind", [id.person])).map((r) => r.id)).toEqual([id.b3, id.t1]);
    await as(user.meron, async (c) => { expect((await rows(c, "SELECT status, is_current FROM supplier_bank_details WHERE supplier_id = $1", [S_ADDIS]))).toEqual([{ status: "VERIFIED", is_current: true }]); });
  });
  it("what was ever sent is known, also when its record was removed or its tick undone (DM11); who set a recurring payment's destination too (DM12)", async () => {
    const at = async (k: string) => (await rows(owner, "SELECT first_sent_at IS NOT NULL AS s FROM payment_requests WHERE id = $1", [id[k]]))[0].s;
    expect(Object.fromEntries(await Promise.all(["sentRemoved", "sentKept", "tickUndone", "paid", "sCash", "neverSent", "held", "sReserved"].map(async (k) => [k, await at(k)])))).toEqual({ sentRemoved: true, sentKept: true, tickUndone: true, paid: true, sCash: true, neverSent: false, held: false, sReserved: false });
    expect((await rows(owner, "SELECT id, destination_set_by = $1 AS yared FROM recurring_payment_templates WHERE id = ANY($2)", [user.yared, [id.tS, id.tP]])).sort((a, b) => Number(b.yared) - Number(a.yared))).toEqual([{ id: id.tS, yared: true }, { id: id.tP, yared: false }]);
    await owner.query("BEGIN"); try { const n = enc("500000000009"); await actAs(owner, user.meron); const d = await fn(owner, "supplier_bank_detail_add", id.sHalf, "Awash", n.last4, n.enc) as string;
      for (const [k, why] of [["sentRemoved", /recorded or ticked as sent before/], ["tickUndone", /recorded or ticked as sent before/], ["sentKept", /already sent/]] as const) { const v = (await rows(owner, "SELECT version v FROM payment_requests WHERE id = $1", [id[k]]))[0].v; await actAs(owner, user.meron); expect(await fails(owner, "SELECT wf_change_destination($1,$2,$3,'New one')", [id[k], v, d])).toMatch(why); }
    } finally { await owner.query("ROLLBACK"); }
  });
  it("what a person has to look at is listed, with no number; and the integrity checks find nothing else", async () => {
    const list = (await owner.query(readFileSync(join(__dirname, "../ops/destination-review.sql"), "utf8").replace(/^\\set.*$/m, ""))).rows as { list: string; record: string; what: string }[];
    const of = (l: string) => list.filter((x) => x.list === l).map((x) => x.record).sort();
    expect(of("request without a destination")).toEqual([id.oLandline, id.pEmpty].sort());
    expect(list.filter((x) => /^current details that were/.test(x.list))).toEqual([]);   // the gate
    expect(of("payee without current details")).toEqual([id.sOff, id.sRetired].sort()); expect(of("recurring payment without usable details")).toEqual([]);
    expect(of("open request with details no longer current")).toEqual([id.sReserved, id.pBank, id.rReqOld].sort()); expect(of("open request with deactivated details")).toEqual([id.offReq]);
    expect(JSON.stringify(list)).not.toMatch(/[1-7]00000000\d{3}|v1:/);
    expect((await owner.query(integritySql())).rows.filter((r) => Number(r.violations) > 0).map((r) => r.name)).toEqual(["paid payment without a matched line in a locked week"]);   // wf_mark_paid was called directly here
  });
  it("what was under way goes on by the new rules: the held payment, a confirmed one, a changed one, and those that needed nothing", async () => {
    await owner.query("BEGIN");
    try {
      const v = async (k: string) => (await rows(owner, "SELECT version v FROM payment_requests WHERE id = $1", [id[k]]))[0].v, act = async (who: string, f: string, k: string, ...a: unknown[]) => { const n = await v(k); await actAs(owner, who); return fn(owner, f, id[k], n, ...a); };
      await act(user.yared, "wf_reverify_destination", "held"); await act(user.kebede, "wf_reauthorize_destination", "held"); await actAs(owner, user.meron); await fn(owner, "record_execution", id.held, null, "FT-1");
      await actAs(owner, user.meron); expect(await fails(owner, "SELECT record_execution($1,NULL,'FT')", [id.pBank])).toMatch(/no longer the payee's current ones/);
      await act(user.dawit, "wf_confirm_destination", "pBank"); await act(user.kebede, "wf_reauthorize_destination", "pBank"); await actAs(owner, user.meron); await fn(owner, "record_execution", id.pBank, null, "FT-2");
      await act(user.meron, "wf_change_destination", "sReserved", id.p2, "The current one"); await act(user.dawit, "wf_verify", "sReserved"); await act(user.kebede, "wf_authorize", "sReserved");
      await act(user.kebede, "wf_authorize", "sTele"); await act(user.dawit, "wf_verify", "pTele"); await act(user.dawit, "wf_verify", "oTele"); await act(user.dawit, "wf_verify", "oBank");
    } finally { await owner.query("ROLLBACK"); }
  });
  it("the previous application on this schema: what is no longer allowed fails and changes nothing; what is allowed works", async () => {
    await as(user.dawit, async (c) => {
      expect(await fails(c, "UPDATE supplier_bank_details SET status = 'VERIFIED' WHERE id = $1", [id.p2])).toMatch(/permission denied/);
      expect(await fails(c, "SELECT person_detail_decide($1,true,NULL)", [id.b3])).toMatch(/does not exist/); expect(await fails(c, "SELECT wf_replace_destination($1,1,$2,'reason')", [id.held, id.r3])).toMatch(/does not exist/);
    });
    await as(user.meron, async (c) => {
      expect(await fails(c, "SELECT recurring_template_save(NULL,$1,'X','SUPPLIER',$2,$3,'TRANSFER',100,false,'MONTHLY',now()::date,NULL,0,'NORMAL',NULL)", [ASKU, id.sHalf, AWASH])).toMatch(/does not exist/);
      const n = enc("700000000001"), d = await fn(c, "supplier_bank_detail_add", id.sHalf, "Awash", n.last4, n.enc); expect((await rows(c, "SELECT is_current FROM supplier_bank_details WHERE id = $1", [d]))[0].is_current).toBe(true);
      // Its own query for a supplier's details ("the VERIFIED row") finds no new ones, so it saves a draft without any, which cannot be submitted.
      expect(await rows(c, "SELECT id FROM supplier_bank_details WHERE id = $1 AND status = 'VERIFIED'", [d])).toEqual([]);
      const r = await mk(c, user.meron, { supplier: id.sHalf, bank: d as string, amounts: [10] }); await c.query("UPDATE payment_requests SET supplier_bank_detail_id = NULL WHERE id = $1", [r]); expect(await fails(c, "SELECT wf_submit($1)", [r])).toMatch(/payment details are required/);
    });
  });
});
