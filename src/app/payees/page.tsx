import { updatePerson } from "../actions";
import { AccountNumber } from "@/components/ui/reveal-number";
import { Flash } from "@/components";
import { MethodList, PaymentHistory, PayeeTabs, Section, VersionList } from "@/components/payees/payee-parts";
import { AddPersonForm, PersonDetailForm } from "@/components/payees/person-forms";
import { BankAccounts } from "@/components/payees/bank-accounts";
import { bankOptions, type BankOption } from "@/lib/bank-accounts";
import { dtime } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable, type DataColumn, type DataRow } from "@/components/ui/data-table";
import { PageHeader } from "@/components/ui/page-header";
import { SidePanel } from "@/components/ui/side-panel";
import { SubmitButton } from "@/components/ui/submit-button";
import { companyScope } from "@/lib/company-scope";
import { withUser } from "@/lib/db";
import { detailLabel } from "@/lib/destinations";
import { PAYMENT_METHODS } from "@/lib/format";
import { LIST_FILTERS, listFilters, personList, readyMethods, type PersonRow } from "@/lib/payee-screens";
import { maskId } from "@/lib/payees";
import { canAccess, requireAccess } from "@/lib/rbac";
import { currentUserId, hasPermission, requireMe } from "@/lib/session";
import { Form } from "@/components/ui/form";

const COLUMNS: DataColumn[] = [{ key: "name", header: "Person", primary: true, sortable: true }, { key: "company", header: "Company", sortable: true }, { key: "phone", header: "Phone" }, { key: "ready", header: "Can be paid by" }, { key: "open", header: "" }];
const Line = ({ label, value }: { label: string; value: React.ReactNode }) => <div className="flex justify-between gap-3 py-0.5 text-sm"><dt className="text-muted-foreground">{label}</dt><dd className="m-0 text-right">{value}</dd></div>;

function PersonPanel({ p, userId, canManage, canVerify, banks }: { p: PersonRow; userId: string; canManage: boolean; canVerify: boolean; banks: BankOption[] }) {
  return (
    <SidePanel wide title={p.full_name} description={p.company} badges={!p.is_active ? <Badge variant="destructive">Inactive</Badge> : undefined} trigger={<Button variant="outline" size="sm">Details</Button>}>
      <dl className="m-0 rounded-lg border bg-muted/40 px-3 py-2">
        <Line label="Phone" value={p.phone ?? "None"} /><Line label="ID number" value={maskId(p.id_last4)} /><Line label="Usually paid by" value={PAYMENT_METHODS[p.preferred_method]} /><Line label="Can be paid by" value={<MethodList methods={readyMethods(p.versions)} />} />
      </dl>
      <Section title="Bank accounts">
        <BankAccounts type="PERSON" payee={p.id} accounts={p.accounts} banks={banks} userId={userId} canManage={canManage} canVerify={canVerify} />
      </Section>
      {p.statusEvents.length > 0 && (
        <Section title="Bank account status history">
          <ul className="m-0 list-none p-0">{p.statusEvents.map((e, i) => (
            <li key={i} className="border-t py-2 text-sm first:border-t-0"><b>Version {e.version} {e.action === "DEACTIVATED" ? "deactivated" : "reactivated"}</b> by {e.actor}, {dtime(e.occurred_at)}<br /><span className="text-muted-foreground">{e.reason}</span></li>
          ))}</ul>
        </Section>
      )}
      <Section title="Bank and Telebirr details">
        <p className="m-0 mb-2 text-sm text-muted-foreground">Telebirr details, and every version of all payment details. Bank accounts are added and changed above.</p>
        <VersionList userId={userId} versions={p.versions.map((v) => ({ ...v, label: detailLabel(v), branch: [v.branch_name_en, v.branch_name_am].filter(Boolean).join(" · ") || null, display: v.kind === "BANK" ? <>{v.bank_name} <AccountNumber kind="person" id={v.id} last4={v.account_last4} state={v.number_state} /></> : undefined }))} />
        {canManage && <div className="mt-3"><PersonDetailForm person={p.id} /></div>}
      </Section>
      <Section title="Latest payments"><PaymentHistory lines={p.history} /></Section>
      {canManage && (
        <Section title="Correct name, phone, ID number or status">
          <Form action={updatePerson} className="flex flex-col gap-3"><input type="hidden" name="id" value={p.id} /><input type="hidden" name="company" value={p.company_id} />
            <label className="f">Full name<input name="name" defaultValue={p.full_name} required /></label><label className="f">Phone (optional)<input name="phone" type="tel" defaultValue={p.phone ?? ""} placeholder="0911 234 567" /></label>
            <label className="f">New ID number (leave empty to keep it)<input name="id_number" autoComplete="off" /></label>
            <label className="f">Usually paid by<select name="preferred" defaultValue={p.preferred_method}>{Object.entries(PAYMENT_METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={p.is_active} />Active</label>
            <p className="m-0 text-sm text-muted-foreground">Name, phone, ID and status cannot change while this person has requests in progress.</p><div><SubmitButton variant="outline">Save</SubmitButton></div></Form>
        </Section>
      )}
    </SidePanel>
  );
}

export default async function Payees({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams; const uid = await currentUserId(); const me = await requireMe();
  requireAccess(me, "/payees");
  const company = await companyScope(uid);
  const { people, banks } = await withUser(uid, async (tx) => ({ people: await personList(tx, company), banks: await bankOptions(tx) }));
  const entering = me.memberships.filter((m) => m.permissions.includes("payee:manage")).map((m) => ({ id: m.company_id, name: m.company }));
  const rows: DataRow[] = people.map((p) => ({
    id: p.id, search: `${p.full_name} ${p.phone ?? ""} ${p.company}`, filters: listFilters(p.is_active, p.versions), sort: { name: p.full_name, company: p.company },
    cells: {
      name: <><b>{p.full_name}</b>{!p.is_active && <Badge variant="destructive" className="ml-2">Inactive</Badge>}<span className="block text-xs text-muted-foreground">ID {maskId(p.id_last4)}</span></>, company: p.company, phone: p.phone ?? <span className="text-muted-foreground">None</span>,
      ready: <><MethodList methods={readyMethods(p.versions)} /></>,
      open: <PersonPanel p={p} userId={me.id} canManage={hasPermission(me, "payee:manage", p.company_id)} canVerify={hasPermission(me, "payment_request:verify", p.company_id)} banks={banks} />,
    },
  }));
  return (
    <>
      <PageHeader title="Individuals" description="Individuals a company pays, including one-time payees. They need no supplier registration. ID numbers are encrypted and masked here. A change of how someone is paid counts at once, and is recorded."
        action={entering.length > 0 ? <SidePanel title="Add a person" description="For a one-off payment or a regular one." trigger={<Button>Add a person</Button>}><div className="mt-3"><AddPersonForm companies={entering} /></div></SidePanel> : undefined} />
      <PayeeTabs active="people" suppliers={canAccess(me, "/suppliers")} people />
      <Flash sp={sp} />
      <div className="rounded-xl border bg-card p-4"><DataTable caption="Individuals" columns={COLUMNS} rows={rows} filters={LIST_FILTERS} searchable searchPlaceholder="Name, phone or company" pageSize={25} emptyMessage="No individuals yet." /></div>
    </>
  );
}
