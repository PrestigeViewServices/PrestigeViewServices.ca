/**
 * What the town pages of the new design say.
 *
 * The words come from the same files the current pages read
 * (lib/content/service-areas.ts, local-copy.ts, services.ts and
 * work-categories.ts). A few lines are shortened here, for the new pages
 * only: `keep` uses only words of `said`, in the same order.
 * tests/v2-towns.test.ts checks that, and that every entry is still needed.
 *
 * The title, description and search-engine markup equal the current page's
 * (docs/decisions/site.md, "Town pages").
 */
export type Cut = {
  said: string;
  /** What is left of it. Empty: the whole line goes. */
  keep: string;
};

export const CUTS: readonly Cut[] = [
  { said: "photograph anything that needs attention, which on older Pembroke homes is often a seam or a hanger that a ten-dollar fix keeps from becoming a fascia repair.", keep: "photograph anything that needs attention, which on older Pembroke homes is often a seam or a hanger." },
  { said: "so a loose hanger gets fixed for pocket change instead of pulling a run of trough off the fascia in a thaw.", keep: "so a loose hanger gets fixed instead of pulling a run of trough off the fascia in a thaw." },
  { said: "and washing it off each spring is cheaper than repointing later.", keep: "" },
  { said: "billing is handled by e-transfer or card on file.", keep: "billing is handled by e-transfer or card." },
];

/** Places not listed on the new page, by town slug. */
export const PLACES_LEFT_OUT: Readonly<Record<string, readonly string[]>> = {
  "deep-river": ["Doran Road", "Algonquin Park gateway"],
};

/** A line of current content with the cuts made. Empty when nothing is left. */
export function plain(text: string): string {
  let out = text;
  for (const { said, keep } of CUTS) out = out.split(said).join(keep);
  return out
    .replace(/\s+/g, " ")
    .replace(/[,;:]\s*$/, ".")
    .trim();
}

export function plainList(lines: readonly string[] | undefined): string[] {
  return (lines ?? []).map(plain).filter(Boolean);
}

export function plainFaqs(faqs: readonly { q: string; a: string }[] | undefined): { q: string; a: string }[] {
  return (faqs ?? [])
    .map((f) => ({ q: f.q, a: plain(f.a) }))
    .filter((f) => f.a);
}

export function placesIn(area: { slug: string; neighbourhoods: readonly string[] }): string[] {
  const out = Object.prototype.hasOwnProperty.call(PLACES_LEFT_OUT, area.slug) ? PLACES_LEFT_OUT[area.slug] : [];
  return area.neighbourhoods.filter((n) => !out.includes(n));
}

/** The gallery for a kind of work (/our-work/<category>), and the service its photos are filed under. */
export function photoServiceForCategory(category: string): string {
  return category === "landscaping" ? "landscaping-services" : category;
}

/**
 * Up to `count` photos, starting at a different place in the list for each
 * town, so nine town pages do not all show the same three.
 */
export function turnTo<T>(items: readonly T[], turn: number, count: number): T[] {
  if (!items.length) return [];
  const from = (turn * count) % items.length;
  return [...items.slice(from), ...items.slice(0, from)].slice(0, count);
}
