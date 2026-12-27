import Image from "next/image";
import Link from "next/link";
import { Phone } from "lucide-react";
import { siteConfig } from "@/lib/site";
import { SERVICE_AREA_PLAIN, VETERAN_LINE, telHref } from "@/lib/v2/brand";
import { HeaderNav } from "./HeaderNav";
import { HeaderQuoteButton } from "./HeaderQuoteButton";

/**
 * The new design's header.
 *
 * - A thin line on top says who PVS is, in the site's own words
 *   (lib/v2/brand.ts), on every page.
 * - The PVS logo, at most five menu items (components/v2/nav.ts), the phone
 *   number as a tap-to-call link, and ONE quote button: the only filled
 *   button in the header.
 *
 * role="banner" is set by hand because the root layout wraps every page in
 * <main>, where a plain <header> is not the page banner.
 */
export function Header() {
  return (
    <header role="banner" className="sticky top-0 z-30 border-b border-pvs-navy-700 bg-pvs-navy-950">
      <div className="border-b border-pvs-navy-800 bg-pvs-navy-900">
        <p className="mx-auto flex w-full max-w-[1200px] items-center justify-between gap-4 px-4 py-1 text-xs font-medium text-pvs-text-muted sm:px-6 lg:px-8">
          <span className="text-pvs-text-body">{VETERAN_LINE}</span>
          <span className="hidden sm:inline">{SERVICE_AREA_PLAIN}</span>
        </p>
      </div>
      <div className="mx-auto flex h-16 w-full max-w-[1200px] items-center justify-between gap-2 px-4 sm:px-6 lg:px-8">
        <Link
          href="/"
          aria-label={`${siteConfig.name}, home`}
          className="pvs-press flex h-12 shrink-0 items-center rounded-2xl"
        >
          <Image src="/images/logo.png" alt="" width={907} height={373} priority className="h-10 w-auto" />
        </Link>
        <div className="flex min-w-0 items-center gap-2">
          <HeaderNav />
          <a
            href={telHref()}
            aria-label={`Call ${siteConfig.shortName} at ${siteConfig.phoneDisplay}`}
            className="pvs-press hidden h-12 min-w-12 items-center justify-center gap-2 rounded-2xl px-3 font-semibold text-pvs-text-strong hover:bg-pvs-navy-800 min-[400px]:inline-flex"
          >
            <Phone aria-hidden className="h-5 w-5 text-pvs-sky" />
            <span className="hidden xl:inline">{siteConfig.phoneDisplay}</span>
          </a>
          <HeaderQuoteButton />
        </div>
      </div>
    </header>
  );
}
