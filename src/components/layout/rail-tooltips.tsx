"use client";
import * as React from "react";
import { isRail } from "./sidebar-state";

/**
 * Names each icon while the sidebar is a rail: on hover and on keyboard focus, beside the icon. It listens on the sidebar for any element
 * with data-rail-tip. Fixed positioning keeps it clear of the sidebar's scrolling. It is hidden from assistive technology: every link and
 * button already carries its name.
 */
export function RailTooltips() {
  const anchor = React.useRef<HTMLSpanElement>(null);
  const [tip, setTip] = React.useState<{ text: string; top: number; left: number } | null>(null);
  React.useEffect(() => {
    const root = anchor.current?.parentElement;
    if (!root) return;
    const show = (e: Event) => {
      const el = e.target instanceof Element ? e.target.closest("[data-rail-tip]") : null;
      if (!(el instanceof HTMLElement) || !root.contains(el) || !isRail()) return;
      const r = el.getBoundingClientRect();
      setTip({ text: el.dataset.railTip ?? "", top: r.top + r.height / 2, left: r.right + 8 });
    };
    const hide = (e: Event) => {
      const next = (e as MouseEvent | FocusEvent).relatedTarget;
      if (next instanceof Element && next.closest("[data-rail-tip]") && root.contains(next)) return;
      setTip(null);
    };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") setTip(null); };
    const clear = () => setTip(null);
    root.addEventListener("mouseover", show); root.addEventListener("focusin", show);
    root.addEventListener("mouseout", hide); root.addEventListener("focusout", hide);
    root.addEventListener("scroll", clear); root.addEventListener("click", clear); document.addEventListener("keydown", escape);
    return () => {
      root.removeEventListener("mouseover", show); root.removeEventListener("focusin", show);
      root.removeEventListener("mouseout", hide); root.removeEventListener("focusout", hide);
      root.removeEventListener("scroll", clear); root.removeEventListener("click", clear); document.removeEventListener("keydown", escape);
    };
  }, []);
  return (
    <span ref={anchor} className="contents">
      {tip && (
        <span aria-hidden="true" data-slot="rail-tooltip" style={{ top: tip.top, left: tip.left }}
          className="pointer-events-none fixed z-50 -translate-y-1/2 rounded-md border bg-popover px-2 py-1 text-xs font-medium whitespace-nowrap text-popover-foreground shadow-md">
          {tip.text}
        </span>
      )}
    </span>
  );
}
