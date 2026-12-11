import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import { compactEtb, monthLabel, niceMax, pct, ticks } from "../src/lib/chart";
import { ACTIVITY_MONTHS, cashParts, monthlyActivity, recentDecisions, recentRequests, requestCounts, STATE_ORDER, upcomingObligations } from "../src/lib/dashboard";
import type { Tx } from "../src/lib/db";
import { actAs, ASKU, authorized, AWASH, BD_ETHIO, BERBERO, fn, mk, rows, S_ETHIO_ID, setupDb, user } from "./helpers";

// The financial overview on the dashboard: what each figure counts, that the company switcher narrows it and can never widen it, and that a
// group reporter sees amounts and states but never a payee or who decided.

describe("chart helpers", () => {
  it("rounds an axis up to a clean top, with clean ticks", () => {
    expect([niceMax(0), niceMax(7), niceMax(12), niceMax(240), niceMax(4_600_000)]).toEqual([1, 10, 20, 250, 5_000_000]);
    expect(ticks(5_000_000)).toEqual([0, 1_000_000, 2_000_000, 3_000_000, 4_000_000, 5_000_000]);
    expect(ticks(2_000_000)).toEqual([0, 500_000, 1_000_000, 1_500_000, 2_000_000]);
    expect(ticks(250)).toEqual([0, 50, 100, 150, 200, 250]);
  });
  it("keeps a bar inside its track", () => { expect([pct(5, 10), pct(20, 10), pct(-1, 10), pct(1, 0)]).toEqual(["50%", "100%", "0%", "0%"]); });
  it("writes compact ETB for axes only", () => { expect([compactEtb(0), compactEtb(950), compactEtb(1_250_000)]).toEqual(["ETB 0", "ETB 950", "ETB 1.3M"]); });
  it("names months", () => { expect([monthLabel("2026-11"), monthLabel("2026-06", true)]).toEqual(["Nov 2026", "Jun"]); });
  it("splits a recorded balance into available, reserved and buffer, and never invents a negative part", () => {
    expect(cashParts({ current_balance: "1000", reserved_balance: "300", available_balance: "600" })).toEqual({ current: 1000, reserved: 300, buffer: 100, available: 600 });
    expect(cashParts({ current_balance: "100", reserved_balance: "300", available_balance: "-250" })).toEqual({ current: 100, reserved: 300, buffer: 0, available: 0 });
  });
  it("lists every workflow state once, in workflow order", () => { expect(STATE_ORDER).toEqual(["DRAFT", "SCHEDULED", "RESERVED", "VERIFIED", "AUTHENTICATED", "PAID", "REJECTED", "CANCELLED", "REVERSED"]); });
});

describe("the overview's figures, as the application role", () => {
  let owner: Client; let as: Awaited<ReturnType<typeof setupDb>>["as"];
  let resubmitted: string, waitingVerify: string, askuPaid: string, berberoPaid: string;
  let soon: string, later: string, berberoSoon: string, today: string;
  const day = (offset: number) => { const d = new Date(today + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + offset); return d.toISOString().slice(0, 10); };
  const tx = (c: Client): Tx => ({ q: async (sql, p) => (await c.query(sql, p as unknown[])).rows });
  const thisMonth = async (c: Client, company: string | null) => (await monthlyActivity(tx(c), company)).at(-1)!;

  beforeAll(async () => {
    const d = await setupDb("abig_test_dashboard_overview"); owner = d.owner; as = d.as;
    await owner.query("BEGIN");
    await actAs(owner, user.meron);
    await fn(owner, "record_opening_balance", AWASH, 1000000);
    // Submitted, returned and submitted again: it is first submitted once.
    resubmitted = await mk(owner, user.meron, { amounts: [1000] });
    const v = await fn(owner, "wf_submit", resubmitted);
    await actAs(owner, user.dawit); await fn(owner, "wf_return", resubmitted, v, "Wrong invoice");
    await actAs(owner, user.meron); await fn(owner, "wf_submit", resubmitted);
    waitingVerify = await mk(owner, user.meron, { amounts: [3000] }); await fn(owner, "wf_submit", waitingVerify);
    await mk(owner, user.meron, { amounts: [2000] });                                                // a draft: never submitted
    askuPaid = (await authorized(owner, { amounts: [50000] })).id;                                   // debited, not paid
    berberoPaid = (await authorized(owner, { company: BERBERO, amounts: [70000] })).id;
    // Scheduled obligations with known amounts and dates, scheduled through wf_schedule exactly as the screen does (only the creator, after today,
    // on or before the first due date). ASKU: one within the next 30 days and one beyond them; Berbero: one within them.
    today = (await rows(owner, "SELECT addis_day(clock_timestamp())::text AS d"))[0].d;
    await actAs(owner, user.meron);
    soon = await mk(owner, user.meron, { amounts: [7700], dues: [day(20)] }); await fn(owner, "wf_schedule", soon, day(10));
    later = await mk(owner, user.meron, { amounts: [1100, 900], dues: [day(50), day(60)] }); await fn(owner, "wf_schedule", later, day(45));
    await actAs(owner, user.nardos);
    berberoSoon = await mk(owner, user.nardos, { company: BERBERO, supplier: S_ETHIO_ID, bank: BD_ETHIO, amounts: [8800], dues: [day(15)] }); await fn(owner, "wf_schedule", berberoSoon, day(5));
    await owner.query("COMMIT");
  });
  afterAll(async () => { await owner?.end(); });

  it("covers the last months, the current one last", async () => {
    await as(user.admin, async (c) => {
      const m = await monthlyActivity(tx(c), null);
      expect(m).toHaveLength(ACTIVITY_MONTHS);
      const now = (await c.query("SELECT to_char(now() AT TIME ZONE 'Africa/Addis_Ababa', 'YYYY-MM') AS m")).rows[0].m;
      expect(m.at(-1)!.month).toBe(now);
    });
  });
  it("counts a request as submitted once, however often it was resubmitted, and never a draft", async () => {
    await as(user.admin, async (c) => {
      const m = await thisMonth(c, null);
      expect(m.submitted_n).toBe(4);                                                               // resubmitted, waitingVerify, and the two authorized ones
      expect(Number(m.submitted_amount)).toBe(1000 + 3000 + 50000 + 70000);
    });
  });
  it("counts as authenticated only what was debited, and as paid only what reconciliation confirmed", async () => {
    await as(user.admin, async (c) => {
      const m = await thisMonth(c, null);
      expect([m.authenticated_n, Number(m.authenticated_amount)]).toEqual([2, 120000]);
      expect([m.paid_n, Number(m.paid_amount)]).toEqual([0, 0]);
    });
  });
  it("follows the company switcher, and a forged choice of another company shows nothing", async () => {
    await as(user.admin, async (c) => { expect(Number((await thisMonth(c, BERBERO)).authenticated_amount)).toBe(70000); });
    await as(user.kebede, async (c) => { expect(Number((await thisMonth(c, null)).authenticated_amount)).toBe(50000); });
    await as(user.meron, async (c) => {
      const m = await thisMonth(c, BERBERO);
      expect([m.submitted_n, m.authenticated_n, m.paid_n]).toEqual([0, 0, 0]);
      expect(await upcomingObligations(tx(c), BERBERO)).toEqual([]);
      expect(await recentRequests(tx(c), BERBERO)).toEqual([]);
      expect(await recentDecisions(tx(c), BERBERO)).toEqual([]);
    });
  });
  it("lists due installments only of requests that hold reserved funds, and never another company's", async () => {
    await as(user.dawit, async (c) => {
      const o = (await upcomingObligations(tx(c), null)).filter((x) => x.kind === "DUE");
      expect(o.every((x) => ["RESERVED", "VERIFIED"].includes(x.workflow_state))).toBe(true);
      expect(o.map((x) => x.request_id)).toContain(waitingVerify);
      expect(o.map((x) => x.request_id)).not.toContain(askuPaid);                                  // authenticated: debited, no longer an obligation
      expect(o.map((x) => x.request_id)).not.toContain(berberoPaid);
    });
  });
  it("shows recent requests and decisions with payees and names to the company's own people", async () => {
    await as(user.kebede, async (c) => {
      const r = await recentRequests(tx(c), null);
      expect(r.length).toBeGreaterThan(0); expect(r.every((x) => x.company === "ASKU PLC" && x.payee !== null)).toBe(true);
      const d = await recentDecisions(tx(c), null);
      expect(d.length).toBeGreaterThan(0); expect(d.every((x) => x.actor !== null)).toBe(true);
      expect(d.map((x) => x.request_id)).not.toContain(berberoPaid);
    });
  });
  it("a group reporter sees amounts and states, never a payee or who decided", async () => {
    await as(user.selam, async (c) => {
      const r = await recentRequests(tx(c), null), d = await recentDecisions(tx(c), null), o = await upcomingObligations(tx(c), null);
      expect(r.length + d.length).toBeGreaterThan(0);
      expect(r.every((x) => x.payee === null)).toBe(true);
      expect(d.every((x) => x.actor === null)).toBe(true);
      expect(o.every((x) => x.payee === null)).toBe(true);
    });
  });
  describe("scheduled obligations, from a known fixture", () => {
    // Independently of lib/dashboard.ts: what the base table holds for the scheduled requests this person may see.
    const independent = async (c: Client, company: string | null) => (await c.query(
      "SELECT count(*)::int AS n, COALESCE(sum(total_amount), 0)::numeric AS amount FROM payment_requests WHERE workflow_state = 'SCHEDULED' AND ($1::uuid IS NULL OR debtor_company_id = $1)", [company])).rows[0];
    const kpi = async (c: Client, company: string | null) => { const s = (await requestCounts(tx(c), company)).find((x) => x.state === "SCHEDULED"); return { n: s?.n ?? 0, amount: Number(s?.amount ?? 0) }; };

    it("the KPI counts every scheduled request with its full amount, matching an independent query", async () => {
      await as(user.admin, async (c) => {
        expect(await kpi(c, null)).toEqual({ n: 3, amount: 7700 + 2000 + 8800 });
        const ind = await independent(c, null); expect({ n: ind.n, amount: Number(ind.amount) }).toEqual(await kpi(c, null));
      });
    });
    it("follows the company switcher: each company counts only its own, and a forged choice counts nothing", async () => {
      await as(user.admin, async (c) => {
        expect(await kpi(c, ASKU)).toEqual({ n: 2, amount: 9700 });
        expect(await kpi(c, BERBERO)).toEqual({ n: 1, amount: 8800 });
      });
      await as(user.meron, async (c) => {
        expect(await kpi(c, null)).toEqual({ n: 2, amount: 9700 });
        const ind = await independent(c, null); expect({ n: ind.n, amount: Number(ind.amount) }).toEqual({ n: 2, amount: 9700 });
        expect(await kpi(c, BERBERO)).toEqual({ n: 0, amount: 0 });
        expect((await upcomingObligations(tx(c), BERBERO)).filter((o) => o.kind === "SCHEDULED")).toEqual([]);
      });
      await as(user.nardos, async (c) => { expect(await kpi(c, null)).toEqual({ n: 1, amount: 8800 }); });
    });
    it("lists those submitted within 30 days by their date, with the amount, and leaves out later ones", async () => {
      await as(user.meron, async (c) => {
        const s = (await upcomingObligations(tx(c), null)).filter((o) => o.kind === "SCHEDULED");
        expect(s.map((o) => [o.request_id, o.date, Number(o.amount), o.workflow_state])).toEqual([[soon, day(10), 7700, "SCHEDULED"]]);
        expect(s.map((o) => o.request_id)).not.toContain(later);                                        // submitted in 45 days: outside the window
        expect(s[0].payee).not.toBeNull();
      });
      await as(user.admin, async (c) => {
        const s = (await upcomingObligations(tx(c), null)).filter((o) => o.kind === "SCHEDULED");
        expect(s.map((o) => o.request_id).sort()).toEqual([soon, berberoSoon].sort());
      });
    });
    it("is never counted as reserved, approved or paid", async () => {
      await as(user.admin, async (c) => {
        const states = (await requestCounts(tx(c), null)).map((x) => x.state);
        const m = await thisMonth(c, null);
        expect(states).toContain("SCHEDULED");
        expect(m.submitted_n).toBe(4); expect(m.authenticated_n).toBe(2); expect(m.paid_n).toBe(0);   // unchanged by the three scheduled requests
        const reserved = (await c.query("SELECT count(*)::int AS n FROM payment_requests WHERE id = ANY($1) AND workflow_state IN ('RESERVED','VERIFIED','AUTHENTICATED','PAID')", [[soon, later, berberoSoon]])).rows[0].n;
        expect(reserved).toBe(0);
      });
    });
    it("a group reporter sees the scheduled amounts but not who is paid", async () => {
      await as(user.selam, async (c) => {
        const s = (await upcomingObligations(tx(c), null)).filter((o) => o.kind === "SCHEDULED");
        const ind = await independent(c, null);
        expect((await kpi(c, null)).n).toBe(ind.n);
        expect(s.every((o) => o.payee === null)).toBe(true);
      });
    });
  });
  it("a draft stays private to its creator in every list", async () => {
    await as(user.lidya, async (c) => {
      expect((await recentRequests(tx(c), null)).every((x) => x.workflow_state !== "DRAFT")).toBe(true);
    });
    expect(ASKU).toBeTruthy(); expect(resubmitted).toBeTruthy();
  });
});
