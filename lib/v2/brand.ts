import { siteConfig } from "@/lib/site";

/**
 * Brand wording for the new design, in one place.
 *
 * Every phrase here is copied from the current site (components/home/hero.tsx,
 * crew-strip.tsx, trust-strip.tsx, veteran-callout.tsx, lib/site.ts). Nothing
 * is invented. The site says "veteran operated", never "veteran owned"; the
 * owner is asked which he wants (docs/decisions/site.md).
 */
export const VETERAN_SHORT = "Veteran operated";
export const VETERAN_LINE = "Locally owned and veteran operated";
export const VETERAN_DISCOUNT = "Military and veteran discount";
export const INSURED = "Fully insured";

/** "Mon to Fri, 8:00am to 5:00pm": the site's hours with the dashes written as words. */
export function plainRange(text: string): string {
  return text.replace(/\s*[\u2012\u2013\u2014\u2015]\s*/g, " to ");
}

export const HOURS_PLAIN = plainRange(siteConfig.hours);

/** "Petawawa, Pembroke, Deep River and Chalk River". */
export const SERVICE_AREA_PLAIN = siteConfig.serviceArea.replace(/\s*&\s*/g, " and ");

/** Digits and plus sign only, for a tel: link. */
export function telHref(phone: string = siteConfig.phone): string {
  return `tel:${phone.replace(/[^0-9+]/g, "")}`;
}
