import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Users, ShieldCheck, MapPin, Medal } from "lucide-react";

/**
 * "The crew": the people who show up at the property, photographed with the
 * equipment they run. One wide group shot plus a row of portraits.
 *
 * To add or swap a portrait, drop the optimized file in /public/images/crew/
 * and add one entry to PORTRAITS. The row scrolls sideways on phones and
 * sits as an even grid on desktop, so any count from 3 to 8 works.
 * No names are published here on purpose.
 */
const GROUP = {
  src: "/images/fleet/crew-group-tractors-shop.webp",
  alt: "The Prestige View Services crew in hi-vis jackets standing in front of their tractors and truck outside the shop",
};

const PORTRAITS = [
  {
    src: "/images/crew/crew-box-plow-tractor.webp",
    alt: "PVS crew member in hi-vis gear leaning on the box plow of a tractor outside the shop",
  },
  {
    src: "/images/crew/crew-tractor-front.webp",
    alt: "PVS crew member in a hi-vis jacket standing in front of a tractor",
  },
  {
    src: "/images/crew/crew-tractor-snowblowers.webp",
    alt: "PVS crew member smiling in front of a tractor with walk-behind snowblowers on either side",
  },
  {
    src: "/images/crew/crew-tractor-walk-behind-blowers.webp",
    alt: "PVS crew member leaning on a tractor beside two walk-behind snowblowers used for walkways",
  },
  {
    src: "/images/crew/crew-support-truck.webp",
    alt: "PVS crew member in a hi-vis jacket standing in front of a company truck",
  },
  {
    src: "/images/crew/crew-truck-sunrise.webp",
    alt: "PVS crew member smiling in front of a company truck at sunrise",
  },
];

const POINTS = [
  { icon: MapPin, label: "Local to the Ottawa Valley" },
  { icon: Medal, label: "Veteran operated" },
  { icon: ShieldCheck, label: "Fully insured" },
];

export function CrewStrip({ id = "crew" }: { id?: string }) {
  return (
    <section id={id} className="container-max scroll-mt-24 py-16 sm:py-20">
      <div className="grid items-center gap-8 lg:grid-cols-12 lg:gap-12">
        <div className="lg:col-span-5">
          <p className="eyebrow text-amber-300">
            <Users className="h-3.5 w-3.5" aria-hidden />
            The crew
          </p>
          <h2 className="heading-section mt-3 text-balance">
            Local people.{" "}
            <span className="text-gradient-season">Serious equipment.</span>
          </h2>
          <p className="mt-4 text-base leading-relaxed text-muted-foreground sm:text-lg">
            These are the people who show up at your property. Hi-vis on,
            lights on, in marked PVS trucks and tractors. The same crew that
            clears your driveway hauls the junk and handles the cleanout.
          </p>
          <ul className="mt-6 flex flex-wrap gap-2.5">
            {POINTS.map(({ icon: Icon, label }) => (
              <li
                key={label}
                className="inline-flex items-center gap-2 rounded-full border border-surface-border bg-surface/60 px-3.5 py-1.5 text-sm font-medium"
              >
                <Icon className="h-4 w-4 text-sky-300" aria-hidden />
                {label}
              </li>
            ))}
          </ul>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href="/about"
              className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-gradient-primary px-5 text-sm font-semibold text-white transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              About PVS
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
            <Link
              href="/careers"
              className="inline-flex h-11 items-center justify-center gap-2 rounded-full border border-surface-border px-5 text-sm font-semibold transition hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Join the crew
            </Link>
          </div>
        </div>

        <div className="lg:col-span-7">
          <div className="relative aspect-[4/3] overflow-hidden rounded-3xl border border-surface-border">
            <Image
              src={GROUP.src}
              alt={GROUP.alt}
              fill
              sizes="(max-width: 1024px) 100vw, 58vw"
              className="object-cover"
            />
            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/55 to-transparent"
            />
          </div>
        </div>
      </div>

      {/* Portraits: sideways scroll on phones, even grid on desktop */}
      <ul
        className="mt-6 flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2 sm:gap-4 lg:grid lg:grid-cols-6 lg:overflow-visible lg:pb-0"
        aria-label="PVS crew members"
      >
        {PORTRAITS.map((p) => (
          <li
            key={p.src}
            className="relative aspect-[3/4] w-[44%] shrink-0 snap-start overflow-hidden rounded-2xl border border-surface-border sm:w-[30%] lg:w-auto"
          >
            <Image
              src={p.src}
              alt={p.alt}
              fill
              sizes="(max-width: 640px) 44vw, (max-width: 1024px) 30vw, 190px"
              className="object-cover transition-transform duration-500 hover:scale-105"
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
