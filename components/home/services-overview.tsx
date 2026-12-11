import Link from "next/link";
import {
  ArrowRight,
  Sparkles,
  Droplets,
  Waves,
  Scissors,
  Shovel,
  Snowflake,
  Trash2,
  PackageOpen,
} from "lucide-react";
import { SectionHeading } from "@/components/section-heading";
import { cn } from "@/lib/utils";

/**
 * "What We Do", 8-tile grid, each tile linking to its dedicated service
 * page. One brand, no sub-brand names.
 *
 * Deep winter order: what the crew is doing right now comes first (snow,
 * junk removal, cleanouts), then the warm-season services that can be
 * reserved for spring. Fall cleanups and hedge trimming keep their own
 * pages and are named in the "Also available" line under the grid.
 */
type Tile = {
  slug: string;
  name: string;
  pitch: string;
  icon: typeof Sparkles;
  iconBg: string;
  iconText: string;
};

const TILES: Tile[] = [
  {
    slug: "snow-removal",
    name: "Snow Removal",
    pitch: "Tractors on every route in Pembroke and Petawawa, all winter long.",
    icon: Snowflake,
    iconBg: "bg-sky-500/15",
    iconText: "text-sky-300",
  },
  {
    slug: "junk-removal",
    name: "Junk Removal",
    pitch:
      "Appliances, furniture, yard debris and renovation waste, hauled away. Same-day is often possible.",
    icon: Trash2,
    iconBg: "bg-amber-500/15",
    iconText: "text-amber-400",
  },
  {
    slug: "property-cleanouts",
    name: "Property Cleanouts",
    pitch:
      "Garages, basements, estates and move-outs cleared in one sweep. Most single-family cleanouts are done in a day.",
    icon: PackageOpen,
    iconBg: "bg-orange-500/15",
    iconText: "text-orange-400",
  },
  {
    slug: "window-cleaning",
    name: "Window Cleaning",
    pitch:
      "Streak-free glass, inside and out. The spring calendar starts filling in February.",
    icon: Sparkles,
    iconBg: "bg-blue-500/15",
    iconText: "text-blue-400",
  },
  {
    slug: "gutter-cleaning",
    name: "Gutter Cleaning",
    pitch:
      "Debris out and downspouts flushed. Get on the list for a clean at the spring thaw.",
    icon: Droplets,
    iconBg: "bg-sky-500/15",
    iconText: "text-sky-400",
  },
  {
    slug: "lawn-mowing",
    name: "Lawn Care & Mowing",
    pitch:
      "Weekly cuts, crisp edges, aeration and overseeding. Line up your spring start now.",
    icon: Scissors,
    iconBg: "bg-emerald-500/15",
    iconText: "text-emerald-400",
  },
  {
    slug: "landscaping-services",
    name: "Landscaping Projects",
    pitch:
      "Bed refreshes, mulch, edging and planting. Plan it now, built once the ground thaws.",
    icon: Shovel,
    iconBg: "bg-lime-500/15",
    iconText: "text-lime-400",
  },
  {
    slug: "pressure-washing",
    name: "Pressure Washing",
    pitch:
      "Driveways, walkways, decks and patios, restored rather than just rinsed. Reserve a spring wash.",
    icon: Waves,
    iconBg: "bg-cyan-500/15",
    iconText: "text-cyan-400",
  },
];

export function ServicesOverview() {
  return (
    <section className="container-max py-20 sm:py-24">
      <SectionHeading
        eyebrow="What We Do"
        title="One crew. Every season."
        description="Right now that means snow first, with junk removal and cleanouts between the storms. Spring work can be reserved today, all from one local team."
      />
      <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {TILES.map((t) => {
          const Icon = t.icon;
          return (
            <Link
              key={t.slug}
              href={`/services/${t.slug}`}
              className="surface-card surface-card-hover group flex flex-col p-6"
            >
              <div
                className={cn(
                  "grid h-11 w-11 place-items-center rounded-xl transition-transform duration-300 group-hover:scale-110",
                  t.iconBg,
                  t.iconText
                )}
              >
                <Icon className="h-5 w-5" />
              </div>
              <h3 className="mt-4 text-base font-bold leading-tight">
                {t.name}
              </h3>
              <p className="mt-2 flex-1 text-sm text-muted-foreground leading-relaxed">
                {t.pitch}
              </p>
              <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
                Learn more
                <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" />
              </span>
            </Link>
          );
        })}
      </div>
      <p className="mt-8 text-center text-sm text-muted-foreground">
        Also available: hedge trimming, house washing, and spring and fall
        cleanups.{" "}
        <Link href="/services" className="font-semibold text-primary">
          See all services →
        </Link>
      </p>
    </section>
  );
}
