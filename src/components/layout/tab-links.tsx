import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * Tabs that are links, so each tab has its own address and the server decides what it holds. They stay on one line and scroll
 * sideways on a narrow screen instead of wrapping. Only the tabs passed in are drawn: the page decides which ones a person may open.
 */
export function TabLinks({ label, active, tabs, className }: { label: string; active: string; tabs: { key: string; href: string; title: string }[]; className?: string }) {
  return (
    <nav aria-label={label} data-slot="tab-links" className={cn("no-print -mx-1 mb-4 overflow-x-auto px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden", className)}>
      <ul className="m-0 flex w-max min-w-full list-none gap-1 border-b p-0">
        {tabs.map((t) => {
          const current = t.key === active;
          return (
            <li key={t.key} className="shrink-0">
              <Link href={t.href} aria-current={current ? "page" : undefined}
                className={cn("-mb-px inline-flex h-10 items-center border-b-2 px-3 text-sm font-medium whitespace-nowrap no-underline outline-none transition-colors focus-visible:rounded-sm focus-visible:ring-[3px] focus-visible:ring-ring",
                  current ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:border-input hover:text-foreground")}>
                {t.title}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
