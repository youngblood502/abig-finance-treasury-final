"use client";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { StatusPage } from "@/components/layout/status-page";
import { Button } from "@/components/ui/button";

/**
 * Shown when a page fails to load. The message never repeats the error itself (in production it is hidden anyway); the reference lets an
 * administrator find it in the server log. Nothing was half-saved by this screen: every change runs in a single database transaction.
 */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <StatusPage icon={TriangleAlert} code="Something went wrong" title="This page could not be loaded"
      actions={<><Button type="button" onClick={() => reset()}>Try again</Button><Button asChild variant="outline"><Link href="/">Go to the dashboard</Link></Button></>}>
      <p className="m-0">Please try again. If it keeps happening, tell your system administrator what you were doing.</p>
      {error.digest && <p className="m-0 mt-2 text-xs">Reference: <code>{error.digest}</code></p>}
    </StatusPage>
  );
}
