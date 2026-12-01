// The Ethiopian calendar (Amete Mihret) and the amounts in words of a bank transfer letter. The words come from the letter wording version
// (04 §8, letter_wording_versions.entries), never from this file, so a wording change needs no rebuild.

const EPOCH = 1723856; // the era epoch (Julian Day Number) of the Amete Mihret calendar; 1 Meskerem of year 1 is EPOCH + 365

const div = (a: number, b: number) => Math.floor(a / b);
const mod = (a: number, b: number) => a - b * Math.floor(a / b);

/** Julian Day Number of a Gregorian date. */
function gregorianToJdn(y: number, m: number, d: number): number {
  const a = div(14 - m, 12), yy = y + 4800 - a, mm = m + 12 * a - 3;
  return d + div(153 * mm + 2, 5) + 365 * yy + div(yy, 4) - div(yy, 100) + div(yy, 400) - 32045;
}

export interface EthiopianDate { year: number; month: number; day: number }

/** An ISO date (YYYY-MM-DD, the Gregorian calendar) as an Ethiopian date. Month 13 is Pagume (5 days, 6 in a leap year). */
export function toEthiopian(iso: string): EthiopianDate {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) throw new Error(`not an ISO date: ${iso}`);
  const jdn = gregorianToJdn(Number(m[1]), Number(m[2]), Number(m[3]));
  const r = mod(jdn - EPOCH, 1461), n = mod(r, 365) + 365 * div(r, 1460);
  return { year: 4 * div(jdn - EPOCH, 1461) + div(r, 365) - div(r, 1460), month: div(n, 30) + 1, day: mod(n, 30) + 1 };
}
/** An Ethiopian year is a leap year (Pagume has 6 days) when year mod 4 is 3. */
export const isEthiopianLeap = (year: number) => mod(year, 4) === 3;

/** A scale word: the word for 10^power (power 3 is a thousand, 6 a million, 9 a billion, 12 a trillion, 15 a quadrillion, ...). */
export interface WordingScale { power: number; word: string }
/**
 * A wording version's entries. `scales` lists the scale words from 10^3 upwards without a gap (20261127000200_letter_wording_scales); versions saved before
 * it have `thousand`, `million` and `billion` instead, read as the scales 10^3, 10^6 and (when given) 10^9.
 */
export interface Wording {
  months: string[]; date: string; ones: string[]; tens: string[]; teen: string; hundred: string; scales?: WordingScale[];
  thousand?: string; million?: string; billion?: string | null;
  birr: string; santimPrefix: string; santim: string; closing: string; branchSuffix: string; headOffice: string;
}

/** The English name of a scale, for messages and labels only (the letter prints the wording's own word). */
const SCALE_NAMES = ["", "thousand", "million", "billion", "trillion", "quadrillion", "quintillion", "sextillion", "septillion", "octillion", "nonillion", "decillion"];
export const scaleName = (power: number) => SCALE_NAMES[power / 3] ?? `10^${power}`;

/** The scales of a wording version: its list, or the legacy thousand / million / billion words. */
export function wordingScales(w: Pick<Wording, "scales" | "thousand" | "million" | "billion">): WordingScale[] {
  if (Array.isArray(w.scales)) return w.scales;
  return ([[3, w.thousand], [6, w.million], [9, w.billion]] as [number, string | null | undefined][]).filter(([, x]) => !!x && x.trim() !== "").map(([power, word]) => ({ power, word: word! }));
}
/** The highest power reached without a gap from 10^3 (0 when there is no thousand word). */
export function scaleTop(scales: WordingScale[]): number {
  let top = 0;
  for (const s of scales) { if (s.power !== top + 3) break; top += 3; }
  return top;
}
/** The largest whole birr amount the scales can write: 10^(top + 3) - 1. */
export const scaleLimit = (scales: WordingScale[]): bigint => 10n ** BigInt(scaleTop(scales) + 3) - 1n;

/** Why a list of scales cannot be saved, or null. The database checks the same (letter_wording_check). */
export function scaleProblem(scales: WordingScale[]): string | null {
  if (scales.length === 0) return "Give at least the word for a thousand (10^3).";
  if (scales.length > 33) return "At most 33 scales (up to 10^99) are supported.";
  const seen = new Set<string>();
  for (const [i, s] of scales.entries()) {
    if (!Number.isInteger(s.power) || s.power !== 3 * (i + 1)) return `The scales go up in powers of 10^3 from 10^3, in order and without a gap: 10^${3 * (i + 1)} (${scaleName(3 * (i + 1))}) was expected, 10^${s.power} was given.`;
    const word = s.word.trim();
    if (!word) return `The scale 10^${s.power} (${scaleName(s.power)}) needs its word.`;
    if (word.length > 60) return `The word for 10^${s.power} (${scaleName(s.power)}) is longer than 60 characters.`;
    if (seen.has(word.toLowerCase())) return `The word "${word}" is given for two scales.`;
    seen.add(word.toLowerCase());
  }
  return null;
}

/** `ቀን፡ ህዳር 12 ቀን 2019 ዓ.ም` from the wording's date pattern: day without a leading zero (04 §8). */
export function ethiopianDateText(iso: string, w: Pick<Wording, "months" | "date">): string {
  const e = toEthiopian(iso);
  return w.date.replace("{month}", w.months[e.month - 1]).replace("{day}", String(e.day)).replace("{year}", String(e.year));
}

/** 1 to 999 in words: the leading one is always written (አንድ መቶ). */
function below1000(n: number, w: Wording): string[] {
  const out: string[] = [], h = div(n, 100), rest = n % 100, t = div(rest, 10), o = rest % 10;
  if (h) out.push(w.ones[h], w.hundred);
  if (t === 1 && o) out.push(w.teen, w.ones[o]);
  else { if (t) out.push(w.tens[t]); if (o) out.push(w.ones[o]); }
  return out;
}
/** A whole number of birr in words, in groups of three digits, each followed by its scale word. Refused, never shortened, when a group has no scale word. */
function wholeWords(n: bigint, w: Wording): string[] {
  const scales = wordingScales(w), top = scaleTop(scales), limit = scaleLimit(scales);
  if (n > limit) {
    const needed = 3 * Math.floor((n.toString().length - 1) / 3);
    throw new Error(`The amount cannot be written in words: the standard wording has no word for a ${scaleName(top + 3)} (10^${top + 3})${needed > top + 3 ? ` or higher (this amount needs 10^${needed})` : ""}. `
      + `Its scales reach ${groupDigits(limit.toString())}.99 birr${top ? ` (highest: ${scaleName(top)}, 10^${top})` : ""}. Add the next scale under Letter templates, Standard wording.`);
  }
  const word = new Map(scales.map((x) => [x.power, x.word]));
  const out: string[] = [], digits = n.toString();
  for (let end = digits.length, power = 0; end > 0; end -= 3, power += 3) {
    const group = Number(digits.slice(Math.max(0, end - 3), end));
    if (!group) continue;
    out.unshift(...below1000(group, w), ...(power ? [word.get(power)!] : []));
  }
  return out;
}
const groupDigits = (d: string) => d.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** An amount ("1234.56", at most two decimals) in words: `… ብር ከሃያ ሁለት ሳንቲም ብቻ`, or `… ብር ብቻ` without santim (04 §8 †). */
export function amountInWords(amount: string, w: Wording): string {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(amount.trim());
  if (!m) throw new Error(`not an amount with at most two decimals: ${amount}`);
  const birr = BigInt(m[1]), santim = Number((m[2] ?? "0").padEnd(2, "0"));
  if (birr === 0n && santim === 0) throw new Error("the amount is zero");
  const words = birr ? [...wholeWords(birr, w), w.birr] : [];
  if (santim) words.push(w.santimPrefix + below1000(santim, w).join(" "), w.santim);
  words.push(w.closing);
  return words.join(" ");
}

/** 1234.5 → "1,234.50": the figure as the letters print it. */
export function amountFigure(amount: string): string {
  const [i, f = ""] = amount.trim().split(".");
  return `${i.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${f.padEnd(2, "0").slice(0, 2)}`;
}
