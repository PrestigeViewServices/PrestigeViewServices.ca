import type { LucideIcon } from "lucide-react";
import {
  Sparkles,
  Leaf,
  Snowflake,
  Droplets,
  Wind,
  Waves,
  Scissors,
  Trash2,
  TreeDeciduous,
  Home,
} from "lucide-react";
import type { DivisionSlug } from "./divisions";

/**
 * Categories shown on /our-work. Each one renders its own gallery page at
 * /our-work/[slug] sourced from `/public/images/gallery/[slug]/` and listed
 * in `lib/content/work-categories.ts` (this file).
 *
 * Once a category has photos, add an entry to `lib/content/gallery.ts` for
 * the ones you also want featured on the home page "Recent Work" strip.
 */
export type WorkCategoryPhoto = {
  src: string;
  alt: string;
  caption?: string;
  width: number;
  height: number;
};

export type WorkCategory = {
  slug: string;
  name: string;
  shortName: string;
  division: DivisionSlug;
  description: string;
  icon: LucideIcon;
  photos: WorkCategoryPhoto[];
};

export const workCategories: WorkCategory[] = [
  {
    slug: "window-cleaning",
    name: "Window Cleaning",
    shortName: "Windows",
    division: "clearview",
    description:
      "Streak-free interior and exterior window cleaning for homes and storefronts across Petawawa, Pembroke, and the Ottawa Valley.",
    icon: Sparkles,
    photos: [
      {
        src: "/images/gallery/window-cleaning/hand-washing-window-dark-siding.webp",
        alt: "Crew member cleaning an exterior window by hand",
        caption: "Outside glass, by hand",
        width: 1600,
        height: 1200,
      },
      {
        src: "/images/gallery/window-cleaning/ladder-tall-windows-wood-home.webp",
        alt: "Crew member on a ladder cleaning tall windows on a wood-sided home",
        caption: "Tall windows",
        width: 1546,
        height: 1160,
      },
      {
        src: "/images/gallery/window-cleaning/wiping-window-frame-cedar-siding.webp",
        alt: "Crew member wiping down a window frame, squeegee in hand",
        caption: "Frames wiped down",
        width: 1600,
        height: 1200,
      },
      {
        src: "/images/gallery/window-cleaning/two-crew-older-two-storey-home.webp",
        alt: "Two crew members cleaning windows on an older two-storey home",
        caption: "Both storeys",
        width: 1512,
        height: 1134,
      },
      {
        src: "/images/gallery/window-cleaning/squeegee-window-beside-lake.webp",
        alt: "PVS crew member using a squeegee on a window beside a lake",
        caption: "Squeegee finish",
        width: 1600,
        height: 1200,
      },
      {
        src: "/images/gallery/window-cleaning/front-window-beside-porch.webp",
        alt: "Crew member cleaning a large front window beside a porch",
        caption: "Front windows",
        width: 1600,
        height: 1200,
      },
      {
        src: "/images/gallery/window-cleaning/ladder-upper-window-flower-boxes.webp",
        alt: "PVS technician on a ladder cleaning an upper window above bright flower boxes at an Ottawa Valley cottage",
        caption: "Upper window · cottage detail",
        width: 1350,
        height: 1800,
      },
      {
        src: "/images/gallery/window-cleaning/stone-bungalow-clean-windows.webp",
        alt: "Stone bungalow with sparkling clean windows on a sunny day in Petawawa",
        caption: "Stone bungalow · finished",
        width: 1170,
        height: 1560,
      },
      {
        src: "/images/gallery/window-cleaning/ladder-squeegee-cottage-upper-window.webp",
        alt: "Technician on an extension ladder squeegeeing an upper window of a wood-sided cottage in the Ottawa Valley",
        caption: "Cottage glass · upper storey",
        width: 1441,
        height: 1920,
      },
      {
        src: "/images/gallery/window-cleaning/ladder-second-storey-window-cleaning.webp",
        alt: "PVS crew member on an extension ladder cleaning a second-storey window of a wood-sided Ottawa Valley home",
        caption: "Second storey · no problem",
        width: 1201,
        height: 1600,
      },
      {
        src: "/images/gallery/window-cleaning/squeegee-exterior-window-bungalow.webp",
        alt: "Crew member squeegeeing an exterior window of a bungalow in Petawawa",
        caption: "Squeegee finish · streak-free",
        width: 1201,
        height: 1600,
      },
      {
        src: "/images/gallery/window-cleaning/commercial-glass-tower.jpg",
        alt: "Floor-to-ceiling commercial windows cleaned streak-free by Prestige View Services in Pembroke",
        caption: "Commercial glass · Pembroke",
        width: 900,
        height: 1600,
      },
      {
        src: "/images/gallery/window-cleaning/residential-dormer.jpg",
        alt: "Crisp dormer window on white siding after residential window cleaning in Petawawa",
        caption: "Residential dormer · Petawawa",
        width: 1600,
        height: 1200,
      },
      {
        src: "/images/gallery/window-cleaning/storefront-squeegee.jpg",
        alt: "Prestige View Services technician squeegeeing a storefront window in Petawawa",
        caption: "Storefront detail · Petawawa",
        width: 900,
        height: 1600,
      },
      {
        src: "/images/gallery/window-cleaning/interior-team-action.jpg",
        alt: "Two PVS technicians cleaning interior glass partitions on ladders",
        caption: "Interior commercial · Petawawa",
        width: 1200,
        height: 1600,
      },
      {
        src: "/images/gallery/window-cleaning/residential-pvs-uniform.jpg",
        alt: "PVS technician in branded uniform cleaning a residential window",
        caption: "Residential exterior · Ottawa Valley",
        width: 1600,
        height: 1200,
      },
      {
        src: "/images/gallery/window-cleaning/residential-second-story.jpg",
        alt: "PVS technician on a ladder cleaning a second-story residential window",
        caption: "Second-story residential",
        width: 1600,
        height: 1200,
      },
      {
        src: "/images/gallery/window-cleaning/residential-extended-ladder.jpg",
        alt: "PVS technician on an extended ladder cleaning a high residential window",
        caption: "Extended-ladder work",
        width: 1600,
        height: 1200,
      },
      {
        src: "/images/gallery/window-cleaning/stone-residence-after.jpg",
        alt: "Streak-free residential window on a stone exterior with patio view",
        caption: "Stone residence · streak-free finish",
        width: 1200,
        height: 1600,
      },
      {
        src: "/images/gallery/window-cleaning/skylight-debris-before.jpg",
        alt: "Skylight surrounded by leaves and debris before a PVS cleaning",
        caption: "Skylight · before",
        width: 1200,
        height: 1600,
      },
      {
        src: "/images/gallery/window-cleaning/skylight-clean-after.jpg",
        alt: "Same skylight crystal clear after a PVS window cleaning service",
        caption: "Skylight · after",
        width: 1200,
        height: 1600,
      },
      {
        src: "/images/gallery/window-cleaning/skylight-roof-crew.jpg",
        alt: "PVS technician on the roof during a skylight cleaning job",
        caption: "Skylight · crew on roof",
        width: 1200,
        height: 1600,
      },
      {
        src: "/images/gallery/window-cleaning/skylight-shadow-clean.jpg",
        alt: "Clean skylight reflecting roofline and sky after PVS cleaning",
        caption: "Skylight · finished",
        width: 1200,
        height: 1600,
      },
      {
        src: "/images/gallery/window-cleaning/storefront-squeegee-action.jpg",
        alt: "PVS technician squeegeeing a commercial storefront window from the inside",
        caption: "Storefront squeegee · in action",
        width: 900,
        height: 1600,
      },
      {
        src: "/images/gallery/window-cleaning/modern-dark-frame-01.jpg",
        alt: "Modern home with dark-framed windows reflecting sky after PVS exterior cleaning",
        caption: "Modern dark frame · sky reflection",
        width: 1600,
        height: 1200,
      },
      {
        src: "/images/gallery/window-cleaning/modern-dark-frame-02.jpg",
        alt: "Crisp dark-framed residential windows after a PVS window cleaning visit",
        caption: "Modern dark frame · streak-free",
        width: 1600,
        height: 1200,
      },
      {
        src: "/images/gallery/window-cleaning/residential-bay-window.jpg",
        alt: "Brick residential home with large bay window cleaned by PVS in the Ottawa Valley",
        caption: "Brick bay window · residential",
        width: 1600,
        height: 1200,
      },
    ],
  },
  {
    slug: "gutter-cleaning",
    name: "Gutter Cleaning",
    shortName: "Gutters",
    division: "clearview",
    description:
      "Hand-clearing leaves, shingle grit, and debris from gutters and downspouts, keep rainwater flowing away from your foundation.",
    icon: Droplets,
    photos: [
      {
        src: "/images/gallery/gutter-cleaning/rinsing-gutter-from-roof.webp",
        alt: "PVS crew member rinsing out a gutter",
        caption: "Rinsing the gutter",
        width: 937,
        height: 703,
      },
      {
        src: "/images/gallery/gutter-cleaning/scrubbing-porch-gutter-exterior.webp",
        alt: "Crew member scrubbing the outside of a porch gutter",
        caption: "Gutter exteriors",
        width: 1546,
        height: 1160,
      },
      {
        src: "/images/gallery/gutter-cleaning/harness-rinsing-roof-edge.webp",
        alt: "Crew member in a harness rinsing a roof edge and gutter",
        caption: "Harness on the roof",
        width: 1600,
        height: 1200,
      },
      {
        src: "/images/gallery/gutter-cleaning/harness-hose-gutter-edge.webp",
        alt: "Crew member in a harness clearing a gutter with a hose",
        caption: "Flushing with a hose",
        width: 1600,
        height: 1200,
      },
      {
        src: "/images/gallery/gutter-cleaning/gutter-debris-before.jpg",
        alt: "Residential gutter packed with leaves and shingle grit before a Prestige View Services gutter cleaning in the Ottawa Valley",
        caption: "Clogged gutter · before",
        width: 1200,
        height: 1600,
      },
      {
        src: "/images/gallery/gutter-cleaning/gutter-clean-after.jpg",
        alt: "Spotless gutter and downspout flowing freely after a Prestige View Services gutter cleaning in the Ottawa Valley",
        caption: "Cleared & flowing · after",
        width: 1200,
        height: 1600,
      },
      {
        src: "/images/gallery/gutter-cleaning/gutter-clean-run.jpg",
        alt: "Long residential gutter run cleared of leaves and debris in Petawawa",
        caption: "Full run cleared · Petawawa",
        width: 1200,
        height: 1600,
      },
      {
        src: "/images/gallery/gutter-cleaning/gutter-hand-clearing.jpg",
        alt: "Technician hand-clearing leaves and debris from a residential gutter in the Ottawa Valley",
        caption: "Hand-clearing debris",
        width: 1200,
        height: 1600,
      },
      ...["01", "02", "03", "04", "05", "06", "07", "08", "10", "11", "12", "13", "14"].map((n) => {
        return {
          src: `/images/gallery/gutter-cleaning/gutter-job-${n}.jpg`,
          alt: `Residential gutter cleaning callout by Prestige View Services in the Ottawa Valley`,
          caption: `Gutter callout · Ottawa Valley`,
          width: 1200,
          height: 1600,
        };
      }),
    ],
  },
  {
    slug: "lawn-mowing",
    name: "Lawn Mowing & Care",
    shortName: "Lawn",
    division: "lawnpros",
    description:
      "Recurring lawn mowing, edging, and seasonal cleanups for homes across Petawawa, Pembroke, and the Ottawa Valley.",
    icon: Scissors,
    photos: [
      {
        src: "/images/gallery/lawn-mowing/striped-backyard-birch-trees.webp",
        alt: "Freshly mowed backyard with clean stripes",
        caption: "Clean stripes",
        width: 1600,
        height: 1200,
      },
      {
        src: "/images/gallery/lawn-mowing/john-deere-zero-turn-mower.webp",
        alt: "John Deere zero-turn mower",
        caption: "Our equipment",
        width: 1082,
        height: 812,
      },
      {
        src: "/images/gallery/lawn-mowing/striped-lawn-trailer-at-curb.webp",
        alt: "Striped lawn with a mower and trailer at the curb",
        caption: "On the route",
        width: 1600,
        height: 1200,
      },
      {
        src: "/images/gallery/lawn-mowing/mowing-stripes-fenced-backyard.webp",
        alt: "PVS crew member mowing stripes in a fenced backyard",
        caption: "Fenced backyard",
        width: 1449,
        height: 1087,
      },
      {
        src: "/images/gallery/lawn-mowing/mowing-around-apple-tree.webp",
        alt: "Mowing around an apple tree beside a brick home",
        caption: "Around trees",
        width: 1600,
        height: 1200,
      },
      {
        src: "/images/gallery/lawn-mowing/two-person-crew-mow-trim-firepit.webp",
        alt: "Two-person PVS lawn crew mowing with a stand-on mower and string-trimming around a stone fire pit patio",
        caption: "Two-person crew · mow and trim",
        width: 1200,
        height: 1600,
      },
      {
        src: "/images/gallery/lawn-mowing/stand-on-mower-fence-line-stripes.webp",
        alt: "PVS crew member on a stand-on mower cutting clean stripes along a backyard fence line in Petawawa",
        caption: "Fence-line stripes · stand-on mower",
        width: 1200,
        height: 1600,
      },
      {
        src: "/images/gallery/lawn-mowing/string-trimming-brick-bungalow-hedge.webp",
        alt: "PVS crew member string-trimming along the foundation of a brick bungalow beside a tall cedar hedge",
        caption: "Edging and trimming · brick bungalow",
        width: 1125,
        height: 1500,
      },
      {
        src: "/images/gallery/lawn-mowing/stand-on-mower-backyard-stripes.webp",
        alt: "Stand-on mower on a freshly striped backyard lawn beside a garden in Petawawa",
        caption: "Backyard stripes · stand-on mower",
        width: 1200,
        height: 1600,
      },
      {
        src: "/images/gallery/lawn-mowing/stand-on-mower-poolside-lawn.webp",
        alt: "Freshly mowed poolside lawn with a stand-on mower at a large Ottawa Valley property",
        caption: "Poolside cut · full property",
        width: 1200,
        height: 1600,
      },
      {
        src: "/images/gallery/lawn-mowing/pvs-crew-fertilizer-spreader-modern-home.webp",
        alt: "PVS lawn care crew in branded shirts running a fertilizer spreader at a modern Petawawa home",
        caption: "Turf program · PVS crew",
        width: 1441,
        height: 1920,
      },
      {
        src: "/images/gallery/lawn-mowing/fresh-mow-stripes-front-lawn.webp",
        alt: "Freshly mowed front lawn with crisp mowing stripes in Pembroke Ontario",
        caption: "Fresh stripes · weekly cut",
        width: 1201,
        height: 1600,
      },
      {
        src: "/images/gallery/lawn-mowing/striped-backyard-evergreens-deep-river.webp",
        alt: "Striped freshly mowed backyard framed by mature evergreens near Deep River",
        caption: "Backyard stripes · Deep River",
        width: 1201,
        height: 1600,
      },
      ...["01", "03", "04", "05", "07", "09"].map((n) => {
        return {
          src: `/images/gallery/lawn-mowing/lawn-job-${n}.jpg`,
          alt: `PVS lawn care crew mowing a residential lawn, Ottawa Valley`,
          caption: `Lawn job · Ottawa Valley`,
          width: 1600,
          height: 1200,
        };
      }),
    ],
  },
  {
    slug: "snow-removal",
    name: "Snow Removal & Plowing",
    shortName: "Snow",
    division: "snowland",
    description:
      "Residential snow clearing by tractor, walkway clearing, and seasonal contracts to keep your property safe all winter.",
    icon: Snowflake,
    photos: [
      {
        src: "/images/gallery/snow-removal/tractor-snowblowing-dawn-residential.webp",
        alt: "PVS tractor throwing snow off a residential driveway at dawn, headlights on",
        caption: "Dawn route · snow thrown clear",
        width: 1500,
        height: 2000,
      },
      {
        src: "/images/gallery/snow-removal/tractor-cleared-driveway-sun-route-marker.webp",
        alt: "PVS tractor beside a freshly cleared driveway on a sunny winter day, with a PVS route marker at the edge",
        caption: "Cleared · sun out",
        width: 1500,
        height: 2000,
      },
      {
        src: "/images/gallery/snow-removal/crew-shovelling-deck-snowfall.webp",
        alt: "Two PVS crew members in high-visibility jackets shovelling snow off a backyard deck during a snowfall",
        caption: "Shovel crew · deck cleared by hand",
        width: 1500,
        height: 2000,
      },
      {
        src: "/images/gallery/snow-removal/snowblower-chute-arc-night-route-marker.webp",
        alt: "Rear snowblower on a PVS tractor throwing an arc of snow at night, beside a PVS route marker",
        caption: "Arc of snow · night pass",
        width: 1500,
        height: 2000,
      },
      {
        src: "/images/gallery/snow-removal/tractor-driveway-dawn-parked-suv.webp",
        alt: "PVS tractor working a driveway at dawn beside a parked, snow-covered SUV",
        caption: "Working around parked vehicles",
        width: 1500,
        height: 2000,
      },
      {
        src: "/images/gallery/snow-removal/tractor-side-night-beacon-phone-number.webp",
        alt: "Side view of a PVS tractor at night with its beacon and work lights on, the company phone number across the top of the cab and the driver at the wheel",
        caption: "Up close · beacon lit",
        width: 1125,
        height: 2000,
      },
      {
        src: "/images/gallery/snow-removal/crew-clearing-deck-railings-snow.webp",
        alt: "PVS crew members pushing snow off a deck with shovels, railings piled with fresh snow",
        caption: "Deck and railings · by hand",
        width: 1500,
        height: 2000,
      },
      {
        src: "/images/gallery/snow-removal/cleared-driveway-night-holiday-lights.webp",
        alt: "Wide driveway cleared at night in front of a home with holiday lights and a double garage",
        caption: "Cleared after dark",
        width: 1500,
        height: 2000,
      },
      {
        src: "/images/gallery/snow-removal/tractor-snowblowing-night-driver-cab.webp",
        alt: "PVS tractor blowing snow at night, seen from the side with the driver in the cab and a PVS route marker beside the blower",
        caption: "Driver in the cab · snow flying",
        width: 1500,
        height: 2000,
      },
      {
        src: "/images/gallery/snow-removal/aerial-tractor-townhome-driveways.webp",
        alt: "Drone view straight down on a PVS tractor clearing a row of townhome driveways",
        caption: "Townhome row · from above",
        width: 1125,
        height: 2000,
      },
      {
        src: "/images/gallery/snow-removal/tractor-driveway-night-phone-marker.webp",
        alt: "PVS tractor with its lights on in a driveway at night, beside a PVS marker printed with the company phone number, a house behind",
        caption: "Lights on · marker at the edge",
        width: 1500,
        height: 2000,
      },
      {
        src: "/images/gallery/snow-removal/tractor-night-driveway-around-truck.webp",
        alt: "PVS tractor clearing a driveway at night beside a parked pickup",
        caption: "Night route · tight quarters",
        width: 1125,
        height: 2000,
      },
      {
        src: "/images/gallery/snow-removal/aerial-tractor-wooded-driveway.webp",
        alt: "Drone view of a PVS tractor with a rear snowblower on a tree-lined driveway",
        caption: "Tree-lined driveway · from above",
        width: 1440,
        height: 981,
      },
      {
        src: "/images/gallery/snow-removal/tractor-night-work-lights-snowy-trees.webp",
        alt: "PVS tractor with its work lights on under snow-covered trees at night, PVS route markers at the edge of the driveway",
        caption: "Work lights on · snowy trees",
        width: 1125,
        height: 2000,
      },
      {
        src: "/images/gallery/snow-removal/cleared-driveway-night-stone-garage.webp",
        alt: "Driveway cleared at night in front of a stone-faced garage, snow markers along the edges",
        caption: "Cleared at night",
        width: 1500,
        height: 2000,
      },
      {
        src: "/images/gallery/snow-removal/tractor-headlights-night-fresh-tracks.webp",
        alt: "PVS tractor at the top of a driveway at night with fresh tire tracks in deep snow",
        caption: "Fresh tracks at night",
        width: 1125,
        height: 2000,
      },
      {
        src: "/images/gallery/snow-removal/tractor-rear-snowblower-night-white-doors.webp",
        alt: "PVS tractor with a rear snowblower beside a building with white double doors at night, fresh snow on the ground",
        caption: "Tight to the doors · after dark",
        width: 1125,
        height: 2000,
      },
      {
        src: "/images/gallery/snow-removal/tractor-snowblowing-night-route-marker.webp",
        alt: "PVS route marker standing in a snowbank at night with a PVS tractor blowing snow behind it",
        caption: "Route marker · snow in the air",
        width: 1125,
        height: 2000,
      },
      {
        src: "/images/gallery/snow-removal/drone-tractor-snowblowing-driveway.webp",
        alt: "Aerial drone view of a PVS tractor snow-blowing a long residential driveway in Petawawa",
        caption: "Drone view · mid-storm clearing",
        width: 1440,
        height: 981,
      },
      {
        src: "/images/gallery/snow-removal/aerial-tractor-plowing-snowy-street.webp",
        alt: "Aerial view of a tractor plowing a snowbound residential street in the Ottawa Valley",
        caption: "Route clearing · Ottawa Valley",
        width: 900,
        height: 1600,
      },
      {
        src: "/images/gallery/snow-removal/night-tractor-snowblowing-headlights.webp",
        alt: "John Deere tractor snow-blowing a driveway at night with headlights on in Petawawa",
        caption: "Night shift · storm response",
        width: 900,
        height: 1600,
      },
      {
        src: "/images/gallery/snow-removal/tractors-staged-night-snowfall.webp",
        alt: "Two PVS tractors with snowblowers staged at night in falling snow, ready for the storm",
        caption: "Staged & ready · storm night",
        width: 1441,
        height: 1920,
      },
      {
        src: "/images/gallery/snow-removal/night-snow-plume-tractor.webp",
        alt: "Tractor throwing an arc of snow during a night clearing run in the Ottawa Valley",
        caption: "Snow plume · night run",
        width: 1081,
        height: 1920,
      },
      {
        src: "/images/gallery/snow-removal/tractor-night-street-snowblowing.webp",
        alt: "PVS tractor snow-blowing along a residential street at night in Petawawa",
        caption: "Street pass · after dark",
        width: 1081,
        height: 1920,
      },
      ...["01", "02", "04", "05"].map((n) => {
        return {
          src: `/images/gallery/snow-removal/snow-job-${n}.jpg`,
          alt: `PVS snow removal crew clearing a property after a snowfall, Ottawa Valley`,
          caption: `Winter callout · Ottawa Valley`,
          width: 1600,
          height: 1200,
        };
      }),
    ],
  },
  {
    slug: "pressure-washing",
    name: "Pressure & Soft Washing",
    shortName: "Pressure Wash",
    division: "clearview",
    description:
      "Exterior siding, soffit, deck, and driveway cleaning, bring your property's finish back to brand-new.",
    icon: Waves,
    photos: [
      {
        src: "/images/gallery/pressure-washing/pressure-washing-wood-tone-deck.webp",
        alt: "PVS crew member pressure washing a wood-toned deck",
        caption: "Washing a deck",
        width: 1600,
        height: 1200,
      },
      {
        src: "/images/gallery/pressure-washing/rinsing-deck-railing.webp",
        alt: "Crew member rinsing a deck railing",
        caption: "Railings too",
        width: 1536,
        height: 1152,
      },
      {
        src: "/images/gallery/pressure-washing/washing-deck-beside-house.webp",
        alt: "PVS crew member washing a deck beside a house",
        caption: "Along the house",
        width: 1512,
        height: 1134,
      },
      {
        src: "/images/gallery/pressure-washing/washing-front-porch-sun.webp",
        alt: "Crew member washing a front porch, wet boards shining in the sun",
        caption: "Front porch",
        width: 1512,
        height: 1134,
      },
      {
        src: "/images/gallery/pressure-washing/pressure-job-04.jpg",
        alt: "PVS crew member pressure washing a deck in a cloud of mist",
        caption: "Deck wash · Ottawa Valley",
        width: 1350,
        height: 1800,
      },
      {
        src: "/images/gallery/pressure-washing/pressure-job-06.jpg",
        alt: "Wet, freshly washed grey deck beside a lake, with a crew member working at the far end",
        caption: "Lakeside deck · washed",
        width: 1350,
        height: 1800,
      },
      {
        src: "/images/gallery/pressure-washing/pressure-job-07.jpg",
        alt: "Clean wooden deck and steps after pressure washing",
        caption: "Deck and steps · after",
        width: 1350,
        height: 1800,
      },
    ],
  },
  {
    slug: "junk-removal",
    name: "Junk & Debris Removal",
    shortName: "Junk Removal",
    division: "clearview",
    description:
      "Single-item pickups, full property cleanouts, and post-project debris hauls, loaded, strapped, and disposed of responsibly.",
    icon: Trash2,
    photos: [
      {
        src: "/images/gallery/junk-removal/dump-trailer-tipping-load-landfill.webp",
        alt: "Dump trailer tipped up behind a pickup, unloading bagged renovation debris at the disposal site",
        caption: "Dump trailer · load tipped",
        width: 1500,
        height: 2000,
      },
      {
        src: "/images/gallery/junk-removal/dump-trailer-loaded-renovation-debris.webp",
        alt: "Dump trailer loaded with flooring offcuts, cardboard and bagged renovation waste",
        caption: "Full load · renovation waste",
        width: 1500,
        height: 2000,
      },
      {
        src: "/images/gallery/junk-removal/dump-trailer-empty-after-landfill-run.webp",
        alt: "Empty dump trailer behind a pickup under a blue sky after the load was dropped off",
        caption: "Emptied · ready for the next job",
        width: 1500,
        height: 2000,
      },
      {
        src: "/images/gallery/junk-removal/junk-job-04.jpg",
        alt: "PVS trailer loaded with junk and debris ready for disposal",
        caption: "Loaded & ready for disposal",
        width: 1013,
        height: 1800,
      },
    ],
  },
  {
    slug: "hedge-trimming",
    name: "Hedge Trimming & Shrub Care",
    shortName: "Hedges",
    division: "lawnpros",
    description:
      "Crisp hedge lines, healthy shrubs, and total cleanup across Petawawa, Pembroke, and the Ottawa Valley.",
    icon: TreeDeciduous,
    photos: [
      {
        src: "/images/gallery/hedge-trimming/two-crew-tall-cedar-hedge.webp",
        alt: "Two crew members trimming and cleaning up a tall cedar hedge",
        caption: "Trim and clean up",
        width: 1600,
        height: 1200,
      },
      {
        src: "/images/gallery/hedge-trimming/ladder-trimming-top-cedar-hedge.webp",
        alt: "Crew member on a ladder trimming the top of a cedar hedge",
        caption: "Level tops",
        width: 1600,
        height: 1200,
      },
      {
        src: "/images/gallery/hedge-trimming/cutting-face-tall-cedar-hedge.webp",
        alt: "Crew member cutting the face of a tall cedar hedge",
        caption: "Flat faces",
        width: 1600,
        height: 1200,
      },
      {
        src: "/images/gallery/hedge-trimming/levelling-low-hedge.webp",
        alt: "Crew member levelling a low hedge",
        caption: "Low hedges",
        width: 1449,
        height: 1087,
      },
      {
        src: "/images/gallery/hedge-trimming/pole-trimmer-tall-cedar-hedge.webp",
        alt: "Crew member trimming a tall cedar hedge with a pole trimmer in the Ottawa Valley",
        caption: "Tall cedars · pole trimmer work",
        width: 1441,
        height: 1920,
      },
      {
        src: "/images/gallery/hedge-trimming/cedar-hedge-squared-sunrise-petawawa.webp",
        alt: "Freshly squared cedar hedge at sunrise with clippings collected on tarps in the Ottawa Valley",
        caption: "Cedar hedge · squared & cleaned",
        width: 1600,
        height: 1201,
      },
      {
        src: "/images/gallery/hedge-trimming/shrub-pruning-crew-ottawa-valley.webp",
        alt: "PVS crew member pruning a large shrub beside a home in the Ottawa Valley",
        caption: "Shrub shaping · Ottawa Valley",
        width: 900,
        height: 1600,
      },
      {
        src: "/images/gallery/hedge-trimming/hedge-trimming-cleanup-crew-pembroke.webp",
        alt: "Crew member loading fresh cedar trimmings into a bin beside a tall hedge near Pembroke",
        caption: "Full cleanup · every clipping hauled",
        width: 1201,
        height: 1600,
      },
      {
        src: "/images/gallery/hedge-trimming/trimmed-shrubs-ottawa-valley-view.webp",
        alt: "Hilltop view over freshly trimmed shrubs to the Ottawa Valley treeline",
        caption: "Trimmed & tidy · Valley view",
        width: 1201,
        height: 1600,
      },
      {
        src: "/images/gallery/hedge-trimming/ladder-shaping-towering-cedar-hedge.webp",
        alt: "PVS crew member on a ladder shaping a towering cedar hedge under a blue sky",
        caption: "Towering cedars · shaped by hand",
        width: 1441,
        height: 1920,
      },
    ],
  },
  {
    slug: "landscaping",
    name: "Landscaping & Interlock Projects",
    shortName: "Landscaping",
    division: "lawnpros",
    description:
      "Interlock walkways, paver patios, and garden bed refreshes. From tear-out to the final compacted stone, all by one local crew.",
    icon: Leaf,
    photos: [
      {
        src: "/images/gallery/landscaping/interlock-walkway-front-door.webp",
        alt: "New interlock walkway leading to a front door",
        caption: "New walkway",
        width: 1600,
        height: 1200,
      },
      {
        src: "/images/gallery/landscaping/interlock-driveway-after-rain.webp",
        alt: "Dark interlock driveway after rain",
        caption: "Interlock driveway",
        width: 1600,
        height: 1200,
      },
      {
        src: "/images/gallery/landscaping/slab-path-white-stone.webp",
        alt: "Slab path set in white stone beside a house",
        caption: "Slab path",
        width: 1600,
        height: 1200,
      },
      {
        src: "/images/gallery/landscaping/pool-deck-before-overgrown.webp",
        alt: "Overgrown vines and shifting patio slabs crowding a backyard pool before a PVS landscaping rebuild",
        caption: "Poolside · before",
        width: 1200,
        height: 1600,
      },
      {
        src: "/images/gallery/landscaping/pool-deck-lifting-old-slabs.webp",
        alt: "Crew member prying up old patio slabs beside the pool during demolition",
        caption: "Lifting the old slabs",
        width: 1013,
        height: 1800,
      },
      {
        src: "/images/gallery/landscaping/pool-deck-hauling-broken-slabs.webp",
        alt: "PVS crew member loading broken patio slabs into a wheelbarrow beside the pool",
        caption: "Demo & haul-away",
        width: 900,
        height: 1600,
      },
      {
        src: "/images/gallery/landscaping/pool-deck-after-fresh-grade.webp",
        alt: "Fresh topsoil graded smooth around the backyard pool after the old patio tear-out",
        caption: "Regraded · ready for seed",
        width: 1200,
        height: 1600,
      },
      {
        src: "/images/gallery/landscaping/pool-deck-after-topsoil-pool.webp",
        alt: "Backyard pool surrounded by freshly graded topsoil after a PVS landscaping rebuild",
        caption: "Poolside · after",
        width: 1200,
        height: 1600,
      },
      {
        src: "/images/gallery/landscaping/pool-deck-after-evening-wide.webp",
        alt: "Evening view of the finished backyard with fresh grading around the pool and hot tub",
        caption: "After · evening light",
        width: 1350,
        height: 1800,
      },
      {
        src: "/images/gallery/landscaping/stone-estate-manicured-lawn-gardens.webp",
        alt: "Manicured lawn and fresh garden beds at a stone estate home on the water in the Ottawa Valley",
        caption: "Estate grounds · full care",
        width: 1441,
        height: 1920,
      },
      {
        src: "/images/gallery/landscaping/trimmed-hedge-cleared-yard-ottawa-valley.webp",
        alt: "Neatly trimmed hedge line and cleared green space after a landscaping refresh in the Ottawa Valley",
        caption: "Cleared & defined · after",
        width: 1600,
        height: 1201,
      },
      {
        src: "/images/gallery/landscaping/hillside-garden-refresh-laurentian-valley.webp",
        alt: "Tidied hillside garden with fresh grading and pines on a Laurentian Valley property",
        caption: "Hillside garden refresh",
        width: 1600,
        height: 1201,
      },
      {
        src: "/images/gallery/landscaping/backyard-cleared-rock-border-after.webp",
        alt: "Backyard cleared and finished with a rock border after brush removal, Ottawa Valley",
        caption: "Backyard reclaim · after",
        width: 1201,
        height: 1600,
      },
    ],
  },
  {
    slug: "house-washing",
    name: "House & Soft Washing",
    shortName: "House Wash",
    division: "clearview",
    description:
      "Low-pressure soft washing that lifts algae and grime off siding, soffits, and fascia without damaging the finish.",
    icon: Home,
    photos: [
      {
        src: "/images/gallery/house-washing/two-crew-brushing-white-siding.webp",
        alt: "Two PVS crew members brushing and rinsing white siding",
        caption: "Brush and rinse",
        width: 1449,
        height: 1087,
      },
      {
        src: "/images/gallery/house-washing/crew-washing-tan-siding.webp",
        alt: "Crew washing the siding and windows of a tan-sided home",
        caption: "Siding and windows",
        width: 1512,
        height: 1134,
      },
      {
        src: "/images/gallery/house-washing/brushing-soffit-blue-home.webp",
        alt: "Crew member brushing the soffit and gutter of a blue-sided home",
        caption: "Soffits and gutters",
        width: 1449,
        height: 1087,
      },
      {
        src: "/images/gallery/house-washing/soft-wash-siding-crew-petawawa.webp",
        alt: "PVS crew member in branded shirt soft-washing white siding of a Petawawa home",
        caption: "Soft wash in progress",
        width: 1201,
        height: 1600,
      },
      {
        src: "/images/gallery/house-washing/white-siding-clean-after-wash-pembroke.webp",
        alt: "Gleaming white siding and soffit after an exterior house wash near Pembroke",
        caption: "After · bright again",
        width: 1201,
        height: 1600,
      },
      {
        src: "/images/gallery/house-washing/siding-soffit-clean-after-ottawa-valley.webp",
        alt: "Clean siding corner and soffits after a soft wash on an Ottawa Valley home",
        caption: "Siding & soffits · finished",
        width: 1201,
        height: 1600,
      },
      {
        src: "/images/gallery/house-washing/rinsing-soffit-eaves-pressure-wand.webp",
        alt: "Pressure wand rinsing soffit and eaves on a white-sided home in the Ottawa Valley",
        caption: "Soffits & eaves · rinsed",
        width: 1441,
        height: 1920,
      },
    ],
  },
  // Add more categories here as photos come in.
];

export function getWorkCategory(slug: string): WorkCategory | undefined {
  return workCategories.find((c) => c.slug === slug);
}

export const populatedWorkCategories = (): WorkCategory[] =>
  workCategories.filter((c) => c.photos.length > 0);

/**
 * Many service slugs don't have a dedicated photo gallery yet. We alias them
 * to the closest-matching populated category so every service detail page can
 * still display real PVS work. The alias is a soft mapping for UI only, the
 * /our-work pages are still driven off the real `slug` field.
 */
const SERVICE_GALLERY_ALIAS: Record<string, string> = {
  "landscaping-services": "landscaping",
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

/**
 * Resolve a service slug to the gallery used on its service detail page. Falls
 * back to an aliased category when the service doesn't have its own photos.
 */
export function getGalleryForService(slug: string): WorkCategory | undefined {
  const direct = getWorkCategory(slug);
  if (direct && direct.photos.length > 0) return direct;
  const alias = SERVICE_GALLERY_ALIAS[slug];
  if (alias) return getWorkCategory(alias);
  return undefined;
}
