import { createHash, randomBytes } from "node:crypto";
import { revealNumber, type NumberKind } from "./account-numbers";
import { decryptSecret, encryptSecret } from "./crypto";
import { withUser, type Tx } from "./db";
import { translate, WorkflowError } from "./errors";
import { amountFigure, amountInWords, ethiopianDateText, type Wording } from "./ethiopian";
import { getObject, putObject, removeObject } from "./storage";
import { letterParagraph, transferLetterPdf, type LetterImages, type LetterLayout, type LetterValues } from "./transfer-letter-pdf";

// Bank transfer letters (01 §8–§11). The database decides whether a letter may exist and allocates its number (transfer_letter_facts, transfer_letter_issue);
// this file reveals the full numbers the person may see, writes the values, renders the PDF and stores it, all in the transaction that allocated the number,
// so a failure anywhere leaves no number, no row and no file.

export interface LetterFacts {
  installment: string; seq: number; amount: string; request: string; requestNo: string; state: string; debtor: string; issuer: string; issuerName: string; abbrev: string;
  template: string; templateVersion: number; templateStatus: string; layout: LetterLayout; wording: string; wordingVersion: number; wordingStatus: string; entries: Wording;
  account: string; sourceBank: string | null; sourceBranchAm: string | null; destinationType: "BANK_ACCOUNT" | "TELEBIRR_SHORT_CODE";
  beneficiary: { kind: "supplier" | "person" | "one_time"; detail: string; name: string; bank: string | null; bankAm: string | null; branchAm: string | null; shortCode: string | null };
  date: string; ethiopianYear: number; current: { id: string; number: string } | null;
}
export const NUMBER_PENDING = "[allocated when the letter is generated]";

export async function letterFacts(tx: Tx, installment: string, draft = false): Promise<LetterFacts> {
  return (await tx.q<{ f: LetterFacts }>("SELECT transfer_letter_facts($1, $2) AS f", [installment, draft]).catch(translate))[0].f;
}

const need = (v: string | null | undefined, what: string): string => { if (!v || !v.trim()) throw new WorkflowError(422, what); return v.trim(); };

/** The values printed on the letter. Full account numbers come from the reveal functions, which check this person's access; missing data is refused, never guessed. */
export async function letterValues(tx: Tx, f: LetterFacts, number: string): Promise<LetterValues> {
  const w = f.entries, b = f.beneficiary, tele = f.destinationType === "TELEBIRR_SHORT_CODE";
  // Letter access (any active grant of the person's company to the source account), not DM4's general rule: letter_source_account.
  const enc = (await tx.q<{ v: string | null }>("SELECT letter_source_account($1) AS v", [f.installment]))[0]?.v;
  if (!enc) throw new WorkflowError(403, "The source account's full number is not recorded, or your company has no active access to that account, so its letter cannot be prepared.");
  const source = decryptSecret(enc);
  let account = "";
  if (!tele) {
    const n = await revealNumber(tx, b.kind as NumberKind, b.detail);
    if (!n) throw new WorkflowError(422, "The beneficiary's full account number is not recorded, or you may not see it. Record it on the payee first.");
    account = n;
  }
  let words: string;
  try { words = amountInWords(f.amount, w); } catch (e) { throw new WorkflowError(422, (e as Error).message); }
  return {
    number, date: ethiopianDateText(f.date, w), destinationType: f.destinationType,
    sourceBank: need(f.sourceBank, "The source account's bank has no Amharic name. An administrator records it first (DM9)."),
    sourceBranch: need(f.sourceBranchAm, "The source account has no Amharic branch name. Record it on the account first."),
    sourceAccount: source, amount: amountFigure(f.amount), words,
    beneficiary: tele ? "" : need(b.name, "The beneficiary has no name."),
    bank: tele ? "" : need(b.bankAm, `The beneficiary's bank (${b.bank ?? "not recorded"}) has no Amharic name. An administrator records it first (DM9).`),
    branch: tele ? "" : b.branchAm?.trim() ? `${b.branchAm.trim()} ${w.branchSuffix}` : w.headOffice,
    account, code: tele ? need(b.shortCode, "The beneficiary's short code is missing.") : "",
  };
}

async function images(tx: Tx, l: LetterLayout): Promise<LetterImages> {
  const one = async (id?: string) => {
    if (!id) return null;
    const key = (await tx.q<{ k: string | null }>("SELECT letter_asset_object($1) AS k", [id]))[0]?.k;
    if (!key) throw new WorkflowError(422, "A letterhead image of the template cannot be read.");
    return getObject(key);
  };
  return { header: await one(l.header?.asset), footer: await one(l.footer?.asset) };
}

/** The snapshot kept with the letter: every value printed, and what it was made from. The full account numbers are kept encrypted, as everywhere else in the
 *  database (APP_ENCRYPTION_KEY), with their last four digits; the paragraph is kept with them masked. */
const snapshot = (f: LetterFacts, v: LetterValues) => {
  const mask = (n: string) => (n ? "••••" + n.slice(-4) : "");
  const { sourceAccount, account, ...printed } = v;
  return {
    issuer: f.issuer, issuerName: f.issuerName, debtor: f.debtor, request: f.request, requestNo: f.requestNo, installment: f.installment, seq: f.seq, amount: f.amount,
    template: f.template, templateVersion: f.templateVersion, wordingVersion: f.wordingVersion, beneficiaryKind: f.beneficiary.kind, detail: f.beneficiary.detail,
    printed: { ...printed, number: undefined, sourceAccount: mask(sourceAccount), account: mask(account) },
    sourceAccountEnc: encryptSecret(sourceAccount), accountEnc: account ? encryptSecret(account) : null,
    paragraph: letterParagraph(f.layout, { ...v, sourceAccount: mask(sourceAccount), account: mask(account) }),
  };
};

export const letterTitle = (f: Pick<LetterFacts, "issuerName" | "requestNo" | "seq">, number: string) => `${f.issuerName} bank transfer letter ${number} (${f.requestNo}, installment ${f.seq})`;
export const letterFilename = (number: string) => `transfer-letter-${number.replace(/[^A-Za-z0-9-]+/g, "-")}.pdf`;

/** A preview: the HTML values, or a watermarked PDF. Allowed on a draft template; nothing is allocated, written or audited. */
export async function previewLetter(uid: string, installment: string) {
  return withUser(uid, async (tx) => {
    const f = await letterFacts(tx, installment, true);
    const v = await letterValues(tx, f, NUMBER_PENDING);
    return { f, v, paragraph: letterParagraph(f.layout, v) };
  });
}
export async function previewLetterPdf(uid: string, installment: string): Promise<Buffer> {
  return withUser(uid, async (tx) => {
    const f = await letterFacts(tx, installment, true);
    const v = await letterValues(tx, f, NUMBER_PENDING);
    return transferLetterPdf(f.layout, v, await images(tx, f.layout), { draft: true, title: letterTitle(f, "DRAFT") });
  });
}

/**
 * Generates the official letter of one installment. In one transaction: the checks and the number (database), the values and the PDF (here), the file in private
 * storage, then its key and SHA-256 on the row. If anything fails the transaction rolls back (the number was never committed, so it is not used) and the file is
 * removed. The database refuses to commit a letter without its file. A regeneration needs a reason and supersedes the letter in force.
 */
export async function generateLetter(uid: string, installment: string, template: string, reason: string | null): Promise<{ id: string; number: string }> {
  const key = randomBytes(32).toString("hex");
  let stored = false;
  try {
    return await withUser(uid, async (tx) => {
      const f = await letterFacts(tx, installment);
      if (f.template !== template) throw new WorkflowError(409, "The issuer's approved template changed since the page was opened. Open it again.");
      const v0 = await letterValues(tx, f, NUMBER_PENDING);
      const snap = snapshot(f, v0);
      const issued = (await tx.q<{ letter_id: string; number_text: string }>("SELECT * FROM transfer_letter_issue($1,$2,$3,$4,$5)", [installment, template, snap, v0.date, reason || null]).catch(translate))[0];
      const pdf = await transferLetterPdf(f.layout, { ...v0, number: issued.number_text }, await images(tx, f.layout), { draft: false, title: letterTitle(f, issued.number_text) });
      try { await putObject(key, pdf); stored = true; } catch { throw new WorkflowError(503, "The letter could not be stored. Nothing was generated and no number was used; try again."); }
      await tx.q("SELECT transfer_letter_store($1,$2,$3,$4)", [issued.letter_id, key, createHash("sha256").update(pdf).digest("hex"), pdf.length]).catch(translate);
      return { id: issued.letter_id, number: issued.number_text };
    });
  } catch (e) {
    if (stored && !(await letterStored(uid, key))) await removeObject(key).catch(() => {});
    throw e;
  }
}
/** Whether a letter row holds this file: after an error, the commit may still have happened. Unknown counts as stored (the file is kept). */
async function letterStored(uid: string, key: string): Promise<boolean> {
  try { return (await withUser(uid, (tx) => tx.q("SELECT 1 FROM transfer_letters_of_key($1)", [key]))).length > 0; } catch { return true; }
}

/** A stored letter for download: audited; the bytes are checked against the recorded SHA-256 before they are served. */
export async function downloadLetter(uid: string, letter: string): Promise<{ pdf: Buffer; number: string }> {
  return withUser(uid, async (tx) => {
    const row = (await tx.q<{ object_key: string; sha256: string; number_text: string }>("SELECT * FROM transfer_letter_download($1)", [letter]).catch(translate))[0];
    const pdf = await getObject(row.object_key);
    if (createHash("sha256").update(pdf).digest("hex") !== row.sha256) throw new WorkflowError(500, "The stored letter does not match its recorded fingerprint. It was not served; tell an administrator.");
    return { pdf, number: row.number_text };
  });
}

export interface LetterRow { id: string; installment_id: string; seq: number; number_text: string; ethiopian_date: string; amount: string; issuer: string; generated_by: string; generated_at: Date; superseded_at: Date | null; superseded_reason: string | null; sha256: string; template_version: number }
export const lettersOf = (tx: Tx, request: string) => tx.q<LetterRow>("SELECT * FROM transfer_letters_of($1)", [request]);
