/**
 * Every photo the new design may show, and every photo it may not.
 *
 * Built from a photo-by-photo audit of public/images (208 files looked at one
 * by one). The reasons are in docs/decisions/site-photos.md.
 *
 * The owner's rule: "Real PVS photos only. No plates, house numbers, children
 * or customer details without permission."
 *
 * - PHOTOS: cleared to show. Alt text says what is in the photo, not what the
 *   file name hopes is in it.
 * - PAIRS: a before and an after of the SAME spot. Nothing else is ever
 *   shown as before and after.
 * - EXCLUDED: never shown. A plate, a house number, a customer detail, or not
 *   a real photo. The files are left alone on disk.
 * - HELD: a commercial client's name is readable. Shown only after the owner
 *   confirms that client's permission (move the entry into PHOTOS).
 * - DUPLICATES: the same picture as one already in PHOTOS.
 *
 * Pure data: no React, no DOM. tests/photos-manifest.test.ts checks it
 * against the files on disk.
 */

/** Service slugs from lib/content/services.ts that have photos. */
export type PhotoService =
  | "window-cleaning"
  | "gutter-cleaning"
  | "house-washing"
  | "pressure-washing"
  | "junk-removal"
  | "hedge-trimming"
  | "landscaping-services"
  | "lawn-mowing"
  | "snow-removal";

export type PhotoKind = "before" | "after" | "single";

/**
 * "crew-face": a crew member can be recognised.
 * "confirm-crew-consent": shows a young-looking crew member; the owner is
 * asked to confirm consent is on file. See hidePhotosTagged().
 */
export type PhotoTag = "crew-face" | "confirm-crew-consent";

export type Photo = {
  id: string;
  /** Path under /public. */
  src: string;
  /** null for team and fleet photos that show no one service. */
  service: PhotoService | null;
  kind: PhotoKind;
  alt: string;
  width: number;
  height: number;
  /** Set only on the two halves of a true pair. */
  pairId?: string;
  tags?: readonly PhotoTag[];
};

/** A part of a photo, as fractions of its width and height. */
export type CropBox = { x: number; y: number; w: number; h: number };

export type PhotoPair = {
  id: string;
  /** The first is the main one. */
  services: readonly PhotoService[];
  beforeId: string;
  afterId: string;
  /**
   * "close": same spot, same direction; with beforeCrop the two line up well
   * enough to wipe one over the other (slider and reveals).
   * "loose": same spot from a different angle. Shown side by side only.
   */
  registration: "close" | "loose";
  /** The part of the before photo that matches the whole after photo. */
  beforeCrop?: CropBox;
  caption: string;
};

export type ExcludedReason = "plate" | "house-number" | "customer-details" | "not-a-real-photo";
export type ExcludedPhoto = { src: string; reason: ExcludedReason; detail: string };
export type HeldPhoto = { src: string; detail: string };

export const PHOTOS: readonly Photo[] = [
  { id: "window-after", src: "/images/beforeafter/window-after.jpg", service: "house-washing", kind: "after", alt: "The same window and siding after a wash: clean white siding and a bright window frame", width: 4032, height: 3024, pairId: "window-siding-wash" },
  { id: "window-before", src: "/images/beforeafter/window-before.jpg", service: "house-washing", kind: "before", alt: "A white sliding window on grey, weather-stained siding above a shingle roof, before washing", width: 4032, height: 3024, pairId: "window-siding-wash" },
  { id: "crew-banner-mowers", src: "/images/careers/crew-banner-mowers.webp", service: null, kind: "single", alt: "Three PVS crew members at the shop with mowers and a PVS banner", width: 1800, height: 1189, tags: ["crew-face"] },
  { id: "crew-gutter-scoop-roof", src: "/images/careers/crew-gutter-scoop-roof.webp", service: null, kind: "single", alt: "A PVS crew member scooping leaves out of a gutter from the roof", width: 1800, height: 1774, tags: ["crew-face", "confirm-crew-consent"] },
  { id: "crew-ladders-banner", src: "/images/careers/crew-ladders-banner.webp", service: null, kind: "single", alt: "Three PVS crew members holding ladders beside a PVS banner", width: 1800, height: 1375, tags: ["crew-face", "confirm-crew-consent"] },
  { id: "crew-loading-equipment", src: "/images/careers/crew-loading-equipment.webp", service: null, kind: "single", alt: "A PVS crew member loading a pressure washer and buckets into a truck", width: 1800, height: 1458, tags: ["crew-face"] },
  { id: "crew-roof-gutter-work", src: "/images/careers/crew-roof-gutter-work.webp", service: null, kind: "single", alt: "A PVS crew member clearing a gutter from a roof", width: 1800, height: 1046 },
  { id: "crew-truck-lineup", src: "/images/careers/crew-truck-lineup.webp", service: null, kind: "single", alt: "Five PVS crew members standing beside a white PVS truck", width: 1800, height: 1136, tags: ["crew-face", "confirm-crew-consent"] },
  { id: "crew-window-squeegee", src: "/images/careers/crew-window-squeegee.webp", service: null, kind: "single", alt: "A PVS crew member squeegeeing a window on a brick house, seen from behind", width: 1800, height: 1200 },
  { id: "crew-box-plow-tractor", src: "/images/crew/crew-box-plow-tractor.webp", service: null, kind: "single", alt: "PVS crew with a tractor and box plow at the shop", width: 1500, height: 2000, tags: ["crew-face"] },
  { id: "crew-tractor-front", src: "/images/crew/crew-tractor-front.webp", service: null, kind: "single", alt: "PVS crew standing in front of a John Deere tractor", width: 1500, height: 2000, tags: ["crew-face"] },
  { id: "crew-tractor-snowblowers", src: "/images/crew/crew-tractor-snowblowers.webp", service: null, kind: "single", alt: "PVS crew with tractors fitted with snowblowers", width: 1500, height: 2000, tags: ["crew-face"] },
  { id: "crew-tractor-walk-behind-blowers", src: "/images/crew/crew-tractor-walk-behind-blowers.webp", service: null, kind: "single", alt: "PVS crew with a tractor and walk-behind snowblowers", width: 1500, height: 2000, tags: ["crew-face"] },
  { id: "crew-truck-sunrise", src: "/images/crew/crew-truck-sunrise.webp", service: null, kind: "single", alt: "A PVS crew member in front of a pickup at sunrise", width: 1500, height: 2000, tags: ["crew-face", "confirm-crew-consent"] },
  { id: "crew-group-tractors-shop", src: "/images/fleet/crew-group-tractors-shop.webp", service: null, kind: "single", alt: "The PVS crew grouped with tractors and a truck outside the shop", width: 2000, height: 1500, tags: ["crew-face"] },
  { id: "fleet-lineup-shop-dusk", src: "/images/fleet/fleet-lineup-shop-dusk.webp", service: null, kind: "single", alt: "PVS trucks lined up outside the shop at dusk", width: 2000, height: 1500 },
  { id: "full-fleet-crew-drone-shop", src: "/images/fleet/full-fleet-crew-drone-shop.webp", service: null, kind: "single", alt: "Drone view of the PVS fleet and crew outside the shop", width: 2000, height: 1125 },
  { id: "tractor-lineup-blue-sky", src: "/images/fleet/tractor-lineup-blue-sky.webp", service: null, kind: "single", alt: "PVS tractors lined up under a blue sky", width: 1500, height: 2000 },
  { id: "tractor-lineup-box-plow-first-snow", src: "/images/fleet/tractor-lineup-box-plow-first-snow.webp", service: null, kind: "single", alt: "PVS tractors lined up after the first snow, a box plow in front", width: 1500, height: 2000 },
  { id: "tractors-snowblowers-night-snowfall-beacons", src: "/images/fleet/tractors-snowblowers-night-snowfall-beacons.webp", service: null, kind: "single", alt: "PVS tractors with snowblowers at night in falling snow, beacons on", width: 1500, height: 2000 },
  { id: "gutter-clean-after", src: "/images/gallery/gutter-cleaning/gutter-clean-after.jpg", service: "gutter-cleaning", kind: "after", alt: "A cleaned gutter seen from the roof edge, looking down a street", width: 1200, height: 1600 },
  { id: "gutter-clean-run", src: "/images/gallery/gutter-cleaning/gutter-clean-run.jpg", service: "gutter-cleaning", kind: "before", alt: "A gutter holding leaves and debris above a garden bed", width: 1200, height: 1600 },
  { id: "gutter-debris-before", src: "/images/gallery/gutter-cleaning/gutter-debris-before.jpg", service: "gutter-cleaning", kind: "single", alt: "A gutter run seen from the roof, above a fence and sheds", width: 1200, height: 1600 },
  { id: "gutter-hand-clearing", src: "/images/gallery/gutter-cleaning/gutter-hand-clearing.jpg", service: "gutter-cleaning", kind: "before", alt: "Wet, packed debris being cleared out of a gutter by hand", width: 1200, height: 1600 },
  { id: "gutter-job-01", src: "/images/gallery/gutter-cleaning/gutter-job-01.jpg", service: "gutter-cleaning", kind: "before", alt: "A gutter full of leaves and debris with trees behind", width: 1200, height: 1600 },
  { id: "gutter-job-02", src: "/images/gallery/gutter-cleaning/gutter-job-02.jpg", service: "gutter-cleaning", kind: "single", alt: "A roof edge and gutter above a deck, with a pool and gazebo in the yard", width: 1350, height: 1800 },
  { id: "gutter-job-03", src: "/images/gallery/gutter-cleaning/gutter-job-03.jpg", service: "gutter-cleaning", kind: "before", alt: "Close view of debris packed tight inside a gutter", width: 1350, height: 1800 },
  { id: "gutter-job-04", src: "/images/gallery/gutter-cleaning/gutter-job-04.jpg", service: "gutter-cleaning", kind: "after", alt: "A clean, empty gutter with the word After printed on the photo", width: 1350, height: 1800 },
  { id: "gutter-job-05", src: "/images/gallery/gutter-cleaning/gutter-job-05.jpg", service: "gutter-cleaning", kind: "single", alt: "A roof edge and gutter above a yard with a pool and gazebo", width: 1017, height: 1800 },
  { id: "gutter-job-06", src: "/images/gallery/gutter-cleaning/gutter-job-06.jpg", service: "gutter-cleaning", kind: "before", alt: "Leaves sitting in a gutter above a back yard", width: 1200, height: 1600 },
  { id: "gutter-job-07", src: "/images/gallery/gutter-cleaning/gutter-job-07.jpg", service: "gutter-cleaning", kind: "single", alt: "A gutter beside a deck and a chimney pipe", width: 1350, height: 1800 },
  { id: "gutter-job-08", src: "/images/gallery/gutter-cleaning/gutter-job-08.jpg", service: "gutter-cleaning", kind: "before", alt: "Leaves packed into the corner of a gutter", width: 1350, height: 1800 },
  { id: "gutter-job-10", src: "/images/gallery/gutter-cleaning/gutter-job-10.jpg", service: "gutter-cleaning", kind: "single", alt: "A roof corner and gutter above a pool deck", width: 1200, height: 1600 },
  { id: "gutter-job-11", src: "/images/gallery/gutter-cleaning/gutter-job-11.jpg", service: "gutter-cleaning", kind: "before", alt: "A gutter run packed with leaves and debris above a back yard with raised garden beds", width: 1200, height: 1600, pairId: "gutter-run-garden" },
  { id: "gutter-job-12", src: "/images/gallery/gutter-cleaning/gutter-job-12.jpg", service: "gutter-cleaning", kind: "after", alt: "The same gutter run above the same back yard, cleaned out", width: 1350, height: 1800, pairId: "gutter-run-garden" },
  { id: "gutter-job-13", src: "/images/gallery/gutter-cleaning/gutter-job-13.jpg", service: "gutter-cleaning", kind: "before", alt: "A gutter full of debris along a roof edge above a deck", width: 1350, height: 1800, pairId: "gutter-run-deck" },
  { id: "gutter-job-14", src: "/images/gallery/gutter-cleaning/gutter-job-14.jpg", service: "gutter-cleaning", kind: "after", alt: "The same gutter above the same deck, cleaned out", width: 1350, height: 1800, pairId: "gutter-run-deck" },
  { id: "gutter-packed-debris-before-cleaning", src: "/images/gallery/gutter-cleaning/gutter-packed-debris-before-cleaning.webp", service: "gutter-cleaning", kind: "before", alt: "A gutter packed with debris before cleaning", width: 1200, height: 1600 },
  { id: "cedar-hedge-squared-sunrise-petawawa", src: "/images/gallery/hedge-trimming/cedar-hedge-squared-sunrise-petawawa.webp", service: "hedge-trimming", kind: "after", alt: "A hedge trimmed square at sunrise, clippings on a tarp", width: 1600, height: 1201 },
  { id: "hedge-trimming-cleanup-crew-pembroke", src: "/images/gallery/hedge-trimming/hedge-trimming-cleanup-crew-pembroke.webp", service: "hedge-trimming", kind: "single", alt: "A PVS crew member loading hedge clippings during cleanup", width: 1201, height: 1600 },
  { id: "ladder-shaping-towering-cedar-hedge", src: "/images/gallery/hedge-trimming/ladder-shaping-towering-cedar-hedge.webp", service: "hedge-trimming", kind: "single", alt: "A PVS crew member on a ladder shaping a very tall cedar hedge", width: 1441, height: 1920, tags: ["crew-face"] },
  { id: "pole-trimmer-tall-cedar-hedge", src: "/images/gallery/hedge-trimming/pole-trimmer-tall-cedar-hedge.webp", service: "hedge-trimming", kind: "single", alt: "A PVS crew member using a pole trimmer on a tall cedar hedge, seen from behind", width: 1441, height: 1920 },
  { id: "shrub-pruning-crew-ottawa-valley", src: "/images/gallery/hedge-trimming/shrub-pruning-crew-ottawa-valley.webp", service: "hedge-trimming", kind: "single", alt: "A PVS crew member kneeling to prune a shrub beside a blue house", width: 900, height: 1600 },
  { id: "trimmed-shrubs-ottawa-valley-view", src: "/images/gallery/hedge-trimming/trimmed-shrubs-ottawa-valley-view.webp", service: "hedge-trimming", kind: "after", alt: "Trimmed shrubs with a view over the valley", width: 1201, height: 1600 },
  { id: "half-cleaned-siding-soft-wash-progress", src: "/images/gallery/house-washing/half-cleaned-siding-soft-wash-progress.webp", service: "house-washing", kind: "single", alt: "A PVS crew member brushing soap onto streaked white siding from a deck, part way through a wash", width: 1081, height: 1920, tags: ["crew-face", "confirm-crew-consent"] },
  { id: "rinsing-soffit-eaves-pressure-wand", src: "/images/gallery/house-washing/rinsing-soffit-eaves-pressure-wand.webp", service: "house-washing", kind: "single", alt: "Rinsing the eaves and soffit of a white house with a pressure wand", width: 1441, height: 1920 },
  { id: "siding-soffit-clean-after-ottawa-valley", src: "/images/gallery/house-washing/siding-soffit-clean-after-ottawa-valley.webp", service: "house-washing", kind: "after", alt: "Clean white siding and soffit at the corner of a house after washing", width: 1201, height: 1600 },
  { id: "soft-wash-brush-scrubbing-siding", src: "/images/gallery/house-washing/soft-wash-brush-scrubbing-siding.webp", service: "house-washing", kind: "single", alt: "A PVS crew member scrubbing siding with a soft-wash brush", width: 1081, height: 1920, tags: ["crew-face", "confirm-crew-consent"] },
  { id: "soft-wash-siding-crew-petawawa", src: "/images/gallery/house-washing/soft-wash-siding-crew-petawawa.webp", service: "house-washing", kind: "single", alt: "A PVS crew member in uniform spraying siding, seen from behind", width: 1201, height: 1600 },
  { id: "suds-soft-wash-siding-action", src: "/images/gallery/house-washing/suds-soft-wash-siding-action.webp", service: "house-washing", kind: "single", alt: "Suds running down white siding during a soft wash", width: 1441, height: 1920, tags: ["crew-face", "confirm-crew-consent"] },
  { id: "white-siding-clean-after-wash-pembroke", src: "/images/gallery/house-washing/white-siding-clean-after-wash-pembroke.webp", service: "house-washing", kind: "after", alt: "A clean white side wall after a house wash, with patio slabs below", width: 1201, height: 1600 },
  { id: "dump-trailer-empty-after-landfill-run", src: "/images/gallery/junk-removal/dump-trailer-empty-after-landfill-run.webp", service: "junk-removal", kind: "single", alt: "An empty PVS dump trailer at the landfill after a run", width: 1500, height: 2000 },
  { id: "dump-trailer-loaded-renovation-debris", src: "/images/gallery/junk-removal/dump-trailer-loaded-renovation-debris.webp", service: "junk-removal", kind: "single", alt: "A PVS dump trailer loaded with renovation debris at the landfill", width: 1500, height: 2000 },
  { id: "dump-trailer-tipping-load-landfill", src: "/images/gallery/junk-removal/dump-trailer-tipping-load-landfill.webp", service: "junk-removal", kind: "single", alt: "A PVS dump trailer tipping its load at the landfill", width: 1500, height: 2000 },
  { id: "junk-job-01", src: "/images/gallery/junk-removal/junk-job-01.jpg", service: "junk-removal", kind: "single", alt: "A utility trailer loaded with junk behind a PVS truck", width: 1350, height: 1800 },
  { id: "junk-job-02", src: "/images/gallery/junk-removal/junk-job-02.jpg", service: "junk-removal", kind: "single", alt: "A trailer loaded with junk on a residential street", width: 1350, height: 1800 },
  { id: "junk-job-04", src: "/images/gallery/junk-removal/junk-job-04.jpg", service: "junk-removal", kind: "single", alt: "A loaded junk trailer seen from the side under a grey sky", width: 1013, height: 1800 },
  { id: "junk-job-05", src: "/images/gallery/junk-removal/junk-job-05.jpg", service: "junk-removal", kind: "single", alt: "A white pickup loaded with old cabinets", width: 1013, height: 1800 },
  { id: "truck-dump-trailer-loaded-landfill", src: "/images/gallery/junk-removal/truck-dump-trailer-loaded-landfill.webp", service: "junk-removal", kind: "single", alt: "A PVS truck and loaded dump trailer at the landfill", width: 1500, height: 2000 },
  { id: "backyard-cleared-rock-border-after", src: "/images/gallery/landscaping/backyard-cleared-rock-border-after.webp", service: "landscaping-services", kind: "before", alt: "Overgrown brush and tall weeds at the edge of a yard", width: 1201, height: 1600 },
  { id: "beige-two-storey-manicured-property", src: "/images/gallery/landscaping/beige-two-storey-manicured-property.webp", service: "landscaping-services", kind: "after", alt: "A two-storey beige home with a neat lawn and garden beds", width: 1920, height: 1440 },
  { id: "hillside-garden-refresh-laurentian-valley", src: "/images/gallery/landscaping/hillside-garden-refresh-laurentian-valley.webp", service: "landscaping-services", kind: "after", alt: "A hillside garden with fresh graded soil and trimmed hedges, valley behind", width: 1600, height: 1201 },
  { id: "pool-deck-after-evening-wide", src: "/images/gallery/landscaping/pool-deck-after-evening-wide.webp", service: "landscaping-services", kind: "after", alt: "A pool yard with fresh graded soil in the evening, a crew member standing by the pool", width: 1350, height: 1800 },
  { id: "pool-deck-after-fresh-grade", src: "/images/gallery/landscaping/pool-deck-after-fresh-grade.webp", service: "landscaping-services", kind: "after", alt: "Freshly graded soil beside a pool and porch steps", width: 1200, height: 1600 },
  { id: "pool-deck-after-topsoil-pool", src: "/images/gallery/landscaping/pool-deck-after-topsoil-pool.webp", service: "landscaping-services", kind: "after", alt: "A backyard pool with freshly graded topsoil around it", width: 1200, height: 1600 },
  { id: "pool-deck-before-overgrown", src: "/images/gallery/landscaping/pool-deck-before-overgrown.webp", service: "landscaping-services", kind: "before", alt: "An overgrown slab path covered in vines beside a backyard pool", width: 1200, height: 1600 },
  { id: "pool-deck-hauling-broken-slabs", src: "/images/gallery/landscaping/pool-deck-hauling-broken-slabs.webp", service: "landscaping-services", kind: "single", alt: "A PVS crew member carrying a broken patio slab to a wheelbarrow", width: 900, height: 1600, tags: ["crew-face"] },
  { id: "pool-deck-lifting-old-slabs", src: "/images/gallery/landscaping/pool-deck-lifting-old-slabs.webp", service: "landscaping-services", kind: "single", alt: "A PVS crew member lifting old patio slabs beside a pool", width: 1013, height: 1800, tags: ["crew-face"] },
  { id: "stone-estate-manicured-lawn-gardens", src: "/images/gallery/landscaping/stone-estate-manicured-lawn-gardens.webp", service: "landscaping-services", kind: "single", alt: "A rough sloped yard with a hedge and a timber gazebo", width: 1441, height: 1920 },
  { id: "trimmed-hedge-cleared-yard-ottawa-valley", src: "/images/gallery/landscaping/trimmed-hedge-cleared-yard-ottawa-valley.webp", service: "landscaping-services", kind: "after", alt: "A trimmed hedge line and a mown clearing", width: 1600, height: 1201 },
  { id: "fresh-mow-stripes-front-lawn", src: "/images/gallery/lawn-mowing/fresh-mow-stripes-front-lawn.webp", service: "lawn-mowing", kind: "after", alt: "A front lawn with fresh mowing stripes under tall trees", width: 1201, height: 1600 },
  { id: "lawn-job-01", src: "/images/gallery/lawn-mowing/lawn-job-01.jpg", service: "lawn-mowing", kind: "single", alt: "A PVS crew member on a stand-on mower between two houses, clippings flying, seen from behind", width: 1350, height: 1800 },
  { id: "lawn-job-03", src: "/images/gallery/lawn-mowing/lawn-job-03.jpg", service: "lawn-mowing", kind: "after", alt: "A striped lawn with a brick house up the hill", width: 1013, height: 1800 },
  { id: "lawn-job-04", src: "/images/gallery/lawn-mowing/lawn-job-04.jpg", service: "lawn-mowing", kind: "single", alt: "A stand-on mower parked at the curb", width: 1350, height: 1800 },
  { id: "lawn-job-05", src: "/images/gallery/lawn-mowing/lawn-job-05.jpg", service: "lawn-mowing", kind: "single", alt: "A PVS crew member on a mower cutting long grass in a fenced yard", width: 1200, height: 1600 },
  { id: "lawn-job-07", src: "/images/gallery/lawn-mowing/lawn-job-07.jpg", service: "lawn-mowing", kind: "after", alt: "A striped back lawn with two crew members finishing along the fence", width: 1200, height: 1600 },
  { id: "lawn-job-08", src: "/images/gallery/lawn-mowing/lawn-job-08.jpg", service: "lawn-mowing", kind: "after", alt: "A wide striped lawn under a large maple", width: 1350, height: 1800 },
  { id: "lawn-job-09", src: "/images/gallery/lawn-mowing/lawn-job-09.jpg", service: "lawn-mowing", kind: "single", alt: "A PVS crew member blowing leaves, leaves flying past the camera", width: 1013, height: 1800 },
  { id: "mow-stripes-backyard-brick-home", src: "/images/gallery/lawn-mowing/mow-stripes-backyard-brick-home.webp", service: "lawn-mowing", kind: "after", alt: "Mowing stripes on a back lawn beside a brick home", width: 1441, height: 1920 },
  { id: "pvs-crew-fertilizer-spreader-modern-home", src: "/images/gallery/lawn-mowing/pvs-crew-fertilizer-spreader-modern-home.webp", service: "lawn-mowing", kind: "single", alt: "A PVS crew member pushing a fertilizer spreader across a lawn while another looks on", width: 1441, height: 1920 },
  { id: "stand-on-mower-backyard-stripes", src: "/images/gallery/lawn-mowing/stand-on-mower-backyard-stripes.webp", service: "lawn-mowing", kind: "after", alt: "A stand-on mower parked on a striped back lawn", width: 1200, height: 1600 },
  { id: "stand-on-mower-fence-line-stripes", src: "/images/gallery/lawn-mowing/stand-on-mower-fence-line-stripes.webp", service: "lawn-mowing", kind: "single", alt: "A PVS crew member mowing stripes along a fence line, seen from behind", width: 1200, height: 1600 },
  { id: "stand-on-mower-poolside-lawn", src: "/images/gallery/lawn-mowing/stand-on-mower-poolside-lawn.webp", service: "lawn-mowing", kind: "after", alt: "A stand-on mower on a striped lawn beside a pool", width: 1200, height: 1600 },
  { id: "string-trimming-brick-bungalow-hedge", src: "/images/gallery/lawn-mowing/string-trimming-brick-bungalow-hedge.webp", service: "lawn-mowing", kind: "single", alt: "A PVS crew member string trimming beside a brick bungalow, seen from behind", width: 1125, height: 1500 },
  { id: "striped-backyard-evergreens-deep-river", src: "/images/gallery/lawn-mowing/striped-backyard-evergreens-deep-river.webp", service: "lawn-mowing", kind: "after", alt: "A striped back lawn under tall evergreens", width: 1201, height: 1600 },
  { id: "two-person-crew-mow-trim-firepit", src: "/images/gallery/lawn-mowing/two-person-crew-mow-trim-firepit.webp", service: "lawn-mowing", kind: "single", alt: "Two PVS crew members mowing and trimming a fenced yard with a stone fire pit", width: 1200, height: 1600 },
  { id: "pressure-job-01", src: "/images/gallery/pressure-washing/pressure-job-01.jpg", service: "house-washing", kind: "single", alt: "A PVS crew member brushing the soffit of a blue house with a long pole", width: 1013, height: 1800, tags: ["crew-face", "confirm-crew-consent"] },
  { id: "pressure-job-04", src: "/images/gallery/pressure-washing/pressure-job-04.jpg", service: "pressure-washing", kind: "single", alt: "A PVS crew member pressure washing a deck in a cloud of mist", width: 1350, height: 1800 },
  { id: "pressure-job-05", src: "/images/gallery/pressure-washing/pressure-job-05.jpg", service: "pressure-washing", kind: "single", alt: "A PVS crew member pressure washing a raised deck", width: 1350, height: 1800 },
  { id: "pressure-job-06", src: "/images/gallery/pressure-washing/pressure-job-06.jpg", service: "pressure-washing", kind: "single", alt: "A wet, freshly washed grey deck beside a lake, a crew member working at the far end", width: 1350, height: 1800 },
  { id: "pressure-job-07", src: "/images/gallery/pressure-washing/pressure-job-07.jpg", service: "pressure-washing", kind: "after", alt: "A clean wooden deck and steps after pressure washing", width: 1350, height: 1800 },
  { id: "pressure-job-09", src: "/images/gallery/pressure-washing/pressure-job-09.jpg", service: "house-washing", kind: "single", alt: "A PVS crew member rinsing tan siding beside cedar trees", width: 1350, height: 1800 },
  { id: "aerial-tractor-plowing-snowy-street", src: "/images/gallery/snow-removal/aerial-tractor-plowing-snowy-street.webp", service: "snow-removal", kind: "single", alt: "Overhead view of a PVS tractor plowing a snowy street", width: 900, height: 1600 },
  { id: "aerial-tractor-townhome-driveways", src: "/images/gallery/snow-removal/aerial-tractor-townhome-driveways.webp", service: "snow-removal", kind: "single", alt: "Overhead view of a PVS tractor clearing townhome driveways", width: 1125, height: 2000 },
  { id: "aerial-tractor-wooded-driveway", src: "/images/gallery/snow-removal/aerial-tractor-wooded-driveway.webp", service: "snow-removal", kind: "single", alt: "Overhead view of a PVS tractor blowing snow off a wooded driveway", width: 1440, height: 981 },
  { id: "aerial-two-tractors-apartment-lot-night", src: "/images/gallery/snow-removal/aerial-two-tractors-apartment-lot-night.webp", service: "snow-removal", kind: "single", alt: "Night drone view of two PVS tractors clearing an apartment parking lot", width: 1125, height: 2000 },
  { id: "box-plow-townhouse-driveway", src: "/images/gallery/snow-removal/box-plow-townhouse-driveway.webp", service: "snow-removal", kind: "single", alt: "A PVS tractor with a box plow clearing a townhouse driveway", width: 1441, height: 1920 },
  { id: "cleared-driveway-night-holiday-lights", src: "/images/gallery/snow-removal/cleared-driveway-night-holiday-lights.webp", service: "snow-removal", kind: "after", alt: "A driveway cleared of snow at night in front of a garage with holiday lights", width: 1500, height: 2000 },
  { id: "cleared-driveway-night-scraped-clean", src: "/images/gallery/snow-removal/cleared-driveway-night-scraped-clean.webp", service: "snow-removal", kind: "after", alt: "A driveway scraped clean of snow at night", width: 1500, height: 2000 },
  { id: "cleared-driveway-night-stone-garage", src: "/images/gallery/snow-removal/cleared-driveway-night-stone-garage.webp", service: "snow-removal", kind: "after", alt: "A cleared driveway at night in front of a stone garage", width: 1500, height: 2000 },
  { id: "cleared-driveway-sunny-new-build", src: "/images/gallery/snow-removal/cleared-driveway-sunny-new-build.webp", service: "snow-removal", kind: "after", alt: "A cleared driveway on a sunny winter day in front of a new home", width: 1500, height: 2000 },
  { id: "crew-clearing-deck-railings-snow", src: "/images/gallery/snow-removal/crew-clearing-deck-railings-snow.webp", service: "snow-removal", kind: "single", alt: "Two PVS crew members clearing snow off a deck and its railings", width: 1500, height: 2000 },
  { id: "crew-shovelling-deck-snowfall", src: "/images/gallery/snow-removal/crew-shovelling-deck-snowfall.webp", service: "snow-removal", kind: "single", alt: "Two PVS crew members shovelling a deck in falling snow, seen from behind", width: 1500, height: 2000 },
  { id: "night-snow-plume-tractor", src: "/images/gallery/snow-removal/night-snow-plume-tractor.webp", service: "snow-removal", kind: "single", alt: "A PVS tractor throwing a plume of snow at night", width: 1081, height: 1920 },
  { id: "night-tractor-snowblowing-headlights", src: "/images/gallery/snow-removal/night-tractor-snowblowing-headlights.webp", service: "snow-removal", kind: "single", alt: "A PVS tractor with headlights on blowing snow at night", width: 900, height: 1600 },
  { id: "snow-job-01", src: "/images/gallery/snow-removal/snow-job-01.jpg", service: "snow-removal", kind: "single", alt: "A PVS tractor blowing snow off a driveway at night", width: 1013, height: 1800 },
  { id: "snow-job-02", src: "/images/gallery/snow-removal/snow-job-02.jpg", service: "snow-removal", kind: "single", alt: "Two PVS tractors parked outside the shop in winter", width: 1350, height: 1800 },
  { id: "snow-job-05", src: "/images/gallery/snow-removal/snow-job-05.jpg", service: "snow-removal", kind: "single", alt: "A PVS tractor and snowblower working down a snowy wooded lane", width: 1350, height: 1800 },
  { id: "snow-job-06", src: "/images/gallery/snow-removal/snow-job-06.jpg", service: "snow-removal", kind: "after", alt: "A PVS tractor on a wide cleared driveway under a winter sky", width: 1350, height: 1800 },
  { id: "snow-job-07", src: "/images/gallery/snow-removal/snow-job-07.jpg", service: "snow-removal", kind: "single", alt: "Two PVS crew members shovelling snow at a front entry", width: 1070, height: 1800, tags: ["crew-face", "confirm-crew-consent"] },
  { id: "snow-job-08", src: "/images/gallery/snow-removal/snow-job-08.jpg", service: "snow-removal", kind: "single", alt: "PVS crew going over the snow routes on a screen at the shop", width: 1350, height: 1800, tags: ["crew-face"] },
  { id: "snowblower-chute-arc-night-route-marker", src: "/images/gallery/snow-removal/snowblower-chute-arc-night-route-marker.webp", service: "snow-removal", kind: "single", alt: "Snow arcing from a snowblower chute at night beside a PVS route marker", width: 1500, height: 2000 },
  { id: "snowy-ranch-home-blue-sky", src: "/images/gallery/snow-removal/snowy-ranch-home-blue-sky.webp", service: "snow-removal", kind: "before", alt: "A ranch home with its driveway under deep snow on a blue-sky day", width: 1441, height: 1920 },
  { id: "tractor-cleared-driveway-sun-route-marker", src: "/images/gallery/snow-removal/tractor-cleared-driveway-sun-route-marker.webp", service: "snow-removal", kind: "after", alt: "A PVS tractor on a freshly cleared driveway in the sun, a route marker at the edge", width: 1500, height: 2000 },
  { id: "tractor-cleared-estate-driveway-winter", src: "/images/gallery/snow-removal/tractor-cleared-estate-driveway-winter.webp", service: "snow-removal", kind: "after", alt: "A PVS tractor on a cleared driveway in front of a large home in winter", width: 1441, height: 1920 },
  { id: "tractor-driveway-dawn-parked-suv", src: "/images/gallery/snow-removal/tractor-driveway-dawn-parked-suv.webp", service: "snow-removal", kind: "single", alt: "A PVS tractor clearing a driveway at dawn beside a parked SUV", width: 1500, height: 2000 },
  { id: "tractor-driveway-night-phone-marker", src: "/images/gallery/snow-removal/tractor-driveway-night-phone-marker.webp", service: "snow-removal", kind: "single", alt: "A PVS tractor in a driveway at night beside a PVS route marker", width: 1500, height: 2000 },
  { id: "tractor-headlights-night-fresh-tracks", src: "/images/gallery/snow-removal/tractor-headlights-night-fresh-tracks.webp", service: "snow-removal", kind: "single", alt: "A PVS tractor at the top of a driveway at night, fresh tracks in the snow", width: 1125, height: 2000 },
  { id: "tractor-night-driveway-around-truck", src: "/images/gallery/snow-removal/tractor-night-driveway-around-truck.webp", service: "snow-removal", kind: "single", alt: "A PVS tractor clearing a driveway at night around a parked truck", width: 1125, height: 2000 },
  { id: "tractor-night-street-snowblowing", src: "/images/gallery/snow-removal/tractor-night-street-snowblowing.webp", service: "snow-removal", kind: "single", alt: "A PVS tractor blowing snow along a street at night", width: 1081, height: 1920 },
  { id: "tractor-night-work-lights-snowy-trees", src: "/images/gallery/snow-removal/tractor-night-work-lights-snowy-trees.webp", service: "snow-removal", kind: "single", alt: "A PVS tractor with work lights on among snowy trees at night", width: 1125, height: 2000 },
  { id: "tractor-operator-snowblower-sunny-driveway", src: "/images/gallery/snow-removal/tractor-operator-snowblower-sunny-driveway.webp", service: "snow-removal", kind: "single", alt: "A PVS tractor operator clearing a sunny driveway with a snowblower", width: 1500, height: 2000 },
  { id: "tractor-rear-snowblower-night-white-doors", src: "/images/gallery/snow-removal/tractor-rear-snowblower-night-white-doors.webp", service: "snow-removal", kind: "single", alt: "A PVS tractor and rear snowblower at night beside white garage doors", width: 1125, height: 2000 },
  { id: "tractor-side-night-beacon-phone-number", src: "/images/gallery/snow-removal/tractor-side-night-beacon-phone-number.webp", service: "snow-removal", kind: "single", alt: "Side view of a PVS tractor at night with its beacon on", width: 1125, height: 2000 },
  { id: "tractor-snowblower-rear-street-dawn", src: "/images/gallery/snow-removal/tractor-snowblower-rear-street-dawn.webp", service: "snow-removal", kind: "single", alt: "A PVS tractor and snowblower from behind on a street at dawn", width: 1500, height: 2000 },
  { id: "tractor-snowblowing-dawn-residential", src: "/images/gallery/snow-removal/tractor-snowblowing-dawn-residential.webp", service: "snow-removal", kind: "single", alt: "A PVS tractor blowing snow off a driveway at dawn", width: 1500, height: 2000 },
  { id: "tractor-snowblowing-night-driver-cab", src: "/images/gallery/snow-removal/tractor-snowblowing-night-driver-cab.webp", service: "snow-removal", kind: "single", alt: "A PVS tractor blowing snow at night, the operator visible in the cab", width: 1500, height: 2000 },
  { id: "tractor-snowblowing-night-route-marker", src: "/images/gallery/snow-removal/tractor-snowblowing-night-route-marker.webp", service: "snow-removal", kind: "single", alt: "A PVS tractor blowing snow at night beside a PVS route marker", width: 1125, height: 2000 },
  { id: "tractor-sunny-cleared-driveway", src: "/images/gallery/snow-removal/tractor-sunny-cleared-driveway.webp", service: "snow-removal", kind: "after", alt: "A PVS tractor on a cleared driveway on a sunny day", width: 1441, height: 1920 },
  { id: "tractors-staged-night-snowfall", src: "/images/gallery/snow-removal/tractors-staged-night-snowfall.webp", service: "snow-removal", kind: "single", alt: "Two PVS tractors staged at night in falling snow", width: 1441, height: 1920 },
  { id: "commercial-glass-tower", src: "/images/gallery/window-cleaning/commercial-glass-tower.jpg", service: "window-cleaning", kind: "single", alt: "A PVS crew member squeegeeing a large commercial window, seen from inside through the suds", width: 900, height: 1600 },
  { id: "interior-team-action", src: "/images/gallery/window-cleaning/interior-team-action.jpg", service: "window-cleaning", kind: "single", alt: "Two PVS crew members cleaning interior glass, one on a ladder", width: 1013, height: 1800, tags: ["crew-face", "confirm-crew-consent"] },
  { id: "ladder-second-storey-window-cleaning", src: "/images/gallery/window-cleaning/ladder-second-storey-window-cleaning.webp", service: "window-cleaning", kind: "single", alt: "A PVS crew member on a ladder cleaning a second-storey window", width: 1201, height: 1600 },
  { id: "ladder-squeegee-cottage-upper-window", src: "/images/gallery/window-cleaning/ladder-squeegee-cottage-upper-window.webp", service: "window-cleaning", kind: "single", alt: "A PVS crew member on a ladder squeegeeing an upper window, flower box in front", width: 1441, height: 1920 },
  { id: "ladder-upper-window-flower-boxes", src: "/images/gallery/window-cleaning/ladder-upper-window-flower-boxes.webp", service: "window-cleaning", kind: "single", alt: "A PVS crew member on a ladder at an upper window above flower boxes", width: 1350, height: 1800 },
  { id: "modern-dark-frame-01", src: "/images/gallery/window-cleaning/modern-dark-frame-01.jpg", service: "window-cleaning", kind: "after", alt: "Clean dark-framed windows reflecting the yard", width: 1200, height: 1600 },
  { id: "modern-dark-frame-02", src: "/images/gallery/window-cleaning/modern-dark-frame-02.jpg", service: "window-cleaning", kind: "after", alt: "Clean dark-framed windows seen along the wall, reflecting the street", width: 1200, height: 1600 },
  { id: "residential-bay-window", src: "/images/gallery/window-cleaning/residential-bay-window.jpg", service: "window-cleaning", kind: "after", alt: "A clean three-panel window on a brick home reflecting the trees", width: 1600, height: 1200 },
  { id: "residential-extended-ladder", src: "/images/gallery/window-cleaning/residential-extended-ladder.jpg", service: "window-cleaning", kind: "single", alt: "A PVS crew member standing on a porch roof to clean an upper window", width: 1350, height: 1800, tags: ["crew-face"] },
  { id: "residential-pvs-uniform", src: "/images/gallery/window-cleaning/residential-pvs-uniform.jpg", service: "window-cleaning", kind: "single", alt: "A PVS crew member in uniform cleaning a window on a white house, seen from behind", width: 1350, height: 1800 },
  { id: "residential-second-story", src: "/images/gallery/window-cleaning/residential-second-story.jpg", service: "window-cleaning", kind: "single", alt: "A PVS crew member cleaning a window from a deck", width: 1350, height: 1800, tags: ["crew-face"] },
  { id: "skylight-clean-after", src: "/images/gallery/window-cleaning/skylight-clean-after.jpg", service: "window-cleaning", kind: "after", alt: "The same skylight cleared of debris, with clear glass", width: 1200, height: 1600, pairId: "skylight-clean" },
  { id: "skylight-debris-before", src: "/images/gallery/window-cleaning/skylight-debris-before.jpg", service: "window-cleaning", kind: "before", alt: "A skylight with dull glass, ringed by leaves and debris on the roof", width: 1200, height: 1600, pairId: "skylight-clean" },
  { id: "skylight-roof-crew", src: "/images/gallery/window-cleaning/skylight-roof-crew.jpg", service: "window-cleaning", kind: "after", alt: "A clean skylight on a shingle roof, the cleaner standing over it", width: 1200, height: 1600 },
  { id: "skylight-shadow-clean", src: "/images/gallery/window-cleaning/skylight-shadow-clean.jpg", service: "window-cleaning", kind: "after", alt: "A clean skylight with the shadow of the crew member who cleaned it", width: 1200, height: 1600 },
  { id: "squeegee-exterior-window-bungalow", src: "/images/gallery/window-cleaning/squeegee-exterior-window-bungalow.webp", service: "window-cleaning", kind: "single", alt: "A crew member squeegeeing a bungalow window", width: 1201, height: 1600 },
  { id: "stone-bungalow-clean-windows", src: "/images/gallery/window-cleaning/stone-bungalow-clean-windows.webp", service: "window-cleaning", kind: "after", alt: "A stone bungalow with clean windows on a sunny day", width: 1170, height: 1560 },
  { id: "stone-residence-after", src: "/images/gallery/window-cleaning/stone-residence-after.jpg", service: "window-cleaning", kind: "after", alt: "A large clean black-framed window in a stone wall reflecting a patio", width: 1350, height: 1800 },
  { id: "storefront-squeegee-action", src: "/images/gallery/window-cleaning/storefront-squeegee-action.jpg", service: "window-cleaning", kind: "single", alt: "A PVS crew member squeegeeing a storefront window, seen from inside", width: 900, height: 1600 },
  { id: "timber-home-streakfree", src: "/images/gallery/window-cleaning/timber-home-streakfree.jpg", service: "window-cleaning", kind: "single", alt: "A PVS crew member cleaning windows on a timber home under construction", width: 900, height: 1600 },
  { id: "window-job-01", src: "/images/gallery/window-cleaning/window-job-01.jpg", service: "window-cleaning", kind: "after", alt: "A clean window seen from the roof, reflecting the house next door", width: 1350, height: 1800 },
  { id: "window-job-02", src: "/images/gallery/window-cleaning/window-job-02.jpg", service: "window-cleaning", kind: "after", alt: "A clean upper window seen from the roof", width: 1350, height: 1800 },
  { id: "window-job-03", src: "/images/gallery/window-cleaning/window-job-03.jpg", service: "window-cleaning", kind: "after", alt: "A row of clean windows on a stone-faced building reflecting the road", width: 1350, height: 1800 },
  { id: "window-job-04", src: "/images/gallery/window-cleaning/window-job-04.jpg", service: "window-cleaning", kind: "after", alt: "Four clean windows in a row reflecting the sky", width: 1350, height: 1800 },
  { id: "window-job-05", src: "/images/gallery/window-cleaning/window-job-05.jpg", service: "window-cleaning", kind: "after", alt: "Clean tall windows reflecting the street", width: 1350, height: 1800 },
];

export const PAIRS: readonly PhotoPair[] = [
  {
    id: "window-siding-wash",
    services: ["house-washing", "window-cleaning"],
    beforeId: "window-before",
    afterId: "window-after",
    registration: "close",
    beforeCrop: { x: 0.19, y: 0.205, w: 0.64, h: 0.64 },
    caption: "One window and the siding around it, before and after a wash.",
  },
  {
    id: "gutter-run-garden",
    services: ["gutter-cleaning"],
    beforeId: "gutter-job-11",
    afterId: "gutter-job-12",
    registration: "loose",
    caption: "One gutter run above the same back yard, before and after cleaning.",
  },
  {
    id: "gutter-run-deck",
    services: ["gutter-cleaning"],
    beforeId: "gutter-job-13",
    afterId: "gutter-job-14",
    registration: "loose",
    caption: "One gutter above the same deck, before and after cleaning.",
  },
  {
    id: "skylight-clean",
    services: ["window-cleaning"],
    beforeId: "skylight-debris-before",
    afterId: "skylight-clean-after",
    registration: "loose",
    caption: "One skylight, before and after cleaning. Photographed from opposite sides.",
  },
];

/** Never shown. The files stay on disk untouched. */
export const EXCLUDED: readonly ExcludedPhoto[] = [
  { src: "/images/beforeafter/house-after.jpg", reason: "not-a-real-photo", detail: "Placeholder colour panel with the word placeholder on it, not a photo" },
  { src: "/images/beforeafter/house-before.jpg", reason: "not-a-real-photo", detail: "Placeholder colour panel with the word placeholder on it, not a photo" },
  { src: "/images/crew/crew-support-truck.webp", reason: "plate", detail: "Front licence plate of the truck is partly readable" },
  { src: "/images/gallery/gutter-cleaning/crew-ladder-gutters.jpg", reason: "house-number", detail: "House number readable on the door glass and on the plaque beside it" },
  { src: "/images/gallery/gutter-cleaning/gutter-flush-stone-two-storey-home.webp", reason: "house-number", detail: "House number readable beside the garage" },
  { src: "/images/gallery/gutter-cleaning/gutter-job-09.jpg", reason: "plate", detail: "Rear plate of a parked car is visible (out of focus)" },
  { src: "/images/gallery/gutter-cleaning/harnessed-tech-flushing-roof-gutters.webp", reason: "plate", detail: "Front plate of a parked SUV is visible (not legible)" },
  { src: "/images/gallery/junk-removal/junk-job-03.jpg", reason: "plate", detail: "Trailer licence plate is fully readable" },
  { src: "/images/gallery/landscaping/interlock-walkway-after-charcoal-border.webp", reason: "house-number", detail: "House number readable on the plaque by the door" },
  { src: "/images/gallery/landscaping/interlock-walkway-after-wide.webp", reason: "house-number", detail: "House number readable on the plaque on the brick wall" },
  { src: "/images/gallery/landscaping/interlock-walkway-before-old-pavers.webp", reason: "house-number", detail: "House number readable beside the front door" },
  { src: "/images/gallery/landscaping/interlock-walkway-compacting-crew.webp", reason: "house-number", detail: "House number readable beside the front door" },
  { src: "/images/gallery/landscaping/interlock-walkway-excavation-sand-base.webp", reason: "house-number", detail: "Part of the house number plaque and a name-style sign by the door are in frame" },
  { src: "/images/gallery/landscaping/interlock-walkway-laying-pavers.webp", reason: "plate", detail: "Rear plate of a neighbour's car is visible (not legible)" },
  { src: "/images/gallery/landscaping/interlock-walkway-plate-compactor-base.webp", reason: "plate", detail: "Front plates of parked neighbour vehicles are visible (not legible)" },
  { src: "/images/gallery/landscaping/interlock-walkway-polymeric-sand-finish.webp", reason: "house-number", detail: "Last digit of the house number is readable at the left edge" },
  { src: "/images/gallery/lawn-mowing/aerial-drone-property.jpg", reason: "plate", detail: "Rear plate of a PVS truck is visible" },
  { src: "/images/gallery/lawn-mowing/fresh-cut-front-lawn-brick-home.webp", reason: "house-number", detail: "House number readable on the brick beside the door light" },
  { src: "/images/gallery/lawn-mowing/lawn-job-02.jpg", reason: "plate", detail: "Rear plate of the truck is fully readable" },
  { src: "/images/gallery/lawn-mowing/lawn-job-06.jpg", reason: "house-number", detail: "House number readable beside the garage" },
  { src: "/images/gallery/pressure-washing/pressure-job-02.jpg", reason: "house-number", detail: "House number readable above the garage door" },
  { src: "/images/gallery/pressure-washing/pressure-job-03.jpg", reason: "house-number", detail: "House number readable beside the front door" },
  { src: "/images/gallery/pressure-washing/pressure-job-08.jpg", reason: "house-number", detail: "House number readable beside the front door" },
  { src: "/images/gallery/snow-removal/aerial-tractor-leaving-cleared-driveway.webp", reason: "plate", detail: "Rear plate of the pickup in the driveway is visible (not legible)" },
  { src: "/images/gallery/snow-removal/crew-shovelling-walkway-front-door.webp", reason: "plate", detail: "Rear plate of the parked SUV is visible (not legible)" },
  { src: "/images/gallery/snow-removal/pvs-truck-commercial-lot-night.webp", reason: "plate", detail: "Front plate of the truck is visible, and the commercial client's signs are readable" },
  { src: "/images/gallery/snow-removal/snow-job-03.jpg", reason: "plate", detail: "Front plate of a truck is visible (not legible)" },
  { src: "/images/gallery/snow-removal/snow-job-09.jpg", reason: "plate", detail: "Rear plate of a parked car is visible (not legible)" },
  { src: "/images/gallery/snow-removal/snow-job-10.jpg", reason: "house-number", detail: "House number visible beside the garage" },
  { src: "/images/gallery/snow-removal/snow-job-11.jpg", reason: "house-number", detail: "House number readable beside the garage" },
  { src: "/images/gallery/snow-removal/snow-job-12.jpg", reason: "plate", detail: "Rear plate of a parked SUV is visible (not legible)" },
  { src: "/images/gallery/snow-removal/snow-job-13.jpg", reason: "house-number", detail: "Full street address (number and street name) is lettered above the garage" },
  { src: "/images/gallery/snow-removal/tractor-blade-clearing-driveway-blue-sky.webp", reason: "plate", detail: "Rear plate of a parked car is visible (not legible)" },
  { src: "/images/gallery/snow-removal/tractor-cab-route-tablet.webp", reason: "customer-details", detail: "The cab tablet shows the route map with customer stops marked on named streets" },
  { src: "/images/gallery/snow-removal/tractor-cleared-driveway-bluebird-day.webp", reason: "house-number", detail: "Full street address (number and street name) is lettered above the garage" },
  { src: "/images/gallery/snow-removal/tractor-night-holiday-lights-house.webp", reason: "plate", detail: "Front plate of a parked pickup is visible" },
  { src: "/images/gallery/snow-removal/tractor-snowblowing-sunrise-residential.webp", reason: "house-number", detail: "House number readable beside the garage" },
  { src: "/images/gallery/window-cleaning/cape-cod-home.jpg", reason: "house-number", detail: "House number readable above the front door, and the edge of a car plate is in frame" },
  { src: "/images/gallery/window-cleaning/heritage-home-bay-window-clean.webp", reason: "house-number", detail: "House number readable on the plaque by the door" },
  { src: "/images/gallery/window-cleaning/residential-home-exterior.jpg", reason: "house-number", detail: "House number readable beside the garage" },
  { src: "/images/gallery/window-cleaning/two-storey-porch-home-clean-windows.webp", reason: "house-number", detail: "House number readable on the porch, and a passer-by who may be a minor is on the street" },
];

/** A commercial client's name is readable. Not shown until the owner confirms permission. */
export const HELD: readonly HeldPhoto[] = [
  { src: "/images/gallery/window-cleaning/aw-drive-thru.jpg", detail: "Restaurant sign readable" },
  { src: "/images/gallery/window-cleaning/aw-exterior-rain.jpg", detail: "Restaurant sign readable" },
  { src: "/images/gallery/window-cleaning/downtown-storefront-sip-social.webp", detail: "Storefront sign readable" },
  { src: "/images/gallery/window-cleaning/neighbours-storefront.jpg", detail: "Store sign readable" },
  { src: "/images/gallery/window-cleaning/pembroke-victorian-home.jpg", detail: "Law office sign readable" },
  { src: "/images/gallery/window-cleaning/petro-canada-storefront.jpg", detail: "Gas station sign readable through the glass; also shows a young-looking crew member" },
  { src: "/images/gallery/window-cleaning/star-set-jewellers.jpg", detail: "Store sign readable" },
];

/** The same picture as a photo already in PHOTOS (value is that photo's id). */
export const DUPLICATES: Readonly<Record<string, string>> = {
  "/images/gallery/snow-removal/drone-tractor-snowblowing-driveway.webp": "aerial-tractor-wooded-driveway",
  "/images/gallery/snow-removal/snow-job-04.jpg": "aerial-tractor-wooded-driveway",
  "/images/gallery/snow-removal/snow-job-14.jpg": "tractor-operator-snowblower-sunny-driveway",
  "/images/gallery/window-cleaning/residential-dormer.jpg": "window-before",
  "/images/gallery/window-cleaning/storefront-squeegee.jpg": "storefront-squeegee-action",
};
// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const BY_ID: ReadonlyMap<string, Photo> = new Map(PHOTOS.map((p) => [p.id, p]));

export function getPhoto(id: string): Photo | undefined {
  return BY_ID.get(id);
}

export function getPair(id: string): PhotoPair | undefined {
  return PAIRS.find((p) => p.id === id);
}

/** Both halves of a pair. Throws if the manifest is broken (a test guards this). */
export function pairPhotos(pair: PhotoPair): { before: Photo; after: Photo } {
  const before = BY_ID.get(pair.beforeId);
  const after = BY_ID.get(pair.afterId);
  if (!before || !after) throw new Error(`Pair ${pair.id} points at a photo that is not in PHOTOS`);
  return { before, after };
}

/** True pairs for a service. Empty means: there is no real before and after to show. */
export function pairsForService(service: PhotoService): PhotoPair[] {
  return PAIRS.filter((p) => p.services.includes(service));
}

/**
 * The pair a wipe effect (slider or reveal) may use for a service, or null.
 * Only "close" pairs qualify: a loose pair wiped over itself would look like
 * a trick, so those are shown side by side instead.
 */
export function wipePairForService(service: PhotoService): PhotoPair | null {
  return PAIRS.find((p) => p.registration === "close" && p.services.includes(service)) ?? null;
}

/** Photos of one service, halves of true pairs first, then afters, then the rest. */
export function photosForService(service: PhotoService, photos: readonly Photo[] = PHOTOS): Photo[] {
  const rank = (p: Photo) => (p.pairId ? 0 : p.kind === "after" ? 1 : 2);
  return photos
    .filter((p) => p.service === service)
    .map((p, i) => ({ p, i }))
    .sort((a, b) => rank(a.p) - rank(b.p) || a.i - b.i)
    .map((x) => x.p);
}

/** Team and fleet photos (no single service). */
export function teamPhotos(photos: readonly Photo[] = PHOTOS): Photo[] {
  return photos.filter((p) => p.service === null);
}

/** Services that have at least one photo, in the order of PHOTO_SERVICES. */
export const PHOTO_SERVICES: readonly { slug: PhotoService; label: string }[] = [
  { slug: "window-cleaning", label: "Windows" },
  { slug: "gutter-cleaning", label: "Gutters" },
  { slug: "house-washing", label: "House washing" },
  { slug: "pressure-washing", label: "Pressure washing" },
  { slug: "lawn-mowing", label: "Lawn care" },
  { slug: "hedge-trimming", label: "Hedges" },
  { slug: "landscaping-services", label: "Landscaping" },
  { slug: "junk-removal", label: "Junk removal" },
  { slug: "snow-removal", label: "Snow" },
];

/**
 * Drop photos carrying a tag. Use hidePhotosTagged("confirm-crew-consent")
 * to pull every photo of the young-looking crew member in one line if the
 * owner says consent is not on file.
 */
export function hidePhotosTagged(tag: PhotoTag, photos: readonly Photo[] = PHOTOS): Photo[] {
  return photos.filter((p) => !p.tags?.includes(tag));
}

const BLOCKED: ReadonlySet<string> = new Set([
  ...EXCLUDED.map((e) => e.src),
  ...HELD.map((h) => h.src),
]);

/** True when a path must not be shown by the new design. */
export function isBlockedSrc(src: string): boolean {
  return BLOCKED.has(src);
}
