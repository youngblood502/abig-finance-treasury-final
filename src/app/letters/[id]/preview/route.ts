import { WorkflowError } from "@/lib/errors";
import { denyApi } from "@/lib/rbac";
import { currentUserId, requireMe } from "@/lib/session";
import { templatePreviewPdf } from "@/lib/transfer-letter";

/** A template's sample PDF (watermarked "DRAFT — NOT ISSUED", sample values, no number). Nothing is allocated, stored or audited. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const denied = denyApi(await requireMe(), "/letters"); if (denied) return denied;
  try {
    const pdf = await templatePreviewPdf(await currentUserId(), id);
    return new Response(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": 'inline; filename="letter-template-SAMPLE.pdf"', "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store" } });
  } catch (e) {
    if (e instanceof WorkflowError) return new Response(e.message, { status: e.status === 404 ? 404 : 422, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
    throw e;
  }
}
