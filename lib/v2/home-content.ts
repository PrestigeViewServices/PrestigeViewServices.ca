import type { SitePhotoKey } from "@/components/v2/photos";

/**
 * Home page wording for the new design. EVERY line is copied from the current
 * site; the file each block came from is named above it. Change the wording
 * there and here together, or better, move the block to lib/content and read
 * it from both.
 */

/** components/home/why-number-one.tsx (REASONS), word for word. */
export const HOME_REASONS: readonly { title: string; body: string; link?: { href: string; label: string } }[] = [
  {
    title: "Storms dispatch us, not phone calls",
    body: "Your route is triggered automatically at your plan's snowfall trigger. You never have to call to book a visit.",
  },
  {
    title: "Routes are capped on purpose",
    body: "Every route has a limit, so the tractor is never far from your driveway mid-storm and response times hold when it counts.",
  },
  {
    title: "Tractors on every route",
    body: "Every driveway on our routes is cleared by tractor. In Petawawa, tractor-mounted blowers throw the snow clear instead of banking it on your lawn.",
  },
  {
    title: "Watch us work, live",
    body: "GPS on every tractor feeds a public map during every snow event. Do not take our word for where we are. Look.",
    link: { href: "/live-map", label: "Open the live map" },
  },
  {
    title: "A photo when your driveway is done",
    body: "On our Gold and Platinum plans you get a cleared alert in your portal, with a time-stamped photo that proves it.",
  },
  {
    title: "Insured, local, veteran operated",
    body: "$2M liability coverage on every property we touch, and a crew that lives in the Valley it clears.",
    link: { href: "/insurance", label: "See our insurance" },
  },
];

/** components/home/veteran-callout.tsx, word for word. */
export const VETERAN_CALLOUT = {
  title: "You Serve the Country. We'll Take Care of the Yard.",
  body: "Prestige View Services is veteran operated and proud to serve the Garrison Petawawa community. Serving members, veterans, and military families get 10% off every service: windows, lawns, landscaping, and snow. Posted in or heading out on deployment? We'll keep the home front looking sharp while you're away.",
  points: ["Serving members & veterans", "Military families & first responders", "Deployment-friendly scheduling"],
  note: "Just mention your service when you request a quote. Not combinable with other offers above 10%, we always apply whichever discount saves you more.",
} as const;

/**
 * Service groups for the home page. Descriptions are the short descriptions
 * in lib/content/services.ts and lib/content/divisions.ts, word for word.
 */
export const HOME_SERVICE_GROUPS: readonly {
  title: string;
  body: string;
  photo: SitePhotoKey;
  focus?: string;
  links: { href: string; label: string }[];
}[] = [
  {
    title: "Snow removal",
    body: "Residential snow removal and seasonal contracts so your driveway and walkways stay safe all winter.",
    photo: "nightPlume",
    focus: "object-[50%_55%]",
    links: [
      { href: "/winter-packages", label: "Snow plans" },
      { href: "/services/snow-removal", label: "Snow removal" },
      { href: "/live-map", label: "Live map" },
    ],
  },
  {
    title: "Windows, gutters and washing",
    body: "Streak-free window cleaning, gutter clearing, pressure washing, and exterior touch-ups in Petawawa, Pembroke, Deep River and Chalk River.",
    photo: "windowLadder",
    focus: "object-[50%_38%]",
    links: [
      { href: "/services/window-cleaning", label: "Window cleaning" },
      { href: "/services/gutter-cleaning", label: "Gutter cleaning" },
      { href: "/services/house-washing", label: "House washing" },
      { href: "/services/pressure-washing", label: "Pressure washing" },
    ],
  },
  {
    title: "Lawn and yard",
    body: "Recurring lawn mowing, seasonal cleanups, and turf health programs for Petawawa & Pembroke homeowners.",
    photo: "lawnStripes",
    focus: "object-[50%_60%]",
    links: [
      { href: "/services/lawn-mowing", label: "Lawn mowing" },
      { href: "/services/hedge-trimming", label: "Hedge trimming" },
      { href: "/services/landscaping-services", label: "Landscaping" },
    ],
  },
  {
    title: "Junk removal and cleanouts",
    body: "Junk removal, cleanouts and winter jobs are booking now between storms.",
    photo: "junkTrailer",
    focus: "object-[50%_45%]",
    links: [
      { href: "/services/junk-removal", label: "Junk removal" },
      { href: "/winter-work", label: "Winter work" },
    ],
  },
];
