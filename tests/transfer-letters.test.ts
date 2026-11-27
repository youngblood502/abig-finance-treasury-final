import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { Client } from "pg";
import type { Tx } from "../src/lib/db";
import { encryptSecret } from "../src/lib/crypto";
import { amountFigure, amountInWords, ethiopianDateText, isEthiopianLeap, toEthiopian, type Wording } from "../src/lib/ethiopian";
import { LETTER_STARTERS } from "../src/lib/letter-starters";
import { actAs, ASKU, authorized, AWASH, BD_ETHIO, BD_HAWASSA, BERBERO, CBE, fails, rows, setupDb, user } from "./helpers";
import { makePng } from "./images";

// Bank transfer letters (01 §8–§11, 02 Phase 6; migration 20261126000000_transfer_letters). The Ethiopian calendar and amounts in words; templates (DRAFT,
// APPROVED, RETIRED; two people; Finance Managers only, never the System Administrator by default; approved wording first); the eligibility of every route;
// the issuer of a shared account; numbering (per issuer and Ethiopian year, concurrency, no reuse, year change on Meskerem 1); the PDF (embedded Noto Serif
// Ethiopic, extracted text, no debtor or on-behalf-of narrative); one letter per installment; private storage, SHA-256 and snapshot; regeneration; audit;
// access; and failures that leave no number, row or file.
const DB = "abig_test_transfer_letters";
vi.setConfig({ testTimeout: 120_000, hookTimeout: 300_000 });
const BEES = "c0000000-0000-4000-8000-000000000003", TSION = "a0000000-0000-4000-8000-000000000099";
const env = vi.hoisted(() => {
  const dir = `${process.env.TEMP || process.env.TMPDIR || "/tmp"}/abig-letter-test-${process.pid}-${Date.now()}`;
  process.env.STORAGE_DIR = dir;
  return { appUrl: "", dir, script: [] as string[], failSql: "" };
});
vi.mock("@/lib/db", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/lib/db")>();
  const { Client: PgClient } = await import("pg");
  return { ...real, withUser: async <T,>(userId: string, run: (tx: Tx) => Promise<T>): Promise<T> => {
    const step = env.script.shift() ?? "ok";
    const c = new PgClient({ connectionString: env.appUrl }); await c.connect();
    try {
      await c.query("BEGIN"); await c.query("SELECT set_config('app.user_id', $1, true)", [userId]);
      const out = await run({ q: async (sql, params) => {
        if (env.failSql && sql.includes(env.failSql)) { env.failSql = ""; throw new Error("connection lost"); }
        return (await c.query(sql, params as unknown[])).rows;
      } });
      await c.query("COMMIT");
      if (step === "lose-reply") throw new Error("Connection terminated unexpectedly");
      return out;
    } catch (e) { await c.query("ROLLBACK").catch(() => {}); throw e; } finally { await c.end(); }
  } };
});
vi.mock("@/lib/storage", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/lib/storage")>();
  return { ...real, putObject: vi.fn(real.putObject) };
});
const storage = await import("../src/lib/storage");
const L = await import("../src/lib/transfer-letter");

let owner: Client; let as: Awaited<ReturnType<typeof setupDb>>["as"];
const stored = () => (existsSync(env.dir) ? readdirSync(env.dir).sort() : []);
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
/** Runs fn as the app role in a transaction that commits (the helpers' `as` always rolls back). */
async function committed<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  const c = new Client({ connectionString: env.appUrl }); await c.connect();
  try { await c.query("BEGIN"); const out = await fn(c); await c.query("COMMIT"); return out; } catch (e) { await c.query("ROLLBACK").catch(() => {}); throw e; } finally { await c.end(); }
}
const call = (who: string, sql: string, p: unknown[] = []) => committed(async (c) => { await actAs(c, who); return (await c.query(sql, p)).rows; });
const refused = (who: string, sql: string, p: unknown[] = []) => as(who, (c) => fails(c, sql, p));
/** The text of a PDF, by poppler's pdftotext (Git for Windows ships it; on Linux: poppler-utils). */
function pdfText(pdf: Buffer): string {
  const d = mkdtempSync(join(tmpdir(), "abig-letter-pdf-")), f = join(d, "l.pdf"); writeFileSync(f, pdf);
  const r = spawnSync("pdftotext", ["-enc", "UTF-8", f, "-"], { encoding: "utf8" });
  if (r.status !== 0) throw new Error("pdftotext is needed for this test: " + (r.stderr || r.error?.message));
  return r.stdout;
}
let W: Wording, wordingV1 = "", wordingV2 = "", askuTemplate = "", beesTemplate = "";
let askuReq: { id: string; inst: string[] }, berberoReq: { id: string; inst: string[] };

beforeAll(async () => {
  ({ owner, as, appUrl: env.appUrl } = await setupDb(DB));
  ({ entries: W, id: wordingV1 } = (await rows(owner, "SELECT id, entries FROM letter_wording_versions WHERE version = 1"))[0]);
  // Amharic bank and branch names (DM9), and full numbers, recorded as the application records them (encrypted).
  await owner.query("UPDATE banks SET name_am = 'የኢትዮጵያ ንግድ ባንክ' WHERE name = 'CBE'; UPDATE banks SET name_am = 'አዋሽ ባንክ' WHERE name = 'Awash'");
  await owner.query("ALTER TABLE company_bank_accounts DISABLE TRIGGER USER");
  await owner.query("UPDATE company_bank_accounts SET account_number_enc = $2, branch_name_en = 'Bole', branch_name_am = 'ቦሌ' WHERE id = $1", [AWASH, encryptSecret("0131000001032")]);
  await owner.query("UPDATE company_bank_accounts SET account_number_enc = $2, branch_name_en = 'Piassa', branch_name_am = 'ፒያሳ' WHERE id = $1", [CBE, encryptSecret("1000200034417")]);
  await owner.query("ALTER TABLE company_bank_accounts ENABLE TRIGGER USER");
  await owner.query("ALTER TABLE supplier_bank_details DISABLE TRIGGER USER");
  await owner.query("UPDATE supplier_bank_details SET account_number_enc = $2, branch_name_en = 'Hawassa', branch_name_am = 'ሀዋሳ' WHERE id = $1", [BD_HAWASSA, encryptSecret("1000555512210")]);
  await owner.query("UPDATE supplier_bank_details SET account_number_enc = $2 WHERE id = $1", [BD_ETHIO, encryptSecret("0132000005532")]);
  await owner.query("ALTER TABLE supplier_bank_details ENABLE TRIGGER USER");
  // A second Finance Manager for BEES, so that BEES's template is prepared by one and approved by another.
  await owner.query("INSERT INTO users (id, email, full_name) VALUES ($1, 'tsion@abig.test', 'Tsion (BEES finance manager)')", [TSION]);
  await owner.query("WITH m AS (INSERT INTO company_memberships (company_id, user_id) VALUES ($1, $2) RETURNING id) INSERT INTO membership_roles (membership_id, role_id) SELECT m.id, r.id FROM m, roles r WHERE r.code = 'FINANCE_MANAGER'", [BEES, TSION]);
  askuReq = await committed(async (c) => { const r = await authorized(c, { amounts: [600, 400.5] }); return { id: r.id, inst: r.inst }; });
  berberoReq = await committed(async (c) => { const r = await authorized(c, { company: BERBERO, amounts: [1555555] }); return { id: r.id, inst: r.inst }; });
  // These two were submitted with the seed's letter configuration. From here on the database starts without any, as production does: the seed's templates,
  // wording version and abbreviations are removed (owner role, triggers off for this setup only).
  await owner.query("ALTER TABLE letter_templates DISABLE TRIGGER USER; DELETE FROM letter_templates; ALTER TABLE letter_templates ENABLE TRIGGER USER");
  await owner.query("ALTER TABLE letter_wording_versions DISABLE TRIGGER USER; DELETE FROM letter_wording_versions WHERE version > 1; ALTER TABLE letter_wording_versions ENABLE TRIGGER USER");
  await owner.query("UPDATE companies SET letter_abbrev = NULL, letter_abbrev_set_by = NULL, letter_abbrev_set_at = NULL");
});
afterAll(async () => { await owner?.end(); });

describe("the Ethiopian calendar and amounts in words", () => {
  it("converts known dates, including Pagume of a leap year and the new year after it", () => {
    expect(toEthiopian("2026-09-11")).toEqual({ year: 2019, month: 1, day: 1 });
    expect(toEthiopian("2026-11-21")).toEqual({ year: 2019, month: 3, day: 12 });   // 04 §8: ህዳር 12 ቀን 2019 ዓ.ም
    expect(toEthiopian("2026-09-10")).toEqual({ year: 2018, month: 13, day: 5 });   // 2018 is not a leap year: Pagume 5
    expect(toEthiopian("2027-09-11")).toEqual({ year: 2019, month: 13, day: 6 });   // 2019 is (mod 4 = 3): Pagume 6
    expect(toEthiopian("2027-09-12")).toEqual({ year: 2020, month: 1, day: 1 });    // so 2020 starts on 12 September 2027, not 11 (01 §11 says 11)
    expect(toEthiopian("2023-09-12")).toEqual({ year: 2016, month: 1, day: 1 });
    expect(toEthiopian("2024-01-07")).toEqual({ year: 2016, month: 4, day: 28 });   // Genna
    expect(toEthiopian("2024-02-29")).toEqual({ year: 2016, month: 6, day: 21 });
    expect([2015, 2019, 2023].every(isEthiopianLeap) && ![2016, 2018, 2020].some(isEthiopianLeap)).toBe(true);
    expect(ethiopianDateText("2026-11-21", W)).toBe("ቀን፡ ህዳር 12 ቀን 2019 ዓ.ም");
    expect(ethiopianDateText("2027-09-11", W)).toBe("ቀን፡ ጳጉሜ 6 ቀን 2019 ዓ.ም");
  });
  it("walks every day from 1990 to 2100 one step at a time, and the database's year agrees on every day", async () => {
    let prev = toEthiopian("1990-01-01"); const days: string[] = [];
    for (let t = Date.UTC(1990, 0, 2); t <= Date.UTC(2100, 11, 31); t += 86_400_000) {
      const iso = new Date(t).toISOString().slice(0, 10), e = toEthiopian(iso);
      const last = prev.month === 13 ? (isEthiopianLeap(prev.year) ? 6 : 5) : 30;
      const want = prev.day < last ? { ...prev, day: prev.day + 1 } : prev.month < 13 ? { year: prev.year, month: prev.month + 1, day: 1 } : { year: prev.year + 1, month: 1, day: 1 };
      expect(e).toEqual(want); prev = e;
      if (t >= Date.UTC(2019, 0, 1)) days.push(iso);
    }
    const bad = await rows(owner, "SELECT d::text FROM unnest($1::date[], $2::int[]) x(d, y) WHERE ethiopian_year(d) <> y", [days, days.map((d) => toEthiopian(d).year)]);
    expect(bad).toEqual([]);
  });
  it("writes amounts with the draft wording: santim in words, ብቻ, ሺህ, ሃያ, the leading one, and no billion", () => {
    expect(amountInWords("13000.00", W)).toBe("አስራ ሶስት ሺህ ብር ብቻ");
    expect(amountInWords("1500000", W)).toBe("አንድ ሚሊዮን አምስት መቶ ሺህ ብር ብቻ");
    expect(amountInWords("222222.22", W)).toBe("ሁለት መቶ ሃያ ሁለት ሺህ ሁለት መቶ ሃያ ሁለት ብር ከሃያ ሁለት ሳንቲም ብቻ");
    expect(amountInWords("2586753.32", W)).toBe("ሁለት ሚሊዮን አምስት መቶ ሰማንያ ስድስት ሺህ ሰባት መቶ ሀምሳ ሶስት ብር ከሰላሳ ሁለት ሳንቲም ብቻ");
    expect(amountInWords("1111111.11", W)).toBe("አንድ ሚሊዮን አንድ መቶ አስራ አንድ ሺህ አንድ መቶ አስራ አንድ ብር ከአስራ አንድ ሳንቲም ብቻ");
    expect(amountInWords("400.5", W)).toBe("አራት መቶ ብር ከሀምሳ ሳንቲም ብቻ");
    expect(amountInWords("0.05", W)).toBe("ከአምስት ሳንቲም ብቻ");
    expect(amountInWords("100", W)).toBe("አንድ መቶ ብር ብቻ");
    expect(amountInWords("1000", W)).toBe("አንድ ሺህ ብር ብቻ");
    expect(() => amountInWords("1000000000", W)).toThrow(/billion/);
    expect(() => amountInWords("1.234", W)).toThrow(/two decimals/);
    expect(amountFigure("1555555")).toBe("1,555,555.00");
    expect(amountFigure("400.5")).toBe("400.50");
  });
});

describe("templates, wording and abbreviations", () => {
  it("only the System Administrator sets an abbreviation; it is unique and well formed", async () => {
    expect(await refused(user.dawit, "SELECT set_company_letter_abbrev($1, 'ASKU')", [ASKU])).toMatch(/only a system administrator/);
    expect(await refused(user.admin, "SELECT set_company_letter_abbrev($1, 'AS-KU')", [ASKU])).toMatch(/capital letters or digits/);
    await call(user.admin, "SELECT set_company_letter_abbrev($1, 'asku')", [ASKU]);
    await call(user.admin, "SELECT set_company_letter_abbrev($1, 'BEES')", [BEES]);
    expect(await refused(user.admin, "SELECT set_company_letter_abbrev($1, 'ASKU')", [BEES])).toMatch(/already has the abbreviation/);
    expect((await rows(owner, "SELECT letter_abbrev FROM companies WHERE id = $1", [ASKU]))[0].letter_abbrev).toBe("ASKU");
  });
  it("the first wording is a draft without a proposer; only Finance Managers and the System Administrator propose wording (decision 8)", async () => {
    expect((await rows(owner, "SELECT status, approved_by, proposed_by FROM letter_wording_versions"))).toEqual([{ status: "DRAFT", approved_by: null, proposed_by: null }]);
    expect(await refused(user.dawit, "SELECT letter_wording_approve($1, 'Finance minutes')", [wordingV1])).toMatch(/first draft needs a proposer/);
    expect(await refused(user.meron, "SELECT letter_wording_propose($1, 'x')", [W])).toMatch(/may not propose/);    // an Accountant
    expect(await refused(user.kebede, "SELECT letter_wording_propose($1, 'x')", [W])).toMatch(/may not propose/);   // an Owner
    expect(await refused(user.dawit, "SELECT * FROM letter_wording_versions")).toMatch(/permission denied/);
  });
  it("a draft template cannot be approved while its wording is not approved", async () => {
    askuTemplate = (await call(user.dawit, "SELECT letter_template_save($1, $2, $3) AS id", [ASKU, LETTER_STARTERS.asku.layout, wordingV1]))[0].id;
    expect(await refused(user.yared, "SELECT letter_template_approve($1, 'Sample reviewed')", [askuTemplate])).toMatch(/wording version that is not approved/);
  });
  it("a Finance Manager proposes the wording, and a different person (here the System Administrator) approves it, audited with version and proposer", async () => {
    wordingV2 = (await call(user.dawit, "SELECT letter_wording_propose($1, 'as v1') AS id", [W]))[0].id;
    expect(await refused(user.dawit, "SELECT letter_wording_approve($1, 'Finance minutes')", [wordingV2])).toMatch(/someone other than the person who proposed it/);
    expect(await refused(user.kebede, "SELECT letter_wording_approve($1, 'Finance minutes')", [wordingV2])).toMatch(/may not approve/);
    expect(await refused(user.admin, "SELECT letter_wording_approve($1, '')", [wordingV2])).toMatch(/where the approval is documented/);
    await call(user.admin, "SELECT letter_wording_approve($1, 'Sample letters approved by Finance, 26 November 2026')", [wordingV2]);
    expect((await rows(owner, "SELECT status, proposed_by, approved_by, approval_record FROM letter_wording_versions WHERE id = $1", [wordingV2]))[0]).toEqual({ status: "APPROVED", proposed_by: user.dawit, approved_by: user.admin, approval_record: "Sample letters approved by Finance, 26 November 2026" });
    const a = (await rows(owner, "SELECT actor_id, metadata FROM audit_events WHERE action = 'LETTER_WORDING_VERSION_APPROVED' AND entity_id = $1", [wordingV2]))[0];
    expect(a).toMatchObject({ actor_id: user.admin, metadata: { version: 2, proposed_by: user.dawit } });
    // An administrator's own proposal is approved by someone else too.
    const v3 = (await call(user.admin, "SELECT letter_wording_propose($1, 'x') AS id", [W]))[0].id;
    expect(await refused(user.admin, "SELECT letter_wording_approve($1, 'minutes')", [v3])).toMatch(/someone other than the person who proposed it/);
    expect(await refused(user.dawit, "UPDATE letter_wording_versions SET entries = '{}' WHERE id = $1", [wordingV2])).toMatch(/permission denied/);
  });
  it("a template is checked, saved as a new draft version, approved by another Finance Manager only, and then never changes", async () => {
    expect(await refused(user.meron, "SELECT letter_template_save($1, $2, $3)", [ASKU, LETTER_STARTERS.asku.layout, wordingV2])).toMatch(/only a Finance Manager/);
    expect(await refused(user.dawit, "SELECT letter_template_save($1, $2, $3)", [ASKU, { ...LETTER_STARTERS.asku.layout, shortCode: "{beneficiary} {code}" }, wordingV2])).toMatch(/short code only/);
    expect(await refused(user.dawit, "SELECT letter_template_save($1, $2, $3)", [ASKU, { ...LETTER_STARTERS.asku.layout, opening: "no amount" }, wordingV2])).toMatch(/must name/);
    expect(await refused(user.dawit, "SELECT letter_template_save($1, $2, $3)", [ASKU, { ...LETTER_STARTERS.asku.layout, header: { asset: "00000000-0000-4000-8000-000000000000" } }, wordingV2])).toMatch(/uploaded images/);
    askuTemplate = (await call(user.dawit, "SELECT letter_template_save($1, $2, $3) AS id", [ASKU, LETTER_STARTERS.asku.layout, wordingV2]))[0].id;
    expect(await refused(user.dawit, "SELECT letter_template_approve($1, 'Sample reviewed')", [askuTemplate])).toMatch(/someone other than the person who prepared it/);
    expect(await refused(user.admin, "SELECT letter_template_approve($1, 'Sample reviewed')", [askuTemplate])).toMatch(/only a Finance Manager/);   // the System Administrator is not Finance
    expect(await refused(user.abebe, "SELECT letter_template_approve($1, 'Sample reviewed')", [askuTemplate])).toMatch(/only a Finance Manager/);    // another company's
    expect(await refused(user.yared, "SELECT letter_template_approve($1, '')", [askuTemplate])).toMatch(/record what was reviewed/);
    await call(user.yared, "SELECT letter_template_approve($1, 'Rendered sample reviewed; Finance minutes 30-11-2026')", [askuTemplate]);
    expect((await rows(owner, "SELECT version, status, approved_by FROM letter_templates WHERE company_id = $1 ORDER BY version", [ASKU]))).toEqual([
      { version: 1, status: "DRAFT", approved_by: null }, { version: 2, status: "APPROVED", approved_by: user.yared }]);
    await expect(owner.query("UPDATE letter_templates SET layout = '{}' WHERE id = $1", [askuTemplate])).rejects.toThrow(/never changes/);
    await expect(owner.query("UPDATE letter_templates SET status = 'DRAFT' WHERE id = $1", [askuTemplate])).rejects.toThrow(/cannot become a draft/);
    await expect(owner.query("DELETE FROM letter_templates WHERE id = $1", [askuTemplate])).rejects.toThrow(/never deleted/);
    await expect(owner.query("TRUNCATE letter_templates CASCADE")).rejects.toThrow(/never truncated/);
    expect(await refused(user.dawit, "SELECT * FROM letter_templates")).toMatch(/permission denied/);   // no direct access: only through the functions
  });
  it("BEES: a letterhead image in private storage, a draft naming it, approval by the other Finance Manager; retirement", async () => {
    const png = makePng(400, 80); const key = "a".repeat(64); await storage.putObject(key, png);
    const asset = (await call(user.abebe, "SELECT letter_asset_add($1, $2, 'image/png', $3, $4, 400, 80) AS id", [BEES, key, sha(png), png.length]))[0].id;
    expect(await refused(user.dawit, "SELECT letter_asset_add($1, $2, 'image/png', $3, 1, 1, 1)", [BEES, "b".repeat(64), "c".repeat(64)])).toMatch(/only a Finance Manager/);
    // Who may read the image: who prepares or approves BEES's template, and who has letter access to an account BEES owns (ASKU and Berbero share its CBE account); nobody else.
    const reads = async (who: string) => (await call(who, "SELECT letter_asset_object($1) AS k", [asset]))[0].k;
    expect(await reads(TSION)).toBe(key); expect(await reads(user.meron)).toBe(key); expect(await reads(user.nardos)).toBe(key);
    expect(await reads(user.bereket)).toBeNull(); expect(await reads(user.dawit)).toBe(key);   // Dawit is ASKU's Finance Manager: ASKU shares the BEES account
    const layout = { ...LETTER_STARTERS.bees.layout, footer: { asset, width: 467 } };
    const first = (await call(user.abebe, "SELECT letter_template_save($1, $2, $3) AS id", [BEES, layout, wordingV2]))[0].id;
    await call(TSION, "SELECT letter_template_approve($1, 'Rendered sample reviewed')", [first]);
    beesTemplate = (await call(TSION, "SELECT letter_template_save($1, $2, $3) AS id", [BEES, layout, wordingV2]))[0].id;
    await call(user.abebe, "SELECT letter_template_approve($1, 'Second sample reviewed')", [beesTemplate]);   // replaces version 1, which is retired
    expect((await rows(owner, "SELECT version, status, retired_reason FROM letter_templates WHERE company_id = $1 ORDER BY version", [BEES]))).toEqual([
      { version: 1, status: "RETIRED", retired_reason: "replaced by version 2" }, { version: 2, status: "APPROVED", retired_reason: null }]);
    expect(await refused(user.abebe, "SELECT letter_template_retire($1, '')", [beesTemplate])).toMatch(/reason is required/);
    const audit = await rows(owner, "SELECT action FROM audit_events WHERE company_id = $1 AND action LIKE 'LETTER_%' ORDER BY occurred_at", [BEES]);
    expect(audit.map((a) => a.action)).toEqual(["LETTER_ASSET_UPLOADED", "LETTER_TEMPLATE_DRAFTED", "LETTER_TEMPLATE_APPROVED", "LETTER_TEMPLATE_DRAFTED", "LETTER_TEMPLATE_APPROVED"]);
  });
});

describe("which payments may have a letter", () => {
  const facts = (who: string, inst: string) => refused(who, "SELECT transfer_letter_facts($1)", [inst]);
  it("bank transfers to a bank account or a short code, once authorized; never cash, cheque, a wallet payment, a mobile number, a held or unauthorized payment", async () => {
    await as(user.meron, async (c) => {
      for (const [method, why] of [["CHEQUE", /cheque payments use their voucher/]] as const) {   // cash and Telebirr take the same refusal (any method but TRANSFER); a Telebirr payment comes from a wallet: next test
        const r = await authorized(c, { method });
        expect(await fails(c, "SELECT transfer_letter_facts($1)", [r.inst[0]])).toMatch(why);
      }
      const reserved = (await authorized(c, {})).inst[0];
      await c.query("SAVEPOINT s"); await actAs(c, user.meron);
      const draft = await (await import("./helpers")).mk(c, user.meron, {});
      const inst = (await c.query("SELECT id FROM payment_installments WHERE request_id = $1", [draft])).rows[0].id;
      expect(await fails(c, "SELECT transfer_letter_facts($1)", [inst])).toMatch(/only for an authorized payment/);
      expect((await c.query("SELECT transfer_letter_facts($1, true) AS f", [inst])).rows[0].f.templateStatus).toBe("APPROVED");   // the preview is allowed
      void reserved;
    });
    expect(await facts(user.bereket, askuReq.inst[0])).toMatch(/installment not found/);   // another company's request
  });
  it("a held payment, or details that are no longer current, have no letter", async () => {
    await owner.query("ALTER TABLE payment_requests DISABLE TRIGGER USER"); await owner.query("UPDATE payment_requests SET destination_review = 'REVERIFY' WHERE id = $1", [askuReq.id]); await owner.query("ALTER TABLE payment_requests ENABLE TRIGGER USER");
    expect(await facts(user.meron, askuReq.inst[0])).toMatch(/is held/);
    await owner.query("ALTER TABLE payment_requests DISABLE TRIGGER USER"); await owner.query("UPDATE payment_requests SET destination_review = NULL WHERE id = $1", [askuReq.id]); await owner.query("ALTER TABLE payment_requests ENABLE TRIGGER USER");
  });
  it("a payment from a wallet uses the voucher", async () => {
    await owner.query("BEGIN"); await owner.query("SET LOCAL session_replication_role = replica");
    for (const k of (await rows(owner, "SELECT conname FROM pg_constraint WHERE conrelid = 'company_bank_accounts'::regclass AND contype = 'c'"))) await owner.query(`ALTER TABLE company_bank_accounts DROP CONSTRAINT ${k.conname}`);   // rolled back below
    try {
      await owner.query("UPDATE company_bank_accounts SET account_kind = 'WALLET' WHERE id = $1", [AWASH]);
      await actAs(owner, user.meron);
      expect(await owner.query("SELECT transfer_letter_facts($1)", [askuReq.inst[0]]).then(() => "", (e) => e.message)).toMatch(/Telebirr voucher, never a bank letter/);
    } finally { await owner.query("ROLLBACK"); }
  });
  it("without an abbreviation or an approved template of the issuer there is no letter, for every company using the account", async () => {
    await owner.query("BEGIN"); await owner.query("UPDATE letter_templates SET status = 'RETIRED', retired_at = now(), retired_by = $2, retired_reason = 'test' WHERE id = $1", [beesTemplate, user.abebe]);
    try {
      await actAs(owner, user.nardos);
      expect(await owner.query("SELECT transfer_letter_facts($1)", [berberoReq.inst[0]]).then(() => "", (e) => e.message)).toMatch(/BEES PLC has no approved letter template/);
    } finally { await owner.query("ROLLBACK"); }
  });
});

describe("generating letters", () => {
  const generate = (who: string, inst: string, template: string, reason: string | null = null) => L.generateLetter(who, inst, template, reason);
  const letter = async (id: string) => (await rows(owner, "SELECT l.*, n.number_text, n.cancelled_reason FROM transfer_letters l JOIN letter_numbers n ON n.id = l.number_id WHERE l.id = $1", [id]))[0];
  let first = { id: "", number: "" }, year = 0;
  it("an Accountant of the paying company generates the first letter: the issuer's number, the PDF in private storage, its hash, a snapshot, audit", async () => {
    year = (await rows(owner, "SELECT ethiopian_year(letter_today()) y"))[0].y;
    await expect(generate(user.dawit, askuReq.inst[0], askuTemplate)).rejects.toThrow(/only an Accountant of the paying company/);
    const before = stored().length;
    first = await generate(user.meron, askuReq.inst[0], askuTemplate);
    expect(first.number).toBe(`ASKU-PMS-001/${year}`);
    const l = await letter(first.id); const files = stored();
    expect(files.length).toBe(before + 1); expect(files).toContain(l.object_key);
    const pdf = readFileSync(join(env.dir, l.object_key)); expect(sha(pdf)).toBe(l.sha256); expect(l.size_bytes).toBe(pdf.length);
    expect(l).toMatchObject({ issuer_company_id: ASKU, debtor_company_id: ASKU, request_id: askuReq.id, installment_id: askuReq.inst[0], template_id: askuTemplate, wording_version_id: wordingV2, amount: "600.00", destination_type: "BANK_ACCOUNT", generated_by: user.meron });
    // The snapshot: every printed value, the full numbers only encrypted.
    expect(l.snapshot.number).toBe(first.number); expect(l.snapshot.printed.sourceAccount).toBe("••••1032"); expect(l.snapshot.printed.account).toBe("••••2210");
    expect(JSON.stringify(l.snapshot)).not.toMatch(/0131000001032|1000555512210/);
    expect(l.snapshot.printed.words).toBe("ስድስት መቶ ብር ብቻ");
    const audit = (await rows(owner, "SELECT action FROM audit_events WHERE (entity_id = $1 OR metadata->>'letter' = $1::text OR entity_id = $2) ORDER BY occurred_at", [first.id, ASKU])).map((a) => a.action);
    expect(audit).toEqual(expect.arrayContaining(["COMPANY_LETTER_ABBREV_LOCKED", "LETTER_NUMBER_ALLOCATED", "TRANSFER_LETTER_GENERATED"]));
    expect(await refused(user.admin, "SELECT set_company_letter_abbrev($1, 'ASK')", [ASKU])).toMatch(/locked/);
  });
  it("the PDF: A4, both Noto Serif Ethiopic subsets embedded, and its text is the letter (number, date, accounts, amount in figures and words, beneficiary, bank, branch)", async () => {
    const l = await letter(first.id), pdf = readFileSync(join(env.dir, l.object_key)), raw = pdf.toString("latin1");
    expect(raw).toMatch(/\/MediaBox \[0 0 595\.28 841\.89\]/);
    expect(raw.match(/\/FontName \/[A-Z]{6}\+NotoSerifEthiopic-Regular/g)?.length).toBe(2);
    expect(raw.match(/\/FontFile2/g)?.length).toBe(2);
    const text = pdfText(pdf).replace(/\s+/g, " ");
    for (const s of [first.number, ethiopianDateText(l.letter_date, W), "ለአዋሽ ባንክ", "አዲስ አበባ", "0131000001032", "ቦሌ ቅርንጫፍ", "600.00", "ስድስት መቶ ብር ብቻ", "Hawassa Packaging PLC", "የኢትዮጵያ ንግድ ባንክ", "ሀዋሳ ቅርንጫፍ", "1000555512210", "ከሠላምታ ጋር", "ግልባጭ"])
      expect(text, s).toContain(s);
    expect(text).not.toMatch(/DRAFT|NOT ISSUED|SAMPLE/);
  });
  it("one letter per installment: the second installment takes the next number; the same installment again needs a reason", async () => {
    const second = await generate(user.lidya, askuReq.inst[1], askuTemplate);
    expect(second.number).toBe(`ASKU-PMS-002/${year}`);
    expect((await letter(second.id)).snapshot.printed.words).toBe("አራት መቶ ብር ከሀምሳ ሳንቲም ብቻ");
    await expect(generate(user.meron, askuReq.inst[0], askuTemplate)).rejects.toThrow(/already has letter ASKU-PMS-001.*say why/);
    await expect(owner.query("INSERT INTO transfer_letters (request_id, installment_id, issuer_company_id, debtor_company_id, template_id, wording_version_id, number_id, letter_date, ethiopian_date, amount, destination_type, snapshot, generated_by, object_key, sha256, size_bytes) SELECT request_id, installment_id, issuer_company_id, debtor_company_id, template_id, wording_version_id, (SELECT id FROM letter_numbers WHERE number_text LIKE 'ASKU-PMS-002%'), letter_date, ethiopian_date, amount, destination_type, snapshot, generated_by, $2, sha256, size_bytes FROM transfer_letters WHERE id = $1", [first.id, "d".repeat(64)])).rejects.toThrow(/transfer_letters_one_current|duplicate key/);
  });
  it("regeneration: a new number and date, the earlier letter and its number kept as superseded, both downloadable as stored", async () => {
    const again = await generate(user.meron, askuReq.inst[0], askuTemplate, "Bank asked for a new letter");
    expect(again.number).toBe(`ASKU-PMS-003/${year}`);
    const old = await letter(first.id);
    expect(old).toMatchObject({ superseded_by: user.meron, superseded_reason: "Bank asked for a new letter", replaced_by_letter: again.id, cancelled_reason: "superseded: Bank asked for a new letter" });
    for (const id of [first.id, again.id]) { const d = await L.downloadLetter(user.meron, id); expect(sha(d.pdf)).toBe((await letter(id)).sha256); }
    expect((await rows(owner, "SELECT count(*)::int n FROM audit_events WHERE action = 'TRANSFER_LETTER_DOWNLOADED' AND entity_id IN ($1, $2)", [first.id, again.id]))[0].n).toBe(2);
    expect((await rows(owner, "SELECT count(*)::int n FROM audit_events WHERE action = 'TRANSFER_LETTER_SUPERSEDED' AND entity_id = $1", [first.id]))[0].n).toBe(1);
    const list = await committed(async (c) => { await actAs(c, user.meron); return (await c.query("SELECT number_text, superseded_at IS NOT NULL AS old FROM transfer_letters_of($1)", [askuReq.id])).rows; });
    expect(list).toEqual([{ number_text: `ASKU-PMS-003/${year}`, old: false }, { number_text: `ASKU-PMS-001/${year}`, old: true }, { number_text: `ASKU-PMS-002/${year}`, old: false }]);
  });
  it("letters, numbers and registers never change, are never deleted, and a stored file whose bytes changed is not served", async () => {
    await expect(owner.query("UPDATE transfer_letters SET snapshot = '{}' WHERE id = $1", [first.id])).rejects.toThrow(/never changes/);
    await expect(owner.query("UPDATE transfer_letters SET superseded_reason = 'other' WHERE id = $1", [first.id])).rejects.toThrow(/never changes/);
    await expect(owner.query("DELETE FROM transfer_letters WHERE id = $1", [first.id])).rejects.toThrow(/never deleted/);
    await expect(owner.query("UPDATE letter_numbers SET sequence = 99 WHERE number_text LIKE 'ASKU-PMS-001%'")).rejects.toThrow(/never changes/);
    await expect(owner.query("UPDATE letter_number_registers SET last_sequence = 1 WHERE company_id = $1", [ASKU])).rejects.toThrow(/never change backwards/);
    await expect(owner.query("TRUNCATE letter_numbers CASCADE")).rejects.toThrow(/never truncated/);
    expect(await refused(user.meron, "SELECT * FROM transfer_letters")).toMatch(/permission denied/);
    expect(await refused(user.meron, "SELECT transfer_letter_store($1, $2, $3, 1)", [first.id, "e".repeat(64), "e".repeat(64)])).toMatch(/stored by the generation/);
    const l = await letter(first.id), file = join(env.dir, l.object_key), good = readFileSync(file);
    writeFileSync(file, Buffer.concat([good, Buffer.from("x")]));
    await expect(L.downloadLetter(user.meron, first.id)).rejects.toThrow(/does not match its recorded fingerprint/);
    writeFileSync(file, good);
  });
  it("access: another company, a group reporter, and anyone who may not see the source account's full number neither list nor download", async () => {
    for (const who of [user.bereket, user.selam, user.nardos]) {
      await expect(L.downloadLetter(who, first.id)).rejects.toThrow(/letter not found/);
      expect(await committed(async (c) => { await actAs(c, who); return (await c.query("SELECT * FROM transfer_letters_of($1)", [askuReq.id])).rows; })).toEqual([]);
    }
  });
  it("a shared account, TICK access: Berbero's Accountant generates; BEES (the owner) issues with its own template and numbering, without Berbero's name", async () => {
    expect(await committed(async (c) => { await actAs(c, user.nardos); return (await c.query("SELECT app_account_access($1) a, letter_account_access($1) l", [CBE])).rows[0]; })).toEqual({ a: "TICK", l: "TICK" });
    const b = await generate(user.nardos, berberoReq.inst[0], beesTemplate);
    expect(b.number).toBe(`BEES-PMS-001/${year}`);
    const l = await letter(b.id); expect(l).toMatchObject({ issuer_company_id: BEES, debtor_company_id: BERBERO, generated_by: user.nardos });
    const text = pdfText(readFileSync(join(env.dir, l.object_key))).replace(/\s+/g, " ");
    for (const s of ["Bees general trading plc", "ቢስ ጀነራል ትሬዲንግ", "1000200034417", "1,555,555.00", "አንድ ሚሊዮን አምስት መቶ ሀምሳ አምስት ሺህ አምስት መቶ ሀምሳ አምስት ብር ብቻ", "Ethio Chemicals SC", "አዋሽ ባንክ", "ዋና መስሪያ ቤት"]) expect(text, s).toContain(s);
    expect(text).not.toMatch(/Berbero|BERBERO|በርበሮ|on behalf|ስም/i);
    expect(sha((await L.downloadLetter(user.nardos, b.id)).pdf)).toBe(l.sha256);   // reads the complete letter
    // DM4 is unchanged outside the letter: the account's number is still not revealed to Berbero.
    expect(await committed(async (c) => { await actAs(c, user.nardos); return (await c.query("SELECT reveal_account_number($1) v", [CBE])).rows[0].v; })).toBeNull();
    // The owner's staff read it (the issuer), though they cannot see Berbero's request; ASKU, which only shares the account, does not.
    expect(sha((await L.downloadLetter(user.samuel, b.id)).pdf)).toBe(l.sha256);
    await expect(L.downloadLetter(user.meron, b.id)).rejects.toThrow(/letter not found/);
  });
  it("a shared account, USE access: ASKU's Accountant generates a letter for ASKU's payment from the BEES account; BEES issues it", async () => {
    const r = await committed(async (c) => authorized(c, { account: CBE, amounts: [2500] }));
    expect(await committed(async (c) => { await actAs(c, user.meron); return (await c.query("SELECT app_account_access($1) a, letter_account_access($1) l", [CBE])).rows[0]; })).toEqual({ a: "NONE", l: "USE" });
    const u = await generate(user.meron, r.inst[0], beesTemplate);
    expect(u.number).toBe(`BEES-PMS-002/${year}`);
    expect(await letter(u.id)).toMatchObject({ issuer_company_id: BEES, debtor_company_id: ASKU });
    const text = pdfText(await L.downloadLetter(user.meron, u.id).then((d) => d.pdf)).replace(/\s+/g, " ");
    expect(text).toContain("1000200034417"); expect(text).not.toMatch(/ASKU|አስኩ/);
    await expect(L.downloadLetter(user.nardos, u.id)).rejects.toThrow(/letter not found/);   // Berbero shares the account but is neither the payer nor the issuer
  });
  it("a shared account, access revoked: the paying company's people neither generate nor read any more; nothing is used", async () => {
    const r = await committed(async (c) => authorized(c, { company: BERBERO, amounts: [900] }));
    const done = (await rows(owner, "SELECT id FROM transfer_letters WHERE debtor_company_id = $1 LIMIT 1", [BERBERO]))[0].id;
    await owner.query("UPDATE company_bank_account_access SET revoked_at = now(), revoked_by = $3 WHERE account_id = $1 AND company_id = $2", [CBE, BERBERO, user.abebe]);
    try {
      expect(await committed(async (c) => { await actAs(c, user.nardos); return (await c.query("SELECT letter_account_access($1) l", [CBE])).rows[0].l; })).toBeNull();
      const before = (await rows(owner, "SELECT last_sequence FROM letter_number_registers WHERE company_id = $1", [BEES]))[0].last_sequence;
      await expect(generate(user.nardos, r.inst[0], beesTemplate)).rejects.toThrow(/no active access to (that|the source) account/);
      await expect(L.downloadLetter(user.nardos, done)).rejects.toThrow(/letter not found/);
      expect(await committed(async (c) => { await actAs(c, user.nardos); return (await c.query("SELECT * FROM transfer_letters_of($1)", [berberoReq.id])).rows; })).toEqual([]);
      expect((await rows(owner, "SELECT last_sequence FROM letter_number_registers WHERE company_id = $1", [BEES]))[0].last_sequence).toBe(before);
    } finally { /* a revoked grant is immutable (it stays revoked); no later test pays from this account for Berbero */ }
  });
  it("Option A: generating and downloading a letter notifies nobody and changes nothing about the payment (a letter is not proof of payment)", async () => {
    const r = await committed(async (c) => authorized(c, { amounts: [333] }));
    const snap = async () => ({ req: (await rows(owner, "SELECT workflow_state, version, cheque_no, bank_reference, bank_processed_at, paid_at, first_sent_at, updated_at FROM payment_requests WHERE id = $1", [r.id]))[0],
      outbox: (await rows(owner, "SELECT count(*)::int n FROM notification_outbox"))[0].n, notices: (await rows(owner, "SELECT count(*)::int n FROM user_notifications"))[0].n,
      events: (await rows(owner, "SELECT count(*)::int n FROM request_events WHERE request_id = $1", [r.id]))[0].n, balance: (await rows(owner, "SELECT current_balance, reserved_balance FROM company_bank_accounts WHERE id = $1", [AWASH]))[0] });
    const before = await snap();
    const g = await generate(user.meron, r.inst[0], askuTemplate); await L.downloadLetter(user.meron, g.id);
    expect(await snap()).toEqual(before);
    expect((await rows(owner, "SELECT DISTINCT action FROM audit_events WHERE entity_id = $1 ORDER BY 1", [g.id])).map((x) => x.action)).toEqual(["TRANSFER_LETTER_DOWNLOADED", "TRANSFER_LETTER_GENERATED"]);
  });
  it("generating a letter never marks a payment executed, sent or paid", async () => {
    const st = await rows(owner, "SELECT workflow_state, cheque_no, bank_reference, bank_processed_at, paid_at, first_sent_at FROM payment_requests WHERE id IN ($1, $2)", [askuReq.id, berberoReq.id]);
    expect(st).toEqual([0, 1].map(() => ({ workflow_state: "AUTHENTICATED", cheque_no: null, bank_reference: null, bank_processed_at: null, paid_at: null, first_sent_at: null })));
  });
});

describe("numbering under concurrency, failures and the change of year", () => {
  const lastAsku = async () => Number((await rows(owner, "SELECT last_sequence FROM letter_number_registers WHERE company_id = $1 AND ethiopian_year = ethiopian_year(letter_today())", [ASKU]))[0].last_sequence);
  const pad = (n: number) => String(n).padStart(3, "0");
  it("eight installments generated at the same moment take eight consecutive numbers, none twice", async () => {
    const r = await committed(async (c) => authorized(c, { amounts: [100, 101, 102, 103, 104, 105, 106, 107] })), base = await lastAsku();
    const out = await Promise.all(r.inst.map((i, k) => L.generateLetter(k % 2 ? user.meron : user.lidya, i, askuTemplate, null)));
    const seqs = out.map((o) => Number(/-PMS-(\d+)\//.exec(o.number)![1])).sort((a, b) => a - b);
    expect(seqs).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((k) => base + k));
    const dup = await rows(owner, "SELECT number_text FROM letter_numbers GROUP BY number_text HAVING count(*) > 1");
    expect(dup).toEqual([]);
  });
  it("two generations of one installment at the same moment: one letter, one number", async () => {
    const r = await committed(async (c) => authorized(c, { amounts: [55] })), base = await lastAsku();
    const res = await Promise.allSettled([L.generateLetter(user.meron, r.inst[0], askuTemplate, null), L.generateLetter(user.lidya, r.inst[0], askuTemplate, null)]);
    expect(res.filter((x) => x.status === "fulfilled").length).toBe(1);
    expect((await rows(owner, "SELECT count(*)::int n FROM transfer_letters WHERE installment_id = $1", [r.inst[0]]))[0].n).toBe(1);
    expect(await lastAsku()).toBe(base + 1);
  });
  it("storage fails, or the database fails after the file was stored: no number is used, no row and no file stay; the retry takes the same number", async () => {
    const r = await committed(async (c) => authorized(c, { amounts: [77, 78] }));
    const files = stored(), last = lastAsku, base = await lastAsku();
    vi.mocked(storage.putObject).mockRejectedValueOnce(new Error("disk full"));
    await expect(L.generateLetter(user.meron, r.inst[0], askuTemplate, null)).rejects.toThrow(/could not be stored.*no number was used/);
    expect(await last()).toBe(base); expect(stored()).toEqual(files);
    env.failSql = "transfer_letter_store";
    await expect(L.generateLetter(user.meron, r.inst[0], askuTemplate, null)).rejects.toThrow(/connection lost/);
    expect(await last()).toBe(base); expect(stored()).toEqual(files);
    expect((await rows(owner, "SELECT count(*)::int n FROM transfer_letters WHERE installment_id = $1", [r.inst[0]]))[0].n).toBe(0);
    const ok = await L.generateLetter(user.meron, r.inst[0], askuTemplate, null);
    expect(ok.number).toMatch(new RegExp(`-PMS-${pad(base + 1)}/`));
    // The commit happens and the reply is lost: the file stays with its row; a retry is told the letter exists.
    env.script.push("lose-reply");
    await expect(L.generateLetter(user.meron, r.inst[1], askuTemplate, null)).rejects.toThrow(/terminated/);
    const kept = (await rows(owner, "SELECT object_key FROM transfer_letters WHERE installment_id = $1", [r.inst[1]]))[0];
    expect(stored()).toContain(kept.object_key);
    await expect(L.generateLetter(user.meron, r.inst[1], askuTemplate, null)).rejects.toThrow(new RegExp(`already has letter ASKU-PMS-${pad(base + 2)}`));
  });
  it("a letter without its PDF is never committed", async () => {
    const r = await committed(async (c) => authorized(c, { amounts: [10] })), base = await lastAsku();
    const err = await committed(async (c) => { await actAs(c, user.meron);
      const f = (await c.query("SELECT transfer_letter_facts($1) AS f", [r.inst[0]])).rows[0].f;
      await c.query("SELECT * FROM transfer_letter_issue($1, $2, $3, $4)", [r.inst[0], askuTemplate, { amount: f.amount, issuer: f.issuer }, ethiopianDateText(f.date, W)]);
    }).then(() => "", (e) => e.message);
    expect(err).toMatch(/cannot be kept without its PDF/);
    expect(await lastAsku()).toBe(base);
  });
  it("Pagume 6 of 2019 takes the 2019 register; Meskerem 1 starts 2020 at 001", async () => {
    // TEST ONLY: today's date replaced on this scratch database.
    const r = await committed(async (c) => authorized(c, { amounts: [20, 21] })), base = await lastAsku();   // today's year is 2019 until 11 September 2027
    await owner.query("CREATE OR REPLACE FUNCTION letter_today() RETURNS date LANGUAGE sql STABLE AS $$ SELECT '2027-09-11'::date $$");
    const pagume = await L.generateLetter(user.meron, r.inst[0], askuTemplate, null);
    await owner.query("CREATE OR REPLACE FUNCTION letter_today() RETURNS date LANGUAGE sql STABLE AS $$ SELECT '2027-09-12'::date $$");
    const meskerem = await L.generateLetter(user.meron, r.inst[1], askuTemplate, null);
    expect(pagume.number).toBe(`ASKU-PMS-${pad(base + 1)}/2019`); expect(meskerem.number).toBe("ASKU-PMS-001/2020");
    const dates = await rows(owner, "SELECT ethiopian_date FROM transfer_letters WHERE id IN ($1, $2) ORDER BY letter_date", [pagume.id, meskerem.id]);
    expect(dates.map((d) => d.ethiopian_date)).toEqual(["ቀን፡ ጳጉሜ 6 ቀን 2019 ዓ.ም", "ቀን፡ መስከረም 1 ቀን 2020 ዓ.ም"]);
    expect(pdfText(readFileSync(join(env.dir, (await rows(owner, "SELECT object_key FROM transfer_letters WHERE id = $1", [pagume.id]))[0].object_key)))).toContain("ጳጉሜ 6");
    await owner.query("CREATE OR REPLACE FUNCTION letter_today() RETURNS date LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$ SELECT (clock_timestamp() AT TIME ZONE 'Africa/Addis_Ababa')::date $$");
  });
  it("the preview is watermarked, carries no number, and allocates, stores and audits nothing", async () => {
    const r = await committed(async (c) => authorized(c, { amounts: [30] }));
    const before = { files: stored(), regs: await rows(owner, "SELECT * FROM letter_number_registers ORDER BY 1, 2"), audit: (await rows(owner, "SELECT count(*)::int n FROM audit_events"))[0].n };
    const pdf = await L.previewLetterPdf(user.meron, r.inst[0]);
    const text = pdfText(pdf);
    expect(text).toContain("DRAFT — NOT ISSUED"); expect(text).toContain(L.NUMBER_PENDING); expect(text).not.toMatch(/ASKU-PMS-/);
    expect({ files: stored(), regs: await rows(owner, "SELECT * FROM letter_number_registers ORDER BY 1, 2"), audit: (await rows(owner, "SELECT count(*)::int n FROM audit_events"))[0].n }).toEqual(before);
  });
});

describe("refusal at submission when the account's owner cannot issue the letter (20261126000200)", () => {
  /** Runs fn on the owner connection acting as `who`, inside a transaction that is always rolled back. */
  async function inTx<T>(fn: (c: Client) => Promise<T>): Promise<T> { await owner.query("BEGIN"); try { return await fn(owner); } finally { await owner.query("ROLLBACK"); } }
  const draft = async (c: Client, who: string, o: Record<string, unknown>) => { await actAs(c, who); return (await import("./helpers")).mk(c, who, o); };
  it("BEES's template retired: a transfer from the BEES account, by ASKU which uses it, is refused with an actionable message; a draft is still saved", async () => {
    const msg = await inTx(async (c) => {
      await c.query("UPDATE letter_templates SET status = 'RETIRED', retired_at = now(), retired_by = $2, retired_reason = 'test' WHERE id = $1", [beesTemplate, user.abebe]);
      const d = await draft(c, user.meron, { account: CBE, amounts: [500] });   // (Berbero's grant on this account was revoked above)
      expect((await rows(c, "SELECT workflow_state::text s FROM payment_requests WHERE id = $1", [d]))[0].s).toBe("DRAFT");
      expect((await rows(c, "SELECT letter_issuer_problem($1) p", [CBE]))[0].p).toMatch(/BEES PLC .* has no approved bank transfer letter template/);
      return c.query("SELECT wf_submit($1)", [d]).then(() => "", (e) => e.message);
    });
    expect(msg).toMatch(/this bank transfer cannot be submitted: BEES PLC \(the owner of the source account\) has no approved bank transfer letter template: a Finance Manager of BEES PLC approves one under Letter templates/);
  });
  it("the same for ASKU, which only uses the BEES account, and for a missing abbreviation; a cheque or a payment from the owner's other account is not affected", async () => {
    await inTx(async (c) => {
      await c.query("ALTER TABLE companies DISABLE TRIGGER USER"); await c.query("UPDATE companies SET letter_abbrev = NULL, letter_abbrev_locked_at = NULL WHERE id = $1", [BEES]); await c.query("ALTER TABLE companies ENABLE TRIGGER USER");
      const t = await draft(c, user.meron, { account: CBE, amounts: [700] });
      await c.query("SAVEPOINT refused");
      expect(await c.query("SELECT wf_submit($1)", [t]).then(() => "", (e) => e.message)).toMatch(/BEES PLC \(the owner of the source account\) has no letter abbreviation yet/);
      await c.query("ROLLBACK TO SAVEPOINT refused");
      const cheque = await draft(c, user.meron, { account: CBE, amounts: [700], method: "CHEQUE" });
      expect((await rows(c, "SELECT wf_submit($1) v", [cheque]))[0].v).toBeGreaterThan(0);
      const own = await draft(c, user.meron, { amounts: [700] });   // ASKU's own Awash account: ASKU can issue
      expect((await rows(c, "SELECT wf_submit($1) v", [own]))[0].v).toBeGreaterThan(0);
    });
  });
  it("a payment already submitted stays as it is; the rule is at submission only", async () => {
    await inTx(async (c) => {
      await c.query("UPDATE letter_templates SET status = 'RETIRED', retired_at = now(), retired_by = $2, retired_reason = 'test' WHERE id = $1", [beesTemplate, user.abebe]);
      expect((await rows(c, "SELECT workflow_state::text s FROM payment_requests WHERE id = $1", [berberoReq.id]))[0].s).toBe("AUTHENTICATED");
    });
  });
});

