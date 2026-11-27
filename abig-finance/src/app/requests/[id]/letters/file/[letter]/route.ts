import { WorkflowError } from "@/lib/errors";
import { denyApi } from "@/lib/rbac";
import { currentUserId, requireMe } from "@/lib/session";
import { downloadLetter, letterFilename } from "@/lib/transfer-letter";

/** A generated letter, exactly as stored (its SHA-256 is checked first). Who may see the request and has full access to its source account; every download is audited. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; letter: string }> }) {
  const { letter } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(letter)) return new Response("Not found", { status: 404 });
  const denied = denyApi(await requireMe(), "/requests"); if (denied) return denied;
  try {
    const { pdf, number } = await downloadLetter(await currentUserId(), letter);
    return new Response(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${letterFilename(number)}"`, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store" } });
  } catch (e) {
    if (e instanceof WorkflowError && e.status === 404) return new Response("Not found", { status: 404 });
    throw e;
  }
}
