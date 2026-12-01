"use client";
import * as React from "react";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { chooseSidebar, isRail } from "./sidebar-state";

/**
 * Expands or collapses the desktop sidebar. Which icon shows is decided by CSS (the `rail:` variant), so it is right from the first paint;
 * the label and aria-expanded follow once the page is running, and again when the window crosses a size.
 */
export function SidebarToggle() {
  const [rail, setRail] = React.useState<boolean | null>(null);
  React.useEffect(() => {
    const sync = () => setRail(isRail());
    sync();
    // Animate width changes only from now on, so loading a page never slides the sidebar in.
    document.querySelector('[data-slot="app-shell"]')?.classList.add("sidebar-ready");
    const queries = ["(min-width: 48rem)", "(min-width: 64rem)"].map((q) => window.matchMedia(q));
    queries.forEach((q) => q.addEventListener("change", sync));
    return () => queries.forEach((q) => q.removeEventListener("change", sync));
  }, []);
  const toggle = () => { chooseSidebar(isRail() ? "expanded" : "collapsed"); setRail(isRail()); };
  const label = rail === null ? "Collapse or expand the sidebar" : rail ? "Expand the sidebar" : "Collapse the sidebar";
  return (
    <button type="button" data-slot="sidebar-toggle" onClick={toggle} aria-label={label} aria-expanded={rail === null ? undefined : !rail} aria-controls="app-sidebar" data-rail-tip={label}
      className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent p-0 text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring">
      <PanelLeftClose className="size-4 rail:hidden" aria-hidden="true" />
      <PanelLeftOpen className="hidden size-4 rail:block" aria-hidden="true" />
    </button>
  );
}
