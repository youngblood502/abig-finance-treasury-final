import { SubmitButton } from "@/components/ui/submit-button";
import { layoutExtras, TEMPLATE_FIELDS } from "@/lib/letter-templates";
import type { LetterLayout } from "@/lib/transfer-letter-pdf";
import { Form } from "@/components/ui/form";

/** The template's fields, one per text; the same form creates and edits. Settings it does not show (text letterhead lines, widths) travel unchanged in `extras`. */
export function TemplateForm({ action, layout, name = "", description = "", hidden, submit, children }: {
  action: (f: FormData) => Promise<unknown>; layout: Partial<LetterLayout> | null; name?: string; description?: string; hidden: Record<string, string>; submit: string; children?: React.ReactNode;
}) {
  const extras = layoutExtras(layout);
  return (
    <Form action={action} className="grid max-w-3xl gap-3">
      {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {Object.keys(extras).length > 0 && <input type="hidden" name="extras" value={JSON.stringify(extras)} />}
      {children}
      <fieldset className="grid gap-3 rounded-xl border bg-card p-4"><legend className="px-1 font-semibold">About the template</legend>
        <label className="f">Name<input name="name" defaultValue={name} required maxLength={120} /></label>
        <label className="f">Description (optional)<textarea name="description" defaultValue={description} rows={2} maxLength={500} /></label>
      </fieldset>
      <fieldset className="grid gap-3 rounded-xl border bg-card p-4" lang="am"><legend className="px-1 font-semibold">Letter text</legend>
        <p className="m-0 text-xs text-muted-foreground" lang="en">Words in braces are filled in when a letter is made: {"{sourceAccount} {sourceBank} {sourceBranch} {amount} {words} {beneficiary} {bank} {branch} {account} {code}"}. The company&apos;s letterhead, footer and letter number come from its settings.</p>
        {TEMPLATE_FIELDS.map((x) => (
          <label key={x.key} className="f"><span lang="en">{x.label}</span>
            {x.long ? <textarea name={x.key} defaultValue={layout?.[x.key] ?? ""} required rows={3} /> : <input name={x.key} defaultValue={layout?.[x.key] ?? ""} required />}
            {x.hint && <span className="text-xs text-muted-foreground" lang="en">{x.hint}</span>}
          </label>))}
        <label className="f"><span lang="en">Copy to (optional, one line each)</span><textarea name="copyTo" defaultValue={(layout?.copyTo ?? []).join("\n")} rows={3} /></label>
      </fieldset>
      <div><SubmitButton>{submit}</SubmitButton></div>
    </Form>
  );
}
