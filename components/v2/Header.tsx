import Image from "next/image";
import Link from "next/link";
import { siteConfig } from "@/lib/site";
import { HeaderNav } from "./HeaderNav";
import { QuoteButton } from "./QuoteButton";

/**
 * The new design's header: the logo, at most five menu items (components/v2/nav.ts)
 * and ONE quote button. role="banner" is set by hand because the root layout
 * wraps every page in <main>, where a plain <header> is not the page banner.
 */
export function Header() {
  return (
    <header role="banner" className="sticky top-0 z-30 border-b border-pvs-navy-700 bg-pvs-navy-950">
      <div className="mx-auto flex h-16 w-full max-w-[1200px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <Link
          href="/"
          aria-label={`${siteConfig.name}, home`}
          className="pvs-press flex h-12 shrink-0 items-center rounded-2xl"
        >
          <Image
            src="/images/logo.png"
            alt=""
            width={907}
            height={373}
            priority
            className="h-10 w-auto"
          />
        </Link>
        <div className="flex min-w-0 items-center gap-2">
          <HeaderNav />
          <QuoteButton label="Free quote" className="px-4" />
        </div>
      </div>
    </header>
  );
}
