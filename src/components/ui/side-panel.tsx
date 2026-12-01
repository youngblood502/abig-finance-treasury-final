"use client";
import * as React from "react";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

/**
 * Detail beside a list, without leaving it. Its content is rendered on the server and handed in, so permissions are decided there.
 * `wide` is for a whole record (a supplier, a person): more room, and its fields drawn like the form primitives. `badges` sit under the title.
 */
export function SidePanel({ trigger, title, description, children, wide = false, badges, className }: {
  trigger: React.ReactNode; title: string; description: string; children: React.ReactNode; wide?: boolean; badges?: React.ReactNode; className?: string;
}) {
  return (
    <Sheet>
      <SheetTrigger asChild>{trigger}</SheetTrigger>
      <SheetContent side="right" className={cn("w-full overflow-y-auto p-5", wide ? "form-modern max-w-2xl md:p-6" : "max-w-lg", className)}>
        <div>
          <SheetTitle className="m-0 pr-8 text-lg">{title}</SheetTitle>
          <SheetDescription className="m-0 mt-1">{description}</SheetDescription>
          {badges && <div className="mt-2 flex flex-wrap gap-1">{badges}</div>}
        </div>
        {children}
      </SheetContent>
    </Sheet>
  );
}
