import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { INLINE_COOKIE } from "./form-validation";

// How a form action ends (finding 8). A save that returns to the page it was made on does NOT redirect: the message goes into a short-lived cookie for that
// page, and the action's response carries the page re-rendered with fresh data (the action has already called revalidatePath). Redirecting to the same page
// with ?msg= occasionally left the page blank in the browser's router; without the redirect there is no navigation for that to happen in. Any other ending
// (another page, or another tab of the same page) still redirects, exactly as before. Without a Referer (or outside a request), it redirects too.

export const FLASH_COOKIE = "abig_flash";
/** Long enough for the response to arrive and the page to read it; short, so a reload a little later does not show it again. */
export const FLASH_SECONDS = 10;
export type Flash = { msg: string; err?: undefined; field?: undefined } | { err: string; msg?: undefined; field?: string };
export { INLINE_COOKIE } from "./form-validation";

/** True when `back` names the page the request came from: the same path, and every query value of `back` as it is there. */
export function samePage(referer: string | null | undefined, back: string): boolean {
  if (!referer) return false;
  let from: URL; try { from = new URL(referer); } catch { return false; }
  const to = new URL(back, from);
  if (to.origin !== from.origin || to.pathname !== from.pathname) return false;
  for (const [k, v] of to.searchParams) if (from.searchParams.get(k) !== v) return false;
  return true;
}

/**
 * Ends a form action: a message on the same page without a redirect, or a redirect with ?msg= / ?err= as before. It also returns the message,
 * which the browser's Form reads: an error on the same page from a Form is returned only, to be shown inside that form.
 */
export async function finish(back: string, flash: Flash): Promise<Flash> {
  let referer: string | null = null;
  try { referer = (await headers()).get("referer"); } catch { /* not in a request (tests): redirect */ }
  if (samePage(referer, back)) {
    const path = new URL(back, referer!).pathname, jar = await cookies();
    const inline = !!jar.get(INLINE_COOKIE);
    if (inline) jar.delete(INLINE_COOKIE);
    if (flash.err !== undefined && inline) return flash;
    jar.set(FLASH_COOKIE, JSON.stringify({ msg: flash.msg, err: flash.err, path }), { httpOnly: true, sameSite: "strict", path, maxAge: FLASH_SECONDS, secure: process.env.NODE_ENV === "production" });
    return flash;
  }
  redirect(`${back}${back.includes("?") ? "&" : "?"}${flash.err !== undefined ? "err=" + encodeURIComponent(flash.err) : "msg=" + encodeURIComponent(flash.msg)}`);
}

/** The message a same-page save left for this page, if any (read by the Flash component). */
export async function pendingFlash(): Promise<Flash | null> {
  try {
    const raw = (await cookies()).get(FLASH_COOKIE)?.value;
    if (!raw) return null;
    const v = JSON.parse(raw) as { msg?: unknown; err?: unknown };
    if (typeof v.err === "string") return { err: v.err };
    if (typeof v.msg === "string") return { msg: v.msg };
  } catch { /* outside a request, or not ours */ }
  return null;
}
