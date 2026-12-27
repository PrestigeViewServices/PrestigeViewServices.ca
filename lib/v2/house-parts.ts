import { SERVICE_OPTIONS } from "@/lib/crm/quote-shared";
import type { Season } from "./season";

/**
 * The parts of the house a visitor can tap to build a quote request.
 *
 * Each part names the plain job it stands for and the service on the request
 * form it belongs to (the same list the current form uses: SERVICE_OPTIONS in
 * lib/crm/quote-shared.ts). No prices anywhere: the quote is written by a
 * person after the request arrives.
 */
export type ServiceOption = (typeof SERVICE_OPTIONS)[number];

export type HousePartId =
  | "lights"
  | "gutters"
  | "windows"
  | "siding"
  | "deck"
  | "hedges"
  | "walkway"
  | "lawn"
  | "driveway";

export type HousePart = {
  id: HousePartId;
  /** The part's full name: the button's name for screen readers, and the checklist. */
  label: string;
  /** The one word shown on the picture. Always part of the full name. */
  short: string;
  /** Where its button sits on the 400 x 400 drawing. Each is at least 67 units both ways, 48 px on a 320 px phone. */
  box: { x: number; y: number; w: number; h: number };
  /** The job in plain words, for the running list. */
  job: (season: Season) => string;
  /** The service on the request form. */
  service: (season: Season) => ServiceOption;
};

const isWinter = (s: Season) => s === "winter";

export const HOUSE_PARTS: readonly HousePart[] = [
  {
    id: "lights",
    label: "Roofline lights",
    short: "Lights",
    box: { x: 70, y: 28, w: 200, h: 70 },
    job: () => "Put up holiday lights along the roofline",
    service: () => "Holiday lights",
  },
  {
    id: "gutters",
    label: "Gutters",
    short: "Gutters",
    box: { x: 12, y: 100, w: 316, h: 68 },
    job: () => "Clean out the gutters and downspouts",
    service: () => "Gutter cleaning",
  },
  {
    id: "windows",
    label: "Windows",
    short: "Windows",
    box: { x: 34, y: 170, w: 124, h: 75 },
    job: () => "Clean the windows",
    service: () => "Window cleaning",
  },
  {
    id: "siding",
    label: "Siding",
    short: "Siding",
    box: { x: 232, y: 170, w: 80, h: 110 },
    job: () => "Wash the siding",
    service: () => "Pressure or house washing",
  },
  {
    id: "deck",
    label: "Deck or patio",
    short: "Deck",
    box: { x: 316, y: 190, w: 84, h: 122 },
    job: (s) => (isWinter(s) ? "Clear snow off the deck or patio" : "Wash the deck or patio"),
    service: (s) => (isWinter(s) ? "Snow removal" : "Pressure or house washing"),
  },
  {
    id: "hedges",
    label: "Hedges",
    short: "Hedges",
    box: { x: 34, y: 247, w: 124, h: 67 },
    job: () => "Trim the hedges and shrubs",
    service: () => "Something else",
  },
  {
    id: "walkway",
    label: "Walkway and steps",
    short: "Walkway",
    box: { x: 160, y: 200, w: 70, h: 200 },
    job: (s) => (isWinter(s) ? "Shovel the walkway and steps" : "Wash the walkway and steps"),
    service: (s) => (isWinter(s) ? "Snow removal" : "Pressure or house washing"),
  },
  {
    id: "lawn",
    label: "Lawn",
    short: "Lawn",
    box: { x: 0, y: 316, w: 158, h: 84 },
    job: (s) => (isWinter(s) ? "Mow the lawn, starting in spring" : "Mow the lawn"),
    service: () => "Lawn mowing",
  },
  {
    id: "driveway",
    label: "Driveway",
    short: "Driveway",
    box: { x: 232, y: 314, w: 168, h: 86 },
    job: (s) => (isWinter(s) ? "Clear snow from the driveway" : "Wash the driveway"),
    service: (s) => (isWinter(s) ? "Snow removal" : "Pressure or house washing"),
  },
];

const IDS = new Set<string>(HOUSE_PARTS.map((p) => p.id));

export function isHousePartId(value: string): value is HousePartId {
  return IDS.has(value);
}

/** "windows,gutters" from the address bar, cleaned: known parts only, no repeats, drawing order. */
export function parseParts(value: string | null | undefined): HousePartId[] {
  if (!value) return [];
  const asked = new Set(value.split(",").map((v) => v.trim().toLowerCase()));
  return HOUSE_PARTS.filter((p) => asked.has(p.id)).map((p) => p.id);
}

/** The plain list of jobs for the chosen parts, in drawing order. */
export function jobsFor(parts: readonly string[], season: Season): string[] {
  return HOUSE_PARTS.filter((p) => parts.includes(p.id)).map((p) => p.job(season));
}

/** The request-form services the chosen parts add up to, in the form's own order, no repeats. */
export function servicesFor(parts: readonly string[], season: Season): ServiceOption[] {
  const wanted = new Set(HOUSE_PARTS.filter((p) => parts.includes(p.id)).map((p) => p.service(season)));
  return SERVICE_OPTIONS.filter((s) => wanted.has(s));
}

/** The quote page address that carries the chosen parts. Always the real address, never /v2. */
export function quoteHrefForParts(parts: readonly string[]): string {
  const clean = HOUSE_PARTS.filter((p) => parts.includes(p.id)).map((p) => p.id);
  return clean.length ? `/quote?parts=${clean.join(",")}` : "/quote";
}
