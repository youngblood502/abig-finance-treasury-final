"use client";
import * as React from "react";
import { useRouter } from "next/navigation";

// One unread count for the whole screen (bell, sidebar, Notifications page), kept current without reloading.
//
//   * Every 30 seconds while the page is visible, on focus, and at once when another tab changes something, the browser asks
//     /api/notifications/state for the unread count and a token that changes whenever the person's notifications change. That check never counts
//     as activity, so a screen left alone still reaches the 30-minute idle sign-out.
//   * When the token changed, the counters change at once and the lists are drawn again by the server (router.refresh), with no click or key
//     press needed. The address is unchanged, so the view, filters, search and page stay; the browser keeps the scroll position, what is typed in
//     a field and an open menu, because only what the server draws is replaced.
//   * That redraw is not activity either: just before it, the browser sets the short-lived cookie PASSIVE_COOKIE, and getSession() then checks the
//     session without moving its idle clock (lib/session.ts). The cookie is removed when the redraw has arrived, at the person's next click or key
//     press, and after 15 seconds at most. It can only make a session end sooner, never later.
//   * After an action here (read, clear, restore), the server draws the page again; the new token is announced to the other tabs.

let unread: number | null = null;
const listeners = new Set<() => void>();
const set = (n: number) => { if (n !== unread) { unread = n; listeners.forEach((l) => l()); } };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
/** The live unread count, or null before the bell has reported one (the server's count is used until then). */
export const useLiveUnread = () => React.useSyncExternalStore(subscribe, () => unread, () => null);

export const POLL_MS = 30_000;
const CHANNEL = "abig-notifications";
const PASSIVE_COOKIE = "abig_passive";
const passive = (on: boolean) => { document.cookie = `${PASSIVE_COOKIE}=${on ? "1" : ""}; path=/; max-age=${on ? 15 : 0}; samesite=strict${location.protocol === "https:" ? "; secure" : ""}`; };

/** Keeps the counters and lists current. `version` and `count` are what the server drew the page with. */
export function useNotificationRefresh(version: string, count: number) {
  const router = useRouter();
  const seen = React.useRef(version);

  React.useEffect(() => { set(count); }, [count]);
  React.useEffect(() => {
    // A new drawing from the server: it is current, so a passive redraw is over. Tell the other tabs.
    seen.current = version; passive(false);
    if (typeof BroadcastChannel !== "undefined") { const c = new BroadcastChannel(CHANNEL); c.postMessage(version); c.close(); }
  }, [version]);

  React.useEffect(() => {
    let busy = false, stopped = false;
    const check = async () => {
      if (busy || stopped || document.visibilityState !== "visible") return;
      busy = true;
      try {
        const r = await fetch("/api/notifications/state", { cache: "no-store", credentials: "same-origin" });
        if (!r.ok) return;
        const s = (await r.json()) as { unread: number; version: string };
        set(s.unread);
        if (s.version !== seen.current) { seen.current = s.version; passive(true); router.refresh(); }
      } catch { /* offline or signed out: try again later */ } finally { busy = false; }
    };
    const onInput = () => passive(false);   // the person is here: their next request counts as activity
    const onVisible = () => { if (document.visibilityState === "visible") void check(); };
    const timer = window.setInterval(check, POLL_MS);
    const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(CHANNEL) : null;
    if (channel) channel.onmessage = (e) => { if (e.data !== seen.current) void check(); };
    window.addEventListener("focus", onVisible); document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pointerdown", onInput, true); window.addEventListener("keydown", onInput, true);
    return () => {
      stopped = true; window.clearInterval(timer); channel?.close();
      window.removeEventListener("focus", onVisible); document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pointerdown", onInput, true); window.removeEventListener("keydown", onInput, true);
    };
  }, [router]);
}
