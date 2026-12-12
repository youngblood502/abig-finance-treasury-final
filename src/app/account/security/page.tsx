import QRCode from "qrcode";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { SubmitButton } from "@/components/ui/submit-button";
import { Flash } from "@/components";
import { disableMfaAction, enableMfaAction, startMfaAction } from "../../auth-actions";
import { pendingTotp } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { branding } from "@/lib/branding";
import { currentUserId } from "@/lib/session";
import { Form } from "@/components/ui/form";
import { PasswordField } from "@/components/ui/password-input";

export default async function Security({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams; const uid = await currentUserId({ allowRestricted: true });
  const enabled = (await withUser(uid, (tx) => tx.q<{ totp_enabled: boolean }>("SELECT totp_enabled FROM users WHERE id = app_user_id()")))[0]?.totp_enabled;
  const pending = enabled ? null : await pendingTotp(uid);
  // The name the authenticator app shows for this entry. Changing the branding later does not affect entries already set up: only the secret is checked.
  const issuer = branding().shortLabel;
  const qr = pending ? await QRCode.toDataURL(`otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(pending.email)}?secret=${pending.secret}&issuer=${encodeURIComponent(issuer)}`, { margin: 1, width: 200 }) : null;
  return (
    <div className="max-w-[560px]">
      <PageHeader title="Two-step verification" description="Optional, and recommended. Once it is on, every sign-in asks for a code from an authenticator app on your phone as well as your password." />
      <Flash sp={sp} />
      {enabled ? (
        <Form action={disableMfaAction} className="form-modern flex flex-col gap-4 rounded-xl border bg-card p-5">
          <p className="m-0 flex items-center gap-2 text-sm"><Badge>On</Badge> Your account asks for a code at sign-in.</p>
          <PasswordField label="Password" name="password" autoComplete="current-password" required />
          <label className="f">Current code<input name="code" inputMode="numeric" required /></label>
          <div><SubmitButton variant="outline" pendingText="Turning off…">Turn off</SubmitButton></div>
        </Form>
      ) : pending ? (
        <div className="flex flex-col gap-4 rounded-xl border bg-card p-5">
          <p className="m-0 text-sm">1. Open an authenticator app (Google Authenticator, Microsoft Authenticator, Authy) and scan this picture.</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr!} alt="QR code for your authenticator app" width={200} height={200} className="rounded-md border bg-white p-2" />
          <p className="m-0 text-sm text-muted-foreground">Cannot scan? Type this key into the app: <code className="break-all">{pending.secret}</code></p>
          <Form action={enableMfaAction} className="form-modern flex flex-wrap items-end gap-2 border-t pt-4"><label className="f">2. Enter the 6-digit code it shows<input name="code" inputMode="numeric" autoComplete="one-time-code" required /></label><SubmitButton pendingText="Turning on…">Turn on</SubmitButton></Form>
        </div>
      ) : (
        <Form action={startMfaAction} className="flex flex-col items-start gap-3 rounded-xl border bg-card p-5"><p className="m-0 text-sm">Two-step verification is off: you sign in with your password only. Turning it on protects your account if someone else ever learns your password.</p><SubmitButton>Set it up</SubmitButton></Form>
      )}
    </div>
  );
}
