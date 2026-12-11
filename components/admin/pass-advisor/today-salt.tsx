import { Badge, Panel } from "@/components/admin/page-header";
import { count, tone, when } from "@/components/admin/pass-advisor/today-shared";
import { TOWNS } from "@/lib/pass-advisor/types";
import type { Config, Plan } from "@/lib/pass-advisor/types";

const CAUSE: Record<string, string> = {
  freezing_rain: "Freezing rain",
  rain_on_snow: "Rain on new snow",
  refreeze: "Refreeze",
  flash_freeze: "Flash freeze",
};

/**
 * Block 12: ice and salt. Per town: salt or no salt, why, the best time to
 * apply, the slush deadline and how many add-on customers it covers.
 */
export function TodaySalt({ plan, config, now }: { plan: Plan; config: Config; now: number }) {
  const tz = config.timezone;
  return (
    <Panel title="Ice and salt">
      <ul className="space-y-4">
        {TOWNS.map((town) => {
          const salt = plan.towns[town].salt;
          return (
            <li key={town}>
              <div className="flex flex-wrap items-center gap-1.5">
                <h3 className="text-[14px] font-semibold text-white">{config.towns[town].name}</h3>
                <Badge cls={salt.recommended ? tone.amber : tone.slate}>{salt.recommended ? "Salt recommended" : "No salt call"}</Badge>
                {salt.causes.map((cause) => (
                  <Badge key={cause}>{CAUSE[cause] ?? cause.replace(/_/g, " ")}</Badge>
                ))}
              </div>
              {salt.reason && <p className="mt-1 text-[13px] leading-snug text-slate-300">{salt.reason}</p>}
              {(salt.applyAt != null || salt.slushClearBy != null) && (
                <dl className="mt-2 grid grid-cols-2 gap-2">
                  {salt.applyAt != null && (
                    <div>
                      <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">Apply salt</dt>
                      <dd className="text-[15px] font-semibold tabular-nums text-white">{when(salt.applyAt, now, tz)}</dd>
                    </div>
                  )}
                  {salt.slushClearBy != null && (
                    <div>
                      <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">Clear slush by</dt>
                      <dd className="text-[15px] font-semibold tabular-nums text-white">{when(salt.slushClearBy, now, tz)}</dd>
                    </div>
                  )}
                </dl>
              )}
              <p className="mt-1.5 text-[12.5px] text-slate-400">{count(salt.customers, "salt add-on customer", "salt add-on customers")}</p>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
