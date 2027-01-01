import type { Season } from "@/lib/v2/season";

/**
 * The animated property on the home page: one Ottawa Valley place, and every
 * PVS service acted out on the spot where it happens.
 *
 * Words only. The drawing is in components/property-tour/. Keep the facts in
 * step with lib/content/services.ts: tests/property-tour.test.ts fails when a
 * service is missing here or a link goes nowhere.
 */
export type TourGroupId = "winter" | "yard" | "exterior" | "projects";

export type TourSceneId =
  | "snow"
  | "walkway"
  | "lights"
  | "spring"
  | "mowing"
  | "aeration"
  | "overseeding"
  | "dethatching"
  | "hedges"
  | "landscaping"
  | "fall"
  | "windows"
  | "gutters"
  | "siding"
  | "pressure"
  | "junk"
  | "cleanout"
  | "touchups"
  | "maintenance";

export type TourScene = {
  id: TourSceneId;
  group: TourGroupId;
  /** Short name on the button. */
  label: string;
  /** One plain sentence under the picture. */
  text: string;
  /** What the picture shows, for screen readers. */
  alt: string;
  season: Season;
  /** Services this scene stands for (slugs in lib/content/services.ts). Empty: no page yet. */
  services: readonly string[];
  /** Where "See this service" goes. Left out when there is no page yet. */
  href?: string;
  /** Where the camera looks on the 1200 x 675 drawing, and how close. */
  camera: { x: number; y: number; zoom: number };
};

export const TOUR_GROUPS: readonly { id: TourGroupId; label: string }[] = [
  { id: "winter", label: "Winter" },
  { id: "yard", label: "Lawn & Yard" },
  { id: "exterior", label: "Exterior Cleaning" },
  { id: "projects", label: "Projects & Hauling" },
];

export const TOUR_SCENES: readonly TourScene[] = [
  {
    id: "snow", group: "winter", label: "Snow removal", season: "winter",
    text: "Our tractors clear your driveway so you can get out the door. Homes in Petawawa and Pembroke. Salt is a separate add-on.",
    alt: "A PVS tractor clears a snowy driveway from the garage to the street",
    services: ["snow-removal", "seasonal-snow-contract"], href: "/winter-packages",
    camera: { x: 860, y: 480, zoom: 1.45 },
  },
  {
    id: "walkway", group: "winter", label: "Walkway shovelling", season: "winter",
    text: "Front walk, steps and entry shovelled by hand, right up to the door.",
    alt: "A crew member shovels the front walk from the door to the street",
    services: ["walkway-clearing"], href: "/services/walkway-clearing",
    camera: { x: 640, y: 480, zoom: 1.6 },
  },
  {
    id: "lights", group: "winter", label: "Light installation", season: "winter",
    text: "Holiday and permanent lights along your roofline. We install yours, or supply and install.",
    alt: "Coloured lights come on one by one along the roofline at dusk",
    services: [],
    camera: { x: 640, y: 330, zoom: 1.35 },
  },
  {
    id: "spring", group: "yard", label: "Spring cleanup", season: "spring",
    text: "Winter debris gathered, beds tidied and everything hauled away before the first cut.",
    alt: "Branches and old leaves are raked off the lawn into yard bags",
    services: ["spring-cleanup"], href: "/services/spring-cleanup",
    camera: { x: 350, y: 510, zoom: 1.5 },
  },
  {
    id: "mowing", group: "yard", label: "Lawn mowing", season: "summer",
    text: "Weekly or bi-weekly cuts with edging, trimming and a clean blow-off.",
    alt: "A crew member on a stand-on mower leaves clean stripes across the lawn",
    services: ["lawn-mowing"], href: "/services/lawn-mowing",
    camera: { x: 340, y: 510, zoom: 1.45 },
  },
  {
    id: "aeration", group: "yard", label: "Aeration", season: "spring",
    text: "Small plugs pulled from packed soil so water, air and roots can get down.",
    alt: "An aerator crosses the lawn, leaving small soil plugs behind it",
    services: ["aeration"], href: "/services/aeration",
    camera: { x: 330, y: 540, zoom: 1.75 },
  },
  {
    id: "overseeding", group: "yard", label: "Overseeding", season: "fall",
    text: "Thin spots filled in with a cold-tolerant seed blend. Best right after aeration.",
    alt: "Seed is spread over thin patches and new grass comes up",
    services: ["overseeding"], href: "/services/overseeding",
    camera: { x: 330, y: 540, zoom: 1.75 },
  },
  {
    id: "dethatching", group: "yard", label: "Dethatching", season: "spring",
    text: "The dead layer raked up and cleared so your lawn can drink and grow.",
    alt: "A power rake lifts dead grass out of the lawn",
    services: ["dethatching"], href: "/services/dethatching",
    camera: { x: 330, y: 540, zoom: 1.75 },
  },
  {
    id: "hedges", group: "yard", label: "Hedge trimming", season: "summer",
    text: "Cedar hedges and shrubs cut to clean, level lines, with the clippings taken away.",
    alt: "A trimmer levels the top of a tall cedar hedge",
    services: ["hedge-trimming"], href: "/services/hedge-trimming",
    camera: { x: 240, y: 440, zoom: 1.8 },
  },
  {
    id: "landscaping", group: "yard", label: "Landscaping", season: "summer",
    text: "Garden beds refreshed with mulch, crisp edging, shrubs and seasonal planting.",
    alt: "Fresh mulch, shrubs and flowers fill the garden bed under the front window",
    services: ["landscaping-services"], href: "/services/landscaping-services",
    camera: { x: 500, y: 430, zoom: 2 },
  },
  {
    id: "fall", group: "yard", label: "Fall cleanup", season: "fall",
    text: "Leaves blown out, gathered and hauled, so the lawn goes into winter clear.",
    alt: "Fallen maple leaves are blown across the lawn into a pile",
    services: ["fall-cleanup"], href: "/services/fall-cleanup",
    camera: { x: 340, y: 490, zoom: 1.4 },
  },
  {
    id: "windows", group: "exterior", label: "Window cleaning", season: "summer",
    text: "Glass washed by hand with a mop and squeegee, frames and sills wiped down.",
    alt: "A crew member squeegees the front window clean",
    services: ["window-cleaning"], href: "/services/window-cleaning",
    camera: { x: 500, y: 390, zoom: 2.1 },
  },
  {
    id: "gutters", group: "exterior", label: "Gutter cleaning", season: "fall",
    text: "Leaves and muck cleared out, then the downspouts flushed until they run.",
    alt: "Leaves are scooped out of the gutter and water runs from the downspout",
    services: ["gutter-cleaning"], href: "/services/gutter-cleaning",
    camera: { x: 700, y: 370, zoom: 1.7 },
  },
  {
    id: "siding", group: "exterior", label: "House washing", season: "summer",
    text: "Siding and soffits soft-washed to lift mildew and grime without harsh pressure.",
    alt: "A crew member brushes and rinses the siding clean",
    services: ["house-washing"], href: "/services/house-washing",
    camera: { x: 710, y: 400, zoom: 1.9 },
  },
  {
    id: "pressure", group: "exterior", label: "Pressure washing", season: "summer",
    text: "Driveways, walkways, decks and patios brought back from years of dirt.",
    alt: "A crew member pressure washes a stained driveway",
    services: ["pressure-washing"], href: "/services/pressure-washing",
    camera: { x: 880, y: 500, zoom: 1.5 },
  },
  {
    id: "junk", group: "projects", label: "Junk removal", season: "summer",
    text: "Furniture, appliances and yard debris loaded up and disposed of responsibly.",
    alt: "A couch, a fridge and a mattress are loaded into a dump trailer",
    services: ["junk-removal"], href: "/services/junk-removal",
    camera: { x: 960, y: 490, zoom: 1.6 },
  },
  {
    id: "cleanout", group: "projects", label: "Property cleanouts", season: "fall",
    text: "Garages, estates, move-outs and renovations cleared in one sweep.",
    alt: "A packed garage opens and its boxes are loaded into a trailer",
    services: ["property-cleanouts"], href: "/services/property-cleanouts",
    camera: { x: 950, y: 470, zoom: 1.6 },
  },
  {
    id: "touchups", group: "projects", label: "Property touch-ups", season: "spring",
    text: "The small exterior jobs that pile up, handled on their own or with another visit.",
    alt: "A crew member straightens a crooked window shutter",
    services: ["property-touch-ups"], href: "/services/property-touch-ups",
    camera: { x: 540, y: 390, zoom: 2.1 },
  },
  {
    id: "maintenance", group: "projects", label: "Year-round upkeep", season: "summer",
    text: "One crew and one point of contact, looking after the whole place season after season.",
    alt: "The whole property, with check marks on the roof, windows, hedge, lawn and driveway",
    services: ["property-maintenance"], href: "/services/property-maintenance",
    camera: { x: 600, y: 400, zoom: 1.06 },
  },
];

const FIRST_SCENE: Record<Season, TourSceneId> = {
  winter: "snow",
  spring: "spring",
  summer: "mowing",
  fall: "fall",
};

/** The tour opens on the job of the season. */
export function firstSceneIndex(season: Season): number {
  return Math.max(0, TOUR_SCENES.findIndex((s) => s.id === FIRST_SCENE[season]));
}

/** The quote page, with the service in the address when the site has one for it. */
export function tourQuoteHref(scene: TourScene): string {
  return scene.services[0] ? `/quote?service=${scene.services[0]}` : "/quote";
}
