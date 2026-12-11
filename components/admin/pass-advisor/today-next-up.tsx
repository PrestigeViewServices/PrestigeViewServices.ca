import { cmText, num } from "@/components/admin/pass-advisor/today-shared";
import { fmtDay, fmtDayTime, fmtDuration, fmtTime, localYmd } from "@/lib/pass-advisor/time";
import { TOWNS } from "@/lib/pass-advisor/types";
import type { Config, Plan, PlannedPass, TownId, TownOutlook } from "@/lib/pass-advisor/types";

/**
 * Block 4, NEXT UP: the single next thing to do across both towns, in big
 * type. With nothing planned it says so, and adds the next thing worth
 * knowing (a later event, an ice note) when there is one.
 */
export function TodayNextUp({
  plan,
  outlooks,
  config,
  now,
}: {
  plan: Plan;
  outlooks: Record<TownId, TownOutlook>;
  config: Config;
  now: number;
}) {
  const tz = config.timezone;
  const all = TOWNS.flatMap((town) => plan.towns[town].passes);
  const open = all.filter((p) => !p.done).sort((a, b) => a.reportAt - b.reportAt);
  const next = open.find((p) => p.finishAt >= now) ?? null;
  const overdue = next == null && open.length > 0 ? open[open.length - 1] : null;

  return (
    <section aria-label="Next up" className="rounded-xl border border-primary/40 bg-primary/[0.08] p-4 sm:p-5">
      <h2 className="text-[12px] font-semibold uppercase tracking-[0.1em] text-sky-200">Next up</h2>
      {next ? (
        <NextPass pass={next} config={config} now={now} />
      ) : overdue ? (
        <>
          <p className="mt-2 text-xl font-bold leading-tight text-white">
            {overdue.label} was due to finish at {fmtTime(overdue.finishAt, tz)}
          </p>
          <p className="mt-1 text-[13.5px] text-slate-300">
            {config.towns[overdue.town].name}. If it is finished, mark it done in the pass plan below.
          </p>
        </>
      ) : all.length > 0 ? (
        <p className="mt-2 text-xl font-bold leading-tight text-white">Every planned pass is marked done.</p>
      ) : (
        <>
          <p className="mt-2 text-xl font-bold leading-tight text-white sm:text-2xl">
            No snow call in the next {config.rules.horizonHours} hours.
          </p>
          <WorthKnowing plan={plan} outlooks={outlooks} config={config} />
        </>
      )}
    </section>
  );
}

function NextPass({ pass, config, now }: { pass: PlannedPass; config: Config; now: number }) {
  const tz = config.timezone;
  const town = config.towns[pass.town].name;
  const today = localYmd(now, tz);
  const otherDay = localYmd(pass.reportAt, tz) !== today || localYmd(pass.rollAt, tz) !== today;
  const reporting = pass.reportAt <= now && pass.rollAt > now;
  const rolling = pass.rollAt <= now;
  return (
    <>
      {rolling ? (
        <p className="mt-2 text-[15px] font-semibold text-white">Under way now</p>
      ) : reporting ? (
        <p className="mt-2 text-[15px] font-semibold text-white">Operators are reporting now</p>
      ) : otherDay ? (
        <p className="mt-2 text-[15px] font-semibold text-white">{fmtDay(pass.reportAt, tz)}</p>
      ) : null}
      <dl className="mt-2 grid grid-cols-2 gap-3">
        <div>
          <dt className="text-[12.5px] font-medium text-slate-300">{rolling ? "Wheels rolled" : "Report to yard"}</dt>
          <dd className="whitespace-nowrap text-[28px] font-black leading-tight tabular-nums text-white sm:text-4xl">
            {fmtTime(rolling ? pass.rollAt : pass.reportAt, tz)}
          </dd>
        </div>
        <div>
          <dt className="text-[12.5px] font-medium text-slate-300">{rolling ? "Target finish" : "Wheels rolling"}</dt>
          <dd className="whitespace-nowrap text-[28px] font-black leading-tight tabular-nums text-white sm:text-4xl">
            {fmtTime(rolling ? pass.finishAt : pass.rollAt, tz)}
          </dd>
        </div>
      </dl>
      <p className="mt-2 text-[14px] leading-snug text-slate-100">
        {pass.label}, {town}
      </p>
      <p className="mt-0.5 text-[12.5px] text-slate-400">
        {rolling ? "" : `Target finish ${fmtTime(pass.finishAt, tz)}. `}
        {pass.deadlineAt != null ? `Clear by ${fmtTime(pass.deadlineAt, tz)}.` : ""}
      </p>
      {pass.late && (
        <p className="mt-2 rounded-md border border-rose-400/30 bg-rose-500/10 px-2.5 py-1.5 text-[13px] font-medium text-rose-200">
          Late: this pass finishes {fmtDuration(pass.lateByMin)} after its deadline.
        </p>
      )}
    </>
  );
}

/** With no pass planned: the one next thing worth knowing, or nothing at all. */
function WorthKnowing({ plan, outlooks, config }: { plan: Plan; outlooks: Record<TownId, TownOutlook>; config: Config }) {
  const tz = config.timezone;
  const name = (town: TownId) => config.towns[town].name;
  let line: string | null = null;

  for (const town of TOWNS) {
    const event = plan.towns[town].event;
    if (line == null && event) {
      line = `Watching ${name(town)}: ${cmText(event.totalCm.likely)} likely, ${event.ongoing ? "falling now" : `starting ${fmtDayTime(event.startAt, tz)}`}.`;
    }
  }
  for (const town of TOWNS) {
    const later = plan.towns[town].laterEvents;
    if (line == null && later.length > 0) {
      line = `Later in ${name(town)}: ${cmText(later[0].totalCm.likely)} likely, starting ${fmtDayTime(later[0].startAt, tz)}.`;
    }
  }
  for (const town of TOWNS) {
    const salt = plan.towns[town].salt;
    if (line == null && salt.recommended) line = `Ice in ${name(town)}: ${salt.reason}`;
  }
  for (const town of TOWNS) {
    const ice = outlooks[town] ? outlooks[town].standaloneIce : null;
    if (line == null && ice) {
      if (ice.freezingRainMm > 0) {
        line = `Ice note for ${name(town)}: ${num(ice.freezingRainMm)} mm of freezing rain${ice.startAt != null ? ` from ${fmtDayTime(ice.startAt, tz)}` : ""}.`;
      } else if (ice.refreezeAt != null) {
        line = `Ice note for ${name(town)}: wet ground freezes again around ${fmtDayTime(ice.refreezeAt, tz)}.`;
      }
    }
  }

  if (line == null) return null;
  return <p className="mt-2 text-[14px] leading-snug text-slate-200">{line}</p>;
}
