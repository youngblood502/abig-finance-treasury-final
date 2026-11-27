import Link from "next/link";
import { notFound } from "next/navigation";
import { Flash } from "@/components";
import { generateTransferLetter } from "../../../../letter-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { SubmitButton } from "@/components/ui/submit-button";
import { withUser } from "@/lib/db";
import { message } from "@/lib/errors";
import { dtime } from "@/lib/format";
import { requireAccess } from "@/lib/rbac";
import { currentUserId, hasPermission, requireMe } from "@/lib/session";
import { letterFacts, lettersOf, previewLetter, type LetterRow } from "@/lib/transfer-letter";

/**
 * One installment's bank transfer letter: an HTML preview of exactly what the PDF prints (watermarked while it is not generated), why it cannot be generated
 * when it cannot, the letters already generated for it, and the Generate (or Regenerate, with a reason) action.
 */
export default async function LetterPage({ params, searchParams }: { params: Promise<{ id: string; inst: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id, inst } = await params; const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[0-9a-f-]{36}$/i.test(inst)) notFound();
  const me = await requireMe(); requireAccess(me, "/requests");
  const uid = await currentUserId();
  let preview: Awaited<ReturnType<typeof previewLetter>> | null = null, why: string | null = null, blocked: string | null = null;
  try { preview = await previewLetter(uid, inst); } catch (e) { why = message(e); }
  if (preview) { try { await withUser(uid, (tx) => letterFacts(tx, inst)); } catch (e) { blocked = message(e); } }
  const letters: LetterRow[] = await withUser(uid, (tx) => lettersOf(tx, id)).then((r) => r.filter((x) => x.installment_id === inst)).catch(() => []);
  if (!preview && why === "installment not found") notFound();
  const f = preview?.f, v = preview?.v, current = letters.find((x) => !x.superseded_at);
  const mayGenerate = f && !blocked && hasPermission(me, "payment_request:create", f.debtor);
  return (
    <>
      <PageHeader title="Bank transfer letter" description={f ? `${f.requestNo}, installment ${f.seq}. Issued by ${f.issuerName}, the owner of the source account.` : ""}
        action={<Button asChild variant="outline" size="sm"><Link href={`/requests/${id}`}>Back to the request</Link></Button>} />
      <Flash sp={sp} />
      {why && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">No letter can be prepared: {why}</p>}
      {f && v && (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
            <Badge variant={f.templateStatus === "APPROVED" ? "default" : "warning"}>Template version {f.templateVersion}: {f.templateStatus.toLowerCase()}</Badge>
            <Badge variant={f.wordingStatus === "APPROVED" ? "default" : "warning"}>Wording version {f.wordingVersion}: {f.wordingStatus.toLowerCase()}</Badge>
            <Button asChild variant="outline" size="sm"><a href={`/requests/${id}/letters/${inst}/pdf`}>Preview PDF (draft)</a></Button>
          </div>
          <p role="note" className="rounded-md border p-3 text-sm"><b>A letter is not proof of payment.</b> Generating or downloading it does not record the payment as sent, executed or paid; the transfer itself happens at the bank, outside this application.</p>
          {blocked && <p role="status" className="rounded-md border border-warning/40 bg-warning/5 p-3 text-sm"><b>Cannot be generated:</b> {blocked}</p>}
          <article lang="am" aria-label="Letter preview" className="relative mx-auto mb-4 max-w-[210mm] overflow-hidden rounded-md border bg-white p-10 text-[15px] leading-8 text-black shadow-sm" style={{ fontFamily: "'Noto Serif Ethiopic', serif" }}>
            {!current && <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center text-6xl font-bold text-red-700/10 -rotate-45">DRAFT — NOT ISSUED</div>}
            {f.layout.header?.lines?.map((l, i) => <div key={i} className="text-center" style={{ fontSize: l.size }}>{l.text}</div>)}
            {f.layout.header?.asset && <div className="text-center text-xs text-muted-foreground">[letterhead image]</div>}
            <div className="mt-6 text-right"><div>{f.layout.numberLabel} {current ? current.number_text : v.number}</div><div>{v.date}</div></div>
            <div className="mt-4">{f.layout.to}{v.sourceBank}</div><div>{f.layout.city}</div>
            <p className="mt-4 indent-7 text-justify">{preview!.paragraph}</p>
            <div className="mt-4 text-right">{f.layout.regards}</div>
            <div className="h-24" aria-label="Signature and stamp" />
            {(f.layout.copyTo ?? []).map((c, i) => <div key={i} className={i ? "ml-10" : ""}>{c}</div>)}
          </article>
          {mayGenerate && (
            <form action={generateTransferLetter} className="mb-4 rounded-xl border bg-card p-4">
              <input type="hidden" name="request" value={id} /><input type="hidden" name="installment" value={inst} /><input type="hidden" name="template" value={f.template} />
              {current ? (
                <label className="f">This installment already has letter {current.number_text}. Why does a new letter replace it? (required; the earlier letter and its number are kept as superseded)
                  <textarea name="reason" rows={2} required minLength={3} maxLength={500} /></label>
              ) : <p className="mt-0 text-sm">Generating allocates the next number of {f.issuerName} ({f.abbrev}-PMS-…/{f.ethiopianYear}) and stores the PDF. It cannot be undone; a regeneration supersedes it.</p>}
              <SubmitButton>{current ? "Regenerate the letter" : "Generate the letter"}</SubmitButton>
            </form>
          )}
        </>
      )}
      {letters.length > 0 && (
        <section className="rounded-xl border bg-card p-4"><h2 className="mt-0">Letters of this installment</h2>
          <ul className="m-0 list-none p-0 text-sm">{letters.map((l) => (
            <li key={l.id} className="mb-2"><b>{l.number_text}</b> · {l.ethiopian_date} · generated by {l.generated_by}, {dtime(l.generated_at)}
              {l.superseded_at ? <> · <Badge variant="outline">superseded</Badge> {l.superseded_reason}</> : <> · <Badge variant="default">in force</Badge></>}
              {" "}<a className="underline" href={`/requests/${id}/letters/file/${l.id}`}>Download</a></li>))}</ul>
        </section>
      )}
    </>
  );
}
