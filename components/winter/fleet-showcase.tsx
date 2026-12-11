import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Radio, ShieldCheck, Tractor } from "lucide-react";
import { fleetFacts, fleetPhotos, type FleetPhoto } from "@/lib/content/fleet";
import { cn } from "@/lib/utils";

/**
 * "The Fleet" showcase for the home page. Photo-first: a lead photo and a
 * mosaic that arranges itself for any photo count, four capability tiles,
 * then the live map and snow plan CTAs.
 *
 * Photos and facts live in lib/content/fleet.ts. Adding a photo there is the
 * whole job: nothing in this file needs to change.
 *
 * Layout: one CSS grid, 2 columns on phones and 12 columns from `md` up, with
 * set row heights (not per-tile aspect ratios) so every tile in a row lines up. The lead photo is always
 * 2 rows tall. The remaining tiles take their spans from MOSAIC below, picked
 * by how many tiles there are, so each row adds up to a full row at every
 * breakpoint and no count leaves a hole.
 */

/** Only the first 9 photos are shown (lead + 8 tiles). */
const MAX_PHOTOS = 9;

type Slot = {
  /** Grid span classes. Always complete literal class names for Tailwind. */
  span: string;
  /** Matching next/image `sizes` hint. */
  sizes: string;
};

/* Lead photo. Full width and 2 rows tall on phones, left block from `md` up. */
const LEAD_HALF: Slot = {
  span: "col-span-2 row-span-2 md:col-span-6",
  sizes: "(max-width: 767px) 100vw, (max-width: 1199px) 50vw, 560px",
};
const LEAD_BROAD: Slot = {
  span: "col-span-2 row-span-2 md:col-span-7",
  sizes: "(max-width: 767px) 100vw, (max-width: 1199px) 58vw, 656px",
};
const LEAD_SOLO: Slot = {
  span: "col-span-2 row-span-2 md:col-span-12",
  sizes: "(max-width: 1199px) 100vw, 1136px",
};

/* Mosaic tiles. Named for their size from `md` up: SMALL is a quarter of the
   row, THIRD a third, WIDE a half. The plain ones are half width on phones.
   The _BAND ones run full width on phones, which is how odd counts stay
   tidy there. */
const SMALL: Slot = {
  span: "col-span-1 md:col-span-3",
  sizes: "(max-width: 767px) 50vw, (max-width: 1199px) 25vw, 272px",
};
const THIRD: Slot = {
  span: "col-span-1 md:col-span-4",
  sizes: "(max-width: 767px) 50vw, (max-width: 1199px) 34vw, 368px",
};
const WIDE: Slot = {
  span: "col-span-1 md:col-span-6",
  sizes: "(max-width: 1199px) 50vw, 560px",
};
const THIRD_BAND: Slot = {
  span: "col-span-2 md:col-span-4",
  sizes: "(max-width: 767px) 100vw, (max-width: 1199px) 34vw, 368px",
};
const WIDE_BAND: Slot = {
  span: "col-span-2 md:col-span-6",
  sizes: "(max-width: 767px) 100vw, (max-width: 1199px) 50vw, 560px",
};
/* Used only for very small counts, beside a broader lead photo. */
const SIDE: Slot = {
  span: "col-span-1 md:col-span-5",
  sizes: "(max-width: 767px) 50vw, (max-width: 1199px) 42vw, 464px",
};
const SIDE_TALL: Slot = {
  span: "col-span-2 md:col-span-5 md:row-span-2",
  sizes: "(max-width: 767px) 100vw, (max-width: 1199px) 42vw, 464px",
};

/**
 * Span pattern, indexed by the number of mosaic tiles (photos after the
 * lead). Read each row as the tiles in display order.
 *
 * From `md` up the lead fills the left half for 2 rows, so the first tiles
 * fill the right half (two rows of 6 columns) and any later tiles fill full
 * 12 column rows underneath. On phones tiles pair up two per row. An odd
 * count gets exactly one full width tile, and the 6 tile layout opens and
 * closes on one, so the halves always land in complete pairs.
 */
const MOSAIC: readonly (readonly Slot[])[] = [
  /* 0 tiles (1 photo)  */ [],
  /* 1 tile  (2 photos) */ [SIDE_TALL],
  /* 2 tiles (3 photos) */ [SIDE, SIDE],
  /* 3 tiles (4 photos) */ [SMALL, SMALL, WIDE_BAND],
  /* 4 tiles (5 photos) */ [SMALL, SMALL, SMALL, SMALL],
  /* 5 tiles (6 photos) */ [WIDE_BAND, WIDE, THIRD, THIRD, THIRD],
  /* 6 tiles (7 photos) */ [WIDE_BAND, SMALL, SMALL, THIRD, THIRD, THIRD_BAND],
  /* 7 tiles (8 photos) */ [SMALL, SMALL, SMALL, SMALL, THIRD_BAND, THIRD, THIRD],
  /* 8 tiles (9 photos) */ [SMALL, SMALL, SMALL, SMALL, SMALL, SMALL, SMALL, SMALL],
];

function leadSlot(tileCount: number): Slot {
  if (tileCount === 0) return LEAD_SOLO;
  if (tileCount <= 2) return LEAD_BROAD;
  return LEAD_HALF;
}

const FOCUS_CLASS: Record<NonNullable<FleetPhoto["focus"]>, string> = {
  top: "object-top",
  center: "object-center",
  bottom: "object-bottom",
};

const TILE_FRAME =
  "group relative overflow-hidden rounded-2xl border border-surface-border bg-surface";

const TILE_IMAGE =
  "object-cover motion-safe:transition-transform motion-safe:duration-700 motion-safe:ease-out motion-safe:group-hover:scale-[1.04]";

export function FleetShowcase({
  id = "fleet",
  className,
}: {
  id?: string;
  className?: string;
}) {
  const photos = fleetPhotos.slice(0, MAX_PHOTOS);
  const lead = photos[0];
  const tiles = photos.slice(1);
  const slots = MOSAIC[tiles.length] ?? [];
  const leadFrame = leadSlot(tiles.length);
  const headingId = `${id}-heading`;

  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={cn("container-max scroll-mt-24 py-16 sm:py-20", className)}
    >
      <div className="grid gap-5 lg:grid-cols-12 lg:items-end lg:gap-10">
        <div className="lg:col-span-7">
          <p className="eyebrow text-sky-300">
            <Tractor className="h-3.5 w-3.5" aria-hidden />
            The fleet
          </p>
          <h2 id={headingId} className="heading-section mt-3 text-balance">
            The full fleet is{" "}
            <span className="text-gradient-season">
              on the road this winter.
            </span>
          </h2>
        </div>
        <p className="text-base leading-relaxed text-muted-foreground lg:col-span-5 lg:pb-1">
          Every snow route in Pembroke and Petawawa is cleared by tractor, with
          a route tablet in the cab and GPS feeding the public Live Tractor
          Map. This is the equipment that shows up at your property.
        </p>
      </div>

      {lead ? (
        <div className="mt-9 grid auto-rows-[min(52vw,260px)] grid-cols-2 gap-3 md:auto-rows-[30vw] md:grid-cols-12 lg:auto-rows-[320px] lg:gap-4">
          <figure className={cn(TILE_FRAME, leadFrame.span)}>
            <Image
              src={lead.src}
              alt={lead.alt}
              fill
              sizes={leadFrame.sizes}
              className={cn(TILE_IMAGE, FOCUS_CLASS[lead.focus ?? "center"])}
            />
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-black/90 via-black/45 to-transparent"
              aria-hidden
            />
            {lead.tag ? (
              <span className="absolute left-4 top-4 block max-w-[calc(100%-2rem)] truncate rounded-full bg-white px-3 py-1 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-900 sm:left-5 sm:top-5">
                {lead.tag}
              </span>
            ) : null}
            <figcaption className="absolute inset-x-0 bottom-0 p-5 sm:p-6">
              <p className="max-w-md text-balance text-lg font-semibold leading-snug text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)] sm:text-xl">
                {lead.caption}
              </p>
            </figcaption>
          </figure>

          {tiles.map((photo, i) => {
            const slot = slots[i] ?? SMALL;
            return (
              <figure
                key={`${i}-${photo.src}`}
                className={cn(TILE_FRAME, slot.span)}
              >
                <Image
                  src={photo.src}
                  alt={photo.alt}
                  fill
                  sizes={slot.sizes}
                  className={cn(
                    TILE_IMAGE,
                    FOCUS_CLASS[photo.focus ?? "center"]
                  )}
                />
                <div
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-black/90 via-black/50 to-transparent"
                  aria-hidden
                />
                {photo.tag ? (
                  <span className="absolute left-2.5 top-2.5 block max-w-[calc(100%-1.25rem)] truncate rounded-full border border-white/15 bg-black/55 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-white backdrop-blur-sm sm:left-3 sm:top-3">
                    {photo.tag}
                  </span>
                ) : null}
                <figcaption className="absolute inset-x-0 bottom-0 p-3 lg:p-4">
                  <p className="line-clamp-2 text-xs font-medium leading-snug text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)] lg:text-[13px]">
                    {photo.caption}
                  </p>
                </figcaption>
              </figure>
            );
          })}
        </div>
      ) : null}

      <ul className="mt-3 hidden gap-3 sm:grid sm:grid-cols-2 lg:mt-4 lg:grid-cols-4 lg:gap-4">
        {fleetFacts.map((fact) => {
          const Icon = fact.icon;
          return (
            <li
              key={fact.title}
              className="surface-card flex gap-4 p-5 lg:flex-col lg:gap-3.5"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-300/20 bg-sky-400/10 text-sky-300">
                <Icon className="h-5 w-5" aria-hidden />
              </span>
              <div className="min-w-0">
                <h3 className="text-[15px] font-semibold leading-snug">
                  {fact.title}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                  {fact.body}
                </p>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="surface-card mt-3 flex flex-col gap-5 p-5 sm:p-6 lg:mt-4 lg:flex-row lg:items-center lg:justify-between lg:gap-8">
        <div className="min-w-0">
          <p className="text-base font-semibold leading-snug sm:text-lg">
            Every tractor shows on the live map during a snow event.
          </p>
          <p className="mt-1.5 flex items-start gap-2 text-sm text-muted-foreground">
            <ShieldCheck
              className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400"
              aria-hidden
            />
            <span>Fully insured. Locally owned and veteran operated.</span>
          </p>
        </div>
        <div className="flex shrink-0 flex-col gap-3 sm:flex-row">
          <Link
            href="/live-map"
            className="inline-flex h-12 items-center justify-center gap-2 whitespace-nowrap rounded-full border border-emerald-300/40 bg-emerald-400/10 px-6 text-sm font-semibold text-emerald-100 transition hover:border-emerald-300/60 hover:bg-emerald-400/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <Radio className="h-4 w-4" aria-hidden />
            Track the fleet live
          </Link>
          <Link
            href="/winter-packages"
            className="group inline-flex h-12 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-gradient-primary px-6 text-sm font-semibold text-white transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            See snow plans
            <ArrowRight
              className="h-4 w-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5"
              aria-hidden
            />
          </Link>
        </div>
      </div>
    </section>
  );
}
