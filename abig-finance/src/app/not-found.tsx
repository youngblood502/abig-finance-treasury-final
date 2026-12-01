import Link from "next/link";
import { SearchX } from "lucide-react";
import { StatusPage } from "@/components/layout/status-page";
import { Button } from "@/components/ui/button";
import { branding } from "@/lib/branding";

/** A page or record that does not exist, or that this person's companies cannot see: the two look the same on purpose. */
export default function NotFound() {
  return (
    <StatusPage icon={SearchX} code="Not found" title="This page is not available"
      actions={<Button asChild><Link href="/">Go to the dashboard</Link></Button>}>
      <p className="m-0">The address may be mistyped, or the record may belong to a company you do not have access to. If you followed a link inside {branding().appName}, ask your administrator.</p>
    </StatusPage>
  );
}
