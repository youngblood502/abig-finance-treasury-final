import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { hashPassword } from "../../ops/hash.mjs";
import { rows, user } from "../helpers";
import { signIn, startApp, type App } from "./app";

// The theme script in app/layout.tsx: a saved dark theme and a saved sidebar width are on <html>
// before the page is drawn, so there is no white flash and the sidebar does not jump; and the pages raise no error or hydration warning.
vi.setConfig({ testTimeout: 180_000, hookTimeout: 300_000 });
let app: App;
beforeAll(async () => { app = await startApp("abig_test_e2e_theme_script"); });
afterAll(async () => { await app?.stop(); });

// Recorded from the very start of each document: when <body> first exists, when the app's frame first exists, the first frame drawn, and every layout shift.
const PROBE = String.raw`(() => {
  const rec = window.__first = { body: null, shell: null, paint: null, shifts: 0 };
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) rec.shifts += e.value; }).observe({ type: "layout-shift", buffered: true }); } catch {}
  const check = () => {
    const d = document.documentElement; if (!d) return;   // the probe starts before the document has its <html>
    if (!rec.body && document.body) rec.body = { theme: d.dataset.theme ?? null, sidebar: d.dataset.sidebar ?? null };
    const s = document.querySelector('[data-slot="app-shell"]');
    if (!rec.shell && s) rec.shell = { cols: getComputedStyle(s).gridTemplateColumns.split(" ")[0], theme: d.dataset.theme ?? null };
  };
  new MutationObserver(check).observe(document, { childList: true, subtree: true });
  requestAnimationFrame(() => { check(); const d = document.documentElement; rec.paint = { theme: d.dataset.theme ?? null, bg: document.body ? getComputedStyle(document.body).backgroundColor : null }; });
})();`;

it("the theme script is in the page's <head>, served as code the browser runs as soon as it reads it", async () => {
  const html = await (await fetch(app.base + "/login")).text();
  const head = html.slice(0, html.indexOf("<body"));
  // Every <script> in <head> that mentions the saved theme, as served: for the report, and to see whether it runs at once.
  const scripts = [...head.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].filter((m) => m[2].includes("abig-theme"));
  console.log("THEME_SCRIPT_AS_SERVED", JSON.stringify(scripts.map((m) => ({ attrs: m[1].trim(), code: m[2].slice(0, 300) }))));
  expect(scripts.length, "the theme code in <head>").toBeGreaterThan(0);
  // Runs as it is read: an inline script (no src, async, defer or module) whose text is the code itself, not data handed to a loader.
  expect(scripts.some((m) => !/\b(src|async|defer)\b|type="module"/.test(m[1]) && m[2].includes('localStorage.getItem("abig-theme")'))).toBe(true);
});

it("a saved dark theme and a collapsed sidebar are there from the first frame: no white flash, no jump, no layout shift", async () => {
  const password = randomBytes(24).toString("base64url");
  const [m] = await rows(app.owner, "UPDATE users SET password_hash=$2 WHERE id=$1 RETURNING email", [user.dawit, await hashPassword(password)]);
  const p = await app.browser.person(app.base);
  await p.onNewDocument(PROBE);
  await signIn(p, m.email, password);
  await p.js(`localStorage.setItem("abig-theme", "dark"); localStorage.setItem("abig-sidebar", "collapsed")`);
  for (const path of ["/", "/requests", "/account/password"]) {
    await p.go(path);
    await p.until("the frame", () => p.js<boolean>(`!!window.__first.shell && !!window.__first.paint`));
    await new Promise((r) => setTimeout(r, 1500));
    const first = await p.js<{ body: { theme: string; sidebar: string }; shell: { cols: string; theme: string }; paint: { theme: string; bg: string }; shifts: number }>("window.__first");
    const now = await p.js<{ bg: string; cols: string; width: number }>(`({ bg: getComputedStyle(document.body).backgroundColor, cols: getComputedStyle(document.querySelector('[data-slot="app-shell"]')).gridTemplateColumns.split(" ")[0], width: innerWidth })`);
    expect(now.width, "a wide window, where the saved sidebar width applies").toBeGreaterThanOrEqual(1024);
    expect(first.body, path).toEqual({ theme: "dark", sidebar: "collapsed" });       // before anything in <body> is drawn
    expect(first.paint.theme, path).toBe("dark");
    expect(first.paint.bg, path).toBe(now.bg);                                       // the first frame already has the dark background
    expect(now.bg, path).not.toBe("rgb(255, 255, 255)");
    expect(first.shell, path).toEqual({ cols: now.cols, theme: "dark" });             // the sidebar's width when the frame appears is its final width
    expect(now.cols, path).toBe("72px");                                             // 4.5rem: collapsed
    expect(first.shifts, path).toBeLessThan(0.01);
  }
  // With nothing saved: the light theme and the default width, as before.
  await p.js(`localStorage.clear()`);
  await p.go("/");
  await p.until("the frame", () => p.js<boolean>(`!!window.__first.paint`));
  expect(await p.js("window.__first.body")).toEqual({ theme: null, sidebar: null });
});

it("the pages raised no error or hydration warning in the browser", () => {
  expect(app.browser.problems.filter((x) => !/React DevTools|favicon|Failed to load resource/.test(x))).toEqual([]);
});
