import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import { actAs, authorized, AWASH, enterFigure, fails, integritySql, mk, rows, setupDb, urlFor, user } from "./helpers";

const root = fileURLToPath(new URL("..", import.meta.url));

// The three payment-credit migrations on a database that is already in use: built to the migration before them, with payments in every state,
// then upgraded by the real runner (ops/migrate.mjs), as production would be.
const DB = "abig_test_reversal_upgrade";
const dir = join(root, "prisma/migrations"), ALL = readdirSync(dir).filter((x) => !x.endsWith(".toml")).sort();
const NEW = ["20261211000000_payment_credit_values", "20261211000100_payment_credits", "20261211000200_payment_reversal_controls"];
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const run = (...a: string[]) => {
  const r = spawnSync(process.execPath, [join(root, "ops/migrate.mjs"), ...a],
    { env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, MIGRATION_DATABASE_URL: urlFor(DB) } as unknown as NodeJS.ProcessEnv, encoding: "utf8" });
  return { status: r.status, out: r.stdout + r.stderr };
};

let owner: Client;
let authenticated: string, paid: string, cancelled: string;
let before: { balance: number; states: Record<string, string>; debits: number; audit: number; approvals: number; lines: number };
const snapshot = async () => ({
  balance: Number((await rows(owner, "SELECT current_balance c FROM company_bank_accounts WHERE id=$1", [AWASH]))[0].c),
  states: Object.fromEntries((await rows(owner, "SELECT id, workflow_state::text s FROM payment_requests WHERE id = ANY($1)", [[authenticated, paid, cancelled]])).map((r) => [r.id, r.s])),
  debits: (await rows(owner, "SELECT count(*)::int n FROM bank_balance_history WHERE request_id IS NOT NULL"))[0].n,
  audit: (await rows(owner, "SELECT count(*)::int n FROM audit_events"))[0].n,
  approvals: (await rows(owner, "SELECT count(*)::int n FROM approval_events"))[0].n,
  lines: (await rows(owner, "SELECT count(*)::int n FROM reconciliation_lines"))[0].n,
});

beforeAll(async () => {
  owner = (await setupDb(DB, { before: NEW[0] })).owner;
  // The runner's record, as on a database that the runner built.
  await owner.query("CREATE TABLE schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())");
  for (const m of ALL.filter((x) => x < NEW[0])) await owner.query("INSERT INTO schema_migrations (name, checksum) VALUES ($1,$2)", [m, sha(readFileSync(join(dir, m, "migration.sql"), "utf8"))]);
  // Live data on the old schema: one payment paid through a locked week, one authenticated and not yet sent, one cancelled.
  await owner.query("BEGIN");
  await actAs(owner, user.meron); await enterFigure(owner, AWASH, 1000000);
  paid = (await authorized(owner, { account: AWASH, amounts: [100] })).id;
  await actAs(owner, user.meron);
  const [d] = await rows(owner, "SELECT addis_day(now())::text AS today, week_monday(addis_day(now())) AS monday, current_balance AS closing FROM company_bank_accounts WHERE id=$1", [AWASH]);
  const [{ v: week }] = await rows(owner, "SELECT start_reconciliation($1,$2,$3,0) AS v", [AWASH, d.monday, d.closing]);
  await owner.query("SELECT match_payment($1,$2,$3,'On the statement')", [week, paid, d.today]);
  await owner.query("SELECT submit_reconciliation(id, revision) FROM treasury_weeks WHERE id=$1", [week]);
  await actAs(owner, user.dawit); await owner.query("SELECT lock_week(id, revision) FROM treasury_weeks WHERE id=$1", [week]);
  authenticated = (await authorized(owner, { account: AWASH, amounts: [40] })).id;
  await actAs(owner, user.meron);
  cancelled = await mk(owner, user.meron, { account: AWASH, amounts: [10] });
  await owner.query("SELECT wf_cancel($1, (SELECT version FROM payment_requests WHERE id=$1), 'Not needed')", [cancelled]);
  await owner.query("COMMIT");
  before = await snapshot();
});
afterAll(async () => { await owner?.end(); });

describe("upgrading a database in use", () => {
  it("has none of the three migrations before the upgrade", async () => {
    expect((await rows(owner, "SELECT to_regprocedure('public.wf_credit_payment(uuid,integer,text,numeric,date,text,text,boolean)') IS NULL AS absent"))[0].absent).toBe(true);
    const status = run("--status");
    expect(status.status, status.out).toBe(0);
  });

  it("applies all three in order with the real runner, and a second run applies nothing", async () => {
    const first = run();
    expect(first.status, first.out).toBe(0);
    const applied = (await rows(owner, "SELECT name FROM schema_migrations WHERE name = ANY($1) ORDER BY name", [NEW])).map((r) => r.name);
    expect(applied).toEqual(NEW);
    const again = run();
    expect(again.status, again.out).toBe(0);
    expect((await rows(owner, "SELECT count(*)::int n FROM schema_migrations"))[0].n).toBe(ALL.length);
  });

  it("leaves every existing payment, balance, debit, reconciliation line and audit entry as it was", async () => {
    expect(await snapshot()).toEqual(before);
    expect(before.states).toEqual({ [paid]: "PAID", [authenticated]: "AUTHENTICATED", [cancelled]: "CANCELLED" });
    const bad = (await owner.query(integritySql())).rows.filter((r) => Number(r.violations) > 0);
    expect(bad).toEqual([]);
  });

  it("gives Finance Managers and Owners the two new permissions, and no Accountant", async () => {
    const held = await rows(owner, `SELECT p.code, string_agg(r.code, ',' ORDER BY r.code) AS roles FROM permissions p JOIN role_permissions rp ON rp.permission_id = p.id
                                    JOIN roles r ON r.id = rp.role_id WHERE p.code IN ('payment_request:reverse','payment_request:record_return') GROUP BY p.code ORDER BY p.code`);
    expect(held).toEqual([{ code: "payment_request:record_return", roles: "FINANCE_MANAGER,OWNER" }, { code: "payment_request:reverse", roles: "FINANCE_MANAGER,OWNER" }]);
  });

  it("reverses a payment authenticated before the upgrade and records a return on one paid before it", async () => {
    await owner.query("BEGIN");
    try {
      await owner.query("SET LOCAL ROLE abig_app");
      await actAs(owner, user.meron);
      expect(await fails(owner, "SELECT wf_credit_payment($1,(SELECT version FROM payment_requests WHERE id=$1),'DEBIT_REVERSAL',40,NULL,NULL,'Accountant',false)", [authenticated])).toMatch(/permission/);
      await actAs(owner, user.kebede);   // the Owner who authenticated both
      await owner.query("SELECT wf_credit_payment($1,(SELECT version FROM payment_requests WHERE id=$1),'DEBIT_REVERSAL',40,NULL,NULL,'Never sent, found after the upgrade',false)", [authenticated]);
      await owner.query("SELECT wf_credit_payment($1,(SELECT version FROM payment_requests WHERE id=$1),'FUNDS_RETURNED',30,addis_day(now()),'UP-1','Returned after the upgrade',false)", [paid]);
      await owner.query("RESET ROLE");
      const after = await snapshot();
      expect(after.balance).toBe(before.balance + 70);
      expect(after.states).toEqual({ [paid]: "PAID", [authenticated]: "REVERSED", [cancelled]: "CANCELLED" });
      const audit = await rows(owner, "SELECT action, metadata->>'self_reversal' AS self FROM audit_events WHERE action IN ('DEBIT_REVERSAL','FUNDS_RETURNED') ORDER BY action");
      expect(audit).toEqual([{ action: "DEBIT_REVERSAL", self: "true" }, { action: "FUNDS_RETURNED", self: "true" }]);
    } finally { await owner.query("ROLLBACK"); }
  });
});
