import Image from "next/image";
import Link from "next/link";
import { siteConfig } from "@/lib/site";
import { HOURS_PLAIN, INSURED, SERVICE_AREA_PLAIN, VETERAN_DISCOUNT, VETERAN_LINE } from "@/lib/v2/brand";
import { HOME_TOWNS_NOTE } from "@/lib/content/service-areas";
import { footerContactLinks, footerGroups, type FooterLink } from "@/lib/v2/footer-links";

const linkClass =
  "pvs-press inline-flex min-h-12 items-center rounded-lg text-pvs-text-body underline-offset-4 hover:text-pvs-text-strong hover:underline";

function FooterAnchor({ link }: { link: FooterLink }) {
  if (link.external || !link.href.startsWith("/")) {
    const outside = link.href.startsWith("http");
    return (
      <a href={link.href} className={linkClass} {...(outside ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
        {link.label}
      </a>
    );
  }
  return (
    <Link href={link.href} className={linkClass}>
      {link.label}
    </Link>
  );
}

/**
 * The new design's footer. It keeps every link the current footer has
 * (lib/v2/footer-links.ts), and everything it says about the business comes
 * from lib/site.ts and the site's existing wording (lib/v2/brand.ts).
 */
export function Footer() {
  const year = new Date().getFullYear();
  const groups = footerGroups();
  return (
    <footer role="contentinfo" className="border-t border-pvs-navy-700 bg-pvs-navy-900">
      <div className="mx-auto w-full max-w-[1200px] px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-12">
          <div className="min-w-0">
            <Image
              src="/images/logo.png"
              alt={siteConfig.name}
              width={907}
              height={373}
              loading="lazy"
              className="h-14 w-auto"
            />
            <p className="mt-4 max-w-sm text-pvs-text-body">
              {siteConfig.tagline}. Proudly serving {SERVICE_AREA_PLAIN}. {HOME_TOWNS_NOTE}
            </p>
            <ul className="mt-4 flex flex-col gap-1 text-sm font-semibold text-pvs-text-strong">
              <li>{VETERAN_LINE}</li>
              <li>{VETERAN_DISCOUNT}</li>
              <li>{INSURED}</li>
            </ul>
            <ul className="mt-4 flex flex-col">
              {footerContactLinks().map((link) => (
                <li key={link.href}>
                  <FooterAnchor link={link} />
                </li>
              ))}
            </ul>
            <p className="mt-2 text-sm text-pvs-text-muted">{HOURS_PLAIN}</p>
            <p className="text-sm text-pvs-text-muted">{siteConfig.hoursNote}</p>
          </div>

          <nav aria-label="Footer" className="grid min-w-0 grid-cols-2 gap-x-6 gap-y-8 md:grid-cols-4">
            {groups.map((group) => (
              <div key={group.title} className="min-w-0">
                <h2 className="text-sm font-bold uppercase tracking-wide text-pvs-text-muted">{group.title}</h2>
                <ul className="mt-2 flex flex-col">
                  {group.links.map((link) => (
                    <li key={link.href}>
                      <FooterAnchor link={link} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>
        <p className="mt-10 border-t border-pvs-navy-700 pt-6 text-sm text-pvs-text-faint">
          &copy; {year} {siteConfig.name}. All rights reserved.
        </p>
      </div>
    </footer>
  );
}
