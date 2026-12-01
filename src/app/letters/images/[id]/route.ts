import { withUser } from "@/lib/db";
import { canAccess } from "@/lib/rbac";
import { currentUserId, requireMe } from "@/lib/session";
import { getObject } from "@/lib/storage";

const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });

/** A company's letterhead or footer image, for the administration screen. The database decides who may read it (letter_asset_object); the file comes from private storage. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return notFound();
  const me = await requireMe();
  if (!canAccess(me, "/admin") && !canAccess(me, "/letters")) return new Response("Forbidden", { status: 403, headers: { "Cache-Control": "no-store" } });
  const key = (await withUser(await currentUserId(), (tx) => tx.q<{ k: string | null }>("SELECT letter_asset_object($1) AS k", [id])))[0]?.k;
  if (!key) return notFound();
  let body: Buffer;
  try { body = await getObject(key); } catch { return notFound(); }
  const png = body[0] === 0x89;
  return new Response(new Uint8Array(body), { headers: { "Content-Type": png ? "image/png" : "image/jpeg", "Content-Length": String(body.length), "Content-Disposition": `inline; filename="letter-image.${png ? "png" : "jpg"}"`,
    "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox", "Cache-Control": "private, no-cache" } });
}
