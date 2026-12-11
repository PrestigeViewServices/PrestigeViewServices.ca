import test from "node:test";
import assert from "node:assert/strict";
import { buildPlan } from "../lib/pass-advisor/engine";
import { depthLimitCm, listAssumptions } from "../lib/pass-advisor/defaults";
import { HOUR, MINUTE, addDays, atLocal, fmtDayTime, localYmd } from "../lib/pass-advisor/time";
import type { Plan, PlanInput, PlannedPass, SnowEvent, TownId, TownPlan, UnitRun } from "../lib/pass-advisor/types";
import { TZ, at, makeConfig, makeEvent, makeInput, makeOutlook } from "./fixtures/pass-advisor-config";
import type { EventSpec } from "./fixtures/pass-advisor-config";

// ---------------------------------------------------------------------------
// Scenarios. All made up. Petawawa unless a town is given.
// ---------------------------------------------------------------------------

/** 9 cm from 9 p.m. to 4 a.m. Platinum's 3 cm is reached at 11:15 p.m., Gold's 5 cm at 12:20 a.m. */
function overnight(over: Partial<EventSpec> = {}): SnowEvent {
  return makeEvent({ startAt: at("2027-01-12", "21:00"), hourlyCm: [1, 1.5, 2, 1.5, 1, 1, 1], ...over });
}
const EVENING = at("2027-01-12", "18:00");

/** 8 cm from 8 a.m. to 2 p.m. Platinum's 3 cm is reached at 10 a.m. */
function daytime(over: Partial<EventSpec> = {}): SnowEvent {
  return makeEvent({ startAt: at("2027-01-12", "08:00"), hourlyCm: [1.5, 1.5, 1.5, 1.5, 1, 1], ...over });
}
const EARLY = at("2027-01-12", "06:00");

/** 4 cm from 10 p.m. to 2 a.m.: only Platinum's 3 cm trigger is reached (at 1 a.m.). */
function light(over: Partial<EventSpec> = {}): SnowEvent {
  return makeEvent({ startAt: at("2027-01-12", "22:00"), hourlyCm: [1, 1, 1, 1], ...over });
}

/** 24 cm at 2 cm an hour from 6 a.m. to 6 p.m. */
function heavyAllDay(over: Partial<EventSpec> = {}): SnowEvent {
  return makeEvent({ startAt: at("2027-01-12", "06:00"), hourlyCm: Array(12).fill(2), ...over });
}
const BEFORE_DAWN = at("2027-01-12", "04:00");

/** 24 cm at 2 cm an hour from 6 p.m. to 6 a.m. */
function heavyOvernight(over: Partial<EventSpec> = {}): SnowEvent {
  return makeEvent({ startAt: at("2027-01-12", "18:00"), hourlyCm: Array(12).fill(2), ...over });
}
const AFTERNOON = at("2027-01-12", "16:00");

function plan(spec: Parameters<typeof makeInput>[0]): Plan {
  return buildPlan(makeInput(spec));
}
function pet(spec: Parameters<typeof makeInput>[0]): TownPlan {
  return plan(spec).towns.petawawa;
}
function passOf(town: TownPlan, kind: PlannedPass["kind"], seq = 1): PlannedPass {
  const p = town.passes.find((x) => x.kind === kind && x.seq === seq);
  assert.ok(p, `expected a ${kind} pass number ${seq}, found: ${town.passes.map((x) => x.id).join(", ") || "no passes"}`);
  return p;
}
function unitRun(pass: PlannedPass, unit: string): UnitRun {
  const r = pass.units.find((u) => u.unit === unit);
  assert.ok(r, `expected ${unit} in ${pass.id}`);
  return r;
}
function flagCodes(town: TownPlan): string[] {
  return town.flags.map((f) => f.code);
}
function flag(town: TownPlan, code: string) {
  const f = town.flags.find((x) => x.code === code);
  assert.ok(f, `expected flag ${code}, found: ${flagCodes(town).join(", ")}`);
  return f;
}

// ---------------------------------------------------------------------------
// 1. Status and phase
// ---------------------------------------------------------------------------

test("a town is GO when a tier is serviced and the snow starts within the imminent window", () => {
  const t = pet({ now: EVENING, petawawa: [overnight()] });
  assert.equal(t.status, "GO");
  assert.equal(t.phase, "imminent");
  assert.ok(t.passes.length > 0);
  assert.match(t.statusReason, /9 cm/);
  assert.match(t.statusReason, /5 cm/);
});

test("a town is GO and the phase is happening once the snow has started", () => {
  const now = at("2027-01-12", "23:00");
  const t = pet({ now, petawawa: [overnight({ now })] });
  assert.equal(t.status, "GO");
  assert.equal(t.phase, "happening");
});

test("a serviced event more than the imminent window away is STANDBY with a watch plan", () => {
  const t = pet({ now: at("2027-01-12", "02:00"), petawawa: [overnight()] });
  assert.equal(t.status, "STANDBY");
  assert.equal(t.phase, "watch");
  assert.ok(t.passes.length > 0, "a watch plan still lists the passes");
});

test("a town is STANDBY with no passes when only the high estimate reaches a trigger", () => {
  const ev = makeEvent({ startAt: at("2027-01-12", "21:00"), hourlyCm: [1, 1, 0.5], totalCm: { low: 2, likely: 2.5, high: 3.4 } });
  const t = pet({ now: EVENING, petawawa: [ev] });
  assert.equal(t.status, "STANDBY");
  assert.equal(t.passes.length, 0);
});

test("a town is STANDBY when there is no plowable snow but freezing rain calls for salt", () => {
  const outlook = makeOutlook("petawawa", [], { standaloneIce: { freezingRainMm: 2, startAt: at("2027-01-12", "22:00"), refreezeAt: null } });
  const t = pet({ now: EVENING, petawawa: outlook, saltCustomers: { petawawa: 14, pembroke: 0 } });
  assert.equal(t.status, "STANDBY");
  assert.equal(t.salt.recommended, true);
  assert.equal(t.salt.customers, 14);
  assert.equal(t.passes.length, 0);
});

test("a town stands down with phase clear when nothing is in the forecast", () => {
  const t = pet({ now: EVENING });
  assert.equal(t.status, "STAND_DOWN");
  assert.equal(t.phase, "clear");
  assert.equal(t.event, null);
  assert.equal(t.passes.length, 0);
});

test("a town stands down when the only event stays under every trigger, and still shows that event", () => {
  const small = makeEvent({ startAt: at("2027-01-12", "21:00"), hourlyCm: [1, 0.5] });
  const t = pet({ now: EVENING, petawawa: [small] });
  assert.equal(t.status, "STAND_DOWN");
  assert.equal(t.event?.id, small.id);
  assert.equal(t.passes.length, 0);
});

test("the first event that reaches a trigger is planned and later ones are listed for awareness", () => {
  const dusting = makeEvent({ startAt: at("2027-01-12", "19:00"), hourlyCm: [0.5, 0.5] });
  const main = makeEvent({ startAt: at("2027-01-13", "01:00"), hourlyCm: [2, 2, 2, 2] });
  const later = makeEvent({ startAt: at("2027-01-14", "01:00"), hourlyCm: [1, 1] });
  const t = pet({ now: EVENING, petawawa: [dusting, main, later] });
  assert.equal(t.event?.id, main.id);
  assert.deepEqual(t.laterEvents.map((e) => e.id), [later.id]);
});

test("an event whose passes are all done gives way to the next event", () => {
  const first = overnight();
  const second = makeEvent({ startAt: at("2027-01-13", "22:00"), hourlyCm: [2, 2, 2] });
  const now = at("2027-01-13", "16:00");
  const open = pet({ now, petawawa: [first, second] });
  assert.equal(open.event?.id, first.id);
  const allDone = open.passes.map((p) => p.id);
  const next = pet({ now, petawawa: [first, second], donePassIds: allDone });
  assert.equal(next.event?.id, second.id);
});

// ---------------------------------------------------------------------------
// 2. Tier calls
// ---------------------------------------------------------------------------

test("every tier sold in Petawawa gets a call in priority order with its pass count", () => {
  const t = pet({ now: EVENING, petawawa: [overnight()] });
  assert.deepEqual(t.tiers.map((c) => c.tier), ["platinum", "gold", "silver", "bronze"]);
  assert.ok(t.tiers.every((c) => c.serviced));
  const passes = Object.fromEntries(t.tiers.map((c) => [c.tier, c.passes]));
  assert.deepEqual(passes, { platinum: 2, gold: 2, silver: 1, bronze: 1 });
});

test("a tier is not serviced under its trigger, and the high estimate crossing it raises a warning with both numbers", () => {
  const ev = light({ totalCm: { low: 3.5, likely: 4, high: 5.5 } });
  const t = pet({ now: EVENING, petawawa: [ev] });
  const gold = t.tiers.find((c) => c.tier === "gold");
  assert.equal(gold?.serviced, false);
  assert.equal(gold?.highCrossesOnly, true);
  assert.equal(gold?.passes, 0);
  const f = flag(t, "HIGH_CROSSES_TRIGGER");
  assert.equal(f.level, "warn");
  assert.match(f.text + " " + f.why, /Gold/);
  assert.match(f.why, /5\.5 cm/);
  assert.match(f.why, /5 cm/);
});

// ---------------------------------------------------------------------------
// 3 and 4. Night pass, working backwards from 7 a.m.
// ---------------------------------------------------------------------------

test("the night pass is timed backwards from 7 a.m.: each unit rolls at 7:00 less its Gold + Platinum route and the buffer", () => {
  const t = pet({ now: EVENING, petawawa: [overnight()] });
  const night = passOf(t, "night");
  assert.equal(night.deadlineAt, at("2027-01-13", "07:00"));
  assert.equal(unitRun(night, "TR1").rollAt, at("2027-01-13", "03:30"));
  assert.equal(unitRun(night, "TR2").rollAt, at("2027-01-13", "03:10"));
  assert.equal(unitRun(night, "TR3").rollAt, at("2027-01-13", "03:00"));
  for (const u of night.units) assert.equal(u.finishAt, at("2027-01-13", "06:30"));
  assert.equal(night.rollAt, at("2027-01-13", "03:00"));
  assert.equal(night.reportAt, at("2027-01-13", "02:30"));
  assert.equal(night.finishAt, at("2027-01-13", "06:30"));
  assert.equal(night.late, false);
  assert.deepEqual(night.tiers, ["platinum", "gold"]);
  assert.ok(night.units.every((u) => u.routes.length === 1 && u.routes[0].set === "gold_platinum"));
});

test("the night pass says snow is still falling when it rolls before the snow ends, and Pass 2 says it is the return pass", () => {
  const t = pet({ now: EVENING, petawawa: [overnight()] });
  assert.equal(passOf(t, "night").snowStillFalling, true);
  assert.match(passOf(t, "main").reason, /return pass/i);
});

test("a night roll time already in the past becomes now, and a unit that then misses 7 a.m. is flagged loudly", () => {
  const now = at("2027-01-13", "05:00");
  const t = pet({ now, petawawa: [overnight({ now })] });
  const night = passOf(t, "night");
  assert.equal(night.rollAt, now);
  assert.equal(night.late, true);
  // TR3 needs 210 minutes from 5:00: done 8:30, 90 minutes late.
  assert.equal(night.lateByMin, 90);
  const f = flag(t, "LATE_FOR_7AM");
  assert.equal(f.level, "critical");
  assert.match(f.text + f.why, /split the route/i);
  assert.match(f.text + f.why, /plow truck/i);
});

test("a night pass that still makes 7 a.m. raises no late flag", () => {
  const t = pet({ now: EVENING, petawawa: [overnight()] });
  assert.ok(!flagCodes(t).includes("LATE_FOR_7AM"));
  assert.ok(!flagCodes(t).includes("NIGHT_WINDOW_TOO_SHORT"));
});

test("a route too long for the 2 to 7 window keeps the earlier start and raises a critical flag naming the unit", () => {
  const config = makeConfig();
  const tr3 = config.routes.find((r) => r.id === "tr3-gold_platinum");
  assert.ok(tr3);
  tr3.totalMinutes = 300;
  const t = pet({ now: EVENING, config, petawawa: [overnight()] });
  const night = passOf(t, "night");
  assert.equal(unitRun(night, "TR3").rollAt, at("2027-01-13", "01:30"));
  assert.equal(night.late, false);
  const f = flag(t, "NIGHT_WINDOW_TOO_SHORT");
  assert.equal(f.level, "critical");
  assert.match(f.text + f.why, /TR3/);
  assert.match(f.text + f.why, /300 min|5 h/);
  assert.match(f.text + f.why, /1:30 a\.m\./);
});

// ---------------------------------------------------------------------------
// Daytime: the priority pass
// ---------------------------------------------------------------------------

test("on a daytime event Pass 1 is a priority pass that rolls when the trigger depth is reached, with no deadline", () => {
  const t = pet({ now: EARLY, petawawa: [daytime()] });
  const first = passOf(t, "priority");
  assert.equal(first.rollAt, at("2027-01-12", "10:00"));
  assert.equal(first.deadlineAt, null);
  assert.equal(first.late, false);
  assert.equal(first.snowStillFalling, true);
  assert.ok(!t.passes.some((p) => p.kind === "night"));
  assert.match(first.reason, /3 cm/);
});

test("a priority pass never rolls before now", () => {
  const now = at("2027-01-12", "11:30");
  const t = pet({ now, petawawa: [daytime({ now })] });
  assert.equal(passOf(t, "priority").rollAt, now);
});

// ---------------------------------------------------------------------------
// Pass 2
// ---------------------------------------------------------------------------

test("Pass 2 rolls when the snow ends but not before the unit finishes its night run, Silver + Bronze first", () => {
  const t = pet({ now: EVENING, petawawa: [overnight()] });
  const main = passOf(t, "main");
  assert.equal(main.rollAt, at("2027-01-13", "06:30"));
  for (const u of main.units) {
    assert.deepEqual(u.routes.map((r) => r.set), ["silver_bronze", "gold_platinum"]);
  }
  assert.equal(unitRun(main, "TR1").routes[0].finishAt, at("2027-01-13", "09:00"));
  assert.deepEqual(main.tiers, ["platinum", "gold", "silver", "bronze"]);
});

test("the Gold + Platinum leg of Pass 2 waits for the city plows", () => {
  const t = pet({ now: EVENING, petawawa: [overnight()] });
  const cityAt = at("2027-01-13", "12:00"); // snow ends 4 a.m., city expected 8 hours later
  assert.equal(t.ridge.cityPlowExpectedAt, cityAt);
  const main = passOf(t, "main");
  for (const u of main.units) assert.equal(u.routes[1].startAt, cityAt);
  assert.equal(main.finishAt, at("2027-01-13", "15:30"));
  assert.equal(t.ridge.returnPass, false);
  assert.ok(!t.passes.some((p) => p.kind === "ridge_return"));
});

test("no pass rolls before the snow starts: a 7 a.m. the snow comes too late for is carried, late, by the first pass, and the plan says why", () => {
  // 3 cm an hour from 6 a.m.: the 3 cm trigger is reached at 7 a.m. sharp, far too late to work back from.
  const ev = makeEvent({ startAt: at("2027-01-12", "06:00"), hourlyCm: Array(12).fill(3) });
  const sevenAm = at("2027-01-12", "07:00");
  const t = pet({ now: at("2027-01-11", "20:00"), petawawa: [ev] });
  // A pass timed back from 7 a.m. would roll at 3 a.m. into bare driveways: none is planned.
  assert.ok(!t.passes.some((p) => p.kind === "night"));
  for (const p of t.passes) for (const u of p.units) assert.ok(u.rollAt >= ev.startAt, `${p.id} ${u.unit} waits for the snow`);
  // Gold + Platinum roll as soon as their trigger depth is down, and that pass answers for the 7 a.m. it cannot make.
  const first = t.passes[0];
  assert.equal(first.kind, "storm");
  assert.equal(first.depthAtRollCm, 3);
  for (const u of first.units) {
    assert.equal(u.rollAt, sevenAm, `${u.unit} rolls when the trigger depth is down`);
    assert.equal(u.routes[0].set, "gold_platinum");
  }
  assert.equal(first.deadlineAt, sevenAm);
  assert.equal(first.late, true);
  // TR3 needs 210 minutes for Gold + Platinum: done at 10:30 a.m.
  assert.equal(first.lateByMin, 210);
  assert.match(first.reason, /due clear by Tue Jan 12, 7:00 a\.m\./);
  const f = flag(t, "LATE_FOR_7AM");
  assert.equal(f.level, "critical");
  assert.match(f.why, /the snow does not start until Tue Jan 12, 6:00 a\.m\./);
  assert.match(f.why, /rolls at Tue Jan 12, 7:00 a\.m\./);
  for (const text of [f.text, f.why, first.reason]) assert.doesNotMatch(text, /start earlier/);
});

test("on a daytime event Pass 2 rolls at the end of the snowfall", () => {
  const t = pet({ now: EARLY, petawawa: [daytime()] });
  assert.equal(passOf(t, "main").rollAt, at("2027-01-12", "14:00"));
});

test("Platinum gets its own return pass when enough new snow falls in a long gap between Pass 1 and Pass 2", () => {
  // 3 cm by 11 p.m., then a slow 0.6 cm an hour until 11 a.m.: 4.8 cm more after the night pass rolls at 3 a.m.
  const ev = makeEvent({ startAt: at("2027-01-12", "20:00"), hourlyCm: [1, 1, 1, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6] });
  const config = makeConfig();
  config.rules.longEventHours = 24; // keep this one out of storm pacing
  const t = pet({ now: EVENING, config, petawawa: [ev] });
  const night = passOf(t, "night");
  const main = passOf(t, "main");
  const ret = passOf(t, "platinum_only");
  assert.deepEqual(ret.tiers, ["platinum"]);
  assert.ok(ret.units.every((u) => u.routes.every((r) => r.set === "platinum")));
  assert.ok(ret.rollAt >= night.finishAt && ret.rollAt < main.rollAt);
  assert.match(ret.reason, /3 cm/);
});

test("no Platinum return pass is planned when Pass 2 follows closely", () => {
  const t = pet({ now: EVENING, petawawa: [overnight()] });
  assert.ok(!t.passes.some((p) => p.kind === "platinum_only"));
});

// ---------------------------------------------------------------------------
// Light event
// ---------------------------------------------------------------------------

test("on a light event only Platinum is serviced, on the Platinum routes, timed against 7 a.m.", () => {
  const t = pet({ now: EVENING, petawawa: [light()] });
  assert.equal(t.status, "GO");
  assert.deepEqual(t.tiers.filter((c) => c.serviced).map((c) => c.tier), ["platinum"]);
  assert.equal(t.passes.length, 1);
  const p = t.passes[0];
  assert.equal(p.kind, "platinum_only");
  assert.deepEqual(p.tiers, ["platinum"]);
  assert.equal(p.deadlineAt, at("2027-01-13", "07:00"));
  // TR1 Platinum route is 60 minutes: 7:00 less 60 less the 30 minute buffer.
  assert.equal(unitRun(p, "TR1").rollAt, at("2027-01-13", "05:30"));
  assert.ok(p.units.every((u) => u.routes.length === 1 && u.routes[0].set === "platinum"));
});

test("a daytime light event gets its Platinum pass when the snow ends", () => {
  const ev = makeEvent({ startAt: at("2027-01-12", "09:00"), hourlyCm: [1, 1, 1, 1] });
  const t = pet({ now: EARLY, petawawa: [ev] });
  assert.equal(t.passes.length, 1);
  assert.equal(t.passes[0].rollAt, at("2027-01-12", "13:00"));
  assert.equal(t.passes[0].deadlineAt, null);
});

test("a light event gets a second Platinum pass when the trigger depth falls again after the first one rolls", () => {
  const config = makeConfig();
  config.tiers.platinum.triggerCm = 2;
  for (const tier of ["gold", "silver", "bronze"] as const) config.tiers[tier].triggerCm = 8;
  // 2 cm by 2 a.m., then 0.5 cm an hour until 10 a.m.
  const ev = makeEvent({ startAt: at("2027-01-13", "00:00"), hourlyCm: [1, 1, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5] });
  const t = pet({ now: EVENING, config, petawawa: [ev] });
  assert.deepEqual(t.passes.map((p) => p.kind), ["platinum_only", "platinum_only"]);
  assert.equal(t.passes[0].rollAt, at("2027-01-13", "05:30"));
  // 3.75 cm is down at 5:30; 2 cm more is reached at 9:30.
  assert.equal(t.passes[1].rollAt, at("2027-01-13", "09:30"));
  assert.match(t.passes[1].reason, /2 cm/);
});

// ---------------------------------------------------------------------------
// 5. Storm pacing
// ---------------------------------------------------------------------------

test("a heavy event gets paced storm passes, a cleanup pass after the snow ends, and a heavy event flag", () => {
  const t = pet({ now: BEFORE_DAWN, petawawa: [heavyAllDay()] });
  const storms = t.passes.filter((p) => p.kind === "storm");
  assert.equal(storms.length, 2);
  // 3 cm (the lowest serviced trigger) is down at 7:30 a.m.
  assert.equal(storms[0].rollAt, at("2027-01-12", "07:30"));
  // TR3 needs 210 + 170 minutes: the fleet is back at 1:50 p.m. and rolls again at once.
  assert.equal(storms[0].finishAt, at("2027-01-12", "13:50"));
  assert.equal(storms[1].rollAt, at("2027-01-12", "13:50"));
  for (const s of storms) {
    assert.deepEqual(s.tiers, ["platinum", "gold", "silver", "bronze"]);
    for (const u of s.units) assert.deepEqual(u.routes.map((r) => r.set), ["gold_platinum", "silver_bronze"]);
  }
  const cleanup = passOf(t, "cleanup");
  assert.ok(cleanup.rollAt >= heavyAllDay().endAt);
  // 8.3 cm falls on Gold + Platinum after the last storm pass rolls at 1:50 p.m., over their 3 cm trigger: they go first.
  for (const u of cleanup.units) assert.deepEqual(u.routes.map((r) => r.set), ["gold_platinum", "silver_bronze"]);
  assert.match(cleanup.reason, /Order changed: Gold \+ Platinum first, then Silver \+ Bronze/);
  assert.match(cleanup.reason, /8\.3 cm has fallen since the last Gold \+ Platinum pass rolled at Tue Jan 12, 1:50 p\.m\./);
  assert.ok(!t.passes.some((p) => p.kind === "main"));
  assert.equal(flag(t, "HEAVY_EVENT").level, "warn");
  assert.match(flag(t, "HEAVY_EVENT").why, /24 cm/);
});

test("no storm pass rolls after the snow has ended", () => {
  const ev = heavyAllDay();
  const t = pet({ now: BEFORE_DAWN, petawawa: [ev] });
  for (const p of t.passes.filter((x) => x.kind === "storm")) assert.ok(p.rollAt < ev.endAt);
});

test("a long light-rate event is paced like a storm even under the heavy depth", () => {
  const ev = makeEvent({ startAt: at("2027-01-12", "06:00"), hourlyCm: Array(13).fill(0.8) });
  const t = pet({ now: BEFORE_DAWN, petawawa: [ev] });
  assert.ok(t.passes.some((p) => p.kind === "storm"));
  assert.ok(t.passes.some((p) => p.kind === "cleanup"));
  assert.match(flag(t, "HEAVY_EVENT").why, /13 hours/);
});

test("each storm pass shows the snow that fell since the last pass, and none is over the blower limit when the fleet keeps up", () => {
  const input = makeInput({ now: BEFORE_DAWN, petawawa: [heavyAllDay()] });
  const t = buildPlan(input).towns.petawawa;
  const limit = Math.min(...input.config.units.filter((u) => u.town === "petawawa").map((u) => depthLimitCm(u, "average")));
  const storms = t.passes.filter((p) => p.kind === "storm");
  assert.equal(storms[0].depthAtRollCm, 3);
  // 7:30 a.m. to 1:50 p.m. at 2 cm an hour.
  assert.equal(storms[1].depthAtRollCm, 12.7);
  for (const p of t.passes) assert.ok(p.depthAtRollCm <= limit, `${p.id} rolls into ${p.depthAtRollCm} cm`);
  assert.ok(!flagCodes(t).includes("DEPTH_OVER_LIMIT"));
});

test("wet snow has a smaller limit, so the same storm that is fine in average snow is over the limit when wet", () => {
  const rate3 = (snowType: "average" | "wet") =>
    makeEvent({ startAt: at("2027-01-12", "06:00"), hourlyCm: Array(12).fill(3), snowType });
  const dry = pet({ now: BEFORE_DAWN, petawawa: [rate3("average")] });
  const wet = pet({ now: BEFORE_DAWN, petawawa: [rate3("wet")] });
  assert.ok(!flagCodes(dry).includes("DEPTH_OVER_LIMIT"));
  const f = flag(wet, "DEPTH_OVER_LIMIT");
  assert.equal(f.level, "critical");
  assert.match(f.why, /15 cm/);
  assert.match(f.why, /wet/);
  assert.match(f.text + f.why, /split/i);
});

test("storm passes come closer together when the blower limit for wet snow is under the trigger", () => {
  const config = makeConfig();
  for (const r of config.routes) if (r.totalMinutes != null) r.totalMinutes = Math.round(r.totalMinutes / 6);
  for (const u of config.units) u.blowerMaxDepthCm.wet = 2;
  const count = (snowType: "average" | "wet") =>
    pet({ now: BEFORE_DAWN, config, petawawa: [heavyAllDay({ snowType })] }).passes.filter((p) => p.kind === "storm").length;
  assert.ok(count("wet") > count("average"), `wet ${count("wet")} passes, average ${count("average")}`);
});

test("inside an overnight storm one pass is a night pass with Gold + Platinum done by 7 a.m. less the buffer", () => {
  const t = pet({ now: AFTERNOON, petawawa: [heavyOvernight()] });
  const night = passOf(t, "night");
  assert.equal(night.deadlineAt, at("2027-01-13", "07:00"));
  assert.equal(night.finishAt, at("2027-01-13", "06:30"));
  assert.equal(night.late, false);
  // The first storm pass (7:30 p.m. to 1:50 a.m.) fits before the night runs start at 3 a.m.
  const storm = passOf(t, "storm");
  assert.equal(storm.rollAt, at("2027-01-12", "19:30"));
  assert.ok(storm.finishAt <= night.rollAt);
  // A second storm pass would run into the night runs and then past the end of the snow: it is dropped.
  assert.equal(t.passes.filter((p) => p.kind === "storm").length, 1);
  const cleanup = passOf(t, "cleanup");
  assert.ok(cleanup.rollAt >= night.finishAt);
});

// ---------------------------------------------------------------------------
// 6. City plow ridge
// ---------------------------------------------------------------------------

test("every plan with passes carries the ridge watch note with the late time", () => {
  const t = pet({ now: EVENING, petawawa: [overnight()] });
  const f = flag(t, "RIDGE_WATCH");
  assert.equal(f.level, "info");
  // Snow ends 4 a.m., the city is late 16 hours after that.
  assert.match(f.text + f.why, /8:00 p\.m\./);
  assert.ok(t.ridge.note.length > 0);
});

test("a heavy event plans a ridge return pass for Gold + Platinum at the late city time", () => {
  const ev = heavyAllDay();
  const t = pet({ now: BEFORE_DAWN, petawawa: [ev] });
  assert.equal(t.ridge.returnPass, true);
  const ridge = passOf(t, "ridge_return");
  assert.equal(ridge.rollAt, ev.endAt + 16 * HOUR);
  assert.deepEqual(ridge.tiers, ["platinum", "gold"]);
  assert.ok(ridge.units.every((u) => u.routes.every((r) => r.set === "gold_platinum")));
});

test("when a follow-up event will not let the Gold + Platinum leg wait for the city, it runs at once and a ridge return is planned", () => {
  const ev = overnight({ followUp: { likely: true, chancePct: 70, startAt: at("2027-01-13", "14:00"), gapHours: 10, cm: 8 } });
  const t = pet({ now: EVENING, petawawa: [ev] });
  const main = passOf(t, "main");
  const tr1 = unitRun(main, "TR1");
  assert.equal(tr1.routes[1].startAt, tr1.routes[0].finishAt);
  assert.equal(t.ridge.returnPass, true);
  const ridge = passOf(t, "ridge_return");
  assert.ok(ridge.rollAt >= at("2027-01-13", "12:00"));
  assert.match(ridge.reason, /city/i);
});

// ---------------------------------------------------------------------------
// 7. Drifting
// ---------------------------------------------------------------------------

test("drifting snow adds a touch-up pass after the wind drops and the last pass is finished", () => {
  const ev = overnight({ wind: { drift: "likely", maxGustKph: 60, windDropsAt: at("2027-01-13", "10:00") } });
  const t = pet({ now: EVENING, petawawa: [ev] });
  const touch = passOf(t, "drift_touchup");
  assert.equal(touch.rollAt, at("2027-01-13", "15:30"));
  for (const u of touch.units) assert.deepEqual(u.routes.map((r) => r.set), ["gold_platinum", "silver_bronze"]);
  assert.equal(flag(t, "DRIFT").level, "warn");
});

test("no drift touch-up is planned when the wind drops before Pass 2 rolls", () => {
  const ev = overnight({ wind: { drift: "possible", maxGustKph: 45, windDropsAt: at("2027-01-13", "05:00") } });
  const t = pet({ now: EVENING, petawawa: [ev] });
  assert.ok(!t.passes.some((p) => p.kind === "drift_touchup"));
  assert.ok(flagCodes(t).includes("DRIFT"));
});

test("with no wind drop time the drift touch-up is planned 3 hours after the last pass and called a placeholder", () => {
  const ev = overnight({ wind: { drift: "likely", maxGustKph: 60, windDropsAt: null } });
  const t = pet({ now: EVENING, petawawa: [ev] });
  const touch = passOf(t, "drift_touchup");
  assert.equal(touch.rollAt, at("2027-01-13", "18:30"));
  assert.match(touch.reason, /placeholder/i);
});

// ---------------------------------------------------------------------------
// 8. Ice
// ---------------------------------------------------------------------------

test("no salt is called for on a plain cold snowfall", () => {
  const t = pet({ now: EVENING, petawawa: [overnight()], saltCustomers: { petawawa: 20, pembroke: 5 } });
  assert.equal(t.salt.recommended, false);
  assert.deepEqual(t.salt.causes, []);
  assert.equal(t.salt.applyAt, null);
  assert.ok(!flagCodes(t).includes("SALT_CALL"));
});

test("freezing rain calls for salt once it ends, for every salt add-on customer in the town", () => {
  const ev = overnight({ ice: { freezingRainMm: 1.5, freezingRainStartAt: at("2027-01-13", "02:00"), freezingRainEndAt: at("2027-01-13", "05:00") } });
  const t = pet({ now: EVENING, petawawa: [ev], saltCustomers: { petawawa: 20, pembroke: 5 } });
  assert.equal(t.salt.recommended, true);
  assert.deepEqual(t.salt.causes, ["freezing_rain"]);
  assert.equal(t.salt.applyAt, at("2027-01-13", "05:00"));
  assert.equal(t.salt.customers, 20);
  assert.equal(flag(t, "SALT_CALL").level, "warn");
  assert.match(t.salt.reason, /1\.5 mm/);
});

test("a refreeze within the configured hours after a pass calls for salt one hour before it", () => {
  const ev = overnight({ temp: { refreezeAt: at("2027-01-13", "18:00") } });
  const t = pet({ now: EVENING, petawawa: [ev] });
  assert.equal(t.salt.recommended, true);
  assert.deepEqual(t.salt.causes, ["refreeze"]);
  assert.equal(t.salt.applyAt, at("2027-01-13", "17:00"));
});

test("a refreeze long after the last pass does not call for salt", () => {
  const ev = overnight({ temp: { refreezeAt: at("2027-01-14", "09:00") } });
  const t = pet({ now: EVENING, petawawa: [ev] });
  assert.equal(t.salt.recommended, false);
});

test("a flash freeze and rain on snow are both listed as causes", () => {
  const ev = overnight({ ice: { rainOnSnowMm: 4 }, temp: { flashFreezeAt: at("2027-01-13", "22:00") } });
  const t = pet({ now: EVENING, petawawa: [ev] });
  assert.deepEqual(t.salt.causes, ["rain_on_snow", "flash_freeze"]);
  assert.equal(t.salt.applyAt, at("2027-01-13", "21:00"));
});

test("below the temperature where rock salt works the plan says to use treated salt or grit", () => {
  const ev = overnight({ ice: { freezingRainMm: 1, freezingRainEndAt: at("2027-01-13", "05:00") }, temp: { minC: -18 } });
  const t = pet({ now: EVENING, petawawa: [ev] });
  const f = flag(t, "SALT_TOO_COLD");
  assert.equal(f.level, "info");
  assert.match(f.text + f.why, /treated salt or grit/i);
  assert.match(f.why, /-18/);
});

test("slush that Pass 2 clears before the freeze needs no extra pass, only a clear-by time", () => {
  const freeze = at("2027-01-13", "20:00");
  const ev = overnight({ ice: { changeover: true }, temp: { refreezeAt: freeze } });
  const t = pet({ now: EVENING, petawawa: [ev] });
  assert.equal(t.salt.slushClearBy, freeze);
  assert.ok(!t.passes.some((p) => p.kind === "slush_clear"));
  assert.equal(flag(t, "SLUSH_BEFORE_FREEZE").level, "warn");
  assert.match(t.salt.reason, /Pass 2/);
});

test("slush that Pass 2 would not clear in time gets its own pass that finishes before the freeze", () => {
  const freeze = at("2027-01-13", "14:00");
  const ev = overnight({ ice: { changeover: true }, temp: { flashFreezeAt: freeze } });
  const input = makeInput({ now: EVENING, petawawa: [ev] });
  const t = buildPlan(input).towns.petawawa;
  const slush = passOf(t, "slush_clear");
  assert.equal(t.salt.slushClearBy, freeze);
  assert.deepEqual(slush.tiers, ["platinum", "gold", "silver", "bronze"]);
  // TR3 needs 210 + 170 minutes: 2:00 p.m. less 380 minutes less the 30 minute buffer.
  assert.equal(unitRun(slush, "TR3").rollAt, at("2027-01-13", "07:10"));
  assert.ok(slush.finishAt <= freeze - input.config.rules.bufferMin * MINUTE);
  assert.ok(flagCodes(t).includes("SLUSH_BEFORE_FREEZE"));
});

// ---------------------------------------------------------------------------
// 9. Crew
// ---------------------------------------------------------------------------

test("each working unit gets one shift: its run minutes plus the report time for each pass, in hours", () => {
  const p = plan({ now: EVENING, petawawa: [overnight()] });
  const tr1 = p.crew.shifts.find((s) => s.who === "TR1");
  assert.ok(tr1);
  // Night 180 + Pass 2 (150 + 180) = 510 minutes, plus 2 reports of 30 minutes = 9.5 hours.
  assert.equal(tr1.hours, 9.5);
  assert.equal(tr1.limitHours, 12);
  assert.equal(tr1.overLimit, false);
  assert.equal(tr1.reportAt, at("2027-01-13", "03:00"));
  assert.equal(tr1.endAt, at("2027-01-13", "15:00"));
  assert.ok(!p.crew.shifts.some((s) => s.who === "TR5M"), "Pembroke has no event, so TR5M has no shift");
});

test("a shift over its limit is flagged with the unit and the hours, and calls for a second crew", () => {
  const p = plan({ now: BEFORE_DAWN, petawawa: [heavyAllDay()] });
  const tr3 = p.crew.shifts.find((s) => s.who === "TR3");
  assert.ok(tr3 && tr3.overLimit);
  // Every unit over its limit gets a flag of its own: pick TR3's.
  const f = p.towns.petawawa.flags.find((x) => x.code === "SHIFT_OVER_LIMIT" && x.text.includes("TR3"));
  assert.ok(f, "expected a SHIFT_OVER_LIMIT flag naming TR3");
  assert.equal(f.level, "warn");
  assert.match(f.text + f.why, /TR3/);
  assert.match(f.text + f.why, new RegExp(String(tr3.hours).replace(".", "\\.")));
  assert.equal(p.crew.secondCrew.needed, true);
  assert.match(p.crew.secondCrew.reason, /limit/i);
});

test("shovellers start after the tractors roll on the first pass and report before that", () => {
  const p = plan({ now: EVENING, petawawa: [overnight()] });
  const walk = p.towns.petawawa.walkways[0];
  assert.equal(walk.serviced, true);
  // Tractors roll 3:00, shovellers start 30 minutes later, 160 minutes of walkways.
  assert.equal(walk.startAt, at("2027-01-13", "03:30"));
  assert.equal(walk.reportAt, at("2027-01-13", "03:00"));
  assert.equal(walk.finishAt, at("2027-01-13", "06:10"));
  assert.equal(walk.minutes, 160);
  const shift = p.crew.shifts.find((s) => s.who === "shovel:walk-petawawa");
  assert.ok(shift);
  assert.equal(shift.hours, 3.2);
  assert.equal(shift.limitHours, 10);
});

test("walkways are not serviced under the walkway trigger", () => {
  const p = plan({ now: EVENING, petawawa: [light()] });
  const walk = p.towns.petawawa.walkways[0];
  assert.equal(walk.serviced, false);
  assert.equal(walk.startAt, null);
  assert.ok(!p.crew.shifts.some((s) => s.who.startsWith("shovel:")));
});

test("on a heavy event the walkway reason says a second visit goes with the cleanup pass", () => {
  const p = plan({ now: BEFORE_DAWN, petawawa: [heavyAllDay()] });
  assert.match(p.towns.petawawa.walkways[0].reason, /second walkway visit/i);
});

test("a follow-up event inside the second crew gap raises a fatigue flag and calls for a second crew", () => {
  const ev = overnight({ followUp: { likely: true, chancePct: 80, startAt: at("2027-01-13", "22:00"), gapHours: 18, cm: 10 } });
  const p = plan({ now: EVENING, petawawa: [ev] });
  const f = flag(p.towns.petawawa, "FATIGUE");
  assert.equal(f.level, "warn");
  assert.match(f.why, /18 hours/);
  assert.equal(p.crew.secondCrew.needed, true);
});

test("a follow-up event further out is a rest call, not a second crew", () => {
  const ev = overnight({ followUp: { likely: true, chancePct: 60, startAt: at("2027-01-14", "16:00"), gapHours: 36, cm: 7 } });
  const p = plan({ now: EVENING, petawawa: [ev] });
  assert.ok(flagCodes(p.towns.petawawa).includes("FATIGUE"));
  assert.equal(p.crew.secondCrew.needed, false);
  assert.match(p.crew.secondCrew.reason, /Send operators home/);
});

test("with no follow-up and every shift inside its limit no second crew is needed", () => {
  const p = plan({ now: EVENING, petawawa: [overnight()] });
  assert.equal(p.crew.secondCrew.needed, false);
  assert.ok(!flagCodes(p.towns.petawawa).includes("FATIGUE"));
});

// ---------------------------------------------------------------------------
// 10. Breakdown
// ---------------------------------------------------------------------------

test("a normal night uses the normal routes, each unit on its own slot", () => {
  const p = plan({ now: EVENING, petawawa: [overnight()] });
  assert.equal(p.breakdown, false);
  assert.deepEqual(p.down, []);
  for (const pass of p.towns.petawawa.passes) for (const u of pass.units) assert.equal(u.slot, u.unit);
  assert.ok(!flagCodes(p.towns.petawawa).includes("BREAKDOWN"));
});

test("with a Petawawa tractor down the plan switches to the breakdown routes on the two that are left", () => {
  const p = plan({ now: EVENING, petawawa: [overnight()], pembroke: [overnight({ town: "pembroke" })], down: ["TR2"] });
  assert.equal(p.breakdown, true);
  assert.deepEqual(p.down, ["TR2"]);
  const night = passOf(p.towns.petawawa, "night");
  assert.deepEqual(night.units.map((u) => `${u.slot}=${u.unit}`), ["PET-A=TR1", "PET-B=TR3"]);
  assert.deepEqual(night.units.map((u) => u.routes[0].routeId), ["pet-a-gold_platinum", "pet-b-gold_platinum"]);
  assert.deepEqual(passOf(p.towns.pembroke, "night").units.map((u) => `${u.slot}=${u.unit}`), ["PEM-1=TR5M"]);
  const f = flag(p.towns.petawawa, "BREAKDOWN");
  assert.equal(f.level, "warn");
  assert.match(f.text + f.why, /TR1/);
  assert.match(f.text + f.why, /PET-A/);
});

test("with TR5M down Pembroke goes to the lowest-numbered Petawawa tractor and the other two cover Petawawa", () => {
  const p = plan({ now: EVENING, petawawa: [overnight()], pembroke: [overnight({ town: "pembroke" })], down: ["TR5M"] });
  assert.deepEqual(passOf(p.towns.pembroke, "night").units.map((u) => `${u.slot}=${u.unit}`), ["PEM-1=TR1"]);
  assert.deepEqual(passOf(p.towns.petawawa, "night").units.map((u) => `${u.slot}=${u.unit}`), ["PET-A=TR2", "PET-B=TR3"]);
});

test("the longer breakdown route does not fit the night window and is flagged", () => {
  const t = pet({ now: EVENING, petawawa: [overnight()], down: ["TR2"] });
  // PET-A Gold + Platinum is 280 minutes: 7:00 less 280 less 30 is 1:50 a.m., before 2:00.
  assert.equal(unitRun(passOf(t, "night"), "TR1").rollAt, at("2027-01-13", "01:50"));
  assert.match(flag(t, "NIGHT_WINDOW_TOO_SHORT").why, /280 min|4 h 40 min/);
});

test("a breakdown replan keeps the same pass ids for the same passes", () => {
  const normal = pet({ now: EVENING, petawawa: [overnight()] });
  const broken = pet({ now: EVENING, petawawa: [overnight()], down: ["TR1"] });
  assert.deepEqual(broken.passes.map((p) => p.id), normal.passes.map((p) => p.id));
  assert.equal(normal.passes[0].id, `${overnight().id}:night:1`);
});

test("a slot with no tractor left is given to the unit with the least work and raises a critical flag", () => {
  const p = plan({ now: EVENING, petawawa: [overnight()], down: ["TR2", "TR3"] });
  const t = p.towns.petawawa;
  const f = flag(t, "UNIT_SHORT");
  assert.equal(f.level, "critical");
  assert.match(f.text + f.why, /PET-B/);
  const night = passOf(t, "night");
  assert.deepEqual(night.units.map((u) => u.slot).sort(), ["PET-A", "PET-B"]);
  assertNoOverlaps(p);
});

test("a pass marked done is kept as done at its planned time and the rest is planned from now", () => {
  const ev = overnight();
  const now = at("2027-01-13", "06:45");
  const t = pet({ now, petawawa: [overnight({ now })], donePassIds: [`${ev.id}:night:1`] });
  const night = passOf(t, "night");
  assert.equal(night.done, true);
  assert.equal(night.rollAt, at("2027-01-13", "03:00"));
  assert.equal(night.late, false);
  const main = passOf(t, "main");
  assert.equal(main.done, false);
  assert.equal(main.rollAt, now);
  assert.ok(!flagCodes(t).includes("LATE_FOR_7AM"));
});

// ---------------------------------------------------------------------------
// 11. Flags and confidence
// ---------------------------------------------------------------------------

test("sources that disagree raise a warning with both totals and say the plan uses the higher", () => {
  const ev = overnight({
    planCm: 11, disagree: true, totalCm: { low: 6, likely: 9, high: 11 },
    sources: [
      { source: "test-a", label: "Test source A", primary: true, totalCm: 6 },
      { source: "test-b", label: "Test source B", primary: false, totalCm: 11 },
    ],
  });
  const t = pet({ now: EVENING, petawawa: [ev] });
  const f = flag(t, "SOURCES_DISAGREE");
  assert.equal(f.level, "warn");
  assert.match(f.why, /6 cm/);
  assert.match(f.why, /11 cm/);
  assert.match(f.text + f.why, /planning for the higher/i);
});

test("a low confidence event and a missing second opinion are flagged", () => {
  const ev = overnight({ confidence: { score: 30, level: "low", reasons: ["Only one source is in."] } });
  const t = pet({ now: EVENING, petawawa: makeOutlook("petawawa", [ev], { missingSecondOpinion: true }) });
  assert.equal(flag(t, "LOW_CONFIDENCE").level, "warn");
  assert.equal(flag(t, "NO_SECOND_OPINION").level, "info");
  assert.equal(t.confidence.level, "low");
  assert.equal(t.confidence.score, 30);
});

test("confidence is high when sources are in and show nothing, and low when no source came in at all", () => {
  const quiet = pet({ now: EVENING });
  assert.equal(quiet.confidence.level, "high");
  const blind = pet({ now: EVENING, petawawa: makeOutlook("petawawa", [], { sourcesUsed: [] }) });
  assert.equal(blind.confidence.level, "low");
  assert.equal(blind.confidence.score, 0);
  assert.ok(blind.confidence.reasons.length > 0);
});

test("a route with no minutes that the plan needs raises a critical flag naming it", () => {
  const config = makeConfig();
  const r = config.routes.find((x) => x.id === "tr2-silver_bronze");
  assert.ok(r);
  r.totalMinutes = null;
  r.stops = { platinum: 0, gold: 0, silver: 0, bronze: 0 };
  const t = pet({ now: EVENING, config, petawawa: [overnight()] });
  const f = flag(t, "ROUTES_NOT_SET");
  assert.equal(f.level, "critical");
  assert.match(f.text + f.why, /TR2 Silver \+ Bronze/);
});

test("the plan lists the config assumptions and carries the time it was made", () => {
  const input = makeInput({ now: EVENING, petawawa: [overnight()] });
  const p = buildPlan(input);
  assert.deepEqual(p.assumptions, listAssumptions(input.config));
  assert.equal(p.generatedAt, EVENING);
  assert.ok(p.assumptions.some((a) => /Platinum trigger of 3 cm is not confirmed/.test(a)));
});

// ---------------------------------------------------------------------------
// Pembroke
// ---------------------------------------------------------------------------

test("Pembroke has no Platinum tier and Gold is its top tier", () => {
  const t = plan({ now: EVENING, pembroke: [overnight({ town: "pembroke" })] }).towns.pembroke;
  assert.deepEqual(t.tiers.map((c) => c.tier), ["gold", "silver", "bronze"]);
  assert.deepEqual(passOf(t, "night").tiers, ["gold"]);
  assert.ok(t.passes.every((p) => !p.tiers.includes("platinum")));
});

test("Pembroke route minutes include the drive from the Petawawa yard and back", () => {
  const input = makeInput({ now: EVENING, pembroke: [overnight({ town: "pembroke" })] });
  const t = buildPlan(input).towns.pembroke;
  const run = unitRun(passOf(t, "night"), "TR5M");
  // 30 stops x 4 min + 20 km at 25 km/h (48 min) + 2 x 25 min of travel.
  assert.equal(run.minutes, 120 + 48 + 2 * input.config.towns.pembroke.travelFromYardMin);
  // 7:00 less 218 minutes less the buffer is 2:52, rounded down to 2:50.
  assert.equal(run.rollAt, at("2027-01-13", "02:50"));
  assert.equal(run.finishAt, at("2027-01-13", "06:30"));
});

test("a light event that only reaches the Platinum trigger does nothing in Pembroke", () => {
  const t = plan({ now: EVENING, pembroke: [light({ town: "pembroke" })] }).towns.pembroke;
  assert.equal(t.status, "STAND_DOWN");
  assert.equal(t.passes.length, 0);
});

// ---------------------------------------------------------------------------
// On-call capacity
// ---------------------------------------------------------------------------

test("on-call stops ride on the Silver + Bronze leg of Pass 2 and never on the night pass", () => {
  const onCall = Array.from({ length: 5 }, () => ({ town: "petawawa" as TownId, size: "two_car" as const, when: "pre" as const }));
  const base = pet({ now: EVENING, petawawa: [overnight()] });
  const t = pet({ now: EVENING, petawawa: [overnight()], onCall });
  assert.deepEqual(passOf(t, "night"), passOf(base, "night"));
  const sb = (town: TownPlan) => passOf(town, "main").units.map((u) => u.routes[0].minutes);
  // The unit with the most room is filled first: TR1 has room for 25, so all 5 ride with it, at 6 minutes each.
  assert.deepEqual(sb(t), sb(base).map((m, i) => m + [30, 0, 0][i]));
  const gp = (town: TownPlan) => passOf(town, "main").units.map((u) => u.routes[1].minutes);
  assert.deepEqual(gp(t), gp(base));
});

test("on-call capacity is the shift headroom of the town's units in stops", () => {
  const t = pet({ now: EVENING, petawawa: [overnight()] });
  // Hours planned: TR1 9.5, TR2 10.3, TR3 10.8 against 12: 150 + 100 + 70 minutes at 6 minutes a stop (to the tenth of an hour).
  assert.equal(t.onCallCapacity, 25 + 17 + 12);
});

test("on-call capacity is zero when a Gold or Platinum pass is late", () => {
  const now = at("2027-01-13", "05:00");
  const t = pet({ now, petawawa: [overnight({ now })] });
  assert.equal(passOf(t, "night").late, true);
  assert.equal(t.onCallCapacity, 0);
});

test("on-call capacity is zero for a town with no passes", () => {
  const p = plan({ now: EVENING, petawawa: [overnight()] });
  assert.equal(p.towns.pembroke.onCallCapacity, 0);
});

// ---------------------------------------------------------------------------
// More scenarios, used by the invariants and by the rule tests at the end. All made up.
// ---------------------------------------------------------------------------

const SLUSH = { changeover: true, rainOnSnowMm: 4 };
const MONDAY_EVENING = at("2027-01-11", "21:00");
const TUESDAY_8AM = at("2027-01-12", "08:00");
const TUESDAY_9AM = at("2027-01-12", "09:00");

/** 40 cm at 1 cm an hour for 40 hours from Tuesday noon: it snows through two mornings. */
function fortyHours(over: Partial<EventSpec> = {}): SnowEvent {
  return makeEvent({ startAt: at("2027-01-12", "12:00"), hourlyCm: Array(40).fill(1), ...over });
}

/** 6 cm of wet snow from 8 p.m. to 2 a.m. that turns to rain, with a flash freeze at 10 a.m. */
function slushyNight(over: Partial<EventSpec> = {}): SnowEvent {
  return makeEvent({
    startAt: at("2027-01-12", "20:00"), hourlyCm: Array(6).fill(1), snowType: "wet",
    ice: SLUSH, temp: { flashFreezeAt: at("2027-01-13", "10:00") }, ...over,
  });
}

/** 20.4 cm of wet snow from 8 a.m. to 8 p.m. that turns to rain, with a flash freeze at 10 p.m. */
function slushyStorm(over: Partial<EventSpec> = {}): SnowEvent {
  return makeEvent({
    startAt: at("2027-01-12", "08:00"), hourlyCm: Array(12).fill(1.7), snowType: "wet",
    ice: SLUSH, temp: { flashFreezeAt: at("2027-01-12", "22:00") }, ...over,
  });
}

/** 36 cm of wet snow at 3 cm an hour from 6 a.m. to 6 p.m. */
function thirtySix(over: Partial<EventSpec> = {}): SnowEvent {
  return makeEvent({ startAt: at("2027-01-12", "06:00"), hourlyCm: Array(12).fill(3), snowType: "wet", ...over });
}

/** 18 cm in six hours from 6 a.m., then seven hours of flurries: 1.4 cm more by 7 p.m. */
function stormWithThinTail(over: Partial<EventSpec> = {}): SnowEvent {
  return makeEvent({ startAt: at("2027-01-12", "06:00"), hourlyCm: [3, 3, 3, 3, 3, 3, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2], ...over });
}

/** 22.4 cm at 1.6 cm an hour from 7 a.m. to 9 p.m. */
function allDayIntoEvening(over: Partial<EventSpec> = {}): SnowEvent {
  return makeEvent({ startAt: at("2027-01-12", "07:00"), hourlyCm: Array(14).fill(1.6), ...over });
}

/** 9.9 cm at 0.9 cm an hour from noon to 11 p.m. */
function noonToLateEvening(over: Partial<EventSpec> = {}): SnowEvent {
  return makeEvent({ startAt: at("2027-01-12", "12:00"), hourlyCm: Array(11).fill(0.9), ...over });
}

/** 12.8 cm at 1.6 cm an hour from midnight to 8 a.m. */
function midnightToEight(over: Partial<EventSpec> = {}): SnowEvent {
  return makeEvent({ startAt: at("2027-01-12", "00:00"), hourlyCm: Array(8).fill(1.6), ...over });
}

/** 20 cm at 2 cm an hour from 8 p.m. to 6 a.m. */
function twentyOvernight(over: Partial<EventSpec> = {}): SnowEvent {
  return makeEvent({ startAt: at("2027-01-12", "20:00"), hourlyCm: Array(10).fill(2), ...over });
}

/** 10 cm from 9 p.m. to 4 a.m. */
function tenOvernight(over: Partial<EventSpec> = {}): SnowEvent {
  return makeEvent({ startAt: at("2027-01-12", "21:00"), hourlyCm: [1, 1.5, 2, 2, 1.5, 1, 1], ...over });
}

/** 9 cm at 1 cm an hour from 10 a.m. to 7 p.m. */
function dayIntoEvening(over: Partial<EventSpec> = {}): SnowEvent {
  return makeEvent({ startAt: at("2027-01-12", "10:00"), hourlyCm: Array(9).fill(1), ...over });
}

/** That many one-car on-call stops booked ahead in a town. */
function onCallStops(count: number, town: TownId = "petawawa"): PlanInput["onCall"] {
  return Array.from({ length: count }, () => ({ town, size: "one_car" as const, when: "pre" as const }));
}

/** The roll time of every pass in a plan, the way the run loop pins them. */
function rollsOf(town: TownPlan): Record<string, number> {
  return Object.fromEntries(town.passes.map((p) => [p.id, p.rollAt]));
}

/** Snow down by a moment, from the event's own hour by hour numbers. */
function snowDownBy(event: SnowEvent, t: number): number {
  let down = 0;
  for (const hour of event.hourly) down += hour.cm * Math.min(1, Math.max(0, (t - hour.t) / HOUR));
  return down;
}

/**
 * Every 7 a.m. counts. Worked out from the snow itself, not from the plan's own
 * deadline fields: for each clear-by time still ahead with the top tier's
 * trigger depth down, up to the first one after the snow ends, either a pass
 * has the top tier routes finished by then with less than trigger depth falling
 * after it starts them, or the plan carries a critical flag about that very 7 a.m.
 * A morning inside the snowfall that needs no pass of its own must say why.
 */
function assertEveryMorningCounts(input: PlanInput, town: TownPlan): void {
  const event = town.event;
  if (!event || town.passes.every((p) => p.done)) return;
  const topTiers = town.tiers.filter((c) => c.serviced && input.config.tiers[c.tier].nightPass);
  if (topTiers.length === 0) return;
  const trigger = Math.min(...topTiers.map((c) => input.config.tiers[c.tier].triggerCm));
  const allLegs = town.passes.flatMap((p) => p.units.flatMap((u) => u.routes));
  const topSet = allLegs.some((r) => r.set === "gold_platinum") ? "gold_platinum" : "platinum";
  const critical = (code: string) => town.flags.filter((f) => f.level === "critical" && f.code === code);
  let day = localYmd(event.startAt, TZ);
  for (;;) {
    const morning = atLocal(day, input.config.rules.clearBy, TZ);
    day = addDays(day, 1);
    const downByThen = snowDownBy(event, morning);
    if (morning > input.now && downByThen >= trigger - 1e-6) {
      const when = fmtDayTime(morning, TZ);
      const clearing: PlannedPass[] = town.passes.filter((p: PlannedPass): boolean => {
        const legs = p.units.flatMap((u) => u.routes).filter((r) => r.set === topSet);
        if (legs.length === 0) return false;
        const finishedBy = Math.max(...legs.map((r) => r.finishAt));
        const startedAt = Math.min(...legs.map((r) => r.startAt));
        return finishedBy <= morning && downByThen - snowDownBy(event, startedAt) < trigger - 1e-6;
      });
      const latePass = town.passes.some((p) => p.deadlineAt === morning && p.late);
      const flaggedLate = critical("LATE_FOR_7AM").some((f) => latePass || f.text.includes(when));
      const flaggedMoreSnow = critical("MORE_SNOW_BEFORE_7AM").some((f) => f.text.includes(when));
      assert.ok(clearing.length > 0 || flaggedLate || flaggedMoreSnow, `${town.town}: nothing in the plan answers for ${when}`);
      const insideTheSnow = morning < event.endAt;
      const hasItsOwnPass = town.passes.some((p) => p.deadlineAt === morning);
      if (insideTheSnow && clearing.length > 0 && !hasItsOwnPass) {
        const saysWhy = town.flags.some((f) => f.code === "NO_7AM_PASS_NEEDED" && f.text.includes(when));
        assert.ok(saysWhy, `${town.town}: no pass is timed for ${when} and the plan does not say why`);
      }
    }
    if (morning >= event.endAt) break;
  }
}

/** The passes that do not clear new snow, so may roll with none down. */
const ROLLS_WITHOUT_NEW_SNOW: PlannedPass["kind"][] = ["ridge_return", "drift_touchup", "slush_clear"];

// ---------------------------------------------------------------------------
// Invariants over many scenarios
// ---------------------------------------------------------------------------

/** No tractor is ever in two places: within a unit, runs and route legs follow one another. */
function assertNoOverlaps(p: Plan): void {
  const byUnit = new Map<string, { from: number; to: number; what: string }[]>();
  for (const town of Object.values(p.towns)) {
    for (const pass of town.passes) {
      if (pass.done) continue;
      for (const u of pass.units) {
        assert.ok(u.finishAt >= u.rollAt, `${pass.id} ${u.unit} finishes before it rolls`);
        let cursor = u.rollAt;
        for (const r of u.routes) {
          assert.ok(r.startAt >= cursor, `${pass.id} ${u.unit} ${r.name} starts before the leg ahead of it ends`);
          assert.equal(r.finishAt - r.startAt, r.minutes * MINUTE);
          cursor = r.finishAt;
        }
        assert.ok(u.finishAt >= cursor);
        const list = byUnit.get(u.unit) ?? [];
        list.push({ from: u.rollAt, to: u.finishAt, what: `${pass.id} ${u.slot}` });
        byUnit.set(u.unit, list);
      }
    }
  }
  for (const [unit, runs] of byUnit) {
    runs.sort((a, b) => a.from - b.from || a.to - b.to);
    for (let i = 1; i < runs.length; i++) {
      assert.ok(runs[i].from >= runs[i - 1].to, `${unit} overlaps itself: ${runs[i - 1].what} and ${runs[i].what}`);
    }
  }
}

function assertPassesInTimeOrder(p: Plan): void {
  for (const town of Object.values(p.towns)) {
    const live = town.passes.filter((x) => !x.done);
    for (let i = 1; i < live.length; i++) {
      assert.ok(live[i].rollAt >= live[i - 1].rollAt, `${live[i].id} is listed after ${live[i - 1].id} but rolls first`);
    }
    for (const pass of town.passes) {
      assert.ok(pass.reportAt <= pass.rollAt);
      assert.ok(pass.finishAt >= pass.rollAt);
      if (pass.units.length > 0) {
        assert.equal(pass.rollAt, Math.min(...pass.units.map((u) => u.rollAt)));
        assert.equal(pass.finishAt, Math.max(...pass.units.map((u) => u.finishAt)));
      }
      assert.ok(pass.reason.length > 0 && pass.label.length > 0);
    }
    assert.equal(new Set(town.passes.map((x) => x.id)).size, town.passes.length, "pass ids are unique");
  }
}

/** Every string a person will read, anywhere in the plan. */
function allText(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const v of value) allText(v, out);
  else if (value && typeof value === "object") for (const v of Object.values(value)) allText(v, out);
  return out;
}

const both = (make: (town: TownId) => SnowEvent) => ({ petawawa: [make("petawawa")], pembroke: [make("pembroke")] });
const midStorm = at("2027-01-12", "23:00");
const SCENARIOS: Record<string, () => PlanInput> = {
  "light event": () => makeInput({ now: EVENING, ...both((town) => light({ town })) }),
  "overnight event": () => makeInput({ now: EVENING, ...both((town) => overnight({ town })) }),
  "daytime event": () => makeInput({ now: EARLY, ...both((town) => daytime({ town })) }),
  "heavy all-day event": () => makeInput({ now: BEFORE_DAWN, ...both((town) => heavyAllDay({ town })) }),
  "heavy overnight event": () => makeInput({ now: AFTERNOON, ...both((town) => heavyOvernight({ town })) }),
  "wet heavy event with a changeover and a flash freeze": () =>
    makeInput({
      now: AFTERNOON,
      ...both((town) =>
        heavyOvernight({
          town, snowType: "wet",
          ice: { changeover: true, rainOnSnowMm: 5, freezingRainMm: 1, freezingRainEndAt: at("2027-01-13", "04:00") },
          temp: { flashFreezeAt: at("2027-01-13", "09:00"), minC: -14 },
          wind: { drift: "possible", maxGustKph: 45, windDropsAt: null },
        })),
      saltCustomers: { petawawa: 30, pembroke: 10 },
    }),
  "breakdown with one Petawawa tractor down": () =>
    makeInput({ now: EVENING, ...both((town) => overnight({ town })), down: ["TR2"] }),
  "breakdown with TR5M down": () => makeInput({ now: EVENING, ...both((town) => overnight({ town })), down: ["TR5M"] }),
  "breakdown with two tractors down in a storm": () =>
    makeInput({ now: AFTERNOON, ...both((town) => heavyOvernight({ town })), down: ["TR1", "TR5M"] }),
  "replan in the middle of an overnight storm with the first pass done": () =>
    makeInput({
      now: midStorm,
      ...both((town) => heavyOvernight({ town, now: midStorm })),
      donePassIds: [`${heavyOvernight().id}:storm:1`],
    }),
  "drifting daytime event with a follow-up and on-call stops": () =>
    makeInput({
      now: EARLY,
      ...both((town) =>
        daytime({
          town,
          wind: { drift: "likely", maxGustKph: 65, windDropsAt: at("2027-01-12", "20:00") },
          followUp: { likely: true, chancePct: 75, startAt: at("2027-01-13", "02:00"), gapHours: 12, cm: 9 },
        })),
      onCall: [
        { town: "petawawa", size: "one_car", when: "pre" },
        { town: "petawawa", size: "long_rural", when: "during" },
        { town: "pembroke", size: "two_car", when: "pre" },
      ],
    }),
  "routes not filled in yet": () => {
    const input = makeInput({ now: EVENING, ...both((town) => overnight({ town })) });
    for (const r of input.config.routes) {
      r.totalMinutes = null;
      r.minPerDriveway = null;
      r.km = 0;
      r.stops = { platinum: 0, gold: 0, silver: 0, bronze: 0 };
    }
    return input;
  },
  "40 hour storm through two mornings": () => makeInput({ now: TUESDAY_8AM, ...both((town) => fortyHours({ town })) }),
  "slush clear after the snow has ended": () =>
    makeInput({ now: EVENING, ...both((town) => slushyNight({ town })), saltCustomers: { petawawa: 14, pembroke: 3 } }),
  "wet storm with slush before a freeze": () => makeInput({ now: EARLY, ...both((town) => slushyStorm({ town })) }),
  "36 cm wet storm": () => makeInput({ now: BEFORE_DAWN, ...both((town) => thirtySix({ town })) }),
  "snow that ends in the evening": () =>
    makeInput({ now: TUESDAY_9AM, ...both((town) => noonToLateEvening({ town })), onCall: onCallStops(3) }),
  "snow that falls through the morning deadline": () => makeInput({ now: MONDAY_EVENING, ...both((town) => midnightToEight({ town })) }),
  "overnight storm with a short storm pass": () => makeInput({ now: EVENING, ...both((town) => twentyOvernight({ town })) }),
  "re-plan with a started pass pinned": () => {
    const first = buildPlan(makeInput({ now: EVENING, ...both((town) => tenOvernight({ town })) }));
    const now = at("2027-01-13", "04:30");
    const pinnedRolls = { ...rollsOf(first.towns.petawawa), ...rollsOf(first.towns.pembroke) };
    return { ...makeInput({ now, ...both((town) => tenOvernight({ town, now })) }), pinnedRolls };
  },
  "plan first made after the snow has ended, nothing done": () => {
    const now = at("2027-01-13", "04:00");
    return makeInput({ now, ...both((town) => dayIntoEvening({ town, now })) });
  },
  "nothing in the forecast": () => makeInput({ now: EVENING }),
};

for (const [name, make] of Object.entries(SCENARIOS)) {
  test(`in the ${name} scenario no unit overlaps itself`, () => {
    assertNoOverlaps(buildPlan(make()));
  });

  test(`in the ${name} scenario passes are listed in time order with sound times`, () => {
    assertPassesInTimeOrder(buildPlan(make()));
  });

  test(`in the ${name} scenario the same input gives the same plan twice`, () => {
    const a = buildPlan(make());
    const b = buildPlan(make());
    assert.deepEqual(a, b);
    assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));
  });

  test(`in the ${name} scenario no text carries an em dash or an en dash, and no time is unformatted`, () => {
    for (const s of allText(buildPlan(make()))) {
      assert.ok(!/[\u2013\u2014]/.test(s), `dash in: ${s}`);
      assert.ok(!/NaN|undefined|Infinity|\d{12,}/.test(s), `raw value in: ${s}`);
      assert.ok(!/\.\.|  | ,| \./.test(s), `doubled period or stray space in: ${s}`);
    }
  });

  test(`in the ${name} scenario every 7 a.m. the snow reaches has a pass that makes it, needs none and says why, or is flagged late`, () => {
    const input = make();
    for (const town of Object.values(buildPlan(input).towns)) assertEveryMorningCounts(input, town);
  });

  test(`in the ${name} scenario no pass rolls with no new snow down unless it is a ridge return, drift touch-up or slush clear`, () => {
    for (const town of Object.values(buildPlan(make()).towns)) {
      for (const pass of town.passes) {
        if (ROLLS_WITHOUT_NEW_SNOW.includes(pass.kind)) continue;
        assert.ok(pass.depthAtRollCm > 0, `${pass.id} rolls into ${pass.depthAtRollCm} cm`);
      }
    }
  });
}

test("buildPlan does not change the input it is handed", () => {
  const input = SCENARIOS["drifting daytime event with a follow-up and on-call stops"]();
  const before = JSON.stringify(input);
  buildPlan(input);
  assert.equal(JSON.stringify(input), before);
});

test("the plan signature counts the passes still to do and the first roll in each town", () => {
  const p = plan({ now: EVENING, petawawa: [overnight()] });
  assert.equal(p.signature.breakdown, false);
  assert.equal(p.signature.towns.petawawa.status, "GO");
  assert.equal(p.signature.towns.petawawa.passCount, 2);
  assert.equal(p.signature.towns.petawawa.firstRollAt, at("2027-01-13", "03:00"));
  assert.equal(p.signature.towns.petawawa.planCm, 9);
  assert.equal(p.signature.towns.pembroke.firstRollAt, null);
});

// ---------------------------------------------------------------------------
// Every 7 a.m. counts
// ---------------------------------------------------------------------------

test("a storm that snows through two mornings gets a deadline pass for each of them, in both towns", () => {
  const p = plan({ now: TUESDAY_8AM, ...both((town) => fortyHours({ town })) });
  for (const town of [p.towns.petawawa, p.towns.pembroke]) {
    const mornings = town.passes.filter((x) => x.kind === "night");
    assert.deepEqual(mornings.map((x) => x.deadlineAt), [at("2027-01-13", "07:00"), at("2027-01-14", "07:00")]);
    for (const pass of mornings) {
      assert.equal(pass.late, false, `${pass.id} makes its 7 a.m.`);
      assert.ok(pass.deadlineAt !== null && pass.finishAt <= pass.deadlineAt);
      assert.ok(pass.units.every((u) => u.routes.every((r) => r.set === "gold_platinum")), "a morning pass is the top tier routes only");
    }
  }
});

test("a morning with less than trigger depth of new snow gets no extra pass, and the plan says so", () => {
  // Pembroke, 5 cm from noon to 5 p.m.: the slush pass rolls at 2:05 p.m. and only 2.9 cm falls after it.
  const ev = makeEvent({ town: "pembroke", startAt: at("2027-01-12", "12:00"), hourlyCm: [1, 1, 1, 1, 1], ice: SLUSH, temp: { flashFreezeAt: at("2027-01-12", "22:00") } });
  const t = plan({ now: EARLY, pembroke: [ev] }).towns.pembroke;
  assert.ok(!t.passes.some((p) => p.kind === "night"));
  const f = flag(t, "NO_7AM_PASS_NEEDED");
  assert.equal(f.level, "info");
  assert.match(f.text, /No extra Gold pass is needed for Wed Jan 13, 7:00 a\.m\./);
  assert.match(f.why, /only 2\.9 cm has fallen since the last Gold pass rolled at Tue Jan 12, 2:05 p\.m\., under the Gold trigger of 5 cm/);
});

// ---------------------------------------------------------------------------
// No wasted pass after a slush clear
// ---------------------------------------------------------------------------

test("a slush clear pass that rolls after the snow has ended stands in for Pass 2, and the ridge return stays", () => {
  const t = pet({ now: EVENING, petawawa: [slushyNight()] });
  assert.deepEqual(t.passes.map((p) => p.kind), ["night", "slush_clear", "ridge_return"]);
  const slush = passOf(t, "slush_clear");
  assert.equal(slush.snowStillFalling, false);
  assert.deepEqual(slush.tiers, ["platinum", "gold", "silver", "bronze"]);
  assert.match(slush.label, /in place of Pass 2/);
  assert.match(slush.reason, /stands in for Pass 2: no second pass over the same routes is planned/);
  const ridge = passOf(t, "ridge_return");
  assert.ok(ridge.rollAt >= slush.finishAt - 60 * MINUTE, "the ridge return follows the slush pass");
  assert.match(ridge.reason, /the slush had to be cleared before the freeze/);
});

test("a slush clear pass that rolls while the snow is still falling does not replace Pass 2", () => {
  const ev = makeEvent({ town: "pembroke", startAt: at("2027-01-12", "12:00"), hourlyCm: [1, 1, 1, 1, 1], ice: SLUSH, temp: { flashFreezeAt: at("2027-01-12", "22:00") } });
  const t = plan({ now: EARLY, pembroke: [ev] }).towns.pembroke;
  const slush = passOf(t, "slush_clear");
  assert.equal(slush.snowStillFalling, true);
  assert.equal(slush.late, false);
  assert.doesNotMatch(slush.label, /in place of/);
  const main = passOf(t, "main");
  assert.ok(main.rollAt >= slush.finishAt);
  assert.equal(main.depthAtRollCm, 2.9);
});

test("in a wet storm the slush clear pass comes after the storm passes, not instead of them, and stands in for the cleanup", () => {
  const ev = slushyStorm();
  const t = pet({ now: EARLY, petawawa: [ev] });
  assert.deepEqual(t.passes.map((p) => p.kind), ["storm", "storm", "slush_clear", "ridge_return"]);
  const lastStorm = passOf(t, "storm", 2);
  const slush = passOf(t, "slush_clear");
  assert.ok(slush.rollAt >= ev.endAt, "it rolls after the snow has ended");
  for (const u of slush.units) assert.ok(u.rollAt >= unitRun(lastStorm, u.unit).finishAt, `${u.unit} finishes its storm pass first`);
  assert.match(slush.label, /in place of the full cleanup/);
  assert.match(flag(t, "HEAVY_EVENT").text, /2 storm passes while it snows and a slush clear pass in place of the cleanup/);
});

test("no slush clear pass is planned once the freeze is behind us, and the plan says the slush froze", () => {
  const now = at("2027-01-13", "05:00");
  const t = pet({ now, petawawa: [slushyNight({ now, temp: { flashFreezeAt: at("2027-01-13", "04:00") } })] });
  assert.ok(!t.passes.some((p) => p.kind === "slush_clear"));
  const f = flag(t, "SLUSH_BEFORE_FREEZE");
  assert.equal(f.level, "warn");
  assert.match(f.text, /Slush in Petawawa froze about Wed Jan 13, 4:00 a\.m\./);
  assert.match(f.why, /no slush pass is planned/);
});

test("a slush clear pass that cannot finish before the freeze is a critical flag, and one that can is a warning", () => {
  const tooLate = pet({ now: EVENING, petawawa: [slushyNight()] });
  const slush = passOf(tooLate, "slush_clear");
  assert.equal(slush.late, true);
  assert.equal(slush.lateByMin, 170);
  const critical = flag(tooLate, "SLUSH_BEFORE_FREEZE");
  assert.equal(critical.level, "critical");
  assert.match(critical.text, /cannot be cleared before it freezes about Wed Jan 13, 10:00 a\.m\./);
  assert.match(critical.why, /cannot finish until Wed Jan 13, 12:50 p\.m\., 2 h 50 min after the freeze/);

  const inTime = pet({ now: EVENING, petawawa: [overnight({ ice: { changeover: true }, temp: { flashFreezeAt: at("2027-01-13", "14:00") } })] });
  assert.equal(passOf(inTime, "slush_clear").late, false);
  assert.equal(flag(inTime, "SLUSH_BEFORE_FREEZE").level, "warn");
});

// ---------------------------------------------------------------------------
// Storm cleanup: Gold + Platinum first when they have waited
// ---------------------------------------------------------------------------

test("after a 36 cm storm the cleanup takes Gold + Platinum first and does not wait for the city, with a ridge return after", () => {
  const t = pet({ now: BEFORE_DAWN, petawawa: [thirtySix()] });
  const cleanup = passOf(t, "cleanup");
  const city = t.ridge.cityPlowExpectedAt;
  assert.ok(city !== null);
  for (const u of cleanup.units) {
    assert.deepEqual(u.routes.map((r) => r.set), ["gold_platinum", "silver_bronze"]);
    assert.equal(u.routes[0].startAt, u.rollAt, `${u.unit} starts on Gold + Platinum, so they do not sit under the snow while Silver + Bronze are cleared`);
    assert.ok(u.routes[0].startAt < city, `${u.unit} does not wait for the city plows`);
  }
  assert.match(cleanup.reason, /Order changed: Gold \+ Platinum first, then Silver \+ Bronze/);
  assert.match(cleanup.reason, /14 cm has fallen since the last Gold \+ Platinum pass rolled at Tue Jan 12, 1:20 p\.m\., at or over the Platinum trigger of 3 cm/);
  const ridge = passOf(t, "ridge_return");
  assert.ok(ridge.rollAt >= cleanup.finishAt);
});

test("the storm cleanup keeps the usual order when less than trigger depth is waiting on Gold + Platinum", () => {
  const t = pet({ now: BEFORE_DAWN, petawawa: [stormWithThinTail()] });
  const cleanup = passOf(t, "cleanup");
  const city = t.ridge.cityPlowExpectedAt;
  assert.ok(city !== null);
  assert.equal(cleanup.depthAtRollCm, 1.1);
  for (const u of cleanup.units) {
    assert.deepEqual(u.routes.map((r) => r.set), ["silver_bronze", "gold_platinum"]);
    assert.ok(u.routes[1].startAt >= city, `${u.unit} holds Gold + Platinum for the city plows`);
  }
  assert.match(cleanup.reason, /Order: Silver \+ Bronze, then Gold \+ Platinum/);
});

// ---------------------------------------------------------------------------
// On-call stops with no pass to ride
// ---------------------------------------------------------------------------

test("on-call stops booked on a Platinum-only event raise a warning instead of being dropped", () => {
  const t = pet({ now: EVENING, petawawa: [light()], onCall: onCallStops(2) });
  const f = flag(t, "ON_CALL_NO_PASS");
  assert.equal(f.level, "warn");
  assert.match(f.text, /2 on-call stops are booked in Petawawa and no pass in this plan can take them/);
  assert.equal(t.onCallCapacity, 0);
});

test("on-call stops do not ride a slush clear pass that stands in for Pass 2: the plan warns and says why", () => {
  const base = pet({ now: EVENING, petawawa: [slushyNight()] });
  const t = pet({ now: EVENING, petawawa: [slushyNight()], onCall: onCallStops(1) });
  const f = flag(t, "ON_CALL_NO_PASS");
  assert.equal(f.level, "warn");
  assert.match(f.text, /1 on-call stop is booked in Petawawa and no pass in this plan can take them/);
  assert.match(f.why, /has to beat the freeze, so it takes no extra stops/);
  assert.equal(t.onCallCapacity, 0);
  assert.deepEqual(t.passes, base.passes);
});

test("with no on-call stops booked there is no on-call flag", () => {
  const t = pet({ now: EVENING, petawawa: [light()] });
  assert.ok(!flagCodes(t).includes("ON_CALL_NO_PASS"));
  assert.ok(!flagCodes(t).includes("ON_CALL_OVER_CAPACITY"));
});

// ---------------------------------------------------------------------------
// Review findings: Gold + Platinum under snow at 7 a.m.
// ---------------------------------------------------------------------------

test("after an all-day storm that ends in the evening, the cleanup has Gold + Platinum clear by the next 7 a.m.", () => {
  const t = pet({ now: BEFORE_DAWN, petawawa: [allDayIntoEvening()] });
  const morning = at("2027-01-13", "07:00");
  const cleanup = passOf(t, "cleanup");
  assert.equal(cleanup.deadlineAt, morning);
  assert.equal(cleanup.late, false);
  for (const u of cleanup.units) {
    assert.equal(u.routes[0].set, "gold_platinum");
    assert.ok(u.routes[0].finishAt <= morning, `${u.unit} has Gold + Platinum done before 7 a.m.`);
  }
  assert.ok(!flagCodes(t).includes("LATE_FOR_7AM"));
  passOf(t, "ridge_return");
});

test("snow that ends in the evening: Pass 2 does not hold Gold + Platinum for the city plows when waiting would miss 7 a.m.", () => {
  const t = pet({ now: TUESDAY_9AM, petawawa: [noonToLateEvening()] });
  const morning = at("2027-01-13", "07:00");
  // The city is expected 8 hours after the snow ends at 11 p.m.: 7 a.m. itself.
  assert.equal(t.ridge.cityPlowExpectedAt, morning);
  const main = passOf(t, "main");
  assert.equal(main.deadlineAt, morning);
  assert.equal(main.late, false);
  for (const u of main.units) {
    const leg = u.routes.find((r) => r.set === "gold_platinum");
    assert.ok(leg && leg.finishAt <= morning, `${u.unit} has Gold + Platinum done before 7 a.m.`);
  }
  assert.match(main.reason, /6\.9 cm has fallen since the last Gold \+ Platinum pass rolled at Tue Jan 12, 3:20 p\.m\./);
  assert.match(main.reason, /they do not wait for the city plows, because waiting would miss it/);
  assert.ok(!flagCodes(t).includes("LATE_FOR_7AM"));
  const ridge = passOf(t, "ridge_return");
  assert.ok(ridge.rollAt >= morning, "the ridge return comes once the city has been through");
});

test("when even an early Gold + Platinum leg cannot make the next 7 a.m., the pass is late and flagged critical", () => {
  const t = pet({ now: TUESDAY_9AM, petawawa: [noonToLateEvening()], down: ["TR1", "TR2", "TR3"] });
  const main = passOf(t, "main");
  assert.equal(main.deadlineAt, at("2027-01-13", "07:00"));
  assert.equal(main.late, true);
  assert.equal(flag(t, "LATE_FOR_7AM").level, "critical");
});

test("snow that keeps falling after the night pass rolls is flagged critical, and the next pass takes Gold + Platinum first without waiting for the city", () => {
  const t = pet({ now: MONDAY_EVENING, petawawa: [midnightToEight()] });
  const night = passOf(t, "night");
  assert.equal(night.rollAt, at("2027-01-12", "03:00"));
  assert.equal(night.late, false);
  const f = flag(t, "MORE_SNOW_BEFORE_7AM");
  assert.equal(f.level, "critical");
  assert.match(f.text, /6\.4 cm more falls on Gold \+ Platinum between the pass rolling and Tue Jan 12, 7:00 a\.m\./);
  assert.match(f.why, /at or over the Platinum trigger of 3 cm/);
  const city = t.ridge.cityPlowExpectedAt;
  assert.ok(city !== null);
  const main = passOf(t, "main");
  for (const u of main.units) {
    assert.equal(u.routes[0].set, "gold_platinum");
    assert.equal(u.routes[0].startAt, at("2027-01-12", "08:00"), `${u.unit} goes when the snow ends, not when the city has been`);
    assert.ok(u.routes[0].startAt < city);
  }
  passOf(t, "ridge_return");
});

test("a night pass with less than trigger depth falling after it rolls raises no more-snow flag", () => {
  const t = pet({ now: EVENING, petawawa: [overnight()] });
  assert.ok(!flagCodes(t).includes("MORE_SNOW_BEFORE_7AM"));
});

test("in an overnight storm a Gold + Platinum only storm pass goes out when a pass over every tier would not be back for the morning pass", () => {
  const p = plan({ now: EVENING, ...both((town) => twentyOvernight({ town })) });
  const t = p.towns.petawawa;
  const storm = passOf(t, "storm");
  assert.deepEqual(storm.tiers, ["platinum", "gold"]);
  assert.match(storm.label, /storm pass, Gold \+ Platinum only/);
  assert.ok(storm.units.every((u) => u.routes.length === 1 && u.routes[0].set === "gold_platinum"));
  assert.match(storm.reason, /a pass over every tier would not be back in time for the morning pass/);
  const night = passOf(t, "night");
  assert.ok(storm.finishAt <= night.rollAt, "the storm pass is back before the night pass rolls");
  assert.equal(night.deadlineAt, at("2027-01-13", "07:00"));
  assert.equal(night.late, false);
  assert.ok(!flagCodes(t).includes("DEPTH_OVER_LIMIT"));
  assert.match(flag(t, "HEAVY_EVENT").text, /1 storm pass while it snows \(1 for Gold \+ Platinum only\), 1 morning deadline pass and a full cleanup after the snow/);
  assert.match(passOf(p.towns.pembroke, "storm").label, /storm pass, Gold only/);
});

// ---------------------------------------------------------------------------
// Review findings: on-call room and routes that are not set up
// ---------------------------------------------------------------------------

test("a town with a route that is not set up takes no on-call stops", () => {
  const config = makeConfig();
  const r = config.routes.find((x) => x.id === "tr2-silver_bronze");
  assert.ok(r);
  r.totalMinutes = null;
  r.stops = { platinum: 0, gold: 0, silver: 0, bronze: 0 };
  const t = pet({ now: EVENING, config, petawawa: [overnight()] });
  assert.equal(flag(t, "ROUTES_NOT_SET").level, "critical");
  assert.equal(t.onCallCapacity, 0);
});

test("on-call stops go to the unit with the most room first and never past a unit's room", () => {
  const base = pet({ now: EVENING, petawawa: [overnight()] });
  const t = pet({ now: EVENING, petawawa: [overnight()], onCall: onCallStops(30) });
  const added = passOf(t, "main").units.map((u, i) => u.routes[0].minutes - passOf(base, "main").units[i].routes[0].minutes);
  // Room is 25 stops on TR1, 17 on TR2 and 12 on TR3, at 6 minutes a stop: TR1 fills first, TR2 takes the other 5.
  assert.deepEqual(added, [25 * 6, 5 * 6, 0]);
  assert.equal(t.onCallCapacity, 54 - 30);
  assert.ok(!flagCodes(t).includes("ON_CALL_OVER_CAPACITY"));
  const premiumStarts = (town: TownPlan) => passOf(town, "main").units.map((u) => u.routes[1].startAt);
  assert.deepEqual(premiumStarts(t), premiumStarts(base), "no Gold + Platinum leg starts later");
  assert.deepEqual(passOf(t, "night"), passOf(base, "night"));
});

test("more on-call stops than the plan has room for raise a warning with the count, and each unit is filled only to its room", () => {
  const base = pet({ now: EVENING, petawawa: [overnight()] });
  const t = pet({ now: EVENING, petawawa: [overnight()], onCall: onCallStops(55) });
  const f = flag(t, "ON_CALL_OVER_CAPACITY");
  assert.equal(f.level, "warn");
  assert.match(f.text, /55 on-call stops are booked in Petawawa, 1 more than the plan can take/);
  assert.match(f.why, /TR1 takes 25, TR2 takes 17 and TR3 takes 12/);
  const added = passOf(t, "main").units.map((u, i) => u.routes[0].minutes - passOf(base, "main").units[i].routes[0].minutes);
  assert.deepEqual(added, [25 * 6, 17 * 6, 12 * 6]);
  assert.equal(t.onCallCapacity, 0);
});

test("no on-call stop is taken when it would push a Gold + Platinum leg that has a 7 a.m. to make", () => {
  const base = pet({ now: TUESDAY_9AM, petawawa: [noonToLateEvening()] });
  const t = pet({ now: TUESDAY_9AM, petawawa: [noonToLateEvening()], onCall: onCallStops(1) });
  assert.equal(base.onCallCapacity, 0);
  assert.equal(t.onCallCapacity, 0);
  assert.deepEqual(t.passes, base.passes, "every pass, the return legs too, is where it was");
  assert.match(flag(t, "ON_CALL_OVER_CAPACITY").text, /1 on-call stop is booked in Petawawa, 1 more than the plan can take/);
});

// ---------------------------------------------------------------------------
// Pinned roll times: a pass that has started stays where it started
// ---------------------------------------------------------------------------

test("re-planning each hour with the first plan's roll times pinned keeps the night pass where it was and raises no late flag", () => {
  const first = pet({ now: EVENING, petawawa: [tenOvernight()] });
  const night = passOf(first, "night");
  assert.equal(night.rollAt, at("2027-01-13", "03:00"));
  assert.equal(night.late, false);
  const pinnedRolls = rollsOf(first);
  for (const clock of ["03:30", "04:30", "05:30"]) {
    const now = at("2027-01-13", clock);
    const again = buildPlan({ ...makeInput({ now, petawawa: [tenOvernight({ now })] }), pinnedRolls }).towns.petawawa;
    const same = passOf(again, "night");
    assert.deepEqual(same.units.map((u) => [u.unit, u.rollAt, u.finishAt]), night.units.map((u) => [u.unit, u.rollAt, u.finishAt]), `at ${clock} every unit keeps its roll and finish`);
    assert.equal(same.rollAt, night.rollAt);
    assert.equal(same.late, false);
    assert.ok(!flagCodes(again).includes("LATE_FOR_7AM"), `no late flag at ${clock}`);
    for (const later of again.passes.filter((x) => x.id !== same.id)) {
      assert.ok(later.rollAt >= now, `${later.id} is planned from now, not from the past`);
      for (const u of later.units) assert.ok(u.rollAt >= unitRun(same, u.unit).finishAt, `${u.unit} finishes the night pass before ${later.id}`);
    }
  }
});

test("without pinned roll times the same re-plan moves the night pass to now and calls it late", () => {
  const now = at("2027-01-13", "04:30");
  const t = pet({ now, petawawa: [tenOvernight({ now })] });
  const night = passOf(t, "night");
  assert.equal(night.rollAt, now);
  assert.equal(night.late, true);
  assert.equal(night.lateByMin, 60);
});

test("a started pass whose pinned roll already put it past 7 a.m. is still late", () => {
  const now = at("2027-01-13", "05:30");
  const first = pet({ now: EVENING, petawawa: [tenOvernight()] });
  const id = passOf(first, "night").id;
  const t = buildPlan({ ...makeInput({ now, petawawa: [tenOvernight({ now })] }), pinnedRolls: { [id]: at("2027-01-13", "04:30") } }).towns.petawawa;
  const night = passOf(t, "night");
  assert.equal(night.rollAt, at("2027-01-13", "04:30"));
  assert.equal(night.late, true);
  assert.equal(night.lateByMin, 60);
  assert.equal(flag(t, "LATE_FOR_7AM").level, "critical");
});

test("a done pass keeps its pinned roll time, and the next pass is planned from now", () => {
  const first = pet({ now: EVENING, petawawa: [tenOvernight()] });
  const night = passOf(first, "night");
  const now = at("2027-01-13", "05:30");
  const input = { ...makeInput({ now, petawawa: [tenOvernight({ now })], donePassIds: [night.id] }), pinnedRolls: rollsOf(first) };
  const t = buildPlan(input).towns.petawawa;
  const done = passOf(t, "night");
  assert.equal(done.done, true);
  assert.equal(done.rollAt, night.rollAt);
  assert.equal(done.finishAt, night.finishAt);
  assert.ok(passOf(t, "main").rollAt >= now);
});

test("a pinned roll time that is still ahead is ignored, and an empty set of pins changes nothing", () => {
  const input = makeInput({ now: EVENING, petawawa: [tenOvernight()] });
  const plain = buildPlan(input);
  const id = passOf(plain.towns.petawawa, "night").id;
  assert.deepEqual(buildPlan({ ...input, pinnedRolls: {} }), plain);
  assert.deepEqual(buildPlan({ ...input, pinnedRolls: { [id]: at("2027-01-13", "05:00") } }), plain);
});

// ---------------------------------------------------------------------------
// Everything done
// ---------------------------------------------------------------------------

test("once every pass of an event is ticked done after the snow, the town stands down and plans nothing new", () => {
  const now = at("2027-01-13", "18:00");
  const ev = makeEvent({ startAt: at("2027-01-12", "22:00"), hourlyCm: Array(6).fill(2), now });
  const open = pet({ now, petawawa: [ev] });
  assert.ok(open.passes.length > 0);
  for (const hoursLater of [0, 4, 10]) {
    const later = now + hoursLater * HOUR;
    const t = pet({ now: later, petawawa: [makeEvent({ startAt: ev.startAt, hourlyCm: Array(6).fill(2), now: later })], donePassIds: open.passes.map((p) => p.id) });
    assert.equal(t.status, "STAND_DOWN", `${hoursLater} hours later`);
    assert.deepEqual(t.passes.filter((p) => !p.done), []);
  }
});

// ---------------------------------------------------------------------------
// The last word on the mornings
// ---------------------------------------------------------------------------

test("a plan first made after the snow has ended is one pass with Gold + Platinum first, and it answers for the next 7 a.m.", () => {
  // 9 cm from 10 a.m. to 7 p.m. on Tuesday, nothing done, first seen at 4 a.m. on Wednesday.
  const now = at("2027-01-13", "04:00");
  const t = pet({ now, petawawa: [dayIntoEvening({ now })] });
  assert.deepEqual(t.passes.map((p) => p.kind), ["main"], "no priority pass and then Pass 2 over the same driveways");
  const main = passOf(t, "main");
  for (const u of main.units) {
    assert.deepEqual(u.routes.map((r) => r.set), ["gold_platinum", "silver_bronze"]);
    assert.equal(u.rollAt, now);
  }
  assert.equal(main.deadlineAt, at("2027-01-13", "07:00"));
  assert.equal(main.late, true);
  assert.equal(main.lateByMin, 30);
  assert.equal(flag(t, "LATE_FOR_7AM").level, "critical");
  assert.match(main.reason, /9 cm is down, at or over the Platinum trigger of 3 cm/);
  assert.equal(t.onCallCapacity, 0);
});

test("a plan first made an hour after the snow ended still has Gold + Platinum clear by 7 a.m., with a ridge return after the city", () => {
  const now = at("2027-01-12", "20:00");
  const t = pet({ now, petawawa: [dayIntoEvening({ now })] });
  assert.deepEqual(t.passes.map((p) => p.kind), ["main", "ridge_return"]);
  const main = passOf(t, "main");
  assert.equal(main.deadlineAt, at("2027-01-13", "07:00"));
  assert.equal(main.late, false);
  assert.ok(main.units.every((u) => u.routes[0].set === "gold_platinum" && u.routes[0].startAt === now));
  assert.ok(!flagCodes(t).includes("LATE_FOR_7AM"));
  const city = t.ridge.cityPlowExpectedAt;
  assert.ok(city !== null && passOf(t, "ridge_return").rollAt >= city);
});

test("a town left waiting through two mornings by a breakdown has both of them flagged by name", () => {
  // 9 cm from midnight to 9 a.m. with every Petawawa tractor down: TR5M does Petawawa first and reaches Pembroke a day late.
  const ev = (town: TownId) => makeEvent({ town, startAt: at("2027-01-12", "00:00"), hourlyCm: Array(9).fill(1) });
  const t = plan({ now: at("2027-01-11", "18:00"), ...both(ev), down: ["TR1", "TR2", "TR3"] }).towns.pembroke;
  const first = t.passes[0];
  assert.ok(first.finishAt > at("2027-01-13", "07:00"), "Gold is not reached until after the second morning");
  assert.equal(first.late, true);
  const late = t.flags.filter((f) => f.code === "LATE_FOR_7AM" && f.level === "critical").map((f) => f.text).join(" | ");
  assert.match(late, /Gold will not be clear by Tue Jan 12, 7:00 a\.m\./);
  assert.match(late, /Gold will not be clear by Wed Jan 13, 7:00 a\.m\./);
});

test("a morning the plan can make is not flagged by the last check", () => {
  for (const make of [() => makeInput({ now: EVENING, petawawa: [overnight()] }), () => makeInput({ now: EARLY, petawawa: [daytime()] })]) {
    assert.ok(!flagCodes(buildPlan(make()).towns.petawawa).includes("LATE_FOR_7AM"));
  }
});
