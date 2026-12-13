import { removeCompanyLetterImage, setCompanyLetterAbbrev, setCompanyLetterImage } from "@/app/admin-actions";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SubmitButton } from "@/components/ui/submit-button";
import { dtime } from "@/lib/format";
import type { CompanyLetterConfig } from "@/lib/letter-templates";
import { LOGO_MAX_PX, LOGO_MIN_PX } from "@/lib/logo-url";
import { Form } from "@/components/ui/form";

/** The company's bank transfer letter settings: abbreviation (locked by its first letter), letterhead and optional footer. Every letter it issues uses them. */
export function CompanyLetterSettings({ companyId, name, cfg }: { companyId: string; name: string; cfg: CompanyLetterConfig | null }) {
  const images = [
    { kind: "LETTERHEAD", label: "Letterhead", noun: "letterhead", id: cfg?.letterhead_id, w: cfg?.letterhead_width, h: cfg?.letterhead_height, size: cfg?.letterhead_size, at: cfg?.letterhead_uploaded_at, none: "No letterhead image. A template's own text heading, if it has one, is printed instead." },
    { kind: "FOOTER", label: "Footer (optional)", noun: "footer", id: cfg?.footer_id, w: cfg?.footer_width, h: cfg?.footer_height, size: cfg?.footer_size, at: cfg?.footer_uploaded_at, none: "No footer." },
  ];
  return (
    <section className="mt-4 border-t pt-3" aria-labelledby={`letters-${companyId}`}><h3 id={`letters-${companyId}`} className="m-0 mb-2 text-base font-semibold">Bank transfer letters</h3>
      <p className="m-0 mb-3 text-sm text-muted-foreground">Used on every letter {name} issues. Templates hold only the wording.</p>
      <div className="mb-3">
        <p className="m-0 text-sm"><b>Letter abbreviation:</b> {cfg?.letter_abbrev ? <>{cfg.letter_abbrev} (numbers look like {cfg.letter_abbrev}-PMS-001/2019){cfg.letter_abbrev_locked_at && ". Locked: the company has issued letters with it."}</> : "not set, so this company cannot issue letters yet."}</p>
        {!cfg?.letter_abbrev_locked_at && (
          <Form action={setCompanyLetterAbbrev} className="mt-2 flex flex-wrap items-end gap-2"><input type="hidden" name="company" value={companyId} />
            <label className="f">Abbreviation (2 to 12 capital letters or digits)<input name="abbrev" defaultValue={cfg?.letter_abbrev ?? ""} required pattern="[A-Za-z0-9]{2,12}" /></label>
            <SubmitButton variant="outline">Save abbreviation</SubmitButton></Form>)}
      </div>
      {images.map((x) => (
        <div key={x.kind} className="mb-3">
          <p className="m-0 text-sm font-semibold">{x.label}</p>
          {x.id ? (
            <div className="mt-1">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/letters/images/${x.id}`} alt={`${name} ${x.noun}`} className="max-h-24 max-w-full rounded border bg-white" />
              <p className="m-0 mt-1 text-xs text-muted-foreground">{x.w} × {x.h} pixels, {((x.size ?? 0) / 1024).toFixed(0)} KB, uploaded {x.at ? dtime(x.at) : ""}.</p>
            </div>) : <p className="m-0 text-sm text-muted-foreground">{x.none}</p>}
          <Form action={setCompanyLetterImage} className="mt-2 flex flex-col gap-2"><input type="hidden" name="company" value={companyId} /><input type="hidden" name="kind" value={x.kind} />
            <label className="f">{x.id ? `Replace the ${x.noun}` : `Upload a ${x.noun}`}<input type="file" name="image" accept="image/png,image/jpeg" required /></label>
            <span className="text-xs text-muted-foreground">PNG or JPEG, at most 1 MB, {LOGO_MIN_PX} to {LOGO_MAX_PX} pixels on each side. Printed 467 points wide (the A4 text width).</span>
            <div><SubmitButton variant="outline">{x.id ? "Replace" : "Upload"}</SubmitButton></div>
          </Form>
          {x.id && <div className="mt-2"><ConfirmDialog title={`Remove ${name}'s ${x.noun}?`} description="Letters issued from now on will not show it. Letters already issued keep theirs, and the image's history is kept." confirmLabel="Remove" cancelLabel="Keep it" action={removeCompanyLetterImage} fields={{ company: companyId, kind: x.kind }} trigger={<Button variant="outline" size="sm">Remove</Button>} /></div>}
        </div>))}
    </section>
  );
}
