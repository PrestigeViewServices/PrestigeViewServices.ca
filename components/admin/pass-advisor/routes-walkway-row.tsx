import { Plus } from "lucide-react";
import { saveWalkwayAction } from "@/app/admin/pass-advisor/routes/actions";
import { STAND_INS } from "@/lib/pass-advisor/defaults";
import { walkwayFieldMap, walkwayTiming } from "@/lib/pass-advisor/settings-form";
import { TOWNS } from "@/lib/pass-advisor/types";
import type { Config, WalkwayRoute } from "@/lib/pass-advisor/types";
import { RouteBox, RouteSelect, RowSummary, TimingNote } from "./routes-row";
import { btnQuiet, btnRemove, btnSave } from "./settings-field";
import { ScoutForm, ScoutSubmit } from "./settings-form";
import { stampOf } from "./settings-section";

/**
 * A walkway route on the Routes screen. The same shape as a plow route, with
 * fewer boxes: a town, how many stops, and how long.
 */

/** One box per line on a phone, more per row on a wider screen. */
const formGrid = "grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-4";
const wide = "col-span-2 sm:col-span-1";

function WalkwayBoxes({ prefix, values, config }: { prefix: string; values: Record<string, string>; config: Config }) {
  return (
    <div className={formGrid}>
      <RouteBox id={`${prefix}-name`} name="name" label="Route name" value={values.name ?? ""} placeholder="Named for you when left blank" className="col-span-2" />
      <RouteSelect id={`${prefix}-town`} name="town" label="Town" value={values.town ?? TOWNS[0]} options={TOWNS.map((t) => ({ value: t, label: config.towns[t].name }))} className={wide} />
      <RouteBox id={`${prefix}-stops`} name="stops" label="Stops" value={values.stops ?? ""} mode="numeric" placeholder="0" className={wide} />
      <RouteBox
        id={`${prefix}-pace`}
        name="minPerStop"
        label="Minutes per stop"
        value={values.minPerStop ?? ""}
        mode="decimal"
        unit="min"
        placeholder={`Stand-in: ${STAND_INS.walkwayMinPerStop}`}
        className={wide}
      />
      <RouteBox
        id={`${prefix}-total`}
        name="totalMinutes"
        label="Total minutes"
        value={values.totalMinutes ?? ""}
        mode="decimal"
        unit="min"
        placeholder="Not filled in"
        hint="When filled in, the plan uses it as it is."
        className="col-span-2"
      />
    </div>
  );
}

/** One saved walkway route: tap to open, change, save. */
export function WalkwayCard({ route, config }: { route: WalkwayRoute; config: Config }) {
  const values = walkwayFieldMap(route);
  const timing = walkwayTiming(route);
  const line = `${config.towns[route.town].name}, ${route.stops} ${route.stops === 1 ? "stop" : "stops"}`;
  return (
    <details className="group rounded-lg border border-white/[0.07] bg-white/[0.015]">
      <RowSummary title={route.name} line={line} timing={timing} />
      <div className="border-t border-white/[0.06] p-3 sm:p-4">
        <ScoutForm
          action={saveWalkwayAction}
          stamp={stampOf(Object.entries(values).map(([k, v]) => `${k}=${v}`))}
          footer={
            <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
              <ScoutSubmit className={btnSave}>Save this walkway route</ScoutSubmit>
              <ScoutSubmit intent="remove" className={btnRemove} confirm={`Remove the walkway route "${route.name}"? Its stops and times are removed with it.`}>
                Remove this walkway route
              </ScoutSubmit>
            </div>
          }
        >
          <input type="hidden" name="id" value={route.id} readOnly />
          <div className="space-y-4">
            <TimingNote timing={timing} />
            <WalkwayBoxes prefix={`walkway-${route.id}`} values={values} config={config} />
          </div>
        </ScoutForm>
      </div>
    </details>
  );
}

/** The "Add a walkway route" form. */
export function NewWalkwayCard({ config }: { config: Config }) {
  return (
    <details className="group rounded-lg border border-dashed border-white/[0.12]">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 py-2.5 text-[13.5px] font-medium text-sky-300 [&::-webkit-details-marker]:hidden">
        <Plus className="h-4 w-4 shrink-0" />
        Add a walkway route
      </summary>
      <div className="border-t border-white/[0.06] p-3 sm:p-4">
        <ScoutForm
          action={saveWalkwayAction}
          stamp="new"
          footer={
            <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
              <ScoutSubmit className={btnQuiet}>Add this walkway route</ScoutSubmit>
            </div>
          }
        >
          <input type="hidden" name="id" value="" readOnly />
          <WalkwayBoxes prefix="walkway-new" values={{}} config={config} />
        </ScoutForm>
      </div>
    </details>
  );
}
