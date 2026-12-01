import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable, type DataColumn, type DataRow } from "@/components/ui/data-table";
import { StatusBadge } from "@/components/ui/status-badge";
import { Timeline } from "@/components/ui/timeline";
import { DemoControls } from "./demo-controls";
import { PageHeader } from "@/components/ui/page-header";
import { StatGrid, StatTile } from "@/components/ui/stat-tile";
import { StatusTracker } from "@/components/ui/status-tracker";
import { etb, PAYMENT_METHODS } from "@/lib/format";
import { requireAccess } from "@/lib/rbac";
import { requireMe } from "@/lib/session";
import { DemoConfirm } from "./demo-confirm";
import { Plus, Users } from "lucide-react";
import { TabLinks } from "@/components/layout/tab-links";
import { Alert } from "@/components/ui/alert";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { DescriptionItem, DescriptionList } from "@/components/ui/description-list";
import { EmptyState } from "@/components/ui/empty-state";
import { Checkbox, FormErrorSummary, FormField, Input, RadioGroup, Select, Textarea } from "@/components/ui/field";

// Made-up examples: this page reads nothing from the database.
const PAYMENTS = [
  { no: "EX-0001", company: "Example Trading PLC", payee: "Sample Packaging", method: "TRANSFER", amount: 400000, state: "Paid" },
  { no: "EX-0002", company: "Example Trading PLC", payee: "Sample Chemicals", method: "CHEQUE", amount: 200000, state: "Authenticated" },
  { no: "EX-0003", company: "Demo Foods SC", payee: "Abebech Example", method: "TELEBIRR", amount: 12500.5, state: "Verified" },
  { no: "EX-0004", company: "Demo Foods SC", payee: "Sample Hardware", method: "CASH", amount: 8200, state: "Reserved" },
  { no: "EX-0005", company: "Example Trading PLC", payee: "Sample Logistics", method: "TRANSFER", amount: 96000, state: "Draft" },
  { no: "EX-0006", company: "Demo Foods SC", payee: "Sample Packaging", method: "TRANSFER", amount: 54000, state: "Reserved" },
];
const COLUMNS: DataColumn[] = [
  { key: "no", header: "Payment", sortable: true, primary: true }, { key: "company", header: "Company", sortable: true }, { key: "payee", header: "Payee", sortable: true },
  { key: "method", header: "Method" }, { key: "amount", header: "Amount", align: "right", sortable: true }, { key: "state", header: "Status", sortable: true },
];
const ROWS: DataRow[] = PAYMENTS.map((p) => ({
  id: p.no, search: `${p.no} ${p.company} ${p.payee}`, filters: { method: p.method, company: p.company }, sort: { no: p.no, company: p.company, payee: p.payee, amount: p.amount, state: p.state },
  cells: { no: p.no, company: p.company, payee: p.payee, method: PAYMENT_METHODS[p.method], amount: etb(p.amount), state: <Badge variant={p.state === "Paid" ? "secondary" : "outline"}>{p.state}</Badge> },
}));
const SWATCHES = ["background", "card", "field", "primary", "accent", "muted", "info", "success", "warning", "destructive", "buffer", "border", "input", "brand"];

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => <section className="mb-6"><h2 className="mt-0 mb-2 text-base font-semibold">{title}</h2><div className="rounded-xl border bg-card p-4">{children}</div></section>;

export default async function Gallery() {
  requireAccess(await requireMe(), "/gallery");
  return (
    <>
      <Breadcrumbs items={[{ label: "Dashboard", href: "/" }, { label: "Component gallery" }]} />
      <PageHeader title="Component gallery" description="The shared components, with made-up data. Use the account menu for dark mode, and a narrow window for the phone layout." />

      <Section title="Breadcrumbs">
        <Breadcrumbs items={[{ label: "Payment requests", href: "/gallery" }, { label: "EX-0001" }]} />
        <Breadcrumbs items={[{ label: "Weekly treasury", href: "/gallery" }, { label: "Example current", href: "/gallery" }, { label: "Week of 2 Nov 2026" }]} className="mb-0" />
      </Section>

      <Section title="Tabs">
        <TabLinks label="Example tabs" active="one" tabs={[{ key: "one", href: "/gallery", title: "People and access" }, { key: "two", href: "/gallery", title: "Companies" }, { key: "three", href: "/gallery", title: "Roles and permissions" }, { key: "four", href: "/gallery", title: "Activity" }, { key: "five", href: "/gallery", title: "Tax" }, { key: "six", href: "/gallery", title: "Email" }, { key: "seven", href: "/gallery", title: "System" }]} className="mb-0" />
      </Section>

      <Section title="Alerts">
        <div className="flex flex-col gap-3">
          <Alert variant="success" title="Request saved">EX-0001 was submitted and its funds are reserved.</Alert>
          <Alert variant="info" title="Scheduled for 4 Dec 2026">It is submitted for verification automatically on that date. Nothing is reserved now.</Alert>
          <Alert variant="warning" title="The amount is an estimate" actions={<Button size="sm">Confirm the amount</Button>}>Check it, correct it if needed, then confirm it.</Alert>
          <Alert variant="danger" title="The payment details were deactivated">It cannot be approved like this. Choose the payee&apos;s current details.</Alert>
          <Alert variant="neutral" role="note">Guidance that is not announced when the page opens.</Alert>
        </div>
      </Section>

      <Section title="Older notices (screens not yet rebuilt)">
        <div className="note" role="note">A plain notice: now drawn as a warning, so it no longer looks like body text.</div>
        <div className="note bad" role="note">A problem notice.</div>
        <div className="note ok mb-0" role="note">A success notice.</div>
      </Section>

      <Section title="Empty states">
        <div className="grid gap-3 md:grid-cols-2">
          <EmptyState title="No payment requests yet" description="Requests your companies create appear here." action={<Button size="sm"><Plus />New request</Button>} />
          <EmptyState icon={Users} title="No individuals yet" description="Without permission to add one, no button is shown." />
        </div>
      </Section>

      <Section title="Description lists">
        <DescriptionList columns={3}>
          <DescriptionItem label="Total"><b>{etb(400000)}</b></DescriptionItem>
          <DescriptionItem label="Payment method">Bank transfer</DescriptionItem>
          <DescriptionItem label="Debit account">Example current · ••••1234</DescriptionItem>
          <DescriptionItem label="Priority">normal</DescriptionItem>
          <DescriptionItem label="Invoice">INV-77, 2 Nov 2026</DescriptionItem>
          <DescriptionItem label="Notes">A long note wraps inside its column instead of widening the page.</DescriptionItem>
        </DescriptionList>
        <div className="mt-4 max-w-sm rounded-md border p-3">
          <DescriptionList layout="inline">
            <DescriptionItem label="Amount"><b>{etb(12500.5)}</b></DescriptionItem>
            <DescriptionItem label="Method">Telebirr</DescriptionItem>
            <DescriptionItem label="Entered by">Example Accountant</DescriptionItem>
          </DescriptionList>
        </div>
      </Section>

      <Section title="Form primitives">
        <div className="flex flex-col gap-4">
          <FormErrorSummary errors={["Enter the payee's name.", "Choose an account to pay from."]} />
          <div className="grid gap-4 md:grid-cols-2">
            <FormField label="Payee name" required error="Enter the payee's name."><Input name="demo_name" /></FormField>
            <FormField label="Invoice reference" optional hint="As printed on the invoice."><Input name="demo_invoice" placeholder="INV-0001" /></FormField>
            <FormField label="Pay from" required><Select name="demo_account" defaultValue=""><option value="" disabled>Choose an account</option><option value="a">Example current · ••••1234</option></Select></FormField>
            <FormField label="Invoice date" optional><Input name="demo_date" type="date" /></FormField>
            <FormField label="Notes" optional className="md:col-span-2"><Textarea name="demo_notes" rows={2} /></FormField>
            <RadioGroup legend="Payee" name="demo_mode" defaultValue="registered" options={[{ value: "registered", label: "Registered supplier or individual" }, { value: "one_time", label: "One-time payee" }]} />
            <Checkbox name="demo_check" label="Check the mail server's certificate" hint="Recommended." defaultChecked />
            <FormField label="Disabled" hint="Shown but not editable."><Input name="demo_disabled" disabled defaultValue="Locked value" /></FormField>
          </div>
        </div>
      </Section>

      <Section title="Page header">
        <PageHeader title="Example screen" description="One line about what this screen is for." action={<Button>Main action</Button>} />
      </Section>

      <Section title="Stat tiles">
        <StatGrid>
          <StatTile label="Current balance" value={etb(1500000)} />
          <StatTile label="With a note" value={etb(400000)} hint="Two payments" />
          <StatTile label="Opens a list" value={12} href="/gallery" />
          <StatTile label="Needs attention" value={3} tone="warning" />
          <StatTile label="Urgent" value={1} tone="destructive" />
        </StatGrid>
      </Section>

      <Section title="Colours">
        <div className="flex flex-wrap gap-3">{SWATCHES.map((s) => <div key={s} className="text-xs text-muted-foreground"><div className="mb-1 h-10 w-20 rounded-md border" style={{ background: `var(--${s})` }} />{s}</div>)}</div>
      </Section>

      <Section title="Buttons">
        <div className="mb-3 flex flex-wrap gap-2"><Button>Primary</Button><Button variant="secondary">Secondary</Button><Button variant="outline">Outline</Button><Button variant="ghost">Ghost</Button><Button variant="link">Link</Button><Button variant="destructive">Destructive</Button><Button disabled>Disabled</Button></div>
        <div className="flex flex-wrap items-center gap-2"><Button size="sm">Small</Button><Button>Default</Button><Button size="lg">Large</Button></div>
      </Section>

      <Section title="Badges">
        <div className="flex flex-wrap gap-2"><Badge>Default</Badge><Badge variant="secondary">Secondary</Badge><Badge variant="warning">Warning</Badge><Badge variant="destructive">Destructive</Badge><Badge variant="outline">Outline</Badge></div>
      </Section>

      <Section title="Status badges">
        <div className="flex flex-wrap gap-2">{["DRAFT", "SCHEDULED", "RESERVED", "VERIFIED", "AUTHENTICATED", "PAID", "REJECTED", "CANCELLED"].map((s) => <StatusBadge key={s} state={s} />)}</div>
      </Section>

      <Section title="Form controls"><DemoControls /></Section>

      <Section title="Timeline">
        <Timeline entries={[
          { key: "1", when: new Date("2026-11-02T06:00:00Z"), who: "Example Accountant", role: "accountant", title: "Submitted", detail: null, reason: null, tone: "default" },
          { key: "2", when: new Date("2026-11-02T08:00:00Z"), who: "Example Manager", role: "finance manager", title: "Total changed", detail: "ETB 1,000.00 to ETB 900.00", reason: "Matches the corrected invoice", tone: "warning" },
          { key: "3", when: new Date("2026-11-02T09:00:00Z"), who: "Example Owner", role: "owner", title: "Rejected", detail: null, reason: "Delivery not confirmed", tone: "destructive" },
        ]} />
      </Section>

      <Section title="Data table">
        <DataTable caption="Example payments" columns={COLUMNS} rows={ROWS} searchable pageSize={4}
          filters={[{ key: "method", label: "Method", options: Object.entries(PAYMENT_METHODS).map(([value, label]) => ({ value, label })) }]}
          totals={{ no: "Total", amount: etb(PAYMENTS.reduce((s, p) => s + p.amount, 0)) }} />
      </Section>

      <Section title="Data table with nothing to show">
        <DataTable caption="No payments" columns={COLUMNS} rows={[]} emptyMessage="No payments yet." />
      </Section>

      <Section title="Status tracker">
        <div className="flex flex-col gap-5">
          {["DRAFT", "SCHEDULED", "RESERVED", "VERIFIED", "AUTHENTICATED", "PAID", "REJECTED", "CANCELLED"].map((s) => <div key={s}><div className="mb-1 text-xs font-semibold text-muted-foreground">{s}</div><StatusTracker state={s} /></div>)}
        </div>
      </Section>

      <Section title="Confirmation dialog"><DemoConfirm /></Section>

    </>
  );
}
