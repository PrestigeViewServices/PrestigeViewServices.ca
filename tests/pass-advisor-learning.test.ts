import { test } from "node:test";
import assert from "node:assert/strict";
import type { ActualLog, Config, EventReview, PassKind, Plan, PlannedPass, RouteConfig, SnowEvent, TownId, TownPlan } from "../lib/pass-advisor/types";
import { DEFAULT_CONFIG, cloneConfig } from "../lib/pass-advisor/defaults";
import { atLocal } from "../lib/pass-advisor/time";
import { learnedMinPerDriveway, reviewEvent, scorecard, shadowDifferences, shadowState } from "../lib/pass-advisor/learning";

// ---------------------------------------------------------------------------
// A compact, made-up plan and log. Every number and name here is invented.
// ---------------------------------------------------------------------------

const TZ = "America/Toronto";
/** A local wall-clock time on the made-up event morning, Wed 2027-01-13. */
const wed = (clock: string): number => atLocal("2027-01-13", clock, TZ);

function makeConfig(): Config {
  const c = cloneConfig(DEFAULT_CONFIG);
  c.timezone = TZ;
  c.rules.routeSpeedKph = 25;
  c.rules.shadowEvents = 3;
  c.towns.petawawa.travelFromYardMin = 0;
  c.towns.pembroke.travelFromYardMin = 25;
  return c;
}

function makeEvent(town: TownId, planCm: number): SnowEvent {
  return {
    id: `${town}:test`, town, startAt: wed("00:00") - 3 * 3_600_000, endAt: wed("04:00"), durationHours: 7, ongoing: false,
    totalCm: { low: planCm - 2, likely: planCm, high: planCm + 3 }, planCm, planBasis: "Made up for the test.",
    fallenCm: 0, toGoCm: planCm, peakRateCmH: 2, peakAt: null, snowType: "dry", slr: 15, meanTempC: -9,
    wind: { maxWindKph: 20, maxGustKph: 30, drift: "none", windDropsAt: null },
    ice: { freezingRainMm: 0, icePelletsMm: 0, freezingRainStartAt: null, freezingRainEndAt: null, rainOnSnowMm: 0, changeover: false },
    temp: { trend: "steady", minC: -12, maxC: -6, flashFreezeAt: null, refreezeAt: null },
    followUp: { likely: false, chancePct: 0, startAt: null, gapHours: null, cm: null },
    sources: [], disagree: false, spreadCm: 0, confidence: { score: 70, level: "medium", reasons: [] }, measured: null, hourly: [],
  };
}

function makePass(town: TownId, seq: number, kind: PassKind, rollAt: number, finishAt: number, units: string[], deadlineAt: number | null = null): PlannedPass {
  return {
    id: `${town}:test:${kind}:${seq}`, town, eventId: `${town}:test`, seq, kind, label: `Pass ${seq}`, reason: "Made up for the test.",
    tiers: ["gold"], reportAt: rollAt - 30 * 60_000, rollAt, finishAt, deadlineAt, late: false, lateByMin: 0, depthAtRollCm: 8, snowStillFalling: false, done: false,
    units: units.map((unit) => ({ unit, slot: unit, town, rollAt, finishAt, minutes: (finishAt - rollAt) / 60_000, routes: [] })),
  };
}

function makeTown(town: TownId, event: SnowEvent | null, passes: PlannedPass[]): TownPlan {
  return {
    town, status: passes.length > 0 ? "GO" : "STAND_DOWN", phase: passes.length > 0 ? "imminent" : "clear", headline: "", statusReason: "",
    event, laterEvents: [], tiers: [], passes,
    salt: { recommended: false, causes: [], applyAt: null, customers: 0, reason: "", slushClearBy: null },
    ridge: { cityPlowExpectedAt: null, returnPass: false, note: "" },
    walkways: [], onCallCapacity: 0, flags: [], confidence: { score: 70, level: "medium", reasons: [] },
  };
}

function makePlan(petawawa: TownPlan, pembroke: TownPlan): Plan {
  const sig = (t: TownPlan) => ({ status: t.status, passCount: t.passes.length, firstRollAt: t.passes.length > 0 ? Math.min(...t.passes.map((p) => p.rollAt)) : null, planCm: t.event?.planCm ?? 0 });
  return {
    generatedAt: wed("00:00") - 6 * 3_600_000, down: [], breakdown: false, towns: { petawawa, pembroke },
    crew: { shifts: [], secondCrew: { needed: false, reason: "" } },
    money: {
      complete: true, missing: [], operatorHours: 0, operatorCostCents: 0, fuelCostCents: 0, walkwayCostCents: 0, saltCostCents: 0, totalCostCents: 0,
      contractDriveways: 0, costPerContractDrivewayCents: 0,
      onCall: { openBookingAt: null, capacity: 0, booked: 0, bookedRevenueCents: { low: 0, high: 0 }, potentialRevenueCents: { low: 0, high: 0 }, advice: "" },
      saltRevenueCents: 0, netCents: 0, paysForItself: true, verdict: "",
    },
    assumptions: [],
    signature: { towns: { petawawa: sig(petawawa), pembroke: sig(pembroke) }, breakdown: false },
  };
}

/** Petawawa: 9 cm planned, a night pass at 2:35 a.m. due by 7:00 a.m. and a main pass at 6:30 a.m. Pembroke: nothing. */
function nightPlan(): Plan {
  return makePlan(
    makeTown("petawawa", makeEvent("petawawa", 9), [
      makePass("petawawa", 1, "night", wed("02:35"), wed("06:25"), ["TR1", "TR2"], wed("07:00")),
      makePass("petawawa", 2, "main", wed("06:30"), wed("09:40"), ["TR1", "TR2"]),
    ]),
    makeTown("pembroke", null, []),
  );
}

/** A log that matches `nightPlan` on every point. */
function matchingLog(over: Partial<ActualLog> = {}): ActualLog {
  return {
    measuredCm: { petawawa: 9, pembroke: null },
    passes: [
      { town: "petawawa", kind: "night", rollAt: wed("02:35"), finishAt: wed("06:20"), units: ["TR1", "TR2"] },
      { town: "petawawa", kind: "main", rollAt: wed("06:30"), finishAt: wed("09:50"), units: ["TR2", "TR1"] },
    ],
    routeMinutes: {}, goldPlatinumClearAt: { petawawa: wed("06:50"), pembroke: null },
    missedStops: 0, complaints: 0, damage: 0, saltApplications: 0, onCallRevenueCents: 0, saltRevenueCents: 0,
    ...over,
  };
}

function makeRoute(over: Partial<RouteConfig> = {}): RouteConfig {
  return {
    id: "tr1-gold_platinum", name: "TR1 Gold + Platinum", slot: "TR1", town: "petawawa", set: "gold_platinum", breakdown: false,
    stops: { platinum: 8, gold: 40, silver: 0, bronze: 0 }, km: 10, minPerDriveway: null, totalMinutes: null,
    ...over,
  };
}

// ---------------------------------------------------------------------------
// shadowDifferences
// ---------------------------------------------------------------------------

test("a log that matches the plan gives no differences", () => {
  assert.deepEqual(shadowDifferences(nightPlan(), matchingLog(), makeConfig()), []);
});

test("a different number of passes is reported by town", () => {
  const log = matchingLog();
  log.passes.push({ town: "petawawa", kind: "cleanup", rollAt: wed("13:00"), finishAt: wed("15:00"), units: ["TR1", "TR2"] });
  assert.deepEqual(shadowDifferences(nightPlan(), log, makeConfig()), ["Petawawa: Scout planned 2 passes, the crew ran 3."]);
});

test("a first roll that happened later is reported with both times and the minutes", () => {
  const log = matchingLog();
  log.passes[0].rollAt = wed("02:50");
  assert.deepEqual(shadowDifferences(nightPlan(), log, makeConfig()), [
    "Petawawa: first roll was planned for Wed 2:35 a.m. and happened at Wed 2:50 a.m., 15 minutes later.",
  ]);
});

test("a first roll that happened earlier says earlier", () => {
  const log = matchingLog();
  log.passes[0].rollAt = wed("02:34");
  assert.deepEqual(shadowDifferences(nightPlan(), log, makeConfig()), [
    "Petawawa: first roll was planned for Wed 2:35 a.m. and happened at Wed 2:34 a.m., 1 minute earlier.",
  ]);
});

test("different units are reported", () => {
  const log = matchingLog();
  log.passes[0].units = ["TR1"];
  log.passes[1].units = ["TR1"];
  assert.deepEqual(shadowDifferences(nightPlan(), log, makeConfig()), ["Petawawa: Scout planned TR1, TR2, the crew used TR1."]);
});

test("measured snow under the plan number is reported with the gap", () => {
  const diffs = shadowDifferences(nightPlan(), matchingLog({ measuredCm: { petawawa: 7.5, pembroke: null } }), makeConfig());
  assert.deepEqual(diffs, ["Petawawa: Scout planned for 9 cm, 7.5 cm was measured (1.5 cm less)."]);
});

test("measured snow over the plan number says more", () => {
  const diffs = shadowDifferences(nightPlan(), matchingLog({ measuredCm: { petawawa: 11, pembroke: null } }), makeConfig());
  assert.deepEqual(diffs, ["Petawawa: Scout planned for 9 cm, 11 cm was measured (2 cm more)."]);
});

test("snow measured in a town with no planned event is reported", () => {
  const diffs = shadowDifferences(nightPlan(), matchingLog({ measuredCm: { petawawa: 9, pembroke: 4 } }), makeConfig());
  assert.deepEqual(diffs, ["Pembroke: Scout planned for no snow event, 4 cm was measured."]);
});

test("a pass the crew ran in a town Scout stood down is reported", () => {
  const log = matchingLog();
  log.passes.push({ town: "pembroke", kind: "other", rollAt: wed("08:00"), finishAt: wed("10:00"), units: ["TR3"] });
  assert.deepEqual(shadowDifferences(nightPlan(), log, makeConfig()), [
    "Pembroke: Scout planned 0 passes, the crew ran 1.",
    "Pembroke: Scout planned no units, the crew used TR3.",
  ]);
});

test("difference lines carry no em dash or en dash", () => {
  const log = matchingLog({ measuredCm: { petawawa: 7.5, pembroke: 4 } });
  log.passes = [{ town: "petawawa", kind: "night", rollAt: wed("03:10"), finishAt: wed("06:55"), units: ["TR1"] }];
  const diffs = shadowDifferences(nightPlan(), log, makeConfig());
  assert.ok(diffs.length >= 4);
  for (const line of diffs) assert.doesNotMatch(line, /[‒-―−]/);
});

// ---------------------------------------------------------------------------
// reviewEvent
// ---------------------------------------------------------------------------

const review = (actual: ActualLog, plan: Plan = nightPlan(), costCents = 92000): EventReview =>
  reviewEvent({ eventId: "petawawa:test", plan, actual, config: makeConfig(), costCents });

test("the review keeps the event id and the cost it was given", () => {
  const r = review(matchingLog());
  assert.equal(r.eventId, "petawawa:test");
  assert.equal(r.costCents, 92000);
});

test("forecast is the plan number per town, and null where no event was planned", () => {
  assert.deepEqual(review(matchingLog()).forecastCm, { petawawa: 9, pembroke: null });
});

test("forecast error is forecast minus measured", () => {
  const r = review(matchingLog({ measuredCm: { petawawa: 7.5, pembroke: null } }));
  assert.deepEqual(r.measuredCm, { petawawa: 7.5, pembroke: null });
  assert.deepEqual(r.forecastErrorCm, { petawawa: 1.5, pembroke: null });
});

test("forecast error is negative when more fell than forecast", () => {
  assert.equal(review(matchingLog({ measuredCm: { petawawa: 11.2, pembroke: null } })).forecastErrorCm.petawawa, -2.2);
});

test("forecast error is null when nothing was measured", () => {
  assert.equal(review(matchingLog({ measuredCm: { petawawa: null, pembroke: null } })).forecastErrorCm.petawawa, null);
});

test("Gold and Platinum clear before the morning deadline counts as made", () => {
  assert.deepEqual(review(matchingLog()).goldPlatinumBy7, { petawawa: true, pembroke: null });
});

test("Gold and Platinum clear exactly at the deadline counts as made", () => {
  assert.equal(review(matchingLog({ goldPlatinumClearAt: { petawawa: wed("07:00"), pembroke: null } })).goldPlatinumBy7.petawawa, true);
});

test("Gold and Platinum clear after the deadline counts as missed", () => {
  assert.equal(review(matchingLog({ goldPlatinumClearAt: { petawawa: wed("07:10"), pembroke: null } })).goldPlatinumBy7.petawawa, false);
});

test("no clear time logged means the deadline result is unknown", () => {
  assert.equal(review(matchingLog({ goldPlatinumClearAt: { petawawa: null, pembroke: null } })).goldPlatinumBy7.petawawa, null);
});

test("a plan with no morning deadline gives no deadline result", () => {
  const plan = makePlan(makeTown("petawawa", makeEvent("petawawa", 9), [makePass("petawawa", 1, "main", wed("09:00"), wed("12:00"), ["TR1"])]), makeTown("pembroke", null, []));
  const log = matchingLog({ passes: [{ town: "petawawa", kind: "main", rollAt: wed("09:00"), finishAt: wed("12:00"), units: ["TR1"] }] });
  assert.equal(review(log, plan).goldPlatinumBy7.petawawa, null);
});

test("revenue is on-call plus salt from the log", () => {
  assert.equal(review(matchingLog({ onCallRevenueCents: 12000, saltRevenueCents: 47500 })).revenueCents, 59500);
});

test("the review carries the same differences as shadowDifferences", () => {
  const log = matchingLog({ measuredCm: { petawawa: 7.5, pembroke: null } });
  assert.deepEqual(review(log).differences, shadowDifferences(nightPlan(), log, makeConfig()));
  assert.equal(review(log).differences.length, 1);
});

// ---------------------------------------------------------------------------
// scorecard
// ---------------------------------------------------------------------------

const reviewOf = (over: Partial<EventReview>): EventReview => ({
  eventId: "test", forecastCm: { petawawa: null, pembroke: null }, measuredCm: { petawawa: null, pembroke: null },
  forecastErrorCm: { petawawa: null, pembroke: null }, goldPlatinumBy7: { petawawa: null, pembroke: null },
  differences: [], costCents: 0, revenueCents: 0, ...over,
});

test("a scorecard with no data has no events, nulls for every average and zero counts", () => {
  assert.deepEqual(scorecard([], []), {
    events: 0, clearBy7Pct: null, forecastMaeCm: null, avgCostCents: null, avgRevenueCents: null, missedStops: 0, complaints: 0, damage: 0,
  });
});

test("events with no deadline and no measurement leave those two numbers null", () => {
  const card = scorecard([reviewOf({ costCents: 50000, revenueCents: 10000 })], []);
  assert.equal(card.events, 1);
  assert.equal(card.clearBy7Pct, null);
  assert.equal(card.forecastMaeCm, null);
  assert.equal(card.avgCostCents, 50000);
  assert.equal(card.avgRevenueCents, 10000);
});

test("clear-by percentage counts each town that had a deadline", () => {
  const card = scorecard([
    reviewOf({ goldPlatinumBy7: { petawawa: true, pembroke: null } }),
    reviewOf({ goldPlatinumBy7: { petawawa: false, pembroke: true } }),
  ], []);
  assert.equal(card.clearBy7Pct, 67);
});

test("clear-by percentage is 100 when every deadline was made and 0 when none was", () => {
  assert.equal(scorecard([reviewOf({ goldPlatinumBy7: { petawawa: true, pembroke: true } })], []).clearBy7Pct, 100);
  assert.equal(scorecard([reviewOf({ goldPlatinumBy7: { petawawa: false, pembroke: null } })], []).clearBy7Pct, 0);
});

test("forecast error is the mean of the absolute errors, to one decimal", () => {
  const card = scorecard([
    reviewOf({ forecastErrorCm: { petawawa: 1.5, pembroke: null } }),
    reviewOf({ forecastErrorCm: { petawawa: -0.5, pembroke: 2 } }),
  ], []);
  assert.equal(card.forecastMaeCm, 1.3);
});

test("average cost and revenue are rounded to whole cents", () => {
  const card = scorecard([reviewOf({ costCents: 90000, revenueCents: 10000 }), reviewOf({ costCents: 100001, revenueCents: 20001 })], []);
  assert.equal(card.avgCostCents, 95001);
  assert.equal(card.avgRevenueCents, 15001);
});

test("missed stops, complaints and damage are added up across the logs", () => {
  const card = scorecard([], [matchingLog({ missedStops: 2, complaints: 1, damage: 0 }), matchingLog({ missedStops: 1, complaints: 0, damage: 1 })]);
  assert.equal(card.missedStops, 3);
  assert.equal(card.complaints, 1);
  assert.equal(card.damage, 1);
});

// ---------------------------------------------------------------------------
// learnedMinPerDriveway
// ---------------------------------------------------------------------------

test("learned pace is the median time, less road travel, divided by the driveways", () => {
  // Median of 168, 170, 172, 180 is 171. 10 km at 25 km/h is 24 minutes. (171 - 24) / 48 = 3.06.
  const got = learnedMinPerDriveway(makeRoute(), [170, 180, 172, 168], makeConfig());
  assert.equal(got.value, 3.1);
  assert.equal(got.basis, "Median of the last 4 events: 171 minutes for 48 driveways. 24 of those minutes are road and yard travel.");
});

test("learned pace takes off the drive from the yard and back", () => {
  // Pembroke: 25 minutes each way is 50, plus 5 km at 25 km/h is 12. (200 - 62) / 46 = 3.
  const route = makeRoute({ town: "pembroke", km: 5, stops: { platinum: 0, gold: 46, silver: 0, bronze: 0 } });
  const got = learnedMinPerDriveway(route, [200, 210, 190], makeConfig());
  assert.equal(got.value, 3);
  assert.equal(got.basis, "Median of the last 3 events: 200 minutes for 46 driveways. 62 of those minutes are road and yard travel.");
});

test("learned pace follows the route speed in the settings", () => {
  const config = makeConfig();
  config.rules.routeSpeedKph = 50; // 10 km is now 12 minutes: (171 - 12) / 48 = 3.31
  assert.equal(learnedMinPerDriveway(makeRoute(), [170, 180, 172, 168], config).value, 3.3);
});

test("only the last five real times count", () => {
  const route = makeRoute({ km: 0, stops: { platinum: 0, gold: 50, silver: 0, bronze: 0 } });
  const got = learnedMinPerDriveway(route, [999, 100, 100, 100, 100, 100], makeConfig());
  assert.equal(got.value, 2);
  assert.equal(got.basis, "Median of the last 5 events: 100 minutes for 50 driveways.");
});

test("a route with no driveways gets no suggestion", () => {
  const got = learnedMinPerDriveway(makeRoute({ stops: { platinum: 0, gold: 0, silver: 0, bronze: 0 } }), [170, 180], makeConfig());
  assert.equal(got.value, null);
  assert.equal(got.basis, "This route has no driveways yet, so there is nothing to divide the time by.");
});

test("no logged times gets no suggestion", () => {
  const got = learnedMinPerDriveway(makeRoute(), [], makeConfig());
  assert.equal(got.value, null);
  assert.equal(got.basis, "Needs at least 2 real route times: none logged yet.");
});

test("one logged time is not enough for a suggestion", () => {
  const got = learnedMinPerDriveway(makeRoute(), [170], makeConfig());
  assert.equal(got.value, null);
  assert.equal(got.basis, "Needs at least 2 real route times: only 1 logged so far.");
});

test("zero, negative and broken times are not counted as real", () => {
  const got = learnedMinPerDriveway(makeRoute(), [0, -5, Number.NaN, 170], makeConfig());
  assert.equal(got.value, null);
  assert.equal(got.basis, "Needs at least 2 real route times: only 1 logged so far.");
});

test("a pace that works out too fast to be real is held at the floor and says so", () => {
  const got = learnedMinPerDriveway(makeRoute({ km: 0 }), [10, 10], makeConfig());
  assert.equal(got.value, 0.5);
  assert.match(got.basis, /held at 0\.5\. Check the logged times\.$/);
});

test("a pace that works out too slow to be real is held at the ceiling and says so", () => {
  const got = learnedMinPerDriveway(makeRoute({ km: 0, stops: { platinum: 0, gold: 10, silver: 0, bronze: 0 } }), [2000, 2000], makeConfig());
  assert.equal(got.value, 30);
  assert.match(got.basis, /held at 30\. Check the logged times\.$/);
});

test("learning a pace changes neither the route nor the settings", () => {
  const route = makeRoute();
  const config = makeConfig();
  const history = [170, 180, 172, 168];
  const before = JSON.stringify({ route, config, history });
  learnedMinPerDriveway(route, history, config);
  assert.equal(JSON.stringify({ route, config, history }), before);
});

test("the same history gives the same suggestion every time", () => {
  assert.deepEqual(learnedMinPerDriveway(makeRoute(), [170, 180, 172, 168], makeConfig()), learnedMinPerDriveway(makeRoute(), [170, 180, 172, 168], makeConfig()));
});

// ---------------------------------------------------------------------------
// shadowState
// ---------------------------------------------------------------------------

test("a new season starts in shadow mode with every shadow event still to go", () => {
  assert.deepEqual(shadowState(0, makeConfig()), { shadow: true, remaining: 3 });
});

test("shadow mode counts down as events close", () => {
  assert.deepEqual(shadowState(2, makeConfig()), { shadow: true, remaining: 1 });
});

test("shadow mode ends once enough events are closed", () => {
  assert.deepEqual(shadowState(3, makeConfig()), { shadow: false, remaining: 0 });
  assert.deepEqual(shadowState(10, makeConfig()), { shadow: false, remaining: 0 });
});

test("the number of shadow events comes from the settings", () => {
  const config = makeConfig();
  config.rules.shadowEvents = 0;
  assert.deepEqual(shadowState(0, config), { shadow: false, remaining: 0 });
  config.rules.shadowEvents = 5;
  assert.deepEqual(shadowState(1, config), { shadow: true, remaining: 4 });
});

test("a broken count of closed events is treated as none closed", () => {
  assert.deepEqual(shadowState(-2, makeConfig()), { shadow: true, remaining: 3 });
  assert.deepEqual(shadowState(Number.NaN, makeConfig()), { shadow: true, remaining: 3 });
});
