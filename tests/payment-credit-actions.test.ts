import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Client } from "pg";
import type { Tx } from "../src/lib/db";
import { actAs, authorized, AWASH, enterFigure, rows, setupDb, user } from "./helpers";

// The reversal and return actions as the application runs them: the abig_app login, transactions that really commit or roll back, and the
// security log written in a transaction of its own after a refusal. Nothing here is rolled back by the test itself.
const DB = "abig_test_payment_credit_actions";
vi.setConfig({ testTimeout: 60_000 });
const env = vi.hoisted(() => ({ appUrl: "", actingAs: "" }));
class Redirected extends Error { constructor(public url: string) { super("redirect " + url); } }
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }), headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Redirected(url); }, notFound: () => { throw new Redirected("/404"); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/session", () => ({ COOKIE: "x", currentUserId: async () => env.actingAs }));
vi.mock("@/lib/db", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/lib/db")>();
  const { Client: PgClient } = await import("pg");
  return {
    ...real,
    withUser: async <T,>(uid: string, work: (tx: Tx) => Promise<T>): Promise<T> => {
      const c = new PgClient({ connectionString: env.appUrl }); await c.connect();
      try {
        await c.query("BEGIN"); await c.query("SELECT set_config('app.user_id', $1, true)", [uid]);
        const r = await work({ q: async (sql: string, p?: unknown[]) => (await c.query(sql, p as unknown[])).rows } as unknown as Tx);
        await c.query("COMMIT"); return r;
      } catch (e) { await c.query("ROLLBACK").catch(() => {}); throw e; } finally { await c.end(); }
    },
  };
});
const { creditPayment } = await import("../src/app/actions");

let owner: Client;
beforeAll(async () => { const d = await setupDb(DB); owner = d.owner; env.appUrl = d.appUrl; });
afterAll(async () => { await owner?.end(); });

/** Runs on the owner connection and commits. */
async function commit<T>(work: (c: Client) => Promise<T>): Promise<T> {
  await owner.query("BEGIN");
  try { const r = await work(owner); await owner.query("COMMIT"); return r; } catch (e) { await owner.query("ROLLBACK"); throw e; }
}
/** Calls the action as someone and returns where it sent them: ?msg=... on success, ?err=... on a refusal. */
async function act(who: string, fields: Record<string, string>) {
  env.actingAs = who;
  const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.set(k, v);
  try { await creditPayment(f); throw new Error("no redirect"); } catch (e) { if (!(e instanceof Redirected)) throw e; return decodeURIComponent(e.url); }
}
const version = async (id: string) => String((await rows(owner, "SELECT version FROM payment_requests WHERE id=$1", [id]))[0].version);
const balance = async () => Number((await rows(owner, "SELECT current_balance c FROM company_bank_accounts WHERE id=$1", [AWASH]))[0].c);
const logged = (who: string, event: string) => rows(owner, "SELECT detail FROM auth_events WHERE user_id=$1 AND event=$2", [who, event]);

let authenticated: string, paid: string;
beforeAll(async () => {
  await commit(async (c) => {
    await actAs(c, user.meron); await enterFigure(c, AWASH, 1000000);
    paid = (await authorized(c, { account: AWASH, amounts: [100] })).id;
    await actAs(c, user.meron);
    const [d] = await rows(c, "SELECT addis_day(now())::text AS today, week_monday(addis_day(now())) AS monday, current_balance AS closing FROM company_bank_accounts WHERE id=$1", [AWASH]);
    const [{ v: week }] = await rows(c, "SELECT start_reconciliation($1,$2,$3,0) AS v", [AWASH, d.monday, d.closing]);
    await c.query("SELECT match_payment($1,$2,$3,'On the statement')", [week, paid, d.today]);
    await c.query("SELECT submit_reconciliation(id, revision) FROM treasury_weeks WHERE id=$1", [week]);
    await actAs(c, user.dawit); await c.query("SELECT lock_week(id, revision) FROM treasury_weeks WHERE id=$1", [week]);
    authenticated = (await authorized(c, { account: AWASH, amounts: [50] })).id;
  });
});

describe("the reversal and return actions", () => {
  it("refuses an Accountant's reversal; the refusal stays in the security log after the refused transaction rolled back", async () => {
    const before = await balance();
    const out = await act(user.meron, { id: authenticated, version: await version(authenticated), kind: "DEBIT_REVERSAL", amount: "50", reason: "Accountant tries" });
    expect(out).toMatch(/err=Reversing a payment needs the payment reversal permission/);
    const entries = await logged(user.meron, "PAYMENT_REVERSAL_DENIED");
    expect(entries).toHaveLength(1);
    expect(entries[0].detail).toMatch(/Debit reversal refused on PR-\d+/);
    expect(await balance()).toBe(before);
    expect((await rows(owner, "SELECT workflow_state::text s FROM payment_requests WHERE id=$1", [authenticated]))[0].s).toBe("AUTHENTICATED");
    expect(await rows(owner, "SELECT 1 FROM audit_events WHERE entity_id=$1 AND action='DEBIT_REVERSAL'", [authenticated])).toHaveLength(0);
  });

  it("refuses an Accountant's return and an administrator's without a role, and logs both", async () => {
    for (const who of [user.meron, user.admin]) {
      const out = await act(who, { id: paid, version: await version(paid), kind: "FUNDS_RETURNED", amount: "10", date: "2026-01-01", reference: `X-${who}`, reason: "Not allowed" });
      expect(out).toMatch(/err=Recording returned funds needs the record returned funds permission/);
      expect(await logged(who, "PAYMENT_RETURN_DENIED"), who).toHaveLength(1);
    }
    expect(await rows(owner, "SELECT 1 FROM bank_balance_history WHERE credit_request_id=$1", [paid])).toHaveLength(0);
  });

  it("does not log a refusal that is not about permission, such as a wrong amount", async () => {
    const out = await act(user.dawit, { id: authenticated, version: await version(authenticated), kind: "DEBIT_REVERSAL", amount: "49", reason: "Wrong amount typed" });
    expect(out).toMatch(/err=Confirm the amount/);
    expect(await logged(user.dawit, "PAYMENT_REVERSAL_DENIED")).toHaveLength(0);
  });

  it("lets the authenticating Owner record a return and then reverse an unsent payment, each committed once", async () => {
    const before = await balance();
    const today = (await rows(owner, "SELECT addis_day(now())::text d"))[0].d;
    expect(await act(user.kebede, { id: paid, version: await version(paid), kind: "FUNDS_RETURNED", amount: "25.50", date: today, reference: "RET-OWNER", reason: "Supplier refund", in_balance: "" }))
      .toMatch(/msg=Returned funds recorded/);
    expect(await act(user.kebede, { id: authenticated, version: await version(authenticated), kind: "DEBIT_REVERSAL", amount: "50", reason: "Never sent" })).toMatch(/msg=Debit reversed/);
    expect(await balance()).toBe(before + 75.5);
    // A second submission of the same reversal form (a double click) changes nothing more.
    expect(await act(user.kebede, { id: authenticated, version: String(Number(await version(authenticated)) - 1), kind: "DEBIT_REVERSAL", amount: "50", reason: "Never sent" })).toMatch(/err=/);
    expect(await balance()).toBe(before + 75.5);
    const audit = await rows(owner, "SELECT action, metadata->>'self_reversal' AS self FROM audit_events WHERE entity_id = ANY($1) AND action IN ('DEBIT_REVERSAL','FUNDS_RETURNED') ORDER BY action", [[paid, authenticated]]);
    expect(audit).toEqual([{ action: "DEBIT_REVERSAL", self: "true" }, { action: "FUNDS_RETURNED", self: "true" }]);
    expect(await logged(user.kebede, "PAYMENT_REVERSAL_DENIED")).toHaveLength(0);
  });
});
