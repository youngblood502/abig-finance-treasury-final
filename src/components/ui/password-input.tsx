"use client";
import * as React from "react";
import { Eye, EyeOff } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A password box with a button inside it that shows or hides what was typed. Hidden by default; each box has its own button. The button is a
 * plain button (type="button"): it never sends the form and never changes the value. It is reached with Tab and works with Enter or Space,
 * says what it does ("Show password" / "Hide password") and whether it is on (aria-pressed).
 */
export function PasswordInput({ className, id: given, ref, ...props }: Omit<React.ComponentProps<"input">, "type">) {
  const auto = React.useId(), id = given ?? auto;
  const [shown, setShown] = React.useState(false);
  const Icon = shown ? EyeOff : Eye;
  return (
    <span data-slot="password-input" className="relative block w-full">
      <input ref={ref} id={id} type={shown ? "text" : "password"} autoCapitalize="none" autoCorrect="off" spellCheck={false} {...props} className={cn("w-full !pr-10", className)} />
      <button type="button" data-slot="password-toggle" aria-controls={id} aria-pressed={shown} aria-label={shown ? "Hide password" : "Show password"}
        title={shown ? "Hide password" : "Show password"} onClick={() => setShown((s) => !s)}
        className="absolute inset-y-0 right-0 flex w-10 cursor-pointer items-center justify-center rounded-r-md border-0 bg-transparent p-0 text-muted-foreground hover:text-foreground focus-visible:text-foreground">
        <Icon className="size-4" aria-hidden="true" />
      </button>
    </span>
  );
}

/**
 * A labelled password field in the app's field markup (.f). The label sits outside the box and its button, so the field's name is only the
 * label's words (a button inside a <label> would add "Show password" to it).
 */
export function PasswordField({ label, className, id: given, ...props }: Omit<React.ComponentProps<"input">, "type"> & { label: React.ReactNode }) {
  const auto = React.useId(), id = given ?? auto;
  return (
    <div className={cn("f", className)} data-field="">
      <label htmlFor={id}>{label}</label>
      <PasswordInput id={id} {...props} />
    </div>
  );
}
