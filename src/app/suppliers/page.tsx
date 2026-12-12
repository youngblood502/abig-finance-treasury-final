import { addBankDetail, addSupplier, deactivateBankDetail, linkSupplier, reactivateBankDetail, setBankAmharicName, updateSupplier } from "../actions";
import { AccountNumber } from "@/components/ui/reveal-number";
import { Flash } from "@/components";
import { PaymentHistory, PayeeTabs, Section, VersionList } from "@/components/payees/payee-parts";
import { BankAccounts } from "@/components/payees/bank-accounts";
import { bankOptions, type BankOption } from "@/lib/bank-accounts";
import { DetailFields } from "@/components/requests/destination-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable, type DataColumn, type DataRow } from "@/components/ui/data-table";
import { PageHeader } from "@/components/ui/page-header";
import { SidePanel } from "@/components/ui/side-panel";
import { SubmitButton } from "@/components/ui/submit-button";
import { companyScope } from "@/lib/company-scope";
import { detailLabel } from "@/lib/destinations";
import { dtime } from "@/lib/format";
import { withUser } from "@/lib/db";
import { canChangeSupplierStatus, currentVersions, LIST_FILTERS, listFilters, supplierList, type SupplierRow } from "@/lib/payee-screens";
import { can, canAccess, requireAccess } from "@/lib/rbac";
import { currentUserId, requireMe } from "@/lib/session";
import { Form } from "@/components/ui/form";

const COLUMNS: DataColumn[] = [{ key: "name", header: "Supplier", primary: true, sortable: true }, { key: "tin", header: "TIN", sortable: true }, { key: "phone", header: "Phone" }, { key: "companies", header: "Your companies" }, { key: "bank", header: "Current payment details" }, { key: "open", header: "" }];
const NameField = ({ value }: { value?: string }) => <label className="f">Legal name<input name="name" defaultValue={value} required /></label>;
const TinField = ({ value }: { value?: string | null }) => <label className="f">TIN (optional)<input name="tin" defaultValue={value ?? ""} pattern="[0-9A-Za-z\-]{6,20}" title="6 to 20 letters, digits or hyphens" /></label>;
const PhoneField = ({ value }: { value?: string | null }) => <label className="f">Phone (optional)<input name="phone" type="tel" defaultValue={value ?? ""} placeholder="0911 234 567 or 011 551 2345" /></label>;
interface Company { id: string; name: string }

function SupplierPanel({ s, userId, canVerify, canEdit, canSetStatus, entering, banks }: { s: SupplierRow; userId: string; canVerify: boolean; canEdit: boolean; canSetStatus: boolean; entering: Company[]; banks: BankOption[] }) {
  const linkable = entering.filter((c) => !s.links.some((l) => l.company_id === c.id));
  return (
    <SidePanel wide title={s.legal_name} description={[s.tin ? `TIN ${s.tin}` : "No TIN recorded", s.phone ?? "no phone recorded"].join(", ")} badges={!s.is_active ? <Badge variant="destructive">Inactive</Badge> : undefined} trigger={<Button variant="outline" size="sm">Details</Button>}>
      <Section title="Bank accounts">
        <BankAccounts type="SUPPLIER" payee={s.id} accounts={s.accounts} banks={banks} userId={userId} canManage={canEdit} canVerify={canVerify} />
      </Section>
      <Section title="Payment details">
        <p className="m-0 mb-2 text-sm text-muted-foreground">Telebirr details, and every version of all payment details. Bank accounts are added and changed above.</p>
        <VersionList userId={userId} activation={{ canDeactivate: canEdit || canVerify, canReactivate: canVerify, deactivate: deactivateBankDetail, reactivate: reactivateBankDetail }}
          versions={s.versions.map((v) => ({ ...v, noActivation: v.kind === "BANK", label: detailLabel(v), branch: [v.branch_name_en, v.branch_name_am].filter(Boolean).join(" · ") || null, display: v.kind === "BANK" ? <>{v.bank_name} <AccountNumber kind="supplier" id={v.id} last4={v.account_last4} state={v.number_state} /></> : undefined }))} />
        {canEdit && (
          <Form action={addBankDetail} className="mt-3 flex flex-col gap-3 rounded-md border border-dashed p-3"><input type="hidden" name="supplier" value={s.id} />
            <DetailFields payee="SUPPLIER" telebirrOnly />
            <div><SubmitButton variant="outline">Save payment details</SubmitButton></div></Form>
        )}
      </Section>
      {s.statusEvents.length > 0 && (
        <Section title="Bank account and payment details status history">
          <ul className="m-0 list-none p-0">{s.statusEvents.map((e, i) => (
            <li key={i} className="border-t py-2 text-sm first:border-t-0"><b>Version {e.version} {e.action === "DEACTIVATED" ? "deactivated" : "reactivated"}</b> by {e.actor}, {dtime(e.occurred_at)}<br /><span className="text-muted-foreground">{e.reason}</span></li>
          ))}</ul>
        </Section>
      )}
      <Section title="Your companies that use this supplier">
        {s.links.length === 0 ? <p className="m-0 text-sm text-muted-foreground">None of your companies use this supplier yet.</p> : <ul className="m-0 flex list-none flex-wrap gap-1 p-0">{s.links.map((l) => <li key={l.company_id}><Badge variant="outline">{l.company}{l.status === "ACTIVE" ? "" : ` (${l.status.toLowerCase()})`}</Badge></li>)}</ul>}
        {canEdit && linkable.length > 0 && (
          <Form action={linkSupplier} className="mt-3 flex flex-wrap items-end gap-2"><input type="hidden" name="supplier" value={s.id} />
            <label className="f">Use for company<select name="company">{linkable.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label><SubmitButton variant="outline" size="sm">Link</SubmitButton></Form>
        )}
      </Section>
      <Section title="Latest payments"><PaymentHistory lines={s.history} /></Section>
      {canEdit && (
        <Section title={canSetStatus ? "Correct name, TIN, phone or status" : "Correct name, TIN or phone"}>
          <Form action={updateSupplier} className="flex flex-col gap-3"><input type="hidden" name="id" value={s.id} /><NameField value={s.legal_name} /><TinField value={s.tin} /><PhoneField value={s.phone} />
            {canSetStatus && <><input type="hidden" name="status_shown" value="1" /><label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={s.is_active} />Active</label></>}
            <p className="m-0 text-sm text-muted-foreground">Name, TIN and status cannot change while this supplier has requests in progress. The phone can.</p><div><SubmitButton variant="outline">Save</SubmitButton></div></Form>
        </Section>
      )}
    </SidePanel>
  );
}

export default async function Suppliers({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams; const uid = await currentUserId(); const me = await requireMe();
  requireAccess(me, "/suppliers");
  const company = await companyScope(uid);
  const d = await withUser(uid, async (tx) => ({ suppliers: await supplierList(tx, company), mayChangeStatus: await canChangeSupplierStatus(tx), companies: await tx.q<Company>("SELECT id, legal_name AS name FROM company_directory() WHERE is_active"), banks: await tx.q<{ name: string; name_am: string | null }>("SELECT name, name_am FROM bank_names()"), registry: await bankOptions(tx) }));
  const canNameBanks = me.isAdmin || can(me, "payment_request:update");   // Accountants and administrators; the database checks again
  // Entering suppliers needs supplier:manage; verifying a supplier's bank details needs payment_request:verify (Finance Managers).
  const entering: Company[] = me.isAdmin ? d.companies : me.memberships.filter((m) => m.permissions.includes("supplier:manage")).map((m) => ({ id: m.company_id, name: m.company }));
  const canVerify = can(me, "payment_request:verify"), canEdit = can(me, "supplier:manage"), canSetStatus = canEdit && d.mayChangeStatus;
  const rows: DataRow[] = d.suppliers.map((s) => {
    const current = currentVersions(s.versions), off = s.versions.some((v) => v.is_current && !v.is_active);
    return {
      id: s.id, search: `${s.legal_name} ${s.tin ?? ""} ${s.phone ?? ""}`, filters: listFilters(s.is_active, s.versions), sort: { name: s.legal_name, tin: s.tin ?? "" },
      cells: {
        name: <><b>{s.legal_name}</b>{!s.is_active && <Badge variant="destructive" className="ml-2">Inactive</Badge>}</>, tin: s.tin ?? <span className="text-muted-foreground">None</span>, phone: s.phone ?? <span className="text-muted-foreground">None</span>, companies: s.links.length > 0 ? s.links.map((l) => l.company).join(", ") : "None",
        bank: <>{current.length ? current.map((v) => <span key={v.id} className="block">{v.kind === "BANK" ? <>{v.bank_name} <AccountNumber kind="supplier" id={v.id} last4={v.account_last4} state={v.number_state} /></> : detailLabel(v)}</span>) : <span className="text-muted-foreground">None (cash or cheque only)</span>}{off && <Badge variant="destructive" className="ml-2">Deactivated</Badge>}</>,
        open: <SupplierPanel s={s} userId={me.id} canVerify={canVerify} canEdit={canEdit} canSetStatus={canSetStatus} entering={entering} banks={d.registry} />,
      },
    };
  });
  return (
    <>
      <PageHeader title="Suppliers" description="One list for the whole group. A change of payment details counts at once and is told to the Finance Managers of every company that uses the supplier."
        action={canEdit || (canNameBanks && d.banks.length > 0) ? (
          <div className="flex flex-wrap items-center gap-2">
            {canNameBanks && d.banks.length > 0 && (<SidePanel title="Bank names in Amharic" description="One list for the whole group, used where a name is printed in Amharic. Every change is recorded." trigger={<Button variant="outline">Bank names in Amharic</Button>}>
          <ul className="m-0 mt-3 flex list-none flex-col gap-3 p-0">{d.banks.map((b) => (
            <li key={b.name}><Form action={setBankAmharicName} className="flex flex-wrap items-end gap-2"><input type="hidden" name="bank" value={b.name} /><label className="f">{b.name}<input name="name_am" required maxLength={120} lang="am" defaultValue={b.name_am ?? ""} /></label><SubmitButton variant="outline" size="sm">Save</SubmitButton></Form></li>))}</ul>
        </SidePanel>)}
            {canEdit && (<SidePanel title="Add a supplier" description="Payment details are optional. Transfers and Telebirr need them; cash and cheque need none." trigger={<Button>Add a supplier</Button>}>
            <Form action={addSupplier} className="mt-3 flex flex-col gap-3"><NameField /><TinField /><PhoneField />
              <label className="f">Use for company<select name="company">{entering.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label><div><SubmitButton>Add supplier</SubmitButton></div></Form>
          </SidePanel>)}
          </div>
        ) : undefined} />
      <PayeeTabs active="suppliers" suppliers people={canAccess(me, "/payees")} />
      <Flash sp={sp} />
      <div className="rounded-xl border bg-card p-4"><DataTable caption="Suppliers" columns={COLUMNS} rows={rows} filters={LIST_FILTERS} searchable searchPlaceholder="Name, TIN or phone" pageSize={25} emptyMessage="No suppliers yet." /></div>
    </>
  );
}
