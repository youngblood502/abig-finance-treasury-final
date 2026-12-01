"use client";
import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Form primitives. FormField gives its control an id, links the hint and the error to it (aria-describedby), marks it invalid and
 * shows whether it is required or optional. The controls post exactly what a plain <input>, <select> or <textarea> with the same
 * `name` would, so a server action reads them unchanged. Validation stays where it is: the browser's own checks and the server.
 */
interface FieldContext { id: string; describedBy?: string; invalid: boolean; required: boolean }
const Ctx = React.createContext<FieldContext | null>(null);

export const controlClass = "w-full min-w-0 rounded-md border border-input bg-field px-3 py-2 text-sm text-foreground shadow-none outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-destructive aria-[invalid=true]:ring-destructive/30";

export interface FormFieldProps { label: React.ReactNode; hint?: React.ReactNode; error?: React.ReactNode; required?: boolean; optional?: boolean; id?: string; className?: string; children: React.ReactNode }

export function FormField({ label, hint, error, required = false, optional = false, id: given, className, children }: FormFieldProps) {
  const auto = React.useId(), id = given ?? auto, hintId = `${id}-hint`, errorId = `${id}-error`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(" ") || undefined;
  return (
    <Ctx.Provider value={{ id, describedBy, invalid: !!error, required }}>
      <div data-slot="form-field" className={cn("flex min-w-0 flex-col gap-1.5", className)}>
        <label htmlFor={id} className="text-sm font-medium text-foreground">
          {label}
          {required && <span className="ml-0.5 text-destructive" aria-hidden="true">*</span>}
          {optional && !required && <span className="ml-1 text-xs font-normal text-muted-foreground">(optional)</span>}
        </label>
        {children}
        {hint && <p id={hintId} className="m-0 text-xs text-muted-foreground">{hint}</p>}
        {error && <p id={errorId} className="m-0 text-xs font-medium text-destructive">{error}</p>}
      </div>
    </Ctx.Provider>
  );
}

/** The attributes a control takes from its FormField, unless the caller set them itself. */
function useFieldProps<P extends { id?: string; required?: boolean; "aria-describedby"?: string; "aria-invalid"?: React.AriaAttributes["aria-invalid"] }>(props: P): P {
  const f = React.useContext(Ctx);
  if (!f) return props;
  return { ...props, id: props.id ?? f.id, required: props.required ?? (f.required || undefined), "aria-describedby": props["aria-describedby"] ?? f.describedBy, "aria-invalid": props["aria-invalid"] ?? (f.invalid || undefined) };
}

export const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(function Input({ className, ...props }, ref) {
  return <input ref={ref} data-slot="input" {...useFieldProps(props)} className={cn(controlClass, "h-9", className)} />;
});

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.ComponentProps<"textarea">>(function Textarea({ className, ...props }, ref) {
  return <textarea ref={ref} data-slot="textarea" {...useFieldProps(props)} className={cn(controlClass, "min-h-20", className)} />;
});

export const Select = React.forwardRef<HTMLSelectElement, React.ComponentProps<"select">>(function Select({ className, ...props }, ref) {
  return <select ref={ref} data-slot="select" {...useFieldProps(props)} className={cn(controlClass, "h-9 cursor-pointer pr-8", className)} />;
});

/** A checkbox with its label beside it; the hint, if any, sits under the label. */
export const Checkbox = React.forwardRef<HTMLInputElement, Omit<React.ComponentProps<"input">, "type"> & { label: React.ReactNode; hint?: React.ReactNode }>(function Checkbox({ label, hint, className, id: given, ...props }, ref) {
  const auto = React.useId(), id = given ?? auto;
  return (
    <div data-slot="checkbox" className={cn("flex items-start gap-2", className)}>
      <input ref={ref} id={id} type="checkbox" aria-describedby={hint ? `${id}-hint` : undefined} className="mt-0.5 size-4 shrink-0 cursor-pointer accent-primary" {...props} />
      <div className="flex flex-col gap-0.5">
        <label htmlFor={id} className="cursor-pointer text-sm text-foreground">{label}</label>
        {hint && <p id={`${id}-hint`} className="m-0 text-xs text-muted-foreground">{hint}</p>}
      </div>
    </div>
  );
});

/** A set of radio buttons under one legend. */
export function RadioGroup({ legend, name, options, value, defaultValue, onChange, required, hint, className }: {
  legend: React.ReactNode; name: string; options: { value: string; label: React.ReactNode; disabled?: boolean }[]; value?: string; defaultValue?: string;
  onChange?: (value: string) => void; required?: boolean; hint?: React.ReactNode; className?: string;
}) {
  const id = React.useId();
  return (
    <fieldset data-slot="radio-group" aria-describedby={hint ? `${id}-hint` : undefined} className={cn("m-0 flex min-w-0 flex-col gap-2 border-0 p-0", className)}>
      <legend className="mb-1 p-0 text-sm font-medium text-foreground">{legend}{required && <span className="ml-0.5 text-destructive" aria-hidden="true">*</span>}</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {options.map((o) => (
          <label key={o.value} className={cn("flex cursor-pointer items-center gap-2 text-sm", o.disabled && "cursor-not-allowed opacity-60")}>
            <input type="radio" name={name} value={o.value} disabled={o.disabled} required={required} className="size-4 cursor-pointer accent-primary"
              {...(value !== undefined ? { checked: value === o.value, onChange: () => onChange?.(o.value) } : { defaultChecked: defaultValue === o.value, onChange: () => onChange?.(o.value) })} />
            {o.label}
          </label>
        ))}
      </div>
      {hint && <p id={`${id}-hint`} className="m-0 text-xs text-muted-foreground">{hint}</p>}
    </fieldset>
  );
}

/** An error summary for the top of a long form: names each problem, so nobody has to hunt for it. */
export function FormErrorSummary({ title = "Please correct the following", errors }: { title?: string; errors: string[] }) {
  if (errors.length === 0) return null;
  return (
    <div role="alert" data-slot="form-error-summary" className="rounded-lg border border-l-4 border-destructive bg-destructive-soft p-3 text-sm text-foreground">
      <p className="m-0 font-semibold">{title}</p>
      <ul className="m-0 mt-1 pl-5">{errors.map((e) => <li key={e}>{e}</li>)}</ul>
    </div>
  );
}
