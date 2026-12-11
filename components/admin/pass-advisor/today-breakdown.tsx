import { Wrench } from "lucide-react";
import { setUnitDownAction } from "@/app/admin/pass-advisor/actions";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { Badge, Panel } from "@/components/admin/page-header";
import { tapBtn, tone } from "@/components/admin/pass-advisor/today-shared";
import { TOWNS } from "@/lib/pass-advisor/types";
import type { Config, Flag, Plan } from "@/lib/pass-advisor/types";
import { cn } from "@/lib/utils";

/** The flags the engine raises when a unit is down: who covers what, and a slot nobody is left for. */
const BREAKDOWN_CODES = ["UNIT_SHORT", "BREAKDOWN"];

/**
 * Block 10: the breakdown switch. One button per unit. While the plan is on
 * the breakdown route set, a clear banner says who covers what.
 */
export function TodayBreakdown({
  plan,
  config,
  stormId,
  down,
}: {
  plan: Plan;
  config: Config;
  /** The open snow event the switch saves to. Null when there is none. */
  stormId: string | null;
  /** Units the dispatcher has marked down. */
  down: string[];
}) {
  const seen = new Set<string>();
  const cover: Flag[] = [];
  for (const code of BREAKDOWN_CODES) {
    for (const town of TOWNS) {
      for (const flag of plan.towns[town].flags) {
        if (flag.code !== code || seen.has(flag.text)) continue;
        seen.add(flag.text);
        cover.push(flag);
      }
    }
  }

  return (
    <Panel title="Breakdown switch" icon={<Wrench className="h-3.5 w-3.5 text-slate-400" />} subtitle="Tap a unit when it goes down, and again when it is back">
      {plan.breakdown && (
        <div className="mb-3 rounded-lg border border-amber-400/40 bg-amber-400/[0.08] p-3">
          <p className="text-[14px] font-semibold text-amber-100">
            On the breakdown plan{plan.down.length > 0 ? `: ${plan.down.join(", ")} down` : ""}
          </p>
          {cover.length === 0 ? (
            <p className="mt-1 text-[13px] leading-snug text-amber-50">The breakdown routes are in use. See the pass plan for who covers what.</p>
          ) : (
            <ul className="mt-1.5 space-y-1.5">
              {cover.map((flag, i) => (
                <li key={i} className="text-[13px] leading-snug text-amber-50">
                  {flag.text}
                  {flag.why && <span className="block text-[12.5px] text-amber-200/80">{flag.why}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {stormId == null ? (
        <p className="text-[13px] leading-snug text-slate-400">
          The switch turns on once there is a snow event to plan. Fleet: {config.units.map((u) => u.id).join(", ") || "no units set up yet"}.
        </p>
      ) : config.units.length === 0 ? (
        <p className="text-[13px] text-slate-400">No units are set up yet.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-2">
          {config.units.map((unit) => {
            const isDown = down.includes(unit.id);
            return (
              <li key={unit.id} className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-2.5">
                <p className="mb-2 flex items-center justify-between gap-2 text-[13px] font-semibold text-white">
                  {unit.id}
                  <Badge cls={isDown ? tone.red : tone.green}>{isDown ? "Down" : "Running"}</Badge>
                </p>
                <ActionForm
                  action={setUnitDownAction}
                  quiet
                  confirm={isDown ? undefined : `Mark ${unit.id} as down and switch to the breakdown plan?`}
                >
                  <input type="hidden" name="stormId" value={stormId} />
                  <input type="hidden" name="unit" value={unit.id} />
                  <input type="hidden" name="down" value={isDown ? "false" : "true"} />
                  <SubmitButton className={cn(isDown ? tapBtn.secondary : tapBtn.danger, "w-full")}>
                    {isDown ? `${unit.id} is back` : `${unit.id} is down`}
                  </SubmitButton>
                </ActionForm>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
