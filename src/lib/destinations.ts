// Where a payment goes. The database enforces every rule here again (payment_requests_route_chk, assert_request_destination); this decides what the screens offer.

export type DestinationType = "BANK_ACCOUNT" | "TELEBIRR_SHORT_CODE" | "TELEBIRR_MOBILE";
export const DESTINATION_LABEL: Record<DestinationType, string> = { BANK_ACCOUNT: "Bank account", TELEBIRR_SHORT_CODE: "Telebirr short code", TELEBIRR_MOBILE: "Telebirr mobile number" };
/** The approved routes. A bank never pays a Telebirr mobile. Cash and cheque have no destination. */
export const ROUTES: Record<string, DestinationType[]> = { TRANSFER: ["BANK_ACCOUNT", "TELEBIRR_SHORT_CODE"], TELEBIRR: ["BANK_ACCOUNT", "TELEBIRR_SHORT_CODE", "TELEBIRR_MOBILE"] };
export const needsDestination = (method: string) => method in ROUTES;
const OF_KIND: Record<string, DestinationType> = { BANK: "BANK_ACCOUNT", TELEBIRR_SHORT_CODE: "TELEBIRR_SHORT_CODE", TELEBIRR: "TELEBIRR_MOBILE", TELEBIRR_MOBILE: "TELEBIRR_MOBILE" };
export const destinationOfKind = (kind: string): DestinationType | undefined => OF_KIND[kind];
export const routeAllowed = (method: string, type: DestinationType | undefined) => !!type && (ROUTES[method] ?? []).includes(type);

/** One of a payee's current payment details, as a form offers it. The label is masked. */
export interface DestinationOption { id: string; type: DestinationType; label: string; /** Its status in the earlier application, for details from before 25 November 2026. */ status?: string | null; /** A bank account's stable identity (Phase 4); the option's id is its current version. */ account?: string | null }
/** An option in words: the label of a Telebirr destination says its kind already. */
export const optionText = (o: DestinationOption) => (o.type === "BANK_ACCOUNT" ? `Bank account: ${o.label}` : o.type === "TELEBIRR_MOBILE" ? o.label.replace(/^Telebirr /, "Telebirr mobile ") : o.label)
  + (o.status === "REJECTED" ? " (was rejected)" : o.status === "PENDING" ? " (was never verified)" : "");
/** The kind a payee is paid to unless the creator chooses otherwise. People: the mobile number, from a wallet only. */
const preferred = (payeeType: string, method: string): DestinationType | null => payeeType === "SUPPLIER" ? "TELEBIRR_SHORT_CODE" : payeeType === "PERSON" && method === "TELEBIRR" ? "TELEBIRR_MOBILE" : null;
export const usableDestinations = (method: string, options: DestinationOption[]) => options.filter((o) => routeAllowed(method, o.type));
/** What a form preselects: the default kind if the payee has it and the route allows it, otherwise nothing at all (DM8). */
export const defaultDestination = (payeeType: string, method: string, options: DestinationOption[]): string => {
  const want = preferred(payeeType, method);
  return usableDestinations(method, options).find((o) => o.type === want)?.id ?? "";
};
/** One-time payees are entered on the request: a business is paid to a short code and an individual to a mobile number, from a wallet only, unless the creator chooses otherwise. */
export const ONE_TIME_CLASSES: Record<string, string> = { BUSINESS: "Business", INDIVIDUAL: "Individual" };
export const defaultOneTime = (payeeClass: string, method: string): DestinationType | "" =>
  payeeClass === "BUSINESS" && routeAllowed(method, "TELEBIRR_SHORT_CODE") ? "TELEBIRR_SHORT_CODE" : payeeClass === "INDIVIDUAL" && routeAllowed(method, "TELEBIRR_MOBILE") ? "TELEBIRR_MOBILE" : "";
export interface OneTimeDetails { payee_class: string | null; bank: string | null; last4: string | null; mobile: string | null; short_code: string | null }
export const oneTimeLabel = (t: DestinationType | null, d: OneTimeDetails): string | null =>
  t === "BANK_ACCOUNT" ? (d.bank ? `${d.bank} ••••${d.last4 ?? ""}` : null) : t === "TELEBIRR_SHORT_CODE" ? (d.short_code ? `Telebirr short code ${d.short_code}` : null) : t === "TELEBIRR_MOBILE" ? (d.mobile ? `Telebirr ${d.mobile}` : null) : null;
/** SQL, over an alias of one_time_payees: the mobile number it can be paid on. An entry from before its own column is paid on its phone, if that is a mobile number. */
export const oneTimeMobileSql = (ot: string) => `CASE WHEN ${ot}.payee_class IS NOT NULL THEN ${ot}.telebirr_mobile WHEN ${ot}.phone ~ '^\\+251[79][0-9]{8}$' THEN ${ot}.phone END`;

/** R4: required, no whitespace, nothing more. */
export const validShortCode = (code: string) => code !== "" && !/[\s\u0085\u180e\u200b-\u200d\u2060\ufeff]/.test(code);

/** A version of a payee's details in words, masked. */
export const detailLabel = (v: { kind: string; bank_name: string | null; account_last4: string | null; telebirr_short_code?: string | null; telebirr_mobile?: string | null; telebirr_phone?: string | null }) =>
  v.kind === "BANK" ? `${v.bank_name} ••••${v.account_last4}` : v.kind === "TELEBIRR_SHORT_CODE" ? `Telebirr short code ${v.telebirr_short_code}` : `Telebirr ${v.telebirr_mobile ?? v.telebirr_phone}`;
/** SQL for the same label, over an alias of supplier_bank_details (mobile column telebirr_mobile) or person_payment_details (telebirr_phone). */
export const labelSql = (d: string, mobile: "telebirr_mobile" | "telebirr_phone") =>
  `CASE ${d}.kind WHEN 'BANK' THEN ${d}.bank_name || ' ••••' || ${d}.account_last4 WHEN 'TELEBIRR_SHORT_CODE' THEN 'Telebirr short code ' || ${d}.telebirr_short_code ELSE 'Telebirr ' || ${d}.${mobile} END`;
export const typeSql = (d: string) => `CASE ${d}.kind WHEN 'BANK' THEN 'BANK_ACCOUNT' WHEN 'TELEBIRR_SHORT_CODE' THEN 'TELEBIRR_SHORT_CODE' ELSE 'TELEBIRR_MOBILE' END`;
/** SQL for a bank account option's label: bank in English and Amharic, masked number, holder and branch. The full number never appears in a form (Phase 4). */
const bankOptionSql = (d: string) => `${d}.bank_name || COALESCE(' · ' || ${d}.bank_name_am, '') || ' ••••' || ${d}.account_last4 || COALESCE(' — ' || ${d}.account_holder, '') || COALESCE(', ' || ${d}.branch_name_en || ' branch', '')`;
/** A payee's current details as JSON: only current and active ones (each active bank account's current version). `id` is the payee's id in the surrounding query. */
export const optionsSql = (payee: "SUPPLIER" | "PERSON", id: string) => {
  const [table, owner, mobile, active] = payee === "SUPPLIER" ? ["supplier_bank_details", "supplier_id", "telebirr_mobile" as const, " AND o.is_active"] : ["person_payment_details", "person_id", "telebirr_phone" as const, " AND o.is_active"];   // people's accounts can be deactivated since Phase 3
  return `COALESCE((SELECT jsonb_agg(jsonb_build_object('id', o.id, 'type', ${typeSql("o")}, 'label', CASE WHEN o.kind = 'BANK' THEN ${bankOptionSql("o")} ELSE ${labelSql("o", mobile)} END, 'status', o.status,
    'account', CASE WHEN o.kind = 'BANK' THEN o.account_id END) ORDER BY o.kind, o.bank_name, o.version) FROM ${table} o WHERE o.${owner} = ${id} AND o.is_current${active}), '[]'::jsonb)`;
};

/** What the state of a request's destination means, for whoever has to act on it. */
export const DESTINATION_WARNING: Record<string, string> = {
  OUTDATED: "The payment details on this request are no longer the payee's current ones",
  DEACTIVATED: "The payment details on this request were deactivated",
};
