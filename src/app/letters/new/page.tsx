import Link from "next/link";
import { Flash } from "@/components";
import { createLetterTemplate } from "../../letter-actions";
import { TemplateForm } from "../template-form";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { SubmitButton } from "@/components/ui/submit-button";
import { myCompanies } from "@/lib/company-scope";
import { LETTER_STARTERS } from "@/lib/letter-starters";
import { requireAccess } from "@/lib/rbac";
import { currentUserId, hasPermission, requireMe } from "@/lib/session";
import { Form } from "@/components/ui/form";

/** A new template: for one of the companies the person may manage, optionally started from one of the Finance-approved sample letters. */
export default async function NewTemplate({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams; const me = await requireMe(); requireAccess(me, "/letters");
  const uid = await currentUserId();
  const companies = (await myCompanies(uid)).filter((c) => hasPermission(me, "letter_template:edit", c.id) || hasPermission(me, "letter_template:approve", c.id));
  const company = companies.find((c) => c.id === sp.company)?.id ?? companies[0]?.id ?? "";
  const starter = sp.starter && sp.starter in LETTER_STARTERS ? LETTER_STARTERS[sp.starter] : null;
  return (
    <>
      <PageHeader title="New letter template" description="Saved templates can be used for letters straight away." action={<Button asChild variant="outline" size="sm"><Link href="/letters">Back to templates</Link></Button>} />
      <Flash sp={sp} />
      {companies.length === 0 ? <p className="text-sm">You do not manage letter templates for any company.</p> : (
        <>
          <Form method="get" className="mb-3 flex max-w-3xl flex-wrap items-end gap-2 rounded-xl border bg-card p-4">
            <label className="f">Company<select name="company" defaultValue={company}>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
            <label className="f">Start from a Finance sample letter<select name="starter" defaultValue={sp.starter ?? ""}><option value="">Empty</option>{Object.entries(LETTER_STARTERS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}</select></label>
            <SubmitButton variant="outline">Fill the form</SubmitButton>
          </Form>
          <TemplateForm action={createLetterTemplate} layout={starter?.layout ?? null} name={starter ? "Bank transfer letter" : ""} hidden={{ company }} submit="Create template" />
        </>
      )}
    </>
  );
}
