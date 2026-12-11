import { Minus, Plus } from "lucide-react";
import { setOnCallAction } from "@/app/admin/pass-advisor/actions";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { Badge, Panel } from "@/components/admin/page-header";
import { count, num, tone, when } from "@/components/admin/pass-advisor/today-shared";
import { fmtMoney } from "@/lib/pass-advisor/money";
import { TOWNS } from "@/lib/pass-advisor/types";
import type { Config, OnCallBooking, Plan } from "@/lib/pass-advisor/types";
import { cn } from "@/lib/utils";

const SIZES: { key: OnCallBooking["size"]; label: string }[] = [
  { key: "one_car", label: "1 car" },
  { key: "two_car", label: "2 car" },
  { key: "three_plus", label: "3 car or more" },
  { key: "long_rural", label: "Long or rural" },
];

const stepBtn =
  "grid h-11 w-11 place-items-center rounded-sm border border-white/[0.09] bg-white/[0.02] text-slate-200 transition-colors hover:bg-white/[0.06] hover:text-white";

function range(r: { low: number; high: number }): string {
  return r.low === r.high ? fmtMoney(r.low) : `${fmtMoney(r.low)} to ${fmtMoney(r.high)}`;
}

/**
 * Block 13: on-call work and the money. Room per town, what is booked (plus
 * and minus by driveway size), the advice, the cost lines, what is still
 * missing from the costs, and the verdict. Every figure is the plan's own.
 */
export function TodayOnCallMoney({
  plan,
  config,
  stormId,
  booked,
  now,
}: {
  plan: Plan;
  config: Config;
  /** The open snow event bookings are saved to. Null when there is none. */
  stormId: string | null;
  /** On-call stops booked so far. */
  booked: OnCallBooking[];
  now: number;
}) {
  const tz = config.timezone;
  const money = plan.money;
  const onCall = money.onCall;

  return (
    <Panel title="On-call and money" subtitle={`${count(onCall.booked, "stop", "stops")} booked, room for ${onCall.capacity}`}>
      <div className="grid gap-4 sm:grid-cols-2">
        {TOWNS.map((town) => {
          const capacity = plan.towns[town].onCallCapacity;
          return (
            <div key={town}>
              <div className="flex flex-wrap items-center gap-1.5">
                <h3 className="text-[14px] font-semibold text-white">{config.towns[town].name}</h3>
                <Badge cls={capacity > 0 ? tone.green : tone.slate}>{capacity > 0 ? `Room for ${capacity} more` : "No room"}</Badge>
              </div>
              {stormId == null ? (
                <p className="mt-1 text-[12.5px] text-slate-500">Bookings can be counted once there is a snow event to plan.</p>
              ) : (
                <ul className="mt-1.5 space-y-1.5">
                  {SIZES.map((size) => {
                    const n = booked.filter((b) => b.town === town && b.size === size.key).length;
                    return (
                      <li key={size.key}>
                        <ActionForm action={setOnCallAction} quiet>
                          <input type="hidden" name="stormId" value={stormId} />
                          <input type="hidden" name="town" value={town} />
                          <input type="hidden" name="size" value={size.key} />
                          <div className="flex items-center justify-between gap-2">
                            <span className="min-w-0 text-[13px] text-slate-300">{size.label}</span>
                            <span className="flex shrink-0 items-center gap-1.5">
                              {n > 0 ? (
                                <SubmitButton name="delta" value="-1" className={stepBtn}>
                                  <Minus className="h-4 w-4" />
                                  <span className="sr-only">
                                    One fewer {size.label} stop in {config.towns[town].name}
                                  </span>
                                </SubmitButton>
                              ) : (
                                <span className="h-11 w-11" aria-hidden />
                              )}
                              <span className={cn("w-7 text-center text-[16px] font-semibold tabular-nums", n > 0 ? "text-white" : "text-slate-500")}>{n}</span>
                              <SubmitButton name="delta" value="1" className={stepBtn}>
                                <Plus className="h-4 w-4" />
                                <span className="sr-only">
                                  One more {size.label} stop in {config.towns[town].name}
                                </span>
                              </SubmitButton>
                            </span>
                          </div>
                        </ActionForm>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </div>

      {(onCall.advice || onCall.openBookingAt != null) && (
        <div className="mt-4 border-t border-white/[0.06] pt-3">
          {onCall.advice && <p className="text-[14px] leading-snug text-slate-100">{onCall.advice}</p>}
          {onCall.openBookingAt != null && (
            <p className="mt-1 text-[12.5px] text-slate-400">Open on-call booking: {when(onCall.openBookingAt, now, tz)}</p>
          )}
        </div>
      )}

      <dl className="mt-4 space-y-1.5 border-t border-white/[0.06] pt-3 text-[13px]">
        <Line label="On-call booked" value={range(onCall.bookedRevenueCents)} />
        <Line label="If every free slot sells" value={range(onCall.potentialRevenueCents)} />
        <Line label="Salt add-on revenue" value={fmtMoney(money.saltRevenueCents)} />
        <Line label={`Operators, ${num(money.operatorHours)} h`} value={fmtMoney(money.operatorCostCents)} />
        <Line label="Fuel" value={fmtMoney(money.fuelCostCents)} />
        <Line label="Shovelling crew" value={fmtMoney(money.walkwayCostCents)} />
        <Line label="Salt" value={fmtMoney(money.saltCostCents)} />
        <Line label="Event cost" value={fmtMoney(money.totalCostCents)} strong />
        <Line
          label={`Cost per contract driveway, ${money.contractDriveways} served`}
          value={fmtMoney(money.costPerContractDrivewayCents)}
        />
        <Line label="Booked on-call and salt, less cost" value={fmtMoney(money.netCents)} strong />
      </dl>

      {!money.complete && (
        <div className="mt-3 rounded-lg border border-amber-400/30 bg-amber-400/[0.07] px-3 py-2.5 text-[12.5px] leading-snug text-amber-100">
          <p className="font-semibold">Some costs are not filled in, so the totals above leave them out:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {money.missing.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>
      )}

      {money.verdict && (
        <p
          className={cn(
            "mt-3 rounded-lg border px-3 py-2.5 text-[14px] font-medium leading-snug",
            money.paysForItself ? "border-emerald-400/30 bg-emerald-400/[0.07] text-emerald-100" : "border-white/[0.09] bg-white/[0.03] text-slate-100",
          )}
        >
          {money.verdict}
        </p>
      )}
    </Panel>
  );
}

function Line({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className={cn("min-w-0", strong ? "font-semibold text-slate-100" : "text-slate-400")}>{label}</dt>
      <dd className={cn("shrink-0 tabular-nums", strong ? "font-semibold text-white" : "text-slate-200")}>{value}</dd>
    </div>
  );
}
