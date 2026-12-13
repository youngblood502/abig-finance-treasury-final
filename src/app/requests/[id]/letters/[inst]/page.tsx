import Link from "next/link";
import { notFound } from "next/navigation";
import { Flash } from "@/components";
import { generateTransferLetter } from "../../../../letter-actions";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { SubmitButton } from "@/components/ui/submit-button";
import { withUser } from "@/lib/db";
import { message } from "@/lib/errors";
import { dtime } from "@/lib/format";
import { requireAccess } from "@/lib/rbac";
import { currentUserId, hasPermission, requireMe } from "@/lib/session";
import { letterFacts, lettersOf, previewLetter, type LetterRow } from "@/lib/transfer-letter";
import { Form } from "@/components/ui/form";

/**
 * One installment's bank transfer letter: an HTML preview of exactly what the PDF prints (watermarked while it is not generated), why it cannot be generated
 * when it cannot, the letters already generated for it, and the Generate (or Regenerate, with a reason) action.
 */
export default async function LetterPage({ params, searchParams }: { params: Promise<{ id: string; inst: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id, inst } = await params; const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[0-9a-f-]{36}$/i.test(inst)) notFound();
  const me = await requireMe(); requireAccess(me, "/requests");
  const uid = await currentUserId();
  // The template: the one chosen on this page, or the issuer's only one. With several and none chosen, the preview shows the most recent and generation waits for a choice.
  const chosen = sp.template && /^[0-9a-f-]{36}$/i.test(sp.template) ? sp.template : null;
  let preview: Awaited<ReturnType<typeof previewLetter>> | null = null, why: string | null = null, blocked: string | null = null;
  try { preview = await previewLetter(uid, inst, chosen); } catch (e) { why = message(e); }
  if (preview) { try { await withUser(uid, (tx) => letterFacts(tx, inst, false, chosen)); } catch (e) { blocked = message(e); } }
  const letters: LetterRow[] = await withUser(uid, (tx) => lettersOf(tx, id)).then((r) => r.filter((x) => x.installment_id === inst)).catch(() => []);
  if (!preview && why === "installment not found") notFound();
  const f = preview?.f, v = preview?.v, current = letters.find((x) => !x.superseded_at);
  const mayGenerate = f && !blocked && hasPermission(me, "payment_request:create", f.debtor);
  return (
    <>
      <Breadcrumbs items={[{ label: "Payment requests", href: "/requests" }, { label: f?.requestNo ?? "Request", href: `/requests/${id}` }, { label: f ? `Letter, installment ${f.seq}` : "Letter" }]} />
      <PageHeader title="Bank transfer letter" description={f ? `${f.requestNo}, installment ${f.seq}. Issued by ${f.issuerName}, the owner of the source account.` : ""}
        action={<Button asChild variant="outline" size="sm"><Link href={`/requests/${id}`}>Back to the request</Link></Button>} />
      <Flash sp={sp} />
      {why && <Alert variant="danger" role="alert" className="mb-4">No letter can be prepared: {why}</Alert>}
      {f && v && (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
            <Badge variant="outline">Template: {f.templateName} (revision {f.templateRevision})</Badge>
            <Badge variant={f.wordingStatus === "CURRENT" ? "default" : "warning"}>Standard wording version {f.wordingVersion}{f.wordingStatus === "CURRENT" ? "" : ": not set (preview only)"}</Badge>
            <Button asChild variant="outline" size="sm"><a href={`/requests/${id}/letters/${inst}/pdf${f.templateChosen ? `?template=${f.template}` : ""}`}>Preview PDF (draft)</a></Button>
          </div>
          {f.templates.length > 1 && (
            <Form method="get" className="mb-3 flex flex-wrap items-end gap-2 rounded-xl border bg-card p-4">
              <label className="f">{f.issuerName} has {f.templates.length} letter templates. Choose the one for this letter (required)
                <select name="template" defaultValue={f.templateChosen ? f.template : ""} required>
                  <option value="" disabled>Choose a template</option>
                  {f.templates.map((t) => <option key={t.id} value={t.id}>{t.name}{t.description ? ` — ${t.description}` : ""}</option>)}
                </select></label>
              <SubmitButton variant="outline">Use this template</SubmitButton>
              {!f.templateChosen && <p className="m-0 w-full text-sm text-muted-foreground">The preview below uses the most recently changed template until you choose one.</p>}
            </Form>)}
          <Alert variant="neutral" role="note" className="mb-4"><b>A letter is not proof of payment.</b> Generating or downloading it does not record the payment as sent, executed or paid; the transfer itself happens at the bank, outside this application.</Alert>
          {blocked && <Alert variant="warning" role="status" className="mb-4"><b>Cannot be generated:</b> {blocked}</Alert>}
          <article lang="am" aria-label="Letter preview" className="relative mx-auto mb-4 max-w-[210mm] overflow-hidden rounded-md border bg-white p-10 text-[15px] leading-8 text-black shadow-sm" style={{ fontFamily: "'Noto Serif Ethiopic', serif" }}>
            {!current && <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center text-6xl font-bold text-red-700/10 -rotate-45">DRAFT — NOT ISSUED</div>}
            {f.letterhead ? <div className="text-center text-xs text-muted-foreground">[{f.issuerName}&apos;s letterhead image]</div>
              : f.layout.header?.lines?.map((l, i) => <div key={i} className="text-center" style={{ fontSize: l.size }}>{l.text}</div>)}
            <div className="mt-6 text-right"><div>{f.layout.numberLabel} {current ? current.number_text : v.number}</div><div>{v.date}</div></div>
            <div className="mt-4">{f.layout.to}{v.sourceBank}</div><div>{f.layout.city}</div>
            <p className="mt-4 indent-7 text-justify">{preview!.paragraph}</p>
            <div className="mt-4 text-right">{f.layout.regards}</div>
            <div className="h-24" aria-label="Signature and stamp" />
            {(f.layout.copyTo ?? []).map((c, i) => <div key={i} className={i ? "ml-10" : ""}>{c}</div>)}
            {f.footer && <div className="mt-6 text-center text-xs text-muted-foreground">[{f.issuerName}&apos;s footer image]</div>}
          </article>
          {mayGenerate && (
            <Form action={generateTransferLetter} className="mb-4 rounded-xl border bg-card p-4">
              <input type="hidden" name="request" value={id} /><input type="hidden" name="installment" value={inst} /><input type="hidden" name="template" value={f.template} />
              {current ? (
                <label className="f">This installment already has letter {current.number_text}. Why does a new letter replace it? (required; the earlier letter and its number are kept as superseded)
                  <textarea name="reason" rows={2} required minLength={3} maxLength={500} /></label>
              ) : <p className="mt-0 text-sm">Generating allocates the next number of {f.issuerName} ({f.abbrev}-PMS-…/{f.ethiopianYear}) and stores the PDF. It cannot be undone; a regeneration supersedes it.</p>}
              <SubmitButton>{current ? "Regenerate the letter" : "Generate the letter"}</SubmitButton>
            </Form>
          )}
        </>
      )}
      {letters.length > 0 && (
        <section className="rounded-xl border bg-card p-4"><h2 className="m-0 mb-3 text-base font-semibold">Letters of this installment</h2>
          <ul className="m-0 list-none p-0 text-sm">{letters.map((l) => (
            <li key={l.id} className="mb-2"><b>{l.number_text}</b> · {l.ethiopian_date} · generated by {l.generated_by}, {dtime(l.generated_at)}
              {l.superseded_at ? <> · <Badge variant="outline">superseded</Badge> {l.superseded_reason}</> : <> · <Badge variant="default">in force</Badge></>}
              {" "}<a className="underline" href={`/requests/${id}/letters/file/${l.id}`}>Download</a></li>))}</ul>
        </section>
      )}
    </>
  );
}
