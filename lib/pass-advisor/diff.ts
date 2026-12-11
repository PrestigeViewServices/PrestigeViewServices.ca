/**
 * "What changed since the last plan": the few facts that matter to a
 * dispatcher, and whether the change is big enough to wake someone up for.
 * Pure: no clock, no storage. The caller keeps the previous signature.
 *
 * Finishing planned work is not a change of plan. Ticking a pass "done" never
 * counts as material: only the engine adding or dropping a pass, a pass that
 * is still to do moving its start, a status change or the breakdown switch do.
 *
 * Time going by is not a change of plan either. A pass whose roll time had
 * already gone by when the new plan was made has started: it is left out of
 * the "first roll moved" check, so an hourly check cannot raise an alert only
 * because a started pass has not been ticked done yet.
 */
import type { Config, PlanChange, PlanSignature, TownId, TownPlan } from "./types";
import { TOWNS } from "./types";
import { MINUTE, fmtDayTime, fmtDuration } from "./time";

/** Depths are shown to one decimal, so a smaller move than this is not a change. */
const CM_STEP = 0.1;

/**
 * A town's signature, from the shared PlanSignature type. A signature saved
 * before passes were listed has no `passes` and is compared the old way, by
 * count and first roll.
 */
type TownSignature = PlanSignature["towns"][TownId];

/** One planned pass as the signature remembers it. */
type PassMark = NonNullable<TownSignature["passes"]>[number];

/**
 * The facts that decide whether a new plan is a material change.
 *  - passCount: every pass in the plan, done or not, so ticking one done does not change it.
 *  - firstRollAt: the earliest roll among passes still to do, or null when none are left.
 *  - passes: each pass's id, roll time and done mark, so start times are only
 *    compared on passes that are still to do in both plans.
 *  - madeAt: when the plan was made, when the caller passes it. It is what
 *    lets the next comparison tell a started pass from one that moved.
 */
export function signatureOf(towns: Record<TownId, TownPlan>, breakdown: boolean, madeAt?: number): PlanSignature {
  const one = (town: TownPlan): TownSignature => {
    const toDo = town.passes.filter((p) => !p.done);
    return {
      status: town.status,
      passCount: town.passes.length,
      firstRollAt: toDo.length > 0 ? Math.min(...toDo.map((p) => p.rollAt)) : null,
      planCm: town.event ? town.event.planCm : 0,
      passes: town.passes.map((p) => ({ id: p.id, rollAt: p.rollAt, done: p.done })),
    };
  };
  const signature: PlanSignature = { towns: { petawawa: one(towns.petawawa), pembroke: one(towns.pembroke) }, breakdown };
  if (typeof madeAt === "number" && Number.isFinite(madeAt)) signature.madeAt = madeAt;
  return signature;
}

/**
 * Compare the last plan's signature with the new one. Material means: a
 * town's status changed, the engine added or dropped a pass, the first roll
 * among passes still to do in both plans moved by the configured minutes or
 * more (a first roll appearing or disappearing counts), or the breakdown
 * switch flipped. A pass marked done is reported but is never material.
 *
 * `now` is when the new plan was made (left out, the new signature's own
 * `madeAt` is used). With it, a pass whose earlier roll time is at or before
 * that moment has started and is left out of the "first roll moved" check.
 * With neither, every pass still to do is compared, as before.
 */
export function comparePlans(prev: PlanSignature | null, next: PlanSignature, config: Config, now?: number): PlanChange {
  if (prev == null) return { material: false, lines: ["First plan."] };
  const lines: string[] = [];
  let material = false;
  const madeAt = isTime(now) ? now : isTime(next.madeAt) ? next.madeAt : null;

  if (prev.breakdown !== next.breakdown) {
    material = true;
    lines.push(next.breakdown
      ? "Breakdown plan is now on: a unit is down and the breakdown routes are in use."
      : "Breakdown plan is now off: back to the normal routes.");
  }

  for (const town of TOWNS) {
    const a: TownSignature = prev.towns[town];
    const b: TownSignature = next.towns[town];
    const name = config.towns[town].name;

    if (a.status !== b.status) {
      material = true;
      lines.push(`${name}: status changed from ${words(a.status)} to ${words(b.status)}.`);
    }
    const passes = a.passes && b.passes
      ? comparePasses(name, a.passes, b.passes, config, madeAt)
      : compareByCount(name, a, b, config);
    if (passes.material) material = true;
    lines.push(...passes.lines);

    if (Math.abs(a.planCm - b.planCm) >= CM_STEP) {
      lines.push(`${name}: planned snow changed from ${cm(a.planCm)} cm to ${cm(b.planCm)} cm.`);
    }
  }

  if (lines.length === 0) lines.push("No change from the last plan.");
  return { material, lines: lines.map(onePeriod) };
}

const isTime = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * Pass by pass: what the engine added or dropped, what was marked done, and
 * whether work still to do moved. `madeAt` is when the new plan was made, or
 * null when that is not known.
 */
function comparePasses(name: string, before: PassMark[], after: PassMark[], config: Config, madeAt: number | null): PlanChange {
  const tz = config.timezone;
  const lines: string[] = [];
  let material = false;
  const was = new Map(before.map((p) => [p.id, p]));
  const now = new Map(after.map((p) => [p.id, p]));

  const added = after.filter((p) => !was.has(p.id));
  const dropped = before.filter((p) => !now.has(p.id));
  if (added.length > 0 || dropped.length > 0) {
    material = true;
    const parts = [
      ...(added.length > 0 ? [`${count(added.length)} added`] : []),
      ...(dropped.length > 0 ? [`${count(dropped.length)} dropped`] : []),
    ];
    lines.push(`${name}: the passes in the plan changed, ${parts.join(" and ")}. There were ${before.length}, now there are ${after.length}.`);
  }

  const newlyDone = after.filter((p) => p.done && was.get(p.id)?.done === false);
  if (newlyDone.length > 0) {
    lines.push(`${name}: ${count(newlyDone.length)} marked done since the last plan. That is not a change of plan.`);
  }
  const reopened = after.filter((p) => !p.done && was.get(p.id)?.done === true);
  if (reopened.length > 0) {
    material = true;
    lines.push(`${name}: ${count(reopened.length)} that had been marked done ${reopened.length === 1 ? "is" : "are"} back on the list to do.`);
  }

  const toDoBefore = before.filter((p) => !p.done);
  const toDoAfter = after.filter((p) => !p.done);
  if (toDoBefore.length === 0 && toDoAfter.length > 0) {
    material = true;
    lines.push(`${name}: there is now a first roll time, ${fmtDayTime(firstRoll(toDoAfter), tz)}. There was none before.`);
  } else if (toDoBefore.length > 0 && toDoAfter.length === 0) {
    const allFinished = toDoBefore.every((p) => now.get(p.id)?.done === true);
    if (!allFinished) {
      material = true;
      lines.push(`${name}: the first roll time of ${fmtDayTime(firstRoll(toDoBefore), tz)} is gone. Nothing is left to roll.`);
    }
  } else {
    // Only passes that are still to do in both plans can be said to have moved, and of those only the ones that had
    // not started: a pass whose roll time had gone by when this plan was made is under way, whatever the clock says.
    const started = (p: PassMark | undefined) => madeAt != null && p != null && p.rollAt <= madeAt;
    const still = toDoAfter.filter((p) => was.get(p.id)?.done === false && !started(was.get(p.id)));
    if (still.length > 0) {
      const moved = rollMoved(name, firstRoll(still.map((p) => was.get(p.id) ?? p)), firstRoll(still), config);
      if (moved.material) material = true;
      lines.push(...moved.lines);
    }
  }
  return { material, lines };
}

/** The old way, for a signature saved before passes were listed: by pass count and first roll only. */
function compareByCount(name: string, a: TownSignature, b: TownSignature, config: Config): PlanChange {
  const tz = config.timezone;
  const lines: string[] = [];
  let material = false;
  if (a.passCount !== b.passCount) {
    material = true;
    lines.push(`${name}: the number of passes changed from ${a.passCount} to ${b.passCount}.`);
  }
  if (a.firstRollAt == null && b.firstRollAt != null) {
    material = true;
    lines.push(`${name}: there is now a first roll time, ${fmtDayTime(b.firstRollAt, tz)}. There was none before.`);
  } else if (a.firstRollAt != null && b.firstRollAt == null) {
    material = true;
    lines.push(`${name}: the first roll time of ${fmtDayTime(a.firstRollAt, tz)} is gone. Nothing is left to roll.`);
  } else if (a.firstRollAt != null && b.firstRollAt != null) {
    const moved = rollMoved(name, a.firstRollAt, b.firstRollAt, config);
    if (moved.material) material = true;
    lines.push(...moved.lines);
  }
  return { material, lines };
}

/** A first roll that moved: always reported, material at the configured minutes or more. */
function rollMoved(name: string, from: number, to: number, config: Config): PlanChange {
  if (from === to) return { material: false, lines: [] };
  const tz = config.timezone;
  const movedMin = Math.abs(to - from) / MINUTE;
  const big = movedMin >= config.rules.materialStartShiftMin;
  const way = to < from ? "earlier" : "later";
  const line =
    `${name}: first roll moved ${fmtDuration(movedMin)} ${way}, from ${fmtDayTime(from, tz)} to ${fmtDayTime(to, tz)}`
    + (big ? "." : `. That is under the ${config.rules.materialStartShiftMin} minute alert line.`);
  return { material: big, lines: [line] };
}

function firstRoll(passes: PassMark[]): number {
  return Math.min(...passes.map((p) => p.rollAt));
}

function count(n: number): string {
  return `${n} ${n === 1 ? "pass" : "passes"}`;
}

function words(status: string): string {
  return status.replace("_", " ");
}

function cm(n: number): string {
  return String(Math.round(n * 10) / 10);
}

/** A sentence that ends on a time would read "3:00 a.m..": keep one period. */
function onePeriod(text: string): string {
  return text.replace(/([ap]\.m\.)\./g, "$1");
}
