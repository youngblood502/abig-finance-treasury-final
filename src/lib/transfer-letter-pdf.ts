import { readFileSync } from "node:fs";
import { join } from "node:path";
import PDFDocument from "pdfkit";
import { branding } from "./branding";

// The bank transfer letter as an A4 PDF (01 §10, D1, D4), driven only by the template's layout and the letter's values. Amharic is set in Noto Serif
// Ethiopic (SIL Open Font Licence, @fontsource/noto-serif-ethiopic), embedded; Latin letters, digits and punctuation in the same family's Latin subset,
// also embedded. The layout is that of the samples Finance approved on 26 November 2026 (docs/payments-letters/sample-output/source/generate.mjs: same
// positions, sizes, spacing, justification and signature area), without their review markings. One deliberate difference: the number and date block is
// right-aligned on the wider of the two lines, so a short real number never pushes the date past the margin (the samples used a long placeholder).

export interface LetterLayout {
  /** Letterhead: the issuing company's image (Administration, Companies) when it has one, at `width`; otherwise these text lines, if any. `asset` is only
   *  on layouts saved before letterheads moved to the company, and is not used. */
  header?: { asset?: string; width?: number; lines?: { text: string; size: number; align?: "center" | "left"; gap?: number }[]; rule?: string };
  footer?: { asset?: string; width?: number };
  page?: { margin?: number; fontSize?: number; lineHeight?: number };
  numberLabel: string; to: string; city: string; opening: string; beneficiary: string; shortCode: string; ending: string; regards: string;
  copyTo?: string[];
}
export interface LetterValues {
  number: string; date: string; sourceBank: string; sourceBranch: string; sourceAccount: string; amount: string; words: string;
  beneficiary: string; bank: string; branch: string; account: string; code: string; destinationType: "BANK_ACCOUNT" | "TELEBIRR_SHORT_CODE";
}
/** The issuing company's letterhead and footer images. */
export interface LetterImages { header?: Buffer | null; footer?: Buffer | null }

// Not traced by Turbopack: a path built from process.cwd() makes it copy the whole project into the standalone build. The two files read below
// are listed in outputFileTracingIncludes (next.config.ts) instead.
const FONT_DIR = join(/*turbopackIgnore: true*/ process.cwd(), "node_modules/@fontsource/noto-serif-ethiopic/files");
let fonts: { eth: Buffer; lat: Buffer } | null = null;
/** The two embedded subsets. Read once; a missing font is an error (never a silent fallback to a font without Amharic). */
export function letterFonts() {
  fonts ??= { eth: readFileSync(join(FONT_DIR, "noto-serif-ethiopic-ethiopic-400-normal.woff")), lat: readFileSync(join(FONT_DIR, "noto-serif-ethiopic-latin-400-normal.woff")) };
  return fonts;
}

const W = 595.28, H = 841.89;
const ETH = /[ሀ-᎟ⶀ-⷟꬀-꬯]/u;
/** Splits text into runs of Ethiopic and of everything else, each set in its own subset. */
export function scriptRuns(text: string): { f: "eth" | "lat"; t: string }[] {
  const r: { f: "eth" | "lat"; t: string }[] = [];
  for (const c of text) { const f = ETH.test(c) ? "eth" : "lat", l = r.at(-1); if (l && l.f === f) l.t += c; else r.push({ f, t: c }); }
  return r;
}
/** Fills {placeholders}; an unknown one is an error, so a template never prints a raw placeholder. */
export function fill(s: string, v: Record<string, string>): string {
  return s.replace(/\{(\w+)\}/g, (_, k: string) => { if (!(k in v)) throw new Error(`the template names an unknown value {${k}}`); return v[k]; });
}
/** The letter's paragraph: the opening, then the beneficiary (bank account) or the short code only (T4), then the closing sentence. */
export function letterParagraph(l: LetterLayout, v: LetterValues): string {
  const vals = v as unknown as Record<string, string>;
  return [fill(l.opening, vals), v.destinationType === "TELEBIRR_SHORT_CODE" ? fill(l.shortCode, vals) : fill(l.beneficiary, vals), l.ending].join(" ");
}

export async function transferLetterPdf(l: LetterLayout, v: LetterValues, img: LetterImages, opt: { draft: boolean; title: string }): Promise<Buffer> {
  const f = letterFonts();
  const M = l.page?.margin ?? 64, size = l.page?.fontSize ?? 12, lh = l.page?.lineHeight ?? 23;
  const doc = new PDFDocument({ autoFirstPage: false, margin: 0, pdfVersion: "1.7", lang: "am", displayTitle: true,
    info: { Title: opt.title, Author: branding().shortLabel, Subject: opt.draft ? "DRAFT — NOT ISSUED" : `Bank transfer letter ${v.number}`, CreationDate: new Date() } });
  // pdfkit reuses a font with the same internal name, and both subsets are named NotoSerifEthiopic-Regular: each is loaded under its own key and the shared name
  // is forgotten after each load, so both are embedded.
  const anyDoc = doc as unknown as { _fontFamilies: Record<string, unknown> };
  doc.registerFont("eth", f.eth); doc.font("eth"); delete anyDoc._fontFamilies["NotoSerifEthiopic-Regular"];
  doc.registerFont("lat", f.lat); doc.font("lat"); delete anyDoc._fontFamilies["NotoSerifEthiopic-Regular"];
  const chunks: Buffer[] = []; doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((res, rej) => { doc.on("end", () => res(Buffer.concat(chunks))); doc.on("error", rej); });
  doc.addPage({ size: "A4", margin: 0 });

  const width = (t: string, sz: number) => scriptRuns(t).reduce((s, r) => s + doc.font(r.f).fontSize(sz).widthOfString(r.t), 0);
  const draw = (t: string, x: number, y: number, sz: number, align?: "center" | "left") => {
    if (align === "center") x = (W - width(t, sz)) / 2;
    for (const r of scriptRuns(t)) { doc.font(r.f).fontSize(sz).fillColor("black").text(r.t, x, y, { lineBreak: false, baseline: "alphabetic" }); x += doc.widthOfString(r.t); }
  };
  if (opt.draft) {
    doc.save(); doc.rotate(-52, { origin: [W / 2, H / 2] }).fillOpacity(0.1).font("lat").fontSize(60).fillColor("#C00000");
    doc.text("DRAFT — NOT ISSUED", (W - doc.widthOfString("DRAFT — NOT ISSUED")) / 2, H / 2 - 30, { lineBreak: false }); doc.restore(); doc.fillOpacity(1);
  }
  let y = 46;
  if (img.header) {
    const im = (doc as unknown as { openImage(b: Buffer): { width: number; height: number } }).openImage(img.header), w = Math.min(l.header?.width ?? 467, W - 2 * 40);
    doc.image(im as unknown as Buffer, (W - w) / 2, y, { width: w }); y += (w * im.height) / im.width;
  } else if (l.header?.lines?.length) {
    for (const x of l.header.lines) { y += x.size * 1.3 + (x.gap ?? 0); draw(x.text, M, y, x.size, x.align ?? "center"); }
    y += 10;
    if (l.header.rule) { doc.rect(M, y, W - 2 * M, 2.4).fill(l.header.rule); doc.rect(M, y + 3.8, W - 2 * M, 0.8).fill(l.header.rule); y += 6; }
  }
  y += 32;
  const head = `${l.numberLabel} ${v.number}`, nx = W - M - Math.max(width(head, size), width(v.date, size));
  draw(head, nx, y, size); y += lh; draw(v.date, nx, y, size);
  y += lh * 1.7; draw(l.to + v.sourceBank, M, y, size);
  y += lh; draw(l.city, M, y, size);
  y += lh * 1.4;
  // Justified paragraph with a first-line indent.
  const space = width(" ", size), full = W - 2 * M, indent = 28;
  const words = letterParagraph(l, v).split(/\s+/).filter(Boolean).map((t) => ({ t, w: width(t, size) }));
  let line: typeof words = [], lw = 0, first = true;
  const flush = (last: boolean) => {
    const ind = first ? indent : 0, gaps = line.length - 1;
    let gap = last || !gaps ? space : (full - ind - line.reduce((s, x) => s + x.w, 0)) / gaps;
    if (gap > 5 * space) gap = space;
    let x = M + ind; for (const wd of line) { draw(wd.t, x, y, size); x += wd.w + gap; }
    y += lh; line = []; lw = 0; first = false;
  };
  for (const wd of words) { if (line.length && lw + space + wd.w > full - (first ? indent : 0)) flush(false); lw += (line.length ? space : 0) + wd.w; line.push(wd); }
  flush(true);
  y += 20; draw(l.regards, W - M - 150, y, size);
  y += 112; // the empty signature and stamp area (01 §10)
  for (const [i, c] of (l.copyTo ?? []).entries()) { draw(c, i ? M + 40 : M, y, size); y += lh; }
  if (img.footer) {
    const im = (doc as unknown as { openImage(b: Buffer): { width: number; height: number } }).openImage(img.footer), w = Math.min(l.footer?.width ?? 467, W - 2 * 40), h = (w * im.height) / im.width;
    if (H - 40 - h < y) throw new Error("the letter does not fit on one A4 page with its footer");
    doc.image(im as unknown as Buffer, (W - w) / 2, H - 40 - h, { width: w });
  } else if (y > H - 40) throw new Error("the letter does not fit on one A4 page");
  doc.end();
  return done;
}
