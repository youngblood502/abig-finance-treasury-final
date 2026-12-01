import { WorkflowError } from "@/lib/errors";
import { denyApi } from "@/lib/rbac";
import { currentUserId, requireMe } from "@/lib/session";
import { previewLetterPdf } from "@/lib/transfer-letter";

/** The watermarked preview PDF of an installment's letter ("DRAFT — NOT ISSUED", no number). Nothing is allocated, stored or audited. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string; inst: string }> }) {
  const { inst } = await params; const template = new URL(req.url).searchParams.get("template");
  if (!/^[0-9a-f-]{36}$/i.test(inst)) return new Response("Not found", { status: 404 });
  const denied = denyApi(await requireMe(), "/requests"); if (denied) return denied;
  try {
    const pdf = await previewLetterPdf(await currentUserId(), inst, template && /^[0-9a-f-]{36}$/i.test(template) ? template : null);
    return new Response(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": 'inline; filename="transfer-letter-DRAFT.pdf"', "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store" } });
  } catch (e) {
    if (e instanceof WorkflowError) return new Response(e.message, { status: e.status === 404 ? 404 : 422, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
    throw e;
  }
}
