import { Check, RotateCcw } from "lucide-react";
import { setPassDoneAction } from "@/app/admin/pass-advisor/actions";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { Badge, Panel } from "@/components/admin/page-header";
import {
  STATUS_TONE,
  STATUS_WORD,
  TIER_LABEL,
  TierChips,
  TimeCell,
  cmText,
  count,
  num,
  tapBtn,
  tone,
} from "@/components/admin/pass-advisor/today-shared";
import { fmtDayTime, fmtDuration, fmtTime } from "@/lib/pass-advisor/time";
import { TOWNS } from "@/lib/pass-advisor/types";
import type { Config, Plan, PlannedPass, TownPlan } from "@/lib/pass-advisor/types";
import { cn } from "@/lib/utils";

/**
 * Block 8: the pass plan, one panel per town and one card per pass in time
 * order. Each card has its three times, the reason, a late warning when it
 * misses its deadline, the Done switch, and the unit runs behind a tap.
 */
export function TodayPasses({
  plan,
  config,
  stormId,
  now,
}: {
  plan: Plan;
  config: Config;
  /** The open snow event the Done switch saves to. Null when there is none: the switch is then left off. */
  stormId: string | null;
  now: number;
}) {
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      {TOWNS.map((town) => (
        <TownPasses key={town} tp={plan.towns[town]} config={config} stormId={stormId} now={now} />
      ))}
    </div>
  );
}

function TownPasses({ tp, config, stormId, now }: { tp: TownPlan; config: Config; stormId: string | null; now: number }) {
  const tz = config.timezone;
  const passes = [...tp.passes].sort((a, b) => a.rollAt - b.rollAt);
  return (
    <Panel
      title={`${config.towns[tp.town].name} pass plan`}
      subtitle={passes.length === 0 ? "No passes planned" : count(passes.length, "pass", "passes")}
      action={<Badge cls={STATUS_TONE[tp.status]}>{STATUS_WORD[tp.status]}</Badge>}
    >
      {tp.tiers.length > 0 && (
        <ul className="space-y-1.5">
          {tp.tiers.map((t) => (
            <li key={t.tier} className="flex items-start gap-2 text-[12.5px] leading-snug">
              <Badge cls={t.serviced ? tone.green : tone.slate} className="mt-px shrink-0">
                {TIER_LABEL[t.tier]}
              </Badge>
              <span className="min-w-0 text-slate-300">
                <span className="font-medium text-slate-100">{t.serviced ? count(t.passes, "pass", "passes") : "No service"}.</span> {t.reason}
                {t.highCrossesOnly && (
                  <span className="text-amber-300"> The high estimate would cross the {num(t.triggerCm)} cm trigger.</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}

      {passes.length === 0 ? (
        <p className={cn("text-[13px] text-slate-400", tp.tiers.length > 0 && "mt-3")}>{tp.statusReason || "Nothing to send out."}</p>
      ) : (
        <ol className={cn("space-y-3", tp.tiers.length > 0 && "mt-4")}>
          {passes.map((pass) => (
            <PassCard key={pass.id} pass={pass} config={config} stormId={stormId} now={now} />
          ))}
        </ol>
      )}

      {tp.ridge.note && (
        <p className="mt-3 border-t border-white/[0.06] pt-3 text-[12.5px] leading-snug text-slate-400">
          <span className="font-medium text-slate-300">City plow ridge:</span> {tp.ridge.note}
          {tp.ridge.cityPlowExpectedAt != null && ` City plow expected around ${fmtDayTime(tp.ridge.cityPlowExpectedAt, tz)}.`}
        </p>
      )}
    </Panel>
  );
}

function PassCard({ pass, config, stormId, now }: { pass: PlannedPass; config: Config; stormId: string | null; now: number }) {
  const tz = config.timezone;
  return (
    <li
      className={cn(
        "rounded-lg border p-3",
        pass.done
          ? "border-emerald-400/20 bg-emerald-400/[0.04]"
          : pass.late
            ? "border-rose-400/30 bg-rose-500/[0.05]"
            : "border-white/[0.07] bg-white/[0.02]",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className="min-w-0 text-[14.5px] font-semibold leading-snug text-white">{pass.label}</h3>
        {pass.done && <Badge cls={tone.green}>Done</Badge>}
      </div>
      <div className="mt-1.5">
        <TierChips tiers={pass.tiers} />
      </div>

      <dl className="mt-3 grid grid-cols-3 gap-2">
        <TimeCell label="Report" t={pass.reportAt} now={now} tz={tz} />
        <TimeCell label="Roll" t={pass.rollAt} now={now} tz={tz} />
        <TimeCell label="Finish" t={pass.finishAt} now={now} tz={tz} />
      </dl>

      <p className="mt-2.5 text-[13px] leading-snug text-slate-300">{pass.reason}</p>
      <p className="mt-1 text-[12px] leading-snug text-slate-500">
        About {cmText(pass.depthAtRollCm)} on the ground at roll{pass.snowStillFalling ? ", snow still falling" : ""}.
        {pass.deadlineAt != null && ` Clear by ${fmtTime(pass.deadlineAt, tz)}.`}
      </p>

      {pass.late && !pass.done && (
        <p className="mt-2 rounded-md border border-rose-400/30 bg-rose-500/10 px-2.5 py-1.5 text-[13px] font-medium text-rose-200">
          Late: finishes {fmtDuration(pass.lateByMin)} after
          {pass.deadlineAt != null ? ` the ${fmtTime(pass.deadlineAt, tz)} deadline.` : " its deadline."}
        </p>
      )}

      {stormId && (
        <ActionForm action={setPassDoneAction} quiet className="mt-3">
          <input type="hidden" name="stormId" value={stormId} />
          <input type="hidden" name="passId" value={pass.id} />
          <input type="hidden" name="done" value={pass.done ? "false" : "true"} />
          <SubmitButton className={cn(tapBtn.secondary, "w-full sm:w-auto")}>
            {pass.done ? <RotateCcw className="h-4 w-4" /> : <Check className="h-4 w-4" />}
            {pass.done ? "Not done yet" : "Mark done"}
          </SubmitButton>
        </ActionForm>
      )}

      <details className="mt-2">
        <summary className="flex min-h-[44px] cursor-pointer items-center text-[13px] font-medium text-slate-300 hover:text-white">
          Units and routes ({pass.units.length})
        </summary>
        {pass.units.length === 0 ? (
          <p className="pb-1 text-[12.5px] text-slate-500">No unit is assigned to this pass.</p>
        ) : (
          <div className="space-y-3 pb-1">
            {pass.units.map((u) => (
              <div key={`${u.unit}:${u.slot}`} className="rounded-md border border-white/[0.06] bg-[#0A0E18] p-2.5">
                <p className="text-[13px] font-semibold text-slate-100">
                  {u.unit}
                  {u.slot !== u.unit && <span className="font-normal text-slate-300"> covering {u.slot}</span>}
                </p>
                <p className="text-[12px] tabular-nums text-slate-400">
                  {fmtTime(u.rollAt, tz)} to {fmtTime(u.finishAt, tz)}, {fmtDuration(u.minutes)}
                </p>
                <ol className="mt-1.5 space-y-1.5">
                  {u.routes.map((r, i) => (
                    <li key={`${r.routeId}:${i}`} className="text-[12.5px] leading-snug text-slate-300">
                      <span className="font-medium text-slate-100">
                        {i + 1}. {r.name}
                      </span>
                      <span className="block tabular-nums text-slate-400">
                        {fmtTime(r.startAt, tz)} to {fmtTime(r.finishAt, tz)}, {count(r.stops, "stop", "stops")}, {fmtDuration(r.minutes)}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        )}
      </details>
    </li>
  );
}
