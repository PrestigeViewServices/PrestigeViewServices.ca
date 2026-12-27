import { services } from "@/lib/content/services";
import { serviceAreas } from "@/lib/content/service-areas";
import { PORTAL_LOGIN_URL } from "@/lib/content/winter-packages";
import { siteConfig } from "@/lib/site";
import { telHref } from "./brand";

/**
 * Every link in the new footer. It keeps every link the current footer has
 * (components/footer.tsx), with the same addresses; tests/v2-site.test.ts
 * fails if one goes missing.
 */
export type FooterLink = { href: string; label: string; external?: boolean };
export type FooterGroup = { title: string; links: FooterLink[] };

/** The services the current footer lists, in its order. */
export const FOOTER_SERVICE_SLUGS = [
  "window-cleaning",
  "gutter-cleaning",
  "pressure-washing",
  "house-washing",
  "lawn-mowing",
  "hedge-trimming",
  "landscaping-services",
  "snow-removal",
  "junk-removal",
] as const;

export function footerGroups(): FooterGroup[] {
  const serviceLinks: FooterLink[] = FOOTER_SERVICE_SLUGS.flatMap((slug) => {
    const s = services.find((x) => x.slug === slug);
    return s ? [{ href: `/services/${s.slug}`, label: s.name }] : [];
  });
  return [
    {
      title: "Services",
      links: [...serviceLinks, { href: "/services", label: "All services" }],
    },
    {
      title: "Snow and winter",
      links: [
        { href: "/winter-packages", label: "Snow removal plans" },
        { href: "/live-map", label: "Live tractor map" },
        { href: "/winter-work", label: "Winter work" },
        { href: "/customer-portal", label: "Customer portal" },
        { href: PORTAL_LOGIN_URL, label: "Portal login", external: true },
      ],
    },
    {
      title: "Where we work",
      links: [
        ...serviceAreas.map((a) => ({ href: `/service-areas/${a.slug}`, label: a.name })),
        { href: "/service-areas", label: "All service areas" },
      ],
    },
    {
      title: "Company",
      links: [
        { href: "/about", label: "About" },
        { href: "/our-work", label: "Our work" },
        { href: "/meet-sam", label: "Meet Sam" },
        { href: "/careers", label: "Careers" },
        { href: "/insurance", label: "Insurance" },
        { href: "/refer", label: "Refer a neighbour" },
        { href: "/account", label: "My account" },
        { href: "/guides", label: "Guides" },
        { href: "/seasonal-planner", label: "Seasonal planner" },
        { href: "/faq", label: "FAQ" },
        { href: "/contact", label: "Contact" },
        { href: "/privacy", label: "Privacy" },
      ],
    },
  ];
}

export function footerContactLinks(): FooterLink[] {
  return [
    { href: telHref(), label: siteConfig.phoneDisplay },
    { href: `mailto:${siteConfig.email}`, label: siteConfig.email },
    { href: siteConfig.social.facebook, label: "Facebook", external: true },
    { href: siteConfig.social.instagram, label: "Instagram", external: true },
    { href: siteConfig.googleReviewUrl, label: "Leave us a Google review", external: true },
  ];
}

/** Every address in the footer, for the test. */
export function allFooterHrefs(): string[] {
  return [...footerGroups().flatMap((g) => g.links), ...footerContactLinks()].map((l) => l.href);
}
