import { Alert } from "@/components/ui/alert";
import { etb } from "@/lib/format";
import { pendingFlash } from "@/lib/flash";

/** The message after a save: the one a same-page save just left (src/lib/flash.ts, newest), else the ?msg= / ?err= of a redirect. */
export async function Flash({ sp }: { sp: { msg?: string; err?: string } }) {
  const f = (await pendingFlash()) ?? sp;
  // Persistent, never a toast: the message stays until the page changes. A problem is announced at once, a success politely.
  if (f.err) return <Alert variant="danger" role="alert" className="mb-4">{f.err}</Alert>;
  if (f.msg) return <Alert variant="success" role="status" className="mb-4">{f.msg}</Alert>;
  return null;
}
/** Shown in red wherever an account appears while its balance is below the reserved funds. */
export function ShortfallChip({ amount }: { amount: unknown }) {
  return Number(amount) > 0 ? <span className="chip b">Shortfall {etb(amount)}: new submissions blocked</span> : null;
}
