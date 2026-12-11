import Link from "next/link";
import { notFound } from "next/navigation";
import { Flash } from "@/components";
import { CorrectStatement, ReviewDecision, SendForReview } from "@/components/treasury/recon-actions";
import { DifferenceCard, OtherLines, PaymentColumns } from "@/components/treasury/recon-parts";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { PageHeader } from "@/components/ui/page-header";
import { withUser } from "@/lib/db";
import { addisDate, dstr, dtime } from "@/lib/format";
import { requireAccess } from "@/lib/rbac";
import { defaultStatementDate, paymentColumns, reconciliationWeek, reconOffers, STAGE_LABEL } from "@/lib/reconciliation";
import { currentUserId, requireMe } from "@/lib/session";
import type { AccessLevel } from "@/lib/treasury-screens";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIMITED: Record<AccessLevel, string | null> = {
  FULL: null,
  TICK: "The company that owns this account reconciles it. You see the week's status and every payment, but not other companies' payees or references, or the statement's figures.",
  NONE: "The company that owns this account reconciles it. You see the week's status and your own company's payments.",
};

export default async function Reconciliation({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params; const sp = await searchParams; const uid = await currentUserId(); const me = await requireMe();
  requireAccess(me, "/treasury");
  if (!UUID.test(id)) notFound();
  // A week this person cannot see does not exist for them. What they get on one they can see comes from the database.
  const d = await withUser(uid, (tx) => reconciliationWeek(tx, id, me.id));
  if (!d) notFound();
  const { summary: s, access } = d, full = access === "FULL", offers = reconOffers(s, access, me.id, d.workedOn), locked = offers.stage === "locked", started = offers.stage !== "open";
  const columns = paymentColumns(d.payments);
  return (
    <>
      <Breadcrumbs items={[{ label: "Weekly treasury", href: "/treasury" }, { label: s.account_label, href: `/treasury/${s.account_id}` }, { label: `Week of ${dstr(s.week_start)}` }]} />
      <PageHeader title={`Reconciliation: ${s.account_label}`} description={`Week of ${dstr(s.week_start)}.`} action={<Badge variant={locked ? "outline" : offers.stage === "returned" ? "warning" : "default"}>{STAGE_LABEL[offers.stage]}</Badge>} />
      <Flash sp={sp} />
      {/* What this week needs, or why it cannot change: each message keeps its wording. */}
      <div className="mb-4 flex flex-col gap-3 empty:hidden">
      {LIMITED[access] && <Alert variant="neutral" role="note">{LIMITED[access]}</Alert>}
      {s.return_reason && <Alert variant="warning" role="note"><Badge variant="warning" className="mr-2">Returned</Badge>{s.return_reason}</Alert>}
      {full && locked && <Alert variant="neutral" role="note">Locked by {s.locked_by_name} on {dtime(s.locked_at)}, after {s.prepared_by_name} prepared it. This week cannot be changed. A correction is a new line in the next week.</Alert>}
      {full && offers.stage === "review" && !offers.review && <Alert variant="info" role="note">Sent for review by {s.prepared_by_name} on {dtime(s.prepared_at)}. It cannot change unless the Finance Manager returns it.</Alert>}
      {!started && <Alert variant="info" role="note">This reconciliation has not started. {full ? <>Enter the statement figures on <Link href={`/treasury/${s.account_id}`}>the account page</Link>.</> : null}</Alert>}
      </div>

      {full && started && (
        <div className="mb-4 grid gap-4 lg:grid-cols-2">
          <DifferenceCard title="Balance difference" value={s.balance_difference} zeroText="The balance agrees with the statement." otherText="This must be zero before the week can be sent."
            lines={[{ label: "Statement closing balance", value: s.closing }, { label: "Less payments not on the statement", value: s.unmatched_total }, { label: "Less system balance", value: s.system_balance }, { label: "Less items that adjust the balance", value: s.adjust_total }]} />
          <DifferenceCard title="Deposit difference" value={s.deposit_difference} zeroText="Deposits agree with the balance checks." otherText="This can stay if it is explained." note={s.deposit_explanation}
            lines={[{ label: "Statement deposits", value: s.deposits }, { label: "Less implied deposits this week", value: s.implied_total },
              ...(Number(s.returned_total) > 0 ? [{ label: "Less returned funds posted this week", value: s.returned_total }] : []), { label: "Plus items a check already picked up", value: s.known_total }]} />
        </div>
      )}
      {offers.prepare && <div className="mb-4"><CorrectStatement s={s} /></div>}

      <h2 className="m-0 mb-3 text-lg font-semibold">Payments</h2>
      <PaymentColumns week={id} weekStart={s.week_start} {...columns} prepare={offers.prepare} statementDate={defaultStatementDate(addisDate(), s.week_start)} locked={locked} />
      {full && started && <OtherLines week={id} lines={d.lines} prepare={offers.prepare} />}

      {offers.prepare && <SendForReview s={s} matched={columns.matched} outstanding={columns.outstanding} outstandingTotal={columns.outstandingTotal} />}
      {offers.review && <ReviewDecision s={s} canLock={offers.lock} matched={columns.matched} matchedTotal={columns.matchedTotal} outstanding={columns.outstanding} outstandingTotal={columns.outstandingTotal} />}
    </>
  );
}
