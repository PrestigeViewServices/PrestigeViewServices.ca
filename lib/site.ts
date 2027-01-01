export const siteConfig = {
  name: "Prestige View Services",
  shortName: "PVS",
  tagline: "Raising the Standard Across the Valley",
  description:
    "Window cleaning, gutters, washing and landscaping in Petawawa, Pembroke, Deep River & Chalk River. Snow removal and lawn care in Petawawa and Pembroke only.",
  url:
    process.env.NEXT_PUBLIC_SITE_URL || "https://prestigeviewservices.ca",
  phone: process.env.NEXT_PUBLIC_BUSINESS_PHONE || "+1-613-334-5858",
  phoneDisplay: "(613) 334-5858",
  email: "contact@prestigeviewservices.ca",
  serviceArea: "Petawawa, Pembroke, Deep River & Chalk River",
  hours: "Mon–Fri, 8:00am–5:00pm",
  /** Rendered under the hours wherever they appear. */
  hoursNote:
    "Calls and texts after hours are returned the next morning. Or email us anytime and we will get back to you shortly.",
  address: {
    streetAddress: "45 Water Tower Road",
    locality: "Petawawa",
    region: "ON",
    country: "CA",
  },
  social: {
    facebook: "https://facebook.com/prestigeviewservices",
    instagram: "https://instagram.com/prestigeviewservices",
  },
  /**
   * Google Business "leave a review" short link. Single source of truth —
   * edit here and every CTA + QR code regenerates from this value.
   */
  googleReviewUrl: "https://g.page/r/CQB2PdKcBZl-EAE/review",
} as const;

export type SiteConfig = typeof siteConfig;
