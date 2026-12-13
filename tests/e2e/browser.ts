import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Drives the Chrome or Edge installed on this machine over its DevTools protocol, with real mouse clicks and typed text. No package is installed for it.
// Each person gets a browser context of their own, so each has their own cookies and signs in separately.
const BROWSERS = [process.env.E2E_BROWSER, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/google-chrome", "/usr/bin/chromium"];
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Runs in every page before its own scripts, and only explains a hydration mismatch (React error #418), which "the pages raised no error in
// the browser" would otherwise report as a bare minified error with no page and no cause. React reports #418 through reportError (an uncaught
// "error" event), so the probe listens there and on console.error. It keeps a copy of the page as the server sent it (taken when the document
// has been parsed) and the changes made to the document before React hydrated it. #418 means the element structure differed, so on #418 it
// walks the server copy and the live page side by side and logs where their child elements (tag, id, data-slot) first diverge: the part React
// had to render again, which names the mismatched component. It changes nothing on the page; its line is one more browser error, so a
// mismatch still fails the test.
const HYDRATION_PROBE = String.raw`(() => {
  const t0 = performance.now(), seen = [];
  let server = null, reported = false;
  const hydrated = () => !!document.body && Object.keys(document.body).some((k) => k.startsWith("__react"));
  const name = (n) => n.nodeType === 1 ? n.tagName.toLowerCase() + (n.id ? "#" + n.id : "") + (n.getAttribute("data-slot") ? "[data-slot=" + n.getAttribute("data-slot") + "]" : "")
    : n.nodeType === 3 ? "text " + JSON.stringify(n.textContent.slice(0, 40)) : "node";
  const record = (list) => {
    if (hydrated()) return;
    for (const m of list) {
      // While the document is still being parsed, nodes that are only added are the parser at work: skip those, keep removals and edits.
      if (document.readyState === "loading" && m.type === "childList" && m.removedNodes.length === 0) continue;
      if (seen.length < 40 && !/^(script|head|meta|link|style|title)/.test(name(m.target)))
        seen.push(Math.round(performance.now() - t0) + "ms " + m.type + " " + name(m.target) + (m.attributeName ? " " + m.attributeName : "")
          + [...m.addedNodes].slice(0, 2).map((n) => " +" + name(n)).join("") + [...m.removedNodes].slice(0, 2).map((n) => " -" + name(n)).join(""));
    }
  };
  const observer = new MutationObserver(record);
  observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  let hydratedAtLoad = null;
  document.addEventListener("DOMContentLoaded", () => { hydratedAtLoad = hydrated(); server = document.body.cloneNode(true); });
  // Structure only: elements by tag, id and data-slot, and whether there is text. Scripts, templates, styles and Next.js's route announcer are
  // not part of what React hydrates.
  const sig = (n) => n.nodeType === 3 ? "#text" : n.tagName.toLowerCase() + (n.id && !/^[SP]:/.test(n.id) ? "#" + n.id : "") + (n.getAttribute("data-slot") ? "[" + n.getAttribute("data-slot") + "]" : "");
  const kids = (el) => [...el.childNodes].filter((n) => n.nodeType === 1 ? !/^(SCRIPT|TEMPLATE|STYLE|LINK|NEXT-ROUTE-ANNOUNCER)$/.test(n.tagName) : n.nodeType === 3 && n.textContent.trim() !== "");
  const where = (el) => { const p = []; for (let e = el; e && e.nodeType === 1 && p.length < 7; e = e.parentElement) p.unshift(sig(e) + (typeof e.className === "string" && e.className && !e.getAttribute("data-slot") ? "." + e.className.split(" ")[0] : "")); return p.join(" > "); };
  const differences = () => {
    if (server === null) return "the error came before the document was parsed";
    const found = [];
    const walk = (a, b) => {
      if (found.length >= 3) return;
      const ka = kids(a), kb = kids(b), sa = ka.map(sig), sb = kb.map(sig);
      if (sa.join("|") !== sb.join("|")) { found.push("in " + where(b) + ": server [" + sa.slice(0, 8).join(", ") + "] now [" + sb.slice(0, 8).join(", ") + "]"); return; }
      for (let i = 0; i < ka.length; i++) if (ka[i].nodeType === 1) walk(ka[i], kb[i]);
    };
    walk(server, document.body);
    return found.length ? found.join(" || ") : "none: the element structure is the same as the server's";
  };
  const explain = (msg) => {
    if (reported || !String(msg).includes("#418")) return;
    reported = true;
    record(observer.takeRecords());   // changes made in this same task have not been delivered to the observer yet
    const at = Math.round(performance.now() - t0), page = location.pathname + location.search, state = document.readyState;
    // React renders the mismatched part again right after reporting it: compare once that has happened.
    setTimeout(() => error.call(console, "Hydration mismatch on " + page + " after " + at + " ms (document " + state + ", hydrated when parsed: " + hydratedAtLoad + "); changes before hydration: "
      + (seen.join(" | ") || "none") + "; structure differing from the server's: " + differences()), 50);
  };
  const error = console.error;
  console.error = function (...args) { for (const a of args) explain((a && a.message) || a); return error.apply(this, args); };
  window.addEventListener("error", (e) => explain((e.error && e.error.message) || e.message));
})();`;

export class Browser {
  private ws!: WebSocket; private proc!: ChildProcess; private dir!: string; private next = 1;
  private waiting = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  readonly problems: string[] = [];
  /** Each tab's current address (path and query), so a browser error says which page raised it. */
  private address = new Map<string, string>();
  static async open(): Promise<Browser> {
    const b = new Browser(), exe = BROWSERS.find((p) => p && existsSync(p));
    if (!exe) throw new Error("No Chrome or Edge found; set E2E_BROWSER to the browser's path");
    b.dir = mkdtempSync(join(tmpdir(), "abig-e2e-"));   // a fresh profile: never the person's own browser, cookies or passwords
    b.proc = spawn(exe, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${b.dir}`, "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "--window-size=1300,950", "about:blank"], { stdio: "ignore" });
    const portFile = join(b.dir, "DevToolsActivePort");
    for (let i = 0; i < 200 && !existsSync(portFile); i++) await pause(100);
    // On Windows the browser may still hold the file open while writing it (EBUSY), or it may not be complete yet: read again briefly.
    let text = "";
    for (let i = 0; i < 50; i++) { try { text = readFileSync(portFile, "utf8"); if (text.includes("\n")) break; } catch (e) { if ((e as NodeJS.ErrnoException).code !== "EBUSY") throw e; } await pause(100); }
    const [port, path] = text.split("\n");
    b.ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
    await new Promise<void>((ok, no) => { b.ws.onopen = () => ok(); b.ws.onerror = () => no(new Error("cannot reach the browser")); });
    b.ws.onmessage = (m) => {
      const d = JSON.parse(String(m.data));
      if (d.method === "Page.frameNavigated" && !d.params.frame.parentId) b.address.set(d.sessionId, new URL(d.params.frame.url).pathname + new URL(d.params.frame.url).search);
      else if (d.method === "Page.navigatedWithinDocument") b.address.set(d.sessionId, new URL(d.params.url).pathname + new URL(d.params.url).search);
      const at = () => `[${b.address.get(d.sessionId) ?? "?"}] `;
      if (d.id) { const w = b.waiting.get(d.id); b.waiting.delete(d.id); if (d.error) w?.reject(new Error(d.error.message)); else w?.resolve(d.result); }
      else if (d.method === "Runtime.exceptionThrown") b.problems.push(at() + (d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text));
      else if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") b.problems.push(at() + d.params.args.map((a: any) => a.value ?? a.description).join(" "));
    };
    return b;
  }
  send(method: string, params: object = {}, sessionId?: string): Promise<any> {
    const id = this.next++;
    return new Promise((resolve, reject) => { this.waiting.set(id, { resolve, reject }); this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
  }
  async person(base: string): Promise<Page> {
    const { browserContextId } = await this.send("Target.createBrowserContext");
    const { targetId } = await this.send("Target.createTarget", { url: "about:blank", browserContextId, width: 1300, height: 950 });
    const { sessionId } = await this.send("Target.attachToTarget", { targetId, flatten: true });
    for (const d of ["Page.enable", "Runtime.enable"]) await this.send(d, {}, sessionId);
    await this.send("Page.addScriptToEvaluateOnNewDocument", { source: HYDRATION_PROBE }, sessionId);
    await this.send("Emulation.setFocusEmulationEnabled", { enabled: true }, sessionId);   // four people at once: none of their windows is in the background
    return new Page(this, sessionId, base);
  }
  async close() {
    await this.send("Browser.close").catch(() => {});
    await Promise.race([new Promise((r) => this.proc.once("exit", r)), pause(5000)]); this.proc.kill();
    for (let i = 0; i < 10; i++) { try { rmSync(this.dir, { recursive: true, force: true }); break; } catch { await pause(300); } }
  }
}

/** What a person can see and use: an element that is rendered, has a size and is not hidden or disabled. */
const FIND = `(sel, text) => [...document.querySelectorAll(sel)].filter((e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && !e.closest("[aria-hidden=true]") && !e.disabled; })
  .filter((e) => text === null || (e.innerText ?? e.value ?? "").replace(/\\s+/g, " ").trim() === text)`;

export class Page {
  constructor(private b: Browser, private sid: string, private base: string) {}
  private send(m: string, p: object = {}) { return this.b.send(m, p, this.sid); }
  async js<T>(expression: string): Promise<T> {
    const r = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }
  async until<T>(what: string, get: () => Promise<T>, ms = 60_000): Promise<NonNullable<T>> {
    const end = Date.now() + ms; let last: unknown;
    while (Date.now() < end) { try { const v = await get(); if (v) return v as NonNullable<T>; } catch (e) { last = e; } await pause(200); }
    throw new Error(`Timed out waiting for ${what}${last ? ` (${(last as Error).message})` : ""}. The page at ${await this.js<string>("location.href").catch(() => "?")} (${await this.js<string>("document.visibilityState").catch(() => "?")}) says: ${(await this.text().catch(() => "?")).slice(0, 1500)} | ${this.b.problems.slice(-5).join(" | ")}`);
  }
  /** Runs `source` in every document this page loads, before the document's own scripts. */
  async onNewDocument(source: string) { await this.send("Page.addScriptToEvaluateOnNewDocument", { source }); }
  text = () => this.js<string>("document.body.innerText");
  url = () => this.js<string>("location.pathname + location.search");
  async go(path: string) { await this.send("Page.navigate", { url: this.base + path }); await this.until(`${path} to load`, () => this.js<boolean>(`document.readyState === "complete" && location.pathname !== "blank"`), 180_000); await this.ready(); }
  /** React has taken over the page: its properties are on the elements, so a click is handled and not lost. */
  async ready() { await this.until("the page to be interactive", () => this.js<boolean>(`(() => { const all = [...document.querySelectorAll("body button, body a[href]")].filter((e) => !e.closest("nextjs-portal")); return document.readyState === "complete" && all.length > 0 && all.every((e) => Object.keys(e).some((k) => k.startsWith("__reactProps"))); })()`), 180_000); }
  async sees(text: string | RegExp, ms?: number) { return this.until(`"${text}"`, async () => { const t = (await this.text()).replace(/\s+/g, " "); return typeof text === "string" ? t.includes(text) : text.test(t); }, ms); }
  async count(sel: string, text: string | null = null) { return this.js<number>(`(${FIND})(${JSON.stringify(sel)}, ${JSON.stringify(text)}).length`); }
  /** A real mouse click in the middle of the one matching element (the first inside `within`, when given: the row or dialog containing that text). */
  async click(text: string, opt: { sel?: string; within?: string } = {}) {
    const sel = opt.sel ?? "button, a, [role=button], summary";
    const at = await this.until(`a "${text}" button`, () => this.js<{ x: number; y: number } | null>(`(() => {
      const scope = ${JSON.stringify(opt.within ?? null)}; let all = (${FIND})(${JSON.stringify(sel)}, ${JSON.stringify(text)});
      if (scope) all = all.filter((e) => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { if (p.matches("tr, li, article, [role=dialog], [role=alertdialog], form")) return (p.innerText || "").includes(scope); } return false; });
      const open = document.querySelector("[role=alertdialog], [role=dialog]"); if (open) { const inside = all.filter((e) => e.closest("[role=alertdialog]") ?? e.closest("[role=dialog]")); if (inside.length) all = document.querySelector("[role=alertdialog]") ? inside.filter((e) => e.closest("[role=alertdialog]")) : inside; }
      const e = all[0]; if (!e) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
      const was = window.__e2eAt; window.__e2eAt = { e, x, y }; if (!was || was.e !== e || was.x !== x || was.y !== y) return null;   // still sliding in: wait until it stays where it is
      const hit = document.elementFromPoint(x, y); return hit && (e === hit || e.contains(hit) || hit.contains(e)) ? { x, y } : null; })()`));
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await this.send("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: type === "mouseMoved" ? "none" : "left", clickCount: 1 });
    await pause(250);
  }
  /** The field of that name on the page itself or its open panel, not the company switcher around it. */
  private field = (name: string) => `((all) => all.find((e) => e.closest("[role=dialog], [role=alertdialog]")) ?? all.find((e) => e.closest("main")) ?? all[0])((${FIND})('[name="${name}"]', null))`;
  /** Presses a key on the keyboard as a person does (Tab, Enter, Space...): the browser's own handling follows, as for a real key. */
  async press(key: "Tab" | "Enter" | " " | "Escape", opt: { shift?: boolean } = {}) {
    const k = { Tab: { code: "Tab", vk: 9 }, Enter: { code: "Enter", vk: 13, text: "\r" }, " ": { code: "Space", vk: 32, text: " " }, Escape: { code: "Escape", vk: 27 } }[key];
    const base = { key, code: k.code, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk, modifiers: opt.shift ? 8 : 0 };
    await this.send("Input.dispatchKeyEvent", { type: "keyDown", ...base, ...("text" in k ? { text: k.text } : {}) });
    await this.send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
    await pause(150);
  }
  /** Types into a field: clicks it, selects what is there and types over it. */
  async fill(name: string, value: string) {
    await this.until(`the ${name} field`, () => this.js<boolean>(`!!${this.field(name)}`));
    await this.js(`(() => { const e = ${this.field(name)}; e.scrollIntoView({ block: "center" }); e.focus(); e.select?.(); })()`);
    await this.send("Input.insertText", { text: value }); await pause(60);
  }
  /** A labelled field that has no name of its own (the amount inputs). */
  async fillLabel(label: string, value: string) {
    await this.until(`the "${label}" field`, () => this.js<boolean>(`(() => { const l = [...document.querySelectorAll("label")].find((x) => x.innerText.trim().startsWith(${JSON.stringify(label)})); const e = l?.querySelector("input:not([type=hidden])"); if (!e) return false; e.scrollIntoView({ block: "center" }); e.focus(); e.select(); return true; })()`));
    await this.send("Input.insertText", { text: value }); await pause(60);
  }
  /** Chooses an option by what it says (its native list is outside the page, so the choice is made and announced as the browser does). */
  async choose(name: string, option: string) {
    await this.until(`"${option}" in ${name}`, () => this.js<boolean>(`(() => { const e = ${this.field(name)}; const o = [...(e?.options ?? [])].find((x) => x.text.startsWith(${JSON.stringify(option)})); if (!o) return false;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(e, o.value); e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`));
    await pause(150);
  }
  options = (name: string) => this.js<string[]>(`[...(${this.field(name)}?.options ?? [])].map((o) => o.text)`);
  async setDate(name: string, iso: string) {
    await this.until(`the ${name} date`, () => this.js<boolean>(`(() => { const e = ${this.field(name)}; if (!e) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, "${iso}"); e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`));
  }
  async screenshot(file: string) { const { data } = await this.send("Page.captureScreenshot", { format: "png" }); writeFileSync(file, Buffer.from(data, "base64")); }
}
