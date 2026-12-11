import type { LucideIcon } from "lucide-react";
import {
  Footprints,
  MessageSquareText,
  PackageOpen,
  Trash2,
  Wrench,
} from "lucide-react";
import type { FaqItem } from "./faq";

/**
 * "Winter Work": what the crew takes on between storms. Snow routes come
 * first; on the clear days the same crew, truck and trailer are free for
 * junk removal, cleanouts and other real jobs. This file is the single
 * source for the home page section (components/winter/winter-work.tsx) and
 * the /winter-work landing page.
 *
 * Copy rules: every claim here traces back to lib/content/services.ts or
 * lib/content/faq.ts. No prices, no time guarantees, no crew or fleet counts.
 */

export type WinterJobKey =
  | "junk-removal"
  | "property-cleanouts"
  | "property-touch-ups"
  | "walkway-clearing"
  | "custom-job";

export type WinterWorkImage = {
  src: string;
  alt: string;
  /**
   * CSS object-position for object-cover crops. Every source photo is
   * portrait, so the focus decides what survives a landscape box.
   */
  focus: string;
};

export type WinterJob = {
  key: WinterJobKey;
  /** Short eyebrow shown above the name. */
  label: string;
  name: string;
  /** One or two sentences. Shown on every card. */
  pitch: string;
  /** Extra detail for the full /winter-work page. */
  detail: string;
  points: readonly [string, string, string];
  icon: LucideIcon;
  /** Omitted for icon-led cards (no honest winter photo exists). */
  image?: WinterWorkImage;
  href: string;
  cta: string;
};

/**
 * The open door: anything that needs a crew, a truck and a trailer. Rendered
 * as the amber call-to-action band, never as a regular job card.
 */
export const customWinterJob: WinterJob = {
  key: "custom-job",
  label: "Something else in mind",
  name: "Have a job that is not on this list?",
  pitch:
    "Describe it, send photos, and we will tell you straight whether it is a fit and what it costs. Jobs that need a crew, a truck and a trailer are the ones we are built for.",
  detail: "If it is outside what we do, we will say so.",
  points: [
    "Describe the job in a few lines",
    "Add photos for a faster answer",
    "A straight answer on fit and cost",
  ],
  icon: MessageSquareText,
  href: "/quote",
  cta: "Tell us about your job",
};

export const winterJobs: WinterJob[] = [
  {
    key: "junk-removal",
    label: "Truck and dump trailer",
    name: "Junk Removal",
    pitch:
      "One item or a full trailer load. We do the lifting, the loading and the hauling.",
    detail:
      "Same-day pickup is often possible, depending on the route, and next-day almost always is. We do not take hazardous waste, paint, or anything regulated for disposal.",
    points: [
      "Appliances, furniture, yard debris and renovation waste",
      "Same-day often possible, next-day almost always",
      "Donations and recyclables pulled out first",
    ],
    icon: Trash2,
    image: {
      src: "/images/gallery/junk-removal/dump-trailer-tipping-load-landfill.webp",
      alt: "Dump trailer tipped up behind a pickup, unloading bagged renovation debris at the disposal site",
      focus: "50% 45%",
    },
    href: "/services/junk-removal",
    cta: "See junk removal",
  },
  {
    key: "property-cleanouts",
    label: "Whole-property jobs",
    name: "Property Cleanouts",
    pitch:
      "Move-outs, estates, garages, basements and renovation debris, cleared in one sweep.",
    detail:
      "Tell us what stays and what goes, and we clear the rest. Larger or multi-trip jobs are quoted by volume, so you know the number before we start.",
    points: [
      "Most single-family cleanouts done in a day",
      "Donations and recycling separated first",
      "Itemized receipt on request",
    ],
    icon: PackageOpen,
    image: {
      src: "/images/gallery/junk-removal/junk-job-05.jpg",
      alt: "White pickup truck loaded with a refrigerator, cabinets and furniture, strapped down for a cleanout run",
      focus: "50% 38%",
    },
    href: "/services/property-cleanouts",
    cta: "See property cleanouts",
  },
  {
    key: "property-touch-ups",
    label: "Small exterior fixes",
    name: "Property Touch-Ups & Maintenance",
    pitch:
      "The small exterior fixes that are not worth booking a trade for, handled on a clear winter day.",
    detail:
      "Send a photo and we confirm it is a fit before booking. Anything bigger, we refer you to a trusted local trade and tell you so up front.",
    points: [
      "Re-seat a loose downspout",
      "Replace worn weatherstrip",
      "Re-fasten loose trim",
    ],
    icon: Wrench,
    href: "/services/property-touch-ups",
    cta: "See touch-ups",
  },
  {
    key: "walkway-clearing",
    label: "Snow add-on",
    name: "Walkways, Steps & Entries",
    pitch:
      "The part the tractor cannot reach. Front walks, steps and entries shovelled and salted, so the way to your door is as clear as the driveway.",
    detail:
      "It rides along with your driveway clearing, usually on the same visit. Not on a snow plan yet? Ask about both together.",
    points: [
      "Front walks, steps and entries",
      "Shovel finish, then salt",
      "Adds on to any snow plan",
    ],
    icon: Footprints,
    image: {
      src: "/images/gallery/snow-removal/snow-job-07.jpg",
      alt: "Two crew members in high-visibility jackets shovelling snow off the front walk of a stone home",
      focus: "50% 40%",
    },
    href: "/services/walkway-clearing",
    cta: "See walkway clearing",
  },
  customWinterJob,
];

/** The four bookable jobs, without the custom-job entry. */
export const winterServiceJobs: WinterJob[] = winterJobs.filter(
  (job) => job.key !== "custom-job"
);

export type WinterWorkPhoto = WinterWorkImage & {
  /** "wide" spans two columns in the strip; "tall" is a narrow portrait. */
  shape: "wide" | "tall";
};

/**
 * Real-job photo strip for /winter-work. None of these repeat a job card
 * photo. Every source photo is portrait, so `focus` decides what survives
 * the crop in each box.
 */
export const winterWorkPhotos: WinterWorkPhoto[] = [
  {
    src: "/images/gallery/junk-removal/truck-dump-trailer-loaded-landfill.webp",
    alt: "Pickup and dump trailer loaded high with renovation debris and packaging on a haul-away run",
    focus: "50% 58%",
    shape: "wide",
  },
  {
    src: "/images/gallery/snow-removal/crew-shovelling-deck-snowfall.webp",
    alt: "Two PVS crew members in high-visibility jackets shovelling snow off a backyard deck during a snowfall",
    focus: "50% 45%",
    shape: "tall",
  },
  {
    src: "/images/gallery/junk-removal/junk-job-03.jpg",
    alt: "Prestige View Services trailer loaded with tarps, bags and old furniture, hitched to a pickup and ready to haul",
    focus: "50% 50%",
    shape: "tall",
  },
];

export const winterWorkFaqs: FaqItem[] = [
  {
    q: "What can you haul away?",
    a: "Appliances, furniture, yard debris, renovation waste and most household items. We do not take hazardous waste, paint, or anything regulated for disposal.",
  },
  {
    q: "How much does junk removal or a cleanout cost?",
    a: "Every job is quoted individually, and larger or multi-trip jobs are quoted by volume. Send photos and a short description and you will have a free quote within one business day.",
  },
  {
    q: "How fast can you get here?",
    a: "Same-day is often possible, depending on the route, and next-day is almost always possible. Sending photos with your request gets you the fastest quote.",
  },
  {
    q: "Where does everything go?",
    a: "Donation-eligible items go to local charities and recyclable materials go to the depot. The rest goes to the transfer station, and we keep landfill volume as low as we can.",
  },
  {
    q: "Do you only do this in winter?",
    a: "No. Junk removal, cleanouts and touch-ups run year-round. Winter is simply when we have the most room on the schedule.",
  },
  {
    q: "What if a storm hits on my booked day?",
    a: "Snow routes come first for our contract customers. If a storm lands on your day, we reschedule your job to the next clear day and tell you right away.",
  },
];
