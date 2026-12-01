import { Flash } from "@/components";
import { PageHeader } from "@/components/ui/page-header";
import { SubmitButton } from "@/components/ui/submit-button";
import { changePasswordAction } from "../../auth-actions";
import { getSession } from "@/lib/session";

export default async function Password({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams; const s = await getSession();
  return (
    <div className="max-w-[480px]">
      <PageHeader title="Change password" description={s?.mustChange ? "Your administrator gave you a temporary password. Choose your own to continue." : "You will be signed out of your other devices."} />
      <Flash sp={sp} />
      <form action={changePasswordAction} className="form-modern flex flex-col gap-4 rounded-xl border bg-card p-5">
        <label className="f">Current password<input name="current" type="password" autoComplete="current-password" required /></label>
        <label className="f">New password (at least 12 characters)<input name="next" type="password" autoComplete="new-password" minLength={12} required /></label>
        <label className="f">New password again<input name="again" type="password" autoComplete="new-password" minLength={12} required /></label>
        <div><SubmitButton>Change password</SubmitButton></div>
      </form>
    </div>
  );
}
