import { Flash } from "@/components";
import { SubmitButton } from "@/components/ui/submit-button";
import { loginAction } from "../auth-actions";
import { branding } from "@/lib/branding";
import { Form } from "@/components/ui/form";
import { PasswordField } from "@/components/ui/password-input";

export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams; const b = branding();
  return (
    <div className="mx-auto my-[8vh] w-full max-w-[420px]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {b.logoUrl && <img src={b.logoUrl} alt={b.orgName} width={110} className="mb-4 h-auto" />}
      <h1 className="m-0 text-2xl font-bold tracking-tight">Sign in</h1>
      <p className="m-0 mt-1 mb-4 text-sm text-muted-foreground">{b.fullName}</p>
      <Flash sp={sp} />
      <Form action={loginAction} className="form-modern flex flex-col gap-4 rounded-xl border bg-card p-5 shadow-sm">
        <label className="f">Email<input name="email" type="email" autoComplete="username" required autoFocus /></label>
        <PasswordField label="Password" name="password" autoComplete="current-password" required />
        <label className="f">Authentication code<input name="code" inputMode="numeric" autoComplete="one-time-code" placeholder="6 digits, if you have set it up" maxLength={8} /></label>
        <SubmitButton className="w-full">Sign in</SubmitButton>
        <span className="text-sm text-muted-foreground">Forgot your password? Ask your system administrator for a new temporary one.</span>
      </Form>
    </div>
  );
}
