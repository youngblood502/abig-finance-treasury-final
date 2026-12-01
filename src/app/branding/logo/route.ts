import { readFile, stat } from "node:fs/promises";
import { extname } from "node:path";

// The organization logo configured with BRAND_LOGO_FILE (see lib/branding.ts). Same origin, so the content security policy (img-src 'self')
// allows it. It is public branding, shown on the sign-in screen, so it needs no session. Company logos are separate (companies/[id]/logo).
const TYPES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml" };
const MAX_BYTES = 1024 * 1024;

export const dynamic = "force-dynamic";

export async function GET() {
  const file = process.env.BRAND_LOGO_FILE?.trim();
  const type = file ? TYPES[extname(file).toLowerCase()] : undefined;
  if (!file || !type) return new Response("Not found", { status: 404 });
  try {
    if ((await stat(file)).size > MAX_BYTES) return new Response("Not found", { status: 404 });
    const body = await readFile(file);
    // An SVG is served with a policy that stops any script in it, even when opened directly.
    return new Response(new Uint8Array(body), { headers: { "Content-Type": type, "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" } });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
