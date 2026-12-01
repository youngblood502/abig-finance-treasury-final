import Link from "next/link";
import { Flash } from "@/components";
import { deleteLetterTemplate } from "../letter-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DataTable, type DataColumn, type DataRow } from "@/components/ui/data-table";
import { PageHeader } from "@/components/ui/page-header";
import { withUser } from "@/lib/db";
import { dtime } from "@/lib/format";
import { letterConfig, templateList } from "@/lib/letter-templates";
import { wordingList } from "@/lib/letter-wording";
import { requireAccess } from "@/lib/rbac";
import { currentUserId, requireMe } from "@/lib/session";

/**
 * Bank transfer letter templates: every template of the companies the person may manage, with Create, Edit, Preview and Delete. No approval: a saved template is
 * used at once. Each company's abbreviation, letterhead and footer are set under Administration, Companies, and shown here only as a reminder. The standard
 * wording (shared by every company) is edited on its own page, also without approval.
 */
export default async function LetterTemplates({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams; const me = await requireMe(); requireAccess(me, "/letters");
  const uid = await currentUserId();
  const data = await withUser(uid, async (tx) => ({
    templates: await templateList(tx),
    config: await letterConfig(tx),
    wording: await wordingList(tx),
  }));
  const current = data.wording.find((w) => w.status === "CURRENT");
  const names = new Map(data.templates.map((t) => [t.company_id, t.company]));
  const columns: DataColumn[] = [{ key: "name", header: "Template", primary: true, sortable: true }, { key: "company", header: "Company", sortable: true }, { key: "changed", header: "Last changed", sortable: true }, { key: "letters", header: "Letters", align: "right" }, { key: "actions", header: "" }];
  const rows: DataRow[] = data.templates.map((t) => ({
    id: t.id, search: `${t.name} ${t.description ?? ""} ${t.company}`, filters: { company: t.company_id }, sort: { name: t.name.toLowerCase(), company: t.company, changed: new Date(t.updated_at ?? t.created_at).getTime() },
    cells: {
      name: <div id={`t-${t.id}`}><b>{t.name}</b>{t.description && <span className="block text-xs text-muted-foreground">{t.description}</span>}</div>,
      company: t.company,
      changed: <span className="text-sm">{dtime(t.updated_at ?? t.created_at)} by {t.updated_by ?? t.created_by}</span>,
      letters: t.letters,
      actions: (
        <div className="flex flex-wrap justify-end gap-2">
          <Button asChild variant="outline" size="sm"><a href={`/letters/${t.id}/preview`} target="_blank" rel="noopener">Preview</a></Button>
          <Button asChild variant="outline" size="sm"><Link href={`/letters/${t.id}/edit`}>Edit</Link></Button>
          <ConfirmDialog title={`Delete "${t.name}"?`} description={`It will no longer be offered for ${t.company}'s letters. ${Number(t.letters) ? `The ${t.letters} letter(s) already generated with it keep their PDF and history.` : "No letter was generated with it."}`}
            confirmLabel="Delete template" cancelLabel="Keep it" destructive action={deleteLetterTemplate} fields={{ template: t.id }} trigger={<Button variant="outline" size="sm">Delete</Button>} />
        </div>),
    },
  }));
  const companyFilter = [...names].map(([value, label]) => ({ value, label }));
  return (
    <>
      <PageHeader title="Letter templates" description="The wording of bank transfer letters. A letter is issued by the company that owns the source account, with its abbreviation, letterhead and footer."
        action={<Button asChild><Link href="/letters/new">New template</Link></Button>} />
      <Flash sp={sp} />
      <section className="mb-4 rounded-xl border bg-card p-4" aria-labelledby="templates-heading">
        <h2 id="templates-heading" className="m-0 mb-3 text-base font-semibold">Templates <span className="text-sm font-normal text-muted-foreground">({rows.length})</span></h2>
        <DataTable caption="Templates" columns={columns} rows={rows} searchable searchPlaceholder="Template, description or company" filters={companyFilter.length > 1 ? [{ key: "company", label: "Company", options: companyFilter }] : []} emptyMessage="No template yet. Create one to issue letters."
          emptyAction={<Button asChild size="sm"><Link href="/letters/new">New template</Link></Button>} />
      </section>
      <div className="grid gap-4 lg:grid-cols-2">
      <section className="rounded-xl border bg-card p-4"><h2 className="m-0 mb-1 text-base font-semibold">Company letter settings</h2>
        <p className="mt-0 text-sm text-muted-foreground">Set under {me.isAdmin ? <Link className="underline" href="/admin?tab=companies">Administration, Companies</Link> : "Administration, Companies (a system administrator)"}. Every letter of the company uses them.</p>
        <ul className="m-0 list-none p-0 text-sm">{data.config.map((c) => (
          <li key={c.company_id} className="mb-1"><b>{c.company}</b>{" · "}
            {c.letter_abbrev ? <>numbers {c.letter_abbrev}-PMS-…</> : <Badge variant="warning">no abbreviation: cannot issue letters</Badge>}
            {" · "}{c.letterhead_id ? "letterhead set" : "no letterhead image"}{" · "}{c.footer_id ? "footer set" : "no footer"}</li>))}</ul>
      </section>
      <section className="rounded-xl border bg-card p-4"><h2 className="m-0 mb-1 text-base font-semibold">Standard wording</h2>
        <p className="mt-0 text-sm text-muted-foreground">Month names, the date line and the amount in words, shared by every template and every company. Saved directly; letters already issued keep the wording they were made with.</p>
        <p className="text-sm">{current ? <>Version {current.version} is in use.</> : <><Badge variant="warning">not set</Badge> No letter can be generated until the standard wording is saved.</>}</p>
        <Button asChild variant="outline" size="sm"><Link href="/letters/wording">{current ? "Edit standard wording (all companies)" : "Set standard wording (all companies)"}</Link></Button>
      </section>
      </div>
    </>
  );
}
