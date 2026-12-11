import Link from "next/link";
import {
  Phone,
  Mail,
  MapPin,
  Clock,
  Facebook,
  Instagram,
  Snowflake,
  Truck,
} from "lucide-react";
import { BrandLockup } from "@/components/brand-lockup";
import { HolidayNote } from "@/components/holiday-note";
import { ReviewCta } from "@/components/review-cta";
import { services } from "@/lib/content/services";
import { serviceAreas } from "@/lib/content/service-areas";
import { siteConfig } from "@/lib/site";
import { PORTAL_LOGIN_URL } from "@/lib/content/winter-packages";
import { formatPhone } from "@/lib/utils";

export function Footer() {
  // The core services, full internal-link grid for SEO + navigation.
  const CORE = [
    "window-cleaning",
    "gutter-cleaning",
    "pressure-washing",
    "house-washing",
    "lawn-mowing",
    "hedge-trimming",
    "landscaping-services",
    "snow-removal",
    "junk-removal",
  ];
  const featured = CORE.map((slug) =>
    services.find((s) => s.slug === slug)
  ).filter((s): s is NonNullable<typeof s> => Boolean(s));

  return (
    <footer className="mt-12 border-t border-surface-border bg-background/60">
      <div className="season-line" aria-hidden />
      <div className="container-max py-14">
        <div className="grid gap-10 md:grid-cols-12">
          <div className="md:col-span-4">
            <BrandLockup />
            <p className="mt-4 text-sm text-muted-foreground max-w-xs leading-relaxed">
              {siteConfig.tagline}. Proudly serving {siteConfig.serviceArea}.
            </p>
            <HolidayNote className="mt-3" />
            {/* Winter chip: snow first, then the work we take on between
                storms. Two halves that drop onto separate lines when the
                column is narrow, so it never overflows. */}
            <Link
              href="/winter-work"
              className="mt-4 inline-flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-sky-400/25 bg-gradient-to-r from-sky-400/10 to-amber-400/10 px-3.5 py-1.5 text-xs font-semibold text-foreground/90 transition-colors hover:border-sky-400/50"
            >
              <span className="inline-flex items-center gap-2">
                <Snowflake
                  className="h-3.5 w-3.5 shrink-0 text-sky-300"
                  aria-hidden
                />
                Snow removal all winter
              </span>
              <span className="inline-flex items-center gap-2">
                <Truck
                  className="h-3.5 w-3.5 shrink-0 text-amber-300"
                  aria-hidden
                />
                Junk removal &amp; cleanouts between storms
              </span>
            </Link>
            <div className="mt-5 flex items-center gap-3">
              <a
                href={siteConfig.social.facebook}
                aria-label="Facebook"
                className="grid h-9 w-9 place-items-center rounded-full border border-surface-border hover:bg-white/5 transition-colors"
              >
                <Facebook className="h-4 w-4" />
              </a>
              <a
                href={siteConfig.social.instagram}
                aria-label="Instagram"
                className="grid h-9 w-9 place-items-center rounded-full border border-surface-border hover:bg-white/5 transition-colors"
              >
                <Instagram className="h-4 w-4" />
              </a>
            </div>
          </div>

          <div className="md:col-span-3">
            <h3 className="text-sm font-semibold mb-4">Services</h3>
            <ul className="space-y-2.5 text-sm">
              {featured.map((s) => (
                <li key={s.slug}>
                  <Link
                    href={`/services/${s.slug}`}
                    className="text-muted-foreground hover:text-foreground transition-colors"
                  >
                    {s.name}
                  </Link>
                </li>
              ))}
              <li>
                <Link
                  href="/live-map"
                  className="text-muted-foreground hover:text-foreground transition-colors"
                >
                  Live Tractor Map
                </Link>
              </li>
              <li>
                <Link
                  href="/customer-portal"
                  className="text-muted-foreground hover:text-foreground transition-colors"
                >
                  Customer Portal
                </Link>
              </li>
              <li>
                <a
                  href={PORTAL_LOGIN_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-muted-foreground hover:text-foreground transition-colors"
                >
                  Customer Portal Login
                </a>
              </li>
              <li>
                <Link
                  href="/services"
                  className="text-primary hover:text-foreground transition-colors"
                >
                  All services →
                </Link>
              </li>
            </ul>
          </div>

          <div className="md:col-span-2">
            <h3 className="text-sm font-semibold mb-4">Service Areas</h3>
            <ul className="space-y-2.5 text-sm">
              {serviceAreas.map((a) => (
                <li key={a.slug}>
                  <Link
                    href={`/service-areas/${a.slug}`}
                    className="text-muted-foreground hover:text-foreground transition-colors"
                  >
                    {a.name}
                  </Link>
                </li>
              ))}
              <li>
                <Link
                  href="/service-areas"
                  className="text-primary hover:text-foreground transition-colors"
                >
                  All areas →
                </Link>
              </li>
            </ul>
          </div>

          <div className="md:col-span-3">
            <h3 className="text-sm font-semibold mb-4">Contact</h3>
            <ul className="space-y-3 text-sm text-muted-foreground">
              <li className="flex items-start gap-2">
                <MapPin className="h-4 w-4 mt-0.5 shrink-0 opacity-70" />
                <span>{siteConfig.serviceArea}</span>
              </li>
              <li className="flex items-start gap-2">
                <Phone className="h-4 w-4 mt-0.5 shrink-0 opacity-70" />
                <a
                  href={`tel:${formatPhone(siteConfig.phone)}`}
                  className="hover:text-foreground transition-colors"
                >
                  {siteConfig.phoneDisplay}
                </a>
              </li>
              <li className="flex items-start gap-2">
                <Mail className="h-4 w-4 mt-0.5 shrink-0 opacity-70" />
                <a
                  href={`mailto:${siteConfig.email}`}
                  className="hover:text-foreground transition-colors"
                >
                  {siteConfig.email}
                </a>
              </li>
              <li className="flex items-start gap-2">
                <Clock className="h-4 w-4 mt-0.5 shrink-0 opacity-70" />
                <span>
                  {siteConfig.hours}
                  <span className="mt-0.5 block text-xs opacity-70">
                    {siteConfig.hoursNote}
                  </span>
                </span>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-12 pt-6 border-t border-surface-border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-muted-foreground">
          <p>
            © {new Date().getFullYear()} {siteConfig.name}. All rights reserved.
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <ReviewCta variant="link" />
            <Link href="/refer" className="hover:text-foreground">
              Refer a Friend
            </Link>
            <Link href="/winter-work" className="hover:text-foreground">
              Winter Work
            </Link>
            <Link href="/fall-winter" className="hover:text-foreground">
              Fall &amp; Winter
            </Link>
            <Link href="/meet-sam" className="hover:text-foreground">
              Meet Sam
            </Link>
            <Link href="/account" className="hover:text-foreground">
              My Account
            </Link>
            <Link href="/about" className="hover:text-foreground">
              About
            </Link>
            <Link href="/guides" className="hover:text-foreground">
              Tips &amp; Guides
            </Link>
            <Link href="/seasonal-planner" className="hover:text-foreground">
              Seasonal Planner
            </Link>
            <Link href="/faq" className="hover:text-foreground">
              FAQ
            </Link>
            <Link href="/insurance" className="hover:text-foreground">
              Insurance
            </Link>
            <Link href="/careers" className="hover:text-foreground">
              Careers
            </Link>
            <Link href="/contact" className="hover:text-foreground">
              Contact
            </Link>
            <Link href="/privacy" className="hover:text-foreground">
              Privacy
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
