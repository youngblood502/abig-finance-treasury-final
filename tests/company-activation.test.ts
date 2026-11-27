import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Tx } from "../src/lib/db";
import { companyList, companyStatus, joinableCompanies, type AdminCompany } from "../src/lib/admin";
import { requestFormOptions } from "../src/lib/requests";
import { PHASE_2, actAs, ACTIVATE, ASKU, AWASH, BERBERO, CBE, DEACTIVATE, fails, fn, integritySql, mk, REACTIVATE, rows, setupDb, urlFor, user } from "./helpers";

// Company onboarding (ABIG-PMS Phase 1): a new company starts inactive with its setup listed, is activated by a system administrator once nothing is
// missing, and only an active company creates or submits payment requests. Existing companies, deactivation and work under way are unaffected.
const DB = "abig_test_company_activation";
const MIGRATION = "20261123000000_company_activation";
const BEES = "c0000000-0000-4000-8000-000000000003";
vi.setConfig({ testTimeout: 60_000 });
const env = vi.hoisted(() => ({ appUrl: "", actingAs: "" }));
class Redirected extends Error { constructor(public url: string) { super("redirect " + url); } }
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Redirected(url); }, notFound: () => { throw new Redirected("/404"); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/session", () => ({ COOKIE: "x", currentUserId: async () => env.actingAs }));
vi.mock("@/lib/db", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/lib/db")>();
  const { Client: PgClient } = await import("pg");
  return {
    ...real,
    // The app's own transaction wrapper, on the test database: BEGIN, act as the user, COMMIT or ROLLBACK.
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

const tx = (c: Client): Tx => ({ q: async (sql, p) => (await c.query(sql, p as unknown[])).rows });
let owner: Client; let as: Awaited<ReturnType<typeof setupDb>>["as"]; let seq = 0;
beforeAll(async () => { const d = await setupDb(DB); owner = d.owner; as = d.as; env.appUrl = d.appUrl; });
afterAll(async () => { await owner?.end(); });

/** Runs inside one transaction on the owner connection that is always rolled back. */
async function scratch<T>(work: () => Promise<T>): Promise<T> {
  await owner.query("BEGIN");
  try { return await work(); } finally { await owner.query("ROLLBACK"); }
}
const newCompany = async (c: Client) => { seq += 1; await actAs(c, user.admin); return (await fn(c, "admin_create_company", `NEW${seq}`, `New Company ${seq} PLC`, `77700${String(seq).padStart(5, "0")}`, "+251911223344")) as string; };
const newPerson = async (c: Client, company: string, roles: string[]) => {
  const id = randomUUID();
  await c.query("INSERT INTO users (id, email, full_name) VALUES ($1,$2,'Test Person')", [id, `${id}@abig.test`]);
  const m = (await rows(c, "INSERT INTO company_memberships (company_id, user_id) VALUES ($1,$2) RETURNING id", [company, id]))[0].id;
  await c.query("INSERT INTO membership_roles (membership_id, role_id) SELECT $1, id FROM roles WHERE code = ANY($2)", [m, roles]);
  return { id, membership: m as string };
};
const bankAccount = async (c: Client, company: string) => { await actAs(c, user.admin); seq += 1; return (await fn(c, "register_bank_account", company, "Awash Bank", `New account ${seq}`, String(1000 + seq).slice(-4), null, 0)) as string; };
const missing = async (c: Client, company: string) => { await actAs(c, user.admin); return ((await fn(c, "admin_company_activation_check", company)) as { code: string }[]).map((x) => x.code); };
const state = async (c: Client, company: string) => (await rows(c, "SELECT is_active, activated_at, activated_by FROM companies WHERE id = $1", [company]))[0];
/** A company with everything it needs: an owned bank account and three different people. */
const ready = async (c: Client) => {
  const id = await newCompany(c); const account = await bankAccount(c, id);
  const accountant = await newPerson(c, id, ["ACCOUNTANT"]), fm = await newPerson(c, id, ["FINANCE_MANAGER"]), own = await newPerson(c, id, ["OWNER"]);
  return { id, account, accountant, fm, own };
};
const insertDraft = (company: string, by: string) => [`INSERT INTO payment_requests (debtor_company_id, supplier_id, supplier_bank_detail_id, created_by, invoice_ref, invoice_date, total_amount)
  VALUES ($1,'d0000000-0000-4000-8000-000000000001','e0000000-0000-4000-8000-000000000001',$2,$3,'2026-10-01',100)`, [company, by, "INV-" + randomUUID().slice(0, 8)]] as const;

describe("a new company", () => {
  it("starts inactive with its whole setup missing, and is audited", async () => {
    await scratch(async () => {
      const id = await newCompany(owner);
      expect(await state(owner, id)).toEqual({ is_active: false, activated_at: null, activated_by: null });
      expect(await missing(owner, id)).toEqual(["ACCOUNT", "INPUTTER", "VERIFIER", "AUTHORIZER"]);
      expect((await rows(owner, "SELECT metadata->>'setup_required' s FROM audit_events WHERE action = 'COMPANY_CREATED' AND entity_id = $1", [id]))[0].s).toBe("true");
      const checked = (await rows(owner, "SELECT actor_id, metadata FROM audit_events WHERE action = 'COMPANY_ACTIVATION_CHECKED' AND entity_id = $1", [id]))[0];
      expect(checked).toEqual({ actor_id: user.admin, metadata: { ready: false, failed: ["ACCOUNT", "INPUTTER", "VERIFIER", "AUTHORIZER"] } });
    });
  });
  it("cannot be activated while anything is missing, and stays inactive", async () => {
    await scratch(async () => {
      const id = await newCompany(owner);
      expect(await fails(owner, ACTIVATE, [id])).toMatch(/cannot be activated yet: the company needs an active bank account.*Accountant.*Finance Manager.*Owner/);
      await bankAccount(owner, id);
      expect(await missing(owner, id)).toEqual(["INPUTTER", "VERIFIER", "AUTHORIZER"]);
      expect(await fails(owner, ACTIVATE, [id])).toMatch(/cannot be activated yet/);
      expect((await state(owner, id)).is_active).toBe(false);
    });
  });
  it("is activated once an owned account and three people are there, and the activation is recorded and audited", async () => {
    await scratch(async () => {
      const { id } = await ready(owner);
      expect(await missing(owner, id)).toEqual([]);
      await owner.query(ACTIVATE, [id]);
      const s = await state(owner, id);
      expect([s.is_active, s.activated_by]).toEqual([true, user.admin]); expect(s.activated_at).toBeInstanceOf(Date);
      expect(await rows(owner, "SELECT actor_id, metadata FROM audit_events WHERE action = 'COMPANY_ACTIVATED' AND entity_id = $1", [id])).toEqual([{ actor_id: user.admin, metadata: { active: [false, true] } }]);
      expect(await fails(owner, ACTIVATE, [id])).toMatch(/already active/);
    });
  });
  it("cannot be made active by reactivating it, around its first activation; its details can be edited meanwhile", async () => {
    await scratch(async () => {
      const { id } = await ready(owner); await actAs(owner, user.admin);
      expect(await fails(owner, REACTIVATE, [id])).toMatch(/has not been activated yet/);
      await owner.query("SELECT admin_update_company($1,'Renamed PLC','7770099999','+251911223344')", [id]);
      expect(await state(owner, id)).toEqual({ is_active: false, activated_at: null, activated_by: null });
    });
  });
});

describe("the account rule", () => {
  it("a Telebirr wallet is enough; a bank account is not also needed", async () => {
    await scratch(async () => {
      const id = await newCompany(owner); await fn(owner, "register_wallet_account", id, "Wallet", "+251911555444", 0);
      expect(await missing(owner, id)).not.toContain("ACCOUNT");
    });
  });
  it("a cash account, an inactive account, or an account another company owns does not count", async () => {
    await scratch(async () => {
      const id = await newCompany(owner); await fn(owner, "register_cash_account", id, "Cash box", 0);
      expect(await missing(owner, id)).toContain("ACCOUNT");
      // USE access to the CBE account, which BEES owns
      await owner.query("INSERT INTO company_bank_account_access (account_id, company_id, is_owner, permissions, granted_by) VALUES ($1,$2,false,ARRAY['USE'],$3)", [CBE, id, user.admin]);
      expect(await missing(owner, id)).toContain("ACCOUNT");
      const a = await bankAccount(owner, id);
      expect(await missing(owner, id)).not.toContain("ACCOUNT");
      await owner.query("UPDATE company_bank_accounts SET is_active = false WHERE id = $1", [a]);
      expect(await missing(owner, id)).toContain("ACCOUNT");
    });
  });
});

describe("the people rule", () => {
  it("one person holding every role is not three people, and neither are two", async () => {
    await scratch(async () => {
      const id = await newCompany(owner); await bankAccount(owner, id);
      await newPerson(owner, id, ["ACCOUNTANT", "FINANCE_MANAGER", "OWNER"]);
      expect(await missing(owner, id)).toEqual(["SEPARATION"]);
      await newPerson(owner, id, ["ACCOUNTANT", "FINANCE_MANAGER"]);
      expect(await missing(owner, id)).toEqual(["SEPARATION"]);
      // three people, but two of them can only create: still nobody separate to verify and authenticate
      await newPerson(owner, id, ["ACCOUNTANT"]);
      expect(await missing(owner, id)).toEqual([]);                 // create: third, verify: second, authenticate: first
    });
  });
  it("three people are not enough when they cannot cover the three steps between them", async () => {
    await scratch(async () => {
      const id = await newCompany(owner); await bankAccount(owner, id);
      await newPerson(owner, id, ["ACCOUNTANT", "FINANCE_MANAGER", "OWNER"]); await newPerson(owner, id, ["ACCOUNTANT"]); await newPerson(owner, id, ["ACCOUNTANT"]);
      expect(await missing(owner, id)).toEqual(["SEPARATION"]);
    });
  });
  it("a person whose role was taken away does not count", async () => {
    await scratch(async () => {
      const { id, own } = await ready(owner);
      await owner.query("DELETE FROM membership_roles WHERE membership_id = $1", [own.membership]);
      expect(await missing(owner, id)).toEqual(["AUTHORIZER"]);
    });
  });
  it("a role that is switched off counts for nobody who holds it, and counts again when it is switched on", async () => {
    await scratch(async () => {
      const { id, fm } = await ready(owner);
      await owner.query("UPDATE roles SET is_active = false WHERE code = 'FINANCE_MANAGER'");
      expect((await rows(owner, "SELECT count(*)::int n FROM membership_roles WHERE membership_id = $1", [fm.membership]))[0].n).toBe(1);   // still held
      expect(await missing(owner, id)).toEqual(["VERIFIER"]);
      await owner.query("UPDATE roles SET is_active = true WHERE code = 'FINANCE_MANAGER'");
      expect(await missing(owner, id)).toEqual([]);
    });
  });
  it("a role without the permission, or a membership that has not begun or has ended, does not count", async () => {
    await scratch(async () => {
      const { id, accountant, own } = await ready(owner);
      await owner.query("UPDATE company_memberships SET valid_from = now() + interval '1 day' WHERE id = $1", [accountant.membership]);
      await owner.query("UPDATE company_memberships SET valid_from = now() - interval '2 days', valid_to = now() - interval '1 day' WHERE id = $1", [own.membership]);
      await owner.query("DELETE FROM role_permissions WHERE role_id = (SELECT id FROM roles WHERE code = 'FINANCE_MANAGER') AND permission_id = (SELECT id FROM permissions WHERE code = 'payment_request:verify')");
      expect(await missing(owner, id)).toEqual(["INPUTTER", "VERIFIER", "AUTHORIZER"]);
    });
  });
  it("people who left or are deactivated do not count; each missing step is named", async () => {
    await scratch(async () => {
      const { id, accountant, fm } = await ready(owner);
      await owner.query("UPDATE company_memberships SET revoked_at = now() WHERE id = $1", [accountant.membership]);
      expect(await missing(owner, id)).toEqual(["INPUTTER"]);
      await owner.query("UPDATE users SET is_active = false WHERE id = $1", [fm.id]);
      expect(await missing(owner, id)).toEqual(["INPUTTER", "VERIFIER"]);
    });
  });
  it("a system administrator does not stand in for a member", async () => {
    await scratch(async () => {
      const id = await newCompany(owner); await bankAccount(owner, id);
      await newPerson(owner, id, ["ACCOUNTANT"]); await newPerson(owner, id, ["FINANCE_MANAGER"]);
      expect(await missing(owner, id)).toEqual(["AUTHORIZER"]);
    });
  });
});

describe("who may do it", () => {
  it("only a system administrator checks or activates; nobody else sees what is missing", async () => {
    for (const who of [user.meron, user.dawit, user.kebede, user.abebe, user.selam]) {
      await as(who, async (c) => {
        expect(await fails(c, "SELECT admin_company_activation_check($1)", [ASKU])).toMatch(/only a system administrator/);
        expect(await fails(c, ACTIVATE, [ASKU])).toMatch(/only a system administrator/);
        expect(await rows(c, "SELECT * FROM admin_company_setup()")).toEqual([]);
        expect(await fails(c, "SELECT company_activation_failures($1)", [ASKU])).toMatch(/permission denied/);
      });
    }
    await as(null, async (c) => { expect(await fails(c, ACTIVATE, [ASKU])).toMatch(/only a system administrator/); });
  });
  it("the application cannot write the companies table directly", async () => {
    await as(user.admin, async (c) => {
      expect(await fails(c, "UPDATE companies SET is_active = true WHERE id = $1", [ASKU])).toMatch(/permission denied/);
      expect(await fails(c, "INSERT INTO companies (code, legal_name, tin_number, phone) VALUES ('X1','X','1234567890','+251911000000')")).toMatch(/permission denied/);
    });
  });
  it("an unknown company is refused", async () => {
    await as(user.admin, async (c) => { expect(await fails(c, ACTIVATE, [randomUUID()])).toMatch(/company not found/); });
  });
});

describe("the activation record", () => {
  it("cannot be changed or removed, even by the owner role", async () => {
    await scratch(async () => {
      expect(await fails(owner, "UPDATE companies SET activated_at = now() WHERE id = $1", [ASKU])).toMatch(/activation record cannot be changed/);
      expect(await fails(owner, "UPDATE companies SET activated_at = NULL WHERE id = $1", [ASKU])).toMatch(/activation record cannot be changed/);
      expect(await fails(owner, "UPDATE companies SET activated_by = $2 WHERE id = $1", [ASKU, user.admin])).toMatch(/activation record cannot be changed/);
    });
  });
  it("is required for an active company", async () => {
    await scratch(async () => {
      const id = await newCompany(owner);
      expect(await fails(owner, "UPDATE companies SET is_active = true WHERE id = $1", [id])).toMatch(/cannot be activated yet/);                // the setup first
      const r = await ready(owner);
      expect(await fails(owner, "UPDATE companies SET is_active = true WHERE id = $1", [r.id])).toMatch(/companies_activation_chk/);          // and, with it complete, the record
    });
  });
  it("survives deactivation and reactivation; reactivation needs the full setup again", async () => {
    await scratch(async () => {
      const { id, own } = await ready(owner); await actAs(owner, user.admin); await owner.query(ACTIVATE, [id]);
      const before = await state(owner, id);
      await owner.query(DEACTIVATE, [id]);
      expect(await state(owner, id)).toEqual({ ...before, is_active: false });
      expect(await fails(owner, ACTIVATE, [id])).toMatch(/was deactivated; reactivate it instead/);
      expect(await fails(owner, DEACTIVATE, [id])).toMatch(/is not active/);
      await owner.query("SAVEPOINT complete");
      await owner.query("UPDATE company_memberships SET revoked_at = now() WHERE id = $1", [own.membership]);
      expect(await fails(owner, REACTIVATE, [id])).toMatch(/cannot be reactivated yet: .*Owner/);
      await owner.query("ROLLBACK TO complete");
      await owner.query(REACTIVATE, [id]);
      expect(await state(owner, id)).toEqual(before);
      expect((await rows(owner, "SELECT action FROM audit_events WHERE entity_id = $1 AND action IN ('COMPANY_ACTIVATED','COMPANY_DEACTIVATED','COMPANY_REACTIVATED') ORDER BY action", [id])).map((r) => r.action))
        .toEqual(["COMPANY_ACTIVATED", "COMPANY_DEACTIVATED", "COMPANY_REACTIVATED"]);
    });
  });
});

describe("only an active company creates or submits requests", () => {
  it("a company in setup cannot create one: not by its Accountant, an administrator or the owner role", async () => {
    await scratch(async () => {
      const { id, accountant } = await ready(owner);
      expect(await fails(owner, ...insertDraft(id, accountant.id) as [string, unknown[]])).toMatch(/not active/);
      await actAs(owner, accountant.id); expect(await fails(owner, ...insertDraft(id, accountant.id) as [string, unknown[]])).toMatch(/not active/);
      await actAs(owner, user.admin); expect(await fails(owner, ...insertDraft(id, user.admin) as [string, unknown[]])).toMatch(/not active/);
      await owner.query(ACTIVATE, [id]);
      await owner.query(...insertDraft(id, accountant.id) as [string, unknown[]]);
    });
  });
  it("through the application role too", async () => {
    let id = "", accountant = "";
    await owner.query("BEGIN"); const r = await ready(owner); id = r.id; accountant = r.accountant.id; await owner.query("COMMIT");
    await as(accountant, async (c) => { expect(await fails(c, ...insertDraft(id, accountant) as [string, unknown[]])).toMatch(/not active/); });
  });
  it("a draft made before deactivation cannot be submitted or scheduled, and can be once the company is reactivated", async () => {
    await scratch(async () => {
      await actAs(owner, user.meron); const draft = await mk(owner, user.meron, { amounts: [100], dues: ["2099-01-01"] });
      await actAs(owner, user.admin); await owner.query(DEACTIVATE, [ASKU]);
      await actAs(owner, user.meron);
      expect(await fails(owner, "SELECT wf_submit($1)", [draft])).toMatch(/not active/);
      expect(await fails(owner, "SELECT wf_schedule($1, addis_day(treasury_now()) + 1)", [draft])).toMatch(/not active/);
      expect((await rows(owner, "SELECT workflow_state::text s FROM payment_requests WHERE id = $1", [draft]))[0].s).toBe("DRAFT");
      await actAs(owner, user.admin); await owner.query(REACTIVATE, [ASKU]);
      await actAs(owner, user.meron); await owner.query("SELECT wf_submit($1)", [draft]);
    });
  });
  it("a draft cannot be moved to another company at all, so not to an inactive one", async () => {
    await scratch(async () => {
      const id = await newCompany(owner); await actAs(owner, user.meron); const draft = await mk(owner, user.meron, { amounts: [100] });
      expect(await fails(owner, "UPDATE payment_requests SET debtor_company_id = $2 WHERE id = $1", [draft, id])).toMatch(/cannot change|cannot be changed|immutable/i);
      expect((await rows(owner, "SELECT debtor_company_id d FROM payment_requests WHERE id = $1", [draft]))[0].d).toBe(ASKU);
    });
  });
  it("work under way goes on: a reserved request of a company that becomes inactive is still verified and authenticated", async () => {
    await scratch(async () => {
      await actAs(owner, user.meron); const id = await mk(owner, user.meron, { amounts: [100] }); const v1 = await fn(owner, "wf_submit", id);
      await owner.query("UPDATE companies SET is_active = false WHERE id = $1", [ASKU]);          // around the refusal, to prove the guard itself stops nothing
      await actAs(owner, user.dawit); const v2 = await fn(owner, "wf_verify", id, v1);
      await actAs(owner, user.kebede); await fn(owner, "wf_authorize", id, v2);
      expect((await rows(owner, "SELECT workflow_state::text s FROM payment_requests WHERE id = $1", [id]))[0].s).toBe("AUTHENTICATED");
    });
  });
  it("other companies are unaffected by a company in setup", async () => {
    await scratch(async () => {
      await newCompany(owner); await actAs(owner, user.nardos);
      await fn(owner, "wf_submit", await mk(owner, user.nardos, { company: BERBERO, supplier: "d0000000-0000-4000-8000-000000000002", bank: "e0000000-0000-4000-8000-000000000002", amounts: [100] }));
    });
  });
  it("a submission and a deactivation at the same moment happen one after the other", async () => {
    const submitter = new Client({ connectionString: urlFor(DB) }), admin = new Client({ connectionString: urlFor(DB) });
    await submitter.connect(); await admin.connect();
    try {
      await owner.query("BEGIN"); await actAs(owner, user.meron); const draft = await mk(owner, user.meron, { amounts: [100] }); await owner.query("COMMIT");
      // the submission first: the deactivation waits for it, then finds a request waiting for approval
      await submitter.query("BEGIN"); await actAs(submitter, user.meron); await submitter.query("SELECT wf_submit($1)", [draft]);
      await admin.query("BEGIN"); await actAs(admin, user.admin);
      let settled = false;
      const off = admin.query(DEACTIVATE, [ASKU]).then(() => "done", (e: Error) => e.message).finally(() => { settled = true; });
      await new Promise((r) => setTimeout(r, 300)); expect(settled).toBe(false);
      await submitter.query("COMMIT");
      expect(await off).toMatch(/waiting for approval/); await admin.query("ROLLBACK");
      // the deactivation first: the submission waits for it, then is refused
      await owner.query("BEGIN"); await actAs(owner, user.meron);
      const v = (await rows(owner, "SELECT version v FROM payment_requests WHERE id = $1", [draft]))[0].v; await fn(owner, "wf_cancel", draft, v, "test over");
      const second = await mk(owner, user.meron, { amounts: [100] }); await owner.query("COMMIT");
      await admin.query("BEGIN"); await actAs(admin, user.admin); await admin.query(DEACTIVATE, [ASKU]);
      await submitter.query("BEGIN"); await actAs(submitter, user.meron); settled = false;
      const sub = submitter.query("SELECT wf_submit($1)", [second]).then(() => "done", (e: Error) => e.message).finally(() => { settled = true; });
      await new Promise((r) => setTimeout(r, 300)); expect(settled).toBe(false);
      await admin.query("COMMIT");
      expect(await sub).toMatch(/not active/); await submitter.query("ROLLBACK");
    } finally {
      await owner.query("BEGIN"); await actAs(owner, user.admin); await owner.query(REACTIVATE, [ASKU]); await owner.query("COMMIT");
      await submitter.end(); await admin.end();
    }
  });
});

describe("the screens", () => {
  it("the company list carries the setup state for administrators; people can be given to every company they are not in, whatever its status", async () => {
    await scratch(async () => {
      const id = await newCompany(owner); await owner.query("UPDATE companies SET is_active = false WHERE id = $1", [BEES]); await actAs(owner, user.admin);
      const list = await companyList(tx(owner)), of = (c: string) => list.find((x) => x.id === c)!;
      expect([companyStatus(of(id)), companyStatus(of(ASKU)), companyStatus(of(BEES))]).toEqual(["SETUP_REQUIRED", "ACTIVE", "INACTIVE"]);
      expect(of(id).missing.map((m) => m.code)).toEqual(["ACCOUNT", "INPUTTER", "VERIFIER", "AUTHORIZER"]); expect(of(ASKU).missing).toEqual([]);
      const joinable = joinableCompanies(list, [ASKU]).map((c) => c.id);
      expect([id, BERBERO, BEES].every((c) => joinable.includes(c))).toBe(true);    // in setup, active, and deactivated (to be repaired: P20)
      expect(joinable).not.toContain(ASKU);                                         // already a member
    });
  });
  it("a company in setup is not offered on the request form", async () => {
    await scratch(async () => {
      const { id, accountant } = await ready(owner); await actAs(owner, accountant.id);
      expect((await requestFormOptions(tx(owner))).companies).toEqual([]);
      await actAs(owner, user.admin); await owner.query(ACTIVATE, [id]); await actAs(owner, accountant.id);
      expect((await requestFormOptions(tx(owner))).companies.map((c) => c.id)).toEqual([id]);
    });
  });
  it("the company panel lists what is missing, offers Activate only when nothing is, and never Reactivate before the first activation", async () => {
    const { CompanyPanelBody } = await import("../src/components/admin/company-status");
    const base: AdminCompany = { id: randomUUID(), code: "NEW", legal_name: "New PLC", is_active: false, tin_number: "1", phone: "2", activated_at: null, activated_by_name: null, activation_version: 0, missing: [{ code: "ACCOUNT", message: "the company needs an active bank account" }] };
    const html = (c: AdminCompany) => renderToStaticMarkup(createElement(CompanyPanelBody, { c }));
    expect(html(base)).toMatch(/Setup required/); expect(html(base)).toMatch(/the company needs an active bank account/); expect(html(base)).not.toMatch(/>Activate</); expect(html(base)).not.toMatch(/Reactivate/);
    expect(html({ ...base, missing: [] })).toMatch(/>Activate</);
    expect(html({ ...base, activated_at: new Date(), missing: [] })).toMatch(/>Reactivate</);
    expect(html({ ...base, activated_at: new Date() })).not.toMatch(/>Reactivate</); expect(html({ ...base, activated_at: new Date() })).toMatch(/cannot be reactivated until its setup is complete/);
    expect(html({ ...base, activated_at: new Date(), is_active: true, missing: [] })).toMatch(/Deactivate/);
  });
  it("the Activate action checks first (recorded even when it refuses), then activates", async () => {
    const { activateCompany, createCompany } = await import("../src/app/admin-actions");
    const go = async (action: (f: FormData) => Promise<unknown>, fields: Record<string, string>) => {
      const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.set(k, v);
      try { await action(f); throw new Error("no redirect"); } catch (e) { if (!(e instanceof Redirected)) throw e; return decodeURIComponent(e.url); }
    };
    env.actingAs = user.admin;
    expect(await go(createCompany, { code: "ACT1", name: "Action PLC", tin: "7779990001", phone: "+251911223344" })).toMatch(/msg=Company added\. It is inactive until its setup is complete and it is activated\./);
    const id = (await rows(owner, "SELECT id FROM companies WHERE code = 'ACT1'"))[0].id as string;
    expect(await go(activateCompany, { id, version: "0" })).toMatch(/err=This company cannot be activated yet: .*bank account/);
    expect((await rows(owner, "SELECT metadata->'ready' r FROM audit_events WHERE action = 'COMPANY_ACTIVATION_CHECKED' AND entity_id = $1", [id])).map((r) => r.r)).toEqual([false]);
    await owner.query("BEGIN"); await bankAccount(owner, id); for (const r of ["ACCOUNTANT", "FINANCE_MANAGER", "OWNER"]) await newPerson(owner, id, [r]); await owner.query("COMMIT");
    env.actingAs = user.meron; expect(await go(activateCompany, { id, version: "0" })).toMatch(/err=Only a system administrator/);
    env.actingAs = user.admin; expect(await go(activateCompany, { id: "not-an-id", version: "0" })).toMatch(/err=Choose a company/);
    expect(await go(activateCompany, { id })).toMatch(/err=Choose a company/);
    expect(await go(activateCompany, { id, version: "7" })).toMatch(/err=this company's status was changed since you opened the page/);
    expect(await go(activateCompany, { id, version: "0" })).toMatch(/msg=Company activated/);
    expect((await state(owner, id)).is_active).toBe(true);
  });
});

describe("moving existing data forward", () => {
  const OLD = "abig_test_company_activation_old";
  it("existing companies are recorded as activated when they were created, by nobody known; inactive ones stay inactive; nothing else changes", async () => {
    const d = await setupDb(OLD, { before: MIGRATION, until: PHASE_2 });
    try {
      await d.owner.query("UPDATE companies SET is_active = false WHERE id = $1", [BEES]);
      const sums = async () => Object.fromEntries(await Promise.all(["payment_requests", "payment_installments", "bank_balance_history", "company_bank_accounts", "company_bank_account_access", "company_memberships", "membership_roles", "users", "roles"]
        .map(async (t) => [t, (await rows(d.owner, `SELECT md5(COALESCE(string_agg(x::text, '|' ORDER BY x::text), '')) h FROM ${t} x`))[0].h])));
      const companies = () => rows(d.owner, "SELECT id, code, legal_name, tin_number, phone, is_active, created_at FROM companies ORDER BY id");
      const beforeRows = await companies(), beforeSums = await sums(), audits = (await rows(d.owner, "SELECT count(*)::int n FROM audit_events"))[0].n;
      await d.migrateRest();
      expect(await companies()).toEqual(beforeRows); expect(await sums()).toEqual(beforeSums);
      expect((await rows(d.owner, "SELECT count(*)::int n FROM companies WHERE activated_at = created_at AND activated_by IS NULL"))[0].n).toBe(beforeRows.length);
      expect((await rows(d.owner, "SELECT is_active a FROM companies WHERE id = $1", [BEES]))[0].a).toBe(false);
      const backfill = await rows(d.owner, "SELECT DISTINCT actor_id, metadata->'activation_backfilled' b FROM audit_events WHERE action = 'COMPANY_ACTIVATION_BACKFILLED'");
      expect(backfill).toEqual([{ actor_id: "00000000-0000-4000-8000-000000000000", b: true }]);
      expect((await rows(d.owner, "SELECT count(*)::int n FROM audit_events"))[0].n).toBe(audits + beforeRows.length);
      // run a second time, it stops before changing anything
      const sql = readFileSync(join(__dirname, "../prisma/migrations", MIGRATION, "migration.sql"), "utf8");
      await expect(d.owner.query(sql)).rejects.toThrow(/already has activation columns/);
    } finally { await d.owner.end(); }
  });
  it("the integrity checks report nothing, and find a seeded violation", async () => {
    const sql = integritySql();
    const bad = async () => (await rows(owner, sql)).filter((r) => Number(r.violations) > 0).map((r) => r.name);
    expect(await bad()).toEqual([]);
    await scratch(async () => {
      const id = await newCompany(owner);
      await owner.query("ALTER TABLE payment_requests DISABLE TRIGGER payment_requests_active_company");
      await owner.query(...insertDraft(id, user.admin) as [string, unknown[]]);
      expect(await bad()).toContain("payment request of a company that has never been activated");
    });
  });
});
