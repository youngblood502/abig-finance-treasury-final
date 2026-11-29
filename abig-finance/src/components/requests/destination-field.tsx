"use client";
import { useState } from "react";
import { PAYMENT_METHODS } from "@/lib/format";
import { defaultDestination, defaultOneTime, DESTINATION_LABEL, needsDestination, ONE_TIME_CLASSES, optionText, ROUTES, usableDestinations, type DestinationOption, type DestinationType } from "@/lib/destinations";

/**
 * Where the payment goes: the payee's current details that the method can reach. Nothing is preselected unless the payee has its default kind.
 * `key` it by payee and method, so a change of either starts again from the default.
 */
export function DestinationSelect({ payeeType, method, options, initial }: { payeeType: string; method: string; options: DestinationOption[]; initial?: string }) {
  const usable = usableDestinations(method, options);
  const [value, setValue] = useState(initial !== undefined ? (usable.some((o) => o.id === initial) ? initial : "") : defaultDestination(payeeType, method, options));
  if (!needsDestination(method)) return null;
  return (
    <label className="f">Pays to
      <select name="destination" value={value} onChange={(e) => setValue(e.target.value)}>
        <option value="">{usable.length ? "Choose where it goes (needed before submitting)" : "No payment details fit this method"}</option>
        {usable.map((o) => <option key={o.id} value={o.id}>{optionText(o)}</option>)}
      </select>
      {usable.length === 0 && <span className="text-xs font-normal text-muted-foreground">Enter payment details for this payee, or choose another method. You can save a draft meanwhile.</span>}
    </label>
  );
}

export interface EditPayee { id: string; name: string; options: DestinationOption[] }
/** On the edit form: the supplier (when it is one), the method and the destination, which depend on each other. */
export function EditDestination({ payeeType, payees, payeeId, method: startMethod, detail, oneTime }: { payeeType: string; payees: EditPayee[]; payeeId: string | null; method: string; detail: string | null; oneTime?: OneTimeInitial }) {
  const [payee, setPayee] = useState(payeeId ?? payees[0]?.id ?? ""), [method, setMethod] = useState(startMethod);
  const same = payee === payeeId && method === startMethod;
  return (
    <>
      {payeeType === "SUPPLIER" && <label className="f">Supplier<select name="supplier" value={payee} onChange={(e) => setPayee(e.target.value)}>{payees.map((s) => <option key={s.id} value={s.id}>{s.name}{s.options.length ? "" : " (no payment details: cash or cheque only)"}</option>)}</select></label>}
      <label className="f">Payment method<select name="payment_method" value={method} onChange={(e) => setMethod(e.target.value)}>{Object.entries(PAYMENT_METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      {payeeType === "ONE_TIME" && <OneTimeFields method={method} initial={oneTime} />}
      {payeeType !== "ONE_TIME" && <DestinationSelect key={`${payee}|${method}`} payeeType={payeeType} method={method} options={payees.find((p) => p.id === payee)?.options ?? []} initial={same ? detail ?? "" : undefined} />}
    </>
  );
}

export interface OneTimeInitial { payeeClass: string | null; type: DestinationType | null; phone: string | null; bank: string | null; last4: string | null; branchEn: string | null; branchAm: string | null; mobile: string | null; code: string | null }
/**
 * A one-time payee's class, the kind of destination, and the fields of every kind (what is entered for another kind is kept with the entry). The kind starts from the class's
 * default and the method; nothing is preselected where there is none. `type` posts as `ot_type`.
 */
export function OneTimeFields({ method, initial }: { method: string; initial?: OneTimeInitial }) {
  const [cls, setCls] = useState(initial?.payeeClass ?? ""), [chosen, setChosen] = useState<string | null>(initial?.type ?? null);
  const routes = ROUTES[method] ?? [], type = chosen !== null && (chosen === "" || routes.includes(chosen as DestinationType)) ? chosen : defaultOneTime(cls, method);
  const need = (t: DestinationType) => (type === t ? " (needed before submitting)" : " (optional)");
  return (
    <>
      <label className="f">The payee is<select name="ot_class" required value={cls} onChange={(e) => { setCls(e.target.value); if (!initial) setChosen(null); }}><option value="" disabled>Choose</option>{Object.entries(ONE_TIME_CLASSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      {needsDestination(method) && <label className="f">Pays to<select name="ot_type" value={type} onChange={(e) => setChosen(e.target.value)}><option value="">Choose where it goes (needed before submitting)</option>{routes.map((t) => <option key={t} value={t}>{DESTINATION_LABEL[t]}</option>)}</select></label>}
      <label className="f">Phone (optional, to reach the payee)<input name="ot_phone" type="tel" defaultValue={initial?.phone ?? ""} placeholder="0911 234 567" /></label>
      <label className="f">Telebirr short code{need("TELEBIRR_SHORT_CODE")}<input name="ot_short_code" maxLength={64} autoComplete="off" spellCheck={false} defaultValue={initial?.code ?? ""} /></label>
      <label className="f">Telebirr mobile number{need("TELEBIRR_MOBILE")}<input name="ot_mobile" type="tel" defaultValue={initial?.mobile ?? ""} placeholder="0911 234 567" /></label>
      <label className="f">Bank{need("BANK_ACCOUNT")}<input name="ot_bank" maxLength={120} defaultValue={initial?.bank ?? ""} /></label>
      <label className="f">Full account number{initial?.last4 ? ` (leave empty to keep ••••${initial.last4})` : need("BANK_ACCOUNT")}<input name="ot_account_number" minLength={6} maxLength={40} inputMode="numeric" autoComplete="off" spellCheck={false} /><span className="text-xs font-normal text-muted-foreground">Encrypted when saved.</span></label>
      <label className="f">Branch, in English (optional)<input name="ot_branch_en" maxLength={120} defaultValue={initial?.branchEn ?? ""} /><span className="text-xs font-normal text-muted-foreground">Leave empty for the Head Office.</span></label>
      <label className="f">Branch, in Amharic (optional)<input name="ot_branch_am" maxLength={120} lang="am" defaultValue={initial?.branchAm ?? ""} /></label>
    </>
  );
}

const KINDS: Record<"SUPPLIER" | "PERSON", [string, string][]> = {
  SUPPLIER: [["TELEBIRR_SHORT_CODE", "Telebirr short code"], ["BANK", "Bank account"], ["TELEBIRR_MOBILE", "Telebirr mobile number (paid from a wallet only)"]],
  PERSON: [["BANK", "Bank account"], ["TELEBIRR", "Telebirr mobile number (paid from a wallet only)"], ["TELEBIRR_SHORT_CODE", "Telebirr short code"]],
};
/** The fields of one kind of payment details. The chosen kind posts as `kind`; only its own fields are shown. `telebirrOnly`: the payee screens, where bank accounts have their own form (Phase 3). */
export function DetailFields({ payee, telebirrOnly = false }: { payee: "SUPPLIER" | "PERSON"; telebirrOnly?: boolean }) {
  const kinds = KINDS[payee].filter(([k]) => !telebirrOnly || k !== "BANK");
  const [kind, setKind] = useState(kinds[0][0]);
  return (
    <>
      <label className="f">Kind<select name="kind" value={kind} onChange={(e) => setKind(e.target.value)}>{kinds.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      {kind === "BANK" && (<>
        <label className="f">Bank<input name="bank" required maxLength={120} /></label>
        <label className="f">Full account number<input name="account_number" required minLength={6} maxLength={40} inputMode="numeric" autoComplete="off" spellCheck={false} /><span className="text-xs font-normal text-muted-foreground">Encrypted when saved. Lists show only the last 4 digits.</span></label>
        <label className="f">Branch, in English (optional)<input name="branch_en" maxLength={120} /><span className="text-xs font-normal text-muted-foreground">Leave empty for the Head Office.</span></label>
        <label className="f">Branch, in Amharic (optional)<input name="branch_am" maxLength={120} lang="am" /></label>
      </>)}
      {kind === "TELEBIRR_SHORT_CODE" && <label className="f">Short code<input name="short_code" required maxLength={64} autoComplete="off" spellCheck={false} /><span className="text-xs font-normal text-muted-foreground">Without spaces. Any length.</span></label>}
      {(kind === "TELEBIRR" || kind === "TELEBIRR_MOBILE") && <label className="f">Telebirr mobile number<input name="phone" type="tel" required placeholder="0911 234 567" /></label>}
      <p className="m-0 text-sm text-muted-foreground">They become the current details at once. The ones before stay on record. Requests that already name them are not changed; they wait until someone chooses the new ones or the earlier ones are confirmed.</p>
    </>
  );
}
