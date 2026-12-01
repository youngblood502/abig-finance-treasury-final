// Finance review samples only. Not application code: reads no database, allocates no number, writes only PDFs into the parent folder.
// Usage: node generate.mjs <folder that holds NotoSerifEthiopic-Regular.ttf and -Bold.ttf> [bank|telebirr|forms]   (default: all sets)
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(here, "../../../.."); // abig-finance
const repo = path.resolve(app, "..");
const PDFDocument = createRequire(path.join(app, "package.json"))("pdfkit");
const T = JSON.parse(fs.readFileSync(path.join(here, "templates.json"), "utf8"));
const ETH = path.join(process.argv[2] ?? "", "NotoSerifEthiopic-Regular.ttf");
// Noto Serif Ethiopic (static release) has no Latin letters, digits or Latin punctuation, so those use Times New Roman.
const ETH_BOLD = path.join(process.argv[2] ?? "", "NotoSerifEthiopic-Bold.ttf");
const LATIN = "C:/Windows/Fonts/times.ttf";
const LATIN_BOLD = "C:/Windows/Fonts/timesbd.ttf";
const out = path.resolve(here, "..");
const [W, H] = [595.28, 841.89];
const M = T.page.margin;
const RED = "#C00000";
const SHADE = { r2: "#FFF2B3", emergency: "#CFE8FF" }; // yellow: R2 wording not on file; blue: emergency wording pending Finance

// Reads one file out of a .docx (read-only), so the branding comes from the unchanged template.
function zipEntry(file, name) {
  const b = fs.readFileSync(file);
  const e = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  let p = b.readUInt32LE(e + 16);
  const n = b.readUInt16LE(e + 10);
  for (let i = 0; i < n; i++) {
    const m = b.readUInt16LE(p + 10), cs = b.readUInt32LE(p + 20), nl = b.readUInt16LE(p + 28), xl = b.readUInt16LE(p + 30), cl = b.readUInt16LE(p + 32), lo = b.readUInt32LE(p + 42);
    if (b.toString("utf8", p + 46, p + 46 + nl) === name) {
      const s = lo + 30 + b.readUInt16LE(lo + 26) + b.readUInt16LE(lo + 28), d = b.subarray(s, s + cs);
      return m === 8 ? zlib.inflateRawSync(d) : d;
    }
    p += 46 + nl + xl + cl;
  }
  throw new Error(`${name} not in ${file}`);
}

const isEth = (c) => /[\u1200-\u139F\u2D80-\u2DDF\uAB00-\uAB2F]/u.test(c);
function runs(text) {
  const r = [];
  for (const c of text) {
    const f = isEth(c) ? "eth" : "lat", l = r.at(-1);
    if (l && l.f === f) l.t += c;
    else r.push({ f, t: c });
  }
  return r;
}
const fontOf = (r, bold) => (bold ? `${r.f}b` : r.f);
const width = (doc, text, size, bold) => runs(text).reduce((w, r) => w + doc.font(fontOf(r, bold)).fontSize(size).widthOfString(r.t), 0);

// y is the baseline
function draw(doc, text, x, y, size, { color = "black", align, bold } = {}) {
  if (align === "center") x = (W - width(doc, text, size, bold)) / 2;
  for (const r of runs(text)) {
    doc.font(fontOf(r, bold)).fontSize(size).fillColor(color);
    doc.text(r.t, x, y, { lineBreak: false, baseline: "alphabetic" });
    x += doc.widthOfString(r.t);
  }
  return x;
}

// Justified paragraph. Marked words are shaded (SHADE).
function paragraph(doc, parts, y, indent) {
  const size = T.page.fontSize, space = width(doc, " ", size), full = W - 2 * M;
  const words = parts.flatMap((p) => p.text.split(/\s+/).filter(Boolean).map((t) => ({ t, mark: p.mark, w: width(doc, t, size) })));
  let line = [], lw = 0, first = true;
  const flush = (last) => {
    const ind = first ? indent : 0, gaps = line.length - 1;
    let gap = last || !gaps ? space : (full - ind - line.reduce((s, w) => s + w.w, 0)) / gaps;
    if (gap > 5 * space) gap = space; // a line broken early by a long blank is not stretched
    let x = M + ind;
    line.forEach((w, i) => {
      if (w.mark) doc.rect(x - 1, y - size + 1, w.w + 2 + (line[i + 1]?.mark === w.mark ? gap : 0), size + 4).fill(SHADE[w.mark]);
      x += w.w + gap;
    });
    x = M + ind;
    line.forEach((w) => { draw(doc, w.t, x, y, size); x += w.w + gap; });
    y += T.page.lineHeight; line = []; lw = 0; first = false;
  };
  for (const w of words) {
    if (line.length && lw + space + w.w > full - (first ? indent : 0)) flush(false);
    lw += (line.length ? space : 0) + w.w;
    line.push(w);
  }
  flush(true);
  return y;
}

function letter(doc, L) {
  const C = T.companies.find((c) => c.key === L.company), F = T.fixed, S = T.sampleData;
  const src = path.join(repo, "letter template", C.source), size = T.page.fontSize, lh = T.page.lineHeight;
  doc.addPage({ size: T.page.size, margin: 0 });

  // Marking: behind the text, and in a band at the top and the bottom.
  doc.save();
  doc.rotate(-52, { origin: [W / 2, H / 2] }).fillOpacity(0.09).font("latb").fontSize(64).fillColor(RED);
  doc.text(T.marking, (W - doc.widthOfString(T.marking)) / 2, H / 2 - 30, { lineBreak: false });
  doc.restore();
  doc.fillOpacity(1);
  for (const y of [14, H - 34]) doc.rect(M, y, W - 2 * M, 20).fill(RED);
  draw(doc, T.marking, 0, 28.5, 13, { color: "white", align: "center", bold: true });
  draw(doc, T.marking, 0, H - 19.5, 13, { color: "white", align: "center", bold: true });

  let y = 46;
  if (C.header.image) {
    const img = doc.openImage(zipEntry(src, C.header.image));
    doc.image(img, (W - C.header.width) / 2, y, { width: C.header.width });
    y += (C.header.width * img.height) / img.width;
  } else {
    for (const l of C.header.lines) { y += l.size * 1.3 + (l.gap ?? 0); draw(doc, l.text, 0, y, l.size, l); }
    y += 10;
    doc.rect(M, y, W - 2 * M, 2.4).fill(C.header.rule);
    doc.rect(M, y + 3.8, W - 2 * M, 0.8).fill(C.header.rule);
    y += 6;
  }

  const E = L.kind === "emergency" ? T.emergency : null, blank = L.blank, tele = L.dest === "telebirr", u = (n) => "_".repeat(n);
  const shaded = (text, yy, sz) => {
    const w = width(doc, text, sz, true);
    doc.rect((W - w) / 2 - 3, yy - sz, w + 6, sz + 5).fill(SHADE.emergency);
    draw(doc, text, 0, yy, sz, { align: "center", bold: true });
  };
  y += E ? 24 : 32;
  if (E) { shaded(E.heading, y, 15); y += 28; }
  const nx = W - M - width(doc, `${F.numberLabel} ${T.numberPlaceholder}`, size);
  const after = draw(doc, `${F.numberLabel} `, nx, y, size);
  draw(doc, blank ? u(30) : T.numberPlaceholder, after, y, size, { color: blank ? "black" : RED });
  y += lh; draw(doc, blank ? `ቀን፡ ${u(12)} ${u(4)} ቀን ${u(7)} ዓ.ም` : F.date, nx, y, size);
  y += lh * (E ? 1.5 : 1.7); draw(doc, F.to + (blank ? `${u(24)} ባንክ` : S.sourceBank), M, y, size);
  y += lh; draw(doc, F.city, M, y, size);
  if (E) { y += lh * 1.3; shaded(E.subject, y, size); }
  y += lh * 1.4;
  const v = { ...S, ...L, branch: L.branch ? `${L.branch} ${F.branchSuffix}` : F.headOffice };
  if (blank) Object.assign(v, { sourceAccount: u(22), sourceBank: `${u(14)} ባንክ`, sourceBranch: u(16), amount: u(18), words: `${u(75)} ${u(70)}`, beneficiary: u(34), bank: `${u(16)} ባንክ`, branch: u(18), account: u(22), code: u(16) });
  const fill = (s) => s.replace(/\{(\w+)\}/g, (_, k) => v[k]);
  const [pre, post] = F.beneficiary.split("{bank} {branch}");
  // T4: a short-code letter carries the short code only, no registered name, bank or branch.
  const beneficiary = tele
    ? [{ text: fill(F.shortCode), mark: "r2" }]
    : [{ text: fill(pre) }, { text: fill("{bank} {branch}"), mark: "r2" }, { text: fill(post) }];
  y = paragraph(doc, [{ text: fill(C.opening) }, ...beneficiary, ...(E ? [{ text: E.adverb, mark: "emergency" }] : []), { text: F.ending }], y, 28);
  y += 20; draw(doc, F.regards, W - M - 150, y, size); // the empty signature and stamp area follows
  y += blank ? 84 : 112; draw(doc, F.copyTo, M, y, size);
  y += lh; draw(doc, F.copyDept, M + 40, y, size);
  y += lh; draw(doc, F.city, M + 40, y, size);
  const bodyEnd = y + 8;

  // Review panel: not part of the letter.
  const what = `${L.kind} letter to a ${tele ? "Telebirr short code" : "bank account"}${blank ? ", blank form" : ""}`;
  const notes = [
    `REVIEW PANEL (not part of the letter). Sample ${L.n}: ${C.name} — ${what}. ${blank ? "" : "Fictional data. "}For Finance review only; not accepted.`,
    tele
      ? "Yellow: short code. The exact approved R2 sentence is not on file; the form shown is the one used in the Berbero and Yehule letters. Short code only: no registered name, bank or branch (T4)."
      : "Yellow: beneficiary bank and branch. The exact approved R2 sentence is not on file; only the fields are inserted, in the order shown.",
    ...(E ? ["Blue: emergency wording approved by the project user on 23 November 2026, pending Finance approval (M2, R3). No paper-register number is allocated and no emergency authorization is given here; a real number is recorded in the paper register, in the Finance Manager's custody, before the letter is issued."]
      : ["Number: none allocated. A real number is generated only by the system, when an approved installment of an authorized request is executed."]),
    ...(blank ? ["Template version: DRAFT 1, not approved. This is not a controlled offline copy, and no letter may be issued from it. All fields are completed by hand."] : []),
    `Wording and branding source: ${C.source}. Points for Finance to confirm: README.md.`,
  ];
  let bottom = H - 40;
  if (C.footer) {
    const img = doc.openImage(zipEntry(src, C.footer.image)), h = (C.footer.width * img.height) / img.width;
    bottom -= h;
    doc.image(img, (W - C.footer.width) / 2, bottom, { width: C.footer.width });
    bottom -= 4;
  }
  const nw = W - 2 * M - 12;
  doc.font("lat").fontSize(7.5);
  const ph = notes.reduce((s, t) => s + doc.heightOfString(t, { width: nw }) + 1.5, 0) + 8, py = bottom - ph;
  if (py < bodyEnd) throw new Error(`overflow on sample ${L.n}: ${py.toFixed(1)} < ${bodyEnd.toFixed(1)}`);
  doc.rect(M, py, W - 2 * M, ph).strokeColor("#999999").lineWidth(0.5).stroke();
  let ny = py + 4;
  for (const t of notes) {
    doc.font("lat").fontSize(7.5).fillColor("#555555").text(t, M + 6, ny, { width: nw });
    ny = doc.y + 1.5;
  }
}

function write(file, letters, title) {
  return new Promise((res, rej) => {
    const doc = new PDFDocument({ autoFirstPage: false, margin: 0, pdfVersion: "1.7", lang: "am", displayTitle: true,
      info: { Title: title, Author: "ABIG-PMS review sample", Subject: T.marking, Keywords: T.marking, CreationDate: new Date("2026-11-23T00:00:00Z") } });
    doc.registerFont("eth", ETH);
    doc.registerFont("ethb", ETH_BOLD);
    doc.registerFont("lat", LATIN);
    doc.registerFont("latb", LATIN_BOLD);
    const s = fs.createWriteStream(path.join(out, file));
    s.on("finish", res).on("error", rej);
    doc.pipe(s);
    for (const L of letters) {
      letter(doc, L);
      if (letters.length > 1) doc.outline.addItem(`${L.n}. ${L.company} ${L.kind}${L.dest ? ` ${L.dest}` : ""}`);
    }
    doc.end();
  });
}

const only = process.argv[3], set = (name) => !only || only === name;
if (set("bank")) {
  for (const L of T.letters) await write(`0${L.n}-${L.company}-${L.kind}-SAMPLE.pdf`, [L], `${T.marking}: ${L.company} ${L.kind} payment letter`);
  await write("ABIG-PMS-sample-letters-COMBINED.pdf", T.letters, `${T.marking}: payment letters, Finance review pack`);
}
if (set("telebirr")) {
  for (const L of T.telebirrLetters) await write(`${L.n}-${L.company}-telebirr-short-code-${L.kind === "emergency" ? "emergency-" : ""}SAMPLE.pdf`, [L], `${T.marking}: ${L.company} ${L.kind} Telebirr short-code letter`);
  await write("ABIG-PMS-telebirr-short-code-COMBINED.pdf", T.telebirrLetters, `${T.marking}: Telebirr short-code letters, Finance review pack`);
}
if (set("forms")) {
  const forms = T.companies.map((c, i) => ["bank", "telebirr"].map((dest) => ({ n: `EF${i + 1}`, company: c.key, kind: "emergency", dest, blank: true })));
  for (const f of forms) await write(`${f[0].n}-${f[0].company}-emergency-blank-form-SAMPLE.pdf`, f, `${T.marking}: ${f[0].company} blank emergency forms`);
  await write("ABIG-PMS-emergency-blank-forms-COMBINED.pdf", forms.flat(), `${T.marking}: blank emergency forms, Finance review pack`);
}
console.log("PDFs:", fs.readdirSync(out).filter((f) => f.endsWith(".pdf")).length);
