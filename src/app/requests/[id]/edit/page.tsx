import { notFound, redirect } from "next/navigation";
import { Flash } from "@/components";
import { saveAndScheduleDraft, saveAndSubmitDraft, saveDraft, saveScheduledChanges } from "../../../actions";
import { ScheduleField } from "@/components/requests/schedule-field";
import { AmountEntry } from "@/components/requests/amount-entry";
import { EditDestination, type EditPayee } from "@/components/requests/destination-field";
import { optionsSql } from "@/lib/destinations";
import { centsToPlain, loadTaxOptions, parseCents } from "@/lib/tax";
import { SubmitButton } from "@/components/ui/submit-button";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { PageHeader } from "@/components/ui/page-header";
import { dstr, etb, accountPlace } from "@/lib/format";
import { withUser } from "@/lib/db";
import { requireAccess } from "@/lib/rbac";
import { hasPermission, requireMe } from "@/lib/session";
import { Form } from "@/components/ui/form";

export default async function EditRequest({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params; const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const me = await requireMe();
  requireAccess(me, "/requests/new");
  const d = await withUser(me.id, async (tx) => {
    const r = (await tx.q<any>(`SELECT r.*, r.payee_type::text AS payee_kind, p.full_name AS person_name, c.legal_name AS company, ot.full_name AS ot_name, ot.phone AS ot_phone, ot.bank_name AS ot_bank, ot.account_last4 AS ot_last4, ot.payee_class AS ot_class, ot.telebirr_mobile AS ot_mobile, ot.telebirr_short_code AS ot_code, ot.branch_name_en AS ot_branch_en, ot.branch_name_am AS ot_branch_am
      FROM payment_requests r JOIN companies c ON c.id = r.debtor_company_id LEFT JOIN person_payees p ON p.id = r.person_payee_id LEFT JOIN one_time_payees ot ON ot.id = r.one_time_payee_id WHERE r.id = $1`, [id]))[0];
    if (!r) return null;
    return {
      r,
      inst: await tx.q<any>("SELECT seq, due_date, amount FROM payment_installments WHERE request_id = $1 ORDER BY seq", [id]),
      accounts: await tx.q<any>(`SELECT a.id, a.account_label, a.account_kind::text AS account_kind, app_wallet_phone(a.id) AS wallet_phone, app_wallet_short_code(a.id) AS wallet_short_code, b.name AS bank_name, a.account_last4, a.available_balance
        FROM company_bank_accounts a LEFT JOIN banks b ON b.id = a.bank_id
        WHERE a.is_active AND (SELECT debtor_company_id FROM payment_requests WHERE id = $1) IN (SELECT app_granted_companies(a.id, 'USE')) ORDER BY a.account_label`, [id]),
      file: (await tx.q<any>("SELECT id, filename FROM attachments a WHERE request_id = $1 AND kind = 'INVOICE' AND NOT EXISTS (SELECT 1 FROM attachments b WHERE b.supersedes_id = a.id) ORDER BY uploaded_at DESC LIMIT 1", [id]))[0],
      payees: r.payee_kind === "ONE_TIME" ? [] : r.payee_kind === "PERSON"
        ? await tx.q<EditPayee>(`SELECT p.id, p.full_name AS name, ${optionsSql("PERSON", "p.id")} AS options FROM person_payees p WHERE p.id = $1`, [r.person_payee_id])
        : await tx.q<EditPayee>(`SELECT s.id, s.legal_name AS name, ${optionsSql("SUPPLIER", "s.id")} AS options FROM company_suppliers cs JOIN suppliers s ON s.id = cs.supplier_id WHERE cs.company_id = $1 AND cs.status = 'ACTIVE' AND s.is_active ORDER BY s.legal_name`, [r.debtor_company_id]),
      tax: await loadTaxOptions(tx),
    };
  });
  if (!d) notFound();
  const { r } = d;
  // Drafts, and Scheduled requests until they are submitted, can be changed by their creator. A Scheduled one is saved and scheduled again in one step.
  const scheduled = r.workflow_state === "SCHEDULED";
  if (r.created_by !== me.id || (r.workflow_state !== "DRAFT" && !scheduled)) redirect(`/requests/${id}`);
  const canSchedule = hasPermission(me, "payment_request:schedule", r.debtor_company_id);
  const plain = (v: string | null) => (v === null ? "" : centsToPlain(parseCents(v) ?? 0n));
  return (
    <>
      <Breadcrumbs items={[{ label: "Payment requests", href: "/requests" }, { label: r.request_no, href: `/requests/${id}` }, { label: "Edit" }]} />
      <PageHeader title={`Edit ${r.request_no}`} description={`${r.company} · ${scheduled ? `scheduled for ${dstr(r.scheduled_for)}` : "draft"}`} />
      <Flash sp={sp} />
      <Form action={scheduled ? saveScheduledChanges : saveDraft} className="form-modern rounded-xl border bg-card p-4 md:p-6">
        <input type="hidden" name="id" value={id} />
        {scheduled && <input type="hidden" name="version" value={r.version} />}
        <div className="form">
          {r.payee_kind === "PERSON" ? <div className="text-sm"><span className="font-medium text-muted-foreground">Person</span><br />{r.person_name}</div>
            : r.payee_kind === "ONE_TIME" ? <>
              <label className="f">One-time payee name<input name="ot_name" required maxLength={200} defaultValue={r.ot_name ?? ""} /></label>
            </>
            : null}
          <EditDestination payeeType={r.payee_kind} payees={d.payees} payeeId={r.supplier_id ?? r.person_payee_id} method={r.payment_method} detail={r.supplier_bank_detail_id ?? r.person_payment_detail_id}
            oneTime={r.payee_kind === "ONE_TIME" ? { payeeClass: r.ot_class, type: r.destination_type, phone: r.ot_phone, bank: r.ot_bank, last4: r.ot_last4, branchEn: r.ot_branch_en, branchAm: r.ot_branch_am, mobile: r.ot_mobile ?? (r.ot_class ? null : r.destination_type === "TELEBIRR_MOBILE" ? r.ot_phone : null), code: r.ot_code } : undefined} />
          <label className="f">Pay from (debit account)<select name="account" required defaultValue={r.debit_account_id ?? ""}><option value="" disabled>Choose an account</option>{d.accounts.map((a: any) => <option key={a.id} value={a.id}>{a.account_label} · {accountPlace(a)} — available {etb(a.available_balance)}</option>)}</select></label>
          <label className="f">Invoice reference (optional)<input name="invoice_ref" defaultValue={r.invoice_ref ?? ""} /></label>
          <label className="f">Invoice date (optional)<input name="invoice_date" type="date" defaultValue={dstr(r.invoice_date)} /></label>
          <label className="f">Priority<select name="priority" defaultValue={r.priority}><option>LOW</option><option>NORMAL</option><option>HIGH</option><option>URGENT</option></select></label>
        </div>
        <h2>Amount and tax</h2>
        {!r.amount_input_mode && <p className="mb-3 text-sm text-muted-foreground">This draft has no tax breakdown yet. Its current amount ({etb(r.total_amount)}) is shown as a total including VAT: check the VAT rate and how the amount is entered before saving.</p>}
        <AmountEntry options={d.tax}
          initial={r.amount_input_mode ? { mode: r.amount_input_mode, entered: plain(r.entered_amount), vatRateId: r.vat_rate_id, withholding: !!r.withholding_applied } : { mode: "TOTAL", entered: plain(r.total_amount), vatRateId: null, withholding: false }}
          installments={d.inst.map((x: any) => ({ due: dstr(x.due_date), amount: plain(x.amount) }))} />
        {r.vat_rate_id && !d.tax.vat.some((v) => v.id === r.vat_rate_id) && <p role="alert" className="note bad">The VAT rate saved on this draft ({r.vat_rate_name}) is no longer in use. Choose another rate before saving.</p>}
        <div className="form mt-4">
          <label className="f">Replace the invoice file (leave empty to keep {d.file?.filename ?? "none"})<input name="invoice" type="file" accept="application/pdf,image/png,image/jpeg" /></label>
          <label className="f">Notes<textarea name="description" rows={2} defaultValue={r.description ?? ""} /></label>
        </div>
        {(scheduled || canSchedule) && <><h2>{scheduled ? "Scheduled date" : "Or schedule it"}</h2><ScheduleField defaultValue={scheduled ? dstr(r.scheduled_for) : null} /></>}
        {scheduled
          ? <div className="mt-6 flex flex-wrap gap-2 border-t pt-4"><SubmitButton>Save changes (stays scheduled)</SubmitButton></div>
          : <div className="mt-6 flex flex-wrap gap-2 border-t pt-4"><SubmitButton formAction={saveAndSubmitDraft}>Save and submit (reserve funds)</SubmitButton>{canSchedule && <SubmitButton variant="outline" formAction={saveAndScheduleDraft}>Save and schedule</SubmitButton>}<SubmitButton variant="outline">Save changes</SubmitButton></div>}
      </Form>
    </>
  );
}
