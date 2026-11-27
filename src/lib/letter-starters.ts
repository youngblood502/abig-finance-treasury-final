import type { LetterLayout } from "./transfer-letter-pdf";

// Starting points for a company's first DRAFT template: the wording of the reviewed samples (docs/payments-letters/sample-output/source/templates.json,
// 23 November 2026), copied from each company's own letter. NOT Finance-approved: the R2 bank-and-branch sentence and the T4 short-code sentence are not
// on file (sample README, review items 2 and 3), so the forms below are those of the samples. A Finance Manager reviews and edits the draft, and a different
// Finance Manager approves it after the rendered sample is accepted (R3). Letterhead images are uploaded separately; nothing here is read from `letter template/`.

const common = {
  numberLabel: "ቁጥር:", to: "ለ", city: "አዲስ አበባ",
  beneficiary: "{beneficiary} {bank} {branch} ሂሣብ ቁጥር {account}",
  shortCode: "Telebirr Short Code Account {code}",
  ending: "እንዲገባልን ስንጠይቅ ለሚደረግልን ቀና ትብብር በቅድሚያ በማመስገን ነው፡፡",
  regards: "ከሠላምታ ጋር",
  copyTo: ["ግልባጭ ፦", "ለሂሳብ ክፍል", "አዲስ አበባ"],
} satisfies Partial<LetterLayout>;

export const LETTER_STARTERS: Record<string, { label: string; layout: LetterLayout }> = {
  asku: { label: "ASKU PLC (from Asku_Transfer_letter.docx)", layout: { ...common, header: { width: 465 },
    opening: "ኩባንያችን በተንቀሳቃሽ ሂሣብ ቁጥር {sourceAccount} የ{sourceBank} {sourceBranch} ቅርንጫፍ ተጠቃሚ መሆኑ ይታወቃል፡፡ ከዚሁ ሂሣብ {amount} ({words}) ወደ" } },
  berbero: { label: "Berbero Petrochemical PLC (from Berbero.docx)", layout: { ...common, header: { width: 467 }, footer: { width: 467 },
    opening: "ኩባንያችን በተንቀሳቃሽ ሂሣብ ቁጥር {sourceAccount} ተጠቃሚ መሆኑ ይታወቃል፡፡ ከዚህ ሂሳብ ብር {amount} ({words}) ወደ" } },
  daily: { label: "Daily Mart (from Daily.docx)", layout: { ...common, header: { width: 467 },
    opening: "ኩባንያችን በተንቀሳቃሽ ሂሣብ ቁጥር {sourceAccount} ተጠቃሚ መሆኑ ይታወቃል፡፡ ከዚሁ ሂሣብ ብር {amount} ({words}) ወደ" } },
  bees: { label: "BEES PLC (from Bees.docx)", layout: { ...common,
    header: { lines: [
      { text: "Bees general trading plc", size: 24, align: "center" },
      { text: "ቢስ ጀነራል ትሬዲንግ ኃ.የተ.የግ.ማ", size: 20, align: "center" },
      { text: "Tel: (011)558 59 60   Fax: (011)558 83 25   P.O.Box 1822 Code 1110, Addis Ababa Ethiopia", size: 9.5, gap: 6, align: "center" }], rule: "#823B0B" },
    opening: "ኩባንያችን ቢስ ጀነራል ትሬዲንግ ኃ.የተ.የግ.ማ በሒሳብ ቁጥር {sourceAccount} ተጠቃሚ መሆኑ ይታወቃል፡፡ ከዚህ ሂሳብ ቁጥር {amount} ({words}) ወደ" } },
};
