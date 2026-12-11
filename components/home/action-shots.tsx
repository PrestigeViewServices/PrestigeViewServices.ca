import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SectionHeading } from "@/components/section-heading";

/**
 * Horizontal scroll-snap gallery of real PVS action shots (crew on roofs,
 * squeegee work, skylight before/afters), leading into a
 * "Get a Free Quote" CTA card as the final slide. Native CSS scroll-snap, no
 * client JS, full-bleed image cards that work as a swipeable strip on mobile
 * and as a horizontal scroll on desktop.
 */
const SHOTS = [
  {
    src: "/images/gallery/snow-removal/tractor-snowblowing-dawn-residential.webp",
    alt: "PVS tractor throwing snow off a residential driveway at dawn, headlights on",
    caption: "Dawn route · snow thrown clear",
    service: "Snow",
  },
  {
    src: "/images/gallery/snow-removal/crew-shovelling-deck-snowfall.webp",
    alt: "Two PVS crew members in high-visibility jackets shovelling snow off a backyard deck during a snowfall",
    caption: "Shovel crew · deck cleared by hand",
    service: "Snow",
  },
  {
    src: "/images/gallery/junk-removal/dump-trailer-tipping-load-landfill.webp",
    alt: "Dump trailer tipped up behind a pickup, unloading bagged renovation debris at the disposal site",
    caption: "Dump trailer · load tipped and gone",
    service: "Junk removal",
  },
  {
    src: "/images/gallery/snow-removal/aerial-two-tractors-apartment-lot-night.webp",
    alt: "Drone view of two PVS tractors clearing the parking lot of an apartment building at night",
    caption: "Two tractors · apartment lot at night",
    service: "Snow",
  },
  {
    src: "/images/gallery/snow-removal/night-snow-plume-tractor.webp",
    alt: "PVS tractor throwing a plume of snow off a driveway at night",
    caption: "Storm night · snow thrown clear",
    service: "Snow",
  },
  {
    src: "/images/gallery/junk-removal/truck-dump-trailer-loaded-landfill.webp",
    alt: "Pickup and dump trailer loaded high with renovation debris and packaging on a haul-away run",
    caption: "Renovation debris · hauled away",
    service: "Junk removal",
  },
  {
    src: "/images/gallery/snow-removal/tractor-cab-route-tablet.webp",
    alt: "View from inside a PVS tractor cab with the route tablet mounted beside the wheel",
    caption: "In the cab · route tablet",
    service: "Snow",
  },
  {
    src: "/images/gallery/landscaping/interlock-walkway-laying-pavers.webp",
    alt: "PVS crew member setting interlock pavers by hand with a rubber mallet",
    caption: "Interlock · setting pavers",
    service: "Landscaping",
  },
  {
    src: "/images/gallery/landscaping/interlock-walkway-plate-compactor-base.webp",
    alt: "Crew member running a plate compactor over a walkway base with string lines set",
    caption: "Interlock · base compaction",
    service: "Landscaping",
  },
  {
    src: "/images/gallery/window-cleaning/ladder-upper-window-flower-boxes.webp",
    alt: "PVS technician on a ladder cleaning an upper window above bright flower boxes",
    caption: "Upper storey · by hand",
    service: "Windows",
  },
  {
    src: "/images/gallery/lawn-mowing/stand-on-mower-backyard-stripes.webp",
    alt: "Stand-on mower laying fresh stripes across a backyard lawn",
    caption: "Fresh stripes · weekly cut",
    service: "Lawn care",
  },
  {
    src: "/images/gallery/window-cleaning/skylight-roof-crew.jpg",
    alt: "PVS technician on the roof above a skylight in mid-clean",
    caption: "Crew on roof",
    service: "Windows",
  },
];

export function ActionShots() {
  return (
    <section className="py-14 sm:py-16 relative">
      <div className="container-max">
        <SectionHeading
          eyebrow="In the Field"
          title="Action Shots from the Crew"
          description="Real PVS jobs across Petawawa, Pembroke, and the Ottawa Valley. Swipe to see the work, then book your own."
          align="left"
        />
      </div>

      <div
        className="mt-8 flex gap-4 sm:gap-5 overflow-x-auto snap-x snap-mandatory scroll-px-4 sm:scroll-px-8 pb-4
                   [scrollbar-width:thin] [&::-webkit-scrollbar]:h-1.5 [&::-webkit-scrollbar-thumb]:bg-primary/40 [&::-webkit-scrollbar-thumb]:rounded-full"
      >
        {/* Leading spacer so the first card aligns with the container edge */}
        <div className="shrink-0 w-4 sm:w-8" aria-hidden />

        {SHOTS.map((s, i) => (
          <article
            key={s.src}
            className="group snap-start shrink-0 w-[62%] sm:w-[38%] lg:w-[24%] aspect-[3/4] relative overflow-hidden rounded-2xl border border-surface-border bg-surface/50"
          >
            <Image
              src={s.src}
              alt={s.alt}
              fill
              sizes="(min-width:1024px) 36vw, (min-width:640px) 52vw, 78vw"
              priority={i === 0}
              className="object-cover transition-transform duration-700 group-hover:scale-[1.04]"
            />
            <span className="absolute left-3 top-3 rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-white backdrop-blur-sm">
              {s.service}
            </span>
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent p-4 pt-10">
              <p className="text-sm font-semibold text-white">{s.caption}</p>
            </div>
          </article>
        ))}

        {/* Final CTA slide, the scroll lands the visitor on a quote ask. */}
        <article className="snap-start shrink-0 w-[62%] sm:w-[38%] lg:w-[24%] aspect-[3/4] relative overflow-hidden rounded-2xl border border-primary/40 bg-gradient-to-br from-primary/25 via-primary/10 to-transparent flex flex-col justify-between p-5 sm:p-6">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-primary/20 text-primary">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-lg sm:text-xl font-bold tracking-tight leading-tight">
              Want the same finish on your property?
            </h3>
            <p className="mt-2 text-xs sm:text-sm text-foreground/80 leading-relaxed">
              Free, no-obligation quote within one business day. Local crew, fully insured.
            </p>
            <div className="mt-4 flex flex-col gap-2">
              <Button asChild>
                <Link href="/quote">
                  Get a Free Quote
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/our-work">
                  See the full gallery
                </Link>
              </Button>
            </div>
          </div>
        </article>

        {/* Trailing spacer */}
        <div className="shrink-0 w-4 sm:w-8" aria-hidden />
      </div>
    </section>
  );
}
