import Link from "next/link";
import { ArrowRight, Snowflake, Sparkles } from "lucide-react";
import { holidayGreeting } from "@/lib/content/holiday";

/**
 * Holiday greeting card for the home page.
 *
 * Shows itself from December 1 through January 2 (Toronto time) and renders
 * nothing the rest of the year, so there is nothing to remember to take
 * down. January 1 and 2 get the New Year wording. The window and the copy
 * live in lib/content/holiday.ts.
 *
 * Server component: the date is read per request. The home page is
 * force-dynamic, which is what makes that correct. On a statically built
 * page the date would freeze at build time; use HolidayNote there instead.
 */

/**
 * Bulbs along the string of lights at the top of the card. Each sits on the
 * wire drawn below (a curve that sags 12px at the centre of a 24px band), so
 * `top` follows the same curve: 2.4 + 48 * t * (1 - t), with t = left / 100.
 */
const BULBS = [
  { left: "10%", top: 6.7, tone: "amber" },
  { left: "20%", top: 10.1, tone: "frost" },
  { left: "30%", top: 12.5, tone: "amber" },
  { left: "40%", top: 13.9, tone: "amber" },
  { left: "50%", top: 14.4, tone: "frost" },
  { left: "60%", top: 13.9, tone: "amber" },
  { left: "70%", top: 12.5, tone: "amber" },
  { left: "80%", top: 10.1, tone: "frost" },
  { left: "90%", top: 6.7, tone: "amber" },
] as const;

export function HolidayGreeting() {
  const greeting = holidayGreeting();
  if (!greeting) return null;

  return (
    <section
      aria-labelledby="holiday-greeting-heading"
      className="container-max py-10 sm:py-14"
    >
      <div className="relative overflow-hidden rounded-3xl border border-amber-300/20 bg-gradient-to-br from-slate-950 via-blue-950 to-slate-900 px-6 pb-10 pt-16 text-center shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)] sm:px-12 sm:pb-14 sm:pt-20">
        {/* Warm light from above, frost from below. */}
        <div
          aria-hidden
          className="pointer-events-none absolute -top-28 left-1/2 h-56 w-[36rem] max-w-none -translate-x-1/2 rounded-full bg-amber-400/15 blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-28 -right-20 h-64 w-64 rounded-full bg-sky-400/10 blur-3xl"
        />

        {/* String of lights along the top edge. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-6"
        >
          <svg
            viewBox="0 0 100 20"
            preserveAspectRatio="none"
            className="absolute inset-0 h-full w-full text-amber-100/25"
          >
            <path
              d="M0 2 Q 50 22 100 2"
              fill="none"
              stroke="currentColor"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          {BULBS.map((bulb) => (
            <span
              key={bulb.left}
              style={{ left: bulb.left, top: bulb.top }}
              className={
                bulb.tone === "amber"
                  ? "absolute h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-amber-300 shadow-[0_0_10px_2px_rgba(251,191,36,0.55)]"
                  : "absolute h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-sky-200 shadow-[0_0_10px_2px_rgba(186,230,253,0.45)]"
              }
            />
          ))}
        </div>

        {/* A little frost in the corners, kept faint. */}
        <Snowflake
          aria-hidden
          className="pointer-events-none absolute -bottom-6 -left-6 h-28 w-28 text-sky-200/[0.06]"
        />
        <Snowflake
          aria-hidden
          className="pointer-events-none absolute right-8 top-14 hidden h-6 w-6 text-sky-200/20 sm:block"
        />
        <Snowflake
          aria-hidden
          className="pointer-events-none absolute left-10 top-24 hidden h-4 w-4 text-sky-200/15 sm:block"
        />

        <div className="relative mx-auto max-w-2xl">
          <div
            aria-hidden
            className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border border-amber-300/30 bg-amber-300/10 text-amber-200"
          >
            <Sparkles className="h-5 w-5" />
          </div>
          <h2
            id="holiday-greeting-heading"
            className="heading-section mt-5 text-balance text-white"
          >
            {greeting.headline}
          </h2>
          <p className="mt-5 text-base leading-relaxed text-sky-100/85 sm:text-lg">
            {greeting.message}
          </p>
          <p className="mt-6 text-sm font-semibold text-amber-200">
            {greeting.signoff}
          </p>
          <Link
            href="/live-map"
            className="mt-4 inline-flex h-11 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-sky-300 underline-offset-4 transition-colors hover:text-sky-200 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
          >
            See the Live Tractor Map
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden />
          </Link>
        </div>
      </div>
    </section>
  );
}
