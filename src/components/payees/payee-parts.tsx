import Link from "next/link";
import { TabLinks } from "@/components/layout/tab-links";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { StatusBadge } from "@/components/ui/status-badge";
import { dtime, etb, PAYMENT_METHODS } from "@/lib/format";
import { VERSION_STATUS, type PaymentLine } from "@/lib/payee-screens";

/**
 * Vendors: suppliers and individuals are two lists of one thing, each on its own page (/suppliers, /payees) with its own permission.
 * Each tab appears only for those who may open it; the pages check access again.
 */
export function PayeeTabs({ active, suppliers, people }: { active: "suppliers" | "people"; suppliers: boolean; people: boolean }) {
  const tabs = [...(suppliers ? [{ key: "suppliers", href: "/suppliers", title: "Suppliers" }] : []), ...(people ? [{ key: "people", href: "/payees", title: "Individuals" }] : [])];
  return <TabLinks label="Vendors" active={active} tabs={tabs} />;
}

/** One part of a record panel, under a clear heading. Sections are separated by a line. */
export const Section = ({ title, children }: { title: string; children: React.ReactNode }) => <section className="border-t pt-4"><h3 className="m-0 mb-3 text-base font-semibold">{title}</h3>{children}</section>;

/** label is plain text for dialogs; display, when given, is what the list shows instead (for example the account number with its eye button). */
export interface VersionItem { id: string; version: number; label: string; display?: React.ReactNode; status: string | null; is_current: boolean; shared?: boolean | null; branch?: string | null; created_by: string; entered_by?: string | null; created_at?: Date; rejection_reason: string | null; is_active?: boolean; deactivation_reason?: string | null; /** Bank account versions: deactivated and reactivated as a whole account, under Bank accounts. */ noActivation?: boolean }
/** Deactivating and reactivating a version (supplier bank details). Deactivating: whoever manages the supplier or verifies; reactivating: verifiers only. */
export interface VersionActivation { canDeactivate: boolean; canReactivate: boolean; deactivate: (f: FormData) => Promise<unknown>; reactivate: (f: FormData) => Promise<unknown> }
/**
 * Every version of a payee's payment details. One of each kind is current; entering new ones makes them current and keeps these. What a version's verification was before
 * 25 November 2026 stays visible, and decides nothing.
 */
export function VersionList({ versions, userId, activation }: { versions: VersionItem[]; userId: string; activation?: VersionActivation }) {
  if (versions.length === 0) return <p className="m-0 text-sm text-muted-foreground">No payment details yet.</p>;
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {versions.map((v) => (
        <li key={v.id} className="rounded-md border bg-background p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2"><span><b>Version {v.version}</b> {v.display ?? v.label}</span>
            <span className="flex flex-wrap gap-1">{v.is_current ? <Badge>Current</Badge> : <Badge variant="outline">Earlier</Badge>}{v.status && <Badge variant={v.status === "REJECTED" ? "destructive" : v.status === "PENDING" ? "warning" : "outline"}>{VERSION_STATUS[v.status] ?? v.status}</Badge>}{v.is_active === false && <Badge variant="destructive">Deactivated</Badge>}</span></div>
          {v.branch && <p className="m-0 mt-1 text-muted-foreground">Branch: {v.branch}</p>}
          {v.created_at && <p className="m-0 mt-1 text-muted-foreground">Entered by {v.entered_by ?? "someone at another company"}, {dtime(v.created_at)}</p>}
          {v.shared && v.is_current && <Alert variant="warning" role="note" className="mt-2">This number is already recorded for another payee or account.</Alert>}
          {v.rejection_reason && <p className="m-0 mt-1 text-muted-foreground">Rejected: {v.rejection_reason}</p>}
          {v.is_active === false && <p className="m-0 mt-1 text-muted-foreground">Deactivated: {v.deactivation_reason}. No new payment can use these details; requests that already name them keep them and need active details before they are paid.</p>}
          {activation && !v.noActivation && (v.is_current || (v.status !== "REJECTED" && v.status !== "SUPERSEDED")) && v.is_active !== false && activation.canDeactivate && (
            <div className="mt-2"><ConfirmDialog title={`Deactivate version ${v.version}?`} description={`${v.label}. No new payment can use these details. Requests that already name them are not changed, cancelled or rejected; they cannot go on to payment until active details are chosen.`} confirmLabel="Deactivate" cancelLabel="Keep them" destructive action={activation.deactivate} fields={{ id: v.id }} trigger={<Button size="sm" variant="outline">Deactivate</Button>}>
              <label className="f">Reason (required)<textarea name="reason" rows={2} required minLength={3} /></label>
            </ConfirmDialog></div>
          )}
          {activation && !v.noActivation && v.is_active === false && v.is_current && activation.canReactivate && v.created_by !== userId && (
            <div className="mt-2"><ConfirmDialog title={`Reactivate version ${v.version}?`} description={`${v.label}. Payments can use them again.`} confirmLabel="Reactivate" cancelLabel="Leave inactive" action={activation.reactivate} fields={{ id: v.id }} trigger={<Button size="sm" variant="outline">Reactivate</Button>}>
              <label className="f">Why can they be used again? (required)<textarea name="note" rows={2} required minLength={3} /></label>
            </ConfirmDialog></div>
          )}
        </li>
      ))}
    </ul>
  );
}

/** The latest payments to a payee, from the person's own companies only. */
export function PaymentHistory({ lines }: { lines: PaymentLine[] }) {
  if (lines.length === 0) return <p className="m-0 text-sm text-muted-foreground">No payments from your companies.</p>;
  return (
    <>
      <ul className="m-0 list-none p-0">
        {lines.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-2 text-sm first:border-t-0">
            <span><Link href={`/requests/${p.id}`}>{p.request_no}</Link> <span className="text-muted-foreground">{p.company}, {dtime(p.created_at)}</span></span>
            <span className="flex items-center gap-2"><span className="tabular-nums">{etb(p.total_amount)}</span><StatusBadge state={p.workflow_state} /></span>
          </li>
        ))}
      </ul>
      {lines.length >= 10 && <p className="m-0 mt-2 text-xs text-muted-foreground">The latest 10 payments.</p>}
    </>
  );
}

export const MethodList = ({ methods }: { methods: string[] }) => <>{methods.map((m) => PAYMENT_METHODS[m]).join(", ")}</>;
