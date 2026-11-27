import { Flash } from "@/components";
import { approveLetterTemplate, approveLetterWording, proposeLetterWording, retireLetterTemplate, saveLetterTemplate, setLetterAbbrev, uploadLetterAsset } from "../letter-actions";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { SubmitButton } from "@/components/ui/submit-button";
import { myCompanies } from "@/lib/company-scope";
import { withUser } from "@/lib/db";
import { dtime } from "@/lib/format";
import { LETTER_STARTERS } from "@/lib/letter-starters";
import { requireAccess } from "@/lib/rbac";
import { currentUserId, hasPermission, requireMe } from "@/lib/session";

interface TemplateRow { id: string; version: number; status: string; layout: unknown; wording_version: number; wording_status: string; created_by: string; created_at: Date; approved_by: string | null; approved_at: Date | null; approval_note: string | null; retired_at: Date | null; retired_reason: string | null }
interface WordingRow { id: string; version: number; status: string; note: string | null; approved_at: Date | null; proposed_by: string | null; approved_by: string | null }

/**
 * Bank transfer letter templates of an issuing company (01 §10, R3, Q9): its abbreviation (System Administrator, U4), letterhead images, and versions.
 * A version is saved as a DRAFT and never edited; another Finance Manager approves it once the rendered sample is accepted, which retires the earlier one.
 * The common wording is shown with its status: no role may approve it until P15 is decided, so no template can be approved yet.
 */
export default async function LetterTemplates({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams; const me = await requireMe(); requireAccess(me, "/letters");
  const uid = await currentUserId(), companies = await myCompanies(uid);
  const company = companies.find((c) => c.id === sp.company)?.id ?? companies[0]?.id;
  const data = company ? await withUser(uid, async (tx) => ({
    templates: await tx.q<TemplateRow>("SELECT * FROM letter_templates_of($1)", [company]),
    wording: await tx.q<WordingRow>("SELECT w.id, w.version, w.status, w.note, w.approved_at, w.proposed_by, w.approved_by FROM letter_wording_list() w"),
    abbrev: (await tx.q<{ letter_abbrev: string | null; letter_abbrev_locked_at: Date | null }>("SELECT letter_abbrev, letter_abbrev_locked_at FROM companies WHERE id = $1", [company]))[0],
  })) : null;
  const edit = company && hasPermission(me, "letter_template:edit", company), approve = company && hasPermission(me, "letter_template:approve", company);
  const wording = me.isAdmin || hasPermission(me, "letter_wording:approve") || hasPermission(me, "letter_wording:propose");
  const latest = data?.templates[0];
  return (
    <>
      <PageHeader title="Letter templates" description="Bank transfer letters are issued by the company that owns the source account, with its approved template and its own numbering." />
      <Flash sp={sp} />
      <form className="mb-3 flex gap-2" method="get"><label className="f">Company<select name="company" defaultValue={company}>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label><SubmitButton variant="outline">Show</SubmitButton></form>
      {company && data && (
        <>
          <section className="mb-3 rounded-xl border bg-card p-4"><h2 className="mt-0">Letter abbreviation</h2>
            <p className="mt-0 text-sm">{data.abbrev?.letter_abbrev ? <>Numbers look like <b>{data.abbrev.letter_abbrev}-PMS-001/2019</b>.{data.abbrev.letter_abbrev_locked_at && " Locked: the company has issued letters with it."}</> : "Not set: this company cannot issue letters yet."}</p>
            {me.isAdmin && !data.abbrev?.letter_abbrev_locked_at && (
              <form action={setLetterAbbrev} className="flex gap-2"><input type="hidden" name="company" value={company} />
                <label className="f">Abbreviation (capital letters and digits)<input name="abbrev" defaultValue={data.abbrev?.letter_abbrev ?? ""} required pattern="[A-Za-z0-9]{2,12}" /></label><SubmitButton>Save</SubmitButton></form>)}
          </section>
          <section className="mb-3 rounded-xl border bg-card p-4"><h2 className="mt-0">Common wording</h2>
            <ul className="m-0 list-none p-0 text-sm">{data.wording.map((w) => (
              <li key={w.id} className="mb-2">Version {w.version}: <Badge variant={w.status === "APPROVED" ? "default" : "warning"}>{w.status.toLowerCase()}</Badge> {w.note}
                {wording && w.status !== "RETIRED" && (
                  <form action={proposeLetterWording} className="mt-1 flex flex-wrap items-end gap-2"><input type="hidden" name="company" value={company} /><input type="hidden" name="from" value={w.id} />
                    <label className="f">Note (optional)<input name="note" maxLength={500} /></label><SubmitButton variant="outline">Propose a copy for approval</SubmitButton></form>)}
                {wording && w.status === "DRAFT" && w.proposed_by && w.proposed_by !== me.id && (
                  <form action={approveLetterWording} className="mt-1 flex flex-wrap items-end gap-2"><input type="hidden" name="company" value={company} /><input type="hidden" name="wording" value={w.id} />
                    <label className="f">Where the approval is documented (required)<input name="record" required minLength={3} maxLength={500} /></label><SubmitButton>Approve this wording</SubmitButton></form>)}
              </li>))}</ul>
            {!data.wording.some((w) => w.status === "APPROVED") && <p className="mb-0 text-sm"><b>No approved wording yet.</b> A Finance Manager or a System Administrator proposes a version, and a different one approves it; until then no template can be approved and no letter can be generated.</p>}
          </section>
          {edit && (
            <section className="mb-3 rounded-xl border bg-card p-4"><h2 className="mt-0">Prepare a new draft version</h2>
              <form action={uploadLetterAsset} className="mb-3 flex flex-wrap items-end gap-2"><input type="hidden" name="company" value={company} />
                <label className="f">Letterhead image (PNG or JPEG, up to 1 MB)<input type="file" name="image" accept="image/png,image/jpeg" required /></label><SubmitButton variant="outline">Upload</SubmitButton></form>
              <form action={saveLetterTemplate} className="grid gap-2"><input type="hidden" name="company" value={company} />
                <label className="f">Wording version<select name="wording">{data.wording.filter((w) => w.status !== "RETIRED").map((w) => <option key={w.id} value={w.id}>Version {w.version} ({w.status.toLowerCase()})</option>)}</select></label>
                <label className="f">Start from (leave empty to save the text below)<select name="starter" defaultValue=""><option value="">The text below</option>{Object.entries(LETTER_STARTERS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}</select></label>
                <label className="f">Header image id (optional)<input name="header_asset" pattern="[0-9a-f-]{36}" /></label>
                <label className="f">Footer image id (optional)<input name="footer_asset" pattern="[0-9a-f-]{36}" /></label>
                <label className="f">Template (JSON: the texts, with {"{placeholders}"})<textarea name="layout" rows={14} className="font-mono text-xs" defaultValue={latest ? JSON.stringify(latest.layout, null, 2) : ""} /></label>
                <SubmitButton>Save as a new draft version</SubmitButton></form>
            </section>
          )}
          <section className="rounded-xl border bg-card p-4"><h2 className="mt-0">Versions</h2>
            {data.templates.length === 0 ? <p className="m-0 text-sm text-muted-foreground">No template yet.</p> : data.templates.map((t) => (
              <div key={t.id} className="mb-3 border-b pb-3 text-sm">
                <b>Version {t.version}</b> <Badge variant={t.status === "APPROVED" ? "default" : t.status === "DRAFT" ? "warning" : "outline"}>{t.status.toLowerCase()}</Badge> · wording version {t.wording_version} ({t.wording_status.toLowerCase()}) · prepared by {t.created_by}, {dtime(t.created_at)}
                {t.approved_at && <> · approved by {t.approved_by}, {dtime(t.approved_at)}: {t.approval_note}</>}{t.retired_at && <> · retired {dtime(t.retired_at)}: {t.retired_reason}</>}
                {approve && t.status === "DRAFT" && (
                  <form action={approveLetterTemplate} className="mt-2 flex flex-wrap items-end gap-2"><input type="hidden" name="company" value={company} /><input type="hidden" name="template" value={t.id} />
                    <label className="f">What was reviewed, and where the approval is documented (required)<input name="note" required minLength={3} maxLength={500} /></label><SubmitButton>Approve</SubmitButton></form>)}
                {approve && t.status !== "RETIRED" && (
                  <form action={retireLetterTemplate} className="mt-2 flex flex-wrap items-end gap-2"><input type="hidden" name="company" value={company} /><input type="hidden" name="template" value={t.id} />
                    <label className="f">Reason for retiring it<input name="reason" required minLength={3} maxLength={500} /></label><SubmitButton variant="outline">Retire</SubmitButton></form>)}
              </div>))}
          </section>
        </>
      )}
    </>
  );
}
