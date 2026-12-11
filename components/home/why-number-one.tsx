import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import {
  ArrowRight,
  Camera,
  Gauge,
  Radio,
  ShieldCheck,
  Tractor,
  Trophy,
  Zap,
} from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * "Built to be #1": the case for PVS as the snow removal company to beat in
 * Petawawa and Pembroke, made with things a homeowner can check for
 * themselves this winter.
 *
 * Copy rules for this section:
 * - The headline states what the company is built to be. It is not a ranking.
 *   A bare "#1" or "fastest" needs proof on file before it goes on the site
 *   (a named source for a ranking, measured clearing times for speed).
 * - Every reason below restates a claim made elsewhere on the site (snow
 *   plans, live map, portal, insurance page). If one of those changes, change
 *   it here too.
 * - To publish a measured speed number (for example the time the last
 *   driveway was cleared after a storm), add it to REASONS as its own entry.
 */

type Reason = {
  icon: LucideIcon;
  /** Short label for what this reason is evidence of. */
  kicker: string;
  title: string;
  body: string;
  href?: string;
  linkLabel?: string;
};

const REASONS: Reason[] = [
  {
    icon: Zap,
    kicker: "Automatic",
    title: "Storms dispatch us, not phone calls",
    body: "Your route is triggered automatically at your plan's snowfall trigger. You never have to call to book a visit.",
  },
  {
    icon: Gauge,
    kicker: "Fast",
    title: "Routes are capped on purpose",
    body: "Every route has a limit, so the tractor is never far from your driveway mid-storm and response times hold when it counts.",
  },
  {
    icon: Tractor,
    kicker: "Better",
    title: "Tractors on every route",
    body: "Every driveway on our routes is cleared by tractor. In Petawawa, tractor-mounted blowers throw the snow clear instead of banking it on your lawn.",
    href: "/#fleet",
    linkLabel: "See the fleet",
  },
  {
    icon: Radio,
    kicker: "Proof",
    title: "Watch us work, live",
    body: "GPS on every tractor feeds a public map during every snow event. Do not take our word for where we are. Look.",
    href: "/live-map",
    linkLabel: "Open the live map",
  },
  {
    icon: Camera,
    kicker: "Proof",
    title: "A photo when your driveway is done",
    body: "On our Gold and Platinum plans you get a cleared alert in your portal, with a time-stamped photo that proves it.",
  },
  {
    icon: ShieldCheck,
    kicker: "Trust",
    title: "Insured, local, veteran operated",
    body: "$2M liability coverage on every property we touch, and a crew that lives in the Valley it clears.",
    href: "/insurance",
    linkLabel: "See our insurance",
  },
];

export function WhyNumberOne({
  id = "why-pvs",
  className,
}: {
  id?: string;
  className?: string;
}) {
  const headingId = `${id}-heading`;

  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={cn("container-max scroll-mt-24 py-16 sm:py-20", className)}
    >
      <div className="relative overflow-hidden rounded-3xl border border-sky-400/25 bg-gradient-to-br from-blue-950 via-slate-950 to-slate-950 p-6 sm:p-10 lg:p-12">
        <div
          aria-hidden
          className="pointer-events-none absolute -left-24 -top-24 h-80 w-80 rounded-full bg-sky-500/15 blur-3xl"
        />
        {/* Oversized "#1" watermark, decorative only. */}
        <span
          aria-hidden
          className="pointer-events-none absolute -right-4 -top-10 select-none font-display text-[11rem] font-bold leading-none text-white/[0.04] sm:text-[16rem]"
        >
          #1
        </span>

        <div className="relative grid gap-10 lg:grid-cols-12 lg:gap-12">
          <div className="lg:col-span-5">
            <p className="eyebrow text-sky-300">
              <Trophy className="h-3.5 w-3.5" aria-hidden />
              Why PVS
            </p>
            <h2 id={headingId} className="heading-section mt-3 text-balance">
              Built to be the #1 snow removal company in town.{" "}
              <span className="text-gradient-season">Here is why.</span>
            </h2>
            <p className="mt-4 text-base leading-relaxed text-sky-100/80 sm:text-lg">
              Anyone can say they are the best and the fastest. We would
              rather show you. Six things we do in Petawawa and Pembroke that
              you can check for yourself this winter.
            </p>
            <div className="mt-7 flex flex-col gap-3 sm:flex-row lg:flex-col xl:flex-row">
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
              <Link
                href="/live-map"
                className="inline-flex h-12 items-center justify-center gap-2 whitespace-nowrap rounded-full border border-emerald-300/40 bg-emerald-400/10 px-6 text-sm font-semibold text-emerald-100 transition hover:border-emerald-300/60 hover:bg-emerald-400/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <Radio className="h-4 w-4" aria-hidden />
                Watch the live map
              </Link>
            </div>
          </div>

          <ol className="grid gap-3 sm:grid-cols-2 lg:col-span-7">
            {REASONS.map((reason, i) => {
              const Icon = reason.icon;
              return (
                <li
                  key={reason.title}
                  className="flex flex-col rounded-2xl border border-white/10 bg-white/[0.04] p-5"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-300/20 bg-sky-400/10 text-sky-300">
                      <Icon className="h-5 w-5" aria-hidden />
                    </span>
                    <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-amber-300">
                      <span className="text-white/40">
                        {String(i + 1).padStart(2, "0")}
                      </span>{" "}
                      {reason.kicker}
                    </span>
                  </div>
                  <h3 className="mt-4 text-[15px] font-semibold leading-snug text-white">
                    {reason.title}
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-sky-100/75">
                    {reason.body}
                  </p>
                  {reason.href && reason.linkLabel ? (
                    <Link
                      href={reason.href}
                      className="mt-3 inline-flex items-center gap-1 self-start rounded-sm text-sm font-semibold text-sky-300 underline-offset-4 hover:text-sky-200 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
                    >
                      {reason.linkLabel}
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                    </Link>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </section>
  );
}
