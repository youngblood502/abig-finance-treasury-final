"use server";
import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { finish } from "@/lib/flash";
import { isUuid } from "@/lib/admin";
import { validateLogo } from "@/lib/company-logo";
import { withUser } from "@/lib/db";
import { message, translate, WorkflowError } from "@/lib/errors";
import { LETTER_STARTERS } from "@/lib/letter-starters";
import { currentUserId } from "@/lib/session";
import { putObject, removeObject } from "@/lib/storage";
import { generateLetter } from "@/lib/transfer-letter";

// Bank transfer letters and their templates. Every rule is the database's (permissions, two people, approval, numbering); these actions read the form,
// call it, and return with a message.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

async function act(back: string, ok: string | (() => string), fn: (uid: string) => Promise<unknown>): Promise<void> {
  let err: string | null = null;
  try { await fn(await currentUserId()); } catch (e) { err = message(e); }
  revalidatePath("/", "layout");
  await finish(back, err ? { err } : { msg: typeof ok === "string" ? ok : ok() });   // same page: no redirect (finding 8); otherwise as before
}
const q = (uid: string, sql: string, p: unknown[]) => withUser(uid, (tx) => tx.q(sql, p)).catch(translate);

/** Generates (or regenerates, with a reason) the letter of one installment. */
export async function generateTransferLetter(f: FormData) {
  const request = str(f, "request"), inst = str(f, "installment"), template = str(f, "template"), reason = str(f, "reason");
  let number = "";
  return act(`/requests/${isUuid(request) ? request : ""}/letters/${isUuid(inst) ? inst : ""}`, () => `Letter ${number} generated.`, async (uid) => {
    if (!isUuid(request) || !isUuid(inst) || !isUuid(template)) throw new WorkflowError(400, "Open the letter page again.");
    number = (await generateLetter(uid, inst, template, reason || null)).number;
  });
}

const templatesPage = (company: string) => `/letters?company=${isUuid(company) ? company : ""}`;

/** The System Administrator sets a company's letter abbreviation (U4); locked once the company has issued a letter. */
export async function setLetterAbbrev(f: FormData) {
  const company = str(f, "company");
  return act(templatesPage(company), "Abbreviation saved.", (uid) => q(uid, "SELECT set_company_letter_abbrev($1,$2)", [company, str(f, "abbrev")]));
}

/** A new DRAFT version: from one of the starting points, or from the text a Finance Manager edited (JSON of the layout). */
export async function saveLetterTemplate(f: FormData) {
  const company = str(f, "company");
  return act(templatesPage(company), "Draft version saved. Another Finance Manager approves it after the rendered sample is accepted.", async (uid) => {
    if (!isUuid(company)) throw new WorkflowError(400, "Choose a company.");
    const starter = str(f, "starter");
    let layout: unknown;
    if (starter) { if (!(starter in LETTER_STARTERS)) throw new WorkflowError(400, "Choose a starting point."); layout = LETTER_STARTERS[starter].layout; }
    else { try { layout = JSON.parse(str(f, "layout")); } catch { throw new WorkflowError(400, "The template text is not valid JSON."); } }
    const header = str(f, "header_asset"), footer = str(f, "footer_asset");
    const l = layout as { header?: Record<string, unknown>; footer?: Record<string, unknown> };
    if (header) l.header = { ...(l.header ?? {}), asset: header };
    if (footer) l.footer = { ...(l.footer ?? {}), asset: footer };
    await q(uid, "SELECT letter_template_save($1,$2,$3)", [company, JSON.stringify(l), str(f, "wording")]);
  });
}

/** Uploads a letterhead image (PNG or JPEG, validated like a logo) to private storage. Its id is then named in a draft version. */
export async function uploadLetterAsset(f: FormData) {
  const company = str(f, "company");
  return act(templatesPage(company), "Image uploaded. Name it in a new draft version to use it.", async (uid) => {
    if (!isUuid(company)) throw new WorkflowError(400, "Choose a company.");
    const file = f.get("image");
    if (!(file instanceof File) || file.size === 0) throw new WorkflowError(400, "Choose a PNG or JPEG file.");
    const img = await validateLogo(file);
    const key = randomBytes(32).toString("hex");
    let stored = false;
    try {
      await withUser(uid, async (tx) => {
        await tx.q("SELECT letter_asset_add($1,$2,$3,$4,$5,$6,$7)", [company, key, img.mime, img.sha256, img.size, img.width, img.height]).catch(translate);
        try { await putObject(key, img.data); stored = true; } catch { throw new WorkflowError(503, "The image could not be stored. Nothing was changed; try again."); }
      });
    } catch (e) { if (stored) await removeObject(key).catch(() => {}); throw e; }
  });
}

/** A new draft of the common wording, copied from a version (decision 8: Finance Managers or a System Administrator). Its content is the version's, unchanged. */
export async function proposeLetterWording(f: FormData) {
  const company = str(f, "company");
  return act(templatesPage(company), "Wording proposed as a new draft version. Someone else approves it.", (uid) =>
    q(uid, "SELECT letter_wording_propose(entries, $2) FROM letter_wording_list() WHERE id = $1", [str(f, "from"), str(f, "note") || null]));
}
export async function approveLetterWording(f: FormData) {
  const company = str(f, "company");
  return act(templatesPage(company), "Wording version approved.", (uid) => q(uid, "SELECT letter_wording_approve($1,$2)", [str(f, "wording"), str(f, "record")]));
}
export async function approveLetterTemplate(f: FormData) {
  const company = str(f, "company");
  return act(templatesPage(company), "Template approved. Letters of this company now use it.", (uid) => q(uid, "SELECT letter_template_approve($1,$2)", [str(f, "template"), str(f, "note")]));
}
export async function retireLetterTemplate(f: FormData) {
  const company = str(f, "company");
  return act(templatesPage(company), "Template retired.", (uid) => q(uid, "SELECT letter_template_retire($1,$2)", [str(f, "template"), str(f, "reason")]));
}
