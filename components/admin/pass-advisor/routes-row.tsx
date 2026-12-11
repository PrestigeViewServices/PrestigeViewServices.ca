import { ChevronDown, Plus } from "lucide-react";
import { saveRouteAction } from "@/app/admin/pass-advisor/routes/actions";
import { Badge } from "@/components/admin/page-header";
import { hint as hintCls } from "@/components/admin/crm/styles";
import { STAND_INS, routeStops } from "@/lib/pass-advisor/defaults";
import { ROUTE_SET_LABEL, routeFieldMap, routeTiming, slotChoices } from "@/lib/pass-advisor/settings-form";
import type { RouteTiming } from "@/lib/pass-advisor/settings-form";
import { fmtDuration } from "@/lib/pass-advisor/time";
import { TIERS, TOWNS } from "@/lib/pass-advisor/types";
import type { Config, RouteConfig, RouteSet } from "@/lib/pass-advisor/types";
import { cn } from "@/lib/utils";
import { TONE_CALM, TONE_GOOD, TONE_TODO, box, btnQuiet, btnRemove, btnSave, fieldLabel } from "./settings-field";
import { ScoutForm, ScoutSubmit } from "./settings-form";
import { stampOf } from "./settings-section";

/**
 * One route on the Routes screen: a bar that shows the route at a glance
 * (unit, town, stops, the minutes the plan uses) and opens to the boxes that
 * edit it. Drawn on the server; only the form wrapper is client code.
 */

const ROUTE_SETS: RouteSet[] = ["platinum", "gold_platinum", "silver_bronze"];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** From the small breakpoint up the label keeps room for two lines, so the boxes in one row line up when one label wraps. */
const labelCls = cn(fieldLabel, "mb-1 flex items-end sm:min-h-[34px]");

const affix =
  "inline-flex h-11 shrink-0 items-center rounded-r-md border border-l-0 border-white/[0.09] bg-white/[0.03] px-2.5 text-[12.5px] text-slate-400";

/** A labelled text box for a route form. */
export function RouteBox({
  id,
  name,
  label,
  value,
  mode,
  unit,
  hint,
  placeholder,
  className,
}: {
  id: string;
  name: string;
  label: string;
  value: string;
  /** The keyboard a phone shows. Left out for words. */
  mode?: "decimal" | "numeric";
  unit?: string;
  hint?: string;
  placeholder?: string;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <label htmlFor={id} className={labelCls}>
        {label}
      </label>
      <div className="flex items-stretch">
        <input
          id={id}
          name={name}
          type="text"
          inputMode={mode}
          defaultValue={value}
          placeholder={placeholder}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="done"
          aria-describedby={hint ? `${id}-note` : undefined}
          className={cn(box, "flex-1", unit && "rounded-r-none")}
        />
        {unit && <span className={affix}>{unit}</span>}
      </div>
      {hint && (
        <p id={`${id}-note`} className={cn(hintCls, "leading-snug")}>
          {hint}
        </p>
      )}
    </div>
  );
}

/** A labelled pick list for a route form. */
export function RouteSelect({
  id,
  name,
  label,
  value,
  options,
  hint,
  className,
}: {
  id: string;
  name: string;
  label: string;
  value: string;
  options: { value: string; label: string }[];
  hint?: string;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <label htmlFor={id} className={labelCls}>
        {label}
      </label>
      <select id={id} name={name} defaultValue={value} aria-describedby={hint ? `${id}-note` : undefined} className={cn(box, "w-full")}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {hint && (
        <p id={`${id}-note`} className={cn(hintCls, "leading-snug")}>
          {hint}
        </p>
      )}
    </div>
  );
}

/** Where the plan's minutes for a route come from, as a badge. */
export function TimingBadge({ timing }: { timing: RouteTiming }) {
  if (timing.basis === "total") return <Badge cls={TONE_GOOD}>Your total</Badge>;
  if (timing.basis === "worked_out") return <Badge cls={TONE_CALM}>Worked out</Badge>;
  if (timing.basis === "stand_in") return <Badge cls={TONE_TODO}>Stand-in</Badge>;
  return <Badge cls={TONE_TODO}>FILL IN</Badge>;
}

/** The bar a route or walkway route is tapped open from. */
export function RowSummary({ title, line, timing }: { title: string; line: string; timing: RouteTiming }) {
  return (
    <summary className="flex min-h-[56px] cursor-pointer list-none items-center gap-3 px-3 py-2.5 [&::-webkit-details-marker]:hidden">
      <span className="min-w-0 flex-1">
        <span className="block text-[14.5px] font-semibold leading-snug text-white">{title}</span>
        <span className="mt-0.5 block text-[12.5px] leading-snug text-slate-400">{line}</span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1">
        <span className="text-[13.5px] font-semibold tabular-nums text-slate-100">
          {timing.basis === "empty" ? "No time yet" : fmtDuration(timing.minutes)}
        </span>
        <TimingBadge timing={timing} />
      </span>
      <ChevronDown className="h-5 w-5 shrink-0 text-slate-500 transition-transform group-open:rotate-180" />
    </summary>
  );
}

/** "The plan uses 1 h 20 min for this route", and why. */
export function TimingNote({ timing }: { timing: RouteTiming }) {
  return (
    <p className={cn("rounded-md border px-3 py-2 text-[12.5px] leading-snug", timing.basis === "stand_in" || timing.basis === "empty" ? "border-amber-400/25 bg-amber-400/[0.06] text-amber-100" : "border-white/[0.07] bg-white/[0.02] text-slate-300")}>
      {timing.basis === "empty" ? "The plan counts this route as 0 minutes. " : `The plan uses ${fmtDuration(timing.minutes)}, yard to yard. `}
      {timing.note}
    </p>
  );
}

/** A phone shows one box per line, except the four stop counts, two by two. Wider screens fit more per row. */
const formGrid = "grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-4 lg:grid-cols-6";
const wide = "col-span-2 sm:col-span-1";

/** The boxes of the route form, for a saved route or a new one. */
function RouteBoxes({ prefix, values, config, breakdown }: { prefix: string; values: Record<string, string>; config: Config; breakdown: boolean }) {
  const slots = slotChoices(config, breakdown);
  const slotOptions = slots.map((s) => ({ value: s, label: s }));
  const slot = values.slot ?? "";
  // A route whose unit has since left the fleet still shows which unit it had.
  if (slot !== "" && !slots.includes(slot)) slotOptions.unshift({ value: slot, label: `${slot} (not in the fleet)` });
  return (
    <div className={formGrid}>
      <RouteBox id={`${prefix}-name`} name="name" label="Route name" value={values.name ?? ""} placeholder="Named for you when left blank" className="col-span-2 sm:col-span-4 lg:col-span-3" />
      <RouteSelect id={`${prefix}-slot`} name="slot" label={breakdown ? "Breakdown slot" : "Unit"} value={slot} options={slotOptions} className={wide} />
      <RouteSelect id={`${prefix}-town`} name="town" label="Town" value={values.town ?? TOWNS[0]} options={TOWNS.map((t) => ({ value: t, label: config.towns[t].name }))} className={wide} />
      <RouteSelect
        id={`${prefix}-set`}
        name="set"
        label="Route set"
        value={values.set ?? ROUTE_SETS[0]}
        options={ROUTE_SETS.map((s) => ({ value: s, label: ROUTE_SET_LABEL[s] }))}
        className="col-span-2 lg:col-span-1"
      />
      {TIERS.map((tier) => (
        <RouteBox key={tier} id={`${prefix}-stops-${tier}`} name={`stops.${tier}`} label={`${cap(tier)} stops`} value={values[`stops.${tier}`] ?? ""} mode="numeric" placeholder="0" />
      ))}
      <RouteBox id={`${prefix}-km`} name="km" label="Km" value={values.km ?? ""} mode="decimal" unit="km" placeholder="0" className={wide} />
      <RouteBox
        id={`${prefix}-pace`}
        name="minPerDriveway"
        label="Minutes per driveway"
        value={values.minPerDriveway ?? ""}
        mode="decimal"
        unit="min"
        placeholder={`Stand-in: ${STAND_INS.minPerDriveway}`}
        className={wide}
      />
      <RouteBox
        id={`${prefix}-total`}
        name="totalMinutes"
        label="Total route minutes"
        value={values.totalMinutes ?? ""}
        mode="decimal"
        unit="min"
        placeholder="Not filled in"
        hint="Yard to yard. When filled in, the plan uses it as it is."
        className="col-span-2"
      />
    </div>
  );
}

/** One saved route: tap to open, change, save. */
export function RouteCard({ route, config }: { route: RouteConfig; config: Config }) {
  const values = routeFieldMap(route);
  const timing = routeTiming(route, config);
  const stops = routeStops(route);
  const prefix = `route-${route.id}`;
  const line = `${route.slot}, ${config.towns[route.town].name}, ${ROUTE_SET_LABEL[route.set]}, ${stops} ${stops === 1 ? "stop" : "stops"}`;
  return (
    <details className="group rounded-lg border border-white/[0.07] bg-white/[0.015]">
      <RowSummary title={route.name} line={line} timing={timing} />
      <div className="border-t border-white/[0.06] p-3 sm:p-4">
        <ScoutForm
          action={saveRouteAction}
          stamp={stampOf(Object.entries(values).map(([k, v]) => `${k}=${v}`))}
          footer={
            <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
              <ScoutSubmit className={btnSave}>Save this route</ScoutSubmit>
              <ScoutSubmit intent="remove" className={btnRemove} confirm={`Remove the route "${route.name}"? Its stops and times are removed with it.`}>
                Remove this route
              </ScoutSubmit>
            </div>
          }
        >
          <input type="hidden" name="id" value={route.id} readOnly />
          <div className="space-y-4">
            <TimingNote timing={timing} />
            <RouteBoxes prefix={prefix} values={values} config={config} breakdown={route.breakdown} />
          </div>
        </ScoutForm>
      </div>
    </details>
  );
}

/** The "Add a route" form under a route table. */
export function NewRouteCard({ config, breakdown }: { config: Config; breakdown: boolean }) {
  const slots = slotChoices(config, breakdown);
  const prefix = breakdown ? "route-new-breakdown" : "route-new";
  if (slots.length === 0) {
    return <p className="text-[13px] leading-snug text-slate-400">Add a unit under Settings, Fleet before adding a route.</p>;
  }
  return (
    <details className="group rounded-lg border border-dashed border-white/[0.12]">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 py-2.5 text-[13.5px] font-medium text-sky-300 [&::-webkit-details-marker]:hidden">
        <Plus className="h-4 w-4 shrink-0" />
        {breakdown ? "Add a breakdown route" : "Add a route"}
      </summary>
      <div className="border-t border-white/[0.06] p-3 sm:p-4">
        <ScoutForm
          action={saveRouteAction}
          stamp="new"
          footer={
            <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
              <ScoutSubmit className={btnQuiet}>{breakdown ? "Add this breakdown route" : "Add this route"}</ScoutSubmit>
            </div>
          }
        >
          <input type="hidden" name="id" value="" readOnly />
          {breakdown && <input type="hidden" name="breakdown" value="on" readOnly />}
          <RouteBoxes prefix={prefix} values={{ slot: slots[0] }} config={config} breakdown={breakdown} />
        </ScoutForm>
      </div>
    </details>
  );
}
