import { Flash } from "@/components";
import { PageHeader } from "@/components/ui/page-header";
import { SubmitButton } from "@/components/ui/submit-button";
import { changePasswordAction } from "../../auth-actions";
import { getSession } from "@/lib/session";
import { Form } from "@/components/ui/form";
import { PasswordField } from "@/components/ui/password-input";

export default async function Password({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams; const s = await getSession();
  return (
    <div className="max-w-[480px]">
      <PageHeader title="Change password" description={s?.mustChange ? "Your administrator gave you a temporary password. Choose your own to continue." : "You will be signed out of your other devices."} />
      <Flash sp={sp} />
      <Form action={changePasswordAction} className="form-modern flex flex-col gap-4 rounded-xl border bg-card p-5">
        <PasswordField label="Current password" name="current" autoComplete="current-password" required />
        <PasswordField label="New password (at least 12 characters)" name="next" autoComplete="new-password" minLength={12} required />
        <PasswordField label="New password again" name="again" autoComplete="new-password" minLength={12} required />
        <div><SubmitButton>Change password</SubmitButton></div>
      </Form>
    </div>
  );
}
