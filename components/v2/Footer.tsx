import Link from "next/link";
import { siteConfig } from "@/lib/site";
import { formatPhone } from "@/lib/utils";
import { V2_NAV } from "./nav";

/** "Mon-Fri" style ranges from shared site data, in plain words: "Mon to Fri". */
function plainRange(text: string): string {
  return text.replace(/\s*[\u2012-\u2015]\s*/g, " to ");
}

/**
 * The new design's footer. Everything in it comes from lib/site.ts, the same
 * source the current footer reads, so a number changed there changes here.
 */
export function Footer() {
  const year = new Date().getFullYear();
  return (
    <footer role="contentinfo" className="border-t border-pvs-navy-700 bg-pvs-navy-900">
      <div className="mx-auto grid w-full max-w-[1200px] gap-8 px-4 py-12 sm:grid-cols-2 sm:px-6 lg:px-8">
        <div className="min-w-0">
          <p className="text-lg font-bold text-pvs-text-strong">{siteConfig.name}</p>
          <p className="mt-1 text-pvs-text-muted">{siteConfig.serviceArea}</p>
          <p className="mt-4">
            <a
              href={`tel:${formatPhone(siteConfig.phone)}`}
              className="inline-flex min-h-12 items-center font-semibold text-pvs-sun underline-offset-4 hover:underline"
            >
              {siteConfig.phoneDisplay}
            </a>
          </p>
          <p>
            <a
              href={`mailto:${siteConfig.email}`}
              className="inline-flex min-h-12 items-center break-all text-pvs-text-body underline-offset-4 hover:underline"
            >
              {siteConfig.email}
            </a>
          </p>
          <p className="text-sm text-pvs-text-muted">{plainRange(siteConfig.hours)}</p>
        </div>
        <nav aria-label="Footer" className="min-w-0">
          <ul className="grid grid-cols-2 gap-x-4">
            {[...V2_NAV, { href: "/privacy", label: "Privacy" }].map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className="inline-flex min-h-12 min-w-12 items-center text-pvs-text-body underline-offset-4 hover:text-pvs-text-strong hover:underline"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <div className="border-t border-pvs-navy-700">
        <p className="mx-auto w-full max-w-[1200px] px-4 py-4 text-sm text-pvs-text-faint sm:px-6 lg:px-8">
          &copy; {year} {siteConfig.name}
        </p>
      </div>
    </footer>
  );
}
