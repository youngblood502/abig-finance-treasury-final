"use client";
import { addPerson, addPersonDetail } from "@/app/actions";
import { DetailFields } from "@/components/requests/destination-field";
import { SubmitButton } from "@/components/ui/submit-button";
import { PAYMENT_METHODS } from "@/lib/format";
import { Form } from "@/components/ui/form";

const METHODS = Object.entries(PAYMENT_METHODS);

/** A person to pay, for a one-off payment or a regular one. No supplier registration. `back` returns to a new request afterwards. */
export function AddPersonForm({ companies, back }: { companies: { id: string; name: string }[]; back?: "request" }) {
  return (
    <Form action={addPerson} className="flex flex-col gap-3">
      {back && <input type="hidden" name="back" value={back} />}
      <label className="f">Company<select name="company">{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label className="f">Full name<input name="name" required /></label>
      <label className="f">Phone (optional)<input name="phone" type="tel" placeholder="0911 234 567" /></label>
      <label className="f">ID number<input name="id_number" required autoComplete="off" /></label>
      <label className="f">Usually paid by<select name="preferred" defaultValue="CASH">{METHODS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <p className="m-0 text-sm text-muted-foreground">Cash and cheque can be used straight away. Transfer and Telebirr need payment details.</p>
      <div><SubmitButton>Add person</SubmitButton></div>
    </Form>
  );
}

/** Telebirr details for one person (bank accounts have their own form, with the account holder). Only the fields for the chosen kind are shown. */
export function PersonDetailForm({ person }: { person: string }) {
  return (
    <Form action={addPersonDetail} className="flex flex-col gap-3 rounded-md border border-dashed p-3">
      <input type="hidden" name="person" value={person} />
      <DetailFields payee="PERSON" telebirrOnly />
      <div><SubmitButton variant="outline">Save payment details</SubmitButton></div>
    </Form>
  );
}
