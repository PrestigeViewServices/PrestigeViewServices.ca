/**
 * Scout's rules engine: turns the weather outlook, the fleet and the route
 * table into a plan a dispatcher can act on.
 *
 * Pure and deterministic. The only clock is `input.now`, there is no random
 * number, no network and no storage. Every threshold, time and price is read
 * from the Config that is handed in. Read it top to bottom:
 *
 *   1. who drives what (assignFleet)
 *   2. per town: pick the event, call the tiers, build the passes unit by unit
 *   3. salt, ridge, walkways, flags
 *   4. crew shifts, on-call capacity, money, signature (buildPlan)
 */
import type {
  Config, CrewPlan, Flag, Level, OnCallBooking, PassKind, Phase, Plan, PlanInput, PlannedPass, RouteConfig, RouteRun,
  RouteSet, SaltCall, ShiftPlan, SnowEvent, Status, Tier, TierCall, TownId, TownOutlook, TownPlan, UnitConfig,
  UnitRun, WalkwayRun,
} from "./types";
import { TIERS, TOWNS } from "./types";
import { STAND_INS, depthLimitCm, listAssumptions, routeMinutes, routeStops, shiftLimitHours, walkwayMinutes } from "./defaults";
import { HOUR, MINUTE, ceilTo, floorTo, fmtDayTime, fmtDuration, fmtTime, nextLocal, prevLocal } from "./time";
import { eventMoney } from "./money";
import { signatureOf } from "./diff";

// ---------------------------------------------------------------------------
// The few numbers the written rules state that are not in Config yet.
// They are listed here so the lead can move them into Config.
// ---------------------------------------------------------------------------

/** Evening snow (from about 5 p.m. on): a trigger reached this many hours or less before a morning deadline waits for that morning's pass instead of rolling at once. */
const NIGHT_CASE_MAX_HOURS = 14;
/** Platinum gets its own return pass only when Pass 2 is more than this many hours after Pass 1 finishes. */
const PLATINUM_RETURN_MIN_GAP_HOURS = 3;
/** With no wind drop time in the forecast, the drift touch-up is pencilled in this many hours after the last pass. */
const DRIFT_PLACEHOLDER_HOURS = 3;
/** Salt goes down this many hours before a refreeze or flash freeze. */
const SALT_BEFORE_FREEZE_HOURS = 1;

// Formatting and safety, not rules.
/** Roll times are rounded down, finishes up, to this many minutes. */
const ROUND_MIN = 5;
/** A stop for the storm loop in case a config makes passes take no time at all. */
const MAX_STORM_PASSES = 60;
/** Confidence score when sources are in and none of them shows snow. */
const SCORE_SOURCES_SHOW_NOTHING = 100;
/** Slack for comparing sums of decimals. */
const EPS = 1e-9;

/** Which tiers ride on which route set. This is the shape of the route table, not a threshold. */
const SET_TIERS: Record<RouteSet, Tier[]> = {
  platinum: ["platinum"],
  gold_platinum: ["platinum", "gold"],
  silver_bronze: ["silver", "bronze"],
};

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const round1 = (n: number): number => Math.round(n * 10) / 10;
const cm = (n: number): string => `${round1(Math.max(0, n))} cm`;
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));
const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** A sentence that ends on a time would read "3:00 a.m..": keep one period. */
const onePeriod = (text: string): string => text.replace(/([ap]\.m\.)\./g, "$1");

/** "Gold", "Gold and Silver", "Gold, Silver and Bronze". */
function listWords(words: string[]): string {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

function byUnitId(a: UnitConfig, b: UnitConfig): number {
  return a.id.localeCompare(b.id, "en", { numeric: true });
}

/** Tiers sold in a town, most important first. */
function tiersSoldIn(config: Config, town: TownId): Tier[] {
  return TIERS.filter((t) => config.tiers[t].towns.includes(town)).sort((a, b) => config.tiers[a].priority - config.tiers[b].priority);
}

/** "Gold + Platinum" in Petawawa, "Gold" in Pembroke where no Platinum is sold. */
function setLabel(config: Config, town: TownId, set: RouteSet): string {
  if (set === "platinum") return "Platinum";
  if (set === "silver_bronze") return "Silver + Bronze";
  return config.tiers.platinum.towns.includes(town) ? "Gold + Platinum" : "Gold";
}

// ---------------------------------------------------------------------------
// 1. Fleet: who drives which route slot
// ---------------------------------------------------------------------------

/** One tractor covering one route slot in one town. On a normal night the slot is the tractor's own id. */
type Job = {
  unit: UnitConfig;
  slot: string;
  town: TownId;
  routes: Partial<Record<RouteSet, RouteConfig>>;
};

type Fleet = {
  breakdown: boolean;
  jobs: Record<TownId, Job[]>;
  /** Breakdown slots that had no tractor left, and the tractor that takes them on top of its own (null when none is working). */
  short: { town: TownId; slot: string; unit: string | null }[];
};

function routesForSlot(config: Config, town: TownId, slot: string, breakdown: boolean): Job["routes"] {
  const routes: Job["routes"] = {};
  for (const r of config.routes) {
    if (r.town === town && r.slot === slot && r.breakdown === breakdown && !routes[r.set]) routes[r.set] = r;
  }
  return routes;
}

/** Every route minute a job carries, used to find the tractor with the least on its plate. */
function jobLoadMinutes(job: Job, config: Config): number {
  return Object.values(job.routes).reduce((sum, r) => sum + (r ? routeMinutes(r, config) : 0), 0);
}

/**
 * Normal night: every tractor runs its own routes in its home town.
 * Breakdown (any unit down): the breakdown route set, slot by slot.
 *  - A town with none of its own tractors working borrows the lowest-numbered working tractor first.
 *  - Then each town's slots go to its own working tractors in id order.
 *  - A slot still open takes any spare tractor, and failing that is added to
 *    the tractor with the least route time, which is flagged as UNIT_SHORT.
 */
function assignFleet(config: Config, down: string[]): Fleet {
  const downSet = new Set(down);
  const working = config.units.filter((u) => !downSet.has(u.id)).sort(byUnitId);
  const jobs: Record<TownId, Job[]> = { petawawa: [], pembroke: [] };

  if (down.length === 0) {
    for (const unit of working) jobs[unit.town].push({ unit, slot: unit.id, town: unit.town, routes: routesForSlot(config, unit.town, unit.id, false) });
    return { breakdown: false, jobs, short: [] };
  }

  const slotsOf = (town: TownId): string[] =>
    [...new Set(config.routes.filter((r) => r.breakdown && r.town === town).map((r) => r.slot))].sort();
  const free = [...working];
  const take = (pick: (u: UnitConfig) => boolean): UnitConfig | null => {
    const i = free.findIndex(pick);
    return i < 0 ? null : free.splice(i, 1)[0];
  };
  const open: { town: TownId; slot: string }[] = [];
  const give = (town: TownId, slot: string, unit: UnitConfig | null): void => {
    if (unit) jobs[town].push({ unit, slot, town, routes: routesForSlot(config, town, slot, true) });
    else open.push({ town, slot });
  };

  const hasOwnTractor = (town: TownId): boolean => working.some((u) => u.town === town);
  for (const town of TOWNS) {
    if (!hasOwnTractor(town)) for (const slot of slotsOf(town)) give(town, slot, take(() => true));
  }
  for (const town of TOWNS) {
    if (hasOwnTractor(town)) for (const slot of slotsOf(town)) give(town, slot, take((u) => u.town === town));
  }

  const short: Fleet["short"] = [];
  for (const { town, slot } of open) {
    const spare = take(() => true);
    if (spare) {
      jobs[town].push({ unit: spare, slot, town, routes: routesForSlot(config, town, slot, true) });
      continue;
    }
    // Nobody is spare: the tractor with the least route time takes this slot as well.
    const load = (u: UnitConfig): number =>
      TOWNS.reduce((sum, t) => sum + jobs[t].filter((j) => j.unit.id === u.id).reduce((s, j) => s + jobLoadMinutes(j, config), 0), 0);
    const lightest = [...working].sort((a, b) => load(a) - load(b) || byUnitId(a, b))[0] ?? null;
    if (lightest) jobs[town].push({ unit: lightest, slot, town, routes: routesForSlot(config, town, slot, true) });
    short.push({ town, slot, unit: lightest ? lightest.id : null });
  }
  for (const town of TOWNS) jobs[town].sort((a, b) => a.slot.localeCompare(b.slot, "en", { numeric: true }));
  return { breakdown: true, jobs, short };
}

// ---------------------------------------------------------------------------
// The calendar: when each tractor is busy, so no tractor is ever in two places
// ---------------------------------------------------------------------------

type Busy = { from: number; to: number };
type Calendar = Map<string, Busy[]>;
/**
 * Where a pass's runs are booked and the earliest moment they may start: the
 * shared calendar from `now` for a pass still to come, a blank calendar for a
 * pass already done. A pass that has started is `pinned`: its floor is the
 * roll time it was first planned for, and it rolls then, not at `now`.
 */
type Clock = { cal: Calendar; floor: number; pinned: boolean };

function book(cal: Calendar, unit: string, from: number, to: number): void {
  // A run of no length (a route not set up yet) is still booked, so nothing is planned across it.
  if (to < from) return;
  const list = cal.get(unit) ?? [];
  list.push({ from, to });
  list.sort((a, b) => a.from - b.from);
  cal.set(unit, list);
}

/** Take one booking back off the calendar: a pass that was pencilled in and turned out not to be needed. */
function unbook(cal: Calendar, unit: string, from: number, to: number): void {
  const list = cal.get(unit) ?? [];
  const i = list.findIndex((b) => b.from === from && b.to === to);
  if (i >= 0) list.splice(i, 1);
}

function cloneCalendar(cal: Calendar): Calendar {
  return new Map([...cal].map(([unit, list]) => [unit, list.map((b) => ({ ...b }))]));
}

/** When the tractor is done with everything booked so far (0 when nothing is). */
function lastBusyEnd(cal: Calendar, unit: string): number {
  return (cal.get(unit) ?? []).reduce((latest, b) => Math.max(latest, b.to), 0);
}

/** The first start at or after `notBefore` whose run does not touch anything already booked for the tractor. */
function earliestStart(cal: Calendar, unit: string, notBefore: number, spanOf: (start: number) => Busy): number {
  const booked = cal.get(unit) ?? [];
  let start = notBefore;
  for (;;) {
    const span = spanOf(start);
    const clash = booked.find((b) => span.from < b.to && span.to > b.from);
    if (!clash) return start;
    start = clash.to;
  }
}

/** The latest start that finishes by `finishBy` without touching anything already booked. It may be before now: the caller decides. */
function latestStart(cal: Calendar, unit: string, finishBy: number, minutes: number): number {
  const booked = cal.get(unit) ?? [];
  let end = floorTo(finishBy, ROUND_MIN);
  for (;;) {
    const start = floorTo(end - minutes * MINUTE, ROUND_MIN);
    const finish = ceilTo(start + minutes * MINUTE, ROUND_MIN);
    const clash = booked.find((b) => start < b.to && finish > b.from);
    if (!clash) return start;
    end = floorTo(clash.from, ROUND_MIN);
  }
}

// ---------------------------------------------------------------------------
// The snow curve: how much is down at any moment, on the plan basis
// ---------------------------------------------------------------------------

type SnowCurve = {
  /** Snow down since the event began, cm. */
  totalAt(t: number): number;
  /** Snow that falls between two moments, cm. */
  between(from: number, to: number): number;
  /** The moment the event total reaches a depth. Null when it never does. */
  whenTotalReaches(depthCm: number): number | null;
  /** The moment this much new snow has fallen since `since`. Null when it never does. */
  whenNewSnowReaches(since: number, depthCm: number): number | null;
};

/**
 * Reads `event.hourly` as snow falling evenly through each hour. The curve is
 * shifted so that it says exactly `event.fallenCm` at `now`: a measured depth
 * always beats the forecast for what is already on the ground.
 */
function snowCurve(event: SnowEvent, now: number): SnowCurve {
  const hours = [...event.hourly].sort((a, b) => a.t - b.t);
  const raw = (t: number): number => hours.reduce((sum, h) => sum + h.cm * clamp01((t - h.t) / HOUR), 0);
  const whenRawReaches = (target: number): number | null => {
    let sum = 0;
    for (const h of hours) {
      if (h.cm > 0 && sum + h.cm + EPS >= target) return h.t + clamp01((target - sum) / h.cm) * HOUR;
      sum += h.cm;
    }
    return null;
  };
  const shift = event.fallenCm - raw(now);
  return {
    totalAt: (t) => Math.max(0, raw(t) + shift),
    between: (from, to) => Math.max(0, raw(to) - raw(from)),
    whenTotalReaches: (depthCm) => (depthCm - shift <= EPS ? Math.min(event.startAt, now) : whenRawReaches(depthCm - shift)),
    whenNewSnowReaches: (since, depthCm) => (depthCm <= 0 ? null : whenRawReaches(raw(since) + depthCm)),
  };
}

// ---------------------------------------------------------------------------
// 2. Tier calls
// ---------------------------------------------------------------------------

type TierVerdict = { tier: Tier; triggerCm: number; serviced: boolean; highCrossesOnly: boolean };

function tierVerdicts(config: Config, town: TownId, event: SnowEvent | null): TierVerdict[] {
  return tiersSoldIn(config, town).map((tier) => {
    const triggerCm = config.tiers[tier].triggerCm;
    const serviced = event != null && event.planCm + EPS >= triggerCm;
    const highCrossesOnly = event != null && !serviced && event.totalCm.high + EPS >= triggerCm;
    return { tier, triggerCm, serviced, highCrossesOnly };
  });
}

function tierCalls(verdicts: TierVerdict[], event: SnowEvent | null, passes: PlannedPass[]): TierCall[] {
  return verdicts.map((v) => {
    const count = passes.filter((p) => p.tiers.includes(v.tier)).length;
    let reason: string;
    if (!event) reason = `No snow event in the forecast: the ${cm(v.triggerCm)} trigger is not in play.`;
    else if (v.serviced) reason = `${cm(event.planCm)} likely, at or over the ${cm(v.triggerCm)} trigger: serviced, ${plural(count, "pass", "passes")}.`;
    else if (v.highCrossesOnly) reason = `${cm(event.planCm)} likely, under the ${cm(v.triggerCm)} trigger, but the high estimate of ${cm(event.totalCm.high)} would cross it: not serviced on this plan.`;
    else reason = `${cm(event.planCm)} likely and ${cm(event.totalCm.high)} at the high end, both under the ${cm(v.triggerCm)} trigger: not serviced.`;
    return { tier: v.tier, serviced: v.serviced, passes: v.serviced ? count : 0, triggerCm: v.triggerCm, reason, highCrossesOnly: v.highCrossesOnly };
  });
}

// ---------------------------------------------------------------------------
// 3. Passes: everything one event needs to be planned
// ---------------------------------------------------------------------------

type EventCtx = {
  now: number;
  config: Config;
  tz: string;
  town: TownId;
  event: SnowEvent;
  /** Tiers whose trigger the plan depth reaches, most important first. */
  serviced: Tier[];
  /** Route sets this event runs, most important first. A light event runs only the Platinum routes. */
  sets: RouteSet[];
  /** Heavy or long: paced storm passes and a cleanup. */
  storm: boolean;
  jobs: Job[];
  curve: SnowCurve;
  live: Clock;
  done: Set<string>;
  /** Passes that have started, with the roll time each was first planned for. */
  pinned: Map<string, number>;
  /** On-call stops each tractor takes on the pass after the snow. */
  onCallByUnit: Map<string, number>;
  flags: Flag[];
  cityPlowAt: number;
  /** When slush has to be gone: the freeze after a changeover or rain on snow. Null when there is no slush to worry about. */
  slushFreezeAt: number | null;
  /** Set when the last Gold + Platinum leg could not wait for the city plows, with the reason. */
  ridgeForcedBy: string | null;
  /** The latest morning Gold + Platinum will not be clear for, if any. */
  missedMorningAt: number | null;
  /** The "clear by" times a rule has already answered for: with a pass, a reason or a flag. */
  morningsSpokenFor: Set<number>;
};

type Leg = { route: RouteConfig; extraStops: number; notBefore: number };

const passId = (ctx: EventCtx, kind: PassKind, seq: number): string => `${ctx.event.id}:${kind}:${seq}`;

/**
 * A pass still to come is planned on the shared calendar from now. A pass that
 * has started keeps the roll time it was first planned for and still holds its
 * tractors. A pass already done is worked out on a blank calendar, so it blocks
 * nothing, at its pinned roll time when the storm record has one.
 */
function clockFor(ctx: EventCtx, id: string): Clock {
  const pinnedRollAt = ctx.pinned.get(id);
  if (ctx.done.has(id)) return { cal: new Map(), floor: pinnedRollAt ?? 0, pinned: pinnedRollAt != null };
  if (pinnedRollAt != null) return { cal: ctx.live.cal, floor: pinnedRollAt, pinned: true };
  return ctx.live;
}

function tiersOfSets(ctx: EventCtx, sets: RouteSet[]): Tier[] {
  return ctx.serviced.filter((t) => sets.some((s) => SET_TIERS[s].includes(t)));
}

function lowestTrigger(ctx: EventCtx, tiers: Tier[]): { tier: Tier; cm: number } {
  let best = tiers[0];
  for (const t of tiers) if (ctx.config.tiers[t].triggerCm < ctx.config.tiers[best].triggerCm) best = t;
  return { tier: best, cm: ctx.config.tiers[best].triggerCm };
}

/** The legs a job runs for these route sets, in the order given. A slot with no route for a set skips it. */
function legsOf(job: Job, sets: RouteSet[]): Leg[] {
  const legs: Leg[] = [];
  for (const set of sets) {
    const route = job.routes[set];
    if (route) legs.push({ route, extraStops: 0, notBefore: 0 });
  }
  return legs;
}

function legMinutes(ctx: EventCtx, legs: Leg[]): number {
  return legs.reduce((sum, leg) => sum + routeMinutes(leg.route, ctx.config, leg.extraStops), 0);
}

/** One tractor's run from a start time: its legs one after another, a leg waiting when it has a "not before". */
function buildRun(ctx: EventCtx, job: Job, legs: Leg[], start: number): UnitRun {
  const routes: RouteRun[] = [];
  let cursor = start;
  for (const leg of legs) {
    const minutes = routeMinutes(leg.route, ctx.config, leg.extraStops);
    const startAt = Math.max(cursor, leg.notBefore);
    const finishAt = startAt + minutes * MINUTE;
    routes.push({ routeId: leg.route.id, name: leg.route.name, set: leg.route.set, startAt, finishAt, minutes, stops: routeStops(leg.route) + leg.extraStops });
    cursor = finishAt;
  }
  const rollAt = routes.length > 0 ? routes[0].startAt : start;
  return {
    unit: job.unit.id, slot: job.slot, town: job.town, rollAt,
    finishAt: Math.max(rollAt, ceilTo(cursor, ROUND_MIN)),
    minutes: routes.reduce((sum, r) => sum + r.minutes, 0),
    routes,
  };
}

/** Where a forward run wants to start: the time asked for, not before the clock's floor. A pinned pass starts at its pinned roll. */
function wantedStart(clock: Clock, notBefore: number): number {
  return clock.pinned ? clock.floor : Math.max(floorTo(notBefore, ROUND_MIN), clock.floor);
}

/** Where a run would land going forward from `notBefore`, without booking it. */
function fitForward(ctx: EventCtx, clock: Clock, job: Job, legs: Leg[], notBefore: number): UnitRun {
  const start = earliestStart(clock.cal, job.unit.id, wantedStart(clock, notBefore), (s) => {
    const run = buildRun(ctx, job, legs, s);
    return { from: run.rollAt, to: run.finishAt };
  });
  return buildRun(ctx, job, legs, start);
}

function placeForward(ctx: EventCtx, clock: Clock, job: Job, legs: Leg[], notBefore: number): UnitRun {
  const run = fitForward(ctx, clock, job, legs, notBefore);
  book(clock.cal, run.unit, run.rollAt, run.finishAt);
  return run;
}

/**
 * Working backwards: the latest start that finishes by `finishBy`. When that
 * start is before the clock's floor (now, or the pinned roll of a pass that
 * has started) the run starts at the floor instead. `idealRollAt` is the
 * backward answer before that correction.
 */
function placeBackward(ctx: EventCtx, clock: Clock, job: Job, legs: Leg[], finishBy: number): { run: UnitRun; idealRollAt: number } {
  const idealRollAt = latestStart(clock.cal, job.unit.id, finishBy, legMinutes(ctx, legs));
  if (idealRollAt < clock.floor) return { run: placeForward(ctx, clock, job, legs, clock.floor), idealRollAt };
  const run = buildRun(ctx, job, legs, idealRollAt);
  book(clock.cal, run.unit, run.rollAt, run.finishAt);
  return { run, idealRollAt };
}

/** The first moment every tractor can start a pass together without running into something already booked. */
function commonStart(ctx: EventCtx, clock: Clock, sets: RouteSet[], notBefore: number): number {
  let start = wantedStart(clock, notBefore);
  for (;;) {
    let next = start;
    const seen = new Set<string>();
    for (const job of ctx.jobs) {
      const legs = legsOf(job, sets);
      if (legs.length === 0 || seen.has(job.unit.id)) continue;
      seen.add(job.unit.id);
      next = Math.max(next, earliestStart(clock.cal, job.unit.id, start, (s) => {
        const run = buildRun(ctx, job, legs, s);
        return { from: run.rollAt, to: run.finishAt };
      }));
    }
    if (next === start) return start;
    start = next;
  }
}

type PassDraft = {
  kind: PassKind;
  seq: number;
  /** What the pass is, without its number: "Gold + Platinum night pass". */
  title: string;
  reason: string;
  tiers: Tier[];
  units: UnitRun[];
  /** Used for the pass times when no tractor has a run in it. */
  wantRollAt: number;
  deadlineAt?: number | null;
  /** When the work the deadline is about is finished, if that is not the end of the whole pass. */
  deadlineWorkDoneAt?: number;
};

function makePass(ctx: EventCtx, d: PassDraft): PlannedPass {
  const id = passId(ctx, d.kind, d.seq);
  const clock = clockFor(ctx, id);
  // With no tractor to run it (every unit down) the pass still shows when it should roll.
  const firstRollAt = d.units.length > 0 ? Math.min(...d.units.map((u) => u.rollAt)) : wantedStart(clock, d.wantRollAt);
  // A pass that has started keeps the roll time it was first planned for.
  const rollAt = clock.pinned ? clock.floor : firstRollAt;
  const finishAt = d.units.length > 0 ? Math.max(...d.units.map((u) => u.finishAt)) : rollAt;
  const deadlineAt = d.deadlineAt ?? null;
  const doneAt = d.deadlineWorkDoneAt ?? finishAt;
  const late = deadlineAt != null && doneAt > deadlineAt;
  return {
    id,
    town: ctx.town,
    eventId: ctx.event.id,
    seq: d.seq,
    kind: d.kind,
    label: d.title,
    reason: d.reason,
    tiers: d.tiers,
    reportAt: rollAt - ctx.config.rules.reportBeforeRollMin * MINUTE,
    rollAt,
    finishAt,
    deadlineAt,
    late,
    lateByMin: late && deadlineAt != null ? Math.round((doneAt - deadlineAt) / MINUTE) : 0,
    depthAtRollCm: 0,
    snowStillFalling: ctx.event.endAt > rollAt,
    done: ctx.done.has(id),
    units: d.units,
  };
}

/** When a pass really rolled, for the snow that has fallen since: a done pass cannot have rolled after now. */
function rolledAt(ctx: EventCtx, pass: PlannedPass): number {
  return pass.done ? Math.min(pass.rollAt, ctx.now) : pass.rollAt;
}
/** A done pass holds nobody back. */
function holdsUntil(pass: PlannedPass | null): number {
  return pass && !pass.done ? pass.finishAt : 0;
}
/** A pass that is done, or has rolled already, stays in the plan whatever the forecast says now. */
function isUnderWay(ctx: EventCtx, id: string): boolean {
  return ctx.done.has(id) || ctx.pinned.has(id);
}

// ---- New snow on a route set ----------------------------------------------

/** A pass covers a route set when it serves every serviced tier on it. */
function covers(ctx: EventCtx, pass: PlannedPass, set: RouteSet): boolean {
  return tiersOfSets(ctx, [set]).every((t) => pass.tiers.includes(t));
}

/** When the tractors are finished with this set's driveways on a pass. */
function setDoneAt(pass: PlannedPass, set: RouteSet): number {
  const ends = pass.units.flatMap((u) => u.routes.filter((r) => r.set === set).map((r) => r.finishAt));
  return ends.length > 0 ? Math.max(...ends) : pass.finishAt;
}

type NewSnow = { cm: number; since: number | null };

/** New snow on a route set at a moment: what has fallen since the last of these passes rolled on it. With none, everything that is down. */
function newSnowSince(ctx: EventCtx, set: RouteSet, passes: PlannedPass[], at: number): NewSnow {
  const rolls = passes.filter((p) => covers(ctx, p, set)).map((p) => rolledAt(ctx, p)).filter((t) => t <= at);
  const since = rolls.length > 0 ? Math.max(...rolls) : null;
  return { cm: since == null ? ctx.curve.totalAt(at) : ctx.curve.between(since, at), since };
}

/** "3 cm is down" or "3 cm has fallen since the last Gold + Platinum pass rolled at ...". */
function sayNewSnow(ctx: EventCtx, set: RouteSet, snow: NewSnow): string {
  if (snow.since == null) return `${cm(snow.cm)} is down`;
  return `${cm(snow.cm)} has fallen since the last ${setLabel(ctx.config, ctx.town, set)} pass rolled at ${fmtDayTime(snow.since, ctx.tz)}`;
}

// ---- The morning deadlines ------------------------------------------------

/** The trigger a route set works to: the lowest among its serviced tiers, and when the event total reaches it. */
type Trigger = { tier: Tier; cm: number; reachedAt: number };

function triggerFor(ctx: EventCtx, set: RouteSet): Trigger {
  const lowest = lowestTrigger(ctx, tiersOfSets(ctx, [set]));
  return { ...lowest, reachedAt: ctx.curve.whenTotalReaches(lowest.cm) ?? ctx.event.endAt };
}

/** One "clear by" time the event has to answer for. `seq` counts mornings from the start of the event, so a morning's pass keeps its id from one plan to the next. */
type Morning = { seq: number; deadlineAt: number };

function longestRouteMinutes(ctx: EventCtx, set: RouteSet): number {
  return Math.max(0, ...ctx.jobs.map((job) => legMinutes(ctx, legsOf(job, [set]))));
}

/** Evening snow: the trigger is reached close enough before a morning that the routes wait for that morning's pass instead of rolling at once. */
function waitsForMorning(trigger: Trigger, deadlineAt: number): boolean {
  return deadlineAt >= trigger.reachedAt && deadlineAt - trigger.reachedAt <= NIGHT_CASE_MAX_HOURS * HOUR;
}

/** The first "clear by" time at or after the trigger depth is reached. */
function morningAfterTrigger(ctx: EventCtx, trigger: Trigger): number {
  return nextLocal(trigger.reachedAt, ctx.config.rules.clearBy, ctx.tz);
}

/** The last moment a morning pass could still be the answer: a pass that starts when the snow ends is finished by here. */
function lastMorningToCheck(ctx: EventCtx, set: RouteSet): number {
  return ctx.event.endAt + longestRouteMinutes(ctx, set) * MINUTE;
}

/**
 * Every morning this event has to answer for with a pass timed backwards, in
 * order: each "clear by" time after the snow starts and no later than the snow
 * end plus the route time. Evening snow that ends early in the night keeps its
 * morning too. The morning after that is the business of the pass after the snow.
 */
function morningsToCheck(ctx: EventCtx, set: RouteSet, trigger: Trigger): Morning[] {
  const { clearBy } = ctx.config.rules;
  let last = lastMorningToCheck(ctx, set);
  const afterTrigger = morningAfterTrigger(ctx, trigger);
  if (waitsForMorning(trigger, afterTrigger)) last = Math.max(last, afterTrigger);
  const mornings: Morning[] = [];
  let deadlineAt = nextLocal(ctx.event.startAt + MINUTE, clearBy, ctx.tz);
  for (let seq = 1; deadlineAt <= last; seq++) {
    mornings.push({ seq, deadlineAt });
    deadlineAt = nextLocal(deadlineAt + MINUTE, clearBy, ctx.tz);
  }
  return mornings;
}

/** The first "clear by" time after the ones a morning pass answers for: the promise the pass after the snow has to keep. */
function morningAfterTheSnow(ctx: EventCtx, set: RouteSet): number {
  return nextLocal(lastMorningToCheck(ctx, set) + MINUTE, ctx.config.rules.clearBy, ctx.tz);
}

type MorningAsk = { morning: Morning; set: RouteSet; kind: "night" | "platinum_only"; title: string; trigger: Trigger };
/** A morning pass booked but not yet kept. `idealRollAt` is when it has to roll to be on time, which may already be past. */
type Pencilled = { ask: MorningAsk; pass: PlannedPass; clock: Clock; flags: Flag[]; idealRollAt: number };
/** How one morning came out: the pass that was kept (or none), when it would have had to roll, and the new snow at that moment. */
type MorningResult = {
  ask: MorningAsk;
  kept: PlannedPass | null;
  wouldRollAt: number;
  atRoll: NewSnow;
  /** The trigger depth was waiting when the pass should have rolled, so snow is not the reason it was left out. */
  snowWasThere: boolean;
  flags: Flag[];
};

/** One tractor will miss a morning deadline: the loud flag, with fixes. */
function lateFlag(ctx: EventCtx, a: { unit: string; label: string; deadlineAt: number; run: UnitRun; doneAt: number; neededRollAt: number | null; routeTime: string }): Flag {
  const deadline = fmtTime(a.deadlineAt, ctx.tz);
  const lateBy = Math.round((a.doneAt - a.deadlineAt) / MINUTE);
  const fixes = [
    ...(a.run.rollAt > ctx.now ? [`free ${a.unit} to start earlier than ${fmtTime(a.run.rollAt, ctx.tz)}`] : []),
    "split the route",
    "pull the plow truck in",
  ];
  const needed = a.neededRollAt != null ? ` It needed to roll by ${fmtDayTime(a.neededRollAt, ctx.tz)}.` : "";
  return {
    level: "critical", code: "LATE_FOR_7AM", town: ctx.town,
    text: `LATE FOR ${deadline.toUpperCase()}: ${a.unit} will not finish ${a.label} until ${fmtTime(a.doneAt, ctx.tz)}, ${fmtDuration(lateBy)} late.`,
    why: `${a.unit} rolls at ${fmtDayTime(a.run.rollAt, ctx.tz)} and ${a.routeTime}.${needed} Fixes, best first: ${fixes.join(", then ")}.`,
  };
}

/**
 * Pencil in the pass that must be finished by a morning deadline. Each tractor
 * rolls at the deadline, less its route, less the buffer. A roll already in
 * the past becomes now, and a tractor that then misses the deadline gets a
 * loud flag. The flags are held back until the pass is kept.
 */
function pencilMorningPass(ctx: EventCtx, ask: MorningAsk): Pencilled {
  const { rules } = ctx.config;
  const { deadlineAt } = ask.morning;
  const id = passId(ctx, ask.kind, ask.morning.seq);
  const clock = clockFor(ctx, id);
  const finishBy = deadlineAt - rules.bufferMin * MINUTE;
  const windowOpens = prevLocal(deadlineAt, rules.nightWindow.start, ctx.tz);
  const label = setLabel(ctx.config, ctx.town, ask.set);
  const deadline = fmtTime(deadlineAt, ctx.tz);
  const units: UnitRun[] = [];
  const flags: Flag[] = [];
  const ideals: number[] = [];

  for (const job of ctx.jobs) {
    const legs = legsOf(job, [ask.set]);
    if (legs.length === 0) continue;
    const { run, idealRollAt } = placeBackward(ctx, clock, job, legs, finishBy);
    units.push(run);
    ideals.push(idealRollAt);
    if (ctx.done.has(id)) continue;
    const routeTime = `${run.routes[0].name} takes ${fmtDuration(run.minutes)}`;
    // With nothing else booked the tractor would roll here. An earlier answer means another run is in the way.
    const rollIfFree = floorTo(floorTo(finishBy, ROUND_MIN) - run.minutes * MINUTE, ROUND_MIN);
    const alsoBooked = idealRollAt < rollIfFree ? `, and ${job.unit.id} is booked on another route before ${deadline}` : "";
    if (idealRollAt < windowOpens) {
      flags.push({
        level: "critical", code: "NIGHT_WINDOW_TOO_SHORT", town: ctx.town,
        text: `${job.unit.id} cannot fit ${label} between ${fmtTime(windowOpens, ctx.tz)} and ${deadline}.`,
        why: `${routeTime} plus the ${rules.bufferMin} minute buffer${alsoBooked}, so it has to roll at ${fmtDayTime(idealRollAt, ctx.tz)}, before the night window opens. The earlier start is in the plan. Other fixes: split the route, or pull the plow truck in.`,
      });
    }
    if (run.finishAt > deadlineAt) {
      flags.push(lateFlag(ctx, { unit: job.unit.id, label, deadlineAt, run, doneAt: run.finishAt, neededRollAt: idealRollAt, routeTime }));
    }
  }

  const pass = makePass(ctx, {
    kind: ask.kind, seq: ask.morning.seq, title: ask.title, reason: "", tiers: tiersOfSets(ctx, [ask.set]), units,
    wantRollAt: Math.max(finishBy, clock.floor), deadlineAt,
  });
  return { ask, pass, clock, flags, idealRollAt: Math.min(pass.rollAt, ...ideals) };
}

function morningReason(ctx: EventCtx, ask: MorningAsk, atRoll: NewSnow): string {
  const label = setLabel(ctx.config, ctx.town, ask.set);
  const deadline = fmtTime(ask.morning.deadlineAt, ctx.tz);
  const trigger = `the ${cap(ask.trigger.tier)} trigger`;
  const why = atRoll.since == null
    ? `${cm(ask.trigger.cm)} (${trigger}) is down by ${fmtDayTime(ask.trigger.reachedAt, ctx.tz)} and ${cm(ctx.event.planCm)} is expected in all.`
    : `${cap(sayNewSnow(ctx, ask.set, atRoll))} by the time this pass rolls, at or over ${trigger} of ${cm(ask.trigger.cm)}.`;
  return `${why} ${label} must be clear by ${deadline}: each unit rolls at ${deadline} less its route time less the ${ctx.config.rules.bufferMin} minute buffer.`;
}

/**
 * Keep a pencilled morning pass only when it is needed: at least the trigger
 * depth of new snow has fallen on its routes since they were last rolled, by
 * the time it has to roll to be on time. Otherwise it is rubbed out again.
 * A pass that is done or has already rolled always stays.
 */
function settleMorningPass(ctx: EventCtx, p: Pencilled, earlier: PlannedPass[]): MorningResult {
  const { ask, pass } = p;
  const wouldRollAt = Math.min(p.idealRollAt, rolledAt(ctx, pass));
  const whenItShould = newSnowSince(ctx, ask.set, earlier, wouldRollAt);
  const snowWasThere = whenItShould.cm + EPS >= ask.trigger.cm;
  // A pass that cannot roll when it should may find another pass has been through in the meantime: then look at when it really rolls.
  const atRoll = snowWasThere ? newSnowSince(ctx, ask.set, earlier, rolledAt(ctx, pass)) : whenItShould;
  // A pass with this id that first rolled after this morning is not this morning's pass: it is the one at the end of the snow.
  const pinnedRollAt = ctx.pinned.get(pass.id);
  const rolledLater = pinnedRollAt != null && pinnedRollAt >= ask.morning.deadlineAt;
  if (!rolledLater && (isUnderWay(ctx, pass.id) || atRoll.cm + EPS >= ask.trigger.cm)) {
    pass.reason = morningReason(ctx, ask, atRoll);
    ctx.flags.push(...p.flags);
    return { ask, kept: pass, wouldRollAt, atRoll, snowWasThere, flags: p.flags };
  }
  for (const run of pass.units) unbook(p.clock.cal, run.unit, run.rollAt, run.finishAt);
  return { ask, kept: null, wouldRollAt, atRoll, snowWasThere, flags: [] };
}

/**
 * A slush pass clears every serviced route. A morning pass that rolls after it
 * and would find less than its trigger depth of new snow is not needed after
 * all: it is rubbed out, with the flags it raised. Returns the passes that stay.
 */
function withoutMorningsTheSlushPassCovers(ctx: EventCtx, snowing: WhileSnowing, slush: PlannedPass): PlannedPass[] {
  let passes = [...snowing.passes];
  for (const r of snowing.mornings) {
    const pass = r.kept;
    if (!pass || isUnderWay(ctx, pass.id) || pass.rollAt < rolledAt(ctx, slush)) continue;
    const others = [...passes.filter((p) => p !== pass), slush];
    const atRoll = newSnowSince(ctx, r.ask.set, others, pass.rollAt);
    if (atRoll.cm + EPS >= r.ask.trigger.cm) continue;
    for (const run of pass.units) unbook(ctx.live.cal, run.unit, run.rollAt, run.finishAt);
    for (const flag of r.flags) if (ctx.flags.includes(flag)) ctx.flags.splice(ctx.flags.indexOf(flag), 1);
    passes = passes.filter((p) => p !== pass);
    r.kept = null;
    r.atRoll = atRoll;
    r.flags = [];
  }
  return passes;
}

/**
 * A morning nobody can make: the first pass to reach these driveways after it
 * answers for that deadline, so the plan shows which pass is late and by how
 * much. A pass that already answers to a deadline keeps its own.
 */
function carryMissedMorning(ctx: EventCtx, set: RouteSet, deadlineAt: number, passes: PlannedPass[]): PlannedPass | null {
  const after = passes.filter((p) => !p.done && covers(ctx, p, set) && setDoneAt(p, set) > deadlineAt);
  const carrier = after.sort((a, b) => a.rollAt - b.rollAt)[0] ?? null;
  if (!carrier || carrier.deadlineAt != null) return carrier;
  carrier.deadlineAt = deadlineAt;
  carrier.late = true;
  carrier.lateByMin = Math.round((setDoneAt(carrier, set) - deadlineAt) / MINUTE);
  carrier.reason += ` ${setLabel(ctx.config, ctx.town, set)} were due clear by ${fmtDayTime(deadlineAt, ctx.tz)} and no pass could be: this one reaches them first, ${fmtDuration(carrier.lateByMin)} late.`;
  return carrier;
}

/** Why no pass could be timed backwards from a morning: the snow had not started, too little was down, or no tractor was free. */
function tooLateToWorkBack(ctx: EventCtx, r: MorningResult): string {
  const wouldRoll = `A pass would have to roll at ${fmtDayTime(r.wouldRollAt, ctx.tz)} to finish in time`;
  if (r.wouldRollAt <= ctx.event.startAt) return `${wouldRoll}, but the snow does not start until ${fmtDayTime(ctx.event.startAt, ctx.tz)}.`;
  if (r.snowWasThere) return `${wouldRoll}, and no tractor is free for it.`;
  return `${wouldRoll}, and by then only ${sayNewSnow(ctx, r.ask.set, r.atRoll)}.`;
}

/**
 * Once the passes that run while it snows are planned, look at every morning
 * again: what will be on these driveways at the deadline itself? Under the
 * trigger with no pass: say why none is needed. At or over the trigger: say
 * loudly that the promise is not kept, and send the next pass there first.
 */
function reviewMornings(ctx: EventCtx, results: MorningResult[], passes: PlannedPass[]): void {
  for (const r of results) {
    const { ask, kept } = r;
    const { deadlineAt } = ask.morning;
    // A pass that is done raises no late flag of its own, so a late one leaves its morning for the last check.
    if (!(kept && kept.late && kept.done)) ctx.morningsSpokenFor.add(deadlineAt);
    const label = setLabel(ctx.config, ctx.town, ask.set);
    const morning = fmtDayTime(deadlineAt, ctx.tz);
    const trigger = `the ${cap(ask.trigger.tier)} trigger of ${cm(ask.trigger.cm)}`;
    const finishedInTime = passes.filter((p) => setDoneAt(p, ask.set) <= deadlineAt);
    const atDeadline = newSnowSince(ctx, ask.set, finishedInTime, deadlineAt);
    const underTrigger = atDeadline.cm + EPS < ask.trigger.cm;
    if (kept && kept.late) continue; // its own late flags say it all
    if (!underTrigger) ctx.missedMorningAt = Math.max(ctx.missedMorningAt ?? 0, deadlineAt);
    if (deadlineAt <= ctx.now) continue;
    if (kept && !underTrigger) {
      ctx.flags.push({
        level: "critical", code: "MORE_SNOW_BEFORE_7AM", town: ctx.town,
        text: `${cm(atDeadline.cm)} more falls on ${label} between the pass rolling and ${morning}: the first driveways will not be clear then.`,
        why: `The pass rolls at ${fmtDayTime(kept.rollAt, ctx.tz)} to finish by ${fmtTime(deadlineAt, ctx.tz)}. ${cm(atDeadline.cm)} falls after that and before ${fmtTime(deadlineAt, ctx.tz)}, at or over ${trigger}. The next pass takes ${label} first and does not wait for the city plows.`,
      });
    } else if (!kept && !underTrigger) {
      const carrier = carryMissedMorning(ctx, ask.set, deadlineAt, passes);
      const next = carrier
        ? `The first pass to reach ${label} rolls at ${fmtDayTime(carrier.rollAt, ctx.tz)} and is finished with them at ${fmtDayTime(setDoneAt(carrier, ask.set), ctx.tz)}.`
        : `The next pass takes ${label} first, as soon as the tractors are free.`;
      ctx.flags.push({
        level: "critical", code: "LATE_FOR_7AM", town: ctx.town,
        text: `LATE FOR ${fmtTime(deadlineAt, ctx.tz).toUpperCase()}: ${label} will not be clear by ${morning}, ${r.snowWasThere ? "no tractor is free in time" : "the snow comes too late to work back from"}.`,
        why: `By ${morning} ${sayNewSnow(ctx, ask.set, atDeadline)}, at or over ${trigger}. ${tooLateToWorkBack(ctx, r)} ${next}`,
      });
    } else if (!kept) {
      ctx.flags.push({
        level: "info", code: "NO_7AM_PASS_NEEDED", town: ctx.town,
        text: `No ${atDeadline.since == null ? "" : "extra "}${label} pass is needed for ${morning}.`,
        why: `By then only ${sayNewSnow(ctx, ask.set, atDeadline)}, under ${trigger}.`,
      });
    }
  }
}

/**
 * The last word on the mornings. The rules above answer for the mornings they
 * plan around. This looks at every "clear by" time still ahead, through to the
 * first one after the last pass is finished, and asks the plain question: will
 * the top tier driveways be clear then? If not, and nothing has said so yet,
 * say it loudly and mark the first pass to reach them late.
 */
function answerForEveryMorning(ctx: EventCtx, passes: PlannedPass[]): void {
  const set = (["gold_platinum", "platinum"] as RouteSet[]).find((s) => ctx.sets.includes(s));
  if (set == null) return;
  const trigger = triggerFor(ctx, set);
  const label = setLabel(ctx.config, ctx.town, set);
  const { clearBy } = ctx.config.rules;
  const lastFinish = Math.max(ctx.event.endAt, ...passes.map((p) => p.finishAt));
  const lastMorning = nextLocal(lastFinish, clearBy, ctx.tz);
  const firstMorning = nextLocal(Math.max(ctx.now + MINUTE, trigger.reachedAt), clearBy, ctx.tz);
  for (let deadlineAt = firstMorning; deadlineAt <= lastMorning; deadlineAt = nextLocal(deadlineAt + MINUTE, clearBy, ctx.tz)) {
    if (ctx.morningsSpokenFor.has(deadlineAt)) continue;
    const finishedInTime = passes.filter((p) => p.done || setDoneAt(p, set) <= deadlineAt);
    const atDeadline = newSnowSince(ctx, set, finishedInTime, deadlineAt);
    if (atDeadline.cm + EPS < trigger.cm) continue;
    const morning = fmtDayTime(deadlineAt, ctx.tz);
    const carrier = carryMissedMorning(ctx, set, deadlineAt, passes);
    const next = carrier
      ? `The first pass to finish ${label} after that rolls at ${fmtDayTime(carrier.rollAt, ctx.tz)} and is done with them at ${fmtDayTime(setDoneAt(carrier, set), ctx.tz)}.`
      : `No pass in this plan reaches ${label} after that: plan one by hand.`;
    ctx.morningsSpokenFor.add(deadlineAt);
    ctx.flags.push({
      level: "critical", code: "LATE_FOR_7AM", town: ctx.town,
      text: `LATE FOR ${fmtTime(deadlineAt, ctx.tz).toUpperCase()}: ${label} will not be clear by ${morning}.`,
      why: `By ${morning} ${sayNewSnow(ctx, set, atDeadline)}, at or over the ${cap(trigger.tier)} trigger of ${cm(trigger.cm)}, and no pass is finished with them by then. ${next}`,
    });
  }
}

/** Pass 1 when the trigger is reached in the daytime: Gold + Platinum roll as soon as it is down. */
function planPriorityPass(ctx: EventCtx, trigger: Trigger): PlannedPass {
  const id = passId(ctx, "priority", 1);
  const clock = clockFor(ctx, id);
  const set: RouteSet = "gold_platinum";
  const label = setLabel(ctx.config, ctx.town, set);
  const units: UnitRun[] = [];
  for (const job of ctx.jobs) {
    const legs = legsOf(job, [set]);
    if (legs.length > 0) units.push(placeForward(ctx, clock, job, legs, trigger.reachedAt));
  }
  const morning = morningAfterTrigger(ctx, trigger);
  const deadlineAt = waitsForMorning(trigger, morning) ? morning : null;
  // A morning still to come is spoken for when the mornings are reviewed. One already past is flagged here.
  if (deadlineAt != null && deadlineAt <= ctx.now && !ctx.done.has(id)) {
    for (const run of units) {
      if (run.finishAt <= deadlineAt) continue;
      ctx.flags.push(lateFlag(ctx, {
        unit: run.unit, label, deadlineAt, run, doneAt: run.finishAt, neededRollAt: null,
        routeTime: `${run.routes[0].name} takes ${fmtDuration(run.minutes)}`,
      }));
    }
  }
  const down = `${cm(trigger.cm)} (the ${cap(trigger.tier)} trigger) is down by ${fmtDayTime(trigger.reachedAt, ctx.tz)}`;
  const backBeforeMorning = units.every((run) => run.finishAt <= morning);
  const reason = waitsForMorning(trigger, morning)
    ? `${down}, too late to work back from ${fmtTime(morning, ctx.tz)}: ${label} roll as soon as it is reached.`
    : `${down}, a daytime trigger: ${label} roll as soon as it is reached.${backBeforeMorning ? ` No ${fmtTime(morning, ctx.tz)} deadline applies.` : ""}`;
  return makePass(ctx, {
    kind: "priority", seq: 1, title: `${label} priority pass`, reason, tiers: tiersOfSets(ctx, [set]), units,
    wantRollAt: Math.max(trigger.reachedAt, clock.floor), deadlineAt,
  });
}

/** A morning already past gets no new pass: only one that is done or has rolled is still shown. */
function morningIsGone(ctx: EventCtx, kind: PassKind, morning: Morning): boolean {
  return morning.deadlineAt <= ctx.now && !isUnderWay(ctx, passId(ctx, kind, morning.seq));
}

type WhileSnowing = { passes: PlannedPass[]; mornings: MorningResult[] };

/**
 * The pass after the snow is done or has rolled: everything that fell is
 * spoken for. A slush pass that first rolled after the snow ended counts, it
 * stood in for that pass.
 */
function lastPassIsUnderWay(ctx: EventCtx): boolean {
  if (isUnderWay(ctx, passId(ctx, "main", 1)) || isUnderWay(ctx, passId(ctx, "cleanup", 1))) return true;
  const slushRolledAt = ctx.pinned.get(passId(ctx, "slush_clear", 1));
  return slushRolledAt != null && slushRolledAt >= ctx.event.endAt;
}

/** No new pass is planned ahead of a last pass that is under way: only one that is itself done or has rolled is still shown. */
function mayStillPlan(ctx: EventCtx, id: string): boolean {
  return isUnderWay(ctx, id) || !lastPassIsUnderWay(ctx);
}

/**
 * A plain event, before the pass after the snow: Gold + Platinum get a pass
 * timed backwards from every morning that needs one. Evening snow waits for
 * its morning pass. A daytime trigger does not wait: they roll as soon as it
 * is reached.
 */
function planFirstPasses(ctx: EventCtx): WhileSnowing {
  const set: RouteSet = "gold_platinum";
  const out: WhileSnowing = { passes: [], mornings: [] };
  if (!ctx.sets.includes(set)) return out;
  const trigger = triggerFor(ctx, set);
  const title = `${setLabel(ctx.config, ctx.town, set)} night pass`;
  const afterTrigger = morningAfterTrigger(ctx, trigger);
  const priorityId = passId(ctx, "priority", 1);
  // Once the snow has ended, a first pass that never went out is not planned any more: the pass after the snow takes Gold + Platinum first.
  const snowHasEnded = ctx.now >= ctx.event.endAt;
  const mayPlanPriority = mayStillPlan(ctx, priorityId) && (!snowHasEnded || isUnderWay(ctx, priorityId));
  for (const morning of morningsToCheck(ctx, set, trigger)) {
    const notRolledYet = out.passes.length === 0 && morning.deadlineAt >= trigger.reachedAt;
    const waits = morning.deadlineAt === afterTrigger && waitsForMorning(trigger, morning.deadlineAt);
    const gone = morningIsGone(ctx, "night", morning);
    // A priority pass that is done or has rolled is the first pass, whatever the mornings would say now.
    const priorityFirst = !waits || gone || isUnderWay(ctx, priorityId);
    if (notRolledYet && priorityFirst && mayPlanPriority) out.passes.push(planPriorityPass(ctx, trigger));
    if (gone || !mayStillPlan(ctx, passId(ctx, "night", morning.seq))) continue;
    const result = settleMorningPass(ctx, pencilMorningPass(ctx, { morning, set, kind: "night", title, trigger }), out.passes);
    out.mornings.push(result);
    if (result.kept) out.passes.push(result.kept);
  }
  if (out.passes.length === 0 && mayPlanPriority) out.passes.push(planPriorityPass(ctx, trigger));
  return out;
}

// ---- Platinum return pass -------------------------------------------------

/**
 * Platinum's own return pass between Pass 1 and Pass 2, when enough new snow
 * falls in a long enough gap. Not when Pass 2 takes Gold + Platinum first and
 * this pass could roll no sooner than Pass 2, and not once Pass 2 is done or
 * has rolled: either would be the same driveways twice.
 */
function planPlatinumReturn(ctx: EventCtx, first: PlannedPass | null, passTwoTakesPremiumFirst: boolean, passes: PlannedPass[]): PlannedPass | null {
  const set: RouteSet = "platinum";
  if (!first || !ctx.serviced.includes("platinum") || !ctx.jobs.some((j) => j.routes[set])) return null;
  const triggerCm = ctx.config.tiers.platinum.triggerCm;
  const id = passId(ctx, "platinum_only", 1);
  // Once Pass 2 is done or has rolled there is no gap left to fill: a new return pass would find bare driveways.
  if (!mayStillPlan(ctx, id)) return null;
  const clock = clockFor(ctx, id);
  const pass1RolledAt = rolledAt(ctx, first);
  const pass2RollAt = Math.max(ctx.event.endAt, clock.floor, holdsUntil(first));
  const newSnowCm = ctx.curve.between(pass1RolledAt, pass2RollAt);
  const gapMs = pass2RollAt - (first.done ? Math.min(first.finishAt, ctx.now) : first.finishAt);
  if (newSnowCm + EPS < triggerCm || gapMs <= PLATINUM_RETURN_MIN_GAP_HOURS * HOUR) return null;
  const reachedAt = ctx.curve.whenNewSnowReaches(pass1RolledAt, triggerCm) ?? pass2RollAt;
  const wantRollAt = Math.max(reachedAt, holdsUntil(first));
  const rollsAbout = Math.max(wantRollAt, clock.floor);
  if (passTwoTakesPremiumFirst && rollsAbout >= pass2RollAt && !isUnderWay(ctx, id)) return null;
  // Another pass (a slush clear) may have been over Platinum in the meantime: then too little is left for this one.
  if (newSnowSince(ctx, set, passes, rollsAbout).cm + EPS < triggerCm && !isUnderWay(ctx, id)) return null;
  const units: UnitRun[] = [];
  for (const job of ctx.jobs) {
    const legs = legsOf(job, [set]);
    if (legs.length > 0) units.push(placeForward(ctx, clock, job, legs, wantRollAt));
  }
  const firstName = first.kind === "night" ? "night pass" : "priority pass";
  const reason =
    `${cm(newSnowCm)} more falls between the ${firstName} rolling at ${fmtDayTime(pass1RolledAt, ctx.tz)} and the pass after the snow ends, at ${fmtDayTime(pass2RollAt, ctx.tz)}. `
    + `That is at or over the Platinum trigger of ${cm(triggerCm)}, and that pass rolls more than ${PLATINUM_RETURN_MIN_GAP_HOURS} hours after the ${firstName} finishes, so Platinum gets a return pass of its own.`;
  return makePass(ctx, { kind: "platinum_only", seq: 1, title: "Platinum return pass", reason, tiers: ["platinum"], units, wantRollAt: rollsAbout });
}

// ---- Storm pacing ---------------------------------------------------------

/** The smallest blower depth limit among the town's working tractors for this snow type. */
function depthLimit(ctx: EventCtx): number {
  const limits = ctx.jobs.map((j) => depthLimitCm(j.unit, ctx.event.snowType));
  return limits.length > 0 ? Math.min(...limits) : Number.POSITIVE_INFINITY;
}

/** Where the storm passes have got to: the last one planned and the number of the next. */
type StormPace = { lowest: { tier: Tier; cm: number }; paceCm: number; prev: PlannedPass | null; seq: number };

function startStormPace(ctx: EventCtx): StormPace {
  const lowest = lowestTrigger(ctx, ctx.serviced);
  // Never let more than the blower limit build up between passes when the limit is the smaller number.
  return { lowest, paceCm: Math.min(lowest.cm, depthLimit(ctx)), prev: null, seq: 1 };
}

/** When the next storm pass is due: the first one when the lowest serviced trigger is down, each next one when that much new snow has fallen since the last. */
function nextStormDueAt(ctx: EventCtx, pace: StormPace): number | null {
  const reachedAt = pace.prev == null
    ? ctx.curve.whenTotalReaches(pace.lowest.cm)
    : ctx.curve.whenNewSnowReaches(rolledAt(ctx, pace.prev), pace.paceCm);
  return reachedAt == null ? null : Math.max(reachedAt, holdsUntil(pace.prev));
}

function placeStormPass(ctx: EventCtx, pace: StormPace, sets: RouteSet[], rollAt: number, dueAt: number): PlannedPass {
  const clock = clockFor(ctx, passId(ctx, "storm", pace.seq));
  const units: UnitRun[] = [];
  for (const job of ctx.jobs) {
    const legs = legsOf(job, sets);
    if (legs.length > 0) units.push(placeForward(ctx, clock, job, legs, rollAt));
  }
  const premiumOnly = sets.length < ctx.sets.length;
  const label = setLabel(ctx.config, ctx.town, "gold_platinum");
  const why: string = pace.prev == null
    ? `Storm pass: ${cm(pace.lowest.cm)} (the ${cap(pace.lowest.tier)} trigger, the lowest in service) is down by ${fmtDayTime(dueAt, ctx.tz)}, with ${cm(ctx.event.planCm)} expected over ${ctx.event.durationHours} hours.`
    : `Storm pass: ${cm(ctx.curve.between(rolledAt(ctx, pace.prev), rollAt))} of new snow since the last storm pass rolled at ${fmtDayTime(rolledAt(ctx, pace.prev), ctx.tz)} (pace ${cm(pace.paceCm)}). It rolls as soon as the fleet is back and that much is down.`;
  const short = premiumOnly ? ` ${label} only: a pass over every tier would not be back in time for the morning pass.` : "";
  const pass = makePass(ctx, {
    kind: "storm", seq: pace.seq, title: premiumOnly ? `storm pass, ${label} only` : "storm pass, every serviced tier",
    reason: why + short, tiers: tiersOfSets(ctx, sets), units, wantRollAt: rollAt,
  });
  pace.prev = pass;
  pace.seq += 1;
  return pass;
}

/**
 * Paced storm passes that roll before `before` (the next morning pass, or the
 * end of the snow) and before the snow ends. A pass over every tier that would
 * run into the morning pass is cut down to Gold + Platinum when that fits, so
 * the tractors do not sit idle ahead of it.
 */
function stormPassesBefore(ctx: EventCtx, pace: StormPace, before: number): PlannedPass[] {
  const passes: PlannedPass[] = [];
  const premium: RouteSet = "gold_platinum";
  const stopAt = Math.min(before, ctx.event.endAt);
  while (pace.seq <= MAX_STORM_PASSES) {
    const id = passId(ctx, "storm", pace.seq);
    // A storm pass that has already rolled stays in the plan even if the forecast no longer calls for it.
    const dueAt = nextStormDueAt(ctx, pace) ?? ctx.pinned.get(id) ?? null;
    if (dueAt == null) break;
    const clock = clockFor(ctx, id);
    const fullAt = commonStart(ctx, clock, ctx.sets, dueAt);
    if (fullAt < stopAt) {
      passes.push(placeStormPass(ctx, pace, ctx.sets, fullAt, dueAt));
      continue;
    }
    const shortAt = ctx.sets.includes(premium) && ctx.sets.length > 1 ? commonStart(ctx, clock, [premium], dueAt) : stopAt;
    if (shortAt >= stopAt) break;
    passes.push(placeStormPass(ctx, pace, [premium], shortAt, dueAt));
  }
  return passes;
}

type Hold = { unit: string; from: number; to: number };

/**
 * Book the time each tractor needs to have Gold + Platinum clear by the
 * morning after the snow. A storm pass that would still be out then is cut
 * down or left out, so the cleanup pass can keep that morning.
 */
function holdForTheMorningAfter(ctx: EventCtx, set: RouteSet): Hold[] {
  const finishBy = morningAfterTheSnow(ctx, set) - ctx.config.rules.bufferMin * MINUTE;
  const held: Hold[] = [];
  for (const job of ctx.jobs) {
    const legs = legsOf(job, [set]);
    if (legs.length === 0) continue;
    const minutes = legMinutes(ctx, legs);
    const from = latestStart(ctx.live.cal, job.unit.id, finishBy, minutes);
    const to = ceilTo(from + minutes * MINUTE, ROUND_MIN);
    book(ctx.live.cal, job.unit.id, from, to);
    held.push({ unit: job.unit.id, from, to });
  }
  return held;
}

/**
 * A heavy or long event while it snows. Each morning's pass is pencilled in
 * first, the storm passes are fitted ahead of it, and then the morning pass
 * is kept only if it is still needed.
 */
function planStormPasses(ctx: EventCtx): WhileSnowing {
  const set: RouteSet = "gold_platinum";
  const out: WhileSnowing = { passes: [], mornings: [] };
  const pace = startStormPace(ctx);
  if (ctx.sets.includes(set)) {
    const trigger = triggerFor(ctx, set);
    const title = `${setLabel(ctx.config, ctx.town, set)} night pass`;
    for (const morning of morningsToCheck(ctx, set, trigger)) {
      if (morningIsGone(ctx, "night", morning) || !mayStillPlan(ctx, passId(ctx, "night", morning.seq))) continue;
      const pencilled = pencilMorningPass(ctx, { morning, set, kind: "night", title, trigger });
      out.passes.push(...stormPassesBefore(ctx, pace, pencilled.pass.rollAt));
      const result = settleMorningPass(ctx, pencilled, out.passes);
      out.mornings.push(result);
      if (result.kept) out.passes.push(result.kept);
    }
  }
  // The morning after the snow is the cleanup pass's to keep: hold each tractor's time for it while the last storm passes are placed.
  const held = ctx.sets.includes(set) ? holdForTheMorningAfter(ctx, set) : [];
  out.passes.push(...stormPassesBefore(ctx, pace, ctx.event.endAt));
  for (const h of held) unbook(ctx.live.cal, h.unit, h.from, h.to);
  return out;
}

// ---- Pass 2 and the cleanup pass ------------------------------------------

/** How the pass after the snow runs its legs. */
type FinalOrder = "usual" | "no_wait" | "premium_first";

/** The call on the pass after the snow: its order, and what Gold + Platinum are owed. */
type FinalCall = {
  order: FinalOrder;
  /** New snow on Gold + Platinum since they were last rolled, as the pass rolls. */
  waited: NewSnow;
  trigger: { tier: Tier; cm: number } | null;
  /** The morning Gold + Platinum must be clear by, when that new snow is at or over their trigger. */
  deadlineAt: number | null;
};

/** The tractors with a route on the pass after the snow. */
function finalJobs(ctx: EventCtx): Job[] {
  return ctx.jobs.filter((job) => legsOf(job, ctx.sets).length > 0);
}

/** On-call stops job by job: a tractor's share rides on the first job it has on the pass. */
function onCallByJob(ctx: EventCtx, jobs: Job[]): Map<Job, number> {
  const stops = new Map<Job, number>();
  const given = new Set<string>();
  for (const job of jobs) {
    stops.set(job, given.has(job.unit.id) ? 0 : ctx.onCallByUnit.get(job.unit.id) ?? 0);
    given.add(job.unit.id);
  }
  return stops;
}

/**
 * One tractor's legs on the pass after the snow. The usual order is Silver +
 * Bronze, then Gold + Platinum once the city plows have been through.
 * "no_wait" keeps that order without the wait. "premium_first" turns it round.
 * On-call stops ride on the Silver + Bronze leg.
 */
function finalLegs(ctx: EventCtx, job: Job, order: FinalOrder, onCallStops: number): Leg[] {
  const legs = legsOf(job, order === "premium_first" ? ctx.sets : [...ctx.sets].reverse());
  const carrier = legs.find((leg) => leg.route.set === "silver_bronze") ?? legs[0];
  carrier.extraStops = onCallStops;
  if (order === "usual") for (const leg of legs) if (leg.route.set === "gold_platinum") leg.notBefore = ctx.cityPlowAt;
  return legs;
}

/** When a tractor can start the pass after the snow: when the snow ends, and not before it is back. */
function finalStart(ctx: EventCtx, clock: Clock, job: Job): number {
  return Math.max(ctx.event.endAt, lastBusyEnd(clock.cal, job.unit.id));
}

/** When a run is finished with its Gold + Platinum driveways (0 when it has none). */
function premiumDoneAt(run: UnitRun): number {
  return Math.max(0, ...run.routes.filter((r) => r.set === "gold_platinum").map((r) => r.finishAt));
}

/**
 * Decide how the pass after the snow runs, without booking anything.
 *
 * When at least their trigger depth has fallen on Gold + Platinum since they
 * were last rolled, that leg is owed by the next morning. It stops waiting for
 * the city if waiting would miss that morning, and goes first if it has to.
 * After a storm, when a morning has been missed and not made good since, or
 * when they have had no pass at all, it always goes first.
 */
function callFinalPass(ctx: EventCtx, kind: "main" | "cleanup", clock: Clock, earlier: PlannedPass[]): FinalCall {
  const premium: RouteSet = "gold_platinum";
  const trigger = ctx.sets.includes(premium) ? lowestTrigger(ctx, tiersOfSets(ctx, [premium])) : null;
  // What sits on Gold + Platinum when this pass rolls: the snow since their last pass.
  const rollsAbout = Math.max(ctx.event.endAt, ...earlier.map((p) => rolledAt(ctx, p)));
  const waited = newSnowSince(ctx, premium, earlier, rollsAbout);
  const owed = trigger != null && waited.cm + EPS >= trigger.cm;
  if (!owed) return { order: "usual", waited, trigger, deadlineAt: null };

  const deadlineAt = morningAfterTheSnow(ctx, premium);
  const missedAt = ctx.missedMorningAt;
  const overdue = missedAt != null && !earlier.some((p) => covers(ctx, p, premium) && setDoneAt(p, premium) > missedAt);
  const hadNoPass = waited.since == null && !isUnderWay(ctx, passId(ctx, kind, 1));
  if (kind === "cleanup" || overdue || hadNoPass) return { order: "premium_first", waited, trigger, deadlineAt };

  const jobs = finalJobs(ctx);
  const stops = onCallByJob(ctx, jobs);
  const inTime = deadlineAt - ctx.config.rules.bufferMin * MINUTE;
  const everyoneMakesIt = (order: FinalOrder): boolean =>
    jobs.every((job) => premiumDoneAt(fitForward(ctx, clock, job, finalLegs(ctx, job, order, stops.get(job) ?? 0), finalStart(ctx, clock, job))) <= inTime);
  const order: FinalOrder = everyoneMakesIt("usual") ? "usual" : everyoneMakesIt("no_wait") ? "no_wait" : "premium_first";
  return { order, waited, trigger, deadlineAt };
}

/**
 * The pass after the snow ends: Pass 2 on a plain event, the cleanup after a
 * storm. It rolls when the snow ends, not before now and not before each
 * tractor is back. On-call stops ride on its Silver + Bronze leg and nowhere else.
 */
function planFinalPass(ctx: EventCtx, kind: "main" | "cleanup", earlier: PlannedPass[]): PlannedPass {
  const id = passId(ctx, kind, 1);
  const clock = clockFor(ctx, id);
  const premium: RouteSet = "gold_platinum";
  const gpLabel = setLabel(ctx.config, ctx.town, premium);
  const jobs = finalJobs(ctx);
  const stops = onCallByJob(ctx, jobs);
  const { order, waited, trigger, deadlineAt } = callFinalPass(ctx, kind, clock, earlier);
  if (deadlineAt != null) ctx.morningsSpokenFor.add(deadlineAt);
  const followUpAt = ctx.event.followUp.likely ? ctx.event.followUp.startAt : null;

  const units: UnitRun[] = [];
  let followUpInTheWay = false;
  for (const job of jobs) {
    const onCall = stops.get(job) ?? 0;
    const start = finalStart(ctx, clock, job);
    const legs = finalLegs(ctx, job, order, onCall);
    // Waiting for the city must not run into a follow-up event: then the wait is dropped.
    const cannotWait = order === "usual" && followUpAt != null && fitForward(ctx, clock, job, legs, start).finishAt > followUpAt;
    if (cannotWait) followUpInTheWay = true;
    const run = placeForward(ctx, clock, job, cannotWait ? finalLegs(ctx, job, "no_wait", onCall) : legs, start);
    units.push(run);
    if (deadlineAt != null && !ctx.done.has(id) && premiumDoneAt(run) > deadlineAt) {
      const leg = run.routes.find((r) => r.set === premium);
      ctx.flags.push(lateFlag(ctx, {
        unit: job.unit.id, label: gpLabel, deadlineAt, run, doneAt: premiumDoneAt(run), neededRollAt: null,
        routeTime: leg ? `${leg.name} takes ${fmtDuration(leg.minutes)} and does not finish until ${fmtDayTime(leg.finishAt, ctx.tz)}` : "its route runs past the deadline",
      }));
    }
  }

  const waitedText = trigger == null ? "" : `${cap(sayNewSnow(ctx, premium, waited))}, at or over the ${cap(trigger.tier)} trigger of ${cm(trigger.cm)}`;
  const ranBeforeCity = units.some((u) => u.routes.some((r) => r.set === premium && r.startAt < ctx.cityPlowAt));
  if (ranBeforeCity) {
    if (order === "premium_first") ctx.ridgeForcedBy = `${sayNewSnow(ctx, premium, waited)}, so they could not wait`;
    else if (order === "no_wait") ctx.ridgeForcedBy = `waiting would have missed ${fmtDayTime(deadlineAt ?? ctx.cityPlowAt, ctx.tz)}`;
    else if (followUpInTheWay && followUpAt != null) ctx.ridgeForcedBy = `a follow-up event is likely from ${fmtDayTime(followUpAt, ctx.tz)}`;
  }

  const labels = (order === "premium_first" ? ctx.sets : [...ctx.sets].reverse()).map((s) => setLabel(ctx.config, ctx.town, s));
  const parts: string[] = [];
  parts.push(kind === "cleanup"
    ? `Full cleanup: the snow ends about ${fmtDayTime(ctx.event.endAt, ctx.tz)} with ${cm(ctx.event.planCm)} down.`
    : `The snow ends about ${fmtDayTime(ctx.event.endAt, ctx.tz)} with ${cm(ctx.event.planCm)} down.`);
  if (order === "premium_first") {
    parts.push(`Order changed: ${labels.join(" first, then ")}. ${waitedText}, so ${gpLabel} do not sit under it while the lower tiers are cleared, and they do not wait for the city plows.`);
  } else {
    parts.push(`Order: ${labels.join(", then ")}.`);
    if (order === "no_wait" && deadlineAt != null) {
      parts.push(`${waitedText}, so ${gpLabel} are due clear by ${fmtDayTime(deadlineAt, ctx.tz)}: they do not wait for the city plows, because waiting would miss it.`);
    } else if (ctx.sets.includes(premium)) {
      parts.push(ctx.ridgeForcedBy
        ? `${gpLabel} does not wait for the city plows because ${ctx.ridgeForcedBy}.`
        : `${gpLabel} waits for the city plows, expected about ${fmtDayTime(ctx.cityPlowAt, ctx.tz)}.`);
      if (deadlineAt != null) parts.push(`${waitedText}, so they are due clear by ${fmtDayTime(deadlineAt, ctx.tz)}.`);
    }
  }
  const last = earlier.filter((p) => covers(ctx, p, premium)).sort((a, b) => a.rollAt - b.rollAt).pop();
  if (ctx.sets.includes(premium) && kind === "main" && order === "usual" && last && last.snowStillFalling) {
    const lastName = last.kind === "night" ? "night pass" : last.kind === "priority" ? "priority pass" : "last pass";
    parts.push(`This is the return pass for ${gpLabel}: ${cm(waited.cm)} falls after the ${lastName} rolls at ${fmtDayTime(rolledAt(ctx, last), ctx.tz)}.`);
  }
  const onCall = [...stops.values()].reduce((sum, n) => sum + n, 0);
  if (onCall > 0) parts.push(`${plural(onCall, "on-call stop rides", "on-call stops ride")} on the ${setLabel(ctx.config, ctx.town, "silver_bronze")} leg.`);

  const title = kind === "cleanup" ? `full cleanup, ${labels.join(" then ")}` : labels.join(", then ");
  return makePass(ctx, {
    kind, seq: 1, title, reason: parts.join(" "), tiers: tiersOfSets(ctx, ctx.sets), units,
    // With no tractor at all the pass still comes after the ones before it.
    wantRollAt: Math.max(ctx.event.endAt, clock.floor, ...earlier.map(holdsUntil)), deadlineAt,
    deadlineWorkDoneAt: units.length > 0 ? Math.max(...units.map(premiumDoneAt)) : undefined,
  });
}

// ---- Light event ----------------------------------------------------------

/**
 * Only Platinum is serviced: a pass on the Platinum routes timed backwards
 * from each morning that needs one, or with no such morning one pass when the
 * snow ends, and a return pass when the Platinum trigger falls again after
 * the last of them rolls.
 */
function planLightEvent(ctx: EventCtx, withSlushPass: boolean): PlannedPass[] {
  const set: RouteSet = "platinum";
  const trigger = triggerFor(ctx, set);
  const title = "Platinum only, light event";
  const snowing: WhileSnowing = { passes: [], mornings: [] };
  const mornings = morningsToCheck(ctx, set, trigger);
  for (const morning of mornings) {
    if (morningIsGone(ctx, "platinum_only", morning)) continue;
    const result = settleMorningPass(ctx, pencilMorningPass(ctx, { morning, set, kind: "platinum_only", title, trigger }), snowing.passes);
    snowing.mornings.push(result);
    if (result.kept) snowing.passes.push(result.kept);
  }
  // No wasted pass: a slush pass after the snow has ended is the Platinum pass after the snow.
  const slush = withSlushPass ? planSlushPass(ctx) : null;
  const passes = slush ? withoutMorningsTheSlushPassCovers(ctx, snowing, slush) : snowing.passes;
  const slushIsTheLastPass = slush != null && !slush.snowStillFalling;
  if (slush && slushIsTheLastPass) slushStandsInFor(ctx, slush, "the Platinum pass after the snow");
  if (passes.length === 0 && !slushIsTheLastPass) {
    const clock = clockFor(ctx, passId(ctx, "platinum_only", 1));
    const units: UnitRun[] = [];
    for (const job of ctx.jobs) {
      const legs = legsOf(job, [set]);
      if (legs.length > 0) units.push(placeForward(ctx, clock, job, legs, ctx.event.endAt));
    }
    const reason =
      `Light event: ${cm(ctx.event.planCm)} reaches only the Platinum trigger of ${cm(trigger.cm)}, at ${fmtDayTime(trigger.reachedAt, ctx.tz)}. `
      + `One Platinum pass when the snow ends about ${fmtDayTime(ctx.event.endAt, ctx.tz)}.`;
    passes.push(makePass(ctx, { kind: "platinum_only", seq: 1, title, reason, tiers: ["platinum"], units, wantRollAt: Math.max(ctx.event.endAt, clock.floor) }));
  }
  if (slush) passes.push(slush);
  reviewMornings(ctx, snowing.mornings, passes);

  const last = [...passes].sort((a, b) => rolledAt(ctx, a) - rolledAt(ctx, b))[passes.length - 1];
  const againAt = ctx.curve.whenNewSnowReaches(rolledAt(ctx, last), trigger.cm);
  if (againAt != null) {
    const seq = Math.max(1, ...mornings.map((m) => m.seq)) + 1;
    const clock = clockFor(ctx, passId(ctx, "platinum_only", seq));
    const wantRollAt = Math.max(againAt, holdsUntil(last));
    const units: UnitRun[] = [];
    for (const job of ctx.jobs) {
      const legs = legsOf(job, [set]);
      if (legs.length > 0) units.push(placeForward(ctx, clock, job, legs, wantRollAt));
    }
    const reason = `Another ${cm(trigger.cm)} (the Platinum trigger) falls after the last Platinum pass rolls at ${fmtDayTime(rolledAt(ctx, last), ctx.tz)}: it is down again by ${fmtDayTime(againAt, ctx.tz)}, so Platinum gets a return pass.`;
    passes.push(makePass(ctx, { kind: "platinum_only", seq, title: "Platinum return pass", reason, tiers: ["platinum"], units, wantRollAt: Math.max(wantRollAt, clock.floor) }));
  }
  return passes;
}

// ---- Slush, drift, ridge --------------------------------------------------

/** The freeze that slush has to beat: only when a changeover or rain on snow makes slush and a freeze time is known. */
function slushFreezeAt(config: Config, event: SnowEvent): number | null {
  const slush = event.ice.changeover || event.ice.rainOnSnowMm + EPS >= config.rules.ice.rainOnSnowMm;
  return slush ? firstFreezeAt(event) : null;
}

function firstFreezeAt(event: SnowEvent): number | null {
  const times = [event.temp.flashFreezeAt, event.temp.refreezeAt].filter((t): t is number => t != null);
  return times.length > 0 ? Math.min(...times) : null;
}

/** Every serviced tier cleared of slush before the freeze: each tractor rolls at the freeze less its routes less the buffer, not before now and not before it is free. */
function planSlushPass(ctx: EventCtx): PlannedPass {
  const freezeAt = ctx.slushFreezeAt ?? ctx.event.endAt;
  const { bufferMin } = ctx.config.rules;
  const clock = clockFor(ctx, passId(ctx, "slush_clear", 1));
  const finishBy = floorTo(freezeAt - bufferMin * MINUTE, ROUND_MIN);
  const units: UnitRun[] = [];
  for (const job of ctx.jobs) {
    const legs = legsOf(job, ctx.sets);
    if (legs.length > 0) units.push(placeForward(ctx, clock, job, legs, finishBy - legMinutes(ctx, legs) * MINUTE));
  }
  const reason =
    `Slush has to be gone before the freeze at ${fmtDayTime(freezeAt, ctx.tz)}, and the pass after the snow would not finish by then. `
    + `Each unit rolls at the freeze time less its route time less the ${bufferMin} minute buffer, not before now and not before it is free.`;
  return makePass(ctx, {
    kind: "slush_clear", seq: 1, title: "slush clear before the freeze", reason, tiers: tiersOfSets(ctx, ctx.sets), units,
    wantRollAt: Math.max(finishBy, clock.floor), deadlineAt: freezeAt,
  });
}

/**
 * A slush pass that rolls after the snow has ended has every serviced route
 * under it at their final depth: it is the pass after the snow. Say so, and if it runs Gold +
 * Platinum before the city plows, leave the ridge to a return pass.
 */
function slushStandsInFor(ctx: EventCtx, slush: PlannedPass, what: string): void {
  const premium: RouteSet = "gold_platinum";
  slush.label = `${slush.label}, in place of ${what}`;
  slush.reason += ` It rolls after the snow has ended and covers every serviced tier, so it stands in for ${what}: no second pass over the same routes is planned.`;
  const ranBeforeCity = slush.units.some((u) => u.routes.some((r) => r.set === premium && r.startAt < ctx.cityPlowAt));
  if (ranBeforeCity) ctx.ridgeForcedBy = "the slush had to be cleared before the freeze";
}

/** A forward pass for these route sets, each tractor starting once it is free. */
function planFollowOnPass(ctx: EventCtx, a: { kind: PassKind; sets: RouteSet[]; wantRollAt: number; title: string; reason: string }): PlannedPass {
  const clock = clockFor(ctx, passId(ctx, a.kind, 1));
  const units: UnitRun[] = [];
  for (const job of ctx.jobs) {
    const legs = legsOf(job, a.sets);
    if (legs.length > 0) units.push(placeForward(ctx, clock, job, legs, Math.max(a.wantRollAt, lastBusyEnd(clock.cal, job.unit.id))));
  }
  return makePass(ctx, { kind: a.kind, seq: 1, title: a.title, reason: a.reason, tiers: tiersOfSets(ctx, a.sets), units, wantRollAt: Math.max(a.wantRollAt, clock.floor) });
}

/** Drift touch-up after the wind drops and the last pass is in, unless the last pass already rolls after the wind has dropped. */
function planDriftPass(ctx: EventCtx, passes: PlannedPass[]): PlannedPass | null {
  const { wind } = ctx.event;
  if (wind.drift === "none" || passes.length === 0) return null;
  const lastRollAt = Math.max(...passes.map((p) => p.rollAt));
  const lastFinishAt = Math.max(...passes.map((p) => p.finishAt));
  const gust = wind.maxGustKph != null ? `gusts to ${wind.maxGustKph} km/h` : "strong gusts";
  if (wind.windDropsAt != null && wind.windDropsAt <= lastRollAt) {
    ctx.flags.push({
      level: "warn", code: "DRIFT", town: ctx.town,
      text: `Drifting ${wind.drift} in ${ctx.config.towns[ctx.town].name}: no extra pass needed.`,
      why: `With ${gust}, drifting is ${wind.drift}, but the wind drops about ${fmtDayTime(wind.windDropsAt, ctx.tz)}, before the last pass rolls at ${fmtDayTime(lastRollAt, ctx.tz)}. That pass clears the drifts.`,
    });
    return null;
  }
  const placeholder = wind.windDropsAt == null;
  const wantRollAt = wind.windDropsAt == null ? lastFinishAt + DRIFT_PLACEHOLDER_HOURS * HOUR : Math.max(wind.windDropsAt, lastFinishAt);
  const reason = placeholder
    ? `Drifting is ${wind.drift} with ${gust} and the forecast gives no time for the wind to drop. This touch-up is pencilled in ${DRIFT_PLACEHOLDER_HOURS} hours after the last pass: the time is a placeholder, move it when the wind eases.`
    : `Drifting is ${wind.drift} with ${gust}. The wind drops about ${fmtDayTime(wind.windDropsAt ?? wantRollAt, ctx.tz)}, after the last pass has rolled, so driveways drift back in: touch up once the wind is down and the last pass is finished.`;
  const pass = planFollowOnPass(ctx, { kind: "drift_touchup", sets: ctx.sets, wantRollAt, title: "drift touch-up", reason });
  ctx.flags.push({
    level: "warn", code: "DRIFT", town: ctx.town,
    text: `Drifting ${wind.drift} in ${ctx.config.towns[ctx.town].name}: touch-up pass planned for ${fmtDayTime(pass.rollAt, ctx.tz)}${placeholder ? " (placeholder time)" : ""}.`,
    why: reason,
  });
  return pass;
}

/** The city is running late after a big storm: plan the ridge return for then. */
function ridgeIsHeavy(ctx: EventCtx): boolean {
  return ctx.event.planCm + EPS >= ctx.config.rules.heavyCm;
}

/**
 * Back for the city plow ridge on the Gold + Platinum routes. Only when the
 * last Gold + Platinum leg could not wait for the city, or the event is heavy
 * (cities run late in big storms).
 */
function planRidgeReturn(ctx: EventCtx): PlannedPass | null {
  const set: RouteSet = "gold_platinum";
  if (!ctx.sets.includes(set)) return null;
  const heavy = ridgeIsHeavy(ctx);
  if (!heavy && !ctx.ridgeForcedBy) return null;
  const lateAt = ctx.event.endAt + ctx.config.rules.ridge.lateAfterHours * HOUR;
  const label = setLabel(ctx.config, ctx.town, set);
  const reason = heavy
    ? `Heavy event (${cm(ctx.event.planCm)}): cities run late in big storms, so ${label} get a ridge return once the city has had ${ctx.config.rules.ridge.lateAfterHours} hours after the snow ends (${fmtDayTime(lateAt, ctx.tz)}) and the tractors are free.`
    : `The last ${label} leg ran before the city plows because ${ctx.ridgeForcedBy}. Back for the ridge once the city has been through, expected about ${fmtDayTime(ctx.cityPlowAt, ctx.tz)}, and the tractors are free.`;
  return planFollowOnPass(ctx, { kind: "ridge_return", sets: [set], wantRollAt: heavy ? lateAt : ctx.cityPlowAt, title: "city plow ridge return", reason });
}

// ---- Putting the passes together ------------------------------------------

/**
 * The passes that clear new snow, in planning order: the passes while it
 * snows (morning passes first, storm passes around them), then the slush
 * pass, then the pass after the snow.
 */
function planCorePasses(ctx: EventCtx, withSlushPass: boolean): PlannedPass[] {
  if (ctx.sets.length === 1 && ctx.sets[0] === "platinum") return planLightEvent(ctx, withSlushPass);
  const premium: RouteSet = "gold_platinum";
  const snowing = ctx.storm ? planStormPasses(ctx) : planFirstPasses(ctx);
  const slush = withSlushPass ? planSlushPass(ctx) : null;
  const passes = slush ? withoutMorningsTheSlushPassCovers(ctx, snowing, slush) : [...snowing.passes];
  const lastPremium = passes.filter((p) => covers(ctx, p, premium)).sort((a, b) => a.rollAt - b.rollAt).pop() ?? null;
  if (slush) passes.push(slush);
  reviewMornings(ctx, snowing.mornings, passes);
  if (!ctx.storm) {
    const passTwo = callFinalPass(ctx, "main", clockFor(ctx, passId(ctx, "main", 1)), passes);
    const platinumReturn = planPlatinumReturn(ctx, lastPremium, passTwo.order === "premium_first", passes);
    if (platinumReturn) passes.push(platinumReturn);
  }
  // No wasted pass: a slush pass after the snow has ended is the pass after the snow.
  if (slush && !slush.snowStillFalling) slushStandsInFor(ctx, slush, ctx.storm ? "the full cleanup" : "Pass 2");
  else passes.push(planFinalPass(ctx, ctx.storm ? "cleanup" : "main", passes));
  return passes;
}

/**
 * Does slush need a pass of its own? Not once the freeze has happened. Yes
 * when one has already rolled. Otherwise only when the passes, planned without
 * it, would not be finished before the freeze: tried on a copy so nothing is booked.
 */
function slushNeedsOwnPass(ctx: EventCtx): boolean {
  if (ctx.slushFreezeAt == null) return false;
  if (isUnderWay(ctx, passId(ctx, "slush_clear", 1))) return true;
  if (ctx.slushFreezeAt <= ctx.now) return false;
  const trial: EventCtx = { ...ctx, live: { ...ctx.live, cal: cloneCalendar(ctx.live.cal) }, flags: [], ridgeForcedBy: null, missedMorningAt: null, morningsSpokenFor: new Set() };
  const passes = planCorePasses(trial, false);
  return passes.length > 0 && Math.max(...passes.map((p) => p.finishAt)) > ctx.slushFreezeAt;
}

/** Sort by time, number the labels, and work out how deep the snow is when each pass rolls. */
function finishPasses(ctx: EventCtx, passes: PlannedPass[]): PlannedPass[] {
  const sorted = passes.map((p, i) => ({ p, i })).sort((a, b) => a.p.rollAt - b.p.rollAt || a.i - b.i).map((x) => x.p);
  const lastRolled: Partial<Record<Tier, number>> = {};
  const limit = depthLimit(ctx);
  let worst: PlannedPass | null = null;
  let over = 0;
  sorted.forEach((pass, i) => {
    pass.label = `Pass ${i + 1}: ${pass.label}`;
    const at = rolledAt(ctx, pass);
    let depth = 0;
    for (const tier of pass.tiers) {
      const since = lastRolled[tier];
      depth = Math.max(depth, since == null ? ctx.curve.totalAt(at) : ctx.curve.between(since, at));
      lastRolled[tier] = at;
    }
    pass.depthAtRollCm = round1(depth);
    if (!pass.done && pass.depthAtRollCm > limit) {
      over++;
      if (!worst || pass.depthAtRollCm > worst.depthAtRollCm) worst = pass;
    }
  });
  if (worst != null) {
    const w: PlannedPass = worst;
    ctx.flags.push({
      level: "critical", code: "DEPTH_OVER_LIMIT", town: ctx.town,
      text: `Too deep for one pass: ${w.label} rolls into ${cm(w.depthAtRollCm)} of ${ctx.event.snowType} snow.`,
      why: `${cm(w.depthAtRollCm)} builds up before it rolls at ${fmtDayTime(w.rollAt, ctx.tz)}. The blower limit for ${ctx.event.snowType} snow is ${cm(limit)}. ${plural(over, "pass is", "passes are")} over the limit. Fixes: split routes, add a unit, or start sooner.`,
    });
  }
  return sorted;
}

function planPasses(ctx: EventCtx): PlannedPass[] {
  if (ctx.serviced.length === 0) return [];
  const passes = planCorePasses(ctx, slushNeedsOwnPass(ctx));
  answerForEveryMorning(ctx, passes);
  const drift = planDriftPass(ctx, passes);
  if (drift) passes.push(drift);
  const ridge = planRidgeReturn(ctx);
  if (ridge) passes.push(ridge);
  return finishPasses(ctx, passes);
}


// ---------------------------------------------------------------------------
// Salt and slush
// ---------------------------------------------------------------------------

function saltCall(a: {
  config: Config; now: number; town: TownId; event: SnowEvent | null; outlook: TownOutlook;
  passes: PlannedPass[]; customers: number; slushFreeze: number | null; slushPass: boolean;
}): SaltCall {
  // "Pass 2" on a plain event: the pass after the snow ends, by the number it carries in this plan.
  const afterSnow = a.passes.findIndex((p) => p.kind === "main" || p.kind === "cleanup");
  const lastPassName = afterSnow >= 0 ? `Pass ${afterSnow + 1}` : "the last pass";
  const { config, event, outlook } = a;
  const tz = config.timezone;
  const ice = config.rules.ice;
  const causes: string[] = [];
  const why: string[] = [];
  const standalone = outlook.standaloneIce;
  let freezeAt: number | null = null;
  const noteFreeze = (t: number | null): void => {
    if (t != null) freezeAt = freezeAt == null ? t : Math.min(freezeAt, t);
  };

  const freezingRainMm = Math.max(event ? event.ice.freezingRainMm : 0, standalone ? standalone.freezingRainMm : 0);
  const eventFreezingRain = event != null && event.ice.freezingRainMm + EPS >= ice.freezingRainMm;
  if (eventFreezingRain || (standalone != null && (standalone.freezingRainMm > 0 || standalone.refreezeAt == null))) {
    causes.push("freezing_rain");
    why.push(`Freezing rain: ${round1(freezingRainMm)} mm (the salt line is ${ice.freezingRainMm} mm).`);
  }
  if (event && event.ice.rainOnSnowMm + EPS >= ice.rainOnSnowMm) {
    causes.push("rain_on_snow");
    why.push(`Rain on new snow: ${round1(event.ice.rainOnSnowMm)} mm (the slush line is ${ice.rainOnSnowMm} mm).`);
  }
  const refreezeAt = event ? event.temp.refreezeAt : null;
  const afterPass = refreezeAt != null && a.passes.some((p) => refreezeAt >= p.rollAt && refreezeAt <= p.finishAt + ice.refreezeWithinHours * HOUR);
  if (afterPass && refreezeAt != null) {
    causes.push("refreeze");
    why.push(`Refreeze about ${fmtDayTime(refreezeAt, tz)}, within ${ice.refreezeWithinHours} hours of a pass.`);
    noteFreeze(refreezeAt);
  } else if (standalone && standalone.refreezeAt != null) {
    causes.push("refreeze");
    why.push(`Refreeze about ${fmtDayTime(standalone.refreezeAt, tz)}.`);
    noteFreeze(standalone.refreezeAt);
  }
  if (event && event.temp.flashFreezeAt != null) {
    causes.push("flash_freeze");
    why.push(`Flash freeze about ${fmtDayTime(event.temp.flashFreezeAt, tz)}.`);
    noteFreeze(event.temp.flashFreezeAt);
  }

  const recommended = causes.length > 0;
  const town = config.towns[a.town].name;
  let applyAt: number | null = null;
  let when = "";
  if (recommended) {
    const rainEndsAt = event && eventFreezingRain ? event.ice.freezingRainEndAt : null;
    const freeze: number | null = freezeAt;
    if (rainEndsAt != null) {
      applyAt = Math.max(rainEndsAt, a.now);
      when = `Apply once the freezing rain ends, about ${fmtDayTime(applyAt, tz)}.`;
    } else if (freeze != null) {
      applyAt = Math.max(freeze - SALT_BEFORE_FREEZE_HOURS * HOUR, a.now);
      when = `Apply about ${fmtDayTime(applyAt, tz)}, ${SALT_BEFORE_FREEZE_HOURS} hour before the freeze.`;
    } else {
      when = causes.includes("freezing_rain")
        ? "The forecast gives no end time for the freezing rain: apply once it stops."
        : "The forecast gives no freeze time: apply once the rain stops and before temperatures drop.";
    }
  }

  let slushNote = "";
  if (a.slushFreeze != null) {
    const by = fmtDayTime(a.slushFreeze, tz);
    if (a.passes.length === 0) slushNote = ` Slush will freeze about ${by}: no tier is in service, so no slush pass is planned.`;
    else if (a.slushPass) slushNote = ` Slush has to be cleared before it freezes about ${by}: a slush clear pass is planned for that.`;
    else if (a.slushFreeze <= a.now) slushNote = ` Slush froze about ${by}. That is past, so no slush pass is planned: treat what is left as ice.`;
    else slushNote = ` Slush has to be cleared before it freezes about ${by}: ${lastPassName} already finishes before then, so no extra pass is needed.`;
  }

  const reason = recommended
    ? `${why.join(" ")} ${when} ${plural(a.customers, "salt add-on customer", "salt add-on customers")} in ${town}.${slushNote}`
    : `No ice in the forecast for ${town}: no salt call.${slushNote}`;
  return { recommended, causes, applyAt, customers: a.customers, reason, slushClearBy: a.slushFreeze };
}

function iceFlags(config: Config, now: number, town: TownId, event: SnowEvent | null, salt: SaltCall, slushPass: PlannedPass | null, hasPasses: boolean): Flag[] {
  const flags: Flag[] = [];
  const tz = config.timezone;
  const name = config.towns[town].name;
  if (salt.recommended) {
    flags.push({
      level: "warn", code: "SALT_CALL", town,
      text: `Salt call for ${name}: ${plural(salt.customers, "add-on customer", "add-on customers")}${salt.applyAt != null ? `, apply about ${fmtDayTime(salt.applyAt, tz)}` : ""}.`,
      why: salt.reason,
    });
    const minC = event ? event.temp.minC : null;
    if (minC != null && minC < config.rules.ice.saltWorksDownToC) {
      flags.push({
        level: "info", code: "SALT_TOO_COLD", town,
        text: `Too cold for plain rock salt in ${name}: use treated salt or grit.`,
        why: `The low is ${round1(minC)} C. Rock salt works down to about ${config.rules.ice.saltWorksDownToC} C.`,
      });
    }
  }
  if (salt.slushClearBy != null) {
    const by = fmtDayTime(salt.slushClearBy, tz);
    const tooLate = slushPass != null && slushPass.late && !slushPass.done;
    let text = `Clear slush in ${name} before it freezes about ${by}.`;
    let why: string;
    if (!hasPasses) why = `A changeover or rain on snow makes slush, and it freezes about ${by}. No tier is in service on this plan, so nothing is planned to clear it.`;
    else if (!slushPass && salt.slushClearBy <= now) {
      text = `Slush in ${name} froze about ${by}.`;
      why = `A changeover or rain on snow made slush, and it froze about ${by}. That is past, so no slush pass is planned: treat what is left as ice.`;
    } else if (!slushPass) why = `A changeover or rain on snow makes slush, and it freezes about ${by}. The pass after the snow already finishes before then, so no extra pass is needed.`;
    else if (slushPass.late) {
      if (tooLate) text = `Slush in ${name} cannot be cleared before it freezes about ${by}.`;
      why = `A changeover or rain on snow makes slush, and it freezes about ${by}. The slush clear pass cannot finish until ${fmtDayTime(slushPass.finishAt, tz)}, ${fmtDuration(slushPass.lateByMin)} after the freeze: start it sooner by hand, split routes or add a unit.`;
    } else why = `A changeover or rain on snow makes slush, and it freezes about ${by}. The slush clear pass rolls at ${fmtDayTime(slushPass.rollAt, tz)} and finishes at ${fmtDayTime(slushPass.finishAt, tz)}.`;
    flags.push({ level: tooLate ? "critical" : "warn", code: "SLUSH_BEFORE_FREEZE", town, text, why });
  }
  return flags;
}

// ---------------------------------------------------------------------------
// Walkways
// ---------------------------------------------------------------------------

/** Shovellers follow the tractors on the first driveway pass, a set time behind, so the driveway is open when they arrive. */
function walkwayRuns(config: Config, town: TownId, event: SnowEvent | null, passes: PlannedPass[], storm: boolean): WalkwayRun[] {
  const tz = config.timezone;
  const rules = config.walkways;
  return rules.routes.filter((w) => w.town === town).map((w): WalkwayRun => {
    const off = { routeId: w.id, name: w.name, town, serviced: false, reportAt: null, startAt: null, finishAt: null, minutes: null, stops: w.stops };
    if (!event) return { ...off, reason: "No snow event: no walkway run." };
    if (event.planCm + EPS < rules.triggerCm) {
      return { ...off, reason: `${cm(event.planCm)} likely, under the walkway trigger of ${cm(rules.triggerCm)}: no walkway run.` };
    }
    const anchor = passes[0];
    if (!anchor) {
      return { ...off, reason: `${cm(event.planCm)} reaches the walkway trigger of ${cm(rules.triggerCm)}, but no driveway pass is planned to follow: no walkway run.` };
    }
    const minutes = walkwayMinutes(w);
    const startAt = anchor.rollAt + rules.startAfterRollMin * MINUTE;
    const afterSnow = passes.find((p) => p.kind === "cleanup") ?? passes.find((p) => p.kind === "slush_clear" && !p.snowStillFalling);
    const second = storm && afterSnow
      ? ` On a heavy or long event a second walkway visit goes with the ${afterSnow.kind === "cleanup" ? "cleanup pass" : "slush clear pass"}.`
      : "";
    return {
      routeId: w.id, name: w.name, town, serviced: true,
      reportAt: startAt - config.rules.reportBeforeRollMin * MINUTE,
      startAt,
      finishAt: ceilTo(startAt + minutes * MINUTE, ROUND_MIN),
      minutes,
      stops: w.stops,
      reason: `${cm(event.planCm)} is at or over the walkway trigger of ${cm(rules.triggerCm)}. Shovellers start at ${fmtDayTime(startAt, tz)}, ${rules.startAfterRollMin} minutes after the tractors roll on ${anchor.label}, so driveways are open when they arrive.${second}`,
    };
  });
}

// ---------------------------------------------------------------------------
// Status, headline, confidence
// ---------------------------------------------------------------------------

function phaseOf(config: Config, now: number, event: SnowEvent | null): Phase {
  if (!event) return "clear";
  if (event.startAt <= now) return "happening";
  return event.startAt - now <= config.rules.imminentHours * HOUR ? "imminent" : "watch";
}

function statusOf(verdicts: TierVerdict[], phase: Phase, saltRecommended: boolean): Status {
  if (verdicts.some((v) => v.serviced)) return phase === "watch" ? "STANDBY" : "GO";
  if (verdicts.some((v) => v.highCrossesOnly) || saltRecommended) return "STANDBY";
  return "STAND_DOWN";
}

function describeStatus(a: {
  config: Config; now: number; town: TownId; status: Status; phase: Phase; event: SnowEvent | null;
  verdicts: TierVerdict[]; passes: PlannedPass[]; salt: SaltCall;
}): { headline: string; statusReason: string } {
  const { config, event, verdicts } = a;
  const tz = config.timezone;
  const name = config.towns[a.town].name;
  const hours = config.rules.imminentHours;
  if (!event) {
    if (a.status === "STANDBY") {
      return { headline: `${name} STANDBY: no plowable snow, but ice is expected.`, statusReason: `STANDBY: no plowable snow, but ice calls for salt. ${a.salt.reason}` };
    }
    return {
      headline: `${name} STAND DOWN: nothing to plow.`,
      statusReason: `STAND DOWN: no snow event for ${name} in the next ${config.rules.horizonHours} hours.`,
    };
  }
  const total = `${cm(event.planCm)} likely by ${fmtDayTime(event.endAt, tz)}`;
  const serviced = verdicts.filter((v) => v.serviced);
  if (serviced.length > 0) {
    // Name the hardest trigger that is reached: the plan covers everything up to it.
    const top = serviced.reduce((best, v) => (v.triggerCm > best.triggerCm ? v : best), serviced[0]);
    const trigger = `${cap(top.tier)} trigger is ${cm(top.triggerCm)}`;
    const next = a.passes.find((p) => !p.done);
    const roll = next ? ` Next: ${next.label}, rolling ${fmtDayTime(next.rollAt, tz)}.` : "";
    if (a.status === "GO") {
      const timing = a.phase === "happening"
        ? (event.endAt <= a.now ? "The snow has ended and passes remain." : "The snow has started.")
        : `The snow starts about ${fmtDayTime(event.startAt, tz)}, inside the ${hours} hour window.`;
      return { headline: `${name} GO: ${cm(event.planCm)}.${roll}`, statusReason: `GO: ${total}, ${trigger}. ${timing}` };
    }
    return {
      headline: `${name} STANDBY: ${cm(event.planCm)} from ${fmtDayTime(event.startAt, tz)}.${roll}`,
      statusReason: `STANDBY: ${total}, ${trigger}, but the snow does not start until ${fmtDayTime(event.startAt, tz)}, more than ${hours} hours out. The passes below are a watch plan.`,
    };
  }
  const lowest = verdicts.reduce<TierVerdict | null>((best, v) => (best == null || v.triggerCm < best.triggerCm ? v : best), null);
  const under = lowest ? `under the lowest trigger of ${cm(lowest.triggerCm)} (${cap(lowest.tier)})` : "and no tier is sold here";
  const crossing = verdicts.filter((v) => v.highCrossesOnly);
  if (crossing.length > 0) {
    const first = crossing.reduce((best, v) => (v.triggerCm < best.triggerCm ? v : best), crossing[0]);
    return {
      headline: `${name} STANDBY: ${cm(event.planCm)} likely, ${cm(event.totalCm.high)} possible.`,
      statusReason: `STANDBY: ${total}, ${under}, but the high estimate of ${cm(event.totalCm.high)} reaches the ${cap(first.tier)} trigger of ${cm(first.triggerCm)}. No passes are planned yet.`,
    };
  }
  if (a.status === "STANDBY") {
    return {
      headline: `${name} STANDBY: no plowable snow, but ice is expected.`,
      statusReason: `STANDBY: ${total}, ${under}, but ice calls for salt. ${a.salt.reason}`,
    };
  }
  return {
    headline: `${name} STAND DOWN: ${cm(event.planCm)} likely, not enough to plow.`,
    statusReason: `STAND DOWN: ${total} (${cm(event.totalCm.high)} at the high end), ${under}.`,
  };
}

function confidenceOf(config: Config, town: TownId, event: SnowEvent | null, outlook: TownOutlook): { score: number; level: Level; reasons: string[] } {
  if (event) return { score: event.confidence.score, level: event.confidence.level, reasons: [...event.confidence.reasons] };
  const name = config.towns[town].name;
  if (outlook.sourcesUsed.length === 0) return { score: 0, level: "low", reasons: [`No forecast data came in for ${name}: this is not an all clear.`] };
  return {
    score: SCORE_SOURCES_SHOW_NOTHING, level: "high",
    reasons: [`${plural(outlook.sourcesUsed.length, "source is", "sources are")} in for ${name} and none shows a snow event in the next ${config.rules.horizonHours} hours.`],
  };
}

// ---------------------------------------------------------------------------
// Town flags
// ---------------------------------------------------------------------------

function forecastFlags(config: Config, town: TownId, event: SnowEvent | null, outlook: TownOutlook, verdicts: TierVerdict[]): Flag[] {
  const flags: Flag[] = [];
  const name = config.towns[town].name;
  const crossing = verdicts.filter((v) => v.highCrossesOnly);
  if (event && crossing.length > 0) {
    flags.push({
      level: "warn", code: "HIGH_CROSSES_TRIGGER", town,
      text: `${listWords(crossing.map((v) => cap(v.tier)))} in ${name} could still trigger on the high estimate.`,
      why: `The plan number is ${cm(event.planCm)} but the high estimate is ${cm(event.totalCm.high)}. ${crossing.map((v) => `${cap(v.tier)} triggers at ${cm(v.triggerCm)}`).join(", ")}.`,
    });
  }
  if (event && event.disagree) {
    const totals = event.sources.map((s) => `${s.label} says ${cm(s.totalCm)}`).join(", ");
    flags.push({
      level: "warn", code: "SOURCES_DISAGREE", town,
      text: `Forecast sources disagree for ${name}: planning for the higher number.`,
      why: `${totals || "The sources are far apart"}. Planning for the higher: ${cm(event.planCm)}.`,
    });
  }
  if (event && event.confidence.level === "low") {
    flags.push({
      level: "warn", code: "LOW_CONFIDENCE", town,
      text: `Low confidence in the ${name} forecast: check again before committing crews.`,
      why: `Confidence score ${event.confidence.score} out of 100. ${event.confidence.reasons.join(" ")}`.trim(),
    });
  }
  if (outlook.missingSecondOpinion) {
    flags.push({
      level: "info", code: "NO_SECOND_OPINION", town,
      text: `No second opinion for ${name}: only the primary forecast is in.`,
      why: `The independent source did not come in, so nothing checks the primary forecast. ${plural(outlook.sourcesUsed.length, "source", "sources")} used.`,
    });
  }
  return flags;
}

function fleetFlags(config: Config, town: TownId, fleet: Fleet, down: string[], passes: PlannedPass[], hasWork: boolean): Flag[] {
  const flags: Flag[] = [];
  const name = config.towns[town].name;
  if (fleet.breakdown) {
    const cover = fleet.jobs[town].map((j) => `${j.unit.id} covers ${j.slot}`);
    flags.push({
      level: "warn", code: "BREAKDOWN", town,
      text: `Breakdown plan for ${name}: ${cover.length > 0 ? cover.join(", ") : "no working tractor"}.`,
      why: `${listWords(down)} ${down.length === 1 ? "is" : "are"} down, so the breakdown route set is in use. ${cover.length > 0 ? `${cover.join(", ")}.` : `Nobody is left to cover ${name}.`}`,
    });
    for (const s of fleet.short.filter((x) => x.town === town)) {
      flags.push({
        level: "critical", code: "UNIT_SHORT", town,
        text: s.unit
          ? `Short a tractor in ${name}: ${s.unit} runs the ${s.slot} routes on top of its own.`
          : `No working tractor is left for the ${s.slot} routes in ${name}.`,
        why: s.unit
          ? `No tractor was left for slot ${s.slot}. ${s.unit} has the least route time, so it takes ${s.slot} as well and runs the routes one after another. Expect late finishes: bring in another unit or the plow truck.`
          : `${listWords(down)} ${down.length === 1 ? "is" : "are"} down and nothing is left for slot ${s.slot}. Bring in another unit or the plow truck.`,
      });
    }
  }
  // Not set up: a route that takes no time, or one with no driveways and no total time (its minutes would be the yard drive alone).
  const notSetUp = (run: RouteRun): boolean => {
    if (run.minutes <= 0) return true;
    const route = config.routes.find((r) => r.id === run.routeId);
    return route != null && routeStops(route) === 0 && route.totalMinutes == null;
  };
  const blank = new Set<string>();
  for (const pass of passes) for (const u of pass.units) for (const r of u.routes) if (notSetUp(r)) blank.add(r.name);
  // Tractors are assigned but no pass has a run: the route table has nothing for them. (No tractor at all is UNIT_SHORT, not this.)
  if (hasWork && fleet.jobs[town].length > 0 && passes.every((p) => p.units.length === 0)) blank.add(`every route in ${name}`);
  if (blank.size > 0) {
    flags.push({
      level: "critical", code: "ROUTES_NOT_SET", town,
      text: `Routes not set up in ${name}: the times in this plan cannot be trusted.`,
      why: `These routes have no stops or times yet, so the plan has nothing real to time them with: ${[...blank].join(", ")}. Fill in the route table.`,
    });
  }
  return flags;
}

const LEVEL_ORDER: Record<Flag["level"], number> = { critical: 0, warn: 1, info: 2 };
/** Most serious first, otherwise in the order they were raised. */
function sortFlags(flags: Flag[]): Flag[] {
  return flags.map((f, i) => ({ f, i })).sort((a, b) => LEVEL_ORDER[a.f.level] - LEVEL_ORDER[b.f.level] || a.i - b.i).map((x) => x.f);
}

// ---------------------------------------------------------------------------
// One town
// ---------------------------------------------------------------------------

type TownArgs = {
  input: PlanInput;
  town: TownId;
  fleet: Fleet;
  calendar: Calendar;
  /** On-call stops each tractor takes in this town. */
  onCall: Map<string, number>;
};

/**
 * Passes that count as started, with the roll time each was first planned
 * for: a pinned roll at or before now, or the pinned roll of a pass already
 * done. A pinned roll still to come is ignored: that pass is free to move.
 */
function startedRolls(input: PlanInput): Map<string, number> {
  const done = new Set(input.donePassIds);
  const started = new Map<string, number>();
  for (const [id, rollAt] of Object.entries(input.pinnedRolls ?? {})) {
    if (Number.isFinite(rollAt) && (rollAt <= input.now || done.has(id))) started.set(id, rollAt);
  }
  return started;
}

/** The pass on-call stops ride on: Pass 2 or the cleanup pass, while it is still to do. */
function onCallCarrier(passes: PlannedPass[]): PlannedPass | null {
  return passes.find((p) => (p.kind === "main" || p.kind === "cleanup") && !p.done) ?? null;
}

/** On-call stops are booked and nothing in the plan can carry them: say so instead of dropping them. */
function onCallNoPassFlag(config: Config, town: TownId, booked: number, passes: PlannedPass[], light: boolean): Flag {
  const name = config.towns[town].name;
  let because: string;
  if (passes.length === 0) because = "No pass is planned.";
  else if (light) because = "Only Platinum is serviced on this plan, and on-call stops ride on the Silver + Bronze leg of the pass after the snow.";
  else if (passes.some((p) => p.kind === "slush_clear" && !p.snowStillFalling)) because = "The slush clear pass stands in for the pass after the snow and has to beat the freeze, so it takes no extra stops.";
  else because = "The pass after the snow is already done.";
  return {
    level: "warn", code: "ON_CALL_NO_PASS", town,
    text: `${plural(booked, "on-call stop is", "on-call stops are")} booked in ${name} and no pass in this plan can take them.`,
    why: `${because} Plan these stops by hand or call the customers.`,
  };
}

/** What a heavy or long event actually got, in words: "2 storm passes while it snows, 1 morning deadline pass and a full cleanup after the snow". */
function stormPlanInWords(config: Config, town: TownId, passes: PlannedPass[]): string {
  const storms = passes.filter((p) => p.kind === "storm");
  const premiumOnly = storms.filter((p) => !p.tiers.some((t) => SET_TIERS.silver_bronze.includes(t))).length;
  const mornings = passes.filter((p) => p.kind === "night").length;
  const parts: string[] = [];
  if (storms.length === 0) parts.push("no storm pass fits while it snows");
  else {
    const only = premiumOnly > 0 ? ` (${premiumOnly} for ${setLabel(config, town, "gold_platinum")} only)` : "";
    parts.push(`${plural(storms.length, "storm pass", "storm passes")} while it snows${only}`);
  }
  if (mornings > 0) parts.push(plural(mornings, "morning deadline pass", "morning deadline passes"));
  if (passes.some((p) => p.kind === "cleanup")) parts.push("a full cleanup after the snow");
  else if (passes.some((p) => p.kind === "slush_clear" && !p.snowStillFalling)) parts.push("a slush clear pass in place of the cleanup");
  return listWords(parts);
}

/** Plan one candidate event for a town. The caller decides whether this is the event to show. */
function planEvent(a: TownArgs, event: SnowEvent | null, laterEvents: SnowEvent[]): TownPlan {
  const { input, town, fleet } = a;
  const { config, now } = input;
  const tz = config.timezone;
  const outlook = input.outlooks[town];
  const verdicts = tierVerdicts(config, town, event);
  const serviced = verdicts.filter((v) => v.serviced).map((v) => v.tier);
  const flags: Flag[] = [];
  let passes: PlannedPass[] = [];
  let ridge: TownPlan["ridge"] = { cityPlowExpectedAt: null, returnPass: false, note: "No passes planned, so there is no city plow ridge to watch." };
  let storm = false;
  let slushFreeze: number | null = null;

  if (event) {
    slushFreeze = slushFreezeAt(config, event);
    const light = serviced.length === 1 && serviced[0] === "platinum";
    const allSets: RouteSet[] = ["gold_platinum", "silver_bronze"];
    const sets: RouteSet[] = light ? ["platinum"] : allSets.filter((s) => SET_TIERS[s].some((t) => serviced.includes(t)));
    const heavy = event.planCm + EPS >= config.rules.heavyCm;
    const long = event.durationHours >= config.rules.longEventHours;
    storm = !light && serviced.length > 0 && (heavy || long);
    const ctx: EventCtx = {
      now, config, tz, town, event, serviced, sets, storm,
      jobs: fleet.jobs[town],
      curve: snowCurve(event, now),
      live: { cal: a.calendar, floor: now, pinned: false },
      done: new Set(input.donePassIds),
      pinned: startedRolls(input),
      onCallByUnit: a.onCall,
      flags,
      cityPlowAt: event.endAt + config.rules.ridge.cityPlowHoursAfterEnd[town] * HOUR,
      slushFreezeAt: slushFreeze,
      ridgeForcedBy: null,
      missedMorningAt: null,
      morningsSpokenFor: new Set(),
    };
    passes = planPasses(ctx);

    if (passes.length > 0) {
      const lateAt = event.endAt + config.rules.ridge.lateAfterHours * HOUR;
      const ridgePass = passes.find((p) => p.kind === "ridge_return") ?? null;
      const cityText = `The city is expected to finish plowing about ${fmtDayTime(ctx.cityPlowAt, tz)}, ${config.rules.ridge.cityPlowHoursAfterEnd[town]} hours after the snow ends.`;
      const gpLabel = setLabel(config, town, "gold_platinum");
      let plan: string;
      if (ridgePass) plan = `A ridge return pass for ${gpLabel} is planned for ${fmtDayTime(ridgePass.rollAt, tz)}.`;
      else if (light) plan = "The Platinum pass does not wait for the city: watch for a ridge afterwards.";
      else if (sets.includes("gold_platinum")) plan = `The ${gpLabel} leg of the last pass waits for the city, so the ridge is cleared on that leg.`;
      else plan = "Every pass includes the ridge at the end of the driveway as it stands when the tractor is there.";
      ridge = { cityPlowExpectedAt: ctx.cityPlowAt, returnPass: ridgePass != null, note: `${cityText} ${plan}` };
      flags.push({
        level: "info", code: "RIDGE_WATCH", town,
        text: `If the city has not plowed by ${fmtDayTime(lateAt, tz)}, plan a ridge return pass.`,
        why: `The snow ends about ${fmtDayTime(event.endAt, tz)}. The city usually finishes ${config.rules.ridge.cityPlowHoursAfterEnd[town]} hours later and counts as late after ${config.rules.ridge.lateAfterHours} hours.`,
      });
      if (storm) {
        const because = [
          ...(heavy ? [`${cm(event.planCm)} is at or over the heavy line of ${cm(config.rules.heavyCm)}`] : []),
          ...(long ? [`${event.durationHours} hours of snow is at or over the long event line of ${config.rules.longEventHours} hours`] : []),
        ];
        const planned = stormPlanInWords(config, town, passes);
        flags.push({
          level: "warn", code: "HEAVY_EVENT", town,
          text: `Heavy event in ${config.towns[town].name}: ${planned}.`,
          why: `${because.join(" and ")}. Storm passes roll as often as the fleet can manage around the passes timed back from each morning. This plan has ${planned}.`,
        });
      }
    } else if (event.wind.drift !== "none") {
      flags.push({
        level: "warn", code: "DRIFT", town,
        text: `Drifting ${event.wind.drift} in ${config.towns[town].name}, with no pass planned.`,
        why: `${cm(event.planCm)} is under every trigger, but ${event.wind.maxGustKph != null ? `gusts to ${event.wind.maxGustKph} km/h` : "strong gusts"} can drift it deeper on exposed driveways. Check them by eye.`,
      });
    }
  }

  const booked = input.onCall.filter((b: OnCallBooking) => b.town === town).length;
  if (booked > 0 && !onCallCarrier(passes)) {
    flags.push(onCallNoPassFlag(config, town, booked, passes, serviced.length === 1 && serviced[0] === "platinum"));
  }

  const slushPass = passes.find((p) => p.kind === "slush_clear") ?? null;
  const salt = saltCall({
    config, now, town, event, outlook, passes, customers: input.saltCustomers[town] ?? 0,
    slushFreeze, slushPass: slushPass != null,
  });
  flags.push(...iceFlags(config, now, town, event, salt, slushPass, passes.length > 0));
  flags.push(...forecastFlags(config, town, event, outlook, verdicts));
  flags.push(...fleetFlags(config, town, fleet, input.down, passes, serviced.length > 0));

  const phase = phaseOf(config, now, event);
  const status = statusOf(verdicts, phase, salt.recommended);
  const words = describeStatus({ config, now, town, status, phase, event, verdicts, passes, salt });
  return {
    town, status, phase,
    headline: words.headline,
    statusReason: words.statusReason,
    event,
    laterEvents,
    tiers: tierCalls(verdicts, event, passes),
    passes,
    salt,
    ridge,
    walkways: walkwayRuns(config, town, event, passes, storm),
    onCallCapacity: 0,
    flags: sortFlags(flags),
    confidence: confidenceOf(config, town, event, outlook),
  };
}

/**
 * Pick the town's event and plan it: the first event, in time order, that
 * still has work. An event has work when its plan depth reaches a trigger and
 * its passes are not all done, or when only its high estimate reaches a
 * trigger and it is not over yet. With no such event the town stands down and
 * shows the largest event still to come, if there is one.
 */
function planTown(a: TownArgs): TownPlan {
  const { input, town } = a;
  const events = [...input.outlooks[town].events].sort((x, y) => x.startAt - y.startAt);
  const finished = new Set<string>();
  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    const verdicts = tierVerdicts(input.config, town, event);
    const reaches = verdicts.some((v) => v.serviced);
    const mayReach = verdicts.some((v) => v.highCrossesOnly) && event.endAt > input.now;
    if (!reaches && !mayReach) continue;
    // Done passes book nothing, so an event that turns out to be finished leaves the calendar as it was.
    const plan = planEvent(a, event, events.slice(i + 1));
    if (plan.passes.length > 0 && plan.passes.every((p) => p.done)) {
      finished.add(event.id);
      continue;
    }
    return plan;
  }
  const upcoming = events.filter((e) => e.endAt > input.now && !finished.has(e.id));
  const largest = upcoming.reduce<SnowEvent | null>((best, e) => (best == null || e.planCm > best.planCm ? e : best), null);
  return planEvent(a, largest, largest ? events.slice(events.indexOf(largest) + 1) : []);
}

// ---------------------------------------------------------------------------
// 4. Crew: shifts, fatigue, second crew
// ---------------------------------------------------------------------------

function unitShifts(config: Config, towns: Record<TownId, TownPlan>): ShiftPlan[] {
  const reportMin = config.rules.reportBeforeRollMin;
  const shifts: ShiftPlan[] = [];
  for (const unit of config.units) {
    let minutes = 0;
    let reports = 0;
    let reportAt = Number.POSITIVE_INFINITY;
    let endAt = 0;
    let town: TownId | null = null;
    for (const t of TOWNS) {
      for (const pass of towns[t].passes) {
        const runs = pass.units.filter((u) => u.unit === unit.id);
        if (runs.length === 0) continue;
        reports++;
        if (town == null || t === unit.town) town = t;
        for (const run of runs) {
          minutes += run.minutes;
          reportAt = Math.min(reportAt, run.rollAt - reportMin * MINUTE);
          endAt = Math.max(endAt, run.finishAt);
        }
      }
    }
    if (town == null) continue;
    const hours = round1((minutes + reports * reportMin) / 60);
    const limitHours = shiftLimitHours(unit, config);
    shifts.push({ who: unit.id, town, reportAt, endAt, hours, limitHours, overLimit: hours > limitHours });
  }
  return shifts;
}

function walkwayShifts(config: Config, towns: Record<TownId, TownPlan>): ShiftPlan[] {
  const shifts: ShiftPlan[] = [];
  const limitHours = shiftLimitHours({ maxShiftHours: config.walkways.maxShiftHours }, config);
  for (const t of TOWNS) {
    for (const w of towns[t].walkways) {
      if (!w.serviced || w.reportAt == null || w.finishAt == null || w.minutes == null) continue;
      const hours = round1((w.minutes + config.rules.reportBeforeRollMin) / 60);
      shifts.push({ who: `shovel:${w.routeId}`, town: t, reportAt: w.reportAt, endAt: w.finishAt, hours, limitHours, overLimit: hours > limitHours });
    }
  }
  return shifts;
}

/** Shifts, the flags they raise for each town, and the second crew or rest call. */
function planCrew(config: Config, towns: Record<TownId, TownPlan>): { crew: CrewPlan; flags: Record<TownId, Flag[]> } {
  const tz = config.timezone;
  const shifts = [...unitShifts(config, towns), ...walkwayShifts(config, towns)];
  const flags: Record<TownId, Flag[]> = { petawawa: [], pembroke: [] };
  const needs: string[] = [];
  const rests: string[] = [];

  /** "TR1" for a tractor, "Petawawa walkways crew" for shovellers. */
  const nameOf = (who: string): string => {
    const walk = config.walkways.routes.find((w) => `shovel:${w.id}` === who);
    return walk ? `${walk.name} crew` : who;
  };

  for (const s of shifts.filter((x) => x.overLimit)) {
    const who = nameOf(s.who);
    flags[s.town].push({
      level: "warn", code: "SHIFT_OVER_LIMIT", town: s.town,
      text: `${who} is planned for ${s.hours} hours, over the ${s.limitHours} hour limit.`,
      why: `${who} reports at ${fmtDayTime(s.reportAt, tz)} and is not done until ${fmtDayTime(s.endAt, tz)}: ${s.hours} working hours against a limit of ${s.limitHours}. Plan a relief operator.`,
    });
    needs.push(`${who} is planned for ${s.hours} hours against a limit of ${s.limitHours}`);
  }

  for (const t of TOWNS) {
    const plan = towns[t];
    const event = plan.event;
    if (!event || !event.followUp.likely || plan.passes.length === 0) continue;
    const name = config.towns[t].name;
    const follow = event.followUp;
    const gapHours = follow.gapHours ?? (follow.startAt != null ? round1((follow.startAt - event.endAt) / HOUR) : null);
    const townShifts = shifts.filter((s) => s.town === t);
    const planned = townShifts.length > 0
      ? `Hours already planned: ${townShifts.map((s) => `${nameOf(s.who)} ${s.hours}`).join(", ")}.`
      : "No shifts are planned yet.";
    const starts = follow.startAt != null ? `starting ${fmtDayTime(follow.startAt, tz)}` : "start time not known yet";
    flags[t].push({
      level: "warn", code: "FATIGUE", town: t,
      text: `A follow-up event is likely in ${name}${follow.cm != null ? `, about ${cm(follow.cm)}` : ""}, ${starts} (${follow.chancePct}% chance).`,
      why: `${gapHours != null ? `It starts ${gapHours} hours after this event ends.` : "The gap to it is not known yet."} ${planned}`,
    });
    if (gapHours != null && gapHours < config.rules.secondCrewGapHours) {
      needs.push(`${name}: the next event starts ${gapHours} hours after this one ends, inside the ${config.rules.secondCrewGapHours} hour second crew line`);
    } else if (follow.startAt != null) {
      const homeBy = follow.startAt - config.rules.restHours * HOUR;
      rests.push(`Send operators home by ${fmtDayTime(homeBy, tz)} in ${name}: the next event starts ${fmtDayTime(follow.startAt, tz)} and they need ${config.rules.restHours} hours of rest.`);
    } else {
      rests.push(`Send operators home to rest once ${name} is done: a follow-up event is likely but has no start time yet.`);
    }
  }

  let secondCrew: CrewPlan["secondCrew"];
  if (needs.length > 0) secondCrew = { needed: true, reason: `Second crew needed. ${needs.join(". ")}.` };
  else if (rests.length > 0) secondCrew = { needed: false, reason: rests.join(" ") };
  else secondCrew = { needed: false, reason: "No second crew needed: no follow-up event is likely and every shift is inside its limit." };
  return { crew: { shifts, secondCrew }, flags };
}

// ---------------------------------------------------------------------------
// On-call stops: how many fit, and which tractor takes them
// ---------------------------------------------------------------------------

/** Why no on-call stop can be recommended in a town right now. Null when they can. */
function onCallClosedBecause(plan: TownPlan): string | null {
  if (plan.status === "STAND_DOWN") return "Nothing is being plowed.";
  if (plan.flags.some((f) => f.code === "ROUTES_NOT_SET")) return "The routes are not set up, so the times in this plan cannot be trusted.";
  if (plan.passes.some((p) => p.late) || plan.flags.some((f) => f.code === "LATE_FOR_7AM")) return "A pass is already late.";
  return null;
}

/**
 * Minutes an on-call stop can add to a tractor's Silver + Bronze leg before
 * its next Gold + Platinum leg would start later than planned: the waiting
 * time between the two. With no Gold + Platinum leg after it there is no limit.
 */
function slackBeforeNextPremiumLeg(towns: Record<TownId, TownPlan>, carrier: PlannedPass, unit: string): number {
  const isPremium = (r: RouteRun): boolean => r.set !== "silver_bronze";
  const run = carrier.units.find((u) => u.unit === unit);
  if (!run || run.routes.length === 0) return 0;
  const rideOn = Math.max(0, run.routes.findIndex((r) => r.set === "silver_bronze"));
  let slackMs = 0;
  for (let i = rideOn + 1; i < run.routes.length; i++) {
    slackMs += run.routes[i].startAt - run.routes[i - 1].finishAt;
    if (isPremium(run.routes[i])) return slackMs / MINUTE;
  }
  // The tractor's later runs, in either town.
  const later = TOWNS.flatMap((t) => towns[t].passes.filter((p) => !p.done).flatMap((p) => p.units))
    .filter((u) => u.unit === unit && u !== run && u.rollAt >= run.finishAt)
    .sort((a, b) => a.rollAt - b.rollAt);
  let freeAt = run.finishAt;
  for (const next of later) {
    slackMs += Math.max(0, next.rollAt - freeAt);
    for (let i = 0; i < next.routes.length; i++) {
      if (i > 0) slackMs += next.routes[i].startAt - next.routes[i - 1].finishAt;
      if (isPremium(next.routes[i])) return slackMs / MINUTE;
    }
    freeAt = next.finishAt;
  }
  return Number.POSITIVE_INFINITY;
}

type OnCallRoom = { unit: string; stops: number };

/**
 * How many on-call stops each tractor can take on Pass 2 or the cleanup pass:
 * what fits in its shift limit, before a likely follow-up event starts, and
 * without making any Gold + Platinum leg start later than planned.
 */
function onCallRooms(a: {
  towns: Record<TownId, TownPlan>; town: TownId; carrier: PlannedPass; shifts: ShiftPlan[];
  shiftLeftMin: Map<string, number>; minPerStop: number;
}): OnCallRoom[] {
  const event = a.towns[a.town].event;
  const followUpAt = event && event.followUp.likely ? event.followUp.startAt : null;
  const rooms: OnCallRoom[] = [];
  for (const unit of new Set(a.carrier.units.map((u) => u.unit))) {
    const shift = a.shifts.find((s) => s.who === unit);
    if (!shift) continue;
    let roomMin = a.shiftLeftMin.get(unit) ?? 0;
    if (followUpAt != null) roomMin = Math.min(roomMin, Math.floor((followUpAt - shift.endAt) / MINUTE));
    roomMin = Math.min(roomMin, slackBeforeNextPremiumLeg(a.towns, a.carrier, unit));
    rooms.push({ unit, stops: Math.max(0, Math.floor(roomMin / a.minPerStop)) });
  }
  return rooms;
}

type OnCallShare = {
  /** Booked stops given to each tractor, by town. */
  byUnit: Record<TownId, Map<string, number>>;
  /** Stops that still fit once the booked ones are placed. */
  left: Record<TownId, number>;
  /** Booked stops that found a tractor, both towns together. */
  placed: number;
  flags: Record<TownId, Flag[]>;
};

/**
 * Share the booked on-call stops out, working from the plan with none in it.
 * The tractor with the most room is filled first and no tractor takes more
 * than its room. Stops that do not fit are left off the plan and flagged.
 */
function shareOnCall(input: PlanInput, towns: Record<TownId, TownPlan>, shifts: ShiftPlan[]): OnCallShare {
  const { config } = input;
  const minPerStop = config.money.onCall.minPerStop ?? STAND_INS.onCallMinPerStop;
  // A tractor lent across towns has one shift: what Petawawa uses is gone for Pembroke.
  const shiftLeftMin = new Map(shifts.map((s): [string, number] => [s.who, Math.round((s.limitHours - s.hours) * 60)]));
  const share: OnCallShare = {
    byUnit: { petawawa: new Map(), pembroke: new Map() }, left: { petawawa: 0, pembroke: 0 }, placed: 0, flags: { petawawa: [], pembroke: [] },
  };
  for (const town of TOWNS) {
    const plan = towns[town];
    const carrier = onCallCarrier(plan.passes);
    if (!carrier) continue; // booked stops with no pass to ride are flagged with the town's own flags
    const closed = onCallClosedBecause(plan);
    const rooms = closed == null && minPerStop > 0 ? onCallRooms({ towns, town, carrier, shifts, shiftLeftMin, minPerStop }) : [];
    const capacity = rooms.reduce((sum, r) => sum + r.stops, 0);
    const booked = input.onCall.filter((b) => b.town === town).length;
    let waiting = booked;
    const mostRoomFirst = [...rooms].sort((x, y) => y.stops - x.stops || x.unit.localeCompare(y.unit, "en", { numeric: true }));
    for (const room of mostRoomFirst) {
      const take = Math.min(room.stops, waiting);
      if (take <= 0) continue;
      share.byUnit[town].set(room.unit, take);
      shiftLeftMin.set(room.unit, (shiftLeftMin.get(room.unit) ?? 0) - take * minPerStop);
      waiting -= take;
    }
    const placed = booked - waiting;
    share.placed += placed;
    share.left[town] = capacity - placed;
    if (waiting > 0) {
      const onPlan = [...share.byUnit[town]].map(([unit, n]) => `${unit} takes ${n}`);
      const room = closed != null
        ? `${closed} No on-call stop is recommended while that stands.`
        : `${carrier.label} has room for ${capacity}: what fits inside each tractor's shift limit without making a Gold or Platinum leg start later. ${onPlan.length > 0 ? `${listWords(onPlan)}.` : "None are on the plan."}`;
      share.flags[town].push({
        level: "warn", code: "ON_CALL_OVER_CAPACITY", town,
        text: `${plural(booked, "on-call stop is", "on-call stops are")} booked in ${config.towns[town].name}, ${waiting} more than the plan can take.`,
        why: `${room} ${plural(waiting, "stop is", "stops are")} left off: move them to another pass, add a unit or call the customers.`,
      });
    }
  }
  return share;
}

// ---------------------------------------------------------------------------
// The plan
// ---------------------------------------------------------------------------

/** Last step for a town: every sentence the engine wrote gets its doubled periods removed. */
function tidyTownText(town: TownPlan): void {
  town.headline = onePeriod(town.headline);
  town.statusReason = onePeriod(town.statusReason);
  for (const call of town.tiers) call.reason = onePeriod(call.reason);
  for (const pass of town.passes) {
    pass.label = onePeriod(pass.label);
    pass.reason = onePeriod(pass.reason);
  }
  town.salt.reason = onePeriod(town.salt.reason);
  town.ridge.note = onePeriod(town.ridge.note);
  for (const walk of town.walkways) walk.reason = onePeriod(walk.reason);
  for (const flag of town.flags) {
    flag.text = onePeriod(flag.text);
    flag.why = onePeriod(flag.why);
  }
}

/** Both towns on one calendar, Petawawa first, so a tractor lent across towns is never double booked. */
function planTowns(input: PlanInput, fleet: Fleet, onCall: Record<TownId, Map<string, number>>): Record<TownId, TownPlan> {
  const calendar: Calendar = new Map();
  return {
    petawawa: planTown({ input, town: "petawawa", fleet, calendar, onCall: onCall.petawawa }),
    pembroke: planTown({ input, town: "pembroke", fleet, calendar, onCall: onCall.pembroke }),
  };
}

export function buildPlan(input: PlanInput): Plan {
  const { config, now } = input;
  const fleet = assignFleet(config, input.down);
  // Planned first with no on-call stops, to see how much room each tractor has.
  // Then, when stops are booked, planned again with them shared out by that room.
  const bare = planTowns(input, fleet, { petawawa: new Map(), pembroke: new Map() });
  const share = shareOnCall(input, bare, planCrew(config, bare).crew.shifts);
  const towns = share.placed > 0 ? planTowns(input, fleet, share.byUnit) : bare;

  const { crew, flags } = planCrew(config, towns);
  for (const town of TOWNS) {
    towns[town].flags = sortFlags([...towns[town].flags, ...flags[town], ...share.flags[town]]);
    towns[town].onCallCapacity = onCallClosedBecause(towns[town]) == null ? share.left[town] : 0;
    tidyTownText(towns[town]);
  }
  crew.secondCrew.reason = onePeriod(crew.secondCrew.reason);

  return {
    generatedAt: now,
    down: [...input.down],
    breakdown: fleet.breakdown,
    towns,
    crew,
    money: eventMoney({ config, towns, crew, onCall: input.onCall, saltCustomers: input.saltCustomers, now }),
    assumptions: listAssumptions(config),
    signature: signatureOf(towns, fleet.breakdown),
  };
}
