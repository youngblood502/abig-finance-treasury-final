// What a form field says when it is not filled in correctly, worked out from the browser's own checks (required, type, min, max, step,
// minLength, maxLength, pattern) so every form words the same problem the same way. Used by components/ui/form.tsx; kept free of the
// browser so it can be tested on its own.

export type Validity = Pick<ValidityState, "valueMissing" | "typeMismatch" | "patternMismatch" | "tooLong" | "tooShort" | "rangeUnderflow" | "rangeOverflow" | "stepMismatch" | "badInput" | "customError">;

/** What the message needs to know about the control. */
export interface ControlInfo {
  tag: string;                       // input, select, textarea
  type?: string;                     // the input's type
  min?: string; max?: string; step?: string;
  minLength?: number; maxLength?: number;
  title?: string;                    // a pattern's description, as the page wrote it
  custom?: string;                   // a message the page set with setCustomValidity
}

const amount = (v: string | undefined) => {
  const n = Number(v);
  return Number.isFinite(n) ? n.toLocaleString("en-US", { maximumFractionDigits: 2 }) : v;
};

/** The message for a control that fails its checks; null when it passes them. */
export function validationMessage(v: Validity, c: ControlInfo): string | null {
  const tag = c.tag.toLowerCase(), type = (c.type ?? "").toLowerCase();
  const dateLike = type === "date" || type === "datetime-local" || type === "month" || type === "week" || type === "time";
  if (v.customError && c.custom) return c.custom;
  if (v.valueMissing) {
    if (tag === "select") return "Choose an option.";
    if (type === "checkbox") return "Tick this box to continue.";
    if (type === "radio") return "Choose one of the options.";
    if (type === "file") return "Choose a file.";
    if (dateLike) return "Enter a date.";
    return "This field is required.";
  }
  if (v.badInput) return type === "number" ? "Enter a number." : dateLike ? "Enter a valid date." : "Check what you entered.";
  if (v.typeMismatch) {
    if (type === "email") return "Enter a valid email address, like name@example.com.";
    if (type === "url") return "Enter a full web address, starting with https://.";
    return "Check the format.";
  }
  if (v.tooShort) return `Use at least ${c.minLength} characters.`;
  if (v.tooLong) return `Use no more than ${c.maxLength} characters.`;
  if (v.rangeUnderflow) return dateLike ? `Choose ${c.min} or later.` : `Enter ${amount(c.min)} or more.`;
  if (v.rangeOverflow) return dateLike ? `Choose ${c.max} or earlier.` : `Enter ${amount(c.max)} or less.`;
  if (v.stepMismatch) {
    const step = Number(c.step);
    if (step === 1) return "Enter a whole number.";
    if (step === 0.01) return "Use no more than two decimal places.";
    return `Enter a multiple of ${c.step}.`;
  }
  if (v.patternMismatch) return c.title?.trim() || "Check the format.";
  if (v.customError) return "Check what you entered.";
  return null;
}

/** A field whose value is not kept after the server refuses the form: passwords and one-time codes. */
export function isSensitive(c: { type?: string; autocomplete?: string }): boolean {
  return (c.type ?? "").toLowerCase() === "password" || /\bone-time-code\b/.test(c.autocomplete ?? "");
}

/**
 * Set by the browser's Form (components/ui/form.tsx) just before it sends a form: it shows an error inside that form itself, under the field
 * it names, so lib/flash.ts finish returns the error to it instead of leaving it for the page's banner. Only where a message shows depends on it.
 */
export const INLINE_COOKIE = "abig_inline_form";

/** The result a form action gives back to the form that sent it (see lib/flash.ts finish). Anything else counts as no message. */
export type FormResult = { msg?: string; err?: string; field?: string };
export function formResult(r: unknown): FormResult | null {
  if (!r || typeof r !== "object") return null;
  const o = r as Record<string, unknown>;
  if (typeof o.err === "string") return { err: o.err, field: typeof o.field === "string" && o.field ? o.field : undefined };
  if (typeof o.msg === "string") return { msg: o.msg };
  return null;
}
