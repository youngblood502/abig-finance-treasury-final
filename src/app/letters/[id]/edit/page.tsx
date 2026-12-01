import Link from "next/link";
import { notFound } from "next/navigation";
import { Flash } from "@/components";
import { updateLetterTemplate } from "../../../letter-actions";
import { TemplateForm } from "../../template-form";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { withUser } from "@/lib/db";
import { dtime } from "@/lib/format";
import { templateById } from "@/lib/letter-templates";
import { requireAccess } from "@/lib/rbac";
import { currentUserId, requireMe } from "@/lib/session";

/** Edits a template in place. Letters already generated keep the PDF and values they were made with. */
export default async function EditTemplate({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params; const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const me = await requireMe(); requireAccess(me, "/letters");
  const t = await withUser(await currentUserId(), (tx) => templateById(tx, id));
  if (!t) notFound();
  return (
    <>
      <PageHeader title={`Edit "${t.name}"`} description={`${t.company}. Revision ${t.revision}, last changed ${dtime(t.updated_at ?? t.created_at)} by ${t.updated_by ?? t.created_by}.`}
        action={<div className="flex gap-2"><Button asChild variant="outline" size="sm"><a href={`/letters/${t.id}/preview`} target="_blank" rel="noopener">Preview</a></Button><Button asChild variant="outline" size="sm"><Link href="/letters">Back to templates</Link></Button></div>} />
      <Flash sp={sp} />
      {Number(t.letters) > 0 && <p role="note" className="max-w-3xl rounded-md border p-3 text-sm">{t.letters} letter(s) were generated with this template. They keep the PDF and values they were issued with; your changes apply to letters generated from now on.</p>}
      <TemplateForm action={updateLetterTemplate} layout={t.layout} name={t.name} description={t.description ?? ""} hidden={{ template: t.id, revision: String(t.revision) }} submit="Save changes" />
    </>
  );
}
