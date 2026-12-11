import type { DivisionSlug } from "./divisions";

export type Offer = {
  id: string;
  /** Set to false to hide everywhere without deleting */
  active: boolean;
  eyebrow?: string;
  headline: string;
  body: string;
  ctaLabel: string;
  /** Where the CTA goes, e.g. /request-service or /quote (both Aurora). */
  ctaHref: string;
  accent: "lawn" | "clearview" | "snowland";
  /** Which division this offer belongs to, used for filtering on division pages */
  division: DivisionSlug;
  /** Show in the global session-gated modal? Only one should be true at a time. */
  showInModal?: boolean;
};

export const offers: Offer[] = [
  // No percentage discounts are advertised anywhere on the site. The 15%
  // early-bird and 15% exterior bundle were both retired 2026-08-23 at the
  // owner's request. These offers sell timing instead.
  //
  // Deep winter set (December onward): snow mid-season, junk removal and
  // cleanouts between storms, and getting on the spring list. The fall
  // gutter and fall cleanup offers were retired once the ground froze.
  {
    id: "winter-reserve",
    active: true,
    eyebrow: "Snow Season Is On",
    headline: "Done Shovelling? Ask About a Mid-Season Spot",
    body: "Seasonal snow contracts mean you never call, never negotiate, and never shovel. Tractors on every route in Pembroke and Petawawa. Routes are capped so response times hold through a storm, and a mid-season spot is possible wherever a route still has room. Ask us and we will tell you straight.",
    ctaLabel: "See Snow Plans",
    ctaHref: "/winter-packages#packages",
    accent: "snowland",
    division: "snowland",
    showInModal: true,
  },
  {
    id: "winter-cleanout",
    active: true,
    eyebrow: "Between the Storms",
    headline: "Clear It Out Before the New Year",
    body: "The garage, so the car fits inside again. The basement, the estate, the renovation debris. The same insured crew loads it, sorts it, and hauls it away. Most single-family cleanouts are done in a day, and same-day junk pickup is often possible.",
    ctaLabel: "See Winter Work",
    ctaHref: "/winter-work",
    accent: "clearview",
    division: "clearview",
  },
  {
    id: "spring-list",
    active: true,
    eyebrow: "Plan Ahead",
    headline: "Get on the Spring List",
    body: "Spring cleanup and window cleaning calendars start filling in February. Put your name in while the snow is still on the ground, and your cleanup, first mow, windows, and gutters are lined up before the rush. Free quotes come back within one business day.",
    ctaLabel: "Get My Free Quote",
    ctaHref: "/quote",
    accent: "lawn",
    division: "lawnpros",
  },
];

export const activeOffers = offers.filter((o) => o.active);

export function getOffer(id: string): Offer | undefined {
  return offers.find((o) => o.id === id);
}

export function modalOffer(): Offer | null {
  return offers.find((o) => o.active && o.showInModal) ?? null;
}

export function offersForDivision(division: DivisionSlug): Offer[] {
  return activeOffers.filter((o) => o.division === division);
}
