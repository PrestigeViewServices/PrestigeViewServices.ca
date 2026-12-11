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

/** A trigger reached this many hours or less before the morning deadline is a night case (snow from about 5 p.m. on). */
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
/** Where runs are booked and the earliest moment they may start: the shared calendar from `now` for live passes, a blank one for a pass already done. */
type Clock = { cal: Calendar; floor: number };

function book(cal: Calendar, unit: string, from: number, to: number): void {
  // A run of no length (a route not set up yet) is still booked, so nothing is planned across it.
  if (to < from) return;
  const list = cal.get(unit) ?? [];
  list.push({ from, to });
  list.sort((a, b) => a.from - b.from);
  cal.set(unit, list);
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
  onCallStops: number;
  flags: Flag[];
  cityPlowAt: number;
  /** When slush has to be gone: the freeze after a changeover or rain on snow. Null when there is no slush to worry about. */
  slushFreezeAt: number | null;
  /** Set when the last Gold + Platinum leg could not wait for the city plows, with the reason. */
  ridgeForcedBy: string | null;
};

type Leg = { route: RouteConfig; extraStops: number; notBefore: number };

const passId = (ctx: EventCtx, kind: PassKind, seq: number): string => `${ctx.event.id}:${kind}:${seq}`;

/** A pass already done is worked out on a blank calendar at its planned time, so it is not re-timed and blocks nothing. */
function clockFor(ctx: EventCtx, id: string): Clock {
  return ctx.done.has(id) ? { cal: new Map(), floor: 0 } : ctx.live;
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

/** Where a run would land going forward from `notBefore`, without booking it. */
function fitForward(ctx: EventCtx, clock: Clock, job: Job, legs: Leg[], notBefore: number): UnitRun {
  const want = Math.max(floorTo(notBefore, ROUND_MIN), clock.floor);
  const start = earliestStart(clock.cal, job.unit.id, want, (s) => {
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
 * start is already in the past the run starts now instead, and it never starts
 * before the snow does: there is nothing to plow yet. `idealRollAt` is the
 * backward answer before those corrections.
 */
function placeBackward(ctx: EventCtx, clock: Clock, job: Job, legs: Leg[], finishBy: number): { run: UnitRun; idealRollAt: number } {
  const idealRollAt = latestStart(clock.cal, job.unit.id, finishBy, legMinutes(ctx, legs));
  const earliest = Math.max(clock.floor, ctx.event.startAt);
  if (idealRollAt < earliest) return { run: placeForward(ctx, clock, job, legs, earliest), idealRollAt };
  const run = buildRun(ctx, job, legs, idealRollAt);
  book(clock.cal, run.unit, run.rollAt, run.finishAt);
  return { run, idealRollAt };
}

/** The first moment every tractor can start a pass together without running into something already booked. */
function commonStart(ctx: EventCtx, clock: Clock, sets: RouteSet[], notBefore: number): number {
  let start = Math.max(floorTo(notBefore, ROUND_MIN), clock.floor);
  for (;;) {
    let next = start;
    const seen = new Set<string>();
    for (const job of ctx.jobs) {
      const legs = legsOf(job, sets);
      if (legs.length === 0 || seen.has(job.unit.id)) continue;
      seen.add(job.unit.id);
      next = Math.max(next, fitForward(ctx, clock, job, legs, start).rollAt);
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
};

function makePass(ctx: EventCtx, d: PassDraft): PlannedPass {
  const isDone = ctx.done.has(passId(ctx, d.kind, d.seq));
  // With no tractor to run it (every unit down) the pass still shows when it should roll.
  const wanted = isDone ? floorTo(d.wantRollAt, ROUND_MIN) : Math.max(floorTo(d.wantRollAt, ROUND_MIN), ctx.now);
  const rollAt = d.units.length > 0 ? Math.min(...d.units.map((u) => u.rollAt)) : wanted;
  const finishAt = d.units.length > 0 ? Math.max(...d.units.map((u) => u.finishAt)) : rollAt;
  const deadlineAt = d.deadlineAt ?? null;
  const late = deadlineAt != null && finishAt > deadlineAt;
  return {
    id: passId(ctx, d.kind, d.seq),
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
    lateByMin: late && deadlineAt != null ? Math.round((finishAt - deadlineAt) / MINUTE) : 0,
    depthAtRollCm: 0,
    snowStillFalling: ctx.event.endAt > rollAt,
    done: isDone,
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

// ---- The morning deadline -------------------------------------------------

type Morning = { trigger: { tier: Tier; cm: number }; triggerAt: number; deadlineAt: number; night: boolean };

/** When the trigger depth is reached, the next "clear by" time after it, and whether that makes it a night case. */
function morningCase(ctx: EventCtx, tiers: Tier[]): Morning {
  const trigger = lowestTrigger(ctx, tiers);
  const triggerAt = ctx.curve.whenTotalReaches(trigger.cm) ?? ctx.event.endAt;
  const deadlineAt = nextLocal(triggerAt, ctx.config.rules.clearBy, ctx.tz);
  return { trigger, triggerAt, deadlineAt, night: deadlineAt - triggerAt <= NIGHT_CASE_MAX_HOURS * HOUR };
}

/**
 * A pass that must be finished by the morning deadline. Each tractor rolls at
 * the deadline, less its route, less the buffer. A roll already in the past
 * becomes now, and a tractor that then misses the deadline is flagged loudly.
 */
function planDeadlinePass(ctx: EventCtx, a: { kind: "night" | "platinum_only"; seq: number; set: RouteSet; title: string; morning: Morning }): PlannedPass {
  const { rules } = ctx.config;
  const { morning } = a;
  const id = passId(ctx, a.kind, a.seq);
  const clock = clockFor(ctx, id);
  const isDone = ctx.done.has(id);
  const finishBy = morning.deadlineAt - rules.bufferMin * MINUTE;
  const windowOpens = prevLocal(morning.deadlineAt, rules.nightWindow.start, ctx.tz);
  const label = setLabel(ctx.config, ctx.town, a.set);
  const deadline = fmtTime(morning.deadlineAt, ctx.tz);
  const units: UnitRun[] = [];

  for (const job of ctx.jobs) {
    const legs = legsOf(job, [a.set]);
    if (legs.length === 0) continue;
    const { run, idealRollAt } = placeBackward(ctx, clock, job, legs, finishBy);
    units.push(run);
    if (isDone) continue;
    const routeTime = `${run.routes[0].name} takes ${fmtDuration(run.minutes)}`;
    // With nothing else booked the tractor would roll here. An earlier answer means another run is in the way.
    const rollIfFree = floorTo(floorTo(finishBy, ROUND_MIN) - run.minutes * MINUTE, ROUND_MIN);
    const alsoBooked = idealRollAt < rollIfFree ? `, and ${job.unit.id} is booked on another route before ${deadline}` : "";
    if (idealRollAt < windowOpens) {
      ctx.flags.push({
        level: "critical", code: "NIGHT_WINDOW_TOO_SHORT", town: ctx.town,
        text: `${job.unit.id} cannot fit ${label} between ${fmtTime(windowOpens, ctx.tz)} and ${deadline}.`,
        why: `${routeTime} plus the ${rules.bufferMin} minute buffer${alsoBooked}, so it has to roll at ${fmtDayTime(idealRollAt, ctx.tz)}, before the night window opens. The earlier start is in the plan. Other fixes: split the route, or pull the plow truck in.`,
      });
    }
    if (run.finishAt > morning.deadlineAt) {
      const lateBy = Math.round((run.finishAt - morning.deadlineAt) / MINUTE);
      const snowStartsTooLate = idealRollAt < ctx.event.startAt;
      const couldStartEarlier = run.rollAt > Math.max(ctx.now, ctx.event.startAt);
      const fixes = [
        ...(couldStartEarlier ? [`free ${job.unit.id} to start earlier than ${fmtTime(run.rollAt, ctx.tz)}`] : []),
        "split the route",
        "pull the plow truck in",
      ];
      const needed = snowStartsTooLate
        ? `It needed to roll by ${fmtDayTime(idealRollAt, ctx.tz)}, but the snow does not start until ${fmtDayTime(ctx.event.startAt, ctx.tz)}.`
        : `It needed to roll by ${fmtDayTime(idealRollAt, ctx.tz)}.`;
      ctx.flags.push({
        level: "critical", code: "LATE_FOR_7AM", town: ctx.town,
        text: `LATE FOR ${deadline.toUpperCase()}: ${job.unit.id} will not finish ${label} until ${fmtTime(run.finishAt, ctx.tz)}, ${fmtDuration(lateBy)} late.`,
        why: `${job.unit.id} rolls at ${fmtDayTime(run.rollAt, ctx.tz)} and ${routeTime}. ${needed} Fixes, best first: ${fixes.join(", then ")}.`,
      });
    }
  }

  const reason =
    `${cm(morning.trigger.cm)} (the ${cap(morning.trigger.tier)} trigger) is down by ${fmtDayTime(morning.triggerAt, ctx.tz)} and ${cm(ctx.event.planCm)} is expected in all. `
    + `${label} must be clear by ${deadline}: each unit rolls at ${deadline} less its route time less the ${rules.bufferMin} minute buffer, and not before the snow starts.`;
  return makePass(ctx, {
    kind: a.kind, seq: a.seq, title: a.title, reason, tiers: tiersOfSets(ctx, [a.set]), units,
    wantRollAt: Math.max(finishBy, clock.floor), deadlineAt: morning.deadlineAt,
  });
}

/** Pass 1 on a daytime event: Gold + Platinum roll as soon as the trigger depth is down. No deadline. */
function planPriorityPass(ctx: EventCtx, morning: Morning): PlannedPass {
  const id = passId(ctx, "priority", 1);
  const clock = clockFor(ctx, id);
  const set: RouteSet = "gold_platinum";
  const label = setLabel(ctx.config, ctx.town, set);
  const units: UnitRun[] = [];
  for (const job of ctx.jobs) {
    const legs = legsOf(job, [set]);
    if (legs.length > 0) units.push(placeForward(ctx, clock, job, legs, morning.triggerAt));
  }
  const reason =
    `${cm(morning.trigger.cm)} (the ${cap(morning.trigger.tier)} trigger) is down by ${fmtDayTime(morning.triggerAt, ctx.tz)}, a daytime trigger: `
    + `${label} roll as soon as it is reached. No ${fmtTime(morning.deadlineAt, ctx.tz)} deadline applies.`;
  return makePass(ctx, {
    kind: "priority", seq: 1, title: `${label} priority pass`, reason, tiers: tiersOfSets(ctx, [set]), units,
    wantRollAt: Math.max(morning.triggerAt, clock.floor),
  });
}

/** Pass 1 for Gold + Platinum: a night pass in a night case, a priority pass on a plain daytime event. A daytime storm starts with its first storm pass instead. */
function planFirstPass(ctx: EventCtx): PlannedPass | null {
  const set: RouteSet = "gold_platinum";
  if (!ctx.sets.includes(set)) return null;
  const morning = morningCase(ctx, tiersOfSets(ctx, [set]));
  if (morning.night) {
    return planDeadlinePass(ctx, { kind: "night", seq: 1, set, title: `${setLabel(ctx.config, ctx.town, set)} night pass`, morning });
  }
  return ctx.storm ? null : planPriorityPass(ctx, morning);
}

// ---- Platinum return pass -------------------------------------------------

/** Platinum's own return pass between Pass 1 and Pass 2, when enough new snow falls in a long enough gap. */
function planPlatinumReturn(ctx: EventCtx, first: PlannedPass | null): PlannedPass | null {
  const set: RouteSet = "platinum";
  if (!first || !ctx.serviced.includes("platinum") || !ctx.jobs.some((j) => j.routes[set])) return null;
  const triggerCm = ctx.config.tiers.platinum.triggerCm;
  const id = passId(ctx, "platinum_only", 1);
  const clock = clockFor(ctx, id);
  const pass1RolledAt = rolledAt(ctx, first);
  const pass2RollAt = Math.max(ctx.event.endAt, clock.floor, holdsUntil(first));
  const newSnowCm = ctx.curve.between(pass1RolledAt, pass2RollAt);
  const gapMs = pass2RollAt - (first.done ? Math.min(first.finishAt, ctx.now) : first.finishAt);
  if (newSnowCm + EPS < triggerCm || gapMs <= PLATINUM_RETURN_MIN_GAP_HOURS * HOUR) return null;
  const reachedAt = ctx.curve.whenNewSnowReaches(pass1RolledAt, triggerCm) ?? pass2RollAt;
  const wantRollAt = Math.max(reachedAt, holdsUntil(first));
  const units: UnitRun[] = [];
  for (const job of ctx.jobs) {
    const legs = legsOf(job, [set]);
    if (legs.length > 0) units.push(placeForward(ctx, clock, job, legs, wantRollAt));
  }
  const firstName = first.kind === "night" ? "night pass" : "priority pass";
  const reason =
    `${cm(newSnowCm)} more falls between the ${firstName} rolling at ${fmtDayTime(pass1RolledAt, ctx.tz)} and the pass after the snow ends, at ${fmtDayTime(pass2RollAt, ctx.tz)}. `
    + `That is at or over the Platinum trigger of ${cm(triggerCm)}, and that pass rolls more than ${PLATINUM_RETURN_MIN_GAP_HOURS} hours after the ${firstName} finishes, so Platinum gets a return pass of its own.`;
  return makePass(ctx, { kind: "platinum_only", seq: 1, title: "Platinum return pass", reason, tiers: ["platinum"], units, wantRollAt: Math.max(wantRollAt, clock.floor) });
}

// ---- Storm pacing ---------------------------------------------------------

/** The smallest blower depth limit among the town's working tractors for this snow type. */
function depthLimit(ctx: EventCtx): number {
  const limits = ctx.jobs.map((j) => depthLimitCm(j.unit, ctx.event.snowType));
  return limits.length > 0 ? Math.min(...limits) : Number.POSITIVE_INFINITY;
}

/**
 * Paced passes while a heavy or long event is still snowing. The first rolls
 * when the lowest serviced trigger is down. Each next one rolls when the fleet
 * is back and that much new snow has fallen, and none rolls once the snow has
 * ended. A pass that would run into a tractor's night run is moved to after
 * it, and dropped when that is past the end of the snow.
 */
function planStormPasses(ctx: EventCtx): PlannedPass[] {
  const passes: PlannedPass[] = [];
  const lowest = lowestTrigger(ctx, ctx.serviced);
  // Never let more than the blower limit build up between passes when the limit is the smaller number.
  const paceCm = Math.min(lowest.cm, depthLimit(ctx));
  const tiers = tiersOfSets(ctx, ctx.sets);
  let prev: PlannedPass | null = null;

  for (let seq = 1; seq <= MAX_STORM_PASSES; seq++) {
    const reachedAt: number | null = prev == null
      ? ctx.curve.whenTotalReaches(lowest.cm)
      : ctx.curve.whenNewSnowReaches(rolledAt(ctx, prev), paceCm);
    if (reachedAt == null) break;
    const clock = clockFor(ctx, passId(ctx, "storm", seq));
    const rollAt = commonStart(ctx, clock, ctx.sets, Math.max(reachedAt, holdsUntil(prev)));
    if (rollAt >= ctx.event.endAt) break;

    const units: UnitRun[] = [];
    for (const job of ctx.jobs) {
      const legs = legsOf(job, ctx.sets);
      if (legs.length > 0) units.push(placeForward(ctx, clock, job, legs, rollAt));
    }
    const reason: string = prev == null
      ? `Storm pass: ${cm(lowest.cm)} (the ${cap(lowest.tier)} trigger, the lowest in service) is down by ${fmtDayTime(reachedAt, ctx.tz)}, with ${cm(ctx.event.planCm)} expected over ${ctx.event.durationHours} hours.`
      : `Storm pass: ${cm(ctx.curve.between(rolledAt(ctx, prev), rollAt))} of new snow since the last storm pass rolled at ${fmtDayTime(rolledAt(ctx, prev), ctx.tz)} (pace ${cm(paceCm)}). It rolls as soon as the fleet is back and that much is down.`;
    prev = makePass(ctx, { kind: "storm", seq, title: "storm pass, every serviced tier", reason, tiers, units, wantRollAt: rollAt });
    passes.push(prev);
  }
  return passes;
}

// ---- Pass 2 and the cleanup pass ------------------------------------------

/** Share on-call stops out over the jobs, as evenly as whole stops allow. */
function spreadStops(stops: number, jobs: number): number[] {
  if (jobs <= 0) return [];
  return Array.from({ length: jobs }, (_, i) => Math.floor(stops / jobs) + (i < stops % jobs ? 1 : 0));
}

/**
 * The pass after the snow ends: Silver + Bronze first, then Gold + Platinum
 * again. It rolls when the snow ends, not before now and not before the
 * tractor is back from its earlier runs. The Gold + Platinum leg waits for the
 * city plows unless a follow-up event would start before it could finish.
 * On-call stops ride on the first leg of this pass and nowhere else.
 */
function planFinalPass(ctx: EventCtx, kind: "main" | "cleanup", first: PlannedPass | null): PlannedPass {
  const id = passId(ctx, kind, 1);
  const clock = clockFor(ctx, id);
  const order = [...ctx.sets].reverse();
  const working = ctx.jobs.filter((j) => legsOf(j, order).length > 0);
  const extras = spreadStops(ctx.onCallStops, working.length);
  const followUpAt = ctx.event.followUp.likely ? ctx.event.followUp.startAt : null;
  const units: UnitRun[] = [];

  working.forEach((job, i) => {
    const legs = legsOf(job, order);
    legs[0].extraStops = extras[i];
    const waiting = legs.map((leg) => (leg.route.set === "gold_platinum" ? { ...leg, notBefore: ctx.cityPlowAt } : leg));
    const notBefore = Math.max(ctx.event.endAt, lastBusyEnd(clock.cal, job.unit.id));
    const cannotWait = followUpAt != null && fitForward(ctx, clock, job, waiting, notBefore).finishAt > followUpAt;
    const run = placeForward(ctx, clock, job, cannotWait ? legs : waiting, notBefore);
    units.push(run);
    const gp = run.routes.find((r) => r.set === "gold_platinum");
    if (gp && gp.startAt < ctx.cityPlowAt && followUpAt != null) {
      ctx.ridgeForcedBy = `a follow-up event is likely from ${fmtDayTime(followUpAt, ctx.tz)}`;
    }
  });

  const labels = order.map((s) => setLabel(ctx.config, ctx.town, s));
  const gpLabel = setLabel(ctx.config, ctx.town, "gold_platinum");
  const parts: string[] = [];
  parts.push(kind === "cleanup"
    ? `Full cleanup: the snow ends about ${fmtDayTime(ctx.event.endAt, ctx.tz)} with ${cm(ctx.event.planCm)} down.`
    : `The snow ends about ${fmtDayTime(ctx.event.endAt, ctx.tz)} with ${cm(ctx.event.planCm)} down.`);
  parts.push(`Order: ${labels.join(", then ")}.`);
  if (order.includes("gold_platinum")) {
    parts.push(ctx.ridgeForcedBy
      ? `${gpLabel} does not wait for the city plows because ${ctx.ridgeForcedBy}.`
      : `${gpLabel} waits for the city plows, expected about ${fmtDayTime(ctx.cityPlowAt, ctx.tz)}.`);
  }
  if (first && first.snowStillFalling) {
    const firstName = first.kind === "night" ? "night pass" : "priority pass";
    parts.push(`This is the return pass for ${gpLabel}: ${cm(ctx.curve.between(rolledAt(ctx, first), ctx.event.endAt))} falls after the ${firstName} rolls at ${fmtDayTime(rolledAt(ctx, first), ctx.tz)}.`);
  }
  if (ctx.onCallStops > 0) parts.push(`${plural(ctx.onCallStops, "on-call stop rides", "on-call stops ride")} on the ${labels[0]} leg.`);

  return makePass(ctx, {
    kind, seq: 1, title: kind === "cleanup" ? `full cleanup, ${labels.join(" then ")}` : labels.join(", then "),
    reason: parts.join(" "), tiers: tiersOfSets(ctx, ctx.sets), units, wantRollAt: Math.max(ctx.event.endAt, clock.floor),
  });
}

// ---- Light event ----------------------------------------------------------

/**
 * Only Platinum is serviced: one pass on the Platinum routes, timed against
 * the morning deadline in a night case and at the end of the snow otherwise,
 * and a second one when the Platinum trigger falls again after the first rolls.
 */
function planLightEvent(ctx: EventCtx, withSlushPass: boolean): PlannedPass[] {
  const set: RouteSet = "platinum";
  const triggerCm = ctx.config.tiers.platinum.triggerCm;
  const morning = morningCase(ctx, ["platinum"]);
  const passes: PlannedPass[] = [];
  let first: PlannedPass;
  if (morning.night) {
    first = planDeadlinePass(ctx, { kind: "platinum_only", seq: 1, set, title: "Platinum only, light event", morning });
  } else {
    const clock = clockFor(ctx, passId(ctx, "platinum_only", 1));
    const units: UnitRun[] = [];
    for (const job of ctx.jobs) {
      const legs = legsOf(job, [set]);
      if (legs.length > 0) units.push(placeForward(ctx, clock, job, legs, ctx.event.endAt));
    }
    const reason =
      `Light event: ${cm(ctx.event.planCm)} reaches only the Platinum trigger of ${cm(triggerCm)}, at ${fmtDayTime(morning.triggerAt, ctx.tz)}, a daytime trigger. `
      + `One Platinum pass when the snow ends about ${fmtDayTime(ctx.event.endAt, ctx.tz)}.`;
    first = makePass(ctx, { kind: "platinum_only", seq: 1, title: "Platinum only, light event", reason, tiers: ["platinum"], units, wantRollAt: Math.max(ctx.event.endAt, clock.floor) });
  }
  passes.push(first);
  if (withSlushPass) passes.push(planSlushPass(ctx));

  const againAt = ctx.curve.whenNewSnowReaches(rolledAt(ctx, first), triggerCm);
  if (againAt != null) {
    const clock = clockFor(ctx, passId(ctx, "platinum_only", 2));
    const wantRollAt = Math.max(againAt, holdsUntil(first));
    const units: UnitRun[] = [];
    for (const job of ctx.jobs) {
      const legs = legsOf(job, [set]);
      if (legs.length > 0) units.push(placeForward(ctx, clock, job, legs, wantRollAt));
    }
    const reason = `Another ${cm(triggerCm)} (the Platinum trigger) falls after the first Platinum pass rolls at ${fmtDayTime(rolledAt(ctx, first), ctx.tz)}: it is down again by ${fmtDayTime(againAt, ctx.tz)}, so Platinum gets a return pass.`;
    passes.push(makePass(ctx, { kind: "platinum_only", seq: 2, title: "Platinum return pass", reason, tiers: ["platinum"], units, wantRollAt: Math.max(wantRollAt, clock.floor) }));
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

/** Every serviced tier cleared of slush before the freeze: each tractor rolls at the freeze less its routes less the buffer, not before now. */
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
    + `Each unit rolls at the freeze time less its route time less the ${bufferMin} minute buffer, and not before now.`;
  return makePass(ctx, {
    kind: "slush_clear", seq: 1, title: "slush clear before the freeze", reason, tiers: tiersOfSets(ctx, ctx.sets), units,
    wantRollAt: Math.max(finishBy, clock.floor), deadlineAt: freezeAt,
  });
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

/** The passes that clear new snow, in planning order: the deadline pass first so everything else fits around it. */
function planCorePasses(ctx: EventCtx, withSlushPass: boolean): PlannedPass[] {
  if (ctx.sets.length === 1 && ctx.sets[0] === "platinum") return planLightEvent(ctx, withSlushPass);
  const passes: PlannedPass[] = [];
  const first = planFirstPass(ctx);
  if (first) passes.push(first);
  if (withSlushPass) passes.push(planSlushPass(ctx));
  if (ctx.storm) {
    passes.push(...planStormPasses(ctx));
  } else {
    const platinumReturn = planPlatinumReturn(ctx, first);
    if (platinumReturn) passes.push(platinumReturn);
  }
  passes.push(planFinalPass(ctx, ctx.storm ? "cleanup" : "main", first));
  return passes;
}

/** Would the passes, planned without a slush pass, be finished before the freeze? Tried on a copy so nothing is booked. */
function slushNeedsOwnPass(ctx: EventCtx): boolean {
  if (ctx.slushFreezeAt == null) return false;
  const trial: EventCtx = { ...ctx, live: { cal: cloneCalendar(ctx.live.cal), floor: ctx.live.floor }, flags: [], ridgeForcedBy: null };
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
    else slushNote = ` Slush has to be cleared before it freezes about ${by}: ${lastPassName} already finishes before then, so no extra pass is needed.`;
  }

  const reason = recommended
    ? `${why.join(" ")} ${when} ${plural(a.customers, "salt add-on customer", "salt add-on customers")} in ${town}.${slushNote}`
    : `No ice in the forecast for ${town}: no salt call.${slushNote}`;
  return { recommended, causes, applyAt, customers: a.customers, reason, slushClearBy: a.slushFreeze };
}

function iceFlags(config: Config, town: TownId, event: SnowEvent | null, salt: SaltCall, slushPass: PlannedPass | null, hasPasses: boolean): Flag[] {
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
    let why: string;
    if (!hasPasses) why = `A changeover or rain on snow makes slush, and it freezes about ${by}. No tier is in service on this plan, so nothing is planned to clear it.`;
    else if (!slushPass) why = `A changeover or rain on snow makes slush, and it freezes about ${by}. The pass after the snow already finishes before then, so no extra pass is needed.`;
    else if (slushPass.late) why = `A changeover or rain on snow makes slush, and it freezes about ${by}. The slush clear pass cannot finish until ${fmtDayTime(slushPass.finishAt, tz)}, ${fmtDuration(slushPass.lateByMin)} after the freeze: start it sooner by hand, split routes or add a unit.`;
    else why = `A changeover or rain on snow makes slush, and it freezes about ${by}. The slush clear pass rolls at ${fmtDayTime(slushPass.rollAt, tz)} and finishes at ${fmtDayTime(slushPass.finishAt, tz)}.`;
    flags.push({ level: "warn", code: "SLUSH_BEFORE_FREEZE", town, text: `Clear slush in ${name} before it freezes about ${by}.`, why });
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
    const second = storm ? " On a heavy or long event a second walkway visit goes with the cleanup pass." : "";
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
  const blank = new Set<string>();
  for (const pass of passes) for (const u of pass.units) for (const r of u.routes) if (r.minutes <= 0) blank.add(r.name);
  // Tractors are assigned but no pass has a run: the route table has nothing for them. (No tractor at all is UNIT_SHORT, not this.)
  if (hasWork && fleet.jobs[town].length > 0 && passes.every((p) => p.units.length === 0)) blank.add(`every route in ${name}`);
  if (blank.size > 0) {
    flags.push({
      level: "critical", code: "ROUTES_NOT_SET", town,
      text: `Routes not set up in ${name}: the times in this plan cannot be trusted.`,
      why: `These routes count as 0 minutes because they have no stops or times yet: ${[...blank].join(", ")}. Fill in the route table.`,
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
};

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
      live: { cal: a.calendar, floor: now },
      done: new Set(input.donePassIds),
      onCallStops: input.onCall.filter((b: OnCallBooking) => b.town === town).length,
      flags,
      cityPlowAt: event.endAt + config.rules.ridge.cityPlowHoursAfterEnd[town] * HOUR,
      slushFreezeAt: slushFreeze,
      ridgeForcedBy: null,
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
        flags.push({
          level: "warn", code: "HEAVY_EVENT", town,
          text: `Heavy event in ${config.towns[town].name}: paced storm passes while it snows, then a full cleanup.`,
          why: `${because.join(" and ")}. Passes run as often as the fleet can manage, and a cleanup pass follows the end of the snow.`,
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

  const slushPass = passes.find((p) => p.kind === "slush_clear") ?? null;
  const salt = saltCall({
    config, now, town, event, outlook, passes, customers: input.saltCustomers[town] ?? 0,
    slushFreeze, slushPass: slushPass != null,
  });
  flags.push(...iceFlags(config, town, event, salt, slushPass, passes.length > 0));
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
// On-call capacity
// ---------------------------------------------------------------------------

/**
 * How many more on-call stops the town's tractors can take on Pass 2 or the
 * cleanup pass. For each tractor on that pass: its shift headroom in stops,
 * and when a follow-up event is likely, no more than fit before it starts.
 * Zero when a Gold or Platinum pass is late, or there is no such pass.
 */
function onCallCapacity(config: Config, plan: TownPlan, shifts: ShiftPlan[]): number {
  if (plan.status === "STAND_DOWN" || plan.passes.some((p) => p.late)) return 0;
  const final = plan.passes.find((p) => (p.kind === "main" || p.kind === "cleanup") && !p.done);
  if (!final) return 0;
  const minPerStop = config.money.onCall.minPerStop ?? STAND_INS.onCallMinPerStop;
  if (minPerStop <= 0) return 0;
  const followUpAt = plan.event && plan.event.followUp.likely ? plan.event.followUp.startAt : null;
  let stops = 0;
  for (const unit of new Set(final.units.map((u) => u.unit))) {
    const shift = shifts.find((s) => s.who === unit);
    if (!shift) continue;
    let roomMin = Math.round((shift.limitHours - shift.hours) * 60);
    if (followUpAt != null) roomMin = Math.min(roomMin, Math.floor((followUpAt - shift.endAt) / MINUTE));
    stops += Math.max(0, Math.floor(roomMin / minPerStop));
  }
  return stops;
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

export function buildPlan(input: PlanInput): Plan {
  const { config, now } = input;
  const fleet = assignFleet(config, input.down);
  // One calendar for both towns, Petawawa first, so a tractor lent across towns is never double booked.
  const calendar: Calendar = new Map();
  const towns: Record<TownId, TownPlan> = {
    petawawa: planTown({ input, town: "petawawa", fleet, calendar }),
    pembroke: planTown({ input, town: "pembroke", fleet, calendar }),
  };

  const { crew, flags } = planCrew(config, towns);
  for (const town of TOWNS) {
    towns[town].flags = sortFlags([...towns[town].flags, ...flags[town]]);
    towns[town].onCallCapacity = onCallCapacity(config, towns[town], crew.shifts);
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
