import { Badge, Panel } from "@/components/admin/page-header";
import { count, num, tone, when } from "@/components/admin/pass-advisor/today-shared";
import { fmtDuration } from "@/lib/pass-advisor/time";
import { TOWNS } from "@/lib/pass-advisor/types";
import type { Config, Plan, ShiftPlan } from "@/lib/pass-advisor/types";
import { cn } from "@/lib/utils";

const SHOVEL = "shovel:";

/**
 * Block 9: who works when. Each shift shows its hours against the limit as a
 * simple bar, then the shovelling crews with their own start times, then the
 * second crew or rest call.
 */
export function TodayCrew({ plan, config, now }: { plan: Plan; config: Config; now: number }) {
  const tz = config.timezone;
  const shifts = [...plan.crew.shifts].sort((a, b) => a.reportAt - b.reportAt);
  const walkways = TOWNS.flatMap((town) => plan.towns[town].walkways);
  const second = plan.crew.secondCrew;

  const who = (shift: ShiftPlan): string => {
    if (!shift.who.startsWith(SHOVEL)) return shift.who;
    const route = config.walkways.routes.find((r) => r.id === shift.who.slice(SHOVEL.length));
    return route ? `Shovelling crew: ${route.name}` : "Shovelling crew";
  };

  return (
    <Panel title="Crew plan" subtitle={shifts.length === 0 ? "Nobody is scheduled" : count(shifts.length, "shift", "shifts")}>
      {shifts.length === 0 ? (
        <p className="text-[13px] text-slate-400">No shifts on this plan.</p>
      ) : (
        <ul className="space-y-3">
          {shifts.map((shift, i) => {
            const share = shift.limitHours > 0 ? Math.min(100, Math.max(0, (shift.hours / shift.limitHours) * 100)) : 100;
            return (
              <li key={`${shift.who}:${i}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <p className="text-[14px] font-semibold text-white">
                    {who(shift)} <span className="font-normal text-slate-400">{config.towns[shift.town].name}</span>
                  </p>
                  <p className={cn("text-[12.5px] tabular-nums", shift.overLimit ? "font-semibold text-rose-300" : "text-slate-300")}>
                    {num(shift.hours)} of {num(shift.limitHours)} h{shift.overLimit ? ", over the limit" : ""}
                  </p>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/[0.07]" aria-hidden>
                  <div className={cn("h-full rounded-full", shift.overLimit ? "bg-rose-400" : "bg-emerald-400")} style={{ width: `${share}%` }} />
                </div>
                <p className="mt-1 text-[12.5px] tabular-nums text-slate-400">
                  Report {when(shift.reportAt, now, tz)}, done {when(shift.endAt, now, tz)}
                </p>
              </li>
            );
          })}
        </ul>
      )}

      {walkways.length > 0 && (
        <div className="mt-4 border-t border-white/[0.06] pt-3">
          <h3 className="text-[12px] font-semibold uppercase tracking-[0.06em] text-slate-500">Shovelling crews</h3>
          <ul className="mt-2 space-y-2.5">
            {walkways.map((w) => (
              <li key={w.routeId} className="text-[13px] leading-snug">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-slate-100">{w.name}</span>
                  <Badge cls={w.serviced ? tone.green : tone.slate}>{w.serviced ? "Going out" : "Not going out"}</Badge>
                </div>
                {w.serviced && w.startAt != null && (
                  <p className="mt-0.5 tabular-nums text-slate-300">
                    {w.reportAt != null ? `Report ${when(w.reportAt, now, tz)}, start ` : "Start "}
                    {when(w.startAt, now, tz)}
                    {w.finishAt != null && `, finish ${when(w.finishAt, now, tz)}`}
                  </p>
                )}
                <p className="mt-0.5 text-[12.5px] text-slate-400">
                  {count(w.stops, "stop", "stops")}
                  {w.minutes != null && `, ${fmtDuration(w.minutes)}`}. {w.reason}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}

      {second.reason && (
        <div
          className={cn(
            "mt-4 rounded-lg border px-3 py-2.5 text-[13px] leading-snug",
            second.needed ? "border-amber-400/30 bg-amber-400/[0.07] text-amber-100" : "border-white/[0.07] bg-white/[0.02] text-slate-300",
          )}
        >
          <span className="font-semibold">{second.needed ? "Second crew needed:" : "Rest and second crew:"}</span> {second.reason}
        </div>
      )}
    </Panel>
  );
}
