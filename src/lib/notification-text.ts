import { branding } from "./branding";
import { dstr, etb } from "./format";

// What each notification says: the email subject and body, and the same title and link for the in-app bell. No sending happens here.
export interface OutboxEvent { id: string; event_type: string; request_id: string | null; lease_token?: string | null; payload: { path?: string; week_start?: string; supplier_name?: string; person_name?: string; company_name?: string; request_no?: string; reason?: string; overdue_amount?: number | string; account_label?: string; balance?: number | string; reserved?: number | string; shortfall_amount?: number | string; destination_changed?: boolean; company_inactive?: boolean; scheduled_for?: string; first?: boolean; actor_name?: string; stage?: string; credit_kind?: string; credit_request_id?: string; requested_by_name?: string } }

/** A credit request's kind, in words. */
const creditWords = (kind: string | undefined) => (kind === "FUNDS_RETURNED" ? "record returned funds" : "reverse the debit");

const SUBJECTS: Record<string, (e: OutboxEvent) => string> = {
  REQUEST_SUBMITTED: (e) => `${e.payload.request_no} is waiting for verification`,
  REQUEST_RESTARTED: (e) => `${e.payload.request_no} changed and needs verification again`,
  REQUEST_VERIFIED: (e) => `${e.payload.request_no} is waiting for authorization`,
  REQUEST_AUTHORIZED: (e) => e.payload.destination_changed ? `${e.payload.request_no}: its payment details are authorized again and the payment can be sent` : `${e.payload.request_no} is authenticated and ready to be paid`,
  REQUEST_RESCHEDULE_NEEDED: (e) => `${e.payload.request_no}: a due date was changed`,
  REQUEST_RETURNED: (e) => `${e.payload.request_no} was returned for correction`,
  REQUEST_REJECTED: (e) => `${e.payload.request_no} was rejected${e.payload.stage === "VERIFICATION" ? " at verification" : e.payload.stage === "AUTHORIZATION" ? " at authentication" : ""}${e.payload.actor_name ? ` by ${e.payload.actor_name}` : ""}`,
  REQUEST_ADJUSTED: (e) => `${e.payload.request_no} was adjusted`,
  REQUEST_CANCELLED: (e) => `${e.payload.request_no} was cancelled`,
  REQUEST_OVERDUE: (e) => `${e.payload.request_no} has overdue payments`,
  ACCOUNT_SHORTFALL: (e) => `${e.payload.account_label} is in shortfall by ${etb(e.payload.shortfall_amount)}`,
  REQUEST_PAID: (e) => `${e.payload.request_no} is paid`,
  PAYMENT_REVERSED: (e) => `${e.payload.request_no}: the debit was reversed${e.payload.actor_name ? ` by ${e.payload.actor_name}` : ""}${e.payload.credit_request_id ? `, approving ${e.payload.requested_by_name ? `${e.payload.requested_by_name}'s` : "a"} request` : ""}`,
  PAYMENT_FUNDS_RETURNED: (e) => `${e.payload.request_no}: returned funds were recorded${e.payload.actor_name ? ` by ${e.payload.actor_name}` : ""}${e.payload.credit_request_id ? `, approving ${e.payload.requested_by_name ? `${e.payload.requested_by_name}'s` : "a"} request` : ""}`,
  CREDIT_REQUEST_SUBMITTED: (e) => `${e.payload.request_no}: ${e.payload.actor_name ?? "an Accountant"} asks to ${creditWords(e.payload.credit_kind)}, waiting for your approval`,
  CREDIT_REQUEST_REJECTED: (e) => `${e.payload.request_no}: your request to ${creditWords(e.payload.credit_kind)} was rejected${e.payload.actor_name ? ` by ${e.payload.actor_name}` : ""}`,
  REQUEST_SCHEDULE_BLOCKED: (e) => `${e.payload.request_no}${e.payload.company_name ? ` (${e.payload.company_name})` : ""} was not submitted on its scheduled date`,
  COMPANY_DEACTIVATED: (e) => `${e.payload.company_name} was deactivated`,
  RECONCILIATION_SUBMITTED: (e) => `${e.payload.account_label}: the reconciliation for the week of ${dstr(e.payload.week_start)} is waiting for your review`,
  RECONCILIATION_RETURNED: (e) => `${e.payload.account_label}: the reconciliation for the week of ${dstr(e.payload.week_start)} was returned for changes`,
  RECONCILIATION_LOCKED: (e) => `${e.payload.account_label}: the reconciliation for the week of ${dstr(e.payload.week_start)} is locked`,
  ACCOUNT_OPENING_OVERDUE: (e) => `${e.payload.account_label}: the opening balance for the week of ${dstr(e.payload.week_start)} has not been entered`,
  SUPPLIER_BANK_DETAILS_PENDING: (e) => `${e.payload.supplier_name}: new bank details are waiting for verification`,
  PERSON_DETAILS_PENDING: (e) => `${e.payload.person_name}: new payment details are waiting for verification`,
  ACCOUNT_ACCESS_GRANTED: (e) => `${e.payload.company_name} can now use the account ${e.payload.account_label}`,
  ACCOUNT_ACCESS_WITHDRAWN: (e) => `${e.payload.company_name} can no longer use the account ${e.payload.account_label}`,
  ACCOUNT_DEACTIVATED: (e) => `${e.payload.account_label} was deactivated`,
  ACCOUNT_REACTIVATED: (e) => `${e.payload.account_label} was reactivated`,
  SUPPLIER_BANK_DETAILS_DEACTIVATED: (e) => `${e.payload.supplier_name}: bank details were deactivated`,
  PERSON_BANK_DETAILS_DEACTIVATED: (e) => `${e.payload.person_name}: a bank account was deactivated`,
  SUPPLIER_BANK_DETAILS_REACTIVATED: (e) => `${e.payload.supplier_name}: bank details were reactivated`,
  SUPPLIER_DESTINATION_CHANGED: (e) => `${e.payload.supplier_name}: payment details were ${e.payload.first ? "added" : "changed"}`,
  USER_LOCKED: () => `Your ${branding().shortLabel} account is locked after repeated failed sign-ins`,
  PASSWORD_RESET_COMPLETED: () => `Your ${branding().shortLabel} password was changed`,
};
/** Extra lines for some events. */
const NOTES: Record<string, string[]> = {
  REQUEST_AUTHORIZED: ["The amount is now deducted from the account's system balance. It is marked Paid when the weekly reconciliation matches it to the bank statement."],
  PAYMENT_REVERSED: ["The transfer never went out. The full amount was credited back to the debit account and the request is closed as Debit reversed."],
  PAYMENT_FUNDS_RETURNED: ["The payment stays Paid. The returned amount is listed under Payment credits on the request."],
  CREDIT_REQUEST_SUBMITTED: ["Nothing has moved yet. The balance changes only when a Finance Manager or Owner other than the requester approves it; every check is made again then."],
  CREDIT_REQUEST_REJECTED: ["Nothing was credited and the payment is unchanged. You can ask again with corrected details."],
  REQUEST_SCHEDULE_BLOCKED: ["It stays Scheduled and nothing is reserved. It is tried again automatically; you can also change it or cancel it. You are not told again."],
  REQUEST_RESCHEDULE_NEEDED: ["Only the due date changed: the request keeps its approvals and its reserved funds, and nothing else is needed."],
  USER_LOCKED: ["It unlocks by itself after a few minutes. If it was not you trying to sign in, tell a system administrator."],
  PASSWORD_RESET_COMPLETED: ["You replaced the temporary password an administrator gave you. If this was not you, tell a system administrator now."],
  ACCOUNT_OPENING_OVERDUE: ["Balance checks on this account are refused until the week's opening balance is entered."],
  ACCOUNT_DEACTIVATED: ["No new payment request, reservation, approval or scheduled submission can use it. Requests that already hold or used funds on it were left as they were: nothing was cancelled or released. Review them on the account and decide what happens to each."],
  SUPPLIER_BANK_DETAILS_DEACTIVATED: ["No new payment can use them. Requests that already name them were left as they were: nothing was cancelled, rejected or changed. They cannot go on to payment until the supplier's current details are chosen."],
  PERSON_BANK_DETAILS_DEACTIVATED: ["No new payment can use it. Requests that already name it (on any of its versions) were left as they were: nothing was cancelled, rejected or changed. They cannot go on to payment until an active bank account is chosen."],
  SUPPLIER_BANK_DETAILS_REACTIVATED: ["They can be used again, with the status they had. Requests already moved to other details keep those."],
  SUPPLIER_DESTINATION_CHANGED: ["They are the supplier's current details now, for every company that pays it. Nobody verifies payment details separately: check them when you verify or authorize a payment. Requests that already name the earlier details are not changed; they wait until someone chooses the new details or the earlier ones are confirmed."],
  COMPANY_DEACTIVATED: ["It was deactivated automatically, together with a person it depends on. Its requests, payments, accounts and history are kept: nothing was cancelled or changed. It cannot create or submit payment requests, and its scheduled payments are held.", "An administrator can put a replacement in place and then reactivate it. It is not reactivated by itself."],
  ACCOUNT_REACTIVATED: ["It can be used again. Nothing waiting on it was submitted, approved, released or rescheduled automatically; scheduled requests that were waiting on it must be scheduled again."],
};
export function compose(e: OutboxEvent, appUrl: string): { subject: string; text: string } {
  const subject = (SUBJECTS[e.event_type] ?? (() => `Update on ${e.payload.request_no}`))(e);
  const lines = ["Hello,", "", subject + "."];
  if (e.event_type === "REQUEST_SCHEDULE_BLOCKED" && e.payload.company_inactive) lines.push("", `Request: ${e.payload.request_no}`, `Company: ${e.payload.company_name ?? ""}`, ...(e.payload.scheduled_for ? [`Scheduled date: ${dstr(e.payload.scheduled_for)}`] : []));
  if (e.event_type === "COMPANY_DEACTIVATED") lines.push("", `Person deactivated: ${e.payload.person_name}`);
  if (e.payload.reason) lines.push("", `Reason: ${e.payload.reason}`);
  if (e.payload.overdue_amount) lines.push("", `Overdue amount: ${etb(e.payload.overdue_amount)}`);
  if (e.event_type === "ACCOUNT_SHORTFALL") lines.push("", `Balance: ${etb(e.payload.balance)}`, `Reserved: ${etb(e.payload.reserved)}`, "New submissions on this account are blocked until the shortfall is cleared.");
  // A re-authorization of new supplier details after the debit: the usual "the amount is now deducted" note would be wrong, the reason says what happened.
  if (e.event_type === "REQUEST_SCHEDULE_BLOCKED" && e.payload.company_inactive) lines.push("", "The payment was not executed: nothing was submitted, reserved or taken from the bank account. The request stays Scheduled with its date and details, and nothing was cancelled. It goes on by the normal rules after the company is reactivated. You are not told again while the company stays inactive.");
  else if (NOTES[e.event_type] && !(e.event_type === "REQUEST_AUTHORIZED" && e.payload.destination_changed)) lines.push("", ...NOTES[e.event_type]);
  lines.push("", `Open it: ${appUrl.replace(/\/$/, "")}${e.request_id ? `/requests/${e.request_id}` : e.payload.path ?? "/accounts"}`, "", branding().fullName);
  return { subject, text: lines.join("\n") };
}

/** The one-line title the bell shows: the same words as the email subject. */
export const notificationTitle = (e: Pick<OutboxEvent, "event_type" | "payload">) => (SUBJECTS[e.event_type] ?? (() => `Update on ${e.payload.request_no ?? "a payment request"}`))(e as OutboxEvent);
/** Where the notification leads: the request, or the page its payload names. */
export const notificationLink = (e: Pick<OutboxEvent, "request_id" | "payload">) => (e.request_id ? `/requests/${e.request_id}` : e.payload.path ?? "/");
