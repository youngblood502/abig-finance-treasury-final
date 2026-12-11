import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import { actAs, ASKU, authorized, AWASH, enterFigure, fails, rows, setupDb, user } from "./helpers";
import { roleCannotHold } from "../src/lib/rbac";
import { statusTone, STATUS_SHORT } from "../src/lib/format";
import { creditTotals, requestHistory, type ApprovalRow } from "../src/lib/requests";

// Who may reverse a payment, and what a reversal leaves behind (migration 20261211000200_payment_reversal_controls).
let owner: Client;
beforeAll(async () => { owner = (await setupDb("abig_test_reversal_controls")).owner; });
afterAll(async () => { await owner?.end(); });

/** Runs on the owner connection in a transaction that is rolled back. */
async function tx<T>(f: (c: Client) => Promise<T>): Promise<T> {
  await owner.query("BEGIN");
  try { return await f(owner); } finally { await owner.query("ROLLBACK"); }
}
const REVERSE = "SELECT wf_credit_payment($1,(SELECT version FROM payment_requests WHERE id=$1),$2,$3,$4,$5,$6,$7) AS entry";
/** Awash opened at 1,000,000 and a 100 payment authenticated on it: Meron creates, Dawit verifies, Kebede (Owner) authenticates. */
async function authenticatedPayment(c: Client, amount = 100) {
  await actAs(c, user.meron);
  if (!(await rows(c, "SELECT 1 FROM treasury_weeks WHERE account_id=$1 AND opening_entry_id IS NOT NULL", [AWASH])).length) await enterFigure(c, AWASH, 1000000);
  const { id } = await authorized(c, { account: AWASH, amounts: [amount] });
  await c.query("SET LOCAL ROLE abig_app");   // the application's role from here: row-level security and grants apply
  return id;
}
const reverse = (c: Client, id: string, amount: string | null = "100", reason = "Bank confirmed the transfer never left") =>
  c.query(REVERSE, [id, "DEBIT_REVERSAL", amount, null, null, reason, false]);
/** Reads as the table owner, outside row-level security, then goes back to the application's role. */
async function asOwner<T>(c: Client, f: () => Promise<T>): Promise<T> { await c.query("RESET ROLE"); try { return await f(); } finally { await c.query("SET LOCAL ROLE abig_app"); } }
const balance = async (c: Client) => Number((await asOwner(c, () => rows(c, "SELECT current_balance c FROM company_bank_accounts WHERE id=$1", [AWASH])))[0].c);
const stateOf = async (c: Client, id: string) => (await asOwner(c, () => rows(c, "SELECT workflow_state::text s FROM payment_requests WHERE id=$1", [id])))[0].s;
const auditOf = (c: Client, id: string, action = "DEBIT_REVERSAL") => asOwner(c, () => rows(c, "SELECT actor_id, company_id, metadata FROM audit_events WHERE entity_id=$1 AND action=$2", [id, action]));
const denials = (c: Client, who: string, event = "PAYMENT_REVERSAL_DENIED") => asOwner(c, () => rows(c, "SELECT user_id, email, detail FROM auth_events WHERE event=$2 AND user_id=$1", [who, event]));
const creditEntries = (c: Client, id: string) => asOwner(c, () => rows(c, "SELECT id, entry_kind::text k, previous_balance, new_balance FROM bank_balance_history WHERE credit_request_id=$1", [id]));

describe("who may reverse", () => {
  it.each([["payment_request:reverse", /Accountants cannot reverse/], ["payment_request:record_return", /Accountants cannot record returned funds/]])(
    "Finance Managers and Owners hold %s; Accountants do not and cannot be given it", async (perm, refusal) => {
    await tx(async (c) => {
      const held = await rows(c, `SELECT r.code FROM roles r JOIN role_permissions rp ON rp.role_id = r.id JOIN permissions p ON p.id = rp.permission_id
                                   WHERE p.code = $1 ORDER BY r.code`, [perm]);
      expect(held.map((r) => r.code)).toEqual(["FINANCE_MANAGER", "OWNER"]);
      expect(await fails(c, `INSERT INTO role_permissions (role_id, permission_id) SELECT r.id, p.id FROM roles r, permissions p
                              WHERE r.code = 'ACCOUNTANT' AND p.code = $1`, [perm])).toMatch(refusal);
    });
  });

  it("refuses an Accountant, logs the refusal in the security log, and changes nothing", async () => {
    await tx(async (c) => {
      const id = await authenticatedPayment(c);
      const before = await balance(c);
      await actAs(c, user.meron);
      expect(await fails(c, REVERSE, [id, "DEBIT_REVERSAL", "100", null, null, "Trying anyway", false])).toMatch(/payment reversal permission/);
      expect(await fails(c, REVERSE, [id, "FUNDS_RETURNED", "10", null, "R-1", "Trying anyway", false])).toMatch(/record returned funds permission/);
      expect((await rows(c, "SELECT log_payment_reversal_denied($1,'DEBIT_REVERSAL') AS v", [id]))[0].v).toBe(true);
      const [no] = await asOwner(c, () => rows(c, "SELECT request_no FROM payment_requests WHERE id=$1", [id]));
      const logged = await denials(c, user.meron);
      expect(logged).toHaveLength(1);
      expect(logged[0]).toMatchObject({ email: "meron@abig.test" });
      expect(logged[0].detail).toContain(no.request_no);
      expect(await balance(c)).toBe(before);
      expect(await stateOf(c, id)).toBe("AUTHENTICATED");
      expect(await creditEntries(c, id)).toHaveLength(0);
    });
  });

  it("refuses an Owner of another company", async () => {
    await tx(async (c) => {
      const id = await authenticatedPayment(c);
      await actAs(c, user.hana);
      expect(await fails(c, REVERSE, [id, "DEBIT_REVERSAL", "100", null, null, "Not my company", false])).toMatch(/payment reversal permission/);
    });
  });

  it("refuses a system administrator without a role in the paying company, and allows one whose role there grants it", async () => {
    await tx(async (c) => {
      const id = await authenticatedPayment(c);
      await actAs(c, user.admin);
      expect(await fails(c, REVERSE, [id, "DEBIT_REVERSAL", "100", null, null, "Administrator without a role", false])).toMatch(/payment reversal permission/);
      expect((await rows(c, "SELECT log_payment_reversal_denied($1,'DEBIT_REVERSAL') AS v", [id]))[0].v).toBe(true);
      expect(await denials(c, user.admin)).toHaveLength(1);
      await asOwner(c, async () => {
        const [m] = await rows(c, "INSERT INTO company_memberships (company_id, user_id) VALUES ($1,$2) RETURNING id", [ASKU, user.admin]);
        await c.query("INSERT INTO membership_roles (membership_id, role_id) SELECT $1, id FROM roles WHERE code = 'FINANCE_MANAGER'", [m.id]);
      });
      await actAs(c, user.admin);
      await reverse(c, id);
      expect(await stateOf(c, id)).toBe("REVERSED");
      expect((await auditOf(c, id))[0].metadata.reversed_by_role).toBe("FINANCE_MANAGER");
    });
  });

  it("writes no security log entry for someone who is allowed, or for nobody signed in", async () => {
    await tx(async (c) => {
      const id = await authenticatedPayment(c);
      await actAs(c, user.dawit);
      expect((await rows(c, "SELECT log_payment_reversal_denied($1,'DEBIT_REVERSAL') AS v", [id]))[0].v).toBe(false);
      expect(await denials(c, user.dawit)).toHaveLength(0);
      await c.query("SELECT set_config('app.user_id', '', true)");
      expect((await rows(c, "SELECT log_payment_reversal_denied($1,'DEBIT_REVERSAL') AS v", [id]))[0].v).toBe(false);
    });
  });

  it("requires the full amount to be confirmed and a reason", async () => {
    await tx(async (c) => {
      const id = await authenticatedPayment(c);
      await actAs(c, user.dawit);
      expect(await fails(c, REVERSE, [id, "DEBIT_REVERSAL", null, null, null, "No amount given", false])).toMatch(/Confirm the amount: enter the full debit of 100\.00/);
      expect(await fails(c, REVERSE, [id, "DEBIT_REVERSAL", "99.99", null, null, "Wrong amount", false])).toMatch(/Confirm the amount/);
      expect(await fails(c, REVERSE, [id, "DEBIT_REVERSAL", "100", null, null, "  ", false])).toMatch(/reason/);
      expect(await stateOf(c, id)).toBe("AUTHENTICATED");
    });
  });
});

describe("what a reversal records", () => {
  it("writes one complete audit record, one timeline entry and one notification, and keeps the original history", async () => {
    await tx(async (c) => {
      const id = await authenticatedPayment(c);
      const before = await balance(c);
      const history = await asOwner(c, () => rows(c, "SELECT action FROM approval_events WHERE request_id=$1 ORDER BY occurred_at, id", [id]));
      const [debit] = await asOwner(c, () => rows(c, "SELECT id, previous_balance, new_balance FROM bank_balance_history WHERE request_id=$1", [id]));
      await actAs(c, user.dawit);
      const [{ entry }] = (await reverse(c, id)).rows;
      expect(await balance(c)).toBe(before + 100);

      const audit = await auditOf(c, id);
      expect(audit).toHaveLength(1);
      const m = audit[0].metadata;
      const [r] = await asOwner(c, () => rows(c, "SELECT request_no, authenticated_by, authenticated_at FROM payment_requests WHERE id=$1", [id]));
      expect(audit[0]).toMatchObject({ actor_id: user.dawit, company_id: ASKU });
      expect(m).toMatchObject({
        request_no: r.request_no, company_id: ASKU, account: AWASH, authenticated_by: user.kebede, reversed_by: user.dawit, reversed_by_role: "FINANCE_MANAGER",
        reason: "Bank confirmed the transfer never left", amount: 100, posted: 100, previous_status: "AUTHENTICATED", new_status: "REVERSED",
        balance_before: before, balance_after: before + 100, self_reversal: false, balance_entry_id: entry,
      });
      for (const k of ["company", "account_label", "authenticated_by_name", "reversed_by_name"]) expect(m[k], k).toBeTruthy();
      expect(new Date(m.authenticated_at).getTime()).toBe(new Date(r.authenticated_at).getTime());
      expect(new Date(m.reversed_at).getTime()).toBeGreaterThanOrEqual(new Date(r.authenticated_at).getTime());

      // The linked balance entry is the credit, and the original debit is untouched.
      const credits = await creditEntries(c, id);
      expect(credits).toEqual([expect.objectContaining({ id: entry, k: "DEBIT_REVERSAL" })]);
      expect(Number(credits[0].new_balance) - Number(credits[0].previous_balance)).toBe(100);
      expect(await asOwner(c, () => rows(c, "SELECT id, previous_balance, new_balance FROM bank_balance_history WHERE request_id=$1", [id]))).toEqual([debit]);

      // The timeline keeps every earlier step and adds one entry, joined to the balance entry.
      const after = await asOwner(c, () => rows(c, "SELECT action, actor_id, actor_role, reason, correlation_id FROM approval_events WHERE request_id=$1 ORDER BY occurred_at, id", [id]));
      expect(after.slice(0, history.length).map((a) => a.action)).toEqual(history.map((a) => a.action));
      expect(after.slice(history.length)).toEqual([{ action: "REVERSE_DEBIT", actor_id: user.dawit, actor_role: "FINANCE_MANAGER", reason: "Bank confirmed the transfer never left", correlation_id: entry }]);
      expect(await asOwner(c, () => rows(c, "SELECT from_state::text f, to_state::text t FROM request_events WHERE request_id=$1 AND to_state='REVERSED'", [id]))).toEqual([{ f: "AUTHENTICATED", t: "REVERSED" }]);

      // The application reads the timeline and the credit through row-level security.
      expect(await rows(c, "SELECT action FROM approval_events WHERE request_id=$1 AND action='REVERSE_DEBIT'", [id])).toHaveLength(1);
      expect((await rows(c, "SELECT entry_id FROM payment_credits($1)", [id]))[0].entry_id).toBe(entry);

      // One notification, no amount in it, to the creator and the authenticator but not to whoever reversed it.
      const [event] = await asOwner(c, () => rows(c, "SELECT id, payload FROM notification_outbox WHERE request_id=$1 AND event_type='PAYMENT_REVERSED'", [id]));
      expect(event.payload).toMatchObject({ actor_id: user.dawit, reason: "Bank confirmed the transfer never left" });
      expect(JSON.stringify(event.payload)).not.toContain("100");
      const to = (await asOwner(c, () => rows(c, "SELECT user_id FROM outbox_recipients($1) ORDER BY user_id", [event.id]))).map((x) => x.user_id);
      expect(to).toEqual([user.meron, user.kebede].sort());
      expect((await asOwner(c, () => rows(c, "SELECT in_app_event('PAYMENT_REVERSED') v")))[0].v).toBe(true);
    });
  });

  it("allows and records a self-reversal by the Owner who authenticated the payment", async () => {
    await tx(async (c) => {
      const id = await authenticatedPayment(c);
      await actAs(c, user.kebede);
      const [{ entry }] = (await reverse(c, id, "100", "I authenticated it by mistake")).rows;
      expect(await stateOf(c, id)).toBe("REVERSED");
      const [audit] = await auditOf(c, id);
      expect(audit.metadata).toMatchObject({ self_reversal: true, authenticated_by: user.kebede, reversed_by: user.kebede, reversed_by_role: "OWNER", balance_entry_id: entry });
      const [step] = await asOwner(c, () => rows(c, "SELECT actor_role FROM approval_events WHERE request_id=$1 AND action='REVERSE_DEBIT'", [id]));
      expect(step.actor_role).toBe("OWNER");
      const [event] = await asOwner(c, () => rows(c, "SELECT id FROM notification_outbox WHERE request_id=$1 AND event_type='PAYMENT_REVERSED'", [id]));
      const to = (await asOwner(c, () => rows(c, "SELECT user_id FROM outbox_recipients($1)", [event.id]))).map((x) => x.user_id);
      expect(to.sort()).toEqual([user.meron, user.dawit].sort());
    });
  });

  it("is append-only: the audit record, the timeline entry, the credit entry and the security log entry cannot be changed or removed", async () => {
    await tx(async (c) => {
      const id = await authenticatedPayment(c);
      await actAs(c, user.meron);
      await fails(c, REVERSE, [id, "DEBIT_REVERSAL", "100", null, null, "Denied first", false]);
      await rows(c, "SELECT log_payment_reversal_denied($1,'DEBIT_REVERSAL')", [id]);
      await actAs(c, user.dawit);
      const [{ entry }] = (await reverse(c, id)).rows;
      await c.query("RESET ROLE");   // even the table owner is refused
      for (const sql of [
        "UPDATE audit_events SET metadata = '{}' WHERE entity_id = $1", "DELETE FROM audit_events WHERE entity_id = $1",
        "UPDATE approval_events SET reason = 'changed' WHERE request_id = $1 AND action = 'REVERSE_DEBIT'", "DELETE FROM approval_events WHERE request_id = $1 AND action = 'REVERSE_DEBIT'",
        "UPDATE bank_balance_history SET credit_reason = 'changed' WHERE credit_request_id = $1", "DELETE FROM bank_balance_history WHERE credit_request_id = $1",
      ]) expect(await fails(c, sql, [id]), sql).toBeTruthy();
      expect(await fails(c, "UPDATE auth_events SET detail = 'changed' WHERE event = 'PAYMENT_REVERSAL_DENIED'")).toBeTruthy();
      expect(await fails(c, "DELETE FROM auth_events WHERE event = 'PAYMENT_REVERSAL_DENIED'")).toBeTruthy();
      expect(await fails(c, "UPDATE payment_requests SET workflow_state = 'AUTHENTICATED' WHERE id = $1", [id])).toBeTruthy();   // a guard refuses it
      expect((await rows(c, "SELECT workflow_state::text s FROM payment_requests WHERE id = $1", [id]))[0].s).toBe("REVERSED");
      expect((await rows(c, "SELECT count(*)::int n FROM bank_balance_history WHERE id = $1", [entry]))[0].n).toBe(1);
    });
  });

  it("is atomic: when the last step fails, the balance, state, credit, timeline and audit record are all left as they were", async () => {
    await tx(async (c) => {
      const id = await authenticatedPayment(c);
      const before = await balance(c);
      await asOwner(c, async () => {
        await c.query(`CREATE FUNCTION pg_temp.fail_notice() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'notification store unavailable'; END $$`);
        await c.query("CREATE TRIGGER fail_notice BEFORE INSERT ON notification_outbox FOR EACH ROW WHEN (NEW.event_type = 'PAYMENT_REVERSED') EXECUTE FUNCTION pg_temp.fail_notice()");
      });
      await actAs(c, user.dawit);
      expect(await fails(c, REVERSE, [id, "DEBIT_REVERSAL", "100", null, null, "Should roll back", false])).toMatch(/notification store unavailable/);
      expect(await balance(c)).toBe(before);
      expect(await stateOf(c, id)).toBe("AUTHENTICATED");
      expect(await creditEntries(c, id)).toHaveLength(0);
      expect(await auditOf(c, id)).toHaveLength(0);
      expect(await asOwner(c, () => rows(c, "SELECT 1 FROM approval_events WHERE request_id=$1 AND action='REVERSE_DEBIT'", [id]))).toHaveLength(0);
      await asOwner(c, () => c.query("DROP TRIGGER fail_notice ON notification_outbox"));
      await reverse(c, id);
      expect(await balance(c)).toBe(before + 100);
    });
  });

  it("reverses once: a second attempt and a stale version are refused, and a second credit row is refused by the database", async () => {
    await tx(async (c) => {
      const id = await authenticatedPayment(c);
      const [{ version }] = await asOwner(c, () => rows(c, "SELECT version FROM payment_requests WHERE id=$1", [id]));
      await actAs(c, user.dawit);
      await reverse(c, id);
      const after = await balance(c);
      expect(await fails(c, REVERSE, [id, "DEBIT_REVERSAL", "100", null, null, "Again", false])).toMatch(/authenticated, unmatched/);
      await actAs(c, user.kebede);
      expect(await fails(c, "SELECT wf_credit_payment($1,$2,'DEBIT_REVERSAL',100,NULL,NULL,'Stale page',false)", [id, version])).toMatch(/request changed/);
      expect(await balance(c)).toBe(after);
      expect(await creditEntries(c, id)).toHaveLength(1);
      expect(await auditOf(c, id)).toHaveLength(1);
      await c.query("RESET ROLE");
      expect(await fails(c, `INSERT INTO bank_balance_history (account_id, previous_balance, new_balance, updated_by, entry_kind, credit_request_id, credit_amount, credit_date, credit_reason)
                             SELECT $2, current_balance, current_balance + 100, $3, 'DEBIT_REVERSAL', $1, 100, current_date, 'forged' FROM company_bank_accounts WHERE id = $2`, [id, AWASH, user.dawit])).toMatch(/one_debit_reversal|duplicate/);
    });
  });
});

/** A 100 payment on Awash, authenticated by Kebede and then matched and locked by the week's reconciliation, so it is Paid. */
async function paidPayment(c: Client) {
  await actAs(c, user.meron);
  if (!(await rows(c, "SELECT 1 FROM treasury_weeks WHERE account_id=$1 AND opening_entry_id IS NOT NULL", [AWASH])).length) await enterFigure(c, AWASH, 1000000);
  const { id } = await authorized(c, { account: AWASH, amounts: [100] });
  await actAs(c, user.meron);
  const [d] = await rows(c, "SELECT addis_day(now())::text AS today, week_monday(addis_day(now())) AS monday, current_balance AS closing FROM company_bank_accounts WHERE id=$1", [AWASH]);
  const [{ v: week }] = await rows(c, "SELECT start_reconciliation($1,$2,$3,0) AS v", [AWASH, d.monday, d.closing]);
  await c.query("SELECT match_payment($1,$2,$3,'On the statement')", [week, id, d.today]);
  await c.query("SELECT submit_reconciliation(id, revision) FROM treasury_weeks WHERE id=$1", [week]);
  await actAs(c, user.dawit);
  await c.query("SELECT lock_week(id, revision) FROM treasury_weeks WHERE id=$1", [week]);
  await c.query("SET LOCAL ROLE abig_app");
  return { id, today: d.today as string, week: week as string };
}
const RETURN = (c: Client, id: string, amount: string, ref: string, inBalance = false, date: string | null = null, reason = "Supplier returned funds") =>
  c.query("SELECT wf_credit_payment($1,(SELECT version FROM payment_requests WHERE id=$1),'FUNDS_RETURNED',$2,COALESCE($3::date, addis_day(now())),$4,$5,$6) AS entry", [id, amount, date, ref, reason, inBalance]);
const paidRecord = (c: Client, id: string) => asOwner(c, () => rows(c, `SELECT r.workflow_state::text s, r.paid_at, r.paid_by, r.reconciliation_id, r.version,
    (SELECT json_agg(json_build_object('id', l.id, 'voided', l.voided_at) ORDER BY l.id) FROM reconciliation_lines l WHERE l.request_id = r.id) AS lines
   FROM payment_requests r WHERE r.id=$1`, [id]));

describe("recording returned funds", () => {
  it("refuses an Accountant, an Owner of another company and an administrator without a role, and logs each refusal as a return refusal", async () => {
    await tx(async (c) => {
      const { id } = await paidPayment(c);
      const before = await balance(c);
      for (const who of [user.meron, user.hana, user.admin]) {
        await actAs(c, who);
        expect(await fails(c, "SELECT wf_credit_payment($1,(SELECT version FROM payment_requests WHERE id=$1),'FUNDS_RETURNED',10,addis_day(now()),'R-X','Trying',false)", [id])).toMatch(/record returned funds permission/);
        expect((await rows(c, "SELECT log_payment_reversal_denied($1,'FUNDS_RETURNED') AS v", [id]))[0].v).toBe(true);
        expect(await denials(c, who, "PAYMENT_RETURN_DENIED"), who).toHaveLength(1);
      }
      expect(await balance(c)).toBe(before);
      expect(await creditEntries(c, id)).toHaveLength(0);
    });
  });

  it("uses its own permission: a role that may reverse but not record returns is refused a return", async () => {
    await tx(async (c) => {
      const { id } = await paidPayment(c);
      await asOwner(c, () => c.query(`DELETE FROM role_permissions WHERE role_id = (SELECT id FROM roles WHERE code='OWNER')
                                        AND permission_id = (SELECT id FROM permissions WHERE code='payment_request:record_return')`));
      await actAs(c, user.kebede);
      expect(await fails(c, "SELECT wf_credit_payment($1,(SELECT version FROM payment_requests WHERE id=$1),'FUNDS_RETURNED',10,addis_day(now()),'R-1','Owner without the return permission',false)", [id])).toMatch(/record returned funds permission/);
      expect((await rows(c, "SELECT app_can_reverse($1) AS rev, app_can_record_return($1) AS ret", [id]))[0]).toEqual({ rev: true, ret: false });
    });
  });

  it("lets the original authenticator record a return, allows an administrator through an Owner role, and records both", async () => {
    await tx(async (c) => {
      const { id } = await paidPayment(c);
      await actAs(c, user.kebede);
      await RETURN(c, id, "30", "RET-K");
      await asOwner(c, async () => {
        const [m] = await rows(c, "INSERT INTO company_memberships (company_id, user_id) VALUES ($1,$2) RETURNING id", [ASKU, user.admin]);
        await c.query("INSERT INTO membership_roles (membership_id, role_id) SELECT $1, id FROM roles WHERE code = 'OWNER'", [m.id]);
      });
      await actAs(c, user.admin);
      await RETURN(c, id, "20", "RET-A");
      const audit = (await auditOf(c, id, "FUNDS_RETURNED")).map((a) => a.metadata).sort((x, y) => x.reference.localeCompare(y.reference));
      expect(audit.map((m) => [m.reference, m.reversed_by, m.reversed_by_role, m.self_reversal])).toEqual([["RET-A", user.admin, "OWNER", false], ["RET-K", user.kebede, "OWNER", true]]);
      const steps = await asOwner(c, () => rows(c, "SELECT actor_id, actor_role FROM approval_events WHERE request_id=$1 AND action='RECORD_RETURN' ORDER BY occurred_at", [id]));
      expect(steps).toEqual([{ actor_id: user.kebede, actor_role: "OWNER" }, { actor_id: user.admin, actor_role: "OWNER" }]);
    });
  });

  it("takes partial returns up to the full amount, never more, keeps the payment Paid and its reconciliation untouched, and audits the running totals", async () => {
    await tx(async (c) => {
      const { id } = await paidPayment(c);
      const before = await balance(c), paid = await paidRecord(c, id);
      expect(paid[0].s).toBe("PAID");
      await actAs(c, user.dawit);
      const [{ entry }] = (await RETURN(c, id, "60", "RET-1")).rows;
      expect(await fails(c, "SELECT wf_credit_payment($1,(SELECT version FROM payment_requests WHERE id=$1),'FUNDS_RETURNED',40.01,addis_day(now()),'RET-2','Too much',false)", [id])).toMatch(/amount remaining/);
      await RETURN(c, id, "40", "RET-2");
      expect(await fails(c, "SELECT wf_credit_payment($1,(SELECT version FROM payment_requests WHERE id=$1),'FUNDS_RETURNED',0.01,addis_day(now()),'RET-3','Nothing left',false)", [id])).toMatch(/amount remaining/);
      expect(await balance(c)).toBe(before + 100);
      expect(await paidRecord(c, id)).toEqual(paid);
      const audit = (await auditOf(c, id, "FUNDS_RETURNED")).map((a) => a.metadata).sort((x, y) => x.credited_total - y.credited_total);
      expect(audit[0]).toMatchObject({ reference: "RET-1", amount: 60, posted: 60, original_amount: 100, credited_total: 60, net_paid: 40, previous_status: "PAID", new_status: "PAID",
        balance_before: before, balance_after: before + 60, already_in_balance: false, balance_entry_id: entry, authenticated_by: user.kebede, reversed_by: user.dawit });
      expect(audit[1]).toMatchObject({ reference: "RET-2", credited_total: 100, net_paid: 0, balance_before: before + 60, balance_after: before + 100 });
      expect((await rows(c, "SELECT sum(amount)::numeric AS s FROM payment_credits($1)", [id]))[0].s).toBe("100.0000");
    });
  });

  it("requires the receipt details: amount, a date between authentication and today, a reference, a reason, and whether it is already in the balance", async () => {
    await tx(async (c) => {
      const { id } = await paidPayment(c);
      await actAs(c, user.dawit);
      const call = (amount: unknown, date: string | null, ref: unknown, reason: unknown, inBalance: unknown) =>
        fails(c, "SELECT wf_credit_payment($1,(SELECT version FROM payment_requests WHERE id=$1),'FUNDS_RETURNED',$2,$3::date,$4,$5,$6)", [id, amount, date, ref, reason, inBalance]);
      const [{ today, tomorrow, old }] = await rows(c, "SELECT addis_day(now())::text today, (addis_day(now()) + 1)::text tomorrow, (addis_day(now()) - 400)::text old");
      expect(await call(null, today, "R", "Reason ok", false)).toMatch(/amount remaining/);
      expect(await call(0, today, "R", "Reason ok", false)).toMatch(/amount remaining/);
      expect(await call("10.001", today, "R", "Reason ok", false)).toMatch(/amount remaining/);
      expect(await call(10, null, "R", "Reason ok", false)).toMatch(/return date/);
      expect(await call(10, tomorrow, "R", "Reason ok", false)).toMatch(/return date/);
      expect(await call(10, old, "R", "Reason ok", false)).toMatch(/return date/);
      expect(await call(10, today, "  ", "Reason ok", false)).toMatch(/reference/);
      expect(await call(10, today, "R", "", false)).toMatch(/reason/);
      expect(await call(10, today, "R", "Reason ok", null)).toMatch(/return date, reference and amount/);
      expect(await creditEntries(c, id)).toHaveLength(0);
    });
  });

  it("refuses the same return reference twice, whatever its case", async () => {
    await tx(async (c) => {
      const { id } = await paidPayment(c);
      await actAs(c, user.dawit);
      await RETURN(c, id, "10", "BANK-REF-1");
      expect(await fails(c, "SELECT wf_credit_payment($1,(SELECT version FROM payment_requests WHERE id=$1),'FUNDS_RETURNED',10,addis_day(now()),'bank-ref-1','Same again',false)", [id])).toMatch(/already been recorded/);
      expect(await creditEntries(c, id)).toHaveLength(1);
    });
  });

  it("does not move the balance for a return already included in it, and records that it was included", async () => {
    await tx(async (c) => {
      const { id } = await paidPayment(c);
      const before = await balance(c);
      await actAs(c, user.dawit);
      const [{ entry }] = (await RETURN(c, id, "25", "IN-BAL", true)).rows;
      expect(await balance(c)).toBe(before);
      const [credit] = await creditEntries(c, id);
      expect(credit.id).toBe(entry);
      expect(Number(credit.new_balance) - Number(credit.previous_balance)).toBe(0);
      const [audit] = await auditOf(c, id, "FUNDS_RETURNED");
      expect(audit.metadata).toMatchObject({ already_in_balance: true, amount: 25, posted: 0, balance_before: before, balance_after: before, credited_total: 25, net_paid: 75 });
      expect((await rows(c, "SELECT posted FROM payment_credits($1)", [id]))[0].posted).toBe("0.0000");
    });
  });

  it("notifies the payment's people about a return, not the person who recorded it, and keeps the records append-only", async () => {
    await tx(async (c) => {
      const { id } = await paidPayment(c);
      await actAs(c, user.dawit);
      await RETURN(c, id, "10", "NOTE-1", false, null, "Supplier refund");
      const [event] = await asOwner(c, () => rows(c, "SELECT id, payload FROM notification_outbox WHERE request_id=$1 AND event_type='PAYMENT_FUNDS_RETURNED'", [id]));
      expect(event.payload).toMatchObject({ actor_id: user.dawit, reason: "Supplier refund" });
      const to = (await asOwner(c, () => rows(c, "SELECT user_id FROM outbox_recipients($1)", [event.id]))).map((x) => x.user_id);
      expect(to.sort()).toEqual([user.meron, user.kebede].sort());
      await c.query("RESET ROLE");
      for (const sql of ["UPDATE audit_events SET metadata = '{}' WHERE entity_id = $1", "DELETE FROM approval_events WHERE request_id = $1 AND action = 'RECORD_RETURN'",
                         "UPDATE bank_balance_history SET credit_amount = 1 WHERE credit_request_id = $1"]) expect(await fails(c, sql, [id]), sql).toBeTruthy();
    });
  });
});

describe("on the screens", () => {
  it("shows Debit reversed with its own amber badge, apart from Authenticated", () => {
    expect(statusTone("REVERSED")).toBe("amber");
    expect(statusTone("AUTHENTICATED")).toBe("warning");
    expect(STATUS_SHORT.REVERSED).toBe("Debit reversed");
  });
  it("greys out the reversal permission for Accountants on the role screen", () => {
    expect(roleCannotHold("ACCOUNTANT", "payment_request:reverse")).toBe("Accountants cannot reverse payments");
    expect(roleCannotHold("FINANCE_MANAGER", "payment_request:reverse")).toBeNull();
    expect(roleCannotHold("OWNER", "payment_request:reverse")).toBeNull();
  });
  it("adds up full and partial returns into the amount returned and the net payment", () => {
    expect(creditTotals("100.0000", [])).toEqual({ paid: 10000n, returned: 0n, net: 10000n });
    expect(creditTotals("100.0000", [{ amount: "25.5000" }, { amount: "30.2500" }])).toEqual({ paid: 10000n, returned: 5575n, net: 4425n });
    expect(creditTotals("100.0000", [{ amount: "60.0000" }, { amount: "40.0000" }]).net).toBe(0n);
  });
  it("greys out the return permission for Accountants on the role screen", () => {
    expect(roleCannotHold("ACCOUNTANT", "payment_request:record_return")).toBe("Accountants cannot record returned funds");
    expect(roleCannotHold("OWNER", "payment_request:record_return")).toBeNull();
  });
  it("puts the reversal in the timeline with its amount, reason and self-reversal note", () => {
    const at = new Date("2026-12-11T09:00:00Z");
    const approvals: ApprovalRow[] = [
      { id: "1", action: "AUTHORIZE", actor_role: "OWNER", reason: null, occurred_at: at, full_name: "Kebede" },
      { id: "2", action: "REVERSE_DEBIT", actor_role: "OWNER", reason: "Never sent", occurred_at: new Date(at.getTime() + 1000), full_name: "Kebede", correlation_id: "e1", self_reversal: true },
    ];
    const credits = [{ entry_id: "e1", kind: "DEBIT_REVERSAL", amount: "100.0000", posted: "100.0000", received: "2026-12-11", reference: null, reason: "Never sent" }];
    const [, reversal] = requestHistory(approvals, [], credits);
    expect(reversal).toMatchObject({ title: "Debit reversed, account credited", reason: "Never sent", role: "owner", tone: "warning" });
    expect(reversal.detail).toContain("ETB 100.00 credited back to the debit account");
    expect(reversal.detail).toContain("Reversed by the person who authenticated it");
  });
});
