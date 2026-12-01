"use client";
import "@fontsource-variable/figtree";
import "./globals.css";
import { TriangleAlert } from "lucide-react";
import { StatusPage } from "@/components/layout/status-page";
import { Button } from "@/components/ui/button";

// Same as in layout.tsx: a saved dark theme applies before the first paint.
const THEME_SCRIPT = `try{if(localStorage.getItem("abig-theme")==="dark")document.documentElement.dataset.theme="dark"}catch(e){}`;

/** When even the frame around the pages fails (for example the session could not be read). It replaces the root layout, so it has its own document. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <title>ABIG Finance</title>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body suppressHydrationWarning>
        <main className="min-h-dvh p-4">
          <div className="mx-auto mt-[8vh] w-fit rounded-xl bg-white p-2"><img src="/abig-logo.png" alt="ABIG" width={88} height={46} className="block h-11 w-auto" /></div>
          <StatusPage icon={TriangleAlert} code="Something went wrong" title="ABIG Finance could not be opened"
            actions={<><Button type="button" onClick={() => reset()}>Try again</Button><Button asChild variant="outline"><a href="/">Reload</a></Button></>}>
            <p className="m-0">Please try again in a moment. If it keeps happening, tell your system administrator.</p>
            {error.digest && <p className="m-0 mt-2 text-xs">Reference: <code>{error.digest}</code></p>}
          </StatusPage>
        </main>
      </body>
    </html>
  );
}
