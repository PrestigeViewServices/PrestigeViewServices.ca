/**
 * Local service-area landing pages. Each entry renders at
 * /service-areas/[slug] with a tailored H1, copy, and JSON-LD that mentions
 * the town by name. This is the single biggest local-SEO surface, Google
 * uses these pages to match "<service> + <city>" queries.
 *
 * Keep the order roughly by population / lead value (Petawawa first since
 * that's where PVS is based).
 */
export type ServiceArea = {
  slug: string;
  name: string;
  region: "ON";
  /** Short marketing tagline used as the H1 subline. */
  tagline: string;
  /** 1–2 sentence intro for the hero. Mention the town + the Valley. */
  intro: string;
  /** Why locals pick PVS here, 3 short bullets. */
  whyHere: string[];
  /** Notable nearby neighbourhoods / landmarks, adds long-tail keywords. */
  neighbourhoods: string[];
  /** Highlight 3–5 services most relevant to this town (service slugs). */
  topServices: string[];
  /** Approximate latitude/longitude for LocalBusiness JSON-LD. */
  geo: { lat: number; lng: number };
  /**
   * Unique local-texture paragraphs rendered on the town hub. Housing
   * styles, landmarks, how the town actually uses us. Anti-doorway-page
   * content: never reuse a paragraph between towns.
   */
  localNotes?: string[];
  /** 1-3 town-specific FAQs (also emitted as FAQPage JSON-LD). */
  faqs?: { q: string; a: string }[];
  /**
   * Snow-removal availability. "active" = full snow coverage (Petawawa only),
   * "expanding" = launching this season, reservations open (Pembroke).
   * Undefined = snow is not offered in this town, snow pages and links are
   * suppressed everywhere for it.
   */
  snowStatus?: "active" | "expanding";
};

/** Service slugs that belong to the snow division. Kept here (not imported
 * from services.ts) to avoid a circular content dependency. */
export const SNOW_SERVICE_SLUGS = [
  "snow-removal",
  "seasonal-snow-contract",
  "walkway-clearing",
] as const;

export function isSnowService(slug: string): boolean {
  return (SNOW_SERVICE_SLUGS as readonly string[]).includes(slug);
}

/** Lawn care runs in the home towns only, like snow. */
export const LAWN_CARE_SLUGS = [
  "lawn-mowing",
  "aeration",
  "dethatching",
  "overseeding",
] as const;

export function isLawnCare(slug: string): boolean {
  return (LAWN_CARE_SLUGS as readonly string[]).includes(slug);
}

/** The towns with snow removal and lawn care. */
const HOME_TOWNS = ["petawawa", "pembroke"];

export function isHomeTown(area: { slug: string }): boolean {
  return HOME_TOWNS.includes(area.slug);
}

/** Said wherever the full list of towns is shown. */
export const HOME_TOWNS_NOTE =
  "Snow removal and lawn care are available in Petawawa and Pembroke only.";

/**
 * Towns PVS no longer serves. Their old addresses go to /service-areas (the
 * redirects in the Next config; tests/service-towns.test.ts compares the two).
 */
export const FORMER_TOWNS = [
  "renfrew",
  "cobden",
  "arnprior",
  "eganville",
  "laurentian-valley",
] as const;

/** Whether a service/area combination page should exist at all. */
export function serviceOfferedInArea(
  serviceSlug: string,
  area: ServiceArea
): boolean {
  if (isSnowService(serviceSlug)) return area.snowStatus !== undefined;
  return !isLawnCare(serviceSlug) || isHomeTown(area);
}

/**
 * Where a "{Service} in {Town}" link should go: the dedicated service + town
 * page when that route exists for the pair, otherwise the general service
 * page. Keeps link text and link target saying the same thing.
 */
export function serviceInAreaHref(
  serviceSlug: string,
  area: ServiceArea
): string {
  return serviceOfferedInArea(serviceSlug, area)
    ? `/services/${serviceSlug}/${area.slug}`
    : `/services/${serviceSlug}`;
}

export const serviceAreas: ServiceArea[] = [
  {
    slug: "petawawa",
    name: "Petawawa",
    region: "ON",
    tagline: "Year-Round Property Care in Petawawa",
    intro:
      "Prestige View Services is based right here in Petawawa, looking after homes from Black Bay to Civic Centre Road.",
    whyHere: [
      "Local crew that knows every street from Petawawa Point to Doran Road",
      "Recurring lawn, window, and snow plans built for CFB family schedules",
      "Fully insured, with photo updates after every visit",
    ],
    neighbourhoods: [
      "Civic Centre",
      "Black Bay",
      "Garrison Petawawa",
      "Doran Road",
      "Old Highway 17",
      "Petawawa Point",
    ],
    topServices: [
      "lawn-mowing",
      "window-cleaning",
      "snow-removal",
      "gutter-cleaning",
      "spring-cleanup",
    ],
    geo: { lat: 45.8956, lng: -77.2814 },
    snowStatus: "active",
    localNotes: [
      "Petawawa is our home base. We are veteran operated and built around the Garrison Petawawa community, which is why serving members, veterans, and military families get 10% off every service we offer.",
      "We know the housing here because we work on all of it: PMQs and newer builds around the base, family homes in Civic Centre and along Doran Road, and the bigger riverfront lots out toward Black Bay and Petawawa Point. Sandy soil means lawns dry out fast in July, so we adjust cut heights through the season instead of scalping turf on a fixed setting.",
      "Posting season is real in this town. If you are moving in, moving out, or heading on deployment, we handle move-out cleanups, set up recurring care while you are away, and send photo updates after every visit so you can see the property from wherever you are posted.",
    ],
    faqs: [
      {
        q: "Do you offer a military discount in Petawawa?",
        a: "Yes, it is one of the things we are known for. Serving members, veterans, military families, and first responders get 10% off every service. It can't be combined with other offers above 10%, we always apply whichever discount saves you more. Just mention your service when you request your quote.",
      },
      {
        q: "Can you look after my property while I'm deployed or on course?",
        a: "That is one of the most common requests we get in Petawawa. We set up recurring lawn, window, and snow care, send photo updates after each visit, and bill one predictable amount so the home front runs itself while you're away.",
      },
    ],
  },
  {
    slug: "pembroke",
    name: "Pembroke",
    region: "ON",
    tagline: "Trusted Property Care for Pembroke Homes",
    intro:
      "From downtown Pembroke heritage homes to the new builds along Pembroke Street West, PVS is your year-round property care team.",
    whyHere: [
      "Recurring lawn care",
      "Snow removal launching in Pembroke this season, reservations open now",
    ],
    neighbourhoods: [
      "Downtown Pembroke",
      "Pembroke West",
      "Riverside Park",
      "Pembroke Heights",
      "Algonquin College area",
    ],
    topServices: [
      "window-cleaning",
      "gutter-cleaning",
      "lawn-mowing",
      "pressure-washing",
      "house-washing",
    ],
    geo: { lat: 45.8266, lng: -77.1106 },
    snowStatus: "expanding",
    localNotes: [
      "Pembroke has some of the best housing stock in the Valley, and some of the most demanding. The older brick homes downtown and around the heritage district have tall original windows, deep soffits, and gutters that sit under mature maples. That combination keeps our crews busy: window detail work in spring, and gutter cleaning that actually matters in fall because those trees drop everything.",
      "West-end subdivisions off Pembroke Street West are a different job entirely: newer vinyl siding that shows algae on the shaded side within a few seasons, bigger driveways worth pressure washing, and families who want the lawn handled on a set weekly rhythm. Same crew, different toolkit.",
      "We also look after small commercial fronts downtown and rental properties around the Algonquin College campus, where owners want one insured contact for glass, gutters, and exterior washing instead of three phone numbers. And this winter, Pembroke joins our snow routes: seasonal snow removal is expanding here from our Petawawa base, and reservations are open now.",
    ],
    faqs: [
      {
        q: "Can you clean the original windows on older Pembroke homes?",
        a: "Yes. Tall heritage windows with wood frames and storm panes get hand detailing, not just a fast squeegee pass. We are careful with old glazing and always dry the frames so paint and putty stay put.",
      },
      {
        q: "How often should gutters be cleaned under Pembroke's mature trees?",
        a: "Twice a year minimum, spring and late fall. Homes directly under big maples on streets like Mackay often need a third mid-fall visit because the gutters fill before the leaves finish dropping.",
      },
    ],
  },
  {
    slug: "deep-river",
    name: "Deep River",
    region: "ON",
    tagline: "Deep River Property Care That Shows Up",
    intro:
      "Deep River homeowners trust PVS for the unglamorous work that keeps a home looking sharp: gutters clear, glass spotless, siding clean.",
    whyHere: [
      "Reliable Deep River routes, even up Chalk River way",
      "Gutter care built for the town's tall pines and treed lots",
      "Exterior wash + window care that handles river-air buildup",
    ],
    neighbourhoods: [
      "Algonquin Park gateway",
      "Riverside Drive",
      "Holm Park",
      "Doran Road",
    ],
    topServices: [
      "gutter-cleaning",
      "window-cleaning",
      "pressure-washing",
      "house-washing",
      "spring-cleanup",
    ],
    geo: { lat: 46.1004, lng: -77.4979 },
    localNotes: [
      "Deep River sits right on the Ottawa River, and riverside living leaves a signature on a house: a fine film on the windows from river air, gutters that work overtime under the town's tall pines, and siding that weathers fast on the water-facing side. Our service calendar here is built around exactly those three things.",
      "A lot of our Deep River customers commute to CNL and want property care that runs without supervision: gutter and window visits handled on route day while you are at work, and a photo after the visit instead of a conversation you do not have time for.",
      "From Riverside Drive down to Holm Park, the properties here are established and treed, which we love. It also means spring cleanups are a real event: needles, cones, and a winter's worth of branches, gone in one visit.",
    ],
    faqs: [
      {
        q: "Do you run regular service routes up to Deep River?",
        a: "Yes. Deep River is a scheduled weekly route, not an occasional detour, so recurring gutter and window customers get the same steady rhythm as our Petawawa base.",
      },
      {
        q: "Why do my windows film up so fast near the river?",
        a: "Moisture off the river carries fine mineral and organic residue that dries onto glass, especially on the water-facing side. A spring and fall professional clean keeps it from etching in, and most riverside customers here run exactly that schedule.",
      },
    ],
  },
  {
    slug: "chalk-river",
    name: "Chalk River",
    region: "ON",
    tagline: "Chalk River Window, Gutter & Exterior Care",
    intro:
      "On Plant Road or off the highway, PVS covers Chalk River with the same routing as our Deep River runs.",
    whyHere: [
      "Bundled Chalk River + Deep River routes",
      "Exterior care built for long rural lots",
      "Window + gutter care for cottage and year-round properties",
    ],
    neighbourhoods: ["Plant Road", "Highway 17 corridor", "Manitou Lake"],
    topServices: [
      "gutter-cleaning",
      "window-cleaning",
      "pressure-washing",
      "house-washing",
    ],
    geo: { lat: 46.0167, lng: -77.4467 },
    localNotes: [
      "Chalk River properties run bigger and more rural than most of our service area: long driveways off the Highway 17 corridor, deep lots backing onto bush, and a mix of year-round homes and cottages out toward Manitou Lake. That changes the work. Exterior care here is about the right equipment and route timing, not a quick in-town pass.",
      "Our Chalk River visits ride on the same routes as Deep River. Gutter and window visits get bundled onto the same runs.",
      "For plant workers on rotation, we keep scheduling simple: the work happens on route day whether you are home or not, and the invoice and photos land in your inbox.",
    ],
    faqs: [
      {
        q: "Can you handle a large rural property in Chalk River?",
        a: "Yes, big lots are normal here. A full crew means long hedgerows and deep gutters get handled in a single scheduled visit.",
      },
    ],
  },
];

export function getServiceArea(slug: string): ServiceArea | undefined {
  return serviceAreas.find((a) => a.slug === slug);
}

/**
 * Towns listed on a service's own page as "{Service} in {Town}" links.
 *
 * Every town where the service is offered: two for snow and lawn care, all of
 * them for everything else.
 */
export function areasListedForService(serviceSlug: string): ServiceArea[] {
  return serviceAreas.filter((a) => serviceOfferedInArea(serviceSlug, a));
}

/** "Petawawa & Pembroke", or all the towns, for titles and headings. */
export function townsForService(serviceSlug: string): string {
  const names = areasListedForService(serviceSlug).map((a) => a.name);
  return `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}`;
}
