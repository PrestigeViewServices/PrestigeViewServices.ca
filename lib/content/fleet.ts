/**
 * THE FLEET: single source of truth for the home page fleet showcase
 * (components/winter/fleet-showcase.tsx).
 *
 * ---------------------------------------------------------------------------
 * HOW TO ADD A NEW FLEET PHOTO (no layout work needed)
 * ---------------------------------------------------------------------------
 * 1. Prepare the file. Save it as .webp (or .jpg), about 1600 px on the long
 *    side, with a lowercase, hyphenated name and no spaces.
 *    Example: tractors-lined-up-yard.webp
 *
 * 2. Drop it in this folder (create the folder the first time):
 *      /public/images/fleet/
 *
 * 3. Add ONE entry to the `fleetPhotos` list below. Copy this, paste it where
 *    you want the photo to appear, and fill it in:
 *
 *      {
 *        src: "/images/fleet/tractors-lined-up-yard.webp",
 *        alt: "Plain description of what is in the photo, for screen readers",
 *        caption: "One short line shown on the photo",
 *        tag: "Yard",
 *      },
 *
 *    Note that `src` starts at /images, not /public.
 *
 * That is the whole job. Things worth knowing:
 *
 * - ORDER MATTERS. The list is shown top to bottom. The FIRST entry is the
 *   big lead photo, so put the best "whole fleet" shot first.
 * - COUNT. The layout arranges itself for any count from 3 to 9. If the list
 *   grows past 9, only the first 9 are shown (nothing breaks), so move the
 *   photos you want seen to the top and delete the ones you are retiring.
 * - SHAPE. Any shape works: photos are cropped to fit their tile. Upright
 *   phone photos crop best. Keep the machine near the middle of the frame.
 * - `caption`: keep it to about 35 characters so it fits in two lines on a
 *   phone. The lead photo has room for a full sentence.
 * - `tag` is optional: one or two words shown as a small label on the photo
 *   ("Box plow", "In the cab"). Leave the line out for no label.
 * - `focus` is optional: if the important part of a photo sits near the top
 *   or bottom edge and gets cropped off, add `focus: "top"` or
 *   `focus: "bottom"`. Leave it out and the crop is centred.
 * - WORDING. Describe only what is in the photo. No prices, and no fleet
 *   totals, brands, model numbers or engine sizes.
 */

import type { LucideIcon } from "lucide-react";
import { Radio, Snowflake, Tractor, Truck } from "lucide-react";

export type FleetPhoto = {
  src: string;
  alt: string;
  caption: string;
  /** optional short tag shown on the photo */
  tag?: string;
  /** optional crop anchor for when the subject sits near an edge (default: centred) */
  focus?: "top" | "center" | "bottom";
};

export const fleetPhotos: FleetPhoto[] = [
  {
    src: "/images/fleet/full-fleet-crew-drone-shop.webp",
    alt: "Drone view of the Prestige View Services fleet and crew lined up outside the shop: pickups, one fitted with a front plow, tractors with snowblowers and a tractor with a box plow",
    caption: "The full fleet and the crew, lined up outside the shop.",
    tag: "Full fleet",
  },
  {
    src: "/images/fleet/tractors-snowblowers-night-snowfall-beacons.webp",
    alt: "Two PVS tractors fitted with rear snowblowers staged at night in falling snow, amber beacons lit",
    caption: "Snowblowers on, beacons lit, snow falling.",
    tag: "Storm night",
  },
  {
    src: "/images/fleet/tractor-lineup-box-plow-first-snow.webp",
    alt: "PVS tractors lined up outside the shop on a dusting of fresh snow, the lead tractor fitted with a wide box plow",
    caption: "Lined up on the first snow.",
    tag: "Box plow",
  },
  {
    src: "/images/fleet/fleet-lineup-shop-dusk.webp",
    alt: "PVS pickups, one fitted with a front plow, tractors and crew lined up in front of the shop at dusk",
    caption: "Trucks, tractors and crew at dusk.",
    tag: "Line-up",
  },
  {
    src: "/images/fleet/tractor-lineup-blue-sky.webp",
    alt: "PVS tractors parked nose to tail under a clear blue sky",
    caption: "Tractors lined up and ready.",
    tag: "Tractors",
  },
  {
    src: "/images/gallery/snow-removal/tractor-operator-snowblower-sunny-driveway.webp",
    alt: "PVS operator in a tractor with a rear snowblower finishing a residential driveway on a bright winter day",
    caption: "On a route, operator in the cab.",
    tag: "On route",
  },
  {
    src: "/images/gallery/junk-removal/truck-dump-trailer-loaded-landfill.webp",
    alt: "Pickup and dump trailer loaded high with renovation debris on a haul-away run",
    caption: "Pickup and dump trailer, loaded.",
    tag: "Dump trailer",
  },
  {
    src: "/images/gallery/snow-removal/tractor-cab-route-tablet.webp",
    alt: "View from the operator seat of a PVS tractor at night, with the steering wheel, the dash and the route tablet showing a street map",
    caption: "Route tablet mounted beside the wheel.",
    tag: "In the cab",
    // Keeps the wheel and the tablet in frame when the tile is wide.
    focus: "bottom",
  },
  {
    src: "/images/gallery/snow-removal/aerial-two-tractors-apartment-lot-night.webp",
    alt: "Drone view of two PVS tractors clearing the parking lot of an apartment building at night",
    caption: "Two tractors on an apartment lot.",
    tag: "From above",
  },
];

export type FleetFact = {
  icon: LucideIcon;
  title: string;
  body: string;
};

/** Four capability statements shown under the photos. Keep each one provable. */
export const fleetFacts: FleetFact[] = [
  {
    icon: Tractor,
    title: "Tractors on every route",
    body: "Every driveway route in Pembroke and Petawawa is cleared by tractor.",
  },
  {
    icon: Snowflake,
    title: "Snow thrown clear, not banked",
    body: "Petawawa routes run tractor-mounted snowblowers that throw snow clear of the driveway instead of piling it into banks.",
  },
  {
    icon: Radio,
    title: "GPS on every tractor, live on the map",
    body: "During every snow event the Live Tractor Map shows where the tractors are working.",
  },
  {
    icon: Truck,
    title: "Trucks and trailers for hauling between storms",
    body: "Junk and yard debris go out by truck and dump trailer.",
  },
];
