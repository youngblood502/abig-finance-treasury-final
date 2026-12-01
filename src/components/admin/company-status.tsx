import { activateCompany, deactivateCompany, reactivateCompany } from "@/app/admin-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { companyStatus, type AdminCompany } from "@/lib/admin";
import { dtime } from "@/lib/format";

const LABEL = { ACTIVE: ["Active", "default"], SETUP_REQUIRED: ["Setup required", "warning"], INACTIVE: ["Inactive", "destructive"] } as const;

export function CompanyStatusBadge({ c }: { c: AdminCompany }) {
  const [label, variant] = LABEL[companyStatus(c)];
  return <Badge variant={variant}>{label}</Badge>;
}

/** A company's status and what can be done about it: finish its setup and activate it, deactivate it, or reactivate it. The database decides every one of them again. */
export function CompanyPanelBody({ c }: { c: AdminCompany }) {
  const status = companyStatus(c), fields = { id: c.id, version: String(c.activation_version) };   // the status this page shows
  return (
    <section className="mt-4 border-t pt-3"><h3 className="m-0 mb-2 text-base">Status</h3>
      <p className="m-0 mb-2"><CompanyStatusBadge c={c} />{c.activated_at && <span className="ml-2 text-sm text-muted-foreground">Activated {dtime(c.activated_at)}{c.activated_by_name ? ` by ${c.activated_by_name}` : ""}.</span>}</p>
      {status !== "ACTIVE" && (c.missing.length > 0 ? (
        <>
          <p className="m-0 mb-1 text-sm">{status === "SETUP_REQUIRED" ? "It cannot create payment requests until it is activated. Still missing:" : "It cannot be reactivated until its setup is complete again. Missing:"}</p>
          <ul className="m-0 pl-5 text-sm">{c.missing.map((m) => <li key={m.code}>{m.message}</li>)}</ul>
        </>
      ) : status === "SETUP_REQUIRED" ? (
        <>
          <p className="m-0 mb-2 text-sm">Its setup is complete.</p>
          <ConfirmDialog title={`Activate ${c.legal_name}?`} description="The setup is checked again first. Once active, it can create payment requests." confirmLabel="Activate" cancelLabel="Not yet" action={activateCompany} fields={fields} trigger={<Button size="sm">Activate</Button>} />
        </>
      ) : (
        <ConfirmDialog title={`Reactivate ${c.legal_name}?`} description="The setup is checked again first. It can be used again, and its scheduled requests go on by the normal rules." confirmLabel="Reactivate" cancelLabel="Keep it inactive" action={reactivateCompany} fields={fields} trigger={<Button variant="outline" size="sm">Reactivate</Button>} />
      ))}
      {status === "INACTIVE" && <p className="m-0 mt-2 text-xs text-muted-foreground">While it is deactivated it cannot create or submit payment requests, and its scheduled requests are held. People and roles can be added and corrected; that does not reactivate it.</p>}
      {status === "ACTIVE" && <ConfirmDialog title={`Deactivate ${c.legal_name}?`} description="It is marked inactive. Its requests, payments, accounts, reconciliations and audit history are kept and stay readable. Its scheduled requests stay scheduled and are held until it is reactivated. This is refused while it has requests waiting for approval, authenticated payments not yet paid, or a reconciliation in progress on an account it owns." confirmLabel="Deactivate" cancelLabel="Keep it active" destructive action={deactivateCompany} fields={fields} trigger={<Button variant="outline" size="sm">Deactivate</Button>} />}
    </section>
  );
}
