import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import { actAs, ASKU, authorized, AWASH, BERBERO, enterFigure, fails, fn, mk, rows, setupDb, user } from "./helpers";
import { byDay, centerFilters, centerQuery, DAY_GROUP_LABEL, loadBell, loadCenter } from "../src/lib/notifications";
import { notificationTitle } from "../src/lib/notification-text";
import { paymentRows, reportFilters } from "../src/lib/reports";
import { roleCannotHold } from "../src/lib/rbac";
import { requestActions } from "../src/lib/requests";

// Migration 20261213000000_notification_center_credit_requests: rejection at verification, reversal and returned-funds requests, the notification
// centre and the report figures. Rollback tests run on the owner connection; notification and concurrency tests commit, as the application does.
let owner: Client; let as: Awaited<ReturnType<typeof setupDb>>["as"]; let workerUrl: string; let appUrl: string;
beforeAll(async () => { const d = await setupDb("abig_test_notification_center"); owner = d.owner; as = d.as; workerUrl = d.workerUrl; appUrl = d.appUrl; });
afterAll(async () => { await owner?.end(); });

const q = (c: Client) => ({ q: async (s: string, p?: unknown[]) => (await c.query(s, p as unknown[])).rows });
async function tx<T>(f: (c: Client) => Promise<T>): Promise<T> { await owner.query("BEGIN"); try { return await f(owner); } finally { await owner.query("ROLLBACK"); } }
const committed = async <T,>(f: (c: Client) => Promise<T>) => { await owner.query("BEGIN"); try { const r = await f(owner); await owner.query("COMMIT"); return r; } catch (e) { await owner.query("ROLLBACK"); throw e; } };
const fanOut = async () => { const w = new Client({ connectionString: workerUrl }); await w.connect(); try { return Number((await w.query("SELECT fan_out_notifications(500) n")).rows[0].n); } finally { await w.end(); } };
const version = async (c: Client, id: string) => (await rows(c, "SELECT version FROM payment_requests WHERE id = $1", [id]))[0].version as number;
const stateOf = async (c: Client, id: string) => (await rows(c, "SELECT workflow_state::text s FROM payment_requests WHERE id = $1", [id]))[0].s as string;
const account = async (c: Client) => (await rows(c, "SELECT current_balance::numeric c, reserved_balance::numeric r FROM company_bank_accounts WHERE id = $1", [AWASH]))[0];
const inApp = async (id: string, type: string) => (await rows(owner, "SELECT u.email FROM user_notifications n JOIN users u ON u.id = n.user_id WHERE n.request_id = $1 AND n.event_type = $2 ORDER BY 1", [id, type])).map((r) => r.email.replace("@abig.test", ""));
const emailTo = async (id: string, type: string) => (await rows(owner, "SELECT u.email FROM notification_outbox o CROSS JOIN LATERAL outbox_recipients(o.id) x JOIN users u ON u.id = x.user_id WHERE o.request_id = $1 AND o.event_type = $2 ORDER BY 1", [id, type])).map((r) => r.email.replace("@abig.test", ""));
const ensureOpening = async (c: Client) => { if (!(await rows(c, "SELECT 1 FROM treasury_weeks WHERE account_id=$1 AND opening_entry_id IS NOT NULL", [AWASH])).length) { await actAs(c, user.meron); await enterFigure(c, AWASH, 1000000); } };
/** A 100 payment on Awash, authenticated (Meron creates, Dawit verifies, Kebede authenticates). */
const authenticated = async (c: Client, amount = 100) => { await ensureOpening(c); return (await authorized(c, { account: AWASH, amounts: [amount] })).id; };
/** The same, then matched and locked in the week's reconciliation: Paid. */
async function paid(c: Client, amount = 100) {
  const id = await authenticated(c, amount);
  await actAs(c, user.meron);
  const [d] = await rows(c, "SELECT addis_day(now())::text AS today, week_monday(addis_day(now())) AS monday, current_balance AS closing FROM company_bank_accounts WHERE id=$1", [AWASH]);
  const open = await rows(c, "SELECT id FROM treasury_weeks WHERE account_id = $1 AND week_start = $2 AND status = 'RECONCILING'", [AWASH, d.monday]);
  const week = open.length ? open[0].id : (await rows(c, "SELECT start_reconciliation($1,$2,$3,0) AS v", [AWASH, d.monday, d.closing]))[0].v;
  await c.query("SELECT match_payment($1,$2,$3,'On the statement')", [week, id, d.today]);
  await c.query("SELECT submit_reconciliation(id, revision) FROM treasury_weeks WHERE id=$1", [week]);
  await actAs(c, user.dawit);
  await c.query("SELECT lock_week(id, revision) FROM treasury_weeks WHERE id=$1", [week]);
  return { id, today: d.today as string };
}
const REQUEST = "SELECT request_payment_credit($1,(SELECT version FROM payment_requests WHERE id=$1),$2,$3,$4,$5,$6,$7) AS v";
const askReversal = (c: Client, id: string, amount: string | null = "100", reason = "Bank says the transfer never left") => c.query(REQUEST, [id, "DEBIT_REVERSAL", amount, null, null, reason, null]);
const askReturn = (c: Client, id: string, amount: string, ref: string, today: string, inBalance = false) => c.query(REQUEST, [id, "FUNDS_RETURNED", amount, today, ref, "Supplier sent money back", inBalance]);
const decide = (c: Client, credit: string, approve: boolean, reason: string | null = null) => c.query("SELECT decide_payment_credit($1,$2,$3) AS v", [credit, approve, reason]);
const pendingOf = async (c: Client, id: string) => (await rows(c, "SELECT id FROM payment_credit_requests WHERE request_id = $1 AND status = 'PENDING'", [id]))[0]?.id as string | undefined;

describe("rejection at verification", () => {
  it("a Finance Manager rejects a request waiting for verification: final, the reservation released, recorded and audited", async () => {
    await tx(async (c) => {
      await ensureOpening(c);
      await actAs(c, user.meron); const id = await mk(c, user.meron, { account: AWASH, amounts: [250] }); await fn(c, "wf_submit", id);
      const held = await account(c);
      await actAs(c, user.dawit);
      expect(await fails(c, "SELECT wf_reject($1,$2,$3)", [id, await version(c, id), "x"])).toMatch(/a reason is required/);
      await fn(c, "wf_reject", id, await version(c, id), "Duplicate of an earlier invoice");
      expect(await stateOf(c, id)).toBe("REJECTED");
      const after = await account(c);
      expect(Number(after.r)).toBe(Number(held.r) - 250);
      expect(Number(after.c)).toBe(Number(held.c));
      expect(await rows(c, "SELECT stage, action, actor_id, actor_role, reason FROM approval_events WHERE request_id = $1 AND action = 'REJECT'", [id]))
        .toEqual([{ stage: "VERIFICATION", action: "REJECT", actor_id: user.dawit, actor_role: "FINANCE_MANAGER", reason: "Duplicate of an earlier invoice" }]);
      expect(await rows(c, "SELECT actor_id, metadata->>'stage' AS stage FROM audit_events WHERE entity_id = $1 AND action = 'REQUEST_REJECT'", [id])).toEqual([{ actor_id: user.dawit, stage: "VERIFICATION" }]);
      const [o] = await rows(c, "SELECT payload FROM notification_outbox WHERE request_id = $1 AND event_type = 'REQUEST_REJECTED'", [id]);
      expect(o.payload).toMatchObject({ reason: "Duplicate of an earlier invoice", stage: "VERIFICATION", actor_id: user.dawit });
      // Final: it cannot be submitted, returned or rejected again.
      await actAs(c, user.meron);
      expect(await fails(c, "SELECT wf_submit($1)", [id])).toBeTruthy();
    });
  });
  it("keeps the separation of duties: not the creator, not an Owner at verification, not an Accountant; an Owner still rejects at authentication", async () => {
    await tx(async (c) => {
      await ensureOpening(c);
      await actAs(c, user.meron); const id = await mk(c, user.meron, { account: AWASH, amounts: [90] }); await fn(c, "wf_submit", id);
      expect(await fails(c, "SELECT wf_reject($1,$2,'Rejecting my own')", [id, await version(c, id)])).toMatch(/permission|creator/);
      await actAs(c, user.lidya);
      expect(await fails(c, "SELECT wf_reject($1,$2,'An Accountant')", [id, await version(c, id)])).toMatch(/payment_request:verify/);
      await actAs(c, user.kebede);
      expect(await fails(c, "SELECT wf_reject($1,$2,'An Owner too early')", [id, await version(c, id)])).toMatch(/payment_request:verify/);
      await actAs(c, user.hana);
      expect(await fails(c, "SELECT wf_reject($1,$2,'Another company')", [id, await version(c, id)])).toMatch(/not found|permission/);
      await actAs(c, user.dawit); await fn(c, "wf_verify", id, await version(c, id));
      await actAs(c, user.dawit);
      expect(await fails(c, "SELECT wf_reject($1,$2,'Verifier at authentication')", [id, await version(c, id)])).toMatch(/payment_request:authenticate/);
      await actAs(c, user.kebede); await fn(c, "wf_reject", id, await version(c, id), "Not approved by the board");
      expect(await stateOf(c, id)).toBe("REJECTED");
      expect((await rows(c, "SELECT stage FROM approval_events WHERE request_id = $1 AND action = 'REJECT'", [id]))[0].stage).toBe("AUTHORIZATION");
      // An authenticated (debited) payment can never be rejected.
      const done = await authenticated(c, 40);
      await actAs(c, user.dawit);
      expect(await fails(c, "SELECT wf_reject($1,$2,'Too late')", [done, await version(c, done)])).toMatch(/only a request waiting/);
    });
  });
  it("the screens offer Reject at both stages", () => {
    expect(requestActions("RESERVED", false, "VERIFICATION", false).reject).toBe(true);
    expect(requestActions("VERIFIED", false, "AUTHORIZATION", false).reject).toBe(true);
    expect(requestActions("RESERVED", true, null, true).reject).toBe(false);
  });
});

describe("reversal and returned-funds requests", () => {
  it("permissions: Accountants ask and never approve; Finance Managers and Owners approve; the database refuses an Accountant the approval", async () => {
    await tx(async (c) => {
      const held = async (perm: string) => (await rows(c, "SELECT r.code FROM roles r JOIN role_permissions rp ON rp.role_id = r.id JOIN permissions p ON p.id = rp.permission_id WHERE p.code = $1 ORDER BY 1", [perm])).map((r) => r.code);
      expect(await held("payment_credit:request")).toEqual(["ACCOUNTANT"]);
      expect(await held("payment_credit:approve")).toEqual(["FINANCE_MANAGER", "OWNER"]);
      expect(await fails(c, "INSERT INTO role_permissions (role_id, permission_id) SELECT r.id, p.id FROM roles r, permissions p WHERE r.code = 'ACCOUNTANT' AND p.code = 'payment_credit:approve'")).toMatch(/Accountants cannot approve/);
      expect(roleCannotHold("ACCOUNTANT", "payment_credit:approve")).toMatch(/Accountants cannot approve/);
      expect(roleCannotHold("ACCOUNTANT", "payment_credit:request")).toBeNull();
    });
  });

  it("an Accountant asks for a reversal: nothing moves; a Finance Manager approves: the debit is reversed once, with the full record", async () => {
    await tx(async (c) => {
      const id = await authenticated(c);
      const before = await account(c);
      await c.query("SET LOCAL ROLE abig_app");
      await actAs(c, user.lidya);   // an Accountant who did not create it
      expect(await fails(c, REQUEST, [id, "DEBIT_REVERSAL", "99", null, null, "Wrong amount", null])).toMatch(/Confirm the amount/);
      const credit = (await askReversal(c, id)).rows[0].v as string;
      await c.query("RESET ROLE");
      expect(await account(c)).toEqual(before);
      expect(await stateOf(c, id)).toBe("AUTHENTICATED");
      await c.query("SET LOCAL ROLE abig_app");
      expect(await fails(c, REQUEST, [id, "DEBIT_REVERSAL", "100", null, null, "Asking twice", null])).toMatch(/already waiting for approval/);
      // The requester cannot approve their own request.
      expect(await fails(c, "SELECT decide_payment_credit($1,true,null)", [credit])).toMatch(/approve permission|asked for this/);
      await actAs(c, user.dawit);
      const entry = (await decide(c, credit, true, "Confirmed with the bank")).rows[0].v;
      expect(entry).toBeTruthy();
      expect(await fails(c, "SELECT decide_payment_credit($1,true,null)", [credit])).toMatch(/already approved/);
      expect(await fails(c, "SELECT decide_payment_credit($1,false,'Changed my mind')", [credit])).toMatch(/already approved/);
      await c.query("RESET ROLE");
      expect(await stateOf(c, id)).toBe("REVERSED");
      expect(Number((await account(c)).c)).toBe(Number(before.c) + 100);
      const [qr] = await rows(c, "SELECT status, requested_by, requested_role, decided_by, decided_role, decision_reason, balance_entry_id FROM payment_credit_requests WHERE id = $1", [credit]);
      expect(qr).toEqual({ status: "APPROVED", requested_by: user.lidya, requested_role: "ACCOUNTANT", decided_by: user.dawit, decided_role: "FINANCE_MANAGER", decision_reason: "Confirmed with the bank", balance_entry_id: entry });
      expect(await rows(c, "SELECT count(*)::int n FROM bank_balance_history WHERE credit_request_id = $1", [id])).toEqual([{ n: 1 }]);
      expect((await rows(c, "SELECT action FROM approval_events WHERE request_id = $1 AND action IN ('CREDIT_REQUESTED','REVERSE_DEBIT') ORDER BY occurred_at", [id])).map((r) => r.action)).toEqual(["CREDIT_REQUESTED", "REVERSE_DEBIT"]);
      const audit = await rows(c, "SELECT action, actor_id, metadata FROM audit_events WHERE entity_id = $1 AND action IN ('CREDIT_REQUESTED','CREDIT_REQUEST_APPROVED','DEBIT_REVERSAL')", [id]);
      expect(audit.map((a) => `${a.action}:${a.actor_id}`).sort()).toEqual([`CREDIT_REQUESTED:${user.lidya}`, `CREDIT_REQUEST_APPROVED:${user.dawit}`, `DEBIT_REVERSAL:${user.dawit}`].sort());
      expect(audit.find((a) => a.action === "CREDIT_REQUEST_APPROVED")!.metadata).toMatchObject({ credit_request_id: credit, requested_by: user.lidya, requested_by_role: "ACCOUNTANT", decided_by: user.dawit, decided_by_role: "FINANCE_MANAGER",
        decision: "APPROVED", amount: 100, balance_entry_id: entry, posted: 100, original_amount: 100, previous_status: "AUTHENTICATED", new_status: "REVERSED" });
      // The decided request is never edited or removed.
      expect(await fails(c, "UPDATE payment_credit_requests SET reason = 'edited' WHERE id = $1", [credit])).toMatch(/decided once/);
      expect(await fails(c, "DELETE FROM payment_credit_requests WHERE id = $1", [credit])).toMatch(/never removed/);
    });
  });

  it("a person holding all three roles cannot approve what they asked for; an Owner can", async () => {
    await tx(async (c) => {
      const id = await authenticated(c);
      await c.query("SET LOCAL ROLE abig_app");
      await actAs(c, user.yared);
      const credit = (await askReversal(c, id)).rows[0].v as string;
      expect(await fails(c, "SELECT decide_payment_credit($1,true,null)", [credit])).toMatch(/You asked for this/);
      expect((await rows(c, "SELECT app_can_decide_credit($1) AS v", [credit]))[0].v).toBe(false);
      await actAs(c, user.kebede);
      expect((await rows(c, "SELECT app_can_decide_credit($1) AS v", [credit]))[0].v).toBe(true);
      await decide(c, credit, true);
      await c.query("RESET ROLE");
      expect(await stateOf(c, id)).toBe("REVERSED");
      // Self-reversal by the original authenticator directly is still allowed and recorded as such (20261211000200), untouched.
      const other = await authenticated(c, 30);
      await actAs(c, user.kebede);
      await c.query("SELECT wf_credit_payment($1,$2,'DEBIT_REVERSAL',30,null,null,'Authenticator reverses directly',false)", [other, await version(c, other)]);
      expect((await rows(c, "SELECT metadata->>'self_reversal' AS s FROM audit_events WHERE entity_id = $1 AND action = 'DEBIT_REVERSAL'", [other]))[0].s).toBe("true");
    });
  });

  it("rejecting needs a reason, moves nothing and tells the requester; others cannot ask or decide", async () => {
    await tx(async (c) => {
      const id = await authenticated(c);
      const before = await account(c);
      await c.query("SET LOCAL ROLE abig_app");
      for (const who of [user.dawit, user.kebede, user.hana, user.nardos, user.admin]) {
        await actAs(c, who);
        expect(await fails(c, REQUEST, [id, "DEBIT_REVERSAL", "100", null, null, "Not an Accountant of ASKU", null]), who).toMatch(/payment_credit:request/);
      }
      await actAs(c, user.meron);
      const credit = (await askReversal(c, id)).rows[0].v as string;
      for (const who of [user.hana, user.fikru]) { await actAs(c, who); expect(await fails(c, "SELECT decide_payment_credit($1,false,'Not my company')", [credit]), who).toMatch(/not found/); }
      await actAs(c, user.lidya);
      expect(await fails(c, "SELECT decide_payment_credit($1,false,'An Accountant')", [credit])).toMatch(/approve permission/);
      await actAs(c, user.dawit);
      expect(await fails(c, "SELECT decide_payment_credit($1,false,null)", [credit])).toMatch(/why the request is rejected/);
      expect(await fails(c, "SELECT decide_payment_credit($1,false,'no')", [credit])).toMatch(/why the request is rejected/);
      expect((await decide(c, credit, false, "The bank confirmed it was sent")).rows[0].v).toBeNull();
      await c.query("RESET ROLE");
      expect(await account(c)).toEqual(before);
      expect(await stateOf(c, id)).toBe("AUTHENTICATED");
      expect(await rows(c, "SELECT status, decision_reason, decided_by FROM payment_credit_requests WHERE id = $1", [credit])).toEqual([{ status: "REJECTED", decision_reason: "The bank confirmed it was sent", decided_by: user.dawit }]);
      expect(await rows(c, "SELECT actor_id, reason FROM approval_events WHERE request_id = $1 AND action = 'CREDIT_REJECTED'", [id])).toEqual([{ actor_id: user.dawit, reason: "The bank confirmed it was sent" }]);
      expect(await rows(c, "SELECT metadata->>'rejection_reason' AS r FROM audit_events WHERE entity_id = $1 AND action = 'CREDIT_REQUEST_REJECTED'", [id])).toEqual([{ r: "The bank confirmed it was sent" }]);
      const [o] = await rows(c, "SELECT o.id FROM notification_outbox o WHERE o.request_id = $1 AND o.event_type = 'CREDIT_REQUEST_REJECTED'", [id]);
      expect((await rows(c, "SELECT user_id FROM outbox_recipients($1)", [o.id])).map((r) => r.user_id)).toEqual([user.meron]);
      // A new request can be made after a rejection.
      await c.query("SET LOCAL ROLE abig_app"); await actAs(c, user.meron);
      expect((await askReversal(c, id, "100", "Asking again with the bank letter")).rows[0].v).toBeTruthy();
    });
  });

  it("returned funds: partial then full, never more than was paid; the payment stays Paid; approval rechecks the amount left", async () => {
    await tx(async (c) => {
      const { id, today } = await paid(c);
      const before = await account(c);
      await c.query("SET LOCAL ROLE abig_app");
      await actAs(c, user.meron);
      expect(await fails(c, REQUEST, [id, "FUNDS_RETURNED", "100.01", today, "R-1", "Too much", false])).toMatch(/amount remaining/);
      const first = (await askReturn(c, id, "60", "R-1", today)).rows[0].v as string;
      await actAs(c, user.kebede); await decide(c, first, true);
      await c.query("RESET ROLE");
      expect(await stateOf(c, id)).toBe("PAID");
      expect(Number((await account(c)).c)).toBe(Number(before.c) + 60);
      await c.query("SET LOCAL ROLE abig_app"); await actAs(c, user.meron);
      expect(await rows(c, "SELECT flag, original::numeric o, reversed::numeric rv, returned::numeric r, net::numeric n FROM payment_credit_summary($1)", [id]))
        .toEqual([{ flag: "PARTIALLY_RETURNED", o: "100.0000", rv: "0", r: "60.0000", n: "40.0000" }]);
      expect(await fails(c, REQUEST, [id, "FUNDS_RETURNED", "50", today, "R-2", "Over the rest", false])).toMatch(/amount remaining/);
      expect(await fails(c, REQUEST, [id, "FUNDS_RETURNED", "10", today, "r-1", "Same reference", false])).toMatch(/already been recorded/);
      const second = (await askReturn(c, id, "40", "R-2", today, true)).rows[0].v as string;
      // Meanwhile a Finance Manager records 5 directly: the request's 40 no longer fits and its approval is refused, leaving nothing behind.
      await actAs(c, user.dawit);
      await c.query("SELECT wf_credit_payment($1,$2,'FUNDS_RETURNED',5,$3::date,'R-3','Direct return',false)", [id, await version(c, id), today]);
      await actAs(c, user.kebede);
      expect(await fails(c, "SELECT decide_payment_credit($1,true,null)", [second])).toMatch(/amount remaining/);
      expect((await rows(c, "SELECT status FROM payment_credit_requests WHERE id = $1", [second]))[0].status).toBe("PENDING");
      await decide(c, second, false, "Only 35 is left after the direct return");
      await actAs(c, user.meron);
      const third = (await askReturn(c, id, "35", "R-4", today, true)).rows[0].v as string;
      await actAs(c, user.dawit); await decide(c, third, true);
      expect((await rows(c, "SELECT flag, net::numeric n FROM payment_credit_summary($1)", [id]))).toEqual([{ flag: "FULLY_RETURNED", n: "0.0000" }]);
      await c.query("RESET ROLE");
      expect(await stateOf(c, id)).toBe("PAID");
      // 60 and 5 posted to the balance; the last 35 was already in it.
      expect(Number((await account(c)).c)).toBe(Number(before.c) + 65);
    });
  });

  it("a pending reversal request on a payment that is then matched in reconciliation cannot be approved", async () => {
    await tx(async (c) => {
      const id = await authenticated(c);
      await c.query("SET LOCAL ROLE abig_app"); await actAs(c, user.meron);
      const credit = (await askReversal(c, id)).rows[0].v as string;
      const [d] = await rows(c, "SELECT addis_day(now())::text AS today, week_monday(addis_day(now())) AS monday FROM company_bank_accounts WHERE id=$1", [AWASH]);
      const [w] = await rows(c, "SELECT start_reconciliation($1,$2,0,0) AS v", [AWASH, d.monday]);
      await c.query("SELECT match_payment($1,$2,$3,'On the statement')", [w.v, id, d.today]);
      await actAs(c, user.dawit);
      expect(await fails(c, "SELECT decide_payment_credit($1,true,null)", [credit])).toMatch(/Only an authenticated, unmatched payment/);
    });
  });
});

describe("concurrency", () => {
  it("two Accountants asking at the same moment: one request is kept, the other is refused", async () => {
    const id = await committed(async (c) => authenticated(c, 77));
    const a = new Client({ connectionString: appUrl }), b = new Client({ connectionString: appUrl });
    await a.connect(); await b.connect();
    try {
      for (const [c, who] of [[a, user.meron], [b, user.lidya]] as const) { await c.query("BEGIN"); await actAs(c, who); }
      await askReversal(a, id, "77");
      const late = askReversal(b, id, "77").then(() => "ok", (e: Error) => e.message);   // waits on the account lock
      await a.query("COMMIT");
      expect(await late).toMatch(/changed|already waiting/);
      await b.query("ROLLBACK");
    } finally { await a.end(); await b.end(); }
    expect(await rows(owner, "SELECT count(*)::int n FROM payment_credit_requests WHERE request_id = $1", [id])).toEqual([{ n: 1 }]);
  });
  it("two approvers at the same moment: the credit is made once", async () => {
    const id = await committed(async (c) => authenticated(c, 55));
    const credit = await committed(async (c) => { await actAs(c, user.meron); return (await askReversal(c, id, "55")).rows[0].v as string; });
    const balance = Number((await rows(owner, "SELECT current_balance c FROM company_bank_accounts WHERE id = $1", [AWASH]))[0].c);
    const a = new Client({ connectionString: appUrl }), b = new Client({ connectionString: appUrl });
    await a.connect(); await b.connect();
    try {
      for (const [c, who] of [[a, user.dawit], [b, user.kebede]] as const) { await c.query("BEGIN"); await actAs(c, who); }
      await decide(a, credit, true);
      const late = decide(b, credit, true).then(() => "ok", (e: Error) => e.message);
      await a.query("COMMIT");
      expect(await late).toMatch(/already approved/);
      await b.query("ROLLBACK");
    } finally { await a.end(); await b.end(); }
    expect(Number((await rows(owner, "SELECT current_balance c FROM company_bank_accounts WHERE id = $1", [AWASH]))[0].c)).toBe(balance + 55);
    expect(await rows(owner, "SELECT count(*)::int n FROM bank_balance_history WHERE credit_request_id = $1", [id])).toEqual([{ n: 1 }]);
  });
});

describe("notifications", () => {
  it("rejection at verification: the creator by email and in the app; never the person who rejected", async () => {
    const id = await committed(async (c) => { await ensureOpening(c); await actAs(c, user.meron); const r = await mk(c, user.meron, { account: AWASH, amounts: [120] }); await fn(c, "wf_submit", r); return r; });
    await committed(async (c) => { await actAs(c, user.dawit); await fn(c, "wf_reject", id, await version(c, id), "Wrong supplier"); });
    await fanOut();
    expect(await emailTo(id, "REQUEST_REJECTED")).toEqual(["meron"]);
    expect(await inApp(id, "REQUEST_REJECTED")).toEqual(["meron"]);
    const [n] = await rows(owner, "SELECT payload FROM user_notifications WHERE request_id = $1 AND event_type = 'REQUEST_REJECTED'", [id]);
    expect(notificationTitle({ event_type: "REQUEST_REJECTED", payload: n.payload })).toMatch(/was rejected at verification by Dawit/);
  });
  it("rejection at authentication also tells the verifier in the app; the email is unchanged", async () => {
    const id = await committed(async (c) => { await ensureOpening(c); await actAs(c, user.meron); const r = await mk(c, user.meron, { account: AWASH, amounts: [130] }); await fn(c, "wf_submit", r);
      await actAs(c, user.dawit); await fn(c, "wf_verify", r, await version(c, r)); return r; });
    await committed(async (c) => { await actAs(c, user.kebede); await fn(c, "wf_reject", id, await version(c, id), "Not approved"); });
    await fanOut();
    expect(await emailTo(id, "REQUEST_REJECTED")).toEqual(["meron"]);
    expect(await inApp(id, "REQUEST_REJECTED")).toEqual(["dawit", "meron"]);
    expect(await emailTo(id, "REQUEST_VERIFIED")).toEqual(["kebede", "yared"]);   // email unchanged
    expect(await inApp(id, "REQUEST_VERIFIED")).toEqual(["kebede", "meron", "yared"]);
  });
  it("a credit request reaches whoever may decide it while it waits, and nobody after; the approval reaches the requester and the participants", async () => {
    const id = await committed(async (c) => authenticated(c, 66));
    const credit = await committed(async (c) => { await actAs(c, user.lidya); return (await askReversal(c, id, "66")).rows[0].v as string; });
    await fanOut();
    // Finance Managers and Owners of ASKU who may reverse, never the requester; Yared holds every role.
    expect(await inApp(id, "CREDIT_REQUEST_SUBMITTED")).toEqual(["dawit", "kebede", "yared"]);
    expect(await emailTo(id, "CREDIT_REQUEST_SUBMITTED")).toEqual(["dawit", "kebede", "yared"]);
    const [dn] = await rows(owner, "SELECT id FROM user_notifications WHERE request_id = $1 AND event_type = 'CREDIT_REQUEST_SUBMITTED' AND user_id = $2", [id, user.dawit]);
    const center = await as(user.dawit, (c) => loadCenter(q(c), centerFilters(() => null)));
    const item = center.items.find((x) => x.id === dn.id)!;
    expect(item).toMatchObject({ actionable: true, read: false, company_name: expect.stringMatching(/ASKU/i), title: expect.stringMatching(/asks to reverse the debit, waiting for your approval/) });
    await committed(async (c) => { await actAs(c, user.dawit); await decide(c, credit, true, "Confirmed"); });
    await fanOut();
    expect(await emailTo(id, "CREDIT_REQUEST_SUBMITTED")).toEqual([]);   // decided: no longer sent to anyone
    expect((await as(user.kebede, (c) => loadCenter(q(c), centerFilters(() => null)))).items.find((x) => x.event_type === "CREDIT_REQUEST_SUBMITTED" && x.link === `/requests/${id}`)?.actionable).toBe(false);
    // The reversal: creator, verifier, authenticator and the requester; never Dawit, who approved it. Flagged as reversed.
    expect(await inApp(id, "PAYMENT_REVERSED")).toEqual(["kebede", "lidya", "meron"]);
    const lidyas = await as(user.lidya, (c) => loadCenter(q(c), centerFilters((k) => (k === "event" ? "credits" : null))));
    expect(lidyas.items.find((x) => x.event_type === "PAYMENT_REVERSED")).toMatchObject({ flag: "REVERSED", title: expect.stringMatching(/reversed by Dawit.*, approving Lidya.*'s request/) });
  });
  it("lifecycle events reach participants once each, and repeated fan-out adds nothing", async () => {
    const { id } = await committed(async (c) => { await ensureOpening(c); return authorized(c, { account: AWASH, amounts: [140] }); });
    await fanOut();
    const count = async () => (await rows(owner, "SELECT count(*)::int n FROM user_notifications WHERE request_id = $1", [id]))[0].n;
    const n = await count();
    expect(await fanOut()).toBe(0);
    await committed((c) => c.query("UPDATE notification_outbox SET in_app_at = NULL WHERE request_id = $1", [id]));
    await fanOut();
    expect(await count()).toBe(n);
    expect(await rows(owner, "SELECT event_id, user_id FROM user_notifications WHERE request_id = $1 GROUP BY 1, 2 HAVING count(*) > 1", [id])).toEqual([]);
    expect(await inApp(id, "REQUEST_AUTHORIZED")).not.toContain("kebede");
  });
});

describe("the notification centre", () => {
  it("views, filters and search: inbox, unread, action required; company, event, date; marks read and keeps it visible; counts agree", async () => {
    const id = await committed(async (c) => { await ensureOpening(c); await actAs(c, user.meron); const r = await mk(c, user.meron, { account: AWASH, amounts: [150] }); await fn(c, "wf_submit", r); return r; });
    await fanOut();
    const no = (await rows(owner, "SELECT request_no FROM payment_requests WHERE id = $1", [id]))[0].request_no as string;
    await as(user.dawit, async (c) => {
      const load = (over: Record<string, string> = {}) => loadCenter(q(c), centerFilters((k) => over[k] ?? null));
      const has = async (over: Record<string, string>, nid: string) => (await load(over)).items.some((x) => x.id === nid);
      const all = await load();
      const mine = all.items.find((x) => x.link === `/requests/${id}`)!;
      expect(mine).toMatchObject({ event_type: "REQUEST_SUBMITTED", actionable: true, read: false, archived: false, request_no: no, company_name: expect.stringMatching(/ASKU/i), group: "TODAY", actor_name: expect.stringMatching(/^Meron/) });
      expect(all.counts.unread).toBeGreaterThan(0);
      for (const view of ["unread", "action"]) expect(await has({ view }, mine.id), view).toBe(true);
      expect(await has({ view: "archived" }, mine.id)).toBe(false);
      expect(await has({ company: BERBERO }, mine.id)).toBe(false);
      expect(await has({ company: ASKU }, mine.id)).toBe(true);
      expect(await has({ event: "paid" }, mine.id)).toBe(false);
      expect(await has({ event: "approval" }, mine.id)).toBe(true);
      expect((await load({ from: "2020-01-01", to: "2020-01-31" })).total).toBe(0);
      // Search: the payment reference, a person's name, the company; a wildcard is just a character.
      expect(await has({ q: no }, mine.id)).toBe(true);
      expect(await has({ q: no.toLowerCase() }, mine.id)).toBe(true);
      expect(await has({ q: "meron" }, mine.id)).toBe(true);
      expect(await has({ q: "asku" }, mine.id)).toBe(true);
      expect(await has({ q: "no such payment" }, mine.id)).toBe(false);
      expect((await load({ q: "%" })).total).toBe(0);
      expect((await load({ q: "_" })).total).toBe(0);
      expect((await load({ q: "DEBIT_REVERSAL" })).total).toBe(0);   // internal codes are not searched
      // Opening marks it read; it stays in the inbox and leaves the unread view.
      expect(await fn(c, "mark_notification_read", mine.id)).toBe(1);
      expect(await has({}, mine.id)).toBe(true);
      expect(await has({ view: "unread" }, mine.id)).toBe(false);
      expect(await has({ view: "action" }, mine.id)).toBe(true);     // still waiting for Dawit, read or not
      const after = await load(), bell = await loadBell(q(c));
      expect(after.counts.unread).toBe(all.counts.unread - 1);
      expect(bell.unread).toBe(after.counts.unread);
      expect(bell.action).toBe(after.counts.action);
      expect(bell.inbox).toBe(after.counts.inbox);
      expect(after.counts.inbox).toBe((await load()).total);
      expect(after.counts.action).toBe((await load({ view: "action" })).total);
    });
  });
  it("clear, restore and clear all read: own rows only; cleared ones are read and archived; the approval stays in its queue", async () => {
    const id = await committed(async (c) => { await ensureOpening(c); await actAs(c, user.meron); const r = await mk(c, user.meron, { account: AWASH, amounts: [155] }); await fn(c, "wf_submit", r); return r; });
    await fanOut();
    await as(user.dawit, async (c) => {
      const load = (view: string) => loadCenter(q(c), centerFilters((k) => (k === "view" ? view : null)));
      const n = (await load("inbox")).items.find((x) => x.link === `/requests/${id}`)!;
      expect(n.read).toBe(false);
      // Someone else cannot clear or restore it; the application role cannot change the table directly.
      await c.query("SELECT set_config('app.user_id', $1, true)", [user.yared]);
      expect(await fn(c, "archive_notification", n.id)).toBe(0);
      expect(await fails(c, "UPDATE user_notifications SET archived_at = now() WHERE id = $1", [n.id])).toMatch(/permission denied/);
      await c.query("SELECT set_config('app.user_id', $1, true)", [user.dawit]);
      const before = (await load("inbox")).counts;
      expect(await fn(c, "archive_notification", n.id)).toBe(1);
      expect(await fn(c, "archive_notification", n.id)).toBe(0);
      const cleared = await load("archived");
      expect(cleared.items.find((x) => x.id === n.id)).toMatchObject({ archived: true, read: true });
      expect((await load("inbox")).items.some((x) => x.id === n.id)).toBe(false);
      expect((await load("action")).items.some((x) => x.id === n.id)).toBe(false);
      expect(cleared.counts).toEqual({ inbox: before.inbox - 1, unread: before.unread - 1, action: before.action - 1, archived: before.archived + 1 });
      // The request still waits for Dawit in his approval queue, whatever happened to its notification.
      expect((await rows(c, "SELECT 1 FROM app_actionable_requests() WHERE request_id = $1", [id])).length).toBe(1);
      // Restored: back in the inbox, still read, and needing action again.
      await c.query("SELECT set_config('app.user_id', $1, true)", [user.yared]);
      expect(await fn(c, "restore_notification", n.id)).toBe(0);
      await c.query("SELECT set_config('app.user_id', $1, true)", [user.dawit]);
      expect(await fn(c, "restore_notification", n.id)).toBe(1);
      expect((await load("inbox")).items.find((x) => x.id === n.id)).toMatchObject({ archived: false, read: true, actionable: true });
      // Clear all read: every read one goes, unread ones stay.
      const unreadBefore = (await load("unread")).items.map((x) => x.id);
      expect(await fn(c, "archive_read_notifications")).toBeGreaterThan(0);
      const left = await load("inbox");
      expect(left.items.every((x) => !x.read)).toBe(true);
      expect(left.items.map((x) => x.id).sort()).toEqual(unreadBefore.sort());
      expect(left.counts.inbox).toBe(left.counts.unread);
    });
    // An archived notification is always read: the database refuses one that is not.
    await owner.query("BEGIN");
    try { expect(await fails(owner, "UPDATE user_notifications SET archived_at = now(), read_at = NULL WHERE user_id = $1", [user.dawit])).toMatch(/user_notifications_archived_read_chk/); }
    finally { await owner.query("ROLLBACK"); }
  });
  it("groups by Today, Yesterday and Earlier, with what needs action first in each", async () => {
    await tx(async (c) => {
      const id = await authenticated(c, 20);   // something Dawit cannot act on
      await actAs(c, user.meron); const waiting = await mk(c, user.meron, { account: AWASH, amounts: [21] }); await fn(c, "wf_submit", waiting);
      await c.query("DELETE FROM user_notifications WHERE user_id = $1", [user.dawit]);
      const add = (type: string, req: string, ago: string, read = false) => c.query(`INSERT INTO user_notifications (user_id, event_type, request_id, payload, created_at, read_at, company_id)
        VALUES ($1, $2, $3, '{}', now() - $4::interval, CASE WHEN $5 THEN now() END, $6)`, [user.dawit, type, req, ago, read, ASKU]);
      await add("REQUEST_PAID", id, "1 minute");
      await add("REQUEST_SUBMITTED", waiting, "2 hours", true);
      await add("REQUEST_PAID", id, "1 day");
      await add("REQUEST_PAID", id, "5 days");
      expect(await rows(c, "SELECT notification_day_group(now()) t, notification_day_group(now() - interval '1 day') y, notification_day_group(now() - interval '3 days') e"))
        .toEqual([{ t: "TODAY", y: "YESTERDAY", e: "EARLIER" }]);
      await c.query("SET LOCAL ROLE abig_app"); await actAs(c, user.dawit);
      const items = (await loadCenter(q(c), centerFilters(() => null))).items;
      const day = (await rows(c, "SELECT addis_day(now()) = addis_day(now() - interval '2 hours') AS same"))[0].same;
      // Early in the Addis morning two hours ago is yesterday: then only the group, not the order inside it, is checked.
      if (day) expect(items.map((x) => [x.event_type, x.group])).toEqual([["REQUEST_SUBMITTED", "TODAY"], ["REQUEST_PAID", "TODAY"], ["REQUEST_PAID", "YESTERDAY"], ["REQUEST_PAID", "EARLIER"]]);
      expect(items.find((x) => x.event_type === "REQUEST_SUBMITTED")!.actionable).toBe(true);
      expect(byDay(items).map((g) => g.label)).toEqual(day ? ["Today", "Yesterday", "Earlier"] : ["Today", "Yesterday", "Earlier"].filter((l) => items.some((x) => DAY_GROUP_LABEL[x.group] === l)));
    });
  });
  it("never shows another company's notifications, or one about a payment the person can no longer see", async () => {
    const id = await committed(async (c) => { await ensureOpening(c); await actAs(c, user.meron); const r = await mk(c, user.meron, { account: AWASH, amounts: [160] }); await fn(c, "wf_submit", r); return r; });
    await fanOut();
    for (const who of [user.hana, user.fikru, user.nardos, user.selam]) {
      const center = await as(who, (c) => loadCenter(q(c), centerFilters(() => null)));
      expect(center.items.some((x) => x.link === `/requests/${id}`), who).toBe(false);
      for (const view of ["INBOX", "ARCHIVED", "ACTION", "UNREAD"])
        expect(await as(who, (c) => rows(c, "SELECT 1 FROM my_notification_list($1,null,null,null,$2,null,200,0)", [view, ASKU])), `${who} ${view}`).toEqual([]);
      expect(await as(who, (c) => rows(c, "SELECT 1 FROM my_notification_list('INBOX','PR-',null,null,null,null,200,0) l WHERE l.request_id = $1", [id])), who).toEqual([]);
    }
    // Dawit loses his ASKU membership: his notification about the request stays stored but is no longer shown, counted or searchable.
    const before = await as(user.dawit, (c) => fn(c, "my_unread_notifications"));
    await committed((c) => c.query("UPDATE company_memberships SET revoked_at = now() WHERE user_id = $1 AND company_id = $2", [user.dawit, ASKU]));
    try {
      const center = await as(user.dawit, (c) => loadCenter(q(c), centerFilters(() => null)));
      expect(center.items.some((x) => x.link === `/requests/${id}`)).toBe(false);
      expect(await as(user.dawit, (c) => fn(c, "my_unread_notifications"))).toBeLessThan(before);
      expect((await as(user.dawit, (c) => rows(c, "SELECT * FROM my_notification_state()")))[0].unread).toBeLessThan(before);
      expect((await rows(owner, "SELECT 1 FROM user_notifications WHERE user_id = $1 AND request_id = $2", [user.dawit, id])).length).toBe(1);
    } finally {
      await committed((c) => c.query("UPDATE company_memberships SET revoked_at = NULL WHERE user_id = $1 AND company_id = $2", [user.dawit, ASKU]));
    }
  });
  it("reads the view and filters from the address, ignoring what is not valid", () => {
    const f = (o: Record<string, string>) => centerFilters((k) => o[k]);
    expect(f({})).toEqual({ view: "inbox", q: null, from: null, to: null, company: null, event: null, page: 1 });
    expect(f({ view: "archived", q: "  PR-1   x ", event: "credits", page: "3" })).toMatchObject({ view: "archived", q: "PR-1 x", event: "credits", page: 3 });
    expect(f({ view: "everything", event: "nope", company: "ASKU", page: "-1" })).toMatchObject({ view: "inbox", event: null, company: null, page: 1 });
    expect(f({ status: "unread" }).view).toBe("unread");      // the first version's address
    expect(f({ q: "x".repeat(300) }).q).toHaveLength(100);
    expect(centerQuery(f({ from: "2026-12-31", to: "2026-12-01", event: "nope", view: "action", q: "PR 1", page: "2" }))).toBe("?view=action&q=PR+1&from=2026-12-01&to=2026-12-31&page=2");
    expect(centerQuery(f({ view: "unread", page: "4" }), { view: "inbox", page: 1 })).toBe("");
  });
});

describe("reports", () => {
  it("lists reversed and returned payments with original, reversed, returned and net amounts, and filters them; Paid stays Paid", async () => {
    const reversed = await committed(async (c) => authenticated(c, 210));
    await committed(async (c) => { await actAs(c, user.dawit); await c.query("SELECT wf_credit_payment($1,$2,'DEBIT_REVERSAL',210,null,null,'Never sent',false)", [reversed, await version(c, reversed)]); });
    const f = reportFilters(() => null);
    await as(user.dawit, async (c) => {
      const all = await paymentRows(q(c), f);
      expect(all.find((r) => r.workflow_state === "REVERSED" && Number(r.amount) === 210)).toMatchObject({ reversed_amount: "210.0000", returned_amount: "0", net_amount: "0.0000", credit_flag: "REVERSED" });
      const only = await paymentRows(q(c), { ...f, credit: "reversed" });
      expect(only.length).toBeGreaterThan(0);
      expect(only.every((r) => r.credit_flag === "REVERSED")).toBe(true);
      const paidOnes = await paymentRows(q(c), { ...f, credit: "returned" });
      expect(paidOnes.every((r) => r.workflow_state === "PAID" && Number(r.returned_amount) > 0)).toBe(true);
      expect((await paymentRows(q(c), { ...f, state: "REVERSED" })).every((r) => r.workflow_state === "REVERSED")).toBe(true);
    });
    // Another company sees none of it.
    expect((await as(user.hana, (c) => paymentRows(q(c), f))).some((r) => r.credit_flag === "REVERSED" && Number(r.amount) === 210)).toBe(false);
    expect(reportFilters((k) => (k === "credit" ? "partial" : k === "state" ? "REVERSED" : null))).toMatchObject({ credit: "partial", state: "REVERSED" });
    expect(reportFilters((k) => (k === "credit" ? "bogus" : null)).credit).toBeNull();
  });
});
