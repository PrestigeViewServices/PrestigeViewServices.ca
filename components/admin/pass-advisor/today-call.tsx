import { Badge } from "@/components/admin/page-header";
import {
  LEVEL_TONE,
  LEVEL_WORD,
  STATUS_CARD,
  STATUS_TEXT,
  STATUS_WORD,
  cmText,
  num,
  phaseWords,
} from "@/components/admin/pass-advisor/today-shared";
import { TOWNS } from "@/lib/pass-advisor/types";
import type { Config, Plan } from "@/lib/pass-advisor/types";
import { cn } from "@/lib/utils";

/**
 * Block 3, THE CALL: one large card per town. The status word is the biggest
 * thing on the screen, then the phase, the headline, the number the plan is
 * built on and how sure the forecast is.
 */
export function TodayCall({ plan, config, now }: { plan: Plan; config: Config; now: number }) {
  const tz = config.timezone;
  return (
    <section aria-label="The call" className="grid gap-3 lg:grid-cols-2">
      {TOWNS.map((town) => {
        const tp = plan.towns[town];
        const event = tp.event;
        const reason = tp.confidence.reasons.length > 0 ? tp.confidence.reasons[0] : "";
        return (
          <article key={town} className={cn("rounded-xl border p-4 sm:p-5", STATUS_CARD[tp.status])}>
            <h2 className="text-[12px] font-semibold uppercase tracking-[0.1em] text-slate-300">{config.towns[town].name}</h2>
            <p className={cn("mt-1 text-[38px] font-black leading-none tracking-tight sm:text-5xl", STATUS_TEXT[tp.status])}>
              {STATUS_WORD[tp.status]}
            </p>
            <p className="mt-2 text-[15px] font-semibold text-white">{phaseWords(tp, now, tz)}</p>
            <p className="mt-1 text-[14px] leading-snug text-slate-200">{tp.headline}</p>
            {tp.statusReason && tp.statusReason !== tp.headline && (
              <p className="mt-1 hidden text-[12.5px] leading-snug text-slate-400 sm:block">{tp.statusReason}</p>
            )}
            <p className="mt-3 text-[14px] font-medium tabular-nums text-slate-100">
              {event
                ? `${cmText(event.planCm)} planned: ${num(event.totalCm.low)} low, ${num(event.totalCm.likely)} likely, ${num(event.totalCm.high)} high`
                : "No snow to plan for"}
            </p>
            {event && event.planBasis && <p className="mt-0.5 text-[12px] leading-snug text-slate-500">{event.planBasis}</p>}
            <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] leading-snug text-slate-300">
              <Badge cls={LEVEL_TONE[tp.confidence.level]}>{LEVEL_WORD[tp.confidence.level]} confidence</Badge>
              {reason && <span className="min-w-0">{reason}</span>}
            </p>
          </article>
        );
      })}
    </section>
  );
}
