import type { Tx } from "./db";
import { scaleName, scaleProblem, wordingScales, type Wording, type WordingScale } from "./ethiopian";
import { WorkflowError } from "./errors";

// The standard letter wording (27 November 2026): month names, the date line and the words for amounts, shared by every company's letters. Saved directly by
// whoever may manage letter templates; each save is a new version, the one in use is CURRENT, and letters keep the version they were made with.

export interface WordingRow {
  id: string; version: number; status: "CURRENT" | "RETIRED" | "DRAFT"; entries: Wording; note: string | null; proposed_by: string | null;
  approved_at: Date | null; approval_record: string | null; approved_by: string | null;
}
export const wordingList = (tx: Tx) => tx.q<WordingRow>("SELECT id, version, status, entries, note, approved_at, approval_record, proposed_by, approved_by FROM letter_wording_list()");
/** The version an editor starts from: the one in use, or (while none is set) the latest recorded draft. */
export const wordingBase = (rows: WordingRow[]) => rows.find((w) => w.status === "CURRENT") ?? rows.find((w) => w.status === "DRAFT") ?? null;

/** The single texts of the wording, in the order the form shows them. */
export const WORDING_TEXTS: { key: keyof Wording & string; label: string; hint?: string }[] = [
  { key: "date", label: "Date line", hint: "Must contain {month}, {day} and {year}." },
  { key: "teen", label: "Prefix for 11 to 19" },
  { key: "hundred", label: "Hundred" },
  { key: "birr", label: "Birr" },
  { key: "santimPrefix", label: "Before the santim amount" },
  { key: "santim", label: "Santim" },
  { key: "closing", label: "Closing word of the amount" },
  { key: "branchSuffix", label: "After a branch name" },
  { key: "headOffice", label: "When there is no branch" },
];
/** The lists, one word per line: months (13, Pagume last), 1 to 9, 10 to 90. */
export const WORDING_LISTS = [
  { key: "months", label: "Months (13 lines, Meskerem to Pagume)", count: 13, offset: 0 },
  { key: "ones", label: "1 to 9 (9 lines)", count: 9, offset: 1 },
  { key: "tens", label: "10 to 90 (9 lines)", count: 9, offset: 1 },
] as const;
export const listText = (w: Wording | null, key: "months" | "ones" | "tens", offset: number) => ((w?.[key] as string[] | undefined) ?? []).slice(offset).join("\n");

/** The rows of the scales section: every configured scale, then `blank` empty rows for the next ones (filling one adds that scale on saving). */
export function scaleRows(w: Wording | null, blank = 2): { power: number; name: string; word: string }[] {
  const scales = w ? wordingScales(w) : [], top = scales.at(-1)?.power ?? 0;
  return [...scales.map((x) => ({ power: x.power, name: scaleName(x.power), word: x.word })),
    ...Array.from({ length: blank }, (_, i) => ({ power: top + 3 * (i + 1), name: scaleName(top + 3 * (i + 1)), word: "" }))];
}
/** The scales from the form's rows (scale_<power>): filled rows in order of power; empty rows after the last filled one are not scales. */
export function scalesFromForm(f: FormData): WordingScale[] {
  const rows = [...f.keys()].map((k) => /^scale_(\d{1,3})$/.exec(k)).filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({ power: Number(m[1]), word: String(f.get(m[0]) ?? "").trim() })).sort((a, b) => a.power - b.power);
  const last = rows.map((r) => !!r.word).lastIndexOf(true);
  const scales = rows.slice(0, last + 1);
  const gap = scales.find((r) => !r.word);
  if (gap) throw new WorkflowError(422, `The scale 10^${gap.power} (${scaleName(gap.power)}) is empty while a higher one is filled. The scales go up without a gap: fill it, or empty the higher ones.`);
  const problem = scaleProblem(scales);
  if (problem) throw new WorkflowError(422, problem);
  return scales;
}

/** The wording from the form, on top of the version it was opened from (so nothing the form does not show is lost). Scale words go into `scales` only. */
export function wordingFromForm(f: FormData, base: Wording | null): Wording {
  const s = (k: string) => String(f.get(k) ?? "").trim();
  const e: Record<string, unknown> = { ...(base ?? {}) };
  delete e.thousand; delete e.million; delete e.billion;
  e.scales = scalesFromForm(f);
  for (const t of WORDING_TEXTS) e[t.key] = s(t.key);
  for (const l of WORDING_LISTS) {
    const lines = s(l.key).split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    if (lines.length !== l.count) throw new WorkflowError(422, `${l.label}: enter exactly ${l.count} lines (${lines.length} given).`);
    e[l.key] = l.offset ? ["", ...lines] : lines;
  }
  return e as unknown as Wording;
}
