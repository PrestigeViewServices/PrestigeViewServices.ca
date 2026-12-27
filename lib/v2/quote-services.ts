/**
 * What a visitor can ask for, in plain words. The new design's own list: it
 * belongs to no other system, so nothing else being switched off can break it.
 * Used by the house builder and the guided quote questions.
 */
export const QUOTE_SERVICES = [
  "Lawn mowing",
  "Spring or fall cleanup",
  "Aeration, dethatching, overseeding",
  "Window cleaning",
  "Gutter cleaning",
  "Pressure or house washing",
  "Snow removal",
  "Interlock or landscaping",
  "Holiday lights",
  "Something else",
] as const;

export type QuoteService = (typeof QUOTE_SERVICES)[number];
