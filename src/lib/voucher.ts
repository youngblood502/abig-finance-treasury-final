import { oneTimeLabel } from "./destinations";
import type { Tx } from "./db";
import { dstr, dtime, PAYMENT_METHODS, STATE_LABEL } from "./format";
import { loadRequest, type RequestRow } from "./requests";
import { centsToPlain, etbCents, parseCents, percentLabel } from "./tax";

// The payment voucher: one set of values for the detail page, the print page, the PDF and the Excel workbook, read through the same row-level
// security as the detail page (loadRequest). Amounts are the stored database values, never recalculated and never from the current settings.
// Destinations show the bank and the last 4 digits only: no full account number is ever loaded or exported. Reading it changes nothing.

type TaxRow = Pick<RequestRow, "amount_input_mode" | "amount_before_vat" | "vat_rate_name" | "vat_rate_percent" | "vat_amount" | "gross_amount" | "withholding_applied" | "withholding_rate_percent" | "withholding_amount" | "total_amount">;
const money = (v: string | null) => etbCents(parseCents(v) ?? 0n);

/** The tax breakdown as label/value rows, from the stored snapshot. */
export function taxLines(r: TaxRow): [string, string, boolean?][] {
  return [
    ["Amount before VAT", money(r.amount_before_vat)],
    [`VAT: ${r.vat_rate_name} (${percentLabel(r.vat_rate_percent ?? "0")})`, money(r.vat_amount)],
    ["Total amount (including VAT)", money(r.gross_amount), true],
    [r.withholding_applied ? `Withholding tax (${percentLabel(r.withholding_rate_percent ?? "0")})` : "Withholding tax", r.withholding_applied ? `− ${money(r.withholding_amount)}` : "Not applied"],
    ["Net payment", money(r.total_amount), true],
  ];
}

export interface Signatory { role: string; name: string | null; when: string | null }
export interface Voucher {
  requestNo: string; createdOn: string; company: string; companyTin: string | null; status: string; restricted: boolean;
  /** The paying company (payment_requests.debtor_company_id), never the owner of the bank account it is paid from. */
  companyId: string; companyCode: string;
  /** That company's current logo in private storage, or null (the voucher then shows the company code, never another logo). */
  logo: { objectKey: string; mime: "image/png" | "image/jpeg"; sha256: string } | null;
  payee: string | null; payeeTin: string | null; method: string; destination: string | null; description: string | null; invoice: string | null;
  /** Null when the request has no tax breakdown (created before tax configuration). */
  tax: null | { mode: string; amountBeforeVat: string; vatName: string; vatPercent: string; vatAmount: string; gross: string; withholdingApplied: boolean; withholdingPercent: string; withholdingAmount: string };
  net: string;
  installments: { seq: number; due: string; amount: string }[];
  signatories: Signatory[];
  /** Why this must not be paid, or what nobody reviewed; printed at the top of every form of the voucher. Null when there is nothing to say, and for a group reporter. */
  notice: string | null;
}

/** Where the money goes, masked. Null for a group reporter, who never sees the payee or its details. */
function destination(r: RequestRow): string | null {
  const masked = (bank: string | null, last4: string | null) => (bank ? `${bank} ••••${last4 ?? ""}`.trim() : null);
  if (r.payee_type === "ONE_TIME") { const l = oneTimeLabel(r.destination_type, { payee_class: r.ot_class, bank: r.ot_bank, last4: r.ot_last4, mobile: r.ot_mobile, short_code: r.ot_short_code }); return l && r.destination_type === "BANK_ACCOUNT" && r.branch_en ? `${l}, ${r.branch_en}` : l; }
  const branch = r.branch_en ? `, ${r.branch_en}` : "";
  const of = (kind: string | null, bank: string | null, last4: string | null, code: string | null, mobile: string | null) =>
    kind === "BANK" ? (masked(bank, last4) ?? "") + branch || null : kind === "TELEBIRR_SHORT_CODE" ? `Telebirr short code ${code}` : mobile ? `Telebirr ${mobile}` : null;
  return r.person_kind ? of(r.person_kind, r.person_bank, r.person_last4, r.person_short_code, r.telebirr_phone) : of(r.bank_kind, r.bank_name, r.account_last4, r.bank_short_code, r.bank_mobile);
}

interface Reviewers { verifier: string | null; verifiedAt: Date | null; authorizer: string | null; authorizedAt: Date | null }
/**
 * Who verified and who authorized the destination the voucher shows. After authorization a destination can change, or earlier details be confirmed, and other people review that: nobody is
 * named for a destination they did not review. Before authorization, and where it never changed, they are the request's own verifier and authorizer.
 */
async function reviewers(tx: Tx, id: string, r: RequestRow, own: Reviewers): Promise<Reviewers> {
  if (r.workflow_state !== "AUTHENTICATED" && r.workflow_state !== "PAID") return own;
  const e = (await tx.q<{ changed: number | null; v_name: string | null; v_at: Date | null; v_version: number | null; a_name: string | null; a_at: Date | null }>(
    `WITH ch AS (SELECT max(request_version) AS v FROM adjustment_history WHERE request_id = $1 AND field IN ('supplier_bank_detail_id','person_payment_detail_id','one_time_payee_id')),
          ver AS (SELECT actor_id, occurred_at, request_version FROM approval_events, ch WHERE request_id = $1 AND stage = 'VERIFICATION' AND action = 'VERIFY' AND request_version > COALESCE(ch.v, 0) ORDER BY occurred_at DESC, request_version DESC LIMIT 1),
          aut AS (SELECT actor_id, occurred_at FROM approval_events, ch WHERE request_id = $1 AND stage = 'AUTHORIZATION' AND action = 'AUTHORIZE' AND request_version > GREATEST(COALESCE(ch.v, 0), COALESCE((SELECT request_version FROM ver), 0)) ORDER BY occurred_at DESC, request_version DESC LIMIT 1)
     SELECT (SELECT v FROM ch) AS changed, (SELECT u.full_name FROM ver JOIN users u ON u.id = ver.actor_id) AS v_name, (SELECT occurred_at FROM ver) AS v_at, (SELECT request_version FROM ver) AS v_version,
            (SELECT u.full_name FROM aut JOIN users u ON u.id = aut.actor_id) AS a_name, (SELECT occurred_at FROM aut) AS a_at`, [id]))[0];
  if (e.changed === null && e.v_version === null) return own;   // a request from before approvals were logged
  return { verifier: e.v_name, verifiedAt: e.v_at, authorizer: e.a_name, authorizedAt: e.a_at };
}
/** Held, or going to details that are not current: not payable. Paid before a changed destination was reviewed: says so. */
function noticeFor(r: RequestRow, by: Reviewers): string | null {
  const sent = !!(r.cheque_no || r.bank_reference || r.bank_processed_at);
  const review = r.destination_review === "REVERIFY" ? "must be verified and authorized again" : "was verified and must be authorized again";
  if (r.workflow_state === "AUTHENTICATED" && r.destination_review && r.first_sent_stopped === "HELD") return `It was recorded as processed by the bank while it was held. Its destination ${review}.`;
  if (r.workflow_state === "AUTHENTICATED" && r.destination_review) return `NOT PAYABLE: the payment is held. Its destination ${review}.`;
  if (r.workflow_state === "PAID" && (!by.verifiedAt || !by.authorizedAt)) return "The destination was changed after authorization and was not verified and authorized again before the payment was recorded as paid.";
  if (r.first_sent_stopped === "HELD") return "It was recorded as processed by the bank while it was held, before its destination was verified and authorized again.";
  if (r.first_sent_stopped === "OUTDATED") return "It was recorded as processed by the bank while its payment details were no longer the payee's current ones.";
  if (r.first_sent_stopped === "DEACTIVATED") return "It was recorded as processed by the bank while its payment details were deactivated.";
  if (["DRAFT", "SCHEDULED", "RESERVED", "VERIFIED", "AUTHENTICATED"].includes(r.workflow_state) && !sent) {
    if (r.destination_state === "DEACTIVATED") return "NOT PAYABLE: the payment details shown were deactivated.";
    if (r.destination_state === "OUTDATED") return "NOT PAYABLE: the payment details shown are no longer the payee's current ones.";
  }
  return null;
}

/** The voucher for a request this person can see, or null (not found, or another company's request: row-level security). */
export async function loadVoucher(tx: Tx, id: string): Promise<Voucher | null> {
  const d = await loadRequest(tx, id);
  if (!d) return null;
  const r = d.r;
  // The company is the request's paying company (debtor_company_id); its logo is that company's current one, read through row-level security.
  const x = (await tx.q<{ created_at: Date; company_id: string; code: string; tin_number: string | null; verifier: string | null; verified_at: Date | null; authenticator: string | null; authenticated_at: Date | null;
                          logo_key: string | null; logo_mime: "image/png" | "image/jpeg" | null; logo_sha256: string | null }>(
    `SELECT r.created_at, c.id AS company_id, c.code, c.tin_number, vu.full_name AS verifier, r.verified_at, au.full_name AS authenticator, r.authenticated_at,
            l.object_key AS logo_key, l.mime_type AS logo_mime, l.sha256 AS logo_sha256
       FROM payment_requests r JOIN companies c ON c.id = r.debtor_company_id LEFT JOIN company_logos l ON l.company_id = r.debtor_company_id AND l.ended_at IS NULL
       LEFT JOIN users vu ON vu.id = r.verified_by LEFT JOIN users au ON au.id = r.authenticated_by WHERE r.id = $1`, [id]))[0];
  const hide = d.restricted;   // a group reporter sees amounts and status, never who handled it
  const by = await reviewers(tx, id, r, { verifier: x.verifier, verifiedAt: x.verified_at, authorizer: x.authenticator, authorizedAt: x.authenticated_at });
  return {
    requestNo: r.request_no, createdOn: dstr(x.created_at), company: r.company, companyTin: x.tin_number, status: STATE_LABEL[r.workflow_state] ?? r.workflow_state, restricted: hide,
    companyId: x.company_id, companyCode: x.code, logo: x.logo_key && x.logo_mime && x.logo_sha256 ? { objectKey: x.logo_key, mime: x.logo_mime, sha256: x.logo_sha256 } : null,
    payee: r.payee, payeeTin: r.tin, method: PAYMENT_METHODS[r.payment_method] ?? r.payment_method, destination: hide ? null : destination(r),
    description: r.description, invoice: r.invoice_ref ? `${r.invoice_ref}${r.invoice_date ? `, ${dstr(r.invoice_date)}` : ""}` : null,
    tax: r.amount_input_mode ? {
      mode: r.amount_input_mode === "BEFORE_VAT" ? "Amount entered before VAT" : "Total entered including VAT", amountBeforeVat: r.amount_before_vat!, vatName: r.vat_rate_name!, vatPercent: r.vat_rate_percent!,
      vatAmount: r.vat_amount!, gross: r.gross_amount!, withholdingApplied: !!r.withholding_applied, withholdingPercent: r.withholding_rate_percent!, withholdingAmount: r.withholding_amount!,
    } : null,
    net: String(r.total_amount),
    installments: d.installments.map((i) => ({ seq: i.seq, due: dstr(i.due_date), amount: String(i.amount) })),
    signatories: [
      { role: "Prepared by", name: hide ? null : r.creator_name, when: dtime(x.created_at) },
      { role: "Checked by", name: hide ? null : by.verifier, when: by.verifiedAt ? dtime(by.verifiedAt) : null },
      { role: "Approved by", name: hide ? null : by.authorizer, when: by.authorizedAt ? dtime(by.authorizedAt) : null },
    ],
    notice: hide ? null : noticeFor(r, by),
  };
}

/** The stored amount as a number of cents and as the exact value an Excel cell holds (two decimals). */
export const cents = (v: string) => parseCents(v) ?? 0n;
/** The nearest double to the exact two-decimal value: what Excel stores for a number typed with two decimals, shown with a #,##0.00 format. */
export const cellAmount = (v: string) => Number(centsToPlain(cents(v)));
export const voucherFilename = (v: Voucher, ext: string) => `payment-voucher-${v.requestNo.replace(/[^A-Za-z0-9-]/g, "_")}.${ext}`;
export const moneyText = money;
