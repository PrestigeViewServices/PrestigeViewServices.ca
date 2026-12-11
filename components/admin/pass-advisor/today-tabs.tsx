"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { SCOUT_NAME, SCOUT_PATH } from "@/lib/pass-advisor/brand";
import { cn } from "@/lib/utils";

const TABS = [
  { href: SCOUT_PATH, label: "Today" },
  { href: `${SCOUT_PATH}/events`, label: "Events" },
  { href: `${SCOUT_PATH}/routes`, label: "Routes" },
  { href: `${SCOUT_PATH}/settings`, label: "Settings" },
  { href: `${SCOUT_PATH}/scorecard`, label: "Scorecard" },
  { href: `${SCOUT_PATH}/how-it-works`, label: "How it works" },
];

/**
 * Sub-navigation shared by every Scout page, in the same look as the Crew
 * Game Plan tabs. Scrolls sideways on a phone and is left off the printed
 * dispatch sheet.
 */
export function ScoutTabs() {
  const pathname = usePathname() ?? SCOUT_PATH;
  return (
    <nav aria-label={SCOUT_NAME} className="-mx-1 flex gap-1 overflow-x-auto border-b border-white/[0.06] px-1 print:hidden">
      {TABS.map((t) => {
        // The print sheet belongs to today's plan, so "Today" stays lit there.
        const active =
          t.href === SCOUT_PATH
            ? pathname === SCOUT_PATH || pathname.startsWith(`${SCOUT_PATH}/print`)
            : pathname.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px flex min-h-[44px] items-center whitespace-nowrap border-b-2 px-3 text-[13px] font-medium transition-colors",
              active ? "border-primary text-white" : "border-transparent text-slate-400 hover:text-slate-200",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
