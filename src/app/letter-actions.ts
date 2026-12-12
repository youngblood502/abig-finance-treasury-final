"use server";
import { revalidatePath } from "next/cache";
import { finish } from "@/lib/flash";
import { isUuid } from "@/lib/admin";
import { withUser } from "@/lib/db";
import { fieldOf, message, translate, WorkflowError } from "@/lib/errors";
import { layoutFromForm } from "@/lib/letter-templates";
import { wordingBase, wordingFromForm, wordingList } from "@/lib/letter-wording";
import { currentUserId } from "@/lib/session";
import { generateLetter } from "@/lib/transfer-letter";

// Bank transfer letters, their templates and the standard wording. Every rule is the database's (who may manage templates and wording, numbering); these actions read
// the form, call it, and return with a message.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

async function act(back: string, ok: string | (() => string), fn: (uid: string) => Promise<unknown>) {
  let err: string | null = null, field: string | undefined;
  try { await fn(await currentUserId()); } catch (e) { err = message(e); field = fieldOf(e); }
  revalidatePath("/", "layout");
  return finish(back, err ? { err, field } : { msg: typeof ok === "string" ? ok : ok() });   // same page: no redirect (finding 8); otherwise as before
}
const q = (uid: string, sql: string, p: unknown[]) => withUser(uid, (tx) => tx.q(sql, p)).catch(translate);

/** Generates (or regenerates, with a reason) the letter of one installment, with the template the Accountant chose (or the issuer's only one). */
export async function generateTransferLetter(f: FormData) {
  const request = str(f, "request"), inst = str(f, "installment"), template = str(f, "template"), reason = str(f, "reason");
  let number = "";
  const back = `/requests/${isUuid(request) ? request : ""}/letters/${isUuid(inst) ? inst : ""}${isUuid(template) ? `?template=${template}` : ""}`;
  return act(back, () => `Letter ${number} generated.`, async (uid) => {
    if (!isUuid(request) || !isUuid(inst)) throw new WorkflowError(400, "Open the letter page again.");
    if (!isUuid(template)) throw new WorkflowError(422, "Choose the letter template to use.");
    number = (await generateLetter(uid, inst, template, reason || null)).number;
  });
}

const LIST = "/letters";

/** A new template; the editor then opens it. */
export async function createLetterTemplate(f: FormData) {
  const company = str(f, "company");
  let err: string | null = null, field: string | undefined;
  try {
    if (!isUuid(company)) throw new WorkflowError(400, "Choose a company.");
    const layout = layoutFromForm(f), uid = await currentUserId();
    await q(uid, "SELECT letter_template_create($1,$2,$3,$4)", [company, str(f, "name"), str(f, "description"), JSON.stringify(layout)]);
  } catch (e) { err = message(e); field = fieldOf(e); }
  revalidatePath("/letters", "layout");
  // A refusal stays on the form, which keeps what was typed and shows the message there; success goes to the list.
  if (err) return finish(`/letters/new?company=${isUuid(company) ? company : ""}`, { err, field });
  return finish(LIST, { msg: "Template created. It can be used for letters now." });
}

/** An edit, in place; refused when someone else saved the template since it was opened. */
export async function updateLetterTemplate(f: FormData) {
  const id = str(f, "template");
  return act(`/letters/${isUuid(id) ? id : ""}/edit`, "Template saved. Letters generated from now on use it; letters already generated keep what they printed.", async (uid) => {
    if (!isUuid(id)) throw new WorkflowError(400, "Open the template again.");
    const rev = Number(str(f, "revision"));
    if (!Number.isInteger(rev) || rev < 1) throw new WorkflowError(400, "Open the template again.");
    await q(uid, "SELECT letter_template_update($1,$2,$3,$4,$5)", [id, rev, str(f, "name"), str(f, "description"), JSON.stringify(layoutFromForm(f))]);
  });
}

/** Deletes (hides) a template. Letters generated with it are unchanged. */
export async function deleteLetterTemplate(f: FormData) {
  const id = str(f, "template");
  return act(LIST, "Template deleted. Letters already generated with it are unchanged.", async (uid) => {
    if (!isUuid(id)) throw new WorkflowError(400, "Open the list again.");
    await q(uid, "SELECT letter_template_delete($1)", [id]);
  });
}

/** Saves the standard letter wording directly (no approval): a new version in use for letters generated from now on; letters already issued keep theirs. */
export async function saveLetterWording(f: FormData) {
  return act("/letters/wording", "Standard wording saved. Letters generated from now on use it; letters already issued keep the wording they were made with.", async (uid) => {
    const base = String(f.get("base") ?? "").trim(), baseVersion = base === "" ? null : Number(base);
    if (baseVersion !== null && (!Number.isInteger(baseVersion) || baseVersion < 1)) throw new WorkflowError(400, "Open the wording again.");
    await withUser(uid, async (tx) => {
      const rows = await wordingList(tx), from = baseVersion === null ? wordingBase(rows) : rows.find((w) => w.version === baseVersion) ?? null;
      await tx.q("SELECT letter_wording_save($1,$2,$3)", [JSON.stringify(wordingFromForm(f, from?.entries ?? null)), baseVersion, str(f, "note")]);
    }).catch(translate);
  });
}
