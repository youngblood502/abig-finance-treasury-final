import Link from "next/link";
import type { Branding } from "@/lib/branding";
import { cn } from "@/lib/utils";

/** The logo keeps its white plate, because it is drawn for a light background. While the sidebar is a rail only the logo shows, smaller. */
export function Brand({ brand, onNavigate, variant = "full" }: { brand: Pick<Branding, "appName" | "fullName" | "orgName" | "orgLabel" | "logoUrl">; onNavigate?: () => void; variant?: "full" | "responsive" }) {
  const rail = variant === "responsive";
  return (
    <Link href="/" onClick={onNavigate} aria-label={`${brand.fullName}: dashboard`} data-rail-tip={rail ? "Dashboard" : undefined}
      className={cn("flex min-w-0 items-center gap-2 rounded-md px-1 no-underline outline-none focus-visible:ring-[3px] focus-visible:ring-ring", rail && "rail:justify-center rail:px-0")}>
      {brand.logoUrl
        ? <span className="shrink-0 rounded-md bg-white p-1"><img src={brand.logoUrl} alt="" width={54} height={28} className={cn("block h-7 w-auto", rail && "rail:h-5")} /></span>
        : <span className="shrink-0 rounded-md bg-primary px-1.5 py-1 text-xs font-bold text-primary-foreground">{brand.orgLabel.slice(0, 6)}</span>}
      <span className={cn("line-clamp-2 text-xs leading-tight font-medium text-muted-foreground", rail && "rail:hidden")}>{brand.appName}</span>
    </Link>
  );
}
