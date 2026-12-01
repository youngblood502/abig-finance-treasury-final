import QRCode from "qrcode";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { SubmitButton } from "@/components/ui/submit-button";
import { Flash } from "@/components";
import { disableMfaAction, enableMfaAction, startMfaAction } from "../../auth-actions";
import { pendingTotp } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { currentUserId, mfaRequired } from "@/lib/session";

export default async function Security({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams; const uid = await currentUserId({ allowRestricted: true });
  const enabled = (await withUser(uid, (tx) => tx.q<{ totp_enabled: boolean }>("SELECT totp_enabled FROM users WHERE id = app_user_id()")))[0]?.totp_enabled;
  const pending = enabled ? null : await pendingTotp(uid);
  const qr = pending ? await QRCode.toDataURL(`otpauth://totp/ABIG%20Finance:${encodeURIComponent(pending.email)}?secret=${pending.secret}&issuer=ABIG%20Finance`, { margin: 1, width: 200 }) : null;
  return (
    <div className="max-w-[560px]">
      <PageHeader title="Two-step verification" description={`A code from an authenticator app on your phone, in addition to your password. ${mfaRequired() ? "It is required for finance roles." : ""}`} />
      <Flash sp={sp} />
      {enabled ? (
        <form action={disableMfaAction} className="form-modern flex flex-col gap-4 rounded-xl border bg-card p-5">
          <p className="m-0 flex items-center gap-2 text-sm"><Badge>On</Badge> Your account asks for a code at sign-in.</p>
          <label className="f">Password<input name="password" type="password" autoComplete="current-password" required /></label>
          <label className="f">Current code<input name="code" inputMode="numeric" required /></label>
          <div><SubmitButton variant="outline" pendingText="Turning off…">Turn off</SubmitButton></div>
        </form>
      ) : pending ? (
        <div className="flex flex-col gap-4 rounded-xl border bg-card p-5">
          <p className="m-0 text-sm">1. Open an authenticator app (Google Authenticator, Microsoft Authenticator, Authy) and scan this picture.</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr!} alt="QR code for your authenticator app" width={200} height={200} className="rounded-md border bg-white p-2" />
          <p className="m-0 text-sm text-muted-foreground">Cannot scan? Type this key into the app: <code className="break-all">{pending.secret}</code></p>
          <form action={enableMfaAction} className="form-modern flex flex-wrap items-end gap-2 border-t pt-4"><label className="f">2. Enter the 6-digit code it shows<input name="code" inputMode="numeric" autoComplete="one-time-code" required /></label><SubmitButton pendingText="Turning on…">Turn on</SubmitButton></form>
        </div>
      ) : (
        <form action={startMfaAction} className="flex flex-col items-start gap-3 rounded-xl border bg-card p-5"><p className="m-0 text-sm">Two-step verification is off.</p><SubmitButton>Set it up</SubmitButton></form>
      )}
    </div>
  );
}
