/**
 * "What changed since the last plan": the few facts that matter to a
 * dispatcher, and whether the change is big enough to wake someone up for.
 * Pure: no clock, no storage. The caller keeps the previous signature.
 */
import type { Config, PlanChange, PlanSignature, TownId, TownPlan } from "./types";
import { TOWNS } from "./types";
import { MINUTE, fmtDayTime, fmtDuration } from "./time";

/** Depths are shown to one decimal, so a smaller move than this is not a change. */
const CM_STEP = 0.1;

/** The facts that decide whether a new plan is a material change: status, passes still to do, first roll, plan depth. */
export function signatureOf(towns: Record<TownId, TownPlan>, breakdown: boolean): PlanSignature {
  const one = (town: TownPlan) => {
    const toDo = town.passes.filter((p) => !p.done);
    return {
      status: town.status,
      passCount: toDo.length,
      firstRollAt: toDo.length > 0 ? Math.min(...toDo.map((p) => p.rollAt)) : null,
      planCm: town.event ? town.event.planCm : 0,
    };
  };
  return { towns: { petawawa: one(towns.petawawa), pembroke: one(towns.pembroke) }, breakdown };
}

/**
 * Compare the last plan's signature with the new one. Material means: a
 * town's status changed, its number of passes changed, its first roll moved
 * by the configured minutes or more (a first roll appearing or disappearing
 * counts), or the breakdown switch flipped.
 */
export function comparePlans(prev: PlanSignature | null, next: PlanSignature, config: Config): PlanChange {
  if (prev == null) return { material: false, lines: ["First plan."] };
  const tz = config.timezone;
  const lines: string[] = [];
  let material = false;

  if (prev.breakdown !== next.breakdown) {
    material = true;
    lines.push(next.breakdown
      ? "Breakdown plan is now on: a unit is down and the breakdown routes are in use."
      : "Breakdown plan is now off: back to the normal routes.");
  }

  for (const town of TOWNS) {
    const a = prev.towns[town];
    const b = next.towns[town];
    const name = config.towns[town].name;

    if (a.status !== b.status) {
      material = true;
      lines.push(`${name}: status changed from ${words(a.status)} to ${words(b.status)}.`);
    }
    if (a.passCount !== b.passCount) {
      material = true;
      lines.push(`${name}: passes still to do changed from ${a.passCount} to ${b.passCount}.`);
    }
    if (a.firstRollAt == null && b.firstRollAt != null) {
      material = true;
      lines.push(`${name}: there is now a first roll time, ${fmtDayTime(b.firstRollAt, tz)}. There was none before.`);
    } else if (a.firstRollAt != null && b.firstRollAt == null) {
      material = true;
      lines.push(`${name}: the first roll time of ${fmtDayTime(a.firstRollAt, tz)} is gone. Nothing is left to roll.`);
    } else if (a.firstRollAt != null && b.firstRollAt != null && a.firstRollAt !== b.firstRollAt) {
      const movedMin = Math.abs(b.firstRollAt - a.firstRollAt) / MINUTE;
      const big = movedMin >= config.rules.materialStartShiftMin;
      if (big) material = true;
      const way = b.firstRollAt < a.firstRollAt ? "earlier" : "later";
      lines.push(
        `${name}: first roll moved ${fmtDuration(movedMin)} ${way}, from ${fmtDayTime(a.firstRollAt, tz)} to ${fmtDayTime(b.firstRollAt, tz)}`
        + (big ? "." : `. That is under the ${config.rules.materialStartShiftMin} minute alert line.`),
      );
    }
    if (Math.abs(a.planCm - b.planCm) >= CM_STEP) {
      lines.push(`${name}: planned snow changed from ${cm(a.planCm)} cm to ${cm(b.planCm)} cm.`);
    }
  }

  if (lines.length === 0) lines.push("No change from the last plan.");
  return { material, lines: lines.map(onePeriod) };
}

/** A sentence that ends on a time would read "3:00 a.m..": keep one period. */
function onePeriod(text: string): string {
  return text.replace(/([ap]\.m\.)\./g, "$1");
}

function words(status: string): string {
  return status.replace("_", " ");
}

function cm(n: number): string {
  return String(Math.round(n * 10) / 10);
}
