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

export interface Wording {
  months: string[]; date: string; ones: string[]; tens: string[]; teen: string; hundred: string; thousand: string; million: string; billion: string | null;
  birr: string; santimPrefix: string; santim: string; closing: string; branchSuffix: string; headOffice: string;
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
function wholeWords(n: number, w: Wording): string[] {
  if (n >= 1_000_000_000) {
    if (!w.billion) throw new Error("The wording has no word for a billion (Finance to supply, 04 §8); amounts of a billion birr or more cannot be written.");
  }
  const out: string[] = [];
  const parts: [number, string | null][] = [[1_000_000_000, w.billion], [1_000_000, w.million], [1_000, w.thousand], [1, null]];
  let rest = n;
  for (const [unit, word] of parts) {
    const q = div(rest, unit); rest -= q * unit;
    if (!q) continue;
    out.push(...below1000(q, w)); if (word) out.push(word);
  }
  return out;
}

/** An amount ("1234.56", at most two decimals) in words: `… ብር ከሃያ ሁለት ሳንቲም ብቻ`, or `… ብር ብቻ` without santim (04 §8 †). */
export function amountInWords(amount: string, w: Wording): string {
  const m = /^(\d{1,15})(?:\.(\d{1,2}))?$/.exec(amount.trim());
  if (!m) throw new Error(`not an amount with at most two decimals: ${amount}`);
  const birr = Number(m[1]), santim = Number((m[2] ?? "0").padEnd(2, "0"));
  if (birr === 0 && santim === 0) throw new Error("the amount is zero");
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
