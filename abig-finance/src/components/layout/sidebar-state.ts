"use client";

/** Where the person's sidebar choice is kept, read again before the first paint by the script in app/layout.tsx. */
export const SIDEBAR_KEY = "abig-sidebar";
export type SidebarChoice = "expanded" | "collapsed";

/** Whether the desktop sidebar is showing as a rail of icons right now (the same rule as the `rail:` variant in globals.css). */
export function isRail(): boolean {
  if (typeof window === "undefined") return false;
  const choice = document.documentElement.dataset.sidebar;
  if (window.matchMedia("(min-width: 64rem)").matches) return choice === "collapsed";
  if (window.matchMedia("(min-width: 48rem)").matches) return choice !== "expanded";
  return false;
}

/** Applies a choice at once and keeps it for later visits. Private browsing may refuse to keep it; it then lasts until the page closes. */
export function chooseSidebar(choice: SidebarChoice) {
  document.documentElement.dataset.sidebar = choice;
  try { localStorage.setItem(SIDEBAR_KEY, choice); } catch { /* not kept */ }
}
