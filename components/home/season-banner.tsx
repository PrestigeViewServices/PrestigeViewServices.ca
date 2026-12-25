import Link from "next/link";
import { Snowflake, ArrowRight, Sparkles } from "lucide-react";
import { getSiteContent, splitAccents } from "@/lib/site-content";

/**
 * Seasonal band at the very top of the home page, above the hero.
 *
 * Copy is owner-editable at /admin/site/content (season banner section) with
 * the code default as fallback. Words wrapped in *asterisks* render in the
 * amber accent. The whole band can be switched off from the editor.
 *
 * `holidayLine` (from lib/content/holiday.ts, December 1 to January 2 only)
 * takes the place of the small second line while the holidays are on.
 */
export async function SeasonBanner({
  holidayLine,
}: {
  holidayLine?: string | null;
} = {}) {
  const { seasonBanner } = await getSiteContent();
  if (!seasonBanner.enabled) return null;

  return (
    <div className="relative z-20 border-b border-amber-400/25 bg-gradient-to-r from-blue-950 via-slate-900 to-amber-950/70">
      <div className="container-max flex flex-col items-center justify-center gap-2 py-2.5 text-center sm:flex-row sm:gap-4 sm:text-left">
        <p className="flex items-center gap-2 text-sm font-semibold text-white">
          <Snowflake className="h-4 w-4 shrink-0 text-sky-300" aria-hidden />
          <span>
            {splitAccents(seasonBanner.line1).map((seg, i) =>
              seg.accent ? (
                <span key={i} className="text-amber-300">
                  {seg.text}
                </span>
              ) : (
                <span key={i}>{seg.text}</span>
              )
            )}
          </span>
        </p>
        {holidayLine ? (
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-200">
            <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span>
              {splitAccents(holidayLine).map((seg, i) =>
                seg.accent ? (
                  <span key={i} className="text-white">
                    {seg.text}
                  </span>
                ) : (
                  <span key={i}>{seg.text}</span>
                )
              )}
            </span>
          </p>
        ) : (
          seasonBanner.line2 && (
            <p className="text-xs font-medium uppercase tracking-wider text-amber-100/80">
              {seasonBanner.line2}
            </p>
          )
        )}
        <Link
          href={seasonBanner.ctaHref}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-amber-300/60 px-4 py-1.5 text-xs font-bold uppercase tracking-wide text-amber-200 transition-colors hover:bg-amber-300/10"
        >
          {seasonBanner.ctaLabel}
          <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </Link>
      </div>
    </div>
  );
}
