"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, Phone } from "lucide-react";
import { Sheet } from "@/components/ui2";
import { canonicalPath } from "@/lib/ui-v2";
import { cn } from "@/lib/utils";
import { siteConfig } from "@/lib/site";
import { HOURS_PLAIN, VETERAN_LINE, telHref } from "@/lib/v2/brand";
import { V2_NAV } from "./nav";

function isCurrent(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** The menu links: a row on a wide screen, a bottom sheet behind a Menu button on a phone. */
export function HeaderNav() {
  // A new page is built at /v2/quote and shown at /quote. canonicalPath gives
  // the same answer for both, so server and browser agree on the active item.
  const pathname = canonicalPath(usePathname() ?? "/");
  const [open, setOpen] = React.useState(false);

  return (
    <>
      <nav aria-label="Main" className="hidden lg:block">
        <ul className="flex items-center gap-1">
          {V2_NAV.map((item) => {
            const current = isCurrent(pathname, item.href);
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    "pvs-press inline-flex h-12 items-center rounded-2xl px-4 font-semibold hover:bg-pvs-navy-800 hover:text-pvs-text-strong",
                    current ? "text-pvs-sun" : "text-pvs-text-body"
                  )}
                >
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="pvs-press inline-flex h-12 min-w-12 items-center justify-center gap-2 rounded-2xl border border-pvs-navy-600 px-3 font-semibold text-pvs-text-strong hover:bg-pvs-navy-800 lg:hidden"
      >
        <Menu aria-hidden className="h-5 w-5" />
        {/* On phones (under 430 px) only the icon fits beside the phone link and the quote button; the word stays for screen readers. */}
        <span className="max-[429px]:sr-only">Menu</span>
      </button>

      <Sheet open={open} onOpenChange={setOpen} title="Menu">
        <nav aria-label="Main">
          <ul className="flex flex-col gap-1">
            {V2_NAV.map((item) => {
              const current = isCurrent(pathname, item.href);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={() => setOpen(false)}
                    aria-current={current ? "page" : undefined}
                    className={cn(
                      "pvs-press flex min-h-14 items-center rounded-2xl px-4 text-lg font-semibold hover:bg-pvs-navy-800",
                      current ? "text-pvs-sun" : "text-pvs-text-strong"
                    )}
                  >
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="mt-4 border-t border-pvs-navy-700 pt-4">
          <a
            href={telHref()}
            className="pvs-press flex min-h-14 items-center gap-3 rounded-2xl px-4 text-lg font-semibold text-pvs-text-strong hover:bg-pvs-navy-800"
          >
            <Phone aria-hidden className="h-5 w-5 text-pvs-sky" />
            Call {siteConfig.phoneDisplay}
          </a>
          <p className="px-4 pt-2 text-sm text-pvs-text-muted">
            {HOURS_PLAIN}. {VETERAN_LINE}.
          </p>
        </div>
      </Sheet>
    </>
  );
}
