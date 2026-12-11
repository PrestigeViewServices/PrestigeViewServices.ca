import { Badge, Panel } from "@/components/admin/page-header";
import { fmtDay, fmtDayTime, fmtDuration, fmtTime } from "@/lib/pass-advisor/time";
import { TOWNS } from "@/lib/pass-advisor/types";
import type { Config, Plan, PlannedPass, TownPlan } from "@/lib/pass-advisor/types";
import { TONE, cm, money, statusTone, statusWords, townLabel } from "./events-bits";

/**
 * Scout's plan for one storm, short enough to read beside the log form: the
 * call per town, the passes with their times, the salt call and the cost.
 * Every number is read from the stored plan. Nothing is worked out here.
 */
export function EventsPlanSummary({ plan, config, title, subtitle }: { plan: Plan; config: Config; title: string; subtitle?: string }) {
  const tz = config.timezone;
  return (
    <Panel title={title} subtitle={subtitle}>
      <div className="grid gap-4 lg:grid-cols-2">
        {TOWNS.map((town) => (
          <TownSummary key={town} tp={plan.towns[town]} name={townLabel(config.towns, town)} tz={tz} />
        ))}
      </div>
      {plan.breakdown && (
        <p className="mt-4 rounded-md border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-[13px] text-amber-100">
          Breakdown plan: {plan.down.length > 0 ? `${plan.down.join(", ")} down` : "a unit is down"}, so the breakdown route set is in use.
        </p>
      )}
      <dl className="mt-4 grid gap-x-6 gap-y-2 border-t border-white/[0.06] pt-4 text-[13px] sm:grid-cols-2">
        <Row label="Planned cost" value={plan.money.complete ? money(plan.money.totalCostCents) : `${money(plan.money.totalCostCents)} so far (some cost settings are blank)`} />
        <Row label="Operator hours" value={`${Math.round(plan.money.operatorHours * 10) / 10} h`} />
        {plan.crew.secondCrew.needed && <Row label="Second crew or rest" value={plan.crew.secondCrew.reason} />}
        <Row label="Verdict" value={plan.money.verdict} />
      </dl>
    </Panel>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11.5px] text-slate-500">{label}</dt>
      <dd className="break-words text-slate-200">{value}</dd>
    </div>
  );
}

function TownSummary({ tp, name, tz }: { tp: TownPlan | undefined; name: string; tz: string }) {
  if (!tp) {
    return (
      <div className="rounded-lg border border-white/[0.07] p-3">
        <h3 className="text-[14px] font-semibold text-white">{name}</h3>
        <p className="mt-1 text-[13px] text-slate-400">No plan stored for this town.</p>
      </div>
    );
  }
  const e = tp.event;
  return (
    <div className="min-w-0 rounded-lg border border-white/[0.07] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-[14px] font-semibold text-white">{name}</h3>
        <Badge cls={statusTone(tp.status)}>{statusWords(tp.status)}</Badge>
      </div>
      <p className="mt-1.5 text-[13.5px] leading-snug text-slate-200">{tp.headline}</p>
      {e ? (
        <p className="mt-1 text-[12.5px] leading-snug text-slate-400">
          Planned on {cm(e.planCm)} ({cm(e.totalCm.low)} low, {cm(e.totalCm.likely)} likely, {cm(e.totalCm.high)} high). Snow from {fmtDayTime(e.startAt, tz)} to {fmtDayTime(e.endAt, tz)}.
        </p>
      ) : (
        <p className="mt-1 text-[12.5px] text-slate-400">{tp.statusReason}</p>
      )}

      {tp.passes.length === 0 ? (
        <p className="mt-3 text-[13px] text-slate-400">No passes planned.</p>
      ) : (
        <ol className="mt-3 space-y-2">
          {tp.passes.map((p) => (
            <PassLine key={p.id} pass={p} tz={tz} />
          ))}
        </ol>
      )}

      <p className="mt-3 text-[12.5px] leading-snug text-slate-400">
        <span className="font-medium text-slate-300">Salt: </span>
        {tp.salt.recommended ? `Yes, ${tp.salt.customers} add-on customer${tp.salt.customers === 1 ? "" : "s"}. ` : "No salt call. "}
        {tp.salt.reason}
      </p>
    </div>
  );
}

function PassLine({ pass, tz }: { pass: PlannedPass; tz: string }) {
  return (
    <li className="rounded-md border border-white/[0.06] bg-white/[0.02] p-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[13.5px] font-medium text-slate-100">{pass.label}</span>
        {pass.done && <Badge cls={TONE.good}>Done</Badge>}
        {pass.late && <Badge cls={TONE.go}>Late by {fmtDuration(pass.lateByMin)}</Badge>}
      </div>
      <p className="mt-1 text-[13px] tabular-nums text-slate-300">
        Report {fmtTime(pass.reportAt, tz)}, roll {fmtTime(pass.rollAt, tz)}, finish {fmtTime(pass.finishAt, tz)}
        <span className="text-slate-500"> ({fmtDay(pass.rollAt, tz)})</span>
      </p>
      <p className="mt-0.5 text-[12.5px] leading-snug text-slate-400">{pass.reason}</p>
      {pass.units.length > 0 && (
        <details className="mt-1.5">
          <summary className="flex min-h-11 cursor-pointer items-center text-[12.5px] font-medium text-sky-300">
            Units and routes
          </summary>
          <ul className="space-y-1.5 pb-1">
            {pass.units.map((u, i) => (
              <li key={`${u.unit}-${u.slot}-${i}`} className="text-[12.5px] leading-snug text-slate-300">
                <span className="font-medium text-slate-100">{u.unit}</span>
                {u.slot !== u.unit && <span className="text-slate-400"> covering {u.slot}</span>}
                <span className="tabular-nums text-slate-400">, {fmtTime(u.rollAt, tz)} to {fmtTime(u.finishAt, tz)}</span>
                <ul className="mt-0.5 space-y-0.5 pl-3">
                  {u.routes.map((r, j) => (
                    <li key={`${r.routeId}-${j}`} className="tabular-nums text-slate-400">
                      {r.name}: {fmtTime(r.startAt, tz)} to {fmtTime(r.finishAt, tz)}, {fmtDuration(r.minutes)}, {r.stops} stop{r.stops === 1 ? "" : "s"}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}
