/**
 * Scout end to end: eight made-up storms, each run through the whole chain.
 *
 *   hourly weather from two sources
 *     -> buildOutlook (the weather half), once per town
 *     -> buildPlan (the pass engine)
 *     -> what the dispatcher would be told
 *
 * These tests were written from the owner's written rules, not from the
 * engine's code. Every expected time is worked out here from the Config and
 * the route minutes, so a change to a setting moves the expectation with it.
 * The weather is in tests/fixtures/pass-advisor-storms.ts and the made-up
 * routes and prices are in tests/fixtures/pass-advisor-config.ts.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { depthLimitCm, listAssumptions, routeMinutes, routeStops } from "../lib/pass-advisor/defaults";
import { buildPlan } from "../lib/pass-advisor/engine";
import { HOUR, MINUTE, ceilTo, floorTo, fmtDayTime, inLocalWindow, nextLocal, prevLocal } from "../lib/pass-advisor/time";
import { TIERS, TOWNS } from "../lib/pass-advisor/types";
import type {
  Config, Flag, PassKind, Plan, PlanInput, PlannedPass, RouteConfig, RouteRun, RouteSet, SnowEvent, Tier, TownId, TownPlan, UnitRun,
} from "../lib/pass-advisor/types";
import { buildOutlook } from "../lib/pass-advisor/weather-shared";
import { TZ, makeConfig } from "./fixtures/pass-advisor-config";
import {
  allDay24cm, drySnowCalm, drySnowThenWind, dusting2cm, dusting3point5cm, midEventAt1130pm, midEventAt4am, overnight6cm,
  snowToFreezingRain, sourcesAgreeOn9, sourcesDisagree4and9, twoEvents,
} from "./fixtures/pass-advisor-storms";
import type { Storm } from "./fixtures/pass-advisor-storms";

// ---------------------------------------------------------------------------
// The chain
// ---------------------------------------------------------------------------

type Extra = {
  /** Units that are down. */
  down?: string[];
  /** Salt add-on customers by town. */
  saltCustomers?: Record<TownId, number>;
  /** A change to the settings before the run. */
  tune?: (config: Config) => void;
};

type Run = { storm: Storm; config: Config; input: PlanInput; plan: Plan };

/** Hours in, plan out: the weather half once per town, then the pass engine. */
function chain(storm: Storm, extra: Extra = {}): Run {
  const config = makeConfig();
  extra.tune?.(config);
  const outlook = (town: TownId) =>
    buildOutlook({ now: storm.now, town, config, series: storm.series[town], alerts: [], measurements: [] });
  const input: PlanInput = {
    now: storm.now,
    config,
    outlooks: { petawawa: outlook("petawawa"), pembroke: outlook("pembroke") },
    down: extra.down ?? [],
    donePassIds: [],
    onCall: [],
    saltCustomers: extra.saltCustomers ?? { petawawa: 0, pembroke: 0 },
  };
  return { storm, config, input, plan: buildPlan(input) };
}

type Scenario = {
  name: string;
  /** A fresh run from scratch: new weather, new settings, new plan. */
  fresh: () => Run;
  /** The run, built the first time it is asked for and kept. */
  run: () => Run;
};

function scenario(storm: () => Storm, extra: () => Extra = () => ({}), label?: string): Scenario {
  const fresh = () => chain(storm(), extra());
  let kept: Run | null = null;
  return {
    name: label ?? storm().name,
    fresh,
    run: () => {
      if (!kept) kept = fresh();
      return kept;
    },
  };
}

/** Made-up counts of customers with the salt add-on. */
const SALT_CUSTOMERS: Record<TownId, number> = { petawawa: 14, pembroke: 6 };

const S = {
  dusting: scenario(dusting2cm),
  light: scenario(dusting3point5cm),
  overnight: scenario(overnight6cm),
  allDay: scenario(allDay24cm),
  ice: scenario(snowToFreezingRain, () => ({ saltCustomers: { ...SALT_CUSTOMERS } })),
  windy: scenario(drySnowThenWind),
  calm: scenario(drySnowCalm),
  twoEvents20: scenario(() => twoEvents(20)),
  twoEvents30: scenario(() => twoEvents(30)),
  beforeBreakdown: scenario(midEventAt1130pm, () => ({}), "6 cm overnight at 11:30 p.m., every tractor working"),
  tr2Down: scenario(midEventAt1130pm, () => ({ down: ["TR2"] }), "TR2 down at 11:30 p.m. with the snow falling"),
  tr2DownLate: scenario(midEventAt4am, () => ({ down: ["TR2"] }), "TR2 down at 4 a.m."),
  disagree: scenario(sourcesDisagree4and9),
  agreeOn9: scenario(sourcesAgreeOn9),
  disagreeTrigger8: scenario(
    sourcesDisagree4and9,
    () => ({
      tune: (c) => {
        c.tiers.silver.triggerCm = 8;
        c.tiers.bronze.triggerCm = 8;
      },
    }),
    "sources disagree, with the Silver and Bronze trigger moved to 8 cm",
  ),
};

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const GOLD_PLATINUM: RouteSet = "gold_platinum";
const SILVER_BRONZE: RouteSet = "silver_bronze";
const PLATINUM_ONLY: RouteSet = "platinum";
const PETAWAWA_TRACTORS = ["TR1", "TR2", "TR3"];
/** Codes that say a promise cannot be kept or the plan cannot be trusted. */
const CANNOT_FINISH = ["LATE_FOR_7AM", "NIGHT_WINDOW_TOO_SHORT", "DEPTH_OVER_LIMIT", "ROUTES_NOT_SET", "UNIT_SHORT"];

/** A time as a person would read it, for failure messages. */
const clock = (t: number): string => fmtDayTime(t, TZ);

/** The event the weather half found first for a town: what the storm is about. */
function theEvent(run: Run, town: TownId): SnowEvent {
  const events = run.input.outlooks[town].events;
  assert.ok(events.length > 0, `${town}: the weather half found no event`);
  return events[0];
}

/** Tiers sold in a town, most important first. */
function tiersSold(config: Config, town: TownId): Tier[] {
  return TIERS.filter((t) => config.tiers[t].towns.includes(town)).sort((a, b) => config.tiers[a].priority - config.tiers[b].priority);
}

/** Tiers whose trigger the plan number reaches, by the written rule. */
function tiersDue(config: Config, town: TownId, planCm: number): Tier[] {
  return tiersSold(config, town).filter((t) => planCm >= config.tiers[t].triggerCm);
}

function sameTiers(actual: Tier[], expected: Tier[], message: string): void {
  assert.deepEqual([...actual].sort(), [...expected].sort(), message);
}

const byRoll = (a: PlannedPass, b: PlannedPass): number => a.rollAt - b.rollAt || a.seq - b.seq;

function passesOf(tp: TownPlan, kind: PassKind): PlannedPass[] {
  return tp.passes.filter((p) => p.kind === kind).sort(byRoll);
}

function kindsInOrder(tp: TownPlan): PassKind[] {
  return [...tp.passes].sort(byRoll).map((p) => p.kind);
}

function onlyPass(tp: TownPlan, kind: PassKind): PlannedPass {
  const found = passesOf(tp, kind);
  assert.equal(found.length, 1, `${tp.town}: expected exactly one ${kind} pass, the plan has [${kindsInOrder(tp).join(", ")}]`);
  return found[0];
}

function flagOf(tp: TownPlan, code: string): Flag | undefined {
  return tp.flags.find((f) => f.code === code);
}

/** The flag, which must be there at the given level. */
function needFlag(tp: TownPlan, code: string, level: Flag["level"]): Flag {
  const f = flagOf(tp, code);
  assert.ok(f, `${tp.town}: expected a ${code} flag, the plan has [${tp.flags.map((x) => x.code).join(", ")}]`);
  assert.equal(f.level, level, `${tp.town}: ${code} should be ${level}`);
  return f;
}

const words = (f: Flag): string => `${f.text} ${f.why}`;

function unitRunOf(pass: PlannedPass, unit: string): UnitRun {
  const found = pass.units.filter((u) => u.unit === unit);
  assert.equal(found.length, 1, `${pass.id}: expected one run for ${unit}, found ${found.length} (units: ${pass.units.map((u) => u.unit).join(", ")})`);
  return found[0];
}

function unitsOn(pass: PlannedPass): string[] {
  return pass.units.map((u) => u.unit).sort();
}

const setsRun = (u: UnitRun): RouteSet[] => u.routes.map((r) => r.set);

function routeOf(config: Config, slot: string, set: RouteSet, breakdown = false): RouteConfig {
  const r = config.routes.find((x) => x.slot === slot && x.set === set && x.breakdown === breakdown);
  assert.ok(r, `the test config has no ${breakdown ? "breakdown" : "normal"} ${set} route for ${slot}`);
  return r;
}

function allRouteRuns(plan: Plan): RouteRun[] {
  return TOWNS.flatMap((town) => plan.towns[town].passes.flatMap((p) => p.units.flatMap((u) => u.routes)));
}

type Hourly = { t: number; cm: number }[];

/** Snow fallen before an instant, taking each hour's snow to fall evenly through the hour. */
function fallenBy(hourly: Hourly, t: number): number {
  let total = 0;
  for (const h of hourly) total += h.cm * Math.min(1, Math.max(0, (t - h.t) / HOUR));
  return total;
}

function snowBetween(hourly: Hourly, from: number, to: number): number {
  return fallenBy(hourly, to) - fallenBy(hourly, from);
}

/** The moment the snow fallen since `since` (or since the start) reaches `cm`. Null when it never does. */
function whenSnowReaches(hourly: Hourly, cm: number, since = -Infinity): number | null {
  let need = cm;
  for (const h of hourly) {
    const from = Math.max(h.t, since);
    const end = h.t + HOUR;
    if (from >= end || h.cm <= 0) continue;
    const available = (h.cm * (end - from)) / HOUR;
    if (available >= need - 1e-9) return Math.min(end, from + (need / h.cm) * HOUR);
    need -= available;
  }
  return null;
}

/** The lowest trigger among the Gold and Platinum tiers the event reaches in this town. */
function goldPlatinumTriggerCm(config: Config, town: TownId, planCm: number): number {
  const due = tiersDue(config, town, planCm).filter((t) => t === "gold" || t === "platinum");
  assert.ok(due.length > 0, `${town}: neither Gold nor Platinum is due at ${planCm} cm`);
  return Math.min(...due.map((t) => config.tiers[t].triggerCm));
}

/** The lowest trigger among every tier the event reaches in this town. */
function lowestDueTriggerCm(config: Config, town: TownId, planCm: number): number {
  const due = tiersDue(config, town, planCm);
  assert.ok(due.length > 0, `${town}: no tier is due at ${planCm} cm`);
  return Math.min(...due.map((t) => config.tiers[t].triggerCm));
}

/**
 * The morning deadline by the written rule: the next local "clear by" time at
 * or after the moment the Gold and Platinum trigger depth has fallen.
 */
function morningDeadline(run: Run, town: TownId): number {
  const ev = theEvent(run, town);
  const reachedAt = whenSnowReaches(ev.hourly, goldPlatinumTriggerCm(run.config, town, ev.planCm));
  assert.ok(reachedAt != null, `${town}: the trigger depth is never reached`);
  return nextLocal(reachedAt, run.config.rules.clearBy, run.config.timezone);
}

/** Working backwards from a deadline: roll rounded down to 5 minutes, finish rounded up. */
function backFrom(deadline: number, minutes: number, config: Config): { rollAt: number; finishAt: number } {
  const rollAt = floorTo(deadline - (minutes + config.rules.bufferMin) * MINUTE, 5);
  return { rollAt, finishAt: ceilTo(rollAt + minutes * MINUTE, 5) };
}

/** When the wet ground freezes: the earlier of the refreeze and the flash freeze. */
function freezeOf(ev: SnowEvent): number {
  const times = [ev.temp.refreezeAt, ev.temp.flashFreezeAt].filter((t): t is number => t != null);
  assert.ok(times.length > 0, "the event has no freeze time");
  return Math.min(...times);
}

/** Every string anywhere inside a value, with where it was found. */
function stringsIn(value: unknown, path = "plan"): { path: string; text: string }[] {
  if (typeof value === "string") return [{ path, text: value }];
  if (Array.isArray(value)) return value.flatMap((v, i) => stringsIn(v, `${path}[${i}]`));
  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) => stringsIn(v, `${path}.${k}`));
  }
  return [];
}

/** Stops made on a pass, by route set. */
function stopsBySet(pass: PlannedPass): Record<string, number> {
  const out: Record<string, number> = {};
  for (const u of pass.units) for (const r of u.routes) out[r.set] = (out[r.set] ?? 0) + r.stops;
  return out;
}

/** Driveways on a town's routes of one set, straight from the route table. */
function tableStops(config: Config, town: TownId, set: RouteSet, breakdown: boolean): number {
  return config.routes.filter((r) => r.town === town && r.set === set && r.breakdown === breakdown).reduce((n, r) => n + routeStops(r), 0);
}

// ---------------------------------------------------------------------------
// Storm 1: "2 cm dusting: Platinum only or STAND DOWN."
// ---------------------------------------------------------------------------

describe("Storm 1: a 2 cm dusting", () => {
  const s = S.dusting;

  test("the weather half sees one 2 cm event in each town", () => {
    const run = s.run();
    for (const town of TOWNS) {
      assert.equal(run.input.outlooks[town].events.length, 1, town);
      const ev = theEvent(run, town);
      assert.equal(ev.planCm, 2, town);
      assert.equal(ev.totalCm.high, 2, town);
      assert.equal(ev.startAt, run.storm.snow.startAt, town);
      assert.equal(ev.endAt, run.storm.snow.endAt, town);
    }
  });

  test("Petawawa stands down because 2 cm is under the Platinum trigger", () => {
    const { plan, config } = s.run();
    assert.ok(2 < config.tiers.platinum.triggerCm, "this test needs a Platinum trigger above 2 cm");
    assert.equal(plan.towns.petawawa.status, "STAND_DOWN");
  });

  test("Pembroke, which has no Platinum, stands down at 2 cm", () => {
    const { plan, config } = s.run();
    assert.ok(!config.tiers.platinum.towns.includes("pembroke"), "this test needs Platinum not sold in Pembroke");
    assert.equal(plan.towns.pembroke.status, "STAND_DOWN");
  });

  test("no pass is planned in either town at 2 cm", () => {
    const { plan } = s.run();
    for (const town of TOWNS) assert.deepEqual(kindsInOrder(plan.towns[town]), [], town);
  });

  test("no tier is called for service at 2 cm, and none is marked as a near miss", () => {
    const { plan, config } = s.run();
    for (const town of TOWNS) {
      const tp = plan.towns[town];
      assert.deepEqual(tp.tiers.map((c) => c.tier), tiersSold(config, town), `${town}: one call per tier sold, most important first`);
      for (const call of tp.tiers) {
        assert.equal(call.serviced, false, `${town} ${call.tier}`);
        assert.equal(call.highCrossesOnly, false, `${town} ${call.tier}`);
        assert.equal(call.passes, 0, `${town} ${call.tier}`);
      }
      assert.equal(flagOf(tp, "HIGH_CROSSES_TRIGGER"), undefined, town);
    }
  });

  test("no salt is called for after a cold, dry dusting", () => {
    const { plan } = s.run();
    for (const town of TOWNS) assert.equal(plan.towns[town].salt.recommended, false, town);
  });
});

describe("Storm 1, a little more: 3.5 cm is Platinum only", () => {
  const s = S.light;
  const pet = (): TownPlan => s.run().plan.towns.petawawa;

  test("the weather half sees one 3.5 cm event ending at 5 a.m.", () => {
    const run = s.run();
    for (const town of TOWNS) {
      const ev = theEvent(run, town);
      assert.equal(ev.planCm, 3.5, town);
      assert.equal(ev.endAt, run.storm.snow.endAt, town);
    }
  });

  test("Petawawa is GO at 3.5 cm", () => {
    const run = s.run();
    assert.equal(pet().status, "GO");
    assert.equal(pet().event?.id, theEvent(run, "petawawa").id);
  });

  test("only Platinum is serviced in Petawawa at 3.5 cm", () => {
    const { config } = s.run();
    assert.deepEqual(tiersDue(config, "petawawa", 3.5), ["platinum"], "this test needs only the Platinum trigger at or under 3.5 cm");
    for (const call of pet().tiers) {
      assert.equal(call.serviced, call.tier === "platinum", call.tier);
      if (call.tier !== "platinum") assert.equal(call.passes, 0, `${call.tier} gets no passes`);
    }
  });

  test("the whole plan is one Platinum only pass", () => {
    assert.deepEqual(kindsInOrder(pet()), ["platinum_only"]);
  });

  test("no pass serves Gold, Silver or Bronze at 3.5 cm", () => {
    for (const p of pet().passes) assert.deepEqual(p.tiers, ["platinum"], p.id);
  });

  test("every tractor runs its Platinum only route and nothing else", () => {
    const { config } = s.run();
    const pass = onlyPass(pet(), "platinum_only");
    assert.deepEqual(unitsOn(pass), PETAWAWA_TRACTORS);
    for (const unit of PETAWAWA_TRACTORS) {
      const u = unitRunOf(pass, unit);
      const r = routeOf(config, unit, PLATINUM_ONLY);
      assert.deepEqual(u.routes.map((x) => x.routeId), [r.id], unit);
      assert.deepEqual(setsRun(u), [PLATINUM_ONLY], unit);
    }
  });

  test("each tractor is timed back from 7:00 a.m. by its Platinum route and the buffer", () => {
    const run = s.run();
    const deadline = morningDeadline(run, "petawawa");
    const pass = onlyPass(pet(), "platinum_only");
    for (const unit of PETAWAWA_TRACTORS) {
      const minutes = routeMinutes(routeOf(run.config, unit, PLATINUM_ONLY), run.config);
      const want = backFrom(deadline, minutes, run.config);
      const u = unitRunOf(pass, unit);
      assert.equal(u.rollAt, want.rollAt, `${unit} should roll at ${clock(want.rollAt)}, the plan says ${clock(u.rollAt)}`);
      assert.equal(u.finishAt, want.finishAt, `${unit} should finish at ${clock(want.finishAt)}, the plan says ${clock(u.finishAt)}`);
    }
  });

  test("the Platinum pass is planned to finish before 7:00 a.m. and is not late", () => {
    const run = s.run();
    const deadline = morningDeadline(run, "petawawa");
    const pass = onlyPass(pet(), "platinum_only");
    assert.equal(pass.deadlineAt, deadline);
    assert.ok(pass.finishAt <= deadline, `finishes ${clock(pass.finishAt)}`);
    assert.equal(pass.late, false);
    assert.equal(flagOf(pet(), "LATE_FOR_7AM"), undefined);
  });

  test("Pembroke, where Platinum is not sold, still stands down at 3.5 cm with no passes", () => {
    const tp = s.run().plan.towns.pembroke;
    assert.equal(tp.status, "STAND_DOWN");
    assert.deepEqual(kindsInOrder(tp), []);
    for (const call of tp.tiers) assert.equal(call.serviced, false, call.tier);
  });
});

// ---------------------------------------------------------------------------
// Storm 2: "6 cm overnight ending 3am: one night pass, all Gold + Platinum by 7am."
// ---------------------------------------------------------------------------

describe("Storm 2: 6 cm overnight ending 3 a.m.", () => {
  const s = S.overnight;
  const pet = (): TownPlan => s.run().plan.towns.petawawa;
  const pem = (): TownPlan => s.run().plan.towns.pembroke;

  test("the weather half sees one 6 cm event that ends at 3 a.m. in each town", () => {
    const run = s.run();
    for (const town of TOWNS) {
      assert.equal(run.input.outlooks[town].events.length, 1, town);
      const ev = theEvent(run, town);
      assert.equal(ev.planCm, 6, town);
      assert.equal(ev.startAt, run.storm.snow.startAt, town);
      assert.equal(ev.endAt, run.storm.snow.endAt, town);
      assert.equal(ev.disagree, false, town);
    }
  });

  test("both towns are GO with the snow three hours away", () => {
    const run = s.run();
    for (const town of TOWNS) {
      const tp = run.plan.towns[town];
      assert.equal(tp.status, "GO", town);
      assert.equal(tp.phase, "imminent", town);
      assert.equal(tp.event?.id, theEvent(run, town).id, town);
    }
  });

  test("every tier sold in each town is serviced at 6 cm, listed most important first", () => {
    const { plan, config } = s.run();
    for (const town of TOWNS) {
      const tp = plan.towns[town];
      assert.deepEqual(tp.tiers.map((c) => c.tier), tiersSold(config, town), town);
      for (const call of tp.tiers) {
        assert.equal(call.serviced, true, `${town} ${call.tier}`);
        assert.equal(call.triggerCm, config.tiers[call.tier].triggerCm, `${town} ${call.tier}`);
      }
    }
  });

  test("Pembroke has no Platinum tier at all", () => {
    assert.ok(!pem().tiers.some((c) => c.tier === "platinum"));
    for (const p of pem().passes) assert.ok(!p.tiers.includes("platinum"), p.id);
  });

  test("Petawawa gets exactly one night pass, for Gold and Platinum", () => {
    const night = onlyPass(pet(), "night");
    sameTiers(night.tiers, ["platinum", "gold"], "night pass tiers");
    assert.deepEqual(unitsOn(night), PETAWAWA_TRACTORS);
  });

  test("Pembroke gets exactly one night pass, for Gold", () => {
    const night = onlyPass(pem(), "night");
    sameTiers(night.tiers, ["gold"], "night pass tiers");
    assert.deepEqual(unitsOn(night), ["TR5M"]);
  });

  test("on the night pass each tractor runs its Gold + Platinum route and nothing else", () => {
    const { config, plan } = s.run();
    for (const town of TOWNS) {
      const night = onlyPass(plan.towns[town], "night");
      for (const u of night.units) {
        const r = routeOf(config, u.unit, GOLD_PLATINUM);
        assert.deepEqual(u.routes.map((x) => x.routeId), [r.id], u.unit);
        assert.equal(u.routes[0].minutes, routeMinutes(r, config), `${u.unit} route minutes`);
        assert.equal(u.routes[0].stops, routeStops(r), `${u.unit} stops`);
        assert.equal(u.slot, u.unit, `${u.unit} drives its own slot on a normal night`);
      }
    }
  });

  test("each Petawawa tractor rolls at 7:00 a.m. less its Gold + Platinum route and the buffer", () => {
    const run = s.run();
    const deadline = morningDeadline(run, "petawawa");
    const night = onlyPass(pet(), "night");
    for (const unit of PETAWAWA_TRACTORS) {
      const minutes = routeMinutes(routeOf(run.config, unit, GOLD_PLATINUM), run.config);
      const want = backFrom(deadline, minutes, run.config);
      const u = unitRunOf(night, unit);
      assert.equal(u.rollAt, want.rollAt, `${unit} should roll at ${clock(want.rollAt)}, the plan says ${clock(u.rollAt)}`);
      assert.equal(u.finishAt, want.finishAt, `${unit} should finish at ${clock(want.finishAt)}, the plan says ${clock(u.finishAt)}`);
      assert.equal(u.minutes, minutes, `${unit} minutes`);
    }
  });

  test("the Pembroke tractor rolls at 7:00 a.m. less its Gold route and the buffer, rounded down to 5 minutes", () => {
    const run = s.run();
    const deadline = morningDeadline(run, "pembroke");
    const minutes = routeMinutes(routeOf(run.config, "TR5M", GOLD_PLATINUM), run.config);
    const want = backFrom(deadline, minutes, run.config);
    const night = onlyPass(pem(), "night");
    const u = unitRunOf(night, "TR5M");
    assert.equal(u.rollAt, want.rollAt, `TR5M should roll at ${clock(want.rollAt)}, the plan says ${clock(u.rollAt)}`);
    assert.ok(u.finishAt >= u.rollAt + minutes * MINUTE && u.finishAt <= want.finishAt, `TR5M finishes ${clock(u.finishAt)}`);
    assert.equal(night.finishAt, want.finishAt, `the pass finish is rounded up to 5 minutes: ${clock(want.finishAt)}`);
  });

  test("the night pass rolls with its first tractor and the operators report before that", () => {
    const { plan, config } = s.run();
    for (const town of TOWNS) {
      const night = onlyPass(plan.towns[town], "night");
      const firstRoll = Math.min(...night.units.map((u) => u.rollAt));
      assert.equal(night.rollAt, firstRoll, town);
      assert.equal(night.reportAt, firstRoll - config.rules.reportBeforeRollMin * MINUTE, town);
    }
  });

  test("the night pass is planned to finish at or before 7:00 a.m.", () => {
    const run = s.run();
    for (const town of TOWNS) {
      const deadline = morningDeadline(run, town);
      const night = onlyPass(run.plan.towns[town], "night");
      assert.equal(night.deadlineAt, deadline, `${town}: the deadline is ${clock(deadline)}`);
      assert.ok(night.finishAt <= deadline, `${town}: finishes ${clock(night.finishAt)}`);
      for (const u of night.units) assert.ok(u.finishAt <= deadline - run.config.rules.bufferMin * MINUTE, `${u.unit} keeps the buffer`);
      assert.equal(night.late, false, town);
      assert.equal(night.lateByMin, 0, town);
    }
  });

  test("the Petawawa night pass finishes exactly one buffer before 7:00 a.m.", () => {
    const run = s.run();
    const night = onlyPass(pet(), "night");
    assert.equal(night.finishAt, morningDeadline(run, "petawawa") - run.config.rules.bufferMin * MINUTE);
  });

  test("wheels roll inside the 2 a.m. to 7 a.m. night window", () => {
    const { plan, config } = s.run();
    const w = config.rules.nightWindow;
    for (const town of TOWNS) {
      for (const u of onlyPass(plan.towns[town], "night").units) {
        assert.ok(inLocalWindow(u.rollAt, w.start, w.end, config.timezone), `${u.unit} rolls ${clock(u.rollAt)}`);
      }
    }
  });

  test("wheels roll after the snow ends wherever the route time allows", () => {
    const run = s.run();
    for (const town of TOWNS) {
      const ev = theEvent(run, town);
      const deadline = morningDeadline(run, town);
      for (const u of onlyPass(run.plan.towns[town], "night").units) {
        const minutes = routeMinutes(routeOf(run.config, u.unit, GOLD_PLATINUM), run.config);
        const latestStart = backFrom(deadline, minutes, run.config).rollAt;
        if (latestStart >= ev.endAt) assert.ok(u.rollAt >= ev.endAt, `${u.unit} can wait for the snow to end but rolls ${clock(u.rollAt)}`);
      }
    }
    // In Petawawa every route is short enough to wait for 3 a.m.
    const petEnd = theEvent(run, "petawawa").endAt;
    for (const u of onlyPass(pet(), "night").units) assert.ok(u.rollAt >= petEnd, `${u.unit} rolls ${clock(u.rollAt)}`);
  });

  test("the night pass says plainly whether snow is still falling when it rolls", () => {
    const run = s.run();
    for (const town of TOWNS) {
      const night = onlyPass(run.plan.towns[town], "night");
      assert.equal(night.snowStillFalling, theEvent(run, town).endAt > night.rollAt, town);
    }
    assert.equal(onlyPass(pet(), "night").snowStillFalling, false, "Petawawa rolls at 3 a.m., as the snow ends");
    assert.equal(onlyPass(pem(), "night").snowStillFalling, true, "Pembroke has to roll ten minutes before the snow ends");
  });

  test("Silver and Bronze are served by a later pass, after the snow ends and after the night pass", () => {
    const run = s.run();
    for (const town of TOWNS) {
      const tp = run.plan.towns[town];
      const night = onlyPass(tp, "night");
      const main = onlyPass(tp, "main");
      sameTiers(main.tiers, tiersSold(run.config, town), `${town} Pass 2 tiers`);
      assert.ok(!night.tiers.includes("silver") && !night.tiers.includes("bronze"), `${town}: the night pass leaves Silver and Bronze`);
      assert.ok(main.rollAt >= theEvent(run, town).endAt, `${town}: Pass 2 rolls ${clock(main.rollAt)}`);
      assert.ok(main.rollAt >= night.finishAt - 5 * MINUTE, `${town}: Pass 2 rolls ${clock(main.rollAt)}, the night pass finishes ${clock(night.finishAt)}`);
      assert.equal(main.deadlineAt, null, `${town}: Pass 2 has no morning deadline`);
    }
  });

  test("on Pass 2 each tractor runs Silver + Bronze first, then Gold + Platinum again", () => {
    const { plan, config } = s.run();
    for (const town of TOWNS) {
      for (const u of onlyPass(plan.towns[town], "main").units) {
        assert.deepEqual(setsRun(u), [SILVER_BRONZE, GOLD_PLATINUM], u.unit);
        assert.deepEqual(u.routes.map((r) => r.routeId), [routeOf(config, u.unit, SILVER_BRONZE).id, routeOf(config, u.unit, GOLD_PLATINUM).id], u.unit);
      }
    }
  });

  test("Pass 2 rolls for each Petawawa tractor when the snow has ended and its night run is finished", () => {
    const run = s.run();
    const ev = theEvent(run, "petawawa");
    const night = onlyPass(pet(), "night");
    const main = onlyPass(pet(), "main");
    for (const unit of PETAWAWA_TRACTORS) {
      const want = Math.max(ev.endAt, run.input.now, unitRunOf(night, unit).finishAt);
      const u = unitRunOf(main, unit);
      const minutes = routeMinutes(routeOf(run.config, unit, SILVER_BRONZE), run.config);
      assert.equal(u.rollAt, want, `${unit} should start Pass 2 at ${clock(want)}, the plan says ${clock(u.rollAt)}`);
      assert.equal(u.routes[0].startAt, want, `${unit} Silver + Bronze leg start`);
      assert.equal(u.routes[0].finishAt, want + minutes * MINUTE, `${unit} Silver + Bronze leg finish`);
    }
  });

  test("the Gold + Platinum leg of Pass 2 waits for the city plow", () => {
    const run = s.run();
    for (const town of TOWNS) {
      const tp = run.plan.towns[town];
      const cityAt = theEvent(run, town).endAt + run.config.rules.ridge.cityPlowHoursAfterEnd[town] * HOUR;
      assert.equal(tp.ridge.cityPlowExpectedAt, cityAt, `${town}: the city is expected at ${clock(cityAt)}`);
      for (const u of onlyPass(tp, "main").units) {
        const [first, second] = u.routes;
        assert.ok(second.startAt >= cityAt, `${u.unit} starts its Gold + Platinum leg ${clock(second.startAt)}, before the city at ${clock(cityAt)}`);
        assert.ok(second.startAt >= first.finishAt, `${u.unit} legs run one after the other`);
        // No dawdling either: it goes as soon as both are true (give or take the 5 minute rounding).
        assert.ok(second.startAt <= Math.max(cityAt, ceilTo(first.finishAt, 5)), `${u.unit} starts its Gold + Platinum leg ${clock(second.startAt)}`);
      }
    }
  });

  test("the plan is the night pass and Pass 2, nothing else", () => {
    const { plan } = s.run();
    for (const town of TOWNS) {
      assert.deepEqual(kindsInOrder(plan.towns[town]), ["night", "main"], town);
      assert.equal(plan.towns[town].ridge.returnPass, false, `${town}: the Gold + Platinum leg waited for the city, so no ridge return`);
    }
  });

  test("Gold and Platinum get two passes, Silver and Bronze one", () => {
    const { plan, config } = s.run();
    for (const town of TOWNS) {
      for (const call of plan.towns[town].tiers) {
        const covering = plan.towns[town].passes.filter((p) => p.tiers.includes(call.tier)).length;
        assert.equal(call.passes, covering, `${town} ${call.tier}: the call counts the passes that cover it`);
        assert.equal(call.passes, config.tiers[call.tier].passes, `${town} ${call.tier}: the package's normal number of passes`);
      }
    }
  });

  test("nothing in the plan says the 7:00 a.m. promise cannot be kept", () => {
    const { plan } = s.run();
    for (const town of TOWNS) {
      for (const code of CANNOT_FINISH) assert.equal(flagOf(plan.towns[town], code), undefined, `${town}: ${code}`);
      for (const p of plan.towns[town].passes) assert.equal(p.late, false, p.id);
    }
  });
});

// ---------------------------------------------------------------------------
// Storm 3: "20 and up cm all day storm: paced passes plus cleanup."
// ---------------------------------------------------------------------------

describe("Storm 3: a 24 cm all day storm", () => {
  const s = S.allDay;

  /** The smallest blower limit among the town's tractors for this snow type, cm. */
  function limitCm(run: Run, town: TownId): number {
    const type = theEvent(run, town).snowType;
    return Math.min(...run.config.units.filter((u) => u.town === town).map((u) => depthLimitCm(u, type)));
  }

  test("the weather half sees 24 cm of wet snow over 16 hours", () => {
    const run = s.run();
    for (const town of TOWNS) {
      const ev = theEvent(run, town);
      assert.equal(ev.planCm, 24, town);
      assert.equal(ev.durationHours, 16, town);
      assert.equal(ev.snowType, "wet", town);
      assert.equal(ev.startAt, run.storm.snow.startAt, town);
      assert.equal(ev.endAt, run.storm.snow.endAt, town);
      assert.ok(ev.planCm >= run.config.rules.heavyCm, "this test needs a heavy event");
    }
  });

  test("both towns are GO and the event is flagged as heavy", () => {
    const { plan } = s.run();
    for (const town of TOWNS) {
      assert.equal(plan.towns[town].status, "GO", town);
      needFlag(plan.towns[town], "HEAVY_EVENT", "warn");
    }
  });

  test("several storm passes are planned while the snow is falling", () => {
    const run = s.run();
    for (const town of TOWNS) {
      const storms = passesOf(run.plan.towns[town], "storm");
      assert.ok(storms.length >= 2, `${town}: ${storms.length} storm passes`);
      for (const p of storms) assert.ok(p.rollAt < theEvent(run, town).endAt, `${p.id} rolls ${clock(p.rollAt)}, after the snow has ended`);
    }
  });

  test("the first storm pass rolls when the lowest serviced trigger depth has fallen", () => {
    const run = s.run();
    for (const town of TOWNS) {
      const ev = theEvent(run, town);
      const reachedAt = whenSnowReaches(ev.hourly, lowestDueTriggerCm(run.config, town, ev.planCm));
      assert.ok(reachedAt != null);
      const first = passesOf(run.plan.towns[town], "storm")[0];
      assert.ok(first, `${town}: no storm pass`);
      assert.equal(first.rollAt % (5 * MINUTE), 0, `${town}: rolls on a 5 minute mark`);
      assert.ok(
        first.rollAt <= reachedAt + 1000 && first.rollAt > reachedAt - 5 * MINUTE - 1000,
        `${town}: the trigger depth is down at ${clock(reachedAt)}, the first storm pass rolls ${clock(first.rollAt)}`,
      );
    }
    // In Petawawa that is 3 cm, two hours in: on the hour, so no rounding.
    const pet = theEvent(run, "petawawa");
    assert.equal(passesOf(run.plan.towns.petawawa, "storm")[0].rollAt, whenSnowReaches(pet.hourly, run.config.tiers.platinum.triggerCm));
  });

  test("each storm pass covers every serviced tier", () => {
    const { plan, config } = s.run();
    for (const town of TOWNS) {
      for (const p of passesOf(plan.towns[town], "storm")) sameTiers(p.tiers, tiersSold(config, town), p.id);
    }
  });

  test("on a storm pass each tractor runs Gold + Platinum first, then Silver + Bronze", () => {
    const { plan } = s.run();
    for (const town of TOWNS) {
      for (const p of passesOf(plan.towns[town], "storm")) {
        assert.ok(p.units.length > 0, p.id);
        for (const u of p.units) assert.deepEqual(setsRun(u), [GOLD_PLATINUM, SILVER_BRONZE], `${p.id} ${u.unit}`);
      }
    }
  });

  test("storm passes follow one another as fast as the routes allow", () => {
    const run = s.run();
    for (const town of TOWNS) {
      const ev = theEvent(run, town);
      const trigger = lowestDueTriggerCm(run.config, town, ev.planCm);
      const storms = passesOf(run.plan.towns[town], "storm");
      for (let i = 1; i < storms.length; i++) {
        const prev = storms[i - 1];
        const next = storms[i];
        const enoughSnowAt = whenSnowReaches(ev.hourly, trigger, prev.rollAt);
        assert.ok(enoughSnowAt != null, `${next.id}: not enough new snow for another pass`);
        const firstTractorFree = Math.min(...prev.units.map((u) => u.finishAt));
        const earliest = Math.max(firstTractorFree, enoughSnowAt) - 5 * MINUTE;
        const latest = Math.max(prev.finishAt, enoughSnowAt);
        assert.ok(
          next.rollAt >= earliest && next.rollAt <= latest,
          `${next.id} rolls ${clock(next.rollAt)}; the pass before finishes ${clock(prev.finishAt)} and the snow is back to the trigger at ${clock(enoughSnowAt)}`,
        );
      }
    }
  });

  test("a single tractor town starts each storm pass the moment the one before finishes", () => {
    const run = s.run();
    const storms = passesOf(run.plan.towns.pembroke, "storm");
    assert.ok(storms.length >= 2);
    for (let i = 1; i < storms.length; i++) assert.equal(storms[i].rollAt, storms[i - 1].finishAt, storms[i].id);
  });

  test("storm passes keep coming until the snow ends", () => {
    const run = s.run();
    for (const town of TOWNS) {
      const ev = theEvent(run, town);
      const storms = passesOf(run.plan.towns[town], "storm");
      const last = storms[storms.length - 1];
      assert.ok(last, `${town}: no storm pass`);
      const enoughSnowAt = whenSnowReaches(ev.hourly, lowestDueTriggerCm(run.config, town, ev.planCm), last.rollAt);
      if (enoughSnowAt != null) {
        const another = Math.max(last.finishAt, enoughSnowAt);
        assert.ok(another >= ev.endAt, `${town}: one more storm pass could roll at ${clock(another)}, before the snow ends at ${clock(ev.endAt)}`);
      }
    }
  });

  test("the snow that builds up between passes never goes over the blower limit for wet snow", () => {
    const run = s.run();
    for (const town of TOWNS) {
      const ev = theEvent(run, town);
      const limit = limitCm(run, town);
      const tp = run.plan.towns[town];
      const clearing = [...passesOf(tp, "storm"), ...passesOf(tp, "cleanup")].sort(byRoll);
      assert.ok(clearing.length >= 2, `${town}: ${clearing.length} clearing passes`);
      let since = ev.startAt;
      for (const p of clearing) {
        const depth = snowBetween(ev.hourly, since, p.rollAt);
        assert.ok(depth <= limit + 0.05, `${p.id}: ${depth.toFixed(1)} cm has built up by ${clock(p.rollAt)}, the limit for ${ev.snowType} snow is ${limit} cm`);
        since = p.rollAt;
      }
      // Nothing is left on the ground after the last of them rolls.
      assert.ok(snowBetween(ev.hourly, since, ev.endAt + 48 * HOUR) < 0.05, `${town}: snow falls after the last clearing pass rolls`);
    }
  });

  test("the blower limit used for wet snow is tighter than for dry snow", () => {
    const run = s.run();
    for (const u of run.config.units) assert.ok(depthLimitCm(u, "wet") < depthLimitCm(u, "dry"), u.id);
    for (const town of TOWNS) assert.ok(theEvent(run, town).planCm > limitCm(run, town), `${town}: the storm is deeper than one pass can take, so pacing matters`);
  });

  test("each storm pass gives its depth at roll: the snow since the pass before it rolled", () => {
    const run = s.run();
    for (const town of TOWNS) {
      const ev = theEvent(run, town);
      let since = ev.startAt;
      for (const p of passesOf(run.plan.towns[town], "storm")) {
        const depth = snowBetween(ev.hourly, since, p.rollAt);
        assert.ok(Math.abs(p.depthAtRollCm - depth) <= 0.15, `${p.id}: depth at roll should be about ${depth.toFixed(2)} cm, the plan says ${p.depthAtRollCm}`);
        since = p.rollAt;
      }
    }
  });

  test("no pass is over the blower limit and no depth warning is raised", () => {
    const run = s.run();
    for (const town of TOWNS) {
      const tp = run.plan.towns[town];
      assert.equal(flagOf(tp, "DEPTH_OVER_LIMIT"), undefined, town);
      for (const p of tp.passes) assert.ok(p.depthAtRollCm <= limitCm(run, town) + 0.05, `${p.id}: ${p.depthAtRollCm} cm at roll`);
    }
  });

  test("one cleanup pass follows after the snow ends, in place of Pass 2", () => {
    const run = s.run();
    for (const town of TOWNS) {
      const tp = run.plan.towns[town];
      const cleanup = onlyPass(tp, "cleanup");
      assert.ok(cleanup.rollAt >= theEvent(run, town).endAt, `${town}: cleanup rolls ${clock(cleanup.rollAt)}`);
      for (const p of passesOf(tp, "storm")) assert.ok(cleanup.rollAt > p.rollAt, `${town}: cleanup comes after ${p.id}`);
      assert.deepEqual(passesOf(tp, "main"), [], `${town}: no separate Pass 2 on a heavy event`);
    }
  });

  /**
   * The owner's rule for the cleanup after a heavy storm: when the trigger depth has fallen again on Gold and Platinum
   * since they were last cleared, they go first and against the next 7 a.m.; the city's ridge is left to the ridge
   * return pass. Otherwise Silver + Bronze go first and the Gold + Platinum leg waits for the city plow.
   */
  const goldFirst = (run: Run, town: TownId): boolean =>
    onlyPass(run.plan.towns[town], "cleanup").depthAtRollCm >= goldPlatinumTriggerCm(run.config, town, theEvent(run, town).planCm);

  test("the cleanup pass covers every serviced tier: Gold + Platinum first when trigger depth is waiting on them, else Silver + Bronze first", () => {
    const run = s.run();
    const { plan, config } = run;
    for (const town of TOWNS) {
      const cleanup = onlyPass(plan.towns[town], "cleanup");
      sameTiers(cleanup.tiers, tiersSold(config, town), `${town} cleanup tiers`);
      assert.ok(cleanup.units.length > 0, town);
      const order: RouteSet[] = goldFirst(run, town) ? [GOLD_PLATINUM, SILVER_BRONZE] : [SILVER_BRONZE, GOLD_PLATINUM];
      for (const u of cleanup.units) assert.deepEqual(setsRun(u), order, `${u.unit}: ${cleanup.depthAtRollCm} cm waiting at the cleanup`);
    }
    assert.ok(TOWNS.some((town) => goldFirst(run, town)), "this storm should leave trigger depth waiting on Gold + Platinum in at least one town");
  });

  test("with trigger depth waiting, the cleanup's Gold + Platinum leg rolls at once against 7 a.m. and does not wait for the city plow", () => {
    const run = s.run();
    for (const town of TOWNS) {
      if (!goldFirst(run, town)) continue;
      const tp = run.plan.towns[town];
      const cleanup = onlyPass(tp, "cleanup");
      const deadline = nextLocal(cleanup.rollAt, run.config.rules.clearBy, run.config.timezone);
      assert.equal(cleanup.deadlineAt, deadline, `${town}: the cleanup's deadline is ${clock(deadline)}`);
      for (const u of cleanup.units) {
        const [gold] = u.routes;
        assert.equal(gold.startAt, cleanup.rollAt, `${u.unit} starts its Gold + Platinum leg ${clock(gold.startAt)}`);
        assert.ok(gold.finishAt <= deadline, `${u.unit} finishes Gold + Platinum ${clock(gold.finishAt)}`);
      }
      assert.equal(cleanup.late, false, town);
      assert.equal(tp.ridge.returnPass, true, `${town}: the city's ridge is left to the ridge return pass`);
    }
  });

  test("with no trigger depth waiting, the cleanup's Gold + Platinum leg waits for the city plow", () => {
    const run = s.run();
    for (const town of TOWNS) {
      if (goldFirst(run, town)) continue;
      const tp = run.plan.towns[town];
      const cityAt = theEvent(run, town).endAt + run.config.rules.ridge.cityPlowHoursAfterEnd[town] * HOUR;
      assert.equal(tp.ridge.cityPlowExpectedAt, cityAt, town);
      for (const u of onlyPass(tp, "cleanup").units) {
        const [first, second] = u.routes;
        assert.ok(second.startAt >= cityAt && second.startAt >= first.finishAt, `${u.unit} starts its Gold + Platinum leg ${clock(second.startAt)}`);
        assert.ok(second.startAt <= Math.max(cityAt, ceilTo(first.finishAt, 5)), `${u.unit} starts its Gold + Platinum leg ${clock(second.startAt)}`);
      }
    }
  });

  test("after a heavy storm a ridge return pass is planned for when the city would be late", () => {
    const run = s.run();
    for (const town of TOWNS) {
      const tp = run.plan.towns[town];
      const lateAt = theEvent(run, town).endAt + run.config.rules.ridge.lateAfterHours * HOUR;
      assert.equal(tp.ridge.returnPass, true, town);
      const back = onlyPass(tp, "ridge_return");
      assert.equal(back.rollAt, lateAt, `${town}: the ridge return should roll ${clock(lateAt)}, the plan says ${clock(back.rollAt)}`);
      for (const u of back.units) assert.deepEqual(setsRun(u), [GOLD_PLATINUM], u.unit);
      sameTiers(back.tiers, tiersSold(run.config, town).filter((t) => t === "gold" || t === "platinum"), `${town} ridge return tiers`);
    }
  });
});

// ---------------------------------------------------------------------------
// Storm 4: "Snow changing to freezing rain: salt call and slush clear."
// ---------------------------------------------------------------------------

describe("Storm 4: snow changing to freezing rain", () => {
  const s = S.ice;

  test("the weather half sees 7 cm, a changeover, freezing rain, rain on the snow and a fast freeze the next afternoon", () => {
    const run = s.run();
    for (const town of TOWNS) {
      const ev = theEvent(run, town);
      assert.equal(ev.planCm, 7, town);
      assert.equal(ev.endAt, run.storm.snow.endAt, town);
      assert.equal(ev.ice.changeover, true, town);
      assert.ok(ev.ice.freezingRainMm >= run.config.rules.ice.freezingRainMm, town);
      assert.equal(ev.ice.freezingRainEndAt, run.storm.freezingRainEndAt, town);
      assert.ok(ev.ice.rainOnSnowMm >= run.config.rules.ice.rainOnSnowMm, town);
      assert.equal(ev.temp.flashFreezeAt, run.storm.freezeAt, town);
      assert.equal(ev.temp.refreezeAt, null, town);
    }
  });

  test("both towns are GO for the snow", () => {
    const run = s.run();
    for (const town of TOWNS) {
      assert.equal(run.plan.towns[town].status, "GO", town);
      assert.equal(run.plan.towns[town].event?.id, theEvent(run, town).id, town);
    }
  });

  test("salt is recommended in both towns", () => {
    const { plan } = s.run();
    for (const town of TOWNS) {
      assert.equal(plan.towns[town].salt.recommended, true, town);
      assert.ok(plan.towns[town].salt.reason.length > 0, `${town}: the salt call gives a reason`);
    }
  });

  test("the salt call counts the add-on customers the dispatcher gave, town by town", () => {
    const { plan, input } = s.run();
    assert.deepEqual(input.saltCustomers, SALT_CUSTOMERS);
    for (const town of TOWNS) assert.equal(plan.towns[town].salt.customers, SALT_CUSTOMERS[town], town);
  });

  test("the salt call names freezing rain as a cause", () => {
    const { plan } = s.run();
    for (const town of TOWNS) assert.ok(plan.towns[town].salt.causes.includes("freezing_rain"), `${town}: causes are [${plan.towns[town].salt.causes.join(", ")}]`);
  });

  test("the salt call also names the rain on new snow and the flash freeze", () => {
    const { plan } = s.run();
    for (const town of TOWNS) {
      const causes = plan.towns[town].salt.causes;
      assert.ok(causes.includes("rain_on_snow"), `${town}: causes are [${causes.join(", ")}]`);
      assert.ok(causes.includes("flash_freeze"), `${town}: causes are [${causes.join(", ")}]`);
    }
  });

  test("salt goes down once the freezing rain has ended", () => {
    const run = s.run();
    for (const town of TOWNS) {
      const endsAt = theEvent(run, town).ice.freezingRainEndAt;
      assert.ok(endsAt != null);
      const applyAt = run.plan.towns[town].salt.applyAt;
      assert.equal(applyAt, endsAt, `${town}: salt should go down at ${clock(endsAt)}, the plan says ${applyAt == null ? "no time" : clock(applyAt)}`);
    }
  });

  test("a SALT_CALL warning is raised in both towns", () => {
    const { plan } = s.run();
    for (const town of TOWNS) needFlag(plan.towns[town], "SALT_CALL", "warn");
  });

  test("the slush has a clear-by time, no later than the freeze", () => {
    const run = s.run();
    for (const town of TOWNS) {
      const freezeAt = freezeOf(theEvent(run, town));
      const clearBy = run.plan.towns[town].salt.slushClearBy;
      assert.ok(clearBy != null, `${town}: no slush clear-by time`);
      assert.ok(clearBy <= freezeAt, `${town}: slush clear-by is ${clock(clearBy)}, after the freeze at ${clock(freezeAt)}`);
      assert.ok(clearBy > run.input.now, `${town}: slush clear-by is ${clock(clearBy)}, already past`);
    }
  });

  test("a SLUSH_BEFORE_FREEZE warning is raised in both towns", () => {
    const { plan } = s.run();
    for (const town of TOWNS) needFlag(plan.towns[town], "SLUSH_BEFORE_FREEZE", "warn");
  });

  test("a pass that covers every serviced tier finishes before the freeze", () => {
    const run = s.run();
    for (const town of TOWNS) {
      const tp = run.plan.towns[town];
      const freezeAt = freezeOf(theEvent(run, town));
      const due = tiersDue(run.config, town, theEvent(run, town).planCm);
      const inTime = tp.passes.filter(
        (p) => (p.kind === "slush_clear" || p.kind === "main") && due.every((t) => p.tiers.includes(t)) && p.finishAt <= freezeAt,
      );
      assert.ok(inTime.length > 0, `${town}: no slush clear pass or Pass 2 finishes before the freeze at ${clock(freezeAt)}; the plan has [${kindsInOrder(tp).join(", ")}]`);
      for (const p of passesOf(tp, "slush_clear")) {
        assert.ok(p.finishAt <= freezeAt, `${p.id} finishes ${clock(p.finishAt)}, after the freeze`);
        assert.ok(p.rollAt >= run.input.now, `${p.id} rolls in the past`);
      }
    }
  });

  test("no separate slush pass is added, because Pass 2 already finishes before the freeze", () => {
    const run = s.run();
    for (const town of TOWNS) {
      const tp = run.plan.towns[town];
      const freezeAt = freezeOf(theEvent(run, town));
      const main = onlyPass(tp, "main");
      assert.ok(main.finishAt <= freezeAt, `${town}: Pass 2 finishes ${clock(main.finishAt)}, the freeze is ${clock(freezeAt)}`);
      assert.deepEqual(passesOf(tp, "slush_clear"), [], `${town}: Pass 2 already clears the slush in time`);
    }
  });

  test("salt is costed and priced per application for the add-on customers", () => {
    const { plan, config } = s.run();
    const customers = SALT_CUSTOMERS.petawawa + SALT_CUSTOMERS.pembroke;
    const price = config.money.salt.priceCentsPerApplication;
    const cost = config.money.salt.costCentsPerApplication;
    assert.ok(price != null && cost != null, "this test needs a salt price and cost in the test config");
    assert.equal(plan.money.saltRevenueCents, customers * price);
    assert.equal(plan.money.saltCostCents, customers * cost);
  });
});

// ---------------------------------------------------------------------------
// Storm 5: "8 cm dry snow then 50 km/h wind: drift touch up."
// ---------------------------------------------------------------------------

describe("Storm 5: 8 cm of dry snow, then 50 km/h wind", () => {
  const s = S.windy;
  const calm = S.calm;

  test("the weather half sees 8 cm of dry snow, likely drifting, and the wind dropping at 5 p.m.", () => {
    const run = s.run();
    for (const town of TOWNS) {
      const ev = theEvent(run, town);
      assert.equal(ev.planCm, 8, town);
      assert.equal(ev.snowType, "dry", town);
      assert.equal(ev.wind.maxGustKph, 50, town);
      assert.equal(ev.wind.drift, "likely", town);
      assert.equal(ev.wind.windDropsAt, run.storm.windDropsAt, town);
    }
  });

  test("a drift touch up pass is planned in both towns", () => {
    const { plan } = s.run();
    for (const town of TOWNS) onlyPass(plan.towns[town], "drift_touchup");
  });

  test("the drift touch up does not roll until the wind has dropped", () => {
    const run = s.run();
    for (const town of TOWNS) {
      const dropsAt = theEvent(run, town).wind.windDropsAt;
      assert.ok(dropsAt != null);
      const touchup = onlyPass(run.plan.towns[town], "drift_touchup");
      assert.ok(touchup.rollAt >= dropsAt, `${town}: rolls ${clock(touchup.rollAt)}, the wind drops ${clock(dropsAt)}`);
      for (const u of touchup.units) assert.ok(u.rollAt >= dropsAt, `${u.unit} rolls ${clock(u.rollAt)}`);
    }
  });

  test("the drift touch up rolls at the later of the wind dropping and the last pass finishing", () => {
    const run = s.run();
    for (const town of TOWNS) {
      const tp = run.plan.towns[town];
      const dropsAt = theEvent(run, town).wind.windDropsAt;
      assert.ok(dropsAt != null);
      const touchup = onlyPass(tp, "drift_touchup");
      const lastFinish = Math.max(...tp.passes.filter((p) => p.kind !== "drift_touchup").map((p) => p.finishAt));
      const want = Math.max(dropsAt, lastFinish);
      assert.equal(touchup.rollAt, want, `${town}: should roll ${clock(want)}, the plan says ${clock(touchup.rollAt)}`);
      // Here the other passes are long done, so that is the moment the wind drops.
      assert.equal(touchup.rollAt, run.storm.windDropsAt, town);
    }
  });

  test("the drift touch up is the last pass of the plan", () => {
    const { plan } = s.run();
    for (const town of TOWNS) {
      const order = kindsInOrder(plan.towns[town]);
      assert.equal(order[order.length - 1], "drift_touchup", `${town}: [${order.join(", ")}]`);
    }
  });

  test("the drift touch up covers every serviced tier, Gold + Platinum first", () => {
    const { plan, config } = s.run();
    for (const town of TOWNS) {
      const touchup = onlyPass(plan.towns[town], "drift_touchup");
      sameTiers(touchup.tiers, tiersSold(config, town), `${town} touch up tiers`);
      assert.ok(touchup.units.length > 0, town);
      for (const u of touchup.units) assert.deepEqual(setsRun(u), [GOLD_PLATINUM, SILVER_BRONZE], u.unit);
    }
  });

  test("a DRIFT warning is raised in both towns", () => {
    const { plan } = s.run();
    for (const town of TOWNS) needFlag(plan.towns[town], "DRIFT", "warn");
  });

  test("the same snow with calm wind has no drifting in the outlook", () => {
    const run = calm.run();
    for (const town of TOWNS) {
      assert.equal(theEvent(run, town).planCm, 8, town);
      assert.equal(theEvent(run, town).wind.drift, "none", town);
    }
  });

  test("the same snow with calm wind has no drift touch up pass and no DRIFT warning", () => {
    const { plan } = calm.run();
    for (const town of TOWNS) {
      assert.deepEqual(passesOf(plan.towns[town], "drift_touchup"), [], town);
      assert.equal(flagOf(plan.towns[town], "DRIFT"), undefined, town);
    }
  });

  test("apart from the touch up, the windy plan and the calm plan are the same passes at the same times", () => {
    const windy = s.run().plan;
    const quiet = calm.run().plan;
    const shape = (tp: TownPlan) =>
      tp.passes.filter((p) => p.kind !== "drift_touchup").sort(byRoll).map((p) => ({ id: p.id, rollAt: p.rollAt, finishAt: p.finishAt }));
    for (const town of TOWNS) assert.deepEqual(shape(windy.towns[town]), shape(quiet.towns[town]), town);
  });
});

// ---------------------------------------------------------------------------
// Storm 6: "Two events 20 hours apart: fatigue and second crew call."
// ---------------------------------------------------------------------------

describe("Storm 6: two events 20 hours apart", () => {
  const s = S.twoEvents20;
  const far = S.twoEvents30;

  test("the weather half sees two 6 cm events, the second starting 20 hours after the first ends", () => {
    const run = s.run();
    const second = run.storm.second;
    assert.ok(second);
    for (const town of TOWNS) {
      const events = run.input.outlooks[town].events;
      assert.equal(events.length, 2, town);
      assert.equal(events[0].planCm, 6, town);
      assert.equal(events[1].planCm, 6, town);
      assert.equal(events[1].startAt, second.startAt, town);
      assert.equal((events[1].startAt - events[0].endAt) / HOUR, 20, town);
    }
  });

  test("the plan is for the first event, and the second is listed as coming later", () => {
    const run = s.run();
    for (const town of TOWNS) {
      const tp = run.plan.towns[town];
      const [first, second] = run.input.outlooks[town].events;
      assert.equal(tp.status, "GO", town);
      assert.equal(tp.event?.id, first.id, town);
      assert.deepEqual(tp.laterEvents.map((e) => e.id), [second.id], town);
      for (const p of tp.passes) assert.equal(p.eventId, first.id, p.id);
    }
  });

  test("the follow-up is carried on the first event: likely, 20 hours after, 6 cm", () => {
    const run = s.run();
    const second = run.storm.second;
    assert.ok(second);
    for (const town of TOWNS) {
      const followUp = run.plan.towns[town].event?.followUp;
      assert.ok(followUp, town);
      assert.equal(followUp.likely, true, town);
      assert.equal(followUp.gapHours, 20, town);
      assert.equal(followUp.startAt, second.startAt, town);
      assert.equal(followUp.cm, second.cm, town);
      assert.ok(followUp.chancePct >= 50, town);
    }
  });

  test("a FATIGUE warning is raised and gives the 20 hour gap", () => {
    const { plan } = s.run();
    for (const town of TOWNS) {
      const f = needFlag(plan.towns[town], "FATIGUE", "warn");
      assert.match(words(f), /\b20\b/, `${town}: the warning should give the gap in hours: "${words(f)}"`);
    }
  });

  test("the crew plan calls for a second crew, because 20 hours is inside the second crew gap", () => {
    const { plan, config } = s.run();
    assert.ok(20 < config.rules.secondCrewGapHours, "this test needs a second crew gap above 20 hours");
    assert.equal(plan.crew.secondCrew.needed, true);
  });

  test("the second crew call says why, with the gap", () => {
    const { plan } = s.run();
    assert.match(plan.crew.secondCrew.reason, /\b20\b/, `the reason should give the gap in hours: "${plan.crew.secondCrew.reason}"`);
  });

  test("every working tractor has a shift in the crew plan", () => {
    const { plan } = s.run();
    const working = [...new Set(TOWNS.flatMap((town) => plan.towns[town].passes.flatMap((p) => p.units.map((u) => u.unit))))].sort();
    assert.deepEqual(working, ["TR1", "TR2", "TR3", "TR5M"]);
    const shifts = plan.crew.shifts.map((x) => x.who);
    for (const unit of working) assert.ok(shifts.includes(unit), `no shift for ${unit}: [${shifts.join(", ")}]`);
  });

  test("with 30 hours between the events the follow-up is still flagged as a fatigue risk", () => {
    const run = far.run();
    for (const town of TOWNS) {
      const followUp = run.plan.towns[town].event?.followUp;
      assert.ok(followUp, town);
      assert.equal(followUp.likely, true, town);
      assert.equal(followUp.gapHours, 30, town);
      needFlag(run.plan.towns[town], "FATIGUE", "warn");
    }
  });

  test("with 30 hours between the events it is a rest call, not a second crew, unless a shift is already over its limit", () => {
    const { plan, config } = far.run();
    assert.ok(30 >= config.rules.secondCrewGapHours, "this test needs a second crew gap of 30 hours or less");
    const overLimit = plan.crew.shifts.some((x) => x.overLimit);
    assert.equal(plan.crew.secondCrew.needed, overLimit, `second crew reason: "${plan.crew.secondCrew.reason}"`);
    assert.ok(plan.crew.secondCrew.reason.length > 0, "the rest call is put in words");
  });
});

// ---------------------------------------------------------------------------
// Storm 7: "TR2 down mid event: breakdown replan."
// ---------------------------------------------------------------------------

describe("Storm 7: TR2 goes down in the middle of the event", () => {
  const before = S.beforeBreakdown;
  const after = S.tr2Down;
  const late = S.tr2DownLate;
  /** Who covers which breakdown slot once TR2 is out, by the written rule. */
  const COVER: Record<string, string> = { TR1: "PET-A", TR3: "PET-B", TR5M: "PEM-1" };

  test("the plan is asked for at 11:30 p.m. with the snow falling", () => {
    const run = before.run();
    for (const town of TOWNS) {
      const ev = theEvent(run, town);
      assert.equal(ev.ongoing, true, town);
      assert.equal(ev.fallenCm, 2.5, town);
      assert.equal(run.plan.towns[town].status, "GO", town);
      assert.equal(run.plan.towns[town].phase, "happening", town);
    }
  });

  test("before the breakdown it is a normal night on the normal routes", () => {
    const { plan, config } = before.run();
    assert.equal(plan.breakdown, false);
    assert.deepEqual(plan.down, []);
    const normal = new Set(config.routes.filter((r) => !r.breakdown).map((r) => r.id));
    for (const r of allRouteRuns(plan)) assert.ok(normal.has(r.routeId), `${r.routeId} is not a normal route`);
    assert.deepEqual(unitsOn(onlyPass(plan.towns.petawawa, "night")), PETAWAWA_TRACTORS);
    assert.equal(flagOf(plan.towns.petawawa, "BREAKDOWN"), undefined);
  });

  test("with TR2 down the plan says it is a breakdown plan and lists TR2 as down", () => {
    const { plan } = after.run();
    assert.equal(plan.breakdown, true);
    assert.deepEqual(plan.down, ["TR2"]);
    assert.equal(plan.signature.breakdown, true);
  });

  test("with TR2 down every run in both towns uses a route from the breakdown set", () => {
    const { plan, config } = after.run();
    const breakdown = new Set(config.routes.filter((r) => r.breakdown).map((r) => r.id));
    const runs = allRouteRuns(plan);
    assert.ok(runs.length > 0, "the breakdown plan has no runs at all");
    for (const r of runs) assert.ok(breakdown.has(r.routeId), `${r.routeId} is not a breakdown route`);
  });

  test("TR2 has no runs and no shift", () => {
    const { plan } = after.run();
    for (const town of TOWNS) {
      for (const p of plan.towns[town].passes) assert.ok(!p.units.some((u) => u.unit === "TR2"), `${p.id} still uses TR2`);
    }
    assert.ok(!plan.crew.shifts.some((x) => x.who === "TR2"), "TR2 still has a shift");
  });

  test("TR1 takes slot PET-A, TR3 takes PET-B and TR5M takes PEM-1", () => {
    const { plan, config } = after.run();
    const seen = new Set<string>();
    for (const town of TOWNS) {
      for (const p of plan.towns[town].passes) {
        for (const u of p.units) {
          seen.add(u.unit);
          assert.equal(u.slot, COVER[u.unit], `${p.id}: ${u.unit} should cover ${COVER[u.unit]}`);
          for (const r of u.routes) {
            const route = config.routes.find((x) => x.id === r.routeId);
            assert.equal(route?.slot, u.slot, `${p.id}: ${u.unit} runs ${r.routeId}, which is not a ${u.slot} route`);
          }
        }
      }
    }
    assert.deepEqual([...seen].sort(), ["TR1", "TR3", "TR5M"]);
  });

  test("a BREAKDOWN warning says who covers what", () => {
    const { plan } = after.run();
    const flags = TOWNS.flatMap((town) => plan.towns[town].flags.filter((f) => f.code === "BREAKDOWN"));
    assert.ok(flags.length > 0, "no BREAKDOWN flag");
    for (const f of flags) assert.equal(f.level, "warn");
    const said = flags.map(words).join(" ");
    for (const name of ["TR1", "TR3", "PET-A", "PET-B"]) assert.ok(said.includes(name), `the warning should name ${name}: "${said}"`);
  });

  test("two tractors cover the two Petawawa slots, so no unit is short", () => {
    const { plan } = after.run();
    for (const town of TOWNS) assert.equal(flagOf(plan.towns[town], "UNIT_SHORT"), undefined, town);
  });

  test("the same passes are planned under the same ids as before the breakdown", () => {
    const ids = (run: Run, town: TownId) => run.plan.towns[town].passes.map((p) => p.id).sort();
    for (const town of TOWNS) assert.deepEqual(ids(after.run(), town), ids(before.run(), town), town);
  });

  test("every pass still makes as many Petawawa stops as it did before the breakdown", () => {
    const was = before.run().plan.towns.petawawa;
    const now = after.run().plan.towns.petawawa;
    assert.ok(was.passes.length > 0);
    for (const p of was.passes) {
      const replanned = now.passes.find((x) => x.id === p.id);
      assert.ok(replanned, `${p.id} is missing from the breakdown plan`);
      assert.deepEqual(stopsBySet(replanned), stopsBySet(p), `${p.id}: stops by route set`);
    }
  });

  test("the night pass still reaches every Gold and Platinum driveway in the route table", () => {
    const { plan, config } = after.run();
    const table = tableStops(config, "petawawa", GOLD_PLATINUM, false);
    assert.equal(tableStops(config, "petawawa", GOLD_PLATINUM, true), table, "the made-up breakdown set should cover the same driveways");
    assert.deepEqual(stopsBySet(onlyPass(plan.towns.petawawa, "night")), { [GOLD_PLATINUM]: table });
  });

  test("Pass 2 still reaches every Petawawa driveway of every tier", () => {
    const { plan, config } = after.run();
    assert.deepEqual(stopsBySet(onlyPass(plan.towns.petawawa, "main")), {
      [SILVER_BRONZE]: tableStops(config, "petawawa", SILVER_BRONZE, false),
      [GOLD_PLATINUM]: tableStops(config, "petawawa", GOLD_PLATINUM, false),
    });
  });

  test("the night pass is timed again on the longer breakdown routes", () => {
    const run = after.run();
    const deadline = morningDeadline(run, "petawawa");
    const night = onlyPass(run.plan.towns.petawawa, "night");
    assert.deepEqual(unitsOn(night), ["TR1", "TR3"]);
    for (const unit of ["TR1", "TR3"]) {
      const minutes = routeMinutes(routeOf(run.config, COVER[unit], GOLD_PLATINUM, true), run.config);
      const want = backFrom(deadline, minutes, run.config);
      assert.ok(want.rollAt >= run.input.now, "this test needs the new start to be still ahead");
      const u = unitRunOf(night, unit);
      assert.equal(u.rollAt, want.rollAt, `${unit} should roll at ${clock(want.rollAt)}, the plan says ${clock(u.rollAt)}`);
      assert.equal(u.finishAt, want.finishAt, `${unit} should finish at ${clock(want.finishAt)}, the plan says ${clock(u.finishAt)}`);
    }
  });

  test("the replanned night pass starts earlier than it did with three tractors", () => {
    const was = onlyPass(before.run().plan.towns.petawawa, "night");
    const now = onlyPass(after.run().plan.towns.petawawa, "night");
    assert.ok(now.rollAt < was.rollAt, `was ${clock(was.rollAt)}, now ${clock(now.rollAt)}`);
    assert.ok(now.reportAt < was.reportAt, "the operators report earlier too");
  });

  test("the timing has moved: an earlier start, a later finish, or a loud flag", () => {
    const was = onlyPass(before.run().plan.towns.petawawa, "night");
    const tp = after.run().plan.towns.petawawa;
    const now = onlyPass(tp, "night");
    assert.ok(now.rollAt < was.rollAt || now.finishAt > was.finishAt || flagOf(tp, "LATE_FOR_7AM") !== undefined);
  });

  test("a start before 2 a.m. is flagged as critical and names the tractor", () => {
    const run = after.run();
    const deadline = morningDeadline(run, "petawawa");
    const windowOpens = prevLocal(deadline, run.config.rules.nightWindow.start, run.config.timezone);
    const tr1 = unitRunOf(onlyPass(run.plan.towns.petawawa, "night"), "TR1");
    assert.ok(tr1.rollAt < windowOpens, `this test needs TR1 to roll before ${clock(windowOpens)}, it rolls ${clock(tr1.rollAt)}`);
    const f = needFlag(run.plan.towns.petawawa, "NIGHT_WINDOW_TOO_SHORT", "critical");
    assert.ok(words(f).includes("TR1"), `the flag should name TR1: "${words(f)}"`);
  });

  test("with TR2 down at 11:30 p.m. Gold and Platinum are still planned to be clear by 7:00 a.m.", () => {
    const run = after.run();
    for (const town of TOWNS) {
      const night = onlyPass(run.plan.towns[town], "night");
      assert.ok(night.finishAt <= morningDeadline(run, town), `${town}: finishes ${clock(night.finishAt)}`);
      assert.equal(night.late, false, town);
      assert.equal(flagOf(run.plan.towns[town], "LATE_FOR_7AM"), undefined, town);
    }
  });

  test("Pembroke's own tractor keeps its night timing on the PEM-1 route", () => {
    const was = onlyPass(before.run().plan.towns.pembroke, "night");
    const now = onlyPass(after.run().plan.towns.pembroke, "night");
    assert.deepEqual(unitsOn(now), ["TR5M"]);
    assert.equal(now.rollAt, was.rollAt);
    assert.equal(now.finishAt, was.finishAt);
  });

  test("when TR2 goes down at 4 a.m. the plan says loudly that 7:00 a.m. cannot be met", () => {
    const run = late.run();
    assert.equal(run.plan.breakdown, true);
    const tp = run.plan.towns.petawawa;
    const night = onlyPass(tp, "night");
    assert.equal(night.late, true);
    assert.ok(night.finishAt > morningDeadline(run, "petawawa"), `finishes ${clock(night.finishAt)}`);
    const f = needFlag(tp, "LATE_FOR_7AM", "critical");
    assert.ok(f.text.length > 0 && f.why.length > 0, "the flag says what and why");
  });

  test("at 4 a.m. each tractor rolls at once and the lateness is counted from 7:00 a.m.", () => {
    const run = late.run();
    const now = run.input.now;
    const deadline = morningDeadline(run, "petawawa");
    const night = onlyPass(run.plan.towns.petawawa, "night");
    let lastFinish = 0;
    for (const unit of ["TR1", "TR3"]) {
      const minutes = routeMinutes(routeOf(run.config, COVER[unit], GOLD_PLATINUM, true), run.config);
      assert.ok(backFrom(deadline, minutes, run.config).rollAt < now, "this test needs the planned start to be in the past");
      const u = unitRunOf(night, unit);
      const finish = ceilTo(now + minutes * MINUTE, 5);
      assert.equal(u.rollAt, now, `${unit} should roll now, ${clock(now)}; the plan says ${clock(u.rollAt)}`);
      assert.equal(u.finishAt, finish, `${unit} should finish ${clock(finish)}; the plan says ${clock(u.finishAt)}`);
      lastFinish = Math.max(lastFinish, finish);
    }
    assert.equal(night.deadlineAt, deadline);
    assert.equal(night.finishAt, lastFinish);
    assert.equal(night.lateByMin, (lastFinish - deadline) / MINUTE);
  });
});

// ---------------------------------------------------------------------------
// Storm 8: "Sources disagree 4 cm vs 9 cm: plans for 9, flags low confidence."
// ---------------------------------------------------------------------------

describe("Storm 8: the sources disagree, 4 cm and 9 cm", () => {
  const s = S.disagree;

  test("the weather half says the sources disagree and plans for 9 cm, not 4 and not the 6.5 cm middle", () => {
    const run = s.run();
    for (const town of TOWNS) {
      const ev = theEvent(run, town);
      assert.equal(ev.disagree, true, town);
      assert.deepEqual(ev.totalCm, { low: 4, likely: 6.5, high: 9 }, town);
      assert.equal(ev.planCm, 9, town);
      assert.deepEqual(ev.sources.map((x) => x.totalCm).sort(), [4, 9], town);
      assert.equal(ev.sources.find((x) => x.primary)?.totalCm, 4, `${town}: the primary source is the low one`);
    }
  });

  test("the plan is built on the higher number, 9 cm", () => {
    const run = s.run();
    for (const town of TOWNS) {
      assert.equal(run.plan.towns[town].event?.planCm, 9, town);
      assert.equal(run.plan.towns[town].event?.disagree, true, town);
      assert.equal(run.plan.signature.towns[town].planCm, 9, town);
    }
  });

  test("both towns are GO", () => {
    const { plan } = s.run();
    for (const town of TOWNS) assert.equal(plan.towns[town].status, "GO", town);
  });

  test("every tier is serviced as it would be for 9 cm", () => {
    const { plan, config } = s.run();
    for (const town of TOWNS) {
      const due = tiersDue(config, town, 9);
      for (const call of plan.towns[town].tiers) {
        assert.equal(call.serviced, due.includes(call.tier), `${town} ${call.tier}`);
        assert.equal(call.highCrossesOnly, false, `${town} ${call.tier}`);
      }
    }
    // With only the primary's 4 cm, Pembroke would have nothing to do and Petawawa only Platinum.
    assert.deepEqual(tiersDue(config, "pembroke", 4), []);
    assert.deepEqual(tiersDue(config, "petawawa", 4), ["platinum"]);
  });

  test("the passes are the same, at the same times, as when both sources say 9 cm", () => {
    const shape = (tp: TownPlan) =>
      [...tp.passes].sort(byRoll).map((p) => ({
        id: p.id,
        tiers: [...p.tiers].sort(),
        rollAt: p.rollAt,
        finishAt: p.finishAt,
        units: p.units.map((u) => ({ unit: u.unit, rollAt: u.rollAt, finishAt: u.finishAt, routes: u.routes.map((r) => r.routeId) })),
      }));
    const agreed = S.agreeOn9.run();
    for (const town of TOWNS) {
      assert.equal(theEvent(agreed, town).disagree, false, town);
      assert.equal(theEvent(agreed, town).planCm, 9, town);
      assert.ok(s.run().plan.towns[town].passes.length > 0, town);
      assert.deepEqual(shape(s.run().plan.towns[town]), shape(agreed.plan.towns[town]), town);
    }
  });

  test("with the Silver and Bronze trigger at 8 cm they are still serviced, which the 6.5 cm middle would not do", () => {
    const { plan } = S.disagreeTrigger8.run();
    for (const town of TOWNS) {
      for (const call of plan.towns[town].tiers) {
        if (call.tier === "silver" || call.tier === "bronze") assert.equal(call.serviced, true, `${town} ${call.tier}`);
      }
    }
  });

  test("confidence is low, and it is the event's own confidence", () => {
    const run = s.run();
    for (const town of TOWNS) {
      const tp = run.plan.towns[town];
      assert.equal(tp.confidence.level, "low", town);
      assert.deepEqual(tp.confidence, theEvent(run, town).confidence, town);
    }
  });

  test("a LOW_CONFIDENCE warning is raised in both towns", () => {
    const { plan } = s.run();
    for (const town of TOWNS) needFlag(plan.towns[town], "LOW_CONFIDENCE", "warn");
  });

  test("a SOURCES_DISAGREE warning says the sources disagree", () => {
    const { plan } = s.run();
    for (const town of TOWNS) {
      const f = needFlag(plan.towns[town], "SOURCES_DISAGREE", "warn");
      assert.match(words(f), /disagree/i, `${town}: "${words(f)}"`);
    }
  });

  test("the SOURCES_DISAGREE warning gives both totals and says the plan is for the higher", () => {
    const { plan } = s.run();
    for (const town of TOWNS) {
      const f = needFlag(plan.towns[town], "SOURCES_DISAGREE", "warn");
      assert.match(words(f), /\b4(\.0)?\b/, `${town}: the 4 cm total is missing: "${words(f)}"`);
      assert.match(words(f), /\b9(\.0)?\b/, `${town}: the 9 cm total is missing: "${words(f)}"`);
      assert.match(words(f), /higher/i, `${town}: "${words(f)}"`);
    }
  });

  test("when both sources say 9 cm there is no disagreement flag and confidence is not low", () => {
    const { plan } = S.agreeOn9.run();
    for (const town of TOWNS) {
      assert.equal(flagOf(plan.towns[town], "SOURCES_DISAGREE"), undefined, town);
      assert.equal(flagOf(plan.towns[town], "LOW_CONFIDENCE"), undefined, town);
      assert.notEqual(plan.towns[town].confidence.level, "low", town);
    }
  });
});

// ---------------------------------------------------------------------------
// Every storm
// ---------------------------------------------------------------------------

const ALL: Scenario[] = Object.values(S);

describe("Ninth: the same inputs give the same plan twice", () => {
  for (const sc of ALL) {
    test(`building the plan twice from the same weather gives the same plan: ${sc.name}`, () => {
      const first = sc.fresh();
      const second = sc.fresh();
      assert.deepEqual(first.input, second.input, "the weather half gave two different outlooks for the same hours");
      assert.deepEqual(first.plan, second.plan);
    });

    test(`asking the engine twice with the very same input gives the same plan: ${sc.name}`, () => {
      const { input } = sc.fresh();
      const before = structuredClone(input);
      const first = buildPlan(input);
      const second = buildPlan(input);
      assert.deepEqual(first, second);
      assert.deepEqual(input, before, "building a plan must not change its input");
    });
  }
});

describe("Tenth: no text in any plan contains an em dash or an en dash", () => {
  const DASHES = /[\u2012\u2013\u2014\u2015]/;
  for (const sc of ALL) {
    test(`no long dash anywhere in the plan: ${sc.name}`, () => {
      const found = stringsIn(sc.run().plan).filter((x) => DASHES.test(x.text));
      assert.deepEqual(found, [], `long dashes found at: ${found.map((x) => `${x.path} "${x.text}"`).join("; ")}`);
    });
  }

  test("the storm plans carry plenty of text to check", () => {
    const count = ALL.reduce((n, sc) => n + stringsIn(sc.run().plan).length, 0);
    assert.ok(count > 100, `only ${count} strings across every storm plan`);
  });
});

describe("True of every storm plan", () => {
  for (const sc of ALL) {
    test(`no tractor is in two places at once: ${sc.name}`, () => {
      const { plan } = sc.run();
      const byUnit = new Map<string, { pass: string; rollAt: number; finishAt: number }[]>();
      for (const town of TOWNS) {
        for (const p of plan.towns[town].passes) {
          for (const u of p.units) {
            const list = byUnit.get(u.unit) ?? [];
            list.push({ pass: p.id, rollAt: u.rollAt, finishAt: u.finishAt });
            byUnit.set(u.unit, list);
          }
        }
      }
      for (const [unit, runs] of byUnit) {
        runs.sort((a, b) => a.rollAt - b.rollAt);
        for (let i = 1; i < runs.length; i++) {
          assert.ok(
            runs[i].rollAt >= runs[i - 1].finishAt,
            `${unit} rolls on ${runs[i].pass} at ${clock(runs[i].rollAt)} before it finishes ${runs[i - 1].pass} at ${clock(runs[i - 1].finishAt)}`,
          );
        }
      }
    });

    test(`each tractor's routes run one after another inside its run: ${sc.name}`, () => {
      const { plan } = sc.run();
      for (const town of TOWNS) {
        for (const p of plan.towns[town].passes) {
          assert.ok(p.units.length > 0, `${p.id} has no tractors`);
          assert.equal(p.rollAt, Math.min(...p.units.map((u) => u.rollAt)), `${p.id}: the pass rolls with its first tractor`);
          assert.ok(p.finishAt >= Math.max(...p.units.map((u) => u.finishAt)), `${p.id}: the pass finishes with its last tractor`);
          for (const u of p.units) {
            assert.ok(u.routes.length > 0, `${p.id} ${u.unit} has no routes`);
            assert.ok(u.routes[0].startAt >= u.rollAt, `${p.id} ${u.unit}: first route starts before the tractor rolls`);
            for (let i = 1; i < u.routes.length; i++) {
              assert.ok(u.routes[i].startAt >= u.routes[i - 1].finishAt, `${p.id} ${u.unit}: routes overlap`);
            }
            assert.ok(u.routes[u.routes.length - 1].finishAt <= u.finishAt, `${p.id} ${u.unit}: last route ends after the tractor's finish`);
          }
        }
      }
    });

    test(`no planned pass rolls in the past: ${sc.name}`, () => {
      const { plan, input } = sc.run();
      for (const town of TOWNS) {
        for (const p of plan.towns[town].passes) assert.ok(p.done || p.rollAt >= input.now, `${p.id} rolls ${clock(p.rollAt)}, before now`);
      }
    });

    test(`every pass has a stable id and a reason with the numbers in it: ${sc.name}`, () => {
      const { plan } = sc.run();
      const seen = new Set<string>();
      for (const town of TOWNS) {
        for (const p of plan.towns[town].passes) {
          assert.equal(p.id, `${p.eventId}:${p.kind}:${p.seq}`, "pass id is event id, kind and sequence");
          assert.ok(!seen.has(p.id), `${p.id} appears twice`);
          seen.add(p.id);
          assert.equal(p.town, town, p.id);
          assert.match(p.reason, /\d/, `${p.id}: the reason carries no numbers: "${p.reason}"`);
          assert.ok(p.label.length > 0, `${p.id} has no label`);
        }
      }
    });

    test(`passes are only planned for tiers that are serviced, and only when the town is not standing down: ${sc.name}`, () => {
      const { plan } = sc.run();
      for (const town of TOWNS) {
        const tp = plan.towns[town];
        const serviced = tp.tiers.filter((c) => c.serviced).map((c) => c.tier);
        if (tp.status === "STAND_DOWN" || serviced.length === 0) assert.deepEqual(kindsInOrder(tp), [], town);
        for (const p of tp.passes) {
          assert.ok(p.tiers.length > 0, `${p.id} serves no tier`);
          for (const t of p.tiers) assert.ok(serviced.includes(t), `${p.id} serves ${t}, which is not serviced`);
        }
      }
    });

    test(`the plan is stamped with the time it was asked for and lists its assumptions: ${sc.name}`, () => {
      const { plan, input, config } = sc.run();
      assert.equal(plan.generatedAt, input.now);
      assert.deepEqual(plan.assumptions, listAssumptions(config));
      assert.deepEqual(plan.down, input.down);
      assert.equal(plan.breakdown, input.down.length > 0);
    });

    test(`every flag has a code, a line of text and a reason: ${sc.name}`, () => {
      const { plan } = sc.run();
      for (const town of TOWNS) {
        for (const f of plan.towns[town].flags) {
          assert.match(f.code, /^[A-Z0-9_]+$/, `odd flag code "${f.code}"`);
          assert.ok(f.text.trim().length > 0, `${f.code} has no text`);
          assert.ok(f.why.trim().length > 0, `${f.code} has no reason`);
        }
        assert.ok(plan.towns[town].headline.trim().length > 0, `${town} has no headline`);
        assert.ok(plan.towns[town].statusReason.trim().length > 0, `${town} has no status reason`);
      }
    });
  }
});
