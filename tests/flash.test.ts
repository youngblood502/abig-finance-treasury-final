import { beforeEach, describe, expect, it, vi } from "vitest";

// Finding 8: a form action that returns to the page it was made on ends without a redirect, leaving its message in a short-lived cookie for that page;
// every other ending redirects with ?msg= / ?err= as before (src/lib/flash.ts). The browser tests check the same thing on the real pages.
const env = vi.hoisted(() => ({ referer: null as string | null, noRequest: false, set: [] as { name: string; value: string; opts: Record<string, unknown> }[], jar: new Map<string, string>() }));
class Redirected extends Error { constructor(public url: string) { super("redirect " + url); } }
vi.mock("next/headers", () => ({
  headers: async () => { if (env.noRequest) throw new Error("headers() outside a request"); return { get: (n: string) => (n === "referer" ? env.referer : null) }; },
  cookies: async () => ({ get: (n: string) => (env.jar.has(n) ? { value: env.jar.get(n) } : undefined), set: (name: string, value: string, opts: Record<string, unknown>) => { env.set.push({ name, value, opts }); env.jar.set(name, value); }, delete: (n: string) => { env.jar.delete(n); } }),
}));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Redirected(url); } }));
const { finish, pendingFlash, samePage, FLASH_COOKIE, FLASH_SECONDS, INLINE_COOKIE } = await import("../src/lib/flash");
const ended = (back: string, f: Parameters<typeof finish>[1]) => finish(back, f).then(() => "same page", (e) => (e instanceof Redirected ? e.url : Promise.reject(e)));

beforeEach(() => { env.referer = null; env.noRequest = false; env.set = []; env.jar.clear(); });

describe("which ending", () => {
  it("the same page: same path, and the back link's query values as they are there", () => {
    expect(samePage("http://x/requests/1", "/requests/1")).toBe(true);
    expect(samePage("http://x/requests/1?msg=Old", "/requests/1")).toBe(true);
    expect(samePage("http://x/admin?tab=companies&msg=Old", "/admin?tab=companies")).toBe(true);
    expect(samePage("http://x/admin?tab=users", "/admin?tab=companies")).toBe(false);   // another tab: a redirect
    expect(samePage("http://x/requests/new", "/requests/2")).toBe(false);              // another page: a redirect
    expect(samePage("http://evil.example/requests/1", "http://x/requests/1")).toBe(false);
    expect(samePage(null, "/requests/1")).toBe(false); expect(samePage("not a url", "/requests/1")).toBe(false);
  });
  it("on the same page: no redirect; the message in an http-only cookie for that page only, for a few seconds", async () => {
    env.referer = "http://x/requests/1?msg=Earlier";
    expect(await ended("/requests/1", { msg: "Payment details saved." })).toBe("same page");
    expect(env.set).toEqual([{ name: FLASH_COOKIE, value: JSON.stringify({ msg: "Payment details saved.", path: "/requests/1" }), opts: { httpOnly: true, sameSite: "strict", path: "/requests/1", maxAge: FLASH_SECONDS, secure: false } }]);
    expect(await pendingFlash()).toEqual({ msg: "Payment details saved." });
  });
  it("an error on the same page is shown the same way, as an error", async () => {
    env.referer = "http://x/admin/people/7";
    expect(await ended("/admin/people/7", { err: "You cannot remove your own administrator rights." })).toBe("same page");
    expect(await pendingFlash()).toEqual({ err: "You cannot remove your own administrator rights." });
  });
  it("to another page, without a Referer, or outside a request: the redirect as before, nothing stored", async () => {
    env.referer = "http://x/requests/new";
    expect(await ended("/requests/2", { msg: "Saved" })).toBe("/requests/2?msg=Saved");
    env.referer = null;
    expect(await ended("/admin?tab=companies", { err: "No & yes" })).toBe("/admin?tab=companies&err=No%20%26%20yes");
    env.noRequest = true;
    expect(await ended("/requests/1", { msg: "Saved" })).toBe("/requests/1?msg=Saved");
    expect(env.set).toEqual([]); expect(await pendingFlash()).toBeNull();
  });
  it("a cookie that is not ours is ignored", async () => {
    env.jar.set(FLASH_COOKIE, "{not json"); expect(await pendingFlash()).toBeNull();
    env.jar.set(FLASH_COOKIE, JSON.stringify({ msg: 5 })); expect(await pendingFlash()).toBeNull();
  });
});

describe("a form that shows its own errors (components/ui/form.tsx)", () => {
  it("an error on the same page is returned to the form, with its field, and not left for the page's banner; the marker is used once", async () => {
    env.referer = "http://x/account/password"; env.jar.set(INLINE_COOKIE, "1");
    expect(await finish("/account/password", { err: "The two new passwords are different.", field: "again" })).toEqual({ err: "The two new passwords are different.", field: "again" });
    expect(env.set).toEqual([]);
    expect(await pendingFlash()).toBeNull();
    expect(env.jar.has(INLINE_COOKIE)).toBe(false);
  });
  it("a success still shows on the page as before, and is returned too", async () => {
    env.referer = "http://x/requests/1"; env.jar.set(INLINE_COOKIE, "1");
    expect(await finish("/requests/1", { msg: "Saved." })).toEqual({ msg: "Saved." });
    expect(await pendingFlash()).toEqual({ msg: "Saved." });
  });
  it("without the marker (no script yet, or an older page) an error shows on the page exactly as before", async () => {
    env.referer = "http://x/requests/1";
    expect(await finish("/requests/1", { err: "Not allowed.", field: "reason" })).toEqual({ err: "Not allowed.", field: "reason" });
    expect(await pendingFlash()).toEqual({ err: "Not allowed." });
  });
  it("an error that leads to another page still redirects with ?err=, marker or not", async () => {
    env.referer = "http://x/requests/new"; env.jar.set(INLINE_COOKIE, "1");
    expect(await ended("/requests/2", { err: "Gone" })).toBe("/requests/2?err=Gone");
  });
});
