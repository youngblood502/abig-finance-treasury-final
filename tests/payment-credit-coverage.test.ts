import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import { actAs, authorized, AWASH, BERBERO, CBE, fails, fn, rows, setupDb, user } from "./helpers";
import type { Tx } from "../src/lib/db";
import { auditRows } from "../src/lib/reports";

// 1. Both new permissions, for every seeded person, on each paying company's payments.
// 2. A return the bank balance already shows is never counted twice: the "already included" choice, and the weekly reconciliation that refuses
//    a week whose system balance counted it twice.
let owner: Client;
let mon: string;
beforeAll(async () => {
  owner = (await setupDb("abig_test_payment_credit_coverage")).owner;
  mon = (await rows(owner, "SELECT week_monday(addis_day(clock_timestamp()))::text AS d"))[0].d;
});
afterAll(async () => { await owner?.end(); });

async function tx<T>(f: (c: Client) => Promise<T>): Promise<T> {
  await owner.query("BEGIN");
  try { return await f(owner); } finally { await owner.query("ROLLBACK"); }
}
const may = async (c: Client, who: string, id: string) => {
  await actAs(c, who);
  const [r] = await rows(c, "SELECT app_can_reverse($1) AS reverse, app_can_record_return($1) AS ret", [id]);
  return [r.reverse, r.ret];
};
const balance = async (c: Client, account: string) => Number((await rows(c, "SELECT current_balance c FROM company_bank_accounts WHERE id = $1", [account]))[0].c);

describe("who holds the two permissions, company by company", () => {
  // ASKU: Meron and Lidya are Accountants, Dawit the Finance Manager, Kebede the Owner, Yared holds all three roles.
  // Berbero: Nardos and Tigist are Accountants, Fikru the Finance Manager, Hana the Owner. BEES (Abebe, Samuel) owns the shared CBE account Berbero pays from.
  // Daily Mart: Bereket. Selam: group reporting. Admin: a system administrator with no company role.
  const everyone = ["admin", "meron", "lidya", "hana", "tigist", "samuel", "abebe", "bereket", "selam", "dawit", "kebede", "yared", "nardos", "fikru"] as const;
  it.each([
    ["ASKU", ["dawit", "kebede", "yared"]],
    ["Berbero", ["fikru", "hana"]],
  ] as const)("%s's payment: only its own Finance Managers and Owners may reverse or record a return", async (company, allowed) => {
    await tx(async (c) => {
      if (company === "Berbero") { await actAs(c, user.samuel); await c.query("SELECT record_opening_balance($1, 3000000)", [CBE]); }
      else { await actAs(c, user.meron); await c.query("SELECT record_opening_balance($1, 1000000)", [AWASH]); }
      const { id } = await authorized(c, company === "Berbero" ? { company: BERBERO, amounts: [500] } : { account: AWASH, amounts: [500] });
      await c.query("SET LOCAL ROLE abig_app");
      const result: Record<string, boolean[]> = {};
      for (const who of everyone) result[who] = await may(c, user[who], id);
      const expected = Object.fromEntries(everyone.map((who) => [who, (allowed as readonly string[]).includes(who) ? [true, true] : [false, false]]));
      expect(result).toEqual(expected);
    });
  });

  it("Berbero's Finance Manager reverses a Berbero payment and its authenticating Owner records nothing twice; ASKU's people and BEES's owner are refused", async () => {
    await tx(async (c) => {
      await actAs(c, user.samuel); await c.query("SELECT record_opening_balance($1, 3000000)", [CBE]);
      const first = (await authorized(c, { company: BERBERO, amounts: [500] })).id;
      const second = (await authorized(c, { company: BERBERO, amounts: [300] })).id;
      await c.query("SET LOCAL ROLE abig_app");
      const sql = "SELECT wf_credit_payment($1,(SELECT version FROM payment_requests WHERE id=$1),'DEBIT_REVERSAL',$2,NULL,NULL,$3,false)";
      for (const who of [user.dawit, user.kebede, user.abebe, user.nardos]) {
        await actAs(c, who);
        expect(await fails(c, sql, [first, 500, "Not this company's"]), who).toMatch(/payment reversal permission/);
      }
      await actAs(c, user.fikru); await c.query(sql, [first, 500, "Berbero Finance Manager: never sent"]);
      await actAs(c, user.hana); await c.query(sql, [second, 300, "Berbero Owner reverses her own authentication"]);
      await c.query("RESET ROLE");
      expect(await balance(c, CBE)).toBe(3000000);
      const audit = await rows(c, "SELECT metadata->>'reversed_by' AS who, metadata->>'reversed_by_role' AS role, metadata->>'self_reversal' AS self, company_id FROM audit_events WHERE action='DEBIT_REVERSAL' ORDER BY metadata->>'amount'");
      expect(audit).toEqual([
        { who: user.hana, role: "OWNER", self: "true", company_id: BERBERO },
        { who: user.fikru, role: "FINANCE_MANAGER", self: "false", company_id: BERBERO },
      ]);
    });
  });
});

// ---------- The weekly treasury around a return ----------
const clockSql = (c: Client, expr: string) => c.query(`CREATE OR REPLACE FUNCTION treasury_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS $f$ SELECT ${expr} $f$`);
const day = (offset: number) => { const d = new Date(mon + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + offset); return d.toISOString().slice(0, 10); };
const at = (c: Client, offset: number, time = "09:00") => clockSql(c, `'${day(offset)}T${time}:00+03:00'::timestamptz`);
const revision = async (c: Client, week: string) => Number((await rows(c, "SELECT revision r FROM treasury_weeks WHERE id = $1", [week]))[0].r);
const summary = async (c: Client, week: string) => (await rows(c, "SELECT * FROM reconciliation_summary($1)", [week]))[0];
const RETURN = "SELECT wf_credit_payment($1,(SELECT version FROM payment_requests WHERE id=$1),'FUNDS_RETURNED',$2,$3::date,$4,$5,$6)";

/** Week 1: Awash opened at 1,000,000, a 100 payment authenticated, matched and locked (Paid). Week 2 opened at 999,900. */
async function paidThenNextWeek(c: Client) {
  await at(c, 0, "08:30"); await actAs(c, user.meron); await c.query("SELECT record_opening_balance($1, 1000000)", [AWASH]);
  const { id } = await authorized(c, { account: AWASH, amounts: [100] });
  await actAs(c, user.meron);
  const w1 = await fn(c, "start_reconciliation", AWASH, day(0), 999900, 0) as string;
  await fn(c, "match_payment", w1, id, day(6), "Payment on the statement");
  await fn(c, "submit_reconciliation", w1, await revision(c, w1), {}, null);
  await actAs(c, user.dawit); await c.query("SELECT lock_week($1,$2)", [w1, await revision(c, w1)]);
  expect((await rows(c, "SELECT workflow_state::text s FROM payment_requests WHERE id=$1", [id]))[0].s).toBe("PAID");
  await at(c, 7, "08:30"); await actAs(c, user.meron); await c.query("SELECT record_opening_balance($1, 999900)", [AWASH]);
  return id;
}

describe("a return the bank balance already shows", () => {
  it("recorded as already included: the balance does not move, and the week reconciles with no difference", async () => {
    await tx(async (c) => {
      const id = await paidThenNextWeek(c);
      // Tuesday: 60 comes back, and a balance check picks it up as a deposit.
      await at(c, 8); await actAs(c, user.meron); await c.query("SELECT record_balance_check($1, 999960)", [AWASH]);
      expect(await balance(c, AWASH)).toBe(999960);
      await actAs(c, user.dawit);
      await c.query(RETURN, [id, 60, day(8), "RET-60", "Supplier returned the excess", true]);
      expect(await balance(c, AWASH)).toBe(999960);
      // Recording it again is refused: under the same reference (whatever its case), and as more than the 40 still returnable.
      expect(await fails(c, RETURN, [id, 10, day(8), "ret-60", "Again", false])).toMatch(/already been recorded/);
      expect(await fails(c, RETURN, [id, 60, day(8), "RET-60-B", "Again under another reference", false])).toMatch(/amount remaining/);
      expect(await balance(c, AWASH)).toBe(999960);
      // The statement for week 2: closing 999,960 with a 60 deposit.
      await actAs(c, user.meron);
      const w2 = await fn(c, "start_reconciliation", AWASH, day(7), 999960, 60) as string;
      const s = await summary(c, w2);
      expect([Number(s.balance_difference), Number(s.deposit_difference)]).toEqual([0, 0]);
      await fn(c, "submit_reconciliation", w2, await revision(c, w2), {}, null);
      await actAs(c, user.dawit); await c.query("SELECT lock_week($1,$2)", [w2, await revision(c, w2)]);
    });
  });

  it("recorded as new money although a balance check already counted it: the week's reconciliation shows the double count and refuses to be sent", async () => {
    await tx(async (c) => {
      const id = await paidThenNextWeek(c);
      await at(c, 8); await actAs(c, user.meron); await c.query("SELECT record_balance_check($1, 999960)", [AWASH]);
      await actAs(c, user.dawit);
      await c.query(RETURN, [id, 60, day(8), "RET-60", "Wrongly left unticked", false]);
      expect(await balance(c, AWASH)).toBe(1000020);   // counted twice in the system balance
      await actAs(c, user.meron);
      const w2 = await fn(c, "start_reconciliation", AWASH, day(7), 999960, 60) as string;
      const s = await summary(c, w2);
      expect(Number(s.balance_difference)).toBe(-60);
      expect(await fails(c, "SELECT submit_reconciliation($1,$2,$3,$4)", [w2, await revision(c, w2), {}, null])).toBeTruthy();
      expect((await rows(c, "SELECT status::text s FROM treasury_weeks WHERE id=$1", [w2]))[0].s).not.toBe("LOCKED");
    });
  });

  it("recorded as new money when no check has seen it yet: credited once, and the week reconciles", async () => {
    await tx(async (c) => {
      const id = await paidThenNextWeek(c);
      await at(c, 8); await actAs(c, user.dawit);
      await c.query(RETURN, [id, 60, day(8), "RET-60", "Supplier returned the excess", false]);
      expect(await balance(c, AWASH)).toBe(999960);
      await actAs(c, user.meron);
      const w2 = await fn(c, "start_reconciliation", AWASH, day(7), 999960, 60) as string;
      const s = await summary(c, w2);
      expect([Number(s.balance_difference), Number(s.deposit_difference)]).toEqual([0, 0]);
    });
  });
});

describe("who reads a reversal's or a return's audit entry", () => {
  const read = (c: Client) => ({ q: async (sql: string, p?: unknown[]) => (await c.query(sql, p)).rows }) as unknown as Tx;
  const entries = async (c: Client, who: string) => {
    await actAs(c, who);
    return (await auditRows(read(c), { q: null })).filter((e) => e.action === "DEBIT_REVERSAL" || e.action === "FUNDS_RETURNED");
  };
  const access = async (c: Client, who: string, account: string) => { await actAs(c, who); return (await rows(c, "SELECT app_account_access($1) AS a", [account]))[0].a; };

  it("a company's Owners read them in full, other people as before, and a shared account's balances stay with the account's own company", async () => {
    await tx(async (c) => {
      await actAs(c, user.meron); await c.query("SELECT record_opening_balance($1, 1000000)", [AWASH]);
      await actAs(c, user.samuel); await c.query("SELECT record_opening_balance($1, 3000000)", [CBE]);
      const asku = (await authorized(c, { account: AWASH, amounts: [500] })).id;
      const berbero = (await authorized(c, { company: BERBERO, amounts: [300] })).id;
      await c.query("SET LOCAL ROLE abig_app");
      const sql = "SELECT wf_credit_payment($1,(SELECT version FROM payment_requests WHERE id=$1),'DEBIT_REVERSAL',$2,NULL,NULL,$3,false)";
      await actAs(c, user.dawit); await c.query(sql, [asku, 500, "ASKU: never sent"]);
      await actAs(c, user.fikru); await c.query(sql, [berbero, 300, "Berbero: never sent"]);

      // ASKU's Owner reads Dawit's reversal in full; ASKU owns the Awash account, so its balances show to whoever has full access to it.
      const kebede = await entries(c, user.kebede);
      expect(kebede).toHaveLength(1);
      expect(kebede[0]).toMatchObject({ entity_id: asku, actor: expect.any(String), metadata: expect.objectContaining({ reason: "ASKU: never sent", reversed_by: user.dawit }) });
      expect("balance_before" in (kebede[0].metadata ?? {})).toBe(await access(c, user.kebede, AWASH) === "FULL");

      // Berbero's Owner reads Fikru's reversal in full, but the CBE account belongs to BEES: its balances are left out.
      const hana = await entries(c, user.hana);
      expect(hana).toHaveLength(1);
      expect(hana[0]).toMatchObject({ entity_id: berbero, metadata: expect.objectContaining({ reason: "Berbero: never sent", amount: expect.anything(), self_reversal: false }) });
      expect(await access(c, user.hana, CBE)).not.toBe("FULL");
      expect(hana[0].metadata).not.toHaveProperty("balance_before");
      expect(hana[0].metadata).not.toHaveProperty("balance_after");
      expect(hana[0].metadata).not.toHaveProperty("balance_entry_id");
      // So does Berbero's Finance Manager, who did it: the balances are BEES's.
      expect((await entries(c, user.fikru))[0].metadata).not.toHaveProperty("balance_before");
      // BEES's owner can see the account in full, but the entry is Berbero's: no row.
      expect(await entries(c, user.abebe)).toEqual([]);
      // An administrator reads everything, balances included.
      const admin = await entries(c, user.admin);
      expect(admin.find((e) => e.entity_id === berbero)?.metadata).toHaveProperty("balance_before");
      // Accountants still read none of them; Owners of one company none of another's.
      expect(await entries(c, user.meron)).toEqual([]);
      expect(await entries(c, user.nardos)).toEqual([]);
      expect((await entries(c, user.hana)).map((e) => e.entity_id)).toEqual([berbero]);
      // Owners read other audit entries exactly as before.
      await actAs(c, user.kebede);
      const others = (await rows(c, "SELECT count(*)::int n FROM audit_events WHERE action NOT IN ('DEBIT_REVERSAL','FUNDS_RETURNED') AND actor_id <> $1", [user.kebede]))[0].n;
      await c.query("RESET ROLE");
      const before = (await rows(c, `SELECT count(*)::int n FROM audit_events e WHERE action NOT IN ('DEBIT_REVERSAL','FUNDS_RETURNED') AND actor_id <> $1
        AND company_id IN (SELECT m.company_id FROM company_memberships m JOIN membership_roles mr ON mr.membership_id = m.id JOIN roles r ON r.id = mr.role_id
                            WHERE m.user_id = $1 AND m.revoked_at IS NULL AND r.code = 'FINANCE_MANAGER')`, [user.kebede]))[0].n;
      expect(others).toBe(before);
    });
  });
});
