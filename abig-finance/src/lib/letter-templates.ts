import type { Tx } from "./db";
import { WorkflowError } from "./errors";
import type { LetterLayout } from "./transfer-letter-pdf";

// Letter templates (simplified, 27 November 2026): a company's named templates, edited in place, previewed, and deleted (hidden). The database decides who
// may do what (letter_template_may_manage); this file reads them and turns the form into a layout.

export interface TemplateRow {
  id: string; company_id: string; company: string; version: number; revision: number; name: string; description: string | null; layout: LetterLayout;
  created_by: string; created_at: Date; updated_by: string | null; updated_at: Date | null; letters: string;
}
export interface CompanyLetterConfig {
  company_id: string; company: string; letter_abbrev: string | null; letter_abbrev_locked_at: Date | null;
  letterhead_id: string | null; letterhead_width: number | null; letterhead_height: number | null; letterhead_size: number | null; letterhead_uploaded_at: Date | null;
  footer_id: string | null; footer_width: number | null; footer_height: number | null; footer_size: number | null; footer_uploaded_at: Date | null;
}

export const templateList = (tx: Tx) => tx.q<TemplateRow>("SELECT * FROM letter_templates_list()");
export const templateById = async (tx: Tx, id: string) => (await templateList(tx)).find((t) => t.id === id) ?? null;
export const letterConfig = (tx: Tx, company: string | null = null) => tx.q<CompanyLetterConfig>("SELECT * FROM company_letter_config($1)", [company]);

/** The texts of a template, as the form shows them, in order. Every one is required; {placeholders} are filled when the letter is made. */
export const TEMPLATE_FIELDS: { key: Exclude<keyof LetterLayout, "header" | "footer" | "page" | "copyTo">; label: string; hint: string; long?: boolean }[] = [
  { key: "numberLabel", label: "Number label", hint: "Printed before the letter number, e.g. ቁጥር:" },
  { key: "to", label: "Addressee prefix", hint: "Printed before the source bank's Amharic name, e.g. ለ" },
  { key: "city", label: "City line", hint: "e.g. አዲስ አበባ" },
  { key: "opening", label: "Opening sentence", hint: "Must contain {sourceAccount}, {amount} and {words}. May use {sourceBank} and {sourceBranch}.", long: true },
  { key: "beneficiary", label: "Beneficiary sentence (bank account)", hint: "Must contain {beneficiary}, {bank}, {branch} and {account}.", long: true },
  { key: "shortCode", label: "Telebirr short-code sentence", hint: "Must contain {code}. Never a name (T4)." },
  { key: "ending", label: "Closing sentence", hint: "", long: true },
  { key: "regards", label: "Regards", hint: "e.g. ከሠላምታ ጋር" },
];

/** Settings of a layout the form does not show (text letterhead lines, image widths, page margins), kept as they are when a template is edited. */
const EXTRA_KEYS = ["header", "footer", "page"] as const;
export const layoutExtras = (l: Partial<LetterLayout> | null | undefined) =>
  Object.fromEntries(EXTRA_KEYS.filter((k) => l?.[k] !== undefined).map((k) => [k, l![k]])) as Pick<LetterLayout, "header" | "footer" | "page">;

/** The layout from the template form: each text, the copy lines (one per line), and the settings the form does not show. */
export function layoutFromForm(f: FormData): LetterLayout {
  const s = (k: string) => String(f.get(k) ?? "").trim();
  let extras: Record<string, unknown> = {};
  const raw = s("extras");
  if (raw) {
    try { extras = JSON.parse(raw); } catch { throw new WorkflowError(400, "Open the template again: its settings could not be read."); }
    if (!extras || typeof extras !== "object" || Array.isArray(extras) || Object.keys(extras).some((k) => !(EXTRA_KEYS as readonly string[]).includes(k)))
      throw new WorkflowError(400, "Open the template again: its settings could not be read.");
  }
  const l: Record<string, unknown> = { ...extras };
  for (const x of TEMPLATE_FIELDS) l[x.key] = s(x.key);
  const copy = s("copyTo").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  if (copy.length) l.copyTo = copy;
  return l as unknown as LetterLayout;
}
