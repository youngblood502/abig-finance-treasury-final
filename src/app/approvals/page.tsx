import Link from "next/link";
import { Flash } from "@/components";
import { DetailStatus } from "@/components/payees/detail-status";
import { ReviewActions } from "@/components/requests/review-actions";
import { decideCredit } from "@/app/actions";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { DataTable, type DataColumn, type DataRow } from "@/components/ui/data-table";
import { PageHeader } from "@/components/ui/page-header";
import { SidePanel } from "@/components/ui/side-panel";
import { companyScope } from "@/lib/company-scope";
import { withUser } from "@/lib/db";
import { DESTINATION_WARNING } from "@/lib/destinations";
import { ageSince, dstr, dtime, etb, PAYMENT_METHODS } from "@/lib/format";
import { requireAccess } from "@/lib/rbac";
import { AGE_OPTIONS, ageBucket, reviewQueue, type ReviewRow } from "@/lib/requests";
import { currentUserId, hasPermission, requireMe } from "@/lib/session";
import { APPROVAL_STAGES, type ApprovalStage } from "@/lib/workflow";

const COLUMNS: DataColumn[] = [
  { key: "no", header: "Request", primary: true, sortable: true }, { key: "company", header: "Company", sortable: true }, { key: "payee", header: "Payee", sortable: true },
  { key: "amount", header: "Amount", align: "right", sortable: true }, { key: "waiting", header: "Waiting", sortable: true }, { key: "review", header: "Review" },
];
const CREDIT_COLUMNS: DataColumn[] = [
  { key: "no", header: "Request", primary: true, sortable: true }, { key: "company", header: "Company" }, { key: "kind", header: "Asked for" }, { key: "amount", header: "Amount", align: "right" },
  { key: "who", header: "Asked by, and why" }, { key: "waiting", header: "Waiting", sortable: true }, { key: "decide", header: "Decide" },
];
interface PendingCredit { id: string; request_id: string; request_no: string; company_id: string; company_name: string; kind: string; amount: string; credit_date: string | null; reference: string | null; reason: string; requested_by_name: string; requested_at: Date }
const Fact = ({ label, children }: { label: string; children: React.ReactNode }) => <div className="flex justify-between gap-3 py-0.5 text-sm"><dt className="text-muted-foreground">{label}</dt><dd className="m-0 text-right">{children}</dd></div>;

/** Everything needed to decide, beside the queue. */
function ReviewPanel({ r, stage }: { r: ReviewRow; stage: ApprovalStage }) {
  return (
    <SidePanel title={`${r.request_no}: ${r.payee ?? "No payee"}`} description={r.company} trigger={<Button size="sm">Review</Button>}>
      <dl className="m-0 rounded-md border bg-card p-3">
        <Fact label="Amount"><b>{etb(r.total_amount)}</b></Fact>
        <Fact label="Payee">{r.payee ?? "No payee"}{r.payee_type === "ONE_TIME" && <Badge variant="outline" className="ml-2">One-time payee</Badge>}</Fact>
        <Fact label="Method">{PAYMENT_METHODS[r.method]}</Fact>
        <Fact label="Pays to">{r.pays_to ?? (r.method === "CASH" || r.method === "CHEQUE" ? "Not needed for this method" : "Not set")} <DetailStatus status={r.detail_status} /></Fact>
        <Fact label="Debit account">{r.account_label ?? "Not chosen"}</Fact>
        <Fact label="First due">{dstr(r.due)}</Fact>
        <Fact label="Entered by">{r.creator ?? "Someone at the company"}</Fact>
        {r.verifier && <Fact label="Verified by">{r.verifier}{r.verified_at ? `, ${dtime(r.verified_at)}` : ""}</Fact>}
        <Fact label="Document">{r.document ? <a href={`/api/attachments/${r.document}`}>{r.document_name}</a> : <Badge variant="warning">No document</Badge>}</Fact>
      </dl>
      {DESTINATION_WARNING[r.destination_state ?? ""] && <div role="alert" className="note bad mt-2"><b>{DESTINATION_WARNING[r.destination_state!]}.</b> It cannot be approved like this. <Link href={`/requests/${r.request_id}`}>Open the request</Link> to see what can be done.</div>}
      {r.supplier_changed_at && <div role="alert" className="note mt-2">{["PENDING", "REJECTED"].includes(r.detail_status ?? "") ? "This request pays to details that nobody accepted in the earlier application." : `This supplier's payment details changed on ${dtime(r.supplier_changed_at)}, after the last payment to it.`} Check where this one goes.</div>}
      <ReviewActions stage={stage} back="approvals" target={{ id: r.request_id, requestNo: r.request_no, version: r.request_version, amount: r.total_amount, current: r.current_balance, reserved: r.reserved_balance }} />
      <p className="m-0 text-sm"><Link href={`/requests/${r.request_id}`}>Open the full request</Link> to see its history or adjust it.</p>
    </SidePanel>
  );
}

export default async function Approvals({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams; const me = await requireMe();
  requireAccess(me, "/approvals");
  // The database decides what is waiting: Finance Managers get reserved requests, Owners get verified ones, never their own and never one they handled at the other stage.
  const uid = await currentUserId(), company = await companyScope(uid), now = new Date();
  const [queue, credits] = await withUser(uid, async (tx) => [await reviewQueue(tx, company),
    await tx.q<PendingCredit>("SELECT * FROM app_pending_credit_requests() WHERE $1::uuid IS NULL OR company_id = $1", [company])] as const);
  const stages = (Object.keys(APPROVAL_STAGES) as ApprovalStage[]).filter((s) => hasPermission(me, APPROVAL_STAGES[s].permission));
  const rowsFor = (stage: ApprovalStage): DataRow[] => queue.filter((r) => r.stage === stage).map((r) => ({
    id: r.request_id, search: `${r.request_no} ${r.company} ${r.payee ?? ""}`, filters: { age: ageBucket(r.waiting_since, now) },
    sort: { no: r.request_no, company: r.company, payee: r.payee ?? "", amount: Number(r.total_amount), waiting: r.waiting_since.getTime() },
    cells: {
      no: <Link href={`/requests/${r.request_id}`}>{r.request_no}</Link>, company: r.company,
      payee: <>{r.payee}{r.payee_type === "ONE_TIME" && <Badge variant="outline" className="ml-2">One-time</Badge>}{!r.document && <Badge variant="warning" className="ml-2">No document</Badge>}{DESTINATION_WARNING[r.destination_state ?? ""] && <Badge variant="destructive" className="ml-2">Payment details</Badge>}{["PENDING", "REJECTED"].includes(r.detail_status ?? "") && <span className="ml-2"><DetailStatus status={r.detail_status} /></span>}</>,
      amount: etb(r.total_amount), waiting: ageSince(r.waiting_since, now), review: <ReviewPanel r={r} stage={stage} />,
    },
  }));
  return (
    <>
      <PageHeader title="Approvals" description="Requests waiting for you. Review each one before you act." />
      <Flash sp={sp} />
      {credits.length > 0 && (
        <section className="mb-6 rounded-xl border bg-card p-4" aria-labelledby="credit-requests">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <h2 id="credit-requests" className="m-0 text-base font-semibold">Reversal and returned-funds requests</h2>
            <span className="rounded-full bg-muted px-2 text-xs font-semibold leading-5 text-muted-foreground">{credits.length} waiting</span>
            <span className="text-sm text-muted-foreground">(asked by an Accountant; nothing moves until you approve)</span>
          </div>
          <DataTable caption="Reversal and returned-funds requests" columns={CREDIT_COLUMNS} rows={credits.map((q) => ({ id: q.id, sort: { no: q.request_no, waiting: new Date(q.requested_at).getTime() },
            cells: { no: <Link href={`/requests/${q.request_id}`}>{q.request_no}</Link>, company: q.company_name, kind: q.kind === "DEBIT_REVERSAL" ? "Debit reversal" : <>Returned funds<span className="block text-xs text-muted-foreground">{q.credit_date} · {q.reference}</span></>,
              amount: etb(q.amount), who: <>{q.requested_by_name}<span className="block text-xs text-muted-foreground">{q.reason}</span></>, waiting: ageSince(new Date(q.requested_at), now),
              decide: <div className="flex flex-wrap gap-2">
                <ConfirmDialog title={`Approve ${q.requested_by_name}'s request on ${q.request_no}?`} confirmLabel="Approve" action={decideCredit} fields={{ id: q.request_id, credit: q.id, decision: "approve", back: "approvals" }}
                  description={q.kind === "DEBIT_REVERSAL" ? "The debit is reversed now and the request closes as Debit reversed. Every check is made again first." : "The returned funds are recorded now; the payment stays Paid. Every check is made again first."}
                  effect={[{ label: "Amount", value: etb(q.amount) }]} trigger={<Button size="sm">Approve</Button>}>
                  <label className="f">Note (optional)<textarea name="reason" maxLength={1000} rows={2} /></label>
                </ConfirmDialog>
                <ConfirmDialog title={`Reject ${q.requested_by_name}'s request on ${q.request_no}?`} confirmLabel="Reject request" destructive action={decideCredit} fields={{ id: q.request_id, credit: q.id, decision: "reject", back: "approvals" }}
                  description="Nothing is credited. The requester is told, with your reason." trigger={<Button size="sm" variant="destructive">Reject</Button>}>
                  <label className="f">Why it is rejected<textarea name="reason" rows={3} required minLength={3} maxLength={1000} /></label>
                </ConfirmDialog>
              </div> } }))} emptyMessage="Nothing is waiting for you." />
        </section>
      )}
      {stages.length === 0 && <div className="rounded-xl border bg-card p-4"><EmptyState title="No approval step for your role" description="Approvals are done by Finance Managers (verification) and Owners (authentication). Your role has no approval step." /></div>}
      {stages.map((stage) => {
        const rows = rowsFor(stage);
        return (
          <section key={stage} className="mb-6 rounded-xl border bg-card p-4" aria-labelledby={`stage-${stage}`}>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <h2 id={`stage-${stage}`} className="m-0 text-base font-semibold">{APPROVAL_STAGES[stage].title}</h2>
              <span className="rounded-full bg-muted px-2 text-xs font-semibold leading-5 text-muted-foreground">{rows.length} waiting</span>
              <span className="text-sm text-muted-foreground">({APPROVAL_STAGES[stage].role})</span>
            </div>
            <DataTable caption={APPROVAL_STAGES[stage].title} columns={COLUMNS} rows={rows} searchable pageSize={15} filters={[{ key: "age", label: "Waiting", options: AGE_OPTIONS }]} emptyMessage="Nothing is waiting for you." searchPlaceholder="Request, company or payee" />
          </section>
        );
      })}
    </>
  );
}
