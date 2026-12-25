import type { Metadata } from "next";
import { siteConfig } from "@/lib/site";
import { services } from "@/lib/content/services";
import { serviceAreas } from "@/lib/content/service-areas";

/**
 * Shared search / social metadata helpers.
 *
 * Why this file exists:
 *  - Next.js replaces the root layout's `openGraph` whenever a page sets its
 *    own, so a page that only set title/description/url silently lost the
 *    share image, site name and locale. `openGraphFor` puts them back.
 *  - The business must be ONE entity in structured data. Only the root
 *    layout describes it; every other page points at it by `BUSINESS_ID`.
 */

/** Site origin with no trailing slash. */
export const SITE_ORIGIN = siteConfig.url.replace(/\/$/, "");

/** The one `@id` of the business node declared in app/layout.tsx. */
export const BUSINESS_ID = `${SITE_ORIGIN}/#business`;

/** Use as `provider` (or any other reference) instead of redeclaring the business. */
export const BUSINESS_REF = { "@id": BUSINESS_ID } as const;

/**
 * THE business node, rendered once on every page by app/layout.tsx. It is the
 * only description of the business in structured data: one company, based at
 * one address, that serves the towns in `areaServed`.
 */
export function businessJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    "@id": BUSINESS_ID,
    name: siteConfig.name,
    description: siteConfig.description,
    slogan: siteConfig.tagline,
    url: siteConfig.url,
    telephone: siteConfig.phone,
    email: siteConfig.email,
    image: `${siteConfig.url}/images/og-default.png`,
    logo: `${siteConfig.url}/images/logo.png`,
    priceRange: "$$",
    areaServed: [
      ...serviceAreas.map((a) => ({
        "@type": "City",
        name: a.name,
        address: {
          "@type": "PostalAddress",
          addressRegion: a.region,
          addressCountry: "CA",
        },
      })),
      { "@type": "AdministrativeArea", name: "Ottawa Valley" },
    ],
    geo: {
      "@type": "GeoCoordinates",
      latitude: 45.8956,
      longitude: -77.2814,
    },
    address: {
      "@type": "PostalAddress",
      streetAddress: siteConfig.address.streetAddress,
      addressLocality: siteConfig.address.locality,
      addressRegion: siteConfig.address.region,
      addressCountry: siteConfig.address.country,
    },
    openingHours: "Mo-Fr 08:00-17:00",
    hasOfferCatalog: {
      "@type": "OfferCatalog",
      name: "Property Care Services",
      itemListElement: services.map((s) => ({
        "@type": "Offer",
        itemOffered: {
          "@type": "Service",
          name: s.name,
          description: s.shortDescription,
        },
      })),
    },
    // AggregateRating + review JSON-LD removed. Per Google's rich-result
    // policy, fabricated review data violates structured-data guidelines.
    // Once Trustindex (or the Places API) exposes real review counts +
    // ratings, we can re-add these blocks driven from the live data.
    sameAs: [siteConfig.social.facebook, siteConfig.social.instagram],
  };
}

/** Absolute URL for a site path ("/services" -> "https://…/services"). */
export function absoluteUrl(path: string): string {
  if (/^https?:\/\//.test(path)) return path;
  const clean = path.startsWith("/") ? path : `/${path}`;
  return clean === "/" ? SITE_ORIGIN : `${SITE_ORIGIN}${clean}`;
}

/** The default share image, also used by the root layout. */
export const DEFAULT_OG_IMAGE = {
  url: "/images/og-default.png",
  width: 1200,
  height: 630,
  alt: `${siteConfig.name}, ${siteConfig.tagline}`,
};

type OpenGraph = NonNullable<Metadata["openGraph"]>;

/**
 * A complete page-level `openGraph` block: the page's own URL, title and
 * description, plus the site defaults a page-level block would otherwise
 * drop (type, locale, site name, share image).
 */
export function openGraphFor(page: {
  /** Site path of the page, e.g. "/services/snow-removal/petawawa". */
  path: string;
  title: string;
  description: string;
  /** Page-specific share image(s). Defaults to the site image. */
  images?: OpenGraph["images"];
}): OpenGraph {
  return {
    type: "website",
    locale: "en_CA",
    siteName: siteConfig.name,
    url: absoluteUrl(page.path),
    title: page.title,
    description: page.description,
    images: page.images ?? [DEFAULT_OG_IMAGE],
  };
}

/** Longest meta description we emit for a service + town page. */
export const SERVICE_TOWN_DESCRIPTION_MAX = 155;

const QUOTE_TAIL = "Free quote within one business day.";

function includesText(haystack: string, needle: string): boolean {
  return haystack.toLowerCase().includes(needle.toLowerCase());
}

/** "Residential Snow Removal" -> "Residential snow removal". */
function sentenceCase(name: string): string {
  return name.charAt(0).toUpperCase() + name.slice(1).toLowerCase();
}

/** Cut at a word boundary so the text never ends mid-word. */
function clipAtWord(text: string, max: number): string {
  if (text.length <= max) return text;
  const room = Math.max(0, max - 3);
  const cut = text.slice(0, room + 1);
  const lastSpace = cut.lastIndexOf(" ");
  const clipped = (lastSpace > 0 ? cut.slice(0, lastSpace) : cut.slice(0, room))
    .replace(/[\s,;:]+$/, "");
  return `${clipped}...`;
}

/** The whole sentences of `text` that fit in `max`, or "" when none does. */
function wholeSentences(text: string, max: number): string {
  const end = text.slice(0, max + 1).lastIndexOf(". ");
  return end > 0 ? text.slice(0, end + 1) : "";
}

/**
 * Meta description for a service + town page (/services/[slug]/[area]).
 *
 * Rule: it always names the service and the town, in plain words, inside
 * the first 155 characters, and never runs past 155.
 *
 * It leads with the page's own local sentence when one exists (so no two
 * pages share a description). When that sentence does not name both the
 * service and the town, a short factual lead ("Lawn mowing in Petawawa.")
 * goes in front of it. Pages with no local copy use the service's own short
 * description behind the same lead. No wording is invented here.
 */
export function serviceTownDescription(input: {
  serviceName: string;
  areaName: string;
  /** The service's one-line description (used when there is no local copy). */
  shortDescription: string;
  /** First paragraph of the page's local copy, when it has any. */
  localIntro?: string;
}): string {
  const { serviceName, areaName, shortDescription, localIntro } = input;
  const max = SERVICE_TOWN_DESCRIPTION_MAX;
  const lead = `${sentenceCase(serviceName)} in ${areaName}.`;

  const firstSentence = localIntro?.split(". ")[0]?.trim().replace(/\.$/, "");
  const namesBoth = (text: string) =>
    includesText(text, serviceName) && includesText(text, areaName);

  const body = firstSentence ? `${firstSentence}.` : shortDescription.trim();
  const needsLead = !namesBoth(body);
  const start = needsLead ? `${lead} ${body}` : body;

  const withTail = (text: string) => {
    const full = `${text} ${QUOTE_TAIL}`;
    return full.length <= max ? full : text;
  };

  if (start.length <= max) return withTail(start);

  // Too long. Keep whole sentences when at least one fits behind the lead,
  // otherwise cut at a word boundary. Never mid-word.
  const whole = wholeSentences(start, max);
  if (whole.length > (needsLead ? lead.length : 0)) return withTail(whole);
  return clipAtWord(start, max);
}
