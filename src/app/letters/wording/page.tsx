import Link from "next/link";
import { Flash } from "@/components";
import { saveLetterWording } from "../../letter-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { SubmitButton } from "@/components/ui/submit-button";
import { withUser } from "@/lib/db";
import { dtime } from "@/lib/format";
import { scaleLimit, scaleName, wordingScales } from "@/lib/ethiopian";
import { listText, scaleRows, WORDING_LISTS, WORDING_TEXTS, wordingBase, wordingList } from "@/lib/letter-wording";
import { requireAccess } from "@/lib/rbac";
import { currentUserId, requireMe } from "@/lib/session";
import { Form } from "@/components/ui/form";

interface HistoryRow { id: string; version: number; status: string; note: string | null; saved_by: string | null; saved_at: Date; retired_at: Date | null; approved_by: string | null; approved_at: Date | null; approval_record: string | null; letters: string }
const STATUS: Record<string, { label: string; variant: "default" | "outline" | "warning" }> = {
  CURRENT: { label: "in use", variant: "default" }, RETIRED: { label: "replaced", variant: "outline" }, DRAFT: { label: "earlier proposal, never used", variant: "warning" },
};

/**
 * The standard letter wording: month names, the date line and the words for amounts, shared by every company's letters. Saved directly, without approval, by
 * whoever may manage letter templates; each save is a new version, audited with the previous and new wording, and letters already issued keep theirs.
 */
export default async function StandardWording({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams; const me = await requireMe(); requireAccess(me, "/letters");
  const { rows, history } = await withUser(await currentUserId(), async (tx) => ({ rows: await wordingList(tx), history: await tx.q<HistoryRow>("SELECT * FROM letter_wording_history()") }));
  const current = rows.find((w) => w.status === "CURRENT") ?? null, base = wordingBase(rows), w = base?.entries ?? null;
  const scales = w ? wordingScales(w) : [], limit = scaleLimit(scales).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return (
    <>
      <PageHeader title="Standard wording" description="Month names, the date line and the amount in words, shared by the bank transfer letters of all companies in the group." action={<Button asChild variant="outline" size="sm"><Link href="/letters">Back to templates</Link></Button>} />
      <Flash sp={sp} />
      {current ? <p className="max-w-3xl text-sm">Version {current.version} is in use. Saving makes a new version for letters generated from then on; letters already issued keep the wording they were made with.</p>
        : <p role="status" className="max-w-3xl rounded-md border border-warning/40 bg-warning/5 p-3 text-sm"><b>No standard wording is set.</b> No letter can be generated until it is saved.{base ? ` The form shows version ${base.version}, as recorded.` : ""}</p>}
      <Form action={saveLetterWording} className="grid max-w-3xl gap-3">
        <input type="hidden" name="base" value={current ? String(current.version) : ""} />
        <fieldset className="grid gap-3 rounded-xl border bg-card p-4" lang="am"><legend className="px-1 font-semibold" lang="en">Dates and amounts</legend>
          {WORDING_TEXTS.map((t) => (
            <label key={t.key} className="f"><span lang="en">{t.label}</span><input name={t.key} defaultValue={(w?.[t.key] as string | null | undefined) ?? ""} required />
              {t.hint && <span className="text-xs text-muted-foreground" lang="en">{t.hint}</span>}</label>))}
          {WORDING_LISTS.map((l) => (
            <label key={l.key} className="f"><span lang="en">{l.label}</span><textarea name={l.key} defaultValue={listText(w, l.key, l.offset)} rows={l.count} required /></label>))}
        </fieldset>
        <fieldset className="grid gap-3 rounded-xl border bg-card p-4" lang="am"><legend className="px-1 font-semibold" lang="en">Large numbers (scales)</legend>
          <p className="m-0 text-sm" lang="en">The word for each power of a thousand, from a thousand upwards, in order and without a gap. An amount is written in groups of three digits, each followed by its scale word (for example billions, then millions, then thousands, then hundreds).
            {" "}<b>Amounts up to {limit}.99 birr</b> can be written with the scales {scales.length ? `up to ${scaleName(scales.at(-1)!.power)}` : "configured"}; a letter for a larger amount is refused until the next scale is added.</p>
          <div className="grid gap-2">{scaleRows(w).map((r) => (
            <label key={r.power} className="grid grid-cols-[minmax(0,14rem)_1fr] items-center gap-3">
              <span className="text-sm" lang="en"><b className="capitalize">{r.name}</b> <span className="text-muted-foreground">(10<sup>{r.power}</sup>, 1{",000".repeat(r.power / 3)})</span></span>
              <input name={`scale_${r.power}`} defaultValue={r.word} placeholder={r.word ? undefined : "Not configured: type the word to add this scale"} aria-label={`Word for ${r.name}`} />
            </label>))}</div>
          <p className="m-0 text-xs text-muted-foreground" lang="en">To add a scale, fill the next empty row; save, and another empty row appears. To remove the highest scale, empty its row. A scale in the middle cannot be removed. Payment amounts are stored up to 999 trillion birr; higher scales can be configured but no payment reaches them.</p>
        </fieldset>
        <label className="f">What changed (optional, kept in the history)<input name="note" maxLength={500} /></label>
        <p role="note" className="m-0 rounded-md border border-warning/40 bg-warning/5 p-3 text-sm"><b>This is the standard wording of every company in the group.</b> Saving changes the letters all companies generate from then on. Letters already issued keep their wording and PDF.</p>
        <div><SubmitButton>Save standard wording for all companies</SubmitButton></div>
      </Form>
      <section className="mt-4 max-w-3xl rounded-xl border bg-card p-4"><h2 className="mt-0">History</h2>
        <ul className="m-0 list-none p-0 text-sm">{history.map((h) => (
          <li key={h.id} className="mb-2 border-b pb-2">
            <b>Version {h.version}</b> <Badge variant={STATUS[h.status]?.variant ?? "outline"}>{STATUS[h.status]?.label ?? h.status.toLowerCase()}</Badge>
            {" · "}{h.saved_by ? `saved by ${h.saved_by}` : "recorded by the system"}, {dtime(h.saved_at)}{h.retired_at && <> · replaced {dtime(h.retired_at)}</>}
            {Number(h.letters) > 0 && <> · used by {h.letters} letter(s)</>}
            {h.approved_at && <span className="block text-xs text-muted-foreground">Approved by {h.approved_by}, {dtime(h.approved_at)} ({h.approval_record}), before approval was removed.</span>}
            {h.note && <span className="block text-xs text-muted-foreground">{h.note}</span>}
          </li>))}</ul>
      </section>
    </>
  );
}
