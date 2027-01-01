/**
 * Which photos a service page shows, in order, chosen by the owner.
 * Each one shows this service being done by our own crew, or its result.
 * A service that is not listed uses its gallery in work-categories.ts, and
 * if it has none of its own, the drawn property.
 *
 * Every path is in lib/photos/manifest.ts, where the privacy rules are
 * tested. Plates, house numbers and other companies' names are blurred in
 * the files themselves.
 */
export type ServicePhoto = { src: string; alt: string; caption?: string };
export type ServicePhotoSet = {
  hero: ServicePhoto;
  /** One large picture above the others. */
  lead?: ServicePhoto;
  photos: ServicePhoto[];
};

export const servicePhotos: Record<string, ServicePhotoSet> = {
  "window-cleaning": {
    hero: { src: "/images/gallery/window-cleaning/hand-washing-window-dark-siding.webp", alt: "Crew member cleaning an exterior window by hand" },
    photos: [
      { src: "/images/gallery/window-cleaning/ladder-upper-window-flower-boxes.webp", alt: "Upper-storey window being cleaned above a flower garden", caption: "Upper windows too" },
      { src: "/images/gallery/window-cleaning/squeegee-window-beside-lake.webp", alt: "PVS crew member using a squeegee on a window beside a lake" },
      { src: "/images/gallery/window-cleaning/ladder-tall-windows-wood-home.webp", alt: "Crew member on a ladder cleaning tall windows on a wood-sided home" },
      { src: "/images/gallery/window-cleaning/wiping-window-frame-cedar-siding.webp", alt: "Crew member wiping down a window frame, squeegee in hand", caption: "Frames wiped down" },
      { src: "/images/gallery/window-cleaning/front-window-beside-porch.webp", alt: "Crew member cleaning a large front window beside a porch" },
      { src: "/images/gallery/window-cleaning/two-crew-older-two-storey-home.webp", alt: "Two crew members cleaning windows on an older two-storey home" },
    ],
  },
  "gutter-cleaning": {
    hero: { src: "/images/gallery/gutter-cleaning/rinsing-gutter-from-roof.webp", alt: "PVS crew member rinsing out a gutter" },
    photos: [
      { src: "/images/gallery/gutter-cleaning/scrubbing-porch-gutter-exterior.webp", alt: "Crew member scrubbing the outside of a porch gutter", caption: "Gutter exteriors" },
      { src: "/images/gallery/gutter-cleaning/harness-hose-gutter-edge.webp", alt: "Crew member in a harness clearing a gutter with a hose" },
      { src: "/images/gallery/gutter-cleaning/harness-rinsing-roof-edge.webp", alt: "Crew member in a harness rinsing a roof edge and gutter" },
    ],
  },
  "house-washing": {
    hero: { src: "/images/gallery/house-washing/two-crew-brushing-white-siding.webp", alt: "Two PVS crew members brushing and rinsing white siding" },
    photos: [
      { src: "/images/gallery/house-washing/brushing-soffit-blue-home.webp", alt: "Crew member brushing the soffit and gutter of a blue-sided home", caption: "Soffits and gutters" },
      { src: "/images/gallery/house-washing/crew-washing-tan-siding.webp", alt: "Crew washing the siding and windows of a tan-sided home" },
      { src: "/images/gallery/house-washing/white-siding-clean-after-wash-pembroke.webp", alt: "Clean white siding and soffit after a house wash" },
    ],
  },
  "pressure-washing": {
    hero: { src: "/images/gallery/pressure-washing/pressure-washing-wood-tone-deck.webp", alt: "PVS crew member pressure washing a wood-toned deck" },
    photos: [
      { src: "/images/gallery/pressure-washing/pressure-job-07.jpg", alt: "Clean deck and steps after pressure washing", caption: "The same deck as above, once it was done" },
      { src: "/images/gallery/pressure-washing/rinsing-deck-railing.webp", alt: "Crew member rinsing a deck railing" },
      { src: "/images/gallery/pressure-washing/washing-deck-beside-house.webp", alt: "PVS crew member washing a deck beside a house" },
      { src: "/images/gallery/pressure-washing/washing-front-porch-sun.webp", alt: "Crew member washing a front porch, wet boards shining in the sun" },
    ],
  },
  "lawn-mowing": {
    hero: { src: "/images/gallery/lawn-mowing/two-person-crew-mow-trim-firepit.webp", alt: "Two PVS crew members mowing and trimming around a stone fire pit patio" },
    lead: { src: "/images/gallery/lawn-mowing/striped-backyard-birch-trees.webp", alt: "Freshly mowed backyard with clean stripes" },
    photos: [
      { src: "/images/gallery/lawn-mowing/john-deere-zero-turn-mower.webp", alt: "John Deere zero-turn mower", caption: "Our equipment" },
      { src: "/images/gallery/lawn-mowing/mowing-stripes-fenced-backyard.webp", alt: "PVS crew member mowing stripes in a fenced backyard" },
      { src: "/images/gallery/lawn-mowing/striped-lawn-trailer-at-curb.webp", alt: "Striped lawn with a mower and trailer at the curb" },
      { src: "/images/gallery/lawn-mowing/mowing-around-apple-tree.webp", alt: "Mowing around an apple tree beside a brick home" },
    ],
  },
  "hedge-trimming": {
    hero: { src: "/images/gallery/hedge-trimming/two-crew-tall-cedar-hedge.webp", alt: "Two crew members trimming and cleaning up a tall cedar hedge" },
    photos: [
      { src: "/images/gallery/hedge-trimming/cutting-face-tall-cedar-hedge.webp", alt: "Crew member cutting the face of a tall cedar hedge" },
      { src: "/images/gallery/hedge-trimming/ladder-trimming-top-cedar-hedge.webp", alt: "Crew member on a ladder trimming the top of a cedar hedge" },
      { src: "/images/gallery/hedge-trimming/levelling-low-hedge.webp", alt: "Crew member levelling a low hedge" },
    ],
  },
  dethatching: {
    hero: { src: "/images/gallery/dethatching/power-rake-front-lawn.webp", alt: "Crew member running a power rake across a front lawn" },
    photos: [
      { src: "/images/gallery/dethatching/power-rake-close-up.webp", alt: "Power rake lifting dead grass from a lawn" },
      { src: "/images/gallery/dethatching/front-lawn-partway-dethatched.webp", alt: "Front lawn partway through dethatching" },
    ],
  },
  "landscaping-services": {
    hero: { src: "/images/gallery/landscaping/interlock-walkway-front-door.webp", alt: "New interlock walkway leading to a front door" },
    photos: [
      { src: "/images/gallery/landscaping/interlock-driveway-after-rain.webp", alt: "Dark interlock driveway after rain" },
      { src: "/images/gallery/landscaping/slab-path-white-stone.webp", alt: "Slab path set in white stone beside a house" },
      { src: "/images/gallery/landscaping/pool-deck-after-topsoil-pool.webp", alt: "Backyard pool with freshly graded topsoil around it", caption: "Fresh grading" },
    ],
  },
};
