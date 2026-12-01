import Link from "next/link";
import { cn } from "@/lib/utils";

/** The logo keeps its white plate, because it is drawn for a light background. While the sidebar is a rail only the logo shows, smaller. */
export function Brand({ onNavigate, variant = "full" }: { onNavigate?: () => void; variant?: "full" | "responsive" }) {
  const rail = variant === "responsive";
  return (
    <Link href="/" onClick={onNavigate} aria-label="ABIG Finance Management: dashboard" data-rail-tip={rail ? "Dashboard" : undefined}
      className={cn("flex min-w-0 items-center gap-2 rounded-md px-1 no-underline outline-none focus-visible:ring-[3px] focus-visible:ring-ring", rail && "rail:justify-center rail:px-0")}>
      <span className="shrink-0 rounded-md bg-white p-1"><img src="/abig-logo.png" alt="" width={54} height={28} className={cn("block h-7 w-auto", rail && "rail:h-5")} /></span>
      <span className={cn("truncate text-xs leading-tight font-medium text-muted-foreground", rail && "rail:hidden")}>Finance<br />Management</span>
    </Link>
  );
}
