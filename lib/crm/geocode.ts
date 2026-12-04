import type { PrismaClient } from "@prisma/client";

/**
 * Local geocoding. The database already holds every civic address in
 * Petawawa, Pembroke, Deep River and Chalk River with coordinates (loaded
 * from Statistics Canada for canvassing), so a client's address is matched
 * against that table instead of being sent to an outside service.
 *
 * No match (new build, rural route, typo) leaves the property without a pin;
 * it can be set by hand on the property form.
 */

const SUFFIX: Record<string, string> = {
  street: "st",
  avenue: "ave",
  av: "ave",
  road: "rd",
  drive: "dr",
  crescent: "cres",
  cr: "cres",
  crt: "crt",
  court: "crt",
  ct: "crt",
  boulevard: "blvd",
  lane: "ln",
  place: "pl",
  highway: "hwy",
  terrace: "terr",
  ter: "terr",
  circle: "cir",
  trail: "trl",
  parkway: "pkwy",
  square: "sq",
  heights: "hts",
  line: "line",
  north: "n",
  south: "s",
  east: "e",
  west: "w",
};

/** PURE. "Maple Street West" and "MAPLE ST W." both become "maple st w". */
export function normalizeStreet(street: string): string {
  return street
    .toLowerCase()
    .replace(/[.,#]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => SUFFIX[w] ?? w)
    .join(" ");
}

/**
 * PURE. Splits "12B-345 Maple St W, Unit 2" into its civic number and street.
 * Returns null when there is no leading civic number (PO boxes, lot numbers).
 */
export function parseStreetAddress(
  raw: string
): { civic: string; street: string } | null {
  const first = raw.split(",")[0].trim();
  // "Unit-Civic Street" (e.g. "2-345 Maple St") or plain "345 Maple St".
  const m = first.match(/^(?:[\w]+\s*-\s*)?(\d+)[a-zA-Z]?\s+(.+)$/);
  if (!m) return null;
  const street = m[2].replace(/\b(?:unit|apt|suite|ste)\b.*$/i, "").trim();
  if (!street) return null;
  return { civic: m[1], street: normalizeStreet(street) };
}

/** Coordinates for an address from the local civic-address table, or null. */
export async function geocodeLocal(
  db: PrismaClient,
  addr: { streetAddress: string; city: string }
): Promise<{ lat: number; lng: number } | null> {
  const parsed = parseStreetAddress(addr.streetAddress);
  const city = addr.city.trim();
  if (!parsed || !city) return null;
  try {
    const candidates = await db.canvassAddress.findMany({
      where: {
        civicNumber: parsed.civic,
        city: { equals: city, mode: "insensitive" },
      },
      select: { street: true, lat: true, lng: true },
      take: 50,
    });
    const hit = candidates.find((c) => normalizeStreet(c.street) === parsed.street);
    return hit ? { lat: hit.lat, lng: hit.lng } : null;
  } catch {
    return null;
  }
}
