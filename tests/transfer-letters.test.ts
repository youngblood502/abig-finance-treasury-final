import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { Client } from "pg";
import type { Tx } from "../src/lib/db";
import { encryptSecret } from "../src/lib/crypto";
import { amountFigure, amountInWords, ethiopianDateText, isEthiopianLeap, scaleLimit, scaleProblem, toEthiopian, wordingScales, type Wording, type WordingScale } from "../src/lib/ethiopian";
import { scaleRows, scalesFromForm, wordingFromForm } from "../src/lib/letter-wording";
import { LETTER_STARTERS } from "../src/lib/letter-starters";
import { actAs, ASKU, authorized, AWASH, BD_ETHIO, BD_HAWASSA, BERBERO, CBE, fails, rows, setupDb, user } from "./helpers";
import { makePng } from "./images";

// Bank transfer letters (01 §8–§11, 02 Phase 6; migrations 20261126000000_transfer_letters and 20261127000000_simplified_letter_templates). The Ethiopian calendar
// and amounts in words; templates (named, no approval, edited in place with a revision, deleted by hiding them; the module's access) and the company's letterhead,
// footer and abbreviation; the template chosen for a letter; the approved common wording (two people, unchanged); the eligibility of every route;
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
/** TEST ONLY scale words for 10^9 and above (the real ones are Finance's to give under Letter templates, Standard wording). */
const BIG: WordingScale[] = [{ power: 9, word: "ቢሊዮን" }, { power: 12, word: "ትሪሊዮን" }, { power: 15, word: "ኳድሪሊዮን" }, { power: 18, word: "ኩንቲሊዮን" }];
/** A wording in the list shape: the legacy thousand and million words as scales 10^3 and 10^6, then `extra`. Every other text unchanged. */
const withScales = (w: Wording, extra: WordingScale[] = []): Wording => { const { thousand, million, billion: _b, ...rest } = w; return { ...rest, scales: [{ power: 3, word: thousand! }, { power: 6, word: million! }, ...extra] }; };
let WS: Wording;
let W: Wording, wordingV1 = "", wordingV2 = "", askuTemplate = "", beesTemplate = "", beesFooter = "", askuHead = "";
/** With LETTER_PDF_OUT set, the example PDFs the tests make are written there for review. */
const example = (name: string, pdf: Buffer) => { const d = process.env.LETTER_PDF_OUT; if (d) { mkdirSync(d, { recursive: true }); writeFileSync(join(d, name), pdf); } };
let askuReq: { id: string; inst: string[] }, berberoReq: { id: string; inst: string[] };

beforeAll(async () => {
  ({ owner, as, appUrl: env.appUrl } = await setupDb(DB));
  ({ entries: W, id: wordingV1 } = (await rows(owner, "SELECT id, entries FROM letter_wording_versions WHERE version = 1"))[0]);
  WS = withScales(W);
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
  it("scales: the list form writes exactly what the legacy thousand and million words wrote", () => {
    expect(wordingScales(W)).toEqual([{ power: 3, word: "ሺህ" }, { power: 6, word: "ሚሊዮን" }]);
    for (const a of ["13000.00", "1500000", "222222.22", "2586753.32", "1111111.11", "400.5", "0.05", "100", "1000", "999999999.99", "100000001", "1000000"])
      expect(amountInWords(a, WS), a).toBe(amountInWords(a, W));
  });
  it("scales: billions, trillions and higher, with every group combination, zero groups skipped, the leading one written", () => {
    const B = withScales(W, BIG);
    expect(amountInWords("2345678901.23", B)).toBe("ሁለት ቢሊዮን ሶስት መቶ አርባ አምስት ሚሊዮን ስድስት መቶ ሰባ ስምንት ሺህ ዘጠኝ መቶ አንድ ብር ከሃያ ሶስት ሳንቲም ብቻ");
    expect(amountInWords("1000000000", B)).toBe("አንድ ቢሊዮን ብር ብቻ");
    expect(amountInWords("1000000000005", B)).toBe("አንድ ትሪሊዮን አምስት ብር ብቻ");
    expect(amountInWords("1000000001000.10", B)).toBe("አንድ ትሪሊዮን አንድ ሺህ ብር ከአስር ሳንቲም ብቻ");
    expect(amountInWords("12000340000000", B)).toBe("አስራ ሁለት ትሪሊዮን ሶስት መቶ አርባ ሚሊዮን ብር ብቻ");
    expect(amountInWords("999999999999999.99", B)).toBe("ዘጠኝ መቶ ዘጠና ዘጠኝ ትሪሊዮን ዘጠኝ መቶ ዘጠና ዘጠኝ ቢሊዮን ዘጠኝ መቶ ዘጠና ዘጠኝ ሚሊዮን ዘጠኝ መቶ ዘጠና ዘጠኝ ሺህ ዘጠኝ መቶ ዘጠና ዘጠኝ ብር ከዘጠና ዘጠኝ ሳንቲም ብቻ");
    expect(amountInWords("1000000000000000", B)).toBe("አንድ ኳድሪሊዮን ብር ብቻ");
    // Beyond what a JavaScript number holds exactly: 10^18 + 1 (whole birr are handled as BigInt).
    expect(amountInWords("1000000000000000001", B)).toBe("አንድ ኩንቲሊዮን አንድ ብር ብቻ");
    expect(amountInWords("123456789012345678901.01", B)).toBe("አንድ መቶ ሃያ ሶስት ኩንቲሊዮን አራት መቶ ሀምሳ ስድስት ኳድሪሊዮን ሰባት መቶ ሰማንያ ዘጠኝ ትሪሊዮን አስራ ሁለት ቢሊዮን ሶስት መቶ አርባ አምስት ሚሊዮን ስድስት መቶ ሰባ ስምንት ሺህ ዘጠኝ መቶ አንድ ብር ከአንድ ሳንቲም ብቻ");
  });
  it("scales: the boundary of each configuration; above it the amount is refused with an explanation, never shortened", () => {
    const upTo = (n: number) => withScales(W, BIG.slice(0, n));
    expect(amountInWords("999999999.99", upTo(0))).toMatch(/^ዘጠኝ መቶ ዘጠና ዘጠኝ ሚሊዮን .* ከዘጠና ዘጠኝ ሳንቲም ብቻ$/);
    expect(() => amountInWords("1000000000", upTo(0))).toThrow(/no word for a billion \(10\^9\)\. Its scales reach 999,999,999\.99 birr \(highest: million, 10\^6\)\. Add the next scale under Letter templates, Standard wording/);
    expect(() => amountInWords("1000000000", W)).toThrow(/no word for a billion/);   // the legacy wording, as before
    expect(amountInWords("999999999999.99", upTo(1))).toMatch(/^ዘጠኝ መቶ ዘጠና ዘጠኝ ቢሊዮን /);
    expect(() => amountInWords("1000000000000", upTo(1))).toThrow(/no word for a trillion \(10\^12\)\. Its scales reach 999,999,999,999\.99 birr/);
    expect(() => amountInWords("10000000000000000", upTo(1))).toThrow(/no word for a trillion \(10\^12\) or higher \(this amount needs 10\^15\)/);
    expect(scaleLimit(wordingScales(upTo(4)))).toBe(10n ** 21n - 1n);
    // A list with a gap writes only up to the gap (the database never saves one; this is the conversion's own safety).
    expect(() => amountInWords("5000000000000", { ...WS, scales: [...WS.scales!, { power: 12, word: "x" }] })).toThrow(/no word for a billion/);
  });
  it("scales: what may be saved; the form's rows; nothing else in the wording changes", () => {
    expect(scaleProblem(wordingScales(withScales(W, BIG)))).toBeNull();
    expect(scaleProblem([])).toMatch(/at least the word for a thousand/);
    expect(scaleProblem([{ power: 3, word: "ሺህ" }, { power: 9, word: "ቢ" }])).toMatch(/10\^6 \(million\) was expected, 10\^9 was given/);
    expect(scaleProblem([{ power: 6, word: "ሚሊዮን" }, { power: 3, word: "ሺህ" }])).toMatch(/10\^3 \(thousand\) was expected/);
    expect(scaleProblem([{ power: 3, word: "ሺህ" }, { power: 6, word: " " }])).toMatch(/10\^6 \(million\) needs its word/);
    expect(scaleProblem([{ power: 3, word: "ሺህ" }, { power: 6, word: "ሺህ" }])).toMatch(/"ሺህ" is given for two scales/);
    expect(scaleProblem([{ power: 3, word: "ሺህ" }, { power: 6, word: "x".repeat(61) }])).toMatch(/longer than 60/);
    expect(scaleProblem(Array.from({ length: 34 }, (_, i) => ({ power: 3 * (i + 1), word: `w${i}` })))).toMatch(/at most 33 scales/i);
    expect(scaleRows(W).map((r) => [r.power, r.name, r.word])).toEqual([[3, "thousand", "ሺህ"], [6, "million", "ሚሊዮን"], [9, "billion", ""], [12, "trillion", ""]]);
    const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
    const texts = { date: W.date, teen: W.teen, hundred: W.hundred, birr: W.birr, santimPrefix: W.santimPrefix, santim: W.santim, closing: W.closing, branchSuffix: W.branchSuffix, headOffice: W.headOffice,
      months: W.months.join("\n"), ones: W.ones.slice(1).join("\n"), tens: W.tens.slice(1).join("\n") };
    expect(scalesFromForm(form({ scale_3: "ሺህ", scale_6: "ሚሊዮን", scale_9: "ቢሊዮን", scale_12: "" }))).toEqual([{ power: 3, word: "ሺህ" }, { power: 6, word: "ሚሊዮን" }, { power: 9, word: "ቢሊዮን" }]);
    expect(() => scalesFromForm(form({ scale_3: "ሺህ", scale_6: "", scale_9: "ቢሊዮን" }))).toThrow(/10\^6 \(million\) is empty while a higher one is filled/);
    // Saving the legacy wording through the form: the same texts, the scale words as a list, no legacy keys.
    const saved = wordingFromForm(form({ ...texts, scale_3: "ሺህ", scale_6: "ሚሊዮን", scale_9: "" }), W);
    expect(saved).toEqual(WS);
    expect(Object.keys(saved)).not.toContain("billion");
  });
});

describe("templates, wording and abbreviations", () => {
  const create = (who: string, company: string, name: string, layout: unknown, description: string | null = null) =>
    call(who, "SELECT letter_template_create($1, $2, $3, $4) AS id", [company, name, description, layout]).then((r) => r[0].id as string);
  it("only the System Administrator sets an abbreviation; it is unique and well formed", async () => {
    expect(await refused(user.dawit, "SELECT set_company_letter_abbrev($1, 'ASKU')", [ASKU])).toMatch(/only a system administrator/);
    expect(await refused(user.admin, "SELECT set_company_letter_abbrev($1, 'AS-KU')", [ASKU])).toMatch(/capital letters or digits/);
    await call(user.admin, "SELECT set_company_letter_abbrev($1, 'asku')", [ASKU]);
    await call(user.admin, "SELECT set_company_letter_abbrev($1, 'BEES')", [BEES]);
    expect(await refused(user.admin, "SELECT set_company_letter_abbrev($1, 'ASKU')", [BEES])).toMatch(/already has the abbreviation/);
    expect((await rows(owner, "SELECT letter_abbrev FROM companies WHERE id = $1", [ASKU]))[0].letter_abbrev).toBe("ASKU");
  });
  it("no standard wording at first: version 1 is the recorded draft, never in use; the propose/approve workflow and its permissions are gone", async () => {
    expect((await rows(owner, "SELECT version, status, approved_by, proposed_by FROM letter_wording_versions"))).toEqual([{ version: 1, status: "DRAFT", approved_by: null, proposed_by: null }]);
    expect((await rows(owner, "SELECT count(*)::int n FROM pg_proc WHERE proname IN ('letter_wording_propose','letter_wording_approve')"))[0].n).toBe(0);
    expect(await rows(owner, "SELECT code FROM permissions WHERE code LIKE 'letter_wording%'")).toEqual([]);
    expect(await refused(user.dawit, "SELECT * FROM letter_wording_versions")).toMatch(/permission denied/);   // only through the functions
  });
  it("who manages templates: the module's access (Finance Managers of the company, a System Administrator); nobody else, and never another company's", async () => {
    for (const who of [user.meron, user.kebede, user.selam]) expect(await refused(who, "SELECT letter_template_create($1, 'x', null, $2)", [ASKU, LETTER_STARTERS.asku.layout])).toMatch(/may not manage/);   // Accountant, Owner, group reporter
    expect(await refused(user.abebe, "SELECT letter_template_create($1, 'x', null, $2)", [ASKU, LETTER_STARTERS.asku.layout])).toMatch(/may not manage/);   // BEES's Finance Manager, for ASKU
    // A holder of the former approval permission alone has the same access (both permissions open the module).
    expect(await call(user.dawit, "SELECT letter_template_may_manage($1) a, letter_template_may_manage($2) b", [ASKU, BEES])).toEqual([{ a: true, b: false }]);
    expect(await call(user.admin, "SELECT letter_template_may_manage($1) a", [BEES])).toEqual([{ a: true }]);
    expect((await rows(owner, "SELECT count(*)::int n FROM pg_proc WHERE proname IN ('letter_template_approve','letter_template_retire','letter_template_save','letter_asset_add')"))[0].n).toBe(0);   // no approval any more
  });
  it("a template is checked, saved ACTIVE (no approval), named uniquely per company, listed for its managers only, and audited with its content", async () => {
    expect(await refused(user.dawit, "SELECT letter_template_create($1, 'x', null, $2)", [ASKU, { ...LETTER_STARTERS.asku.layout, shortCode: "{beneficiary} {code}" }])).toMatch(/short code only/);
    expect(await refused(user.dawit, "SELECT letter_template_create($1, 'x', null, $2)", [ASKU, { ...LETTER_STARTERS.asku.layout, opening: "no amount" }])).toMatch(/must name/);
    expect(await refused(user.dawit, "SELECT letter_template_create($1, '  ', null, $2)", [ASKU, LETTER_STARTERS.asku.layout])).toMatch(/give the template a name/);
    askuTemplate = await create(user.dawit, ASKU, "Bank transfer letter", { ...LETTER_STARTERS.asku.layout, header: { width: 465, asset: "00000000-0000-4000-8000-000000000000" } }, "ASKU's sample wording");
    expect(await refused(user.yared, "SELECT letter_template_create($1, 'bank TRANSFER letter', null, $2)", [ASKU, LETTER_STARTERS.asku.layout])).toMatch(/already has a letter template named/);
    const t = (await rows(owner, "SELECT status, revision, name, description, layout, approved_by, wording_version_id FROM letter_templates WHERE id = $1", [askuTemplate]))[0];
    expect(t).toMatchObject({ status: "ACTIVE", revision: 1, name: "Bank transfer letter", description: "ASKU's sample wording", approved_by: null, wording_version_id: null });
    expect(t.layout.header).toEqual({ width: 465 });   // a letterhead image is the company's, never named in a template
    expect((await call(user.dawit, "SELECT name FROM letter_templates_list()")).map((r) => r.name)).toEqual(["Bank transfer letter"]);
    expect(await call(user.abebe, "SELECT name FROM letter_templates_list()")).toEqual([]);
    expect(await call(user.meron, "SELECT name FROM letter_templates_list()")).toEqual([]);
    const a = (await rows(owner, "SELECT actor_id, company_id, metadata FROM audit_events WHERE action = 'LETTER_TEMPLATE_CREATED' AND entity_id = $1", [askuTemplate]))[0];
    expect(a).toMatchObject({ actor_id: user.dawit, company_id: ASKU, metadata: { name: "Bank transfer letter", layout: { opening: LETTER_STARTERS.asku.layout.opening } } });
    expect(await refused(user.dawit, "SELECT * FROM letter_templates")).toMatch(/permission denied/);   // no direct access: only through the functions
  });
  it("the standard wording is saved directly by whoever manages templates (no approval): a new version in use, audited with the previous and new wording", async () => {
    for (const who of [user.meron, user.kebede, user.selam]) expect(await refused(who, "SELECT letter_wording_save($1, NULL, 'x')", [WS])).toMatch(/may not change the standard letter wording/);   // Accountant, Owner, group reporter
    expect(await refused(user.dawit, "SELECT letter_wording_save($1, NULL, 'x')", [{ ...WS, months: W.months.slice(0, 12) }])).toMatch(/13 months/);
    expect(await refused(user.dawit, "SELECT letter_wording_save($1, NULL, 'x')", [{ ...WS, date: "{month} {day}" }])).toMatch(/must contain \{month\}, \{day\} and \{year\}/);
    // Scale words: order, gaps, range, required and duplicate words, nothing but power and word (the database's own check).
    const scaleRefusal = (scales: unknown) => refused(user.dawit, "SELECT letter_wording_save($1, NULL, 'x')", [{ ...WS, scales }]);
    expect(await scaleRefusal([])).toMatch(/needs its scale words, starting with the word for a thousand/);
    expect(await scaleRefusal([{ power: 3, word: "ሺህ" }, { power: 9, word: "ቢሊዮን" }])).toMatch(/scale 2: .* 10\^6 was expected, 10\^9 was given/);
    expect(await scaleRefusal([{ power: 6, word: "ሚሊዮን" }, { power: 3, word: "ሺህ" }])).toMatch(/scale 1: .* 10\^3 was expected/);
    expect(await scaleRefusal([{ power: 3.5, word: "ሺህ" }])).toMatch(/whole number/);
    expect(await scaleRefusal([{ power: "3", word: "ሺህ" }])).toMatch(/whole number/);
    expect(await scaleRefusal([{ power: 3, word: "ሺህ" }, { power: 6, word: "" }])).toMatch(/10\^6 needs its word/);
    expect(await scaleRefusal([{ power: 3, word: "ሺህ" }, { power: 6, word: " ሚሊዮን" }])).toMatch(/spaces around it/);
    expect(await scaleRefusal([{ power: 3, word: "ሺህ" }, { power: 6, word: "ሺህ" }])).toMatch(/given for two scales/);
    expect(await scaleRefusal([{ power: 3, word: "ሺህ", extra: 1 }])).toMatch(/only its power and its word/);
    expect(await scaleRefusal(Array.from({ length: 34 }, (_, i) => ({ power: 3 * (i + 1), word: `w${i}` })))).toMatch(/at most 33 scales/i);
    expect(await refused(user.dawit, "SELECT letter_wording_save($1, NULL, 'x')", [{ ...WS, billion: "ቢሊዮን" }])).toMatch(/scale words: give them in the list of scales only/);
    // What each shape can write (the server's guard uses the same limit).
    expect(await rows(owner, "SELECT letter_wording_scale_limit($1)::text AS legacy, letter_wording_scale_limit($2)::text AS big, letter_wording_scales($1) AS s", [W, withScales(W, BIG)]))
      .toEqual([{ legacy: "999999999", big: "999999999999999999999", s: [{ power: 3, word: "ሺህ" }, { power: 6, word: "ሚሊዮን" }] }]);
    expect(await refused(user.dawit, "SELECT letter_wording_save($1, NULL, 'x')", [{ ...WS, ones: ["", "", ...W.ones.slice(2)] }])).toMatch(/every month and number word/);
    // Dawit saves version 1's text exactly as recorded: it is the standard wording from now on, version 2.
    // The recorded wording in the list shape (20261127000200): the legacy shape is no longer saved.
    expect(await refused(user.dawit, "SELECT letter_wording_save($1, NULL, 'x')", [W])).toMatch(/thousand, million and higher are scale words/);
    wordingV2 = (await call(user.dawit, "SELECT letter_wording_save($1, NULL, 'Recorded wording, as in the approved samples') AS id", [WS]))[0].id;
    expect((await rows(owner, "SELECT version, status, entries, proposed_by, approved_by FROM letter_wording_versions WHERE id = $1", [wordingV2]))[0]).toEqual({ version: 2, status: "CURRENT", entries: WS, proposed_by: user.dawit, approved_by: null });
    expect((await rows(owner, "SELECT status FROM letter_wording_versions WHERE version = 1"))[0].status).toBe("DRAFT");   // the recorded draft is kept as it was
    const a = (await rows(owner, "SELECT actor_id, occurred_at, metadata FROM audit_events WHERE action = 'LETTER_WORDING_SAVED' AND entity_id = $1", [wordingV2]))[0];
    expect(a).toMatchObject({ actor_id: user.dawit, metadata: { version: 2, previous_version: null, previous: null, new: WS, note: "Recorded wording, as in the approved samples" } }); expect(a.occurred_at).toBeInstanceOf(Date);
    // A stale editor is refused; saving the same wording again changes nothing; the System Administrator may save too.
    expect(await refused(user.admin, "SELECT letter_wording_save($1, NULL, 'x')", [WS])).toMatch(/someone else saved the standard wording/);
    expect((await call(user.admin, "SELECT letter_wording_save($1, 2, 'same') AS id", [WS]))[0].id).toBe(wordingV2);
    expect((await rows(owner, "SELECT count(*)::int n FROM letter_wording_versions"))[0].n).toBe(2);
    // Saved versions never change and are never deleted; only the one in use becomes RETIRED when another is saved.
    await expect(owner.query("UPDATE letter_wording_versions SET entries = '{}' WHERE id = $1", [wordingV2])).rejects.toThrow(/never changes/);
    await expect(owner.query("UPDATE letter_wording_versions SET status = 'DRAFT' WHERE id = $1", [wordingV2])).rejects.toThrow(/only goes from in use to retired/);
    await expect(owner.query("DELETE FROM letter_wording_versions WHERE id = $1", [wordingV2])).rejects.toThrow(/never deleted/);
    expect(await refused(user.dawit, "UPDATE letter_wording_versions SET entries = '{}' WHERE id = $1", [wordingV2])).toMatch(/permission denied/);
  });
  it("an edit changes the template in place, raises its revision, is audited with the old and new content, and refuses a stale revision", async () => {
    const extra = await create(user.yared, ASKU, "Spare", LETTER_STARTERS.daily.layout);
    expect(await refused(user.meron, "SELECT letter_template_update($1, 1, 'x', null, $2)", [extra, LETTER_STARTERS.daily.layout])).toMatch(/template not found/);
    expect(await refused(user.dawit, "SELECT letter_template_update($1, 1, 'Bank transfer letter', null, $2)", [extra, LETTER_STARTERS.daily.layout])).toMatch(/already has a letter template named/);
    const ending = "እንዲገባልን እንጠይቃለን፡፡";
    expect((await call(user.dawit, "SELECT letter_template_update($1, 1, 'Spare letter', 'edited', $2) AS r", [extra, { ...LETTER_STARTERS.daily.layout, ending }]))[0].r).toBe(2);
    expect(await refused(user.yared, "SELECT letter_template_update($1, 1, 'Spare letter', null, $2)", [extra, LETTER_STARTERS.daily.layout])).toMatch(/someone else changed this template/);
    expect((await rows(owner, "SELECT revision, name, description, layout->>'ending' AS ending, updated_by FROM letter_templates WHERE id = $1", [extra]))[0]).toEqual({ revision: 2, name: "Spare letter", description: "edited", ending, updated_by: user.dawit });
    const a = (await rows(owner, "SELECT metadata FROM audit_events WHERE action = 'LETTER_TEMPLATE_UPDATED' AND entity_id = $1", [extra]))[0].metadata;
    expect(a).toMatchObject({ revision: 2, old: { name: "Spare", description: null, layout: { ending: LETTER_STARTERS.daily.layout.ending } }, new: { name: "Spare letter", description: "edited", layout: { ending } } });
    await expect(owner.query("UPDATE letter_templates SET layout = '{}' WHERE id = $1", [extra])).rejects.toThrow(/revision goes up by one/);
    await expect(owner.query("UPDATE letter_templates SET company_id = $2 WHERE id = $1", [extra, BEES])).rejects.toThrow(/keeps its company/);
    // Deletion hides it: audited, never removed, and it then never changes.
    expect(await refused(user.abebe, "SELECT letter_template_delete($1)", [extra])).toMatch(/template not found/);
    await call(user.yared, "SELECT letter_template_delete($1)", [extra]);
    expect((await call(user.dawit, "SELECT name FROM letter_templates_list()")).map((r) => r.name)).toEqual(["Bank transfer letter"]);
    expect((await rows(owner, "SELECT deleted_by FROM letter_templates WHERE id = $1", [extra]))[0].deleted_by).toBe(user.yared);
    expect((await rows(owner, "SELECT metadata FROM audit_events WHERE action = 'LETTER_TEMPLATE_DELETED' AND entity_id = $1", [extra]))[0].metadata).toMatchObject({ name: "Spare letter", revision: 2, letters: 0 });
    expect(await refused(user.dawit, "SELECT letter_template_update($1, 2, 'x', null, $2)", [extra, LETTER_STARTERS.daily.layout])).toMatch(/template not found/);
    await expect(owner.query("UPDATE letter_templates SET name = 'back' WHERE id = $1", [extra])).rejects.toThrow(/deleted letter template never changes/);
    await expect(owner.query("DELETE FROM letter_templates WHERE id = $1", [extra])).rejects.toThrow(/never deleted/);
    await expect(owner.query("TRUNCATE letter_templates CASCADE")).rejects.toThrow(/never truncated/);
    // The name of a deleted template is free again.
    const again = await create(user.dawit, ASKU, "Spare letter", LETTER_STARTERS.daily.layout);
    await call(user.dawit, "SELECT letter_template_delete($1)", [again]);
  });
  it("company letterhead and footer: set by the System Administrator only, audited, the earlier image kept; who may read them", async () => {
    const png = makePng(400, 80), key = "a".repeat(64); await storage.putObject(key, png);
    expect(await refused(user.abebe, "SELECT admin_company_letter_image_set($1, 'FOOTER', $2, 'image/png', $3, $4, 400, 80)", [BEES, key, sha(png), png.length])).toMatch(/only a system administrator/);
    expect(await refused(user.admin, "SELECT admin_company_letter_image_set($1, 'SIDE', $2, 'image/png', $3, $4, 400, 80)", [BEES, key, sha(png), png.length])).toMatch(/letterhead or a footer/);
    beesFooter = (await call(user.admin, "SELECT admin_company_letter_image_set($1, 'FOOTER', $2, 'image/png', $3, $4, 400, 80) AS id", [BEES, key, sha(png), png.length]))[0].id;
    // ASKU's letterhead, replaced once: the earlier image stays in letter_assets.
    const head = makePng(600, 90, { rgb: [10, 40, 120] }); await storage.putObject("b".repeat(64), head); await storage.putObject("c".repeat(64), head);
    const firstHead = (await call(user.admin, "SELECT admin_company_letter_image_set($1, 'LETTERHEAD', $2, 'image/png', $3, $4, 600, 90) AS id", [ASKU, "b".repeat(64), sha(head), head.length]))[0].id;
    askuHead = (await call(user.admin, "SELECT admin_company_letter_image_set($1, 'LETTERHEAD', $2, 'image/png', $3, $4, 600, 90) AS id", [ASKU, "c".repeat(64), sha(head), head.length]))[0].id;
    expect((await rows(owner, "SELECT letterhead_asset_id, letter_footer_asset_id FROM companies WHERE id = $1", [ASKU]))[0]).toEqual({ letterhead_asset_id: askuHead, letter_footer_asset_id: null });
    expect((await rows(owner, "SELECT count(*)::int n FROM letter_assets WHERE id IN ($1, $2)", [firstHead, askuHead]))[0].n).toBe(2);
    expect((await rows(owner, "SELECT metadata FROM audit_events WHERE action = 'COMPANY_LETTERHEAD_SET' AND company_id = $1 ORDER BY occurred_at DESC LIMIT 1", [ASKU]))[0].metadata).toMatchObject({ asset: askuHead, previous: firstHead });
    // An image is always the company's own (composite foreign key).
    await expect(owner.query("UPDATE companies SET letterhead_asset_id = $2 WHERE id = $1", [ASKU, beesFooter])).rejects.toThrow(/companies_letterhead_fk/);
    // Who may read an image: who manages BEES's templates, the System Administrator, and who has letter access to an account BEES owns (ASKU and Berbero share its CBE account).
    const reads = async (who: string) => (await call(who, "SELECT letter_asset_object($1) AS k", [beesFooter]))[0].k;
    expect(await reads(TSION)).toBe(key); expect(await reads(user.admin)).toBe(key); expect(await reads(user.meron)).toBe(key); expect(await reads(user.nardos)).toBe(key);
    expect(await reads(user.bereket)).toBeNull();
    expect((await call(user.abebe, "SELECT letter_abbrev, footer_id, letterhead_id FROM company_letter_config($1)", [BEES]))[0]).toEqual({ letter_abbrev: "BEES", footer_id: beesFooter, letterhead_id: null });
    expect(await call(user.meron, "SELECT * FROM company_letter_config($1)", [BEES])).toEqual([]);   // an Accountant does not manage templates
    // Removing one keeps its file and history.
    await call(user.admin, "SELECT admin_company_letter_image_remove($1, 'LETTERHEAD')", [ASKU]);
    expect((await rows(owner, "SELECT letterhead_asset_id FROM companies WHERE id = $1", [ASKU]))[0].letterhead_asset_id).toBeNull();
    expect((await rows(owner, "SELECT count(*)::int n FROM letter_assets WHERE id = $1", [askuHead]))[0].n).toBe(1);
    await storage.putObject("d".repeat(64), head);
    askuHead = (await call(user.admin, "SELECT admin_company_letter_image_set($1, 'LETTERHEAD', $2, 'image/png', $3, $4, 600, 90) AS id", [ASKU, "d".repeat(64), sha(head), head.length]))[0].id;
  });
  it("BEES: a template from its sample letter (text letterhead), made by one Finance Manager and edited by the other; audit", async () => {
    beesTemplate = await create(user.abebe, BEES, "Bank transfer letter", LETTER_STARTERS.bees.layout);
    expect((await call(TSION, "SELECT letter_template_update($1, 1, 'Bank transfer letter', 'BEES sample wording', $2) AS r", [beesTemplate, LETTER_STARTERS.bees.layout]))[0].r).toBe(2);
    const audit = await rows(owner, "SELECT action FROM audit_events WHERE company_id = $1 AND (action LIKE 'LETTER_%' OR action LIKE 'COMPANY_LETTER%') ORDER BY occurred_at", [BEES]);
    expect(audit.map((a) => a.action)).toEqual(["COMPANY_LETTER_ABBREV_SET", "COMPANY_LETTER_FOOTER_SET", "LETTER_TEMPLATE_CREATED", "LETTER_TEMPLATE_UPDATED"]);
  });
  it("the template preview: sample values, the company's letterhead, watermarked, no number; it allocates, stores and audits nothing, and is for the template's managers only", async () => {
    const before = { files: stored(), regs: await rows(owner, "SELECT * FROM letter_number_registers ORDER BY 1, 2"), audit: (await rows(owner, "SELECT count(*)::int n FROM audit_events"))[0].n };
    const pdf = await L.templatePreviewPdf(user.dawit, askuTemplate), raw = pdf.toString("latin1");
    expect(raw).toMatch(/\/Subtype \/Image/);   // the company's letterhead
    const text = pdfText(pdf).replace(/\s+/g, " ");
    for (const s of ["DRAFT — NOT ISSUED", L.NUMBER_PENDING, "[Source account number]", "12,345.67", amountInWords(L.SAMPLE_AMOUNT, W), "[Beneficiary]", "ከሠላምታ ጋር"]) expect(text, s).toContain(s);
    expect(text).not.toMatch(/ASKU-PMS-/);
    await expect(L.templatePreviewPdf(user.meron, askuTemplate)).rejects.toThrow(/template not found/);
    await expect(L.templatePreviewPdf(user.abebe, askuTemplate)).rejects.toThrow(/template not found/);
    expect({ files: stored(), regs: await rows(owner, "SELECT * FROM letter_number_registers ORDER BY 1, 2"), audit: (await rows(owner, "SELECT count(*)::int n FROM audit_events"))[0].n }).toEqual(before);
    example("template-preview-ASKU-sample.pdf", pdf);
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
      expect((await c.query("SELECT transfer_letter_facts($1, true) AS f", [inst])).rows[0].f).toMatchObject({ template: askuTemplate, templateChosen: true });   // the preview is allowed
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
  it("without a template of the issuer there is no letter, for every company using the account, with a clear explanation", async () => {
    await owner.query("BEGIN"); await owner.query("UPDATE letter_templates SET deleted_at = now(), deleted_by = $2 WHERE id = $1", [beesTemplate, user.abebe]);
    try {
      await actAs(owner, user.nardos);
      expect(await fails(owner, "SELECT transfer_letter_facts($1)", [berberoReq.inst[0]])).toMatch(/BEES PLC has no letter template yet; create one under Letter templates/);
      expect(await fails(owner, "SELECT transfer_letter_facts($1, true)", [berberoReq.inst[0]])).toMatch(/no letter template yet/);   // nor a preview
    } finally { await owner.query("ROLLBACK"); }
  });
  it("without a standard wording there is no letter, with a clear explanation; the preview uses the recorded draft", async () => {
    await owner.query("BEGIN"); await owner.query("ALTER TABLE letter_wording_versions DISABLE TRIGGER USER"); await owner.query("UPDATE letter_wording_versions SET status = 'RETIRED', retired_at = now() WHERE status = 'CURRENT'");
    try {
      await actAs(owner, user.meron);
      expect(await fails(owner, "SELECT transfer_letter_facts($1)", [askuReq.inst[0]])).toMatch(/no standard letter wording is set yet; it is set under Letter templates, Standard wording/);
      expect((await owner.query("SELECT transfer_letter_facts($1, true) AS f", [askuReq.inst[0]])).rows[0].f.wordingStatus).toBe("DRAFT");
    } finally { await owner.query("ROLLBACK"); }
  });
  it("several templates: none is chosen for the Accountant; the choice is checked to be an active template of the issuer", async () => {
    await owner.query("BEGIN");
    try {
      await actAs(owner, user.dawit);
      const other = (await owner.query("SELECT letter_template_create($1, 'Second letter', 'for the test', $2) AS id", [ASKU, LETTER_STARTERS.daily.layout])).rows[0].id;
      await actAs(owner, user.meron);
      const facts = (t: string | null, draft = false) => owner.query("SAVEPOINT f").then(() => owner.query("SELECT transfer_letter_facts($1, $2, $3) AS f", [askuReq.inst[0], draft, t]))
        .then(async (r) => { await owner.query("RELEASE SAVEPOINT f"); return r.rows[0].f; }, async (e) => { await owner.query("ROLLBACK TO SAVEPOINT f"); return e.message as string; });
      expect(await facts(null)).toMatch(/ASKU PLC has several letter templates; choose the one to use/);
      expect(await facts(null, true)).toMatchObject({ template: other, templateChosen: false, templates: [{ id: askuTemplate, name: "Bank transfer letter" }, { id: other, name: "Second letter", description: "for the test" }] });
      expect(await facts(other)).toMatchObject({ template: other, templateName: "Second letter", templateRevision: 1, templateChosen: true });
      expect(await facts(beesTemplate)).toMatch(/choose one of the letter templates of ASKU PLC/);   // another company's template
      await actAs(owner, user.dawit); await owner.query("SELECT letter_template_delete($1)", [other]); await actAs(owner, user.meron);
      expect(await facts(other)).toMatch(/choose one of the letter templates of ASKU PLC/);           // a deleted one
      expect(await facts(null)).toMatchObject({ template: askuTemplate, templateChosen: true });     // one again: chosen automatically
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
    // Phase 4: the stable identity of the bank account paid, beside the version; nothing printed changes.
    expect(l.snapshot.bankAccount).toBe((await rows(owner, "SELECT supplier_bank_account_id a FROM payment_requests WHERE id = $1", [l.request_id]))[0].a); expect(l.snapshot.bankAccount).toMatch(/^[0-9a-f-]{36}$/);
    expect(l.snapshot).toMatchObject({ template: askuTemplate, templateName: "Bank transfer letter", templateRevision: 1, wording: wordingV2, wordingVersion: 2, letterhead: askuHead, footer: null });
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
    expect(raw).toMatch(/\/Subtype \/Image/);   // ASKU's letterhead, from the company's settings
    example("generated-ASKU-letterhead.pdf", pdf);
  });
  it("editing the template later never changes a generated letter; the next letter records the new revision", async () => {
    const before = await letter(first.id), file = readFileSync(join(env.dir, before.object_key));
    const layout = (await rows(owner, "SELECT layout FROM letter_templates WHERE id = $1", [askuTemplate]))[0].layout;
    await call(user.dawit, "SELECT letter_template_update($1, 1, 'Bank transfer letter', 'ASKU sample wording, closing reviewed', $2)", [askuTemplate, { ...layout, regards: "ከሰላምታ ጋር" }]);
    const after = await letter(first.id);
    expect(after.snapshot).toEqual(before.snapshot); expect(after.sha256).toBe(before.sha256);
    expect(sha((await L.downloadLetter(user.meron, first.id)).pdf)).toBe(sha(file));
    await call(user.dawit, "SELECT letter_template_update($1, 2, 'Bank transfer letter', 'ASKU sample wording, closing reviewed', $2)", [askuTemplate, layout]);   // back to the sample's text, revision 3
    expect((await rows(owner, "SELECT revision FROM letter_templates WHERE id = $1", [askuTemplate]))[0].revision).toBe(3);
  });
  it("saving a new standard wording never changes an issued letter; the next letter uses the latest saved wording", async () => {
    const before = await letter(first.id), file = readFileSync(join(env.dir, before.object_key));
    const closing = "ብቻ።";   // TEST ONLY: a different closing word, then the recorded one again
    const v3 = (await call(user.yared, "SELECT letter_wording_save($1, 2, 'test: another closing word') AS id", [{ ...WS, closing }]))[0].id;
    const preview = await L.previewLetter(user.meron, askuReq.inst[1]);
    expect(preview.f).toMatchObject({ wording: v3, wordingVersion: 3, wordingStatus: "CURRENT" }); expect(preview.v.words.endsWith(closing)).toBe(true);
    expect((await rows(owner, "SELECT status FROM letter_wording_versions WHERE id = $1", [wordingV2]))[0].status).toBe("RETIRED");
    const after = await letter(first.id);
    expect(after.wording_version_id).toBe(wordingV2); expect(after.snapshot).toEqual(before.snapshot); expect(after.sha256).toBe(before.sha256);
    expect(sha((await L.downloadLetter(user.meron, first.id)).pdf)).toBe(sha(file));
    expect((await rows(owner, "SELECT entries FROM letter_wording_versions WHERE id = $1", [wordingV2]))[0].entries).toEqual(WS);   // the issued letter's wording, unchanged
    const back = (await call(user.dawit, "SELECT letter_wording_save($1, 3, 'recorded closing word again') AS id", [WS]))[0].id;   // version 4: the recorded text again
    expect((await rows(owner, "SELECT metadata FROM audit_events WHERE action = 'LETTER_WORDING_SAVED' AND entity_id = $1", [back]))[0].metadata).toMatchObject({ version: 4, previous_version: 3, previous: { closing }, new: { closing: W.closing } });
  });
  it("one letter per installment: the second installment takes the next number; the same installment again needs a reason", async () => {
    const second = await generate(user.lidya, askuReq.inst[1], askuTemplate);
    expect(second.number).toBe(`ASKU-PMS-002/${year}`);
    expect((await letter(second.id)).snapshot).toMatchObject({ templateRevision: 3, printed: { words: "አራት መቶ ብር ከሀምሳ ሳንቲም ብቻ" } });
    await expect(generate(user.meron, askuReq.inst[0], askuTemplate)).rejects.toThrow(/already has letter ASKU-PMS-001.*say why/);
    await expect(owner.query("INSERT INTO transfer_letters (request_id, installment_id, issuer_company_id, debtor_company_id, template_id, wording_version_id, number_id, letter_date, ethiopian_date, amount, destination_type, snapshot, generated_by, object_key, sha256, size_bytes) SELECT request_id, installment_id, issuer_company_id, debtor_company_id, template_id, wording_version_id, (SELECT id FROM letter_numbers WHERE number_text LIKE 'ASKU-PMS-002%'), letter_date, ethiopian_date, amount, destination_type, snapshot, generated_by, $2, sha256, size_bytes FROM transfer_letters WHERE id = $1", [first.id, "d".repeat(64)])).rejects.toThrow(/transfer_letters_one_current|duplicate key/);
  });
  it("regeneration: a new number and date, the earlier letter and its number kept as superseded, both downloadable as stored", async () => {
    const again = await generate(user.meron, askuReq.inst[0], askuTemplate, "Bank asked for a new letter");
    expect(again.number).toBe(`ASKU-PMS-003/${year}`);
    const old = await letter(first.id);
    expect(old).toMatchObject({ superseded_by: user.meron, superseded_reason: "Bank asked for a new letter", replaced_by_letter: again.id, cancelled_reason: "superseded: Bank asked for a new letter" });
    for (const id of [first.id, again.id]) { const d = await L.downloadLetter(user.meron, id); expect(sha(d.pdf)).toBe((await letter(id)).sha256); }
    expect((await rows(owner, "SELECT count(*)::int n FROM audit_events WHERE action = 'TRANSFER_LETTER_DOWNLOADED' AND entity_id IN ($1, $2)", [first.id, again.id]))[0].n).toBe(4);   // with the downloads of the template-edit and wording tests above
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
    expect(l.snapshot).toMatchObject({ template: beesTemplate, templateRevision: 2, letterhead: null, footer: beesFooter });   // BEES: text letterhead, footer image
    example("generated-BEES-text-letterhead-footer.pdf", readFileSync(join(env.dir, l.object_key)));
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
  it("a billion-birr letter: refused (no number used) until a billion scale is saved; then written in full; earlier letters unchanged", async () => {
    // TEST ONLY: an authorized payment whose installment is raised to 2,345,678,901.23 birr on this scratch database (owner role, triggers off for the update).
    const r = await committed(async (c) => authorized(c, { amounts: [100] }));
    await owner.query("ALTER TABLE payment_installments DISABLE TRIGGER USER"); await owner.query("UPDATE payment_installments SET amount = 2345678901.23 WHERE id = $1", [r.inst[0]]); await owner.query("ALTER TABLE payment_installments ENABLE TRIGGER USER");
    const reg = async () => (await rows(owner, "SELECT coalesce(max(last_sequence), 0)::int n FROM letter_number_registers WHERE company_id = $1", [ASKU]))[0].n, base = await reg();
    const before = await letter(first.id);
    // Generation: refused by the database before any number is allocated; the preview explains it in the same terms.
    await expect(L.generateLetter(user.meron, r.inst[0], askuTemplate, null)).rejects.toThrow(/the amount 2,345,678,901\.23 cannot be written in words: the standard wording's scales reach 999,999,999 birr; add the next scale under Letter templates, Standard wording/);
    await expect(L.previewLetter(user.meron, r.inst[0])).rejects.toThrow(/no word for a billion \(10\^9\)\. Its scales reach 999,999,999\.99 birr .* Add the next scale under Letter templates, Standard wording/);
    expect(await committed(async (c) => { await actAs(c, user.meron); return c.query("SELECT transfer_letter_facts($1)", [r.inst[0]]).then(() => "", (e) => e.message); }))
      .toMatch(/the amount 2,345,678,901\.23 cannot be written in words: the standard wording's scales reach 999,999,999 birr/);   // the database's own guard
    expect(await reg()).toBe(base);
    // A Finance Manager adds the billion scale: a new version (5), audited; the letter is then written in full.
    const v5 = (await call(user.yared, "SELECT letter_wording_save($1, 4, 'test: billion scale added') AS id", [withScales(W, BIG.slice(0, 1))]))[0].id;
    expect((await rows(owner, "SELECT metadata FROM audit_events WHERE action = 'LETTER_WORDING_SAVED' AND entity_id = $1", [v5]))[0].metadata).toMatchObject({ version: 5, previous_version: 4, new: { scales: [{ power: 3 }, { power: 6 }, { power: 9, word: "ቢሊዮን" }] } });
    const g = await L.generateLetter(user.meron, r.inst[0], askuTemplate, null);
    const l = await letter(g.id);
    expect(l).toMatchObject({ amount: "2345678901.23", wording_version_id: v5 }); expect(l.snapshot.wordingVersion).toBe(5);
    const words = "ሁለት ቢሊዮን ሶስት መቶ አርባ አምስት ሚሊዮን ስድስት መቶ ሰባ ስምንት ሺህ ዘጠኝ መቶ አንድ ብር ከሃያ ሶስት ሳንቲም ብቻ";
    expect(l.snapshot.printed.words).toBe(words);
    const pdf = readFileSync(join(env.dir, l.object_key)), text = pdfText(pdf).replace(/\s+/g, " ");
    expect(text).toContain("2,345,678,901.23"); expect(text).toContain(words);
    example("generated-ASKU-billion-amount.pdf", pdf);
    // The earlier letter: same wording version, snapshot and file.
    const after = await letter(first.id); expect(after.snapshot).toEqual(before.snapshot); expect(after.sha256).toBe(before.sha256); expect(after.wording_version_id).toBe(wordingV2);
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
      await c.query("SELECT * FROM transfer_letter_issue($1, $2, $3, $4)", [r.inst[0], askuTemplate, { amount: f.amount, issuer: f.issuer, templateRevision: f.templateRevision, wording: f.wording, letterhead: f.letterhead, footer: f.footer }, ethiopianDateText(f.date, W)]);
    }).then(() => "", (e) => e.message);
    expect(err).toMatch(/cannot be kept without its PDF/);
    expect(await lastAsku()).toBe(base);
  });
  it("a template, wording or letterhead changed after the server rendered the letter: refused, nothing used", async () => {
    const r = await committed(async (c) => authorized(c, { amounts: [12] })), base = await lastAsku();
    const err = await committed(async (c) => { await actAs(c, user.meron);
      const f = (await c.query("SELECT transfer_letter_facts($1) AS f", [r.inst[0]])).rows[0].f;
      await c.query("SELECT * FROM transfer_letter_issue($1, $2, $3, $4)", [r.inst[0], askuTemplate, { amount: f.amount, issuer: f.issuer, templateRevision: f.templateRevision - 1, wording: f.wording, letterhead: f.letterhead, footer: f.footer }, ethiopianDateText(f.date, W)]);
    }).then(() => "", (e) => e.message);
    expect(err).toMatch(/changed while the letter was being prepared/);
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
    example("installment-preview-ASKU-DRAFT.pdf", pdf);
    expect({ files: stored(), regs: await rows(owner, "SELECT * FROM letter_number_registers ORDER BY 1, 2"), audit: (await rows(owner, "SELECT count(*)::int n FROM audit_events"))[0].n }).toEqual(before);
  });
});

describe("refusal at submission when the account's owner cannot issue the letter (20261126000200)", () => {
  /** Runs fn on the owner connection acting as `who`, inside a transaction that is always rolled back. */
  async function inTx<T>(fn: (c: Client) => Promise<T>): Promise<T> { await owner.query("BEGIN"); try { return await fn(owner); } finally { await owner.query("ROLLBACK"); } }
  const draft = async (c: Client, who: string, o: Record<string, unknown>) => { await actAs(c, who); return (await import("./helpers")).mk(c, who, o); };
  it("BEES's template deleted: a transfer from the BEES account, by ASKU which uses it, is refused with an actionable message; a draft is still saved", async () => {
    const msg = await inTx(async (c) => {
      await c.query("UPDATE letter_templates SET deleted_at = now(), deleted_by = $2 WHERE id = $1", [beesTemplate, user.abebe]);
      const d = await draft(c, user.meron, { account: CBE, amounts: [500] });   // (Berbero's grant on this account was revoked above)
      expect((await rows(c, "SELECT workflow_state::text s FROM payment_requests WHERE id = $1", [d]))[0].s).toBe("DRAFT");
      expect((await rows(c, "SELECT letter_issuer_problem($1) p", [CBE]))[0].p).toMatch(/BEES PLC .* has no bank transfer letter template/);
      return c.query("SELECT wf_submit($1)", [d]).then(() => "", (e) => e.message);
    });
    expect(msg).toMatch(/this bank transfer cannot be submitted: BEES PLC \(the owner of the source account\) has no bank transfer letter template: create one for BEES PLC under Letter templates/);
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
      await c.query("UPDATE letter_templates SET deleted_at = now(), deleted_by = $2 WHERE id = $1", [beesTemplate, user.abebe]);
      expect((await rows(c, "SELECT workflow_state::text s FROM payment_requests WHERE id = $1", [berberoReq.id]))[0].s).toBe("AUTHENTICATED");
    });
  });
});

