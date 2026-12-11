import { Badge, Panel } from "@/components/admin/page-header";
import { SCOUT_NAME } from "@/lib/pass-advisor/brand";
import { fmtDayTime } from "@/lib/pass-advisor/time";
import { TOWNS } from "@/lib/pass-advisor/types";
import type { ActualLog, Config, EventReview } from "@/lib/pass-advisor/types";
import { Stat, TONE, clockWords, cm, money, townLabel } from "./events-bits";

/**
 * The review of a closed event: forecast against measured, the morning
 * deadline, Scout's plan against what the crews really did, cost and revenue,
 * and the minutes per driveway learned from the real route times. In shadow
 * mode the "differences" list is the whole point of the exercise.
 */
export function EventsReview({
  review, actual, config, shadow, learnedLines,
}: {
  review: EventReview;
  actual: ActualLog | null;
  config: Config;
  shadow: boolean;
  /** One line per route whose minutes per driveway were changed when this event was closed, from the activity log. */
  learnedLines: string[];
}) {
  const tz = config.timezone;
  const deadline = clockWords(config.rules.clearBy);
  const net = review.revenueCents - review.costCents;
  return (
    <Panel title="Review" subtitle={shadow ? `Shadow mode: the plan ${SCOUT_NAME} made against what was really done` : "The plan against what was really done"}>
      <div className="grid gap-4 lg:grid-cols-2">
        {TOWNS.map((town) => {
          const forecast = review.forecastCm[town];
          const measured = review.measuredCm[town];
          const err = review.forecastErrorCm[town];
          const made = review.goldPlatinumBy7[town];
          const clearAt = actual?.goldPlatinumClearAt[town] ?? null;
          return (
            <div key={town} className="min-w-0 rounded-lg border border-white/[0.07] p-3">
              <h3 className="text-[14px] font-semibold text-white">{townLabel(config.towns, town)}</h3>
              <dl className="mt-2 space-y-2 text-[13px]">
                <div>
                  <dt className="text-[11.5px] text-slate-500">Forecast against measured</dt>
                  <dd className="tabular-nums text-slate-200">
                    {forecast == null && measured == null ? (
                      "No snow event planned and nothing measured."
                    ) : (
                      <>
                        Planned on {cm(forecast)}, measured {cm(measured)}.{" "}
                        {err == null ? null : err === 0 ? (
                          <span className="text-emerald-300">Right on.</span>
                        ) : (
                          <span className="text-amber-200">
                            The forecast was {cm(Math.abs(err))} {err > 0 ? "too high" : "too low"}.
                          </span>
                        )}
                      </>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11.5px] text-slate-500">Gold and Platinum clear by {deadline}</dt>
                  <dd className="flex flex-wrap items-center gap-2 text-slate-200">
                    {made == null ? (
                      <Badge cls={TONE.calm}>Not scored</Badge>
                    ) : made ? (
                      <Badge cls={TONE.good}>Yes</Badge>
                    ) : (
                      <Badge cls={TONE.go}>No</Badge>
                    )}
                    <span className="text-[12.5px] text-slate-400">
                      {clearAt != null
                        ? `Logged clear at ${fmtDayTime(clearAt, tz)}.`
                        : made == null
                          ? "No morning deadline in the plan, or no clear time was logged."
                          : ""}
                    </span>
                  </dd>
                </div>
              </dl>
            </div>
          );
        })}
      </div>

      <div className="mt-5">
        <h3 className="text-[13px] font-semibold text-slate-100">Differences: the plan against what was done</h3>
        {review.differences.length === 0 ? (
          <p className="mt-1.5 text-[13px] text-emerald-300">No differences on the points that were logged.</p>
        ) : (
          <ul className="mt-1.5 space-y-1.5">
            {review.differences.map((line, i) => (
              <li key={i} className="rounded-md border border-amber-400/20 bg-amber-400/[0.06] px-3 py-2 text-[13.5px] leading-snug text-amber-50">
                {line}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        <Stat label="Cost" value={money(review.costCents)} hint="The planned cost from the last plan before the event was closed. Blank cost settings are left out." />
        <Stat label="Revenue" value={money(review.revenueCents)} hint="On-call and salt revenue from the log." />
        <Stat label="Revenue less cost" value={money(net)} tone={net >= 0 ? "good" : "warn"} hint="Contract revenue is not counted here." />
      </div>

      <div className="mt-5">
        <h3 className="text-[13px] font-semibold text-slate-100">Minutes per driveway updated from real times</h3>
        {learnedLines.length === 0 ? (
          <p className="mt-1.5 text-[13px] leading-snug text-slate-400">
            Nothing in the route table was changed by this event. A route is only updated once it has real times from more than one closed event, and only when the number moves.
          </p>
        ) : (
          <>
            <ul className="mt-1.5 space-y-1.5">
              {learnedLines.map((line, i) => (
                <li key={i} className="rounded-md border border-emerald-400/20 bg-emerald-400/[0.06] px-3 py-2 text-[13.5px] leading-snug text-emerald-50">
                  {line}
                </li>
              ))}
            </ul>
            <p className="mt-1.5 text-[12px] text-slate-500">These were written to the route table when the event was closed. You can change any of them by hand under Routes.</p>
          </>
        )}
      </div>
    </Panel>
  );
}
