import { Trash2 } from "lucide-react";
import { addMeasurementAction, removeMeasurementAction } from "@/app/admin/pass-advisor/actions";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { btnGhost, hint, input, label } from "@/components/admin/crm/styles";
import { Panel } from "@/components/admin/page-header";
import { cmText, tapBtn } from "@/components/admin/pass-advisor/today-shared";
import { fmtDayTime } from "@/lib/pass-advisor/time";
import { TOWNS } from "@/lib/pass-advisor/types";
import type { Config, Measurement, TownId } from "@/lib/pass-advisor/types";
import { cn } from "@/lib/utils";

/** How many past measurements the list shows. The rest stay in the database. */
const SHOWN = 5;

const field = cn(input, "h-11 text-[16px]");

/**
 * Block 11: "Measured at the yard". A tiny form (town, centimetres, an
 * optional time and note) and the last few measurements, each removable.
 */
export function TodayMeasured({
  measurements,
  config,
  defaultTown,
}: {
  /** Newest first. */
  measurements: (Measurement & { id: string; by: string | null })[];
  config: Config;
  /** The town the form starts on: the one with snow on the way. */
  defaultTown: TownId;
}) {
  const tz = config.timezone;
  const shown = measurements.slice(0, SHOWN);
  return (
    <Panel title="Measured at the yard" subtitle="Measured always beats forecast.">
      <ActionForm action={addMeasurementAction} resetOnOk>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="measure-town" className={label}>
              Town
            </label>
            <select id="measure-town" name="town" defaultValue={defaultTown} className={field}>
              {TOWNS.map((town) => (
                <option key={town} value={town}>
                  {config.towns[town].name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="measure-cm" className={label}>
              Total snow since it started, cm
            </label>
            <input
              id="measure-cm"
              name="cm"
              type="number"
              inputMode="decimal"
              min={0}
              step="0.1"
              required
              placeholder="0.0"
              className={field}
            />
          </div>
          <div>
            <label htmlFor="measure-time" className={label}>
              Time (optional)
            </label>
            <input id="measure-time" name="time" type="time" className={field} />
          </div>
          <div>
            <label htmlFor="measure-note" className={label}>
              Note (optional)
            </label>
            <input id="measure-note" name="note" maxLength={200} className={field} />
          </div>
        </div>
        <p className={hint}>Measure the full depth at the yard on an uncleared spot. Not the depth since the last pass.</p>
        <p className={hint}>Leave the time empty to use right now. Saving it plans again from the measured depth.</p>
        <SubmitButton className={cn(tapBtn.primary, "mt-3 w-full sm:w-auto")}>Save measurement</SubmitButton>
      </ActionForm>

      <div className="mt-4 border-t border-white/[0.06] pt-3">
        {shown.length === 0 ? (
          <p className="text-[13px] text-slate-500">No recent measurements.</p>
        ) : (
          <ul className="space-y-1">
            {shown.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-2">
                <p className="min-w-0 text-[13px] leading-snug text-slate-300">
                  <span className="font-semibold tabular-nums text-white">{cmText(m.cm)}</span> {config.towns[m.town].name},{" "}
                  {fmtDayTime(m.at, tz)}
                  {(m.note || m.by) && (
                    <span className="block text-[12px] text-slate-500">{[m.note, m.by ? `by ${m.by}` : ""].filter(Boolean).join(", ")}</span>
                  )}
                </p>
                <ActionForm action={removeMeasurementAction} quiet confirm="Remove this measurement? The plan is worked out again without it." className="shrink-0">
                  <input type="hidden" name="id" value={m.id} />
                  <SubmitButton className={cn(btnGhost, "h-11 px-3")}>
                    <Trash2 className="h-4 w-4" />
                    Remove
                  </SubmitButton>
                </ActionForm>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}
