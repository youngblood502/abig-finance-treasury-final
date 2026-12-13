"use client";
import * as React from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { CircleAlert } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { formResult, INLINE_COOKIE, isSensitive, validationMessage, type FormResult } from "@/lib/form-validation";

/**
 * Every form in the app. It posts exactly what a plain <form> posts, to the same server action, and adds:
 * - the browser's checks (required, type, min, max, step, length, pattern) shown under each field in the app's own words, with a red border,
 *   instead of the browser's bubble; the first problem is focused, and each message updates or goes as the field is corrected;
 * - the server's refusal shown inside this form: under the field it names (and focused), otherwise at the top of the form;
 * - what was typed is kept when the server refuses it, except passwords and one-time codes; a form that succeeds is cleared as before.
 * Duplicate submissions stay blocked by SubmitButton's lock. Rules, permissions and messages stay on the server: it checks everything again.
 */

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
type FormAction = (formData: FormData) => unknown;
type FormEvents = React.ComponentProps<"form">;
type SubmitEv = Parameters<NonNullable<FormEvents["onSubmit"]>>[0];
type ChangeEv = Parameters<NonNullable<FormEvents["onChange"]>>[0];
type ResetEv = Parameters<NonNullable<FormEvents["onReset"]>>[0];
interface FieldProblem { el: Control; message: string; server: boolean }

// A refusal often changes what the page offers: the page is drawn again and the form that showed the message may be gone with it (a dialog
// whose button is no longer offered, say) before the person has done anything. The message must not go with it: FormMessageFallback, above
// every page, shows it instead. A form the person closes themselves (Cancel) after a refusal does not.
const orphanListeners = new Set<(message: string | null) => void>();   // null: a new submission, the old message goes
const ORPHAN_MS = 10_000;

/** Above every page: a refusal whose form has disappeared from the page since it was shown. It goes when the person moves to another page. */
export function FormMessageFallback() {
  const path = usePathname();
  const [message, setMessage] = React.useState<{ text: string; path: string } | null>(null);
  React.useEffect(() => {
    const show = (text: string | null) => setMessage(text === null ? null : { text, path: location.pathname });
    orphanListeners.add(show);
    return () => { orphanListeners.delete(show); };
  }, []);
  if (!message || path !== message.path) return null;
  return <Alert variant="danger" data-slot="form-error-fallback" className="mb-4">{message.text}</Alert>;
}

const FormRunner = React.createContext<{ run: (action: FormAction, formData: FormData) => Promise<void> } | null>(null);
/** For a submit button with its own formAction: sends it through the form, so its result is shown the same way. */
export const useFormRunner = () => React.useContext(FormRunner);

const isControl = (e: Element | null | undefined): e is Control => e instanceof HTMLInputElement || e instanceof HTMLSelectElement || e instanceof HTMLTextAreaElement;
const visible = (e: Element) => e.getClientRects().length > 0;
const typeOf = (el: Control) => (el instanceof HTMLInputElement ? el.type : el instanceof HTMLSelectElement ? "select" : "textarea");

/** The message for a control that fails the browser's checks, or null. */
export function problemOf(el: Control): string | null {
  if (!el.willValidate || el.validity.valid) return null;
  const input = el instanceof HTMLInputElement ? el : null;
  return validationMessage(el.validity, {
    tag: el.tagName, type: input?.type, min: input?.min, max: input?.max, step: input?.step,
    minLength: input?.minLength ?? (el instanceof HTMLTextAreaElement ? el.minLength : undefined),
    maxLength: input?.maxLength ?? (el instanceof HTMLTextAreaElement ? el.maxLength : undefined),
    title: el.title, custom: el.validity.customError ? el.validationMessage : undefined,
  });
}

/** Where a field's message goes: the field's box (label.f, .f or [data-field]), its fieldset for radio buttons, otherwise its parent. */
function boxOf(el: Control): Element | null {
  return el.closest(".f, [data-field]") ?? (el instanceof HTMLInputElement && el.type === "radio" ? el.closest("fieldset") : null) ?? el.parentElement;
}

/** The control a field name refers to, as the person sees it: a hidden input's visible partner in the same box (amounts, searchable lists). */
function controlNamed(form: HTMLFormElement, name: string): Control | null {
  const item = form.elements.namedItem(name);
  const first = item instanceof RadioNodeList ? item[0] : item;
  if (!isControl(first as Element)) return null;
  const el = first as Control;
  if (el instanceof HTMLInputElement && el.type === "hidden") {
    const partner = boxOf(el)?.querySelector<Control>("input:not([type=hidden]), select, textarea");
    return partner ?? null;
  }
  return el;
}

function check(form: HTMLFormElement): FieldProblem[] {
  const found: FieldProblem[] = [], radios = new Set<string>();
  for (const e of Array.from(form.elements)) {
    if (!isControl(e) || e.disabled || (e instanceof HTMLInputElement && e.type === "hidden")) continue;
    if (e instanceof HTMLInputElement && e.type === "radio") { if (radios.has(e.name)) continue; radios.add(e.name); }
    const message = problemOf(e);
    if (message) found.push({ el: e, message, server: false });
  }
  return found;
}

function focusField(el: Control) {
  for (let d = el.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.open = true;
  el.focus();
  if (!visible(el)) boxOf(el)?.scrollIntoView({ block: "center" });
}

export type FormProps = Omit<React.ComponentProps<"form">, "action"> & {
  /** The server action, or a URL for a plain GET form (a filter). */
  action?: FormAction | string;
};

export function Form({ action, onSubmit, onReset, onChange, noValidate, className, children, ref, ...props }: FormProps) {
  const own = React.useRef<HTMLFormElement | null>(null);
  const alertRef = React.useRef<HTMLDivElement | null>(null);
  const base = React.useId();
  const [problems, setProblems] = React.useState<FieldProblem[]>([]);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [ready, setReady] = React.useState(false);      // the browser's own checks stay on until this script runs
  const refused = React.useRef(false);                  // the last send was refused: React must not clear what was typed
  const marked = React.useRef(new Map<Control, string | null>());
  const shown = React.useRef<{ text: string; at: number } | null>(null);   // the last refusal this form showed
  // The form leaves the page soon after showing a refusal (the page no longer offers it): the message moves above the page.
  React.useEffect(() => () => {
    const s = shown.current;
    if (s && Date.now() - s.at < ORPHAN_MS) for (const l of orphanListeners) l(s.text);
  }, []);
  const validate = !noValidate;
  React.useEffect(() => setReady(true), []);
  // A refusal for the whole form takes the focus once it is drawn, so it is read out and the person starts from it.
  const focusAlert = React.useRef(false);
  React.useEffect(() => { if (formError && focusAlert.current) { focusAlert.current = false; alertRef.current?.focus(); } }, [formError]);

  const idOf = (i: number) => `${base}-problem-${i}`;
  // The field itself says it is invalid, and which message describes it; both are undone when the problem goes.
  React.useLayoutEffect(() => {
    const now = new Map(problems.map((p, i) => [p.el, idOf(i)] as const));
    for (const [el, before] of marked.current) {
      if (now.has(el)) continue;
      el.removeAttribute("aria-invalid");
      if (before === null) el.removeAttribute("aria-describedby"); else el.setAttribute("aria-describedby", before);
      marked.current.delete(el);
    }
    for (const [el, id] of now) {
      if (!marked.current.has(el)) marked.current.set(el, el.getAttribute("aria-describedby"));
      const before = marked.current.get(el);
      el.setAttribute("aria-invalid", "true");
      el.setAttribute("aria-describedby", [before, id].filter(Boolean).join(" "));
    }
  });

  const show = React.useCallback((r: FormResult) => {
    const form = own.current;
    if (!form || !r.err) return;
    shown.current = { text: r.err, at: Date.now() };
    // Once the person does anything (a click, a key), they have had the message: closing the form after that is their choice.
    const seen = () => { shown.current = null; window.removeEventListener("pointerdown", seen, true); window.removeEventListener("keydown", seen, true); };
    window.addEventListener("pointerdown", seen, true); window.addEventListener("keydown", seen, true);
    for (const e of Array.from(form.elements)) if (isControl(e) && e instanceof HTMLInputElement && isSensitive({ type: e.type, autocomplete: e.getAttribute("autocomplete") ?? "" })) e.value = "";
    const el = r.field ? controlNamed(form, r.field) : null;
    if (el && visible(el)) {
      setProblems((ps) => [...ps.filter((p) => p.el !== el), { el, message: r.err!, server: true }]);
      requestAnimationFrame(() => focusField(el));
    } else {
      setFormError(r.err);
      focusAlert.current = true;
    }
  }, []);

  const run = React.useCallback(async (a: FormAction, formData: FormData) => {
    for (const l of orphanListeners) l(null);
    setFormError(null);
    setProblems((ps) => ps.filter((p) => !p.server));
    // Tells the server this form shows its own errors (lib/flash.ts finish); a short-lived marker, read once.
    document.cookie = `${INLINE_COOKIE}=1; path=/; max-age=30; samesite=strict`;
    const r = formResult(await a(formData));
    refused.current = !!r?.err;
    if (r?.err) show(r);
  }, [show]);
  const runner = React.useMemo(() => ({ run }), [run]);

  const submit = (e: SubmitEv) => {
    shown.current = null;
    const submitter = (e.nativeEvent as unknown as SubmitEvent).submitter as HTMLButtonElement | HTMLInputElement | null;
    refused.current = false;
    if (validate && !submitter?.formNoValidate) {
      const found = check(e.currentTarget);
      if (found.length) {
        e.preventDefault();                    // nothing is sent
        setFormError(null);
        setProblems(found);
        focusField(found[0].el);
        return;
      }
    }
    setProblems([]);
    onSubmit?.(e);
  };

  // As a field is corrected its message updates, or goes; a refusal from the server goes as soon as that field is changed.
  const edited = (e: ChangeEv) => {
    const t = e.target as Element;
    if (isControl(t)) {
      setProblems((ps) => {
        const i = ps.findIndex((p) => p.el === t || (t instanceof HTMLInputElement && t.type === "radio" && p.el instanceof HTMLInputElement && p.el.name === t.name));
        if (i < 0) return ps;
        const message = ps[i].server ? null : problemOf(ps[i].el);
        if (message === ps[i].message) return ps;
        const next = ps.slice();
        if (message) next[i] = { ...ps[i], message }; else next.splice(i, 1);
        return next;
      });
    }
    onChange?.(e);
  };

  const reset = (e: ResetEv) => {
    // React clears a form once its action has finished (with form.reset(), which the browser reports like a Reset button). After a refusal
    // that one reset is cancelled, so the person can correct what they typed; any later reset, a Reset button's included, goes ahead.
    if (refused.current) e.preventDefault();
    else { setProblems([]); setFormError(null); }
    refused.current = false;
    onReset?.(e);
  };

  const setRef = (el: HTMLFormElement | null) => {
    own.current = el;
    if (typeof ref === "function") ref(el); else if (ref) ref.current = el;
  };

  return (
    <FormRunner.Provider value={runner}>
      <form ref={setRef} action={typeof action === "function" ? (fd: FormData) => run(action, fd) : action} noValidate={(ready && validate) || noValidate}
        onSubmit={submit} onReset={reset} onChange={edited} className={className} {...props}>
        {formError && (
          <Alert ref={alertRef} tabIndex={-1} variant="danger" data-slot="form-error" className="col-span-full w-full basis-full outline-none">{formError}</Alert>
        )}
        {children}
      </form>
      {problems.map((p, i) => {
        const box = p.el.isConnected ? boxOf(p.el) : null;
        return box && createPortal(
          <span id={idOf(i)} data-slot="field-error" className="field-error" role={p.server ? "alert" : undefined}>
            <CircleAlert aria-hidden="true" />{p.message}
          </span>, box, idOf(i));
      })}
    </FormRunner.Provider>
  );
}
