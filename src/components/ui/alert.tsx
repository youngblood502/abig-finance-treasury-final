import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

const alertVariants = cva("flex gap-3 rounded-lg border border-l-4 p-3 text-sm text-foreground [&_a]:font-medium", {
  variants: {
    variant: {
      info: "border-info bg-info-soft",
      success: "border-success bg-success-soft",
      warning: "border-warning bg-warning-soft",
      danger: "border-destructive bg-destructive-soft",
      neutral: "border-border border-l-input bg-card",
    },
  },
  defaultVariants: { variant: "info" },
});

const ICONS = { info: Info, success: CircleCheck, warning: TriangleAlert, danger: CircleAlert, neutral: Info } as const;
const ICON_TONE = { info: "text-info", success: "text-success", warning: "text-warning", danger: "text-destructive", neutral: "text-muted-foreground" } as const;

export interface AlertProps extends Omit<React.ComponentProps<"div">, "title">, VariantProps<typeof alertVariants> {
  /** A short first line in bold. */
  title?: React.ReactNode;
  /** Buttons or links shown under the message. */
  actions?: React.ReactNode;
}

/**
 * A message that stays on the page until the page changes: the result of an action, a warning about the record, or what has to happen next.
 * Danger alerts are announced at once (role="alert"); the others politely (role="status"). Pass `role` to choose otherwise, for example
 * role="note" for guidance that should not be announced when the page opens.
 */
export function Alert({ variant = "info", title, actions, children, className, role, ...props }: AlertProps) {
  const v = variant ?? "info", Icon = ICONS[v];
  return (
    <div data-slot="alert" data-variant={v} role={role ?? (v === "danger" ? "alert" : "status")} className={cn(alertVariants({ variant: v }), className)} {...props}>
      <Icon className={cn("mt-0.5 size-4 shrink-0", ICON_TONE[v])} aria-hidden="true" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {title && <div className="font-semibold">{title}</div>}
        {children && <div className="min-w-0 break-words">{children}</div>}
        {actions && <div className="mt-1 flex flex-wrap gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export { alertVariants };
