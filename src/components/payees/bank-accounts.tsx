import { addBankAccount, correctBankAccount, deactivateBankAccount, reactivateBankAccount } from "@/app/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { AccountNumber } from "@/components/ui/reveal-number";
import { SubmitButton } from "@/components/ui/submit-button";
import { accountLabel, type BankAccountRow, type BankOption, type PayeeType } from "@/lib/bank-accounts";
import { dtime } from "@/lib/format";
import { Form } from "@/components/ui/form";

/** The fields of an account: the bank from the registry, the branch in both languages, the holder, and the full number (optional on a correction). */
function AccountFields({ banks, a, numberRequired }: { banks: BankOption[]; a?: BankAccountRow; numberRequired: boolean }) {
  return (
    <>
      <label className="f">Bank<select name="bank_id" required defaultValue={a?.bank_id ?? ""}>
        <option value="" disabled>Choose the bank</option>
        {banks.map((b) => <option key={b.id} value={b.id}>{b.name}{b.name_am ? ` — ${b.name_am}` : " (no Amharic name yet)"}</option>)}
      </select><span className="text-xs font-normal text-muted-foreground">Its English and Amharic names are kept with the account.</span></label>
      <label className="f">Branch, in English (optional)<input name="branch_en" maxLength={120} defaultValue={a?.branch_name_en ?? ""} /><span className="text-xs font-normal text-muted-foreground">Leave both branch fields empty for the Head Office.</span></label>
      <label className="f">Branch, in Amharic (optional)<input name="branch_am" maxLength={120} lang="am" defaultValue={a?.branch_name_am ?? ""} /></label>
      <label className="f">Account holder<input name="holder" required minLength={2} maxLength={200} defaultValue={a?.account_holder ?? ""} /><span className="text-xs font-normal text-muted-foreground">The name on the account, as the bank has it.</span></label>
      <label className="f">{numberRequired ? "Full account number" : "Full account number (leave empty to keep it)"}<input name="account_number" required={numberRequired} minLength={6} maxLength={40} inputMode="numeric" autoComplete="off" spellCheck={false} /></label>
    </>
  );
}

/**
 * A supplier's or a person's bank accounts (ABIG-PMS Phase 3): several per payee, each with its current version and its status. Add, correct (a new version of the same
 * account), deactivate and reactivate. Full numbers behind the eye button, for any signed-in user. Telebirr details stay in the section below.
 */
export function BankAccounts({ type, payee, accounts, banks, userId, canManage, canVerify }: {
  type: PayeeType; payee: string; accounts: BankAccountRow[]; banks: BankOption[]; userId: string; canManage: boolean; canVerify: boolean;
}) {
  const kind = type === "SUPPLIER" ? "supplier" : "person";
  const hidden = (extra: Record<string, string>) => Object.entries({ payee_type: type, ...extra }).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />);
  return (
    <>
      {accounts.length === 0 ? <p className="m-0 text-sm text-muted-foreground">No bank account yet.</p> : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {accounts.map((a) => (
            <li key={a.account_id} className="rounded-md border bg-background p-3 text-sm" data-account={a.account_id}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span><b>{a.bank_name}</b>{a.bank_name_am && <span lang="am"> · {a.bank_name_am}</span>} <AccountNumber kind={kind} id={a.detail_id} last4={a.account_last4} state={a.number_state} /></span>
                <span className="flex flex-wrap gap-1">{a.is_active ? <Badge>Active</Badge> : <Badge variant="destructive">Inactive</Badge>}{Number(a.versions) > 1 && <Badge variant="outline">{a.versions} versions</Badge>}</span>
              </div>
              <p className="m-0 mt-1 text-muted-foreground">Holder: {a.account_holder ?? "not recorded"}</p>
              <p className="m-0 mt-1 text-muted-foreground">Branch: {[a.branch_name_en, a.branch_name_am].filter(Boolean).join(" · ") || "Head Office"}</p>
              <p className="m-0 mt-1 text-muted-foreground">Current version entered {dtime(a.created_at)}</p>
              {!a.is_active && <p className="m-0 mt-1 text-muted-foreground">Deactivated{a.deactivated_at ? ` ${dtime(a.deactivated_at)}` : ""}: {a.deactivation_reason}. No new payment can use it; requests that already name it keep it and need active details before they are paid.</p>}
              <div className="mt-2 flex flex-wrap gap-2">
                {canManage && a.is_active && (
                  <details className="w-full"><summary className="cursor-pointer list-none rounded-sm text-sm font-medium text-primary outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring [&::-webkit-details-marker]:hidden">Correct this account</summary>
                    <Form action={correctBankAccount} className="mt-3 flex flex-col gap-3 border-t pt-3">{hidden({ account: a.account_id })}
                      <AccountFields banks={banks} a={a} numberRequired={false} />
                      <p className="m-0 text-xs text-muted-foreground">A correction is a new version of this account; the earlier ones stay on record. Requests that name an earlier version are held until they are reviewed.</p>
                      <div><SubmitButton variant="outline">Save correction</SubmitButton></div></Form>
                  </details>)}
                {(canManage || canVerify) && a.is_active && (
                  <ConfirmDialog title="Deactivate this bank account?" description={`${accountLabel(a)}. No new payment can use it. Requests that already name it are not changed, cancelled or rejected; they cannot go on to payment until active details are chosen.`}
                    confirmLabel="Deactivate" cancelLabel="Keep it" destructive action={deactivateBankAccount} fields={{ payee_type: type, account: a.account_id }} trigger={<Button size="sm" variant="outline">Deactivate</Button>}>
                    <label className="f">Reason (required)<textarea name="reason" rows={2} required minLength={3} /></label>
                  </ConfirmDialog>)}
                {canVerify && !a.is_active && a.created_by !== userId && (
                  <ConfirmDialog title="Reactivate this bank account?" description={`${accountLabel(a)}. Payments can use it again.`} confirmLabel="Reactivate" cancelLabel="Leave inactive"
                    action={reactivateBankAccount} fields={{ payee_type: type, account: a.account_id }} trigger={<Button size="sm" variant="outline">Reactivate</Button>}>
                    <label className="f">Why can it be used again? (required)<textarea name="note" rows={2} required minLength={3} /></label>
                  </ConfirmDialog>)}
              </div>
            </li>))}
        </ul>)}
      {canManage && (
        <details className="mt-3 rounded-md border border-dashed p-3"><summary className="cursor-pointer list-none rounded-sm text-sm font-medium text-primary outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring [&::-webkit-details-marker]:hidden">Add a bank account</summary>
          <Form action={addBankAccount} className="mt-3 flex flex-col gap-3">{hidden({ payee })}
            <AccountFields banks={banks} numberRequired />
            <p className="m-0 text-xs text-muted-foreground">It can be used for payments at once. {type === "SUPPLIER" ? "The Finance Managers of every company that uses this supplier are told." : ""}</p>
            <div><SubmitButton variant="outline">Add bank account</SubmitButton></div></Form>
        </details>)}
    </>
  );
}
