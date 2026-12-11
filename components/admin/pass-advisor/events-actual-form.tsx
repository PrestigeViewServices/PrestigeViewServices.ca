import { logActualAction } from "@/app/admin/pass-advisor/events/actions";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { hint, input, label, textarea } from "@/components/admin/crm/styles";
import { adminBtn } from "@/components/admin/page-header";
import {
  ACTUAL_FIELDS, ACTUAL_PASS_KINDS, MAX_ACTUAL_PASSES, dollarsValue, localDateTimeValue,
} from "@/lib/pass-advisor/actual-form";
import { SCOUT_NAME } from "@/lib/pass-advisor/brand";
import { fmtDayTime, fmtDuration } from "@/lib/pass-advisor/time";
import { TOWNS } from "@/lib/pass-advisor/types";
import type { ActualLog, Config, PassKind, Plan, TownId } from "@/lib/pass-advisor/types";
import { cn } from "@/lib/utils";
import { townLabel } from "./events-bits";

/** A route the form asks real minutes for, with what Scout planned when that is known. */
export type ActualFormRoute = { id: string; name: string; plannedMinutes: number | null };

// 44 px tall so a thumb can hit it; the dark colour scheme keeps the phone's own date picker readable.
const field = cn(input, "h-11");
const when = cn(input, "h-11 [color-scheme:dark]");
const group = "min-w-0 rounded-lg border border-white/[0.07] p-3";
const legend = "px-1 text-[13px] font-semibold text-slate-100";
const tick = "flex min-h-11 items-center gap-2.5 text-[13.5px] text-slate-200";
const box = "h-5 w-5 shrink-0 accent-blue-500";

/**
 * The "What was actually done" form. One plain form, no client state: it
 * always carries the same eight pass rows, the first few open and the rest
 * behind "More pass rows". A row left untouched is ignored when it is saved.
 *
 * Times are typed as local date and time. Nothing is filled in from Scout's
 * plan except the town and kind boxes: the times and numbers must be what
 * really happened, or the comparison means nothing.
 */
export function EventsActualForm({
  stormId, config, plan, actual, routes,
}: {
  stormId: string;
  config: Config;
  /** Scout's plan for this storm when the page has it, for the reference lines. */
  plan: Plan | null;
  /** The log saved so far, shown again for correcting. */
  actual: ActualLog | null;
  routes: ActualFormRoute[];
}) {
  const tz = config.timezone;
  const planned = plan ? TOWNS.flatMap((t) => plan.towns[t]?.passes ?? []).sort((a, b) => a.rollAt - b.rollAt) : [];
  const saved = actual?.passes ?? [];
  const openRows = Math.min(MAX_ACTUAL_PASSES, Math.max(saved.length + 1, planned.length, 2));
  const rows = Array.from({ length: MAX_ACTUAL_PASSES }, (_, i) => i);

  const passRow = (i: number) => {
    const p = saved[i];
    const ref = planned[i];
    const town: TownId = p?.town ?? ref?.town ?? "petawawa";
    const kind: PassKind | "other" = p?.kind ?? ref?.kind ?? "night";
    const ticked = new Set(p?.units ?? []);
    return (
      <fieldset key={i} className={group}>
        <legend className={legend}>Pass row {i + 1}</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor={ACTUAL_FIELDS.passTown(i)}>Town</label>
            <select id={ACTUAL_FIELDS.passTown(i)} name={ACTUAL_FIELDS.passTown(i)} defaultValue={town} className={field}>
              {TOWNS.map((t) => (
                <option key={t} value={t}>{townLabel(config.towns, t)}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={label} htmlFor={ACTUAL_FIELDS.passKind(i)}>Kind of pass</label>
            <select id={ACTUAL_FIELDS.passKind(i)} name={ACTUAL_FIELDS.passKind(i)} defaultValue={kind} className={field}>
              {ACTUAL_PASS_KINDS.map((k) => (
                <option key={k.value} value={k.value}>{k.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={label} htmlFor={ACTUAL_FIELDS.passRoll(i)}>Wheels rolled</label>
            <input
              id={ACTUAL_FIELDS.passRoll(i)}
              name={ACTUAL_FIELDS.passRoll(i)}
              type="datetime-local"
              defaultValue={localDateTimeValue(p?.rollAt, tz)}
              className={when}
            />
          </div>
          <div>
            <label className={label} htmlFor={ACTUAL_FIELDS.passFinish(i)}>Finished</label>
            <input
              id={ACTUAL_FIELDS.passFinish(i)}
              name={ACTUAL_FIELDS.passFinish(i)}
              type="datetime-local"
              defaultValue={localDateTimeValue(p?.finishAt, tz)}
              className={when}
            />
          </div>
        </div>
        <div className="mt-3">
          <p className={label}>Units that went out</p>
          <div className="flex flex-wrap gap-x-5">
            {config.units.map((u) => (
              <label key={u.id} className={tick}>
                <input type="checkbox" name={ACTUAL_FIELDS.passUnits(i)} value={u.id} defaultChecked={ticked.has(u.id)} className={box} />
                {u.id}
              </label>
            ))}
          </div>
        </div>
        <div className="mt-2">
          <label className={label} htmlFor={ACTUAL_FIELDS.passNote(i)}>Note (optional)</label>
          <input id={ACTUAL_FIELDS.passNote(i)} name={ACTUAL_FIELDS.passNote(i)} defaultValue={p?.note ?? ""} maxLength={2000} className={field} />
        </div>
        {ref && !p && (
          <p className={hint}>
            {SCOUT_NAME} planned: {ref.label}, roll {fmtDayTime(ref.rollAt, tz)}, finish {fmtDayTime(ref.finishAt, tz)}. Type what really happened.
          </p>
        )}
      </fieldset>
    );
  };

  return (
    <ActionForm action={logActualAction} className="space-y-6">
      <input type="hidden" name="stormId" value={stormId} />

      <section className="space-y-3">
        <h3 className="text-[14px] font-semibold text-white">1. Snow measured</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          {TOWNS.map((t) => (
            <div key={t}>
              <label className={label} htmlFor={ACTUAL_FIELDS.measured(t)}>{townLabel(config.towns, t)}, total for the event (cm)</label>
              <input
                id={ACTUAL_FIELDS.measured(t)}
                name={ACTUAL_FIELDS.measured(t)}
                type="number"
                inputMode="decimal"
                min={0}
                step={0.1}
                defaultValue={actual?.measuredCm[t] ?? ""}
                className={field}
              />
            </div>
          ))}
        </div>
        <p className={hint}>Leave a town blank if nobody measured there. If the snow never came, type 0.</p>
      </section>

      <section className="space-y-3">
        <h3 className="text-[14px] font-semibold text-white">2. Passes that ran</h3>
        <p className={hint}>
          One row for each pass, with the date and time the wheels rolled and the date and time it finished. Leave a row untouched if you do not need it.
        </p>
        {rows.slice(0, openRows).map(passRow)}
        {openRows < MAX_ACTUAL_PASSES && (
          <details className="rounded-lg border border-white/[0.07]">
            <summary className="flex min-h-11 cursor-pointer items-center px-3 text-[13px] font-medium text-sky-300">
              More pass rows ({MAX_ACTUAL_PASSES - openRows} more)
            </summary>
            <div className="space-y-3 p-3 pt-0">{rows.slice(openRows).map(passRow)}</div>
          </details>
        )}
      </section>

      <section className="space-y-3">
        <h3 className="text-[14px] font-semibold text-white">3. Real minutes for each route</h3>
        {routes.length === 0 ? (
          <p className="text-[13px] text-slate-400">No routes were in this plan, and the route table has no stops yet. Fill in Routes to time them next event.</p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              {routes.map((r) => (
                <div key={r.id}>
                  <label className={label} htmlFor={ACTUAL_FIELDS.routeMinutes(r.id)}>{r.name}</label>
                  <input
                    id={ACTUAL_FIELDS.routeMinutes(r.id)}
                    name={ACTUAL_FIELDS.routeMinutes(r.id)}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    step={1}
                    defaultValue={actual?.routeMinutes[r.id] ?? ""}
                    placeholder="minutes"
                    className={field}
                  />
                  {r.plannedMinutes != null && <p className={hint}>{SCOUT_NAME} planned {fmtDuration(r.plannedMinutes)} ({r.plannedMinutes} minutes).</p>}
                </div>
              ))}
            </div>
            <p className={hint}>
              Minutes for one full run of the route, yard to yard. Leave blank if it was not timed. These real times are what teach {SCOUT_NAME} the minutes per driveway.
            </p>
          </>
        )}
      </section>

      <section className="space-y-3">
        <h3 className="text-[14px] font-semibold text-white">4. When Gold and Platinum were clear</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          {TOWNS.map((t) => (
            <div key={t}>
              <label className={label} htmlFor={ACTUAL_FIELDS.clear(t)}>Last Gold or Platinum driveway cleared, {townLabel(config.towns, t)}</label>
              <input
                id={ACTUAL_FIELDS.clear(t)}
                name={ACTUAL_FIELDS.clear(t)}
                type="datetime-local"
                defaultValue={localDateTimeValue(actual?.goldPlatinumClearAt[t], tz)}
                className={when}
              />
            </div>
          ))}
        </div>
        <p className={hint}>This is what the scorecard checks against the morning deadline. Leave blank if that town had no night pass.</p>
      </section>

      <section className="space-y-3">
        <h3 className="text-[14px] font-semibold text-white">5. Trouble and money</h3>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Count name={ACTUAL_FIELDS.missedStops} text="Missed stops" value={actual?.missedStops} />
          <Count name={ACTUAL_FIELDS.complaints} text="Complaints" value={actual?.complaints} />
          <Count name={ACTUAL_FIELDS.damage} text="Damage reports" value={actual?.damage} />
          <Count name={ACTUAL_FIELDS.saltApplications} text="Salt applications" value={actual?.saltApplications} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor={ACTUAL_FIELDS.onCallRevenue}>On-call revenue ($)</label>
            <input id={ACTUAL_FIELDS.onCallRevenue} name={ACTUAL_FIELDS.onCallRevenue} inputMode="decimal" defaultValue={dollarsValue(actual?.onCallRevenueCents)} placeholder="0.00" className={field} />
          </div>
          <div>
            <label className={label} htmlFor={ACTUAL_FIELDS.saltRevenue}>Salt revenue ($)</label>
            <input id={ACTUAL_FIELDS.saltRevenue} name={ACTUAL_FIELDS.saltRevenue} inputMode="decimal" defaultValue={dollarsValue(actual?.saltRevenueCents)} placeholder="0.00" className={field} />
          </div>
        </div>
        <p className={hint}>Blank counts as none. Dollars are typed as dollars, for example 240 or 240.50.</p>
        <div>
          <label className={label} htmlFor={ACTUAL_FIELDS.notes}>Notes (optional)</label>
          <textarea id={ACTUAL_FIELDS.notes} name={ACTUAL_FIELDS.notes} rows={3} maxLength={2000} defaultValue={actual?.notes ?? ""} className={textarea} />
          <p className={hint}>Keep customer names and addresses out of the notes.</p>
        </div>
      </section>

      <SubmitButton className={cn(adminBtn.primary, "h-11 px-5 text-[14px]")}>{actual ? "Save changes to the log" : "Save what was done"}</SubmitButton>
    </ActionForm>
  );
}

function Count({ name, text, value }: { name: string; text: string; value: number | undefined }) {
  return (
    <div>
      <label className={label} htmlFor={name}>{text}</label>
      <input id={name} name={name} type="number" inputMode="numeric" min={0} step={1} defaultValue={value ? value : ""} className={field} />
    </div>
  );
}
