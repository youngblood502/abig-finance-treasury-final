"use client";
import * as React from "react";

/**
 * The tooltip layer of a chart: on hover or keyboard focus of any element inside the chart with data-tip, shows its lines (separated
 * by a newline) beside the pointer or the element. The marks already carry the same words as their accessible name, and every chart
 * has a table of its figures, so the tooltip is hidden from assistive technology.
 */
export function HoverTips({ children, className }: { children: React.ReactNode; className?: string }) {
  const root = React.useRef<HTMLDivElement>(null);
  const [tip, setTip] = React.useState<{ lines: string[]; x: number; y: number } | null>(null);
  React.useEffect(() => {
    const el = root.current;
    if (!el) return;
    const target = (e: Event) => (e.target instanceof Element ? e.target.closest("[data-tip]") : null);
    const place = (t: Element, x?: number, y?: number) => {
      const r = t.getBoundingClientRect();
      setTip({ lines: (t.getAttribute("data-tip") ?? "").split("\n"), x: x ?? r.left + r.width / 2, y: y ?? r.top });
    };
    const move = (e: MouseEvent) => { const t = target(e); if (t && el.contains(t)) place(t, e.clientX, e.clientY); else setTip(null); };
    const focus = (e: FocusEvent) => { const t = target(e); if (t && el.contains(t)) place(t); };
    const leave = () => setTip(null);
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") setTip(null); };
    el.addEventListener("mousemove", move); el.addEventListener("mouseleave", leave);
    el.addEventListener("focusin", focus); el.addEventListener("focusout", leave);
    window.addEventListener("scroll", leave, true); document.addEventListener("keydown", escape);
    return () => {
      el.removeEventListener("mousemove", move); el.removeEventListener("mouseleave", leave);
      el.removeEventListener("focusin", focus); el.removeEventListener("focusout", leave);
      window.removeEventListener("scroll", leave, true); document.removeEventListener("keydown", escape);
    };
  }, []);
  // Kept inside the window: flips to the left of the pointer near the right edge.
  const flip = tip !== null && typeof window !== "undefined" && tip.x > window.innerWidth - 240;
  return (
    <div ref={root} className={className}>
      {children}
      {tip && (
        <div aria-hidden="true" data-slot="chart-tooltip" style={{ left: tip.x, top: tip.y }}
          className={`pointer-events-none fixed z-50 -translate-y-[calc(100%+10px)] rounded-md border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md ${flip ? "-translate-x-full" : "-translate-x-1/2"}`}>
          {tip.lines.map((l, i) => <div key={i} className={i === 0 ? "font-semibold" : "tabular-nums text-muted-foreground"}>{l}</div>)}
        </div>
      )}
    </div>
  );
}
