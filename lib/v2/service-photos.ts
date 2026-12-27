import type { SitePhotoKey } from "@/components/v2/photos";
import { pairsForService, photosForService, type Photo, type PhotoPair, type PhotoService } from "@/lib/photos/manifest";

/**
 * Which photos a service page shows.
 *
 * Nine services have photos of their own. The others borrow from the nearest
 * one, the same way the current site does (SERVICE_GALLERY_ALIAS in
 * lib/content/work-categories.ts), and the page then says whose photos they
 * are instead of calling them its own.
 */
export type ServicePhotoPlan = {
  /** Whose photos these are. */
  from: PhotoService;
  /** False when the photos are borrowed from a related service. */
  own: boolean;
  hero: SitePhotoKey;
  /** Which part of the first photo to keep when it is cropped. */
  focus?: string;
};

const OWN: Record<PhotoService, { hero: SitePhotoKey; focus?: string }> = {
  "window-cleaning": { hero: "windowLadder", focus: "object-[50%_38%]" },
  "gutter-cleaning": { hero: "roofGutter", focus: "object-[65%_50%]" },
  "house-washing": { hero: "sidingAfter", focus: "object-[50%_40%]" },
  "pressure-washing": { hero: "deckWashed", focus: "object-[50%_70%]" },
  "junk-removal": { hero: "junkTrailer", focus: "object-[50%_45%]" },
  "hedge-trimming": { hero: "hedgeCrew", focus: "object-[50%_30%]" },
  "landscaping-services": { hero: "poolYard", focus: "object-[50%_45%]" },
  "lawn-mowing": { hero: "lawnStripes", focus: "object-[50%_60%]" },
  "snow-removal": { hero: "aerialDriveway" },
};

const BORROWED: Record<string, PhotoService> = {
  "spring-cleanup": "lawn-mowing",
  "fall-cleanup": "lawn-mowing",
  aeration: "lawn-mowing",
  dethatching: "lawn-mowing",
  overseeding: "lawn-mowing",
  "property-maintenance": "lawn-mowing",
  "property-touch-ups": "pressure-washing",
  "property-cleanouts": "junk-removal",
  "seasonal-snow-contract": "snow-removal",
  "walkway-clearing": "snow-removal",
};

/** Photo ids to show first, where the list's own order puts weaker ones on top. */
const FIRST: Partial<Record<PhotoService, readonly string[]>> = {
  "snow-removal": ["tractor-snowblowing-dawn-residential", "night-snow-plume-tractor", "crew-shovelling-deck-snowfall", "snow-job-05", "tractor-night-work-lights-snowy-trees", "aerial-tractor-townhome-driveways"],
  "landscaping-services": ["pool-deck-after-topsoil-pool", "pool-deck-lifting-old-slabs", "pool-deck-hauling-broken-slabs", "pool-deck-after-evening-wide", "hillside-garden-refresh-laurentian-valley", "trimmed-hedge-cleared-yard-ottawa-valley"],
};

export function photoPlanFor(slug: string): ServicePhotoPlan | null {
  if (Object.prototype.hasOwnProperty.call(OWN, slug)) return { from: slug as PhotoService, own: true, ...OWN[slug as PhotoService] };
  const from = Object.prototype.hasOwnProperty.call(BORROWED, slug) ? BORROWED[slug] : undefined;
  return from ? { from, own: false, ...OWN[from] } : null;
}

/** True before and after pairs (own photos only), then single photos that are not already on the page. */
export function photosForPlan(plan: ServicePhotoPlan, heroId: string, limit = 6): { pairs: PhotoPair[]; photos: Photo[] } {
  const pairs = plan.own ? pairsForService(plan.from) : [];
  const taken = new Set([heroId, ...pairs.flatMap((p) => [p.beforeId, p.afterId])]);
  const first = FIRST[plan.from] ?? [];
  const rank = (p: Photo) => (first.includes(p.id) ? first.indexOf(p.id) : first.length);
  const photos = photosForService(plan.from)
    .sort((a, b) => rank(a) - rank(b))
    .filter((p) => !taken.has(p.id) && !(p.pairId && !pairs.some((x) => x.id === p.pairId)))
    .slice(0, limit);
  return { pairs, photos };
}
