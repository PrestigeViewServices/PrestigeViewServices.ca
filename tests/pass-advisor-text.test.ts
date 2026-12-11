import { test } from "node:test";
import assert from "node:assert/strict";
import type { Config, Flag, Money, PassKind, Plan, PlannedPass, RouteSet, SnowEvent, Tier, TierCall, TownId, TownOutlook, TownPlan, UnitRun, WalkwayRun } from "../lib/pass-advisor/types";
import { DEFAULT_CONFIG, cloneConfig } from "../lib/pass-advisor/defaults";
import { HOUR, atLocal } from "../lib/pass-advisor/time";
import type { DispatchOpts } from "../lib/pass-advisor/text";
import { aiFacts, checkAiText, customerDrafts, dispatchSections, dispatchText, explainPlan, explainSentences, noDashes, safetyNotes, sectionsWithoutMoney, textWithoutSaltList, withoutSaltAddresses } from "../lib/pass-advisor/text";
import { buildPlan } from "../lib/pass-advisor/engine";
import { at as fixtureAt, makeConfig as fixtureConfig, makeEvent as fixtureEvent, makeInput } from "./fixtures/pass-advisor-config";

// ---------------------------------------------------------------------------
// A compact, made-up plan builder. Every number, route and name here is invented for the tests.
// ---------------------------------------------------------------------------

const TZ = "America/Toronto";
/** A local wall-clock time in the test week: Tuesday is 2027-01-12. */
const at = (day: "tue" | "wed" | "thu", clock: string): number =>
  atLocal(day === "tue" ? "2027-01-12" : day === "wed" ? "2027-01-13" : "2027-01-14", clock, TZ);
const NOW = at("tue", "18:00");

type Scenario = { plan: Plan; outlooks: Record<TownId, TownOutlook>; config: Config };

function makeConfig(): Config {
  const c = cloneConfig(DEFAULT_CONFIG);
  c.tiers.platinum.confirmed = true;
  return c;
}

function makeEvent(town: TownId, over: Partial<SnowEvent> = {}): SnowEvent {
  const startAt = over.startAt ?? at("tue", "21:00");
  const endAt = over.endAt ?? at("wed", "04:00");
  return {
    id: `${town}:2027-01-12T21`, town, startAt, endAt, durationHours: (endAt - startAt) / HOUR, ongoing: false,
    totalCm: { low: 7, likely: 9, high: 12 }, planCm: 9, planBasis: "The likely total from two sources that agree.",
    fallenCm: 0, toGoCm: 9, peakRateCmH: 2, peakAt: at("wed", "01:00"), snowType: "dry", slr: 15, meanTempC: -9,
    wind: { maxWindKph: 25, maxGustKph: 45, drift: "possible", windDropsAt: at("wed", "06:00") },
    ice: { freezingRainMm: 0, icePelletsMm: 0, freezingRainStartAt: null, freezingRainEndAt: null, rainOnSnowMm: 0, changeover: false },
    temp: { trend: "falling", minC: -16, maxC: -6, flashFreezeAt: null, refreezeAt: null },
    followUp: { likely: false, chancePct: 10, startAt: null, gapHours: null, cm: null },
    sources: [
      { source: "test-a", label: "Test Model A", primary: true, totalCm: 9 },
      { source: "test-b", label: "Test Model B", primary: false, totalCm: 8 },
    ],
    disagree: false, spreadCm: 1, confidence: { score: 72, level: "medium", reasons: ["Two sources within 1 cm of each other."] },
    measured: null, hourly: [],
    ...over,
  };
}

function makeOutlook(town: TownId, events: SnowEvent[], over: Partial<TownOutlook> = {}): TownOutlook {
  return {
    town, events, alerts: [],
    sourcesUsed: [
      { source: "test-a", label: "Test Model A", primary: true, fetchedAt: NOW - 40 * 60_000, ageMinutes: 40 },
      { source: "test-b", label: "Test Model B", primary: false, fetchedAt: NOW - 55 * 60_000, ageMinutes: 55 },
    ],
    missingSecondOpinion: false,
    windows: [
      { label: "next24", snowCm: events.length > 0 ? { low: 7, likely: 9, high: 12 } : { low: 0, likely: 1, high: 2 }, rainMm: 0, freezingRainMm: 0, minC: -16, maxC: -6, maxGustKph: 45 },
      { label: "next48", snowCm: { low: 0, likely: 0, high: 0 }, rainMm: 0, freezingRainMm: 0, minC: -21, maxC: -11, maxGustKph: 30 },
    ],
    standaloneIce: null,
    ...over,
  };
}

function run(unit: string, town: TownId, legs: [name: string, set: RouteSet, start: number, finish: number, stops: number][], slot = unit): UnitRun {
  const routes = legs.map(([name, set, startAt, finishAt, stops]) => ({ routeId: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), name, set, startAt, finishAt, minutes: (finishAt - startAt) / 60_000, stops }));
  const rollAt = Math.min(...routes.map((r) => r.startAt));
  const finishAt = Math.max(...routes.map((r) => r.finishAt));
  return { unit, slot, town, rollAt, finishAt, minutes: routes.reduce((sum, r) => sum + r.minutes, 0), routes };
}

function makePass(town: TownId, seq: number, kind: PassKind, label: string, tiers: Tier[], units: UnitRun[], over: Partial<PlannedPass> = {}): PlannedPass {
  const rollAt = Math.min(...units.map((u) => u.rollAt));
  return {
    id: `${town}:2027-01-12T21:${kind}:${seq}`, town, eventId: `${town}:2027-01-12T21`, seq, kind, label,
    reason: "9 cm by the end of the snow, over the 5 cm Gold trigger.", tiers,
    reportAt: rollAt - 30 * 60_000, rollAt, finishAt: Math.max(...units.map((u) => u.finishAt)),
    deadlineAt: null, late: false, lateByMin: 0, depthAtRollCm: 9, snowStillFalling: false, done: false, units,
    ...over,
  };
}

const tierCall = (tier: Tier, serviced: boolean, passes: number, triggerCm: number, over: Partial<TierCall> = {}): TierCall => ({
  tier, serviced, passes, triggerCm, reason: `9 cm likely against a ${triggerCm} cm trigger.`, highCrossesOnly: false, ...over,
});

function makeTown(town: TownId, over: Partial<TownPlan> = {}): TownPlan {
  return {
    town, status: "STAND_DOWN", phase: "clear", headline: "STAND DOWN: 1 cm likely, Gold trigger is 5 cm.",
    statusReason: "1 cm is likely in the next 48 hours, under every trigger.",
    event: null, laterEvents: [], tiers: [], passes: [],
    salt: { recommended: false, causes: [], applyAt: null, customers: 0, reason: "No freezing rain, rain on snow or refreeze in the forecast.", slushClearBy: null },
    ridge: { cityPlowExpectedAt: null, returnPass: false, note: "" },
    walkways: [], onCallCapacity: 0, flags: [],
    confidence: { score: 80, level: "high", reasons: ["Both sources show almost no snow."] },
    ...over,
  };
}

const walkway = (town: TownId, over: Partial<WalkwayRun> = {}): WalkwayRun => ({
  routeId: `walk-${town}`, name: `${town === "petawawa" ? "Petawawa" : "Pembroke"} walkways`, town, serviced: true,
  reportAt: at("wed", "02:35"), startAt: at("wed", "03:05"), finishAt: at("wed", "06:15"), minutes: 190, stops: 22,
  reason: "9 cm is over the 5 cm walkway trigger. The crew starts 30 minutes after the tractors roll.", ...over,
});

function makeMoney(over: Partial<Money> = {}): Money {
  return {
    complete: false, missing: ["TR1 has no fuel cost per hour"], operatorHours: 21.5, operatorCostCents: 64500, fuelCostCents: 18000,
    walkwayCostCents: 9500, saltCostCents: 0, totalCostCents: 92000, contractDriveways: 184, costPerContractDrivewayCents: 500,
    onCall: {
      openBookingAt: at("tue", "21:00"), capacity: 6, booked: 2, bookedRevenueCents: { low: 6000, high: 10000 },
      potentialRevenueCents: { low: 18000, high: 30000 },
      advice: "Open on-call booking now. 6 more stops fit on Pass 2 without making Gold or Platinum late.",
    },
    saltRevenueCents: 0, netCents: -86000, paysForItself: false,
    verdict: "This event costs about $920 and brings in $60 from on-call and salt: it does not pay for itself. Contract revenue covers it at $5 per driveway.",
    ...over,
  };
}

function makePlan(towns: Record<TownId, TownPlan>, over: Partial<Plan> = {}): Plan {
  const first = (t: TownPlan) => { const open = t.passes.filter((p) => !p.done); return open.length > 0 ? Math.min(...open.map((p) => p.rollAt)) : null; };
  return {
    generatedAt: NOW, down: [], breakdown: false, towns,
    crew: { shifts: [], secondCrew: { needed: false, reason: "No second event inside 48 hours." } },
    money: makeMoney(), assumptions: [],
    signature: {
      towns: {
        petawawa: { status: towns.petawawa.status, passCount: towns.petawawa.passes.length, firstRollAt: first(towns.petawawa), planCm: towns.petawawa.event?.planCm ?? 0 },
        pembroke: { status: towns.pembroke.status, passCount: towns.pembroke.passes.length, firstRollAt: first(towns.pembroke), planCm: towns.pembroke.event?.planCm ?? 0 },
      },
      breakdown: over.breakdown ?? false,
    },
    ...over,
  };
}

/** Scenario A: an ordinary overnight snowfall. Petawawa is GO with a night pass and a main pass, Pembroke stands down. */
function normalNight(): Scenario {
  const config = makeConfig();
  const event = makeEvent("petawawa");
  const night = makePass("petawawa", 1, "night", "Pass 1: Gold + Platinum night pass", ["platinum", "gold"], [
    run("TR1", "petawawa", [["TR1 Gold + Platinum", "gold_platinum", at("wed", "02:35"), at("wed", "06:25"), 48]]),
    run("TR2", "petawawa", [["TR2 Gold + Platinum", "gold_platinum", at("wed", "02:50"), at("wed", "06:20"), 44]]),
  ], { deadlineAt: at("wed", "07:00"), depthAtRollCm: 8, snowStillFalling: true, reason: "9 cm by 4:00 a.m. is over the 3 cm Platinum trigger. Rolling at 2:35 a.m. clears Gold and Platinum by 7:00 a.m. with a 30 minute buffer." });
  const main = makePass("petawawa", 2, "main", "Pass 2: Silver + Bronze, then Gold + Platinum", ["platinum", "gold", "silver", "bronze"], [
    run("TR1", "petawawa", [["TR1 Silver + Bronze", "silver_bronze", at("wed", "06:30"), at("wed", "09:40"), 52], ["TR1 Gold + Platinum", "gold_platinum", at("wed", "12:00"), at("wed", "15:50"), 48]]),
    run("TR2", "petawawa", [["TR2 Silver + Bronze", "silver_bronze", at("wed", "06:30"), at("wed", "09:10"), 40], ["TR2 Gold + Platinum", "gold_platinum", at("wed", "12:00"), at("wed", "15:30"), 44]]),
  ], { reason: "The snow ends at 4:00 a.m. This is the return pass for Gold and Platinum, after the town plows." });
  const drift: Flag = { level: "warn", code: "DRIFT", text: "Drifting is possible in open areas.", why: "Dry snow with gusts to 45 km/h, over the 40 km/h drifting threshold.", town: "petawawa" };
  const ridgeWatch: Flag = { level: "info", code: "RIDGE_WATCH", text: "If the town has not plowed by Wed 8:00 p.m., plan a ridge return pass.", why: "The town usually finishes 8 hours after the snow ends.", town: "petawawa" };
  const petawawa = makeTown("petawawa", {
    status: "GO", phase: "imminent", headline: "GO: 9 cm likely by 4:00 a.m., Platinum trigger is 3 cm.",
    statusReason: "9 cm is likely and the snow starts in 3 hours.", event,
    tiers: [tierCall("platinum", true, 2, 3), tierCall("gold", true, 2, 5), tierCall("silver", true, 1, 5), tierCall("bronze", true, 1, 5)],
    passes: [night, main],
    ridge: { cityPlowExpectedAt: at("wed", "12:00"), returnPass: false, note: "The town usually plows by Wed 12:00 p.m. The Gold + Platinum leg of Pass 2 waits for it." },
    walkways: [walkway("petawawa")], onCallCapacity: 6, flags: [ridgeWatch, drift],
    confidence: event.confidence,
  });
  const pembroke = makeTown("pembroke", {
    tiers: [tierCall("gold", false, 0, 5, { reason: "1 cm likely against a 5 cm trigger." }), tierCall("silver", false, 0, 5), tierCall("bronze", false, 0, 5)],
    flags: [{ level: "info", code: "NO_SECOND_OPINION", text: "Only one source came in for Pembroke.", why: "The second model did not load.", town: "pembroke" }],
  });
  const plan = makePlan({ petawawa, pembroke }, {
    crew: {
      shifts: [
        { who: "TR1", town: "petawawa", reportAt: at("wed", "02:05"), endAt: at("wed", "15:50"), hours: 11.8, limitHours: 12, overLimit: false },
        { who: "TR2", town: "petawawa", reportAt: at("wed", "02:20"), endAt: at("wed", "15:30"), hours: 10.7, limitHours: 12, overLimit: false },
        { who: "shovel:walk-petawawa", town: "petawawa", reportAt: at("wed", "02:35"), endAt: at("wed", "06:15"), hours: 3.7, limitHours: 12, overLimit: false },
      ],
      secondCrew: { needed: false, reason: "No second event inside 48 hours." },
    },
    assumptions: ["TR1 has no blower depth limit for wet snow: using 15 cm."],
  });
  return { plan, config, outlooks: { petawawa: makeOutlook("petawawa", [event]), pembroke: makeOutlook("pembroke", []) } };
}

/**
 * Scenario B: everything at once. A wet storm with freezing rain, a tractor
 * down, a late night pass, a long shift, a follow-up event, salt in both
 * towns, and Pembroke on STANDBY because only the high end reaches a trigger.
 * The engine strings here carry em dashes and en dashes on purpose.
 */
function kitchenSink(): Scenario {
  const config = makeConfig();
  const event = makeEvent("petawawa", {
    startAt: at("tue", "16:00"), endAt: at("wed", "09:00"), ongoing: true, totalCm: { low: 14, likely: 18, high: 24 }, planCm: 20,
    planBasis: "Measured 6 cm at the yard — plus 14 cm still to come.", fallenCm: 6, toGoCm: 14, peakRateCmH: 3.5, snowType: "wet", slr: 8, meanTempC: -1,
    wind: { maxWindKph: 35, maxGustKph: 55, drift: "likely", windDropsAt: null },
    ice: { freezingRainMm: 1.5, icePelletsMm: 0.5, freezingRainStartAt: at("wed", "03:00"), freezingRainEndAt: at("wed", "05:00"), rainOnSnowMm: 3, changeover: true },
    temp: { trend: "falling", minC: -18, maxC: 1, flashFreezeAt: at("wed", "14:00"), refreezeAt: at("wed", "15:00") },
    followUp: { likely: true, chancePct: 70, startAt: at("thu", "05:00"), gapHours: 20, cm: 6 },
    sources: [{ source: "test-a", label: "Test Model A", primary: true, totalCm: 16 }, { source: "test-b", label: "Test Model B", primary: false, totalCm: 22 }],
    disagree: true, spreadCm: 6, confidence: { score: 35, level: "low", reasons: ["The sources are 6 cm apart – planning for the higher one."] },
    measured: { cm: 6, at: at("tue", "17:30") },
  });
  const night = makePass("petawawa", 1, "night", "Pass 1: Gold + Platinum night pass", ["platinum", "gold"], [
    run("TR1", "petawawa", [["PET-A Gold + Platinum", "gold_platinum", at("wed", "01:30"), at("wed", "07:20"), 70]], "PET-A"),
    run("TR3", "petawawa", [["PET-B Gold + Platinum", "gold_platinum", at("wed", "01:45"), at("wed", "06:50"), 62]], "PET-B"),
  ], { deadlineAt: at("wed", "07:00"), late: true, lateByMin: 20, depthAtRollCm: 12, snowStillFalling: true, reason: "20 cm planned — the 3 cm Platinum trigger was reached at 5:00 p.m." });
  const storm = makePass("petawawa", 2, "storm", "Pass 2: storm pass, all tiers", ["platinum", "gold", "silver", "bronze"], [
    run("TR1", "petawawa", [["PET-A Silver + Bronze", "silver_bronze", at("tue", "18:30"), at("tue", "22:30"), 66]], "PET-A"),
  ], { depthAtRollCm: 7, snowStillFalling: true, done: true });
  const cleanup = makePass("petawawa", 3, "cleanup", "Pass 3: full cleanup", ["platinum", "gold", "silver", "bronze"], [
    run("TR1", "petawawa", [["PET-A Silver + Bronze", "silver_bronze", at("wed", "09:00"), at("wed", "13:00"), 66], ["PET-A Gold + Platinum", "gold_platinum", at("wed", "17:00"), at("wed", "22:50"), 70]], "PET-A"),
    run("TR3", "petawawa", [["PET-B Silver + Bronze", "silver_bronze", at("wed", "09:00"), at("wed", "12:30"), 58]], "PET-B"),
  ], { depthAtRollCm: 8 });
  const petawawa = makeTown("petawawa", {
    status: "GO", phase: "happening", headline: "GO: 20 cm planned, snow until Wed 9:00 a.m. — heavy event.",
    statusReason: "6 cm is already down and 14 cm more is coming.", event, laterEvents: [makeEvent("petawawa", { startAt: at("thu", "05:00"), endAt: at("thu", "11:00"), planCm: 6, totalCm: { low: 4, likely: 6, high: 8 } })],
    tiers: [tierCall("platinum", true, 3, 3), tierCall("gold", true, 3, 5), tierCall("silver", true, 2, 5), tierCall("bronze", true, 2, 5)],
    passes: [storm, night, cleanup],
    salt: { recommended: true, causes: ["freezing_rain", "flash_freeze"], applyAt: at("wed", "05:00"), customers: 14, reason: "1.5 mm of freezing rain ends at 5:00 a.m. and a flash freeze follows at 2:00 p.m.", slushClearBy: at("wed", "14:00") },
    ridge: { cityPlowExpectedAt: at("wed", "17:00"), returnPass: true, note: "Heavy event: the town may run late – a ridge return pass is planned." },
    walkways: [walkway("petawawa", { reason: "20 cm is over the 5 cm walkway trigger. A second visit goes with the cleanup pass." })],
    onCallCapacity: 0,
    flags: [
      { level: "warn", code: "HEAVY_EVENT", text: "Heavy event: 20 cm is over the 15 cm mark.", why: "Passes run as often as the fleet can manage, then a full cleanup.", town: "petawawa" },
      { level: "critical", code: "LATE_FOR_7AM", text: "Gold and Platinum will not all be clear by 7:00 a.m. — TR1 finishes 20 minutes late.", why: "PET-A takes 350 minutes on the breakdown set. Best fix: split the route.", town: "petawawa" },
      { level: "warn", code: "FATIGUE", text: "Another event is likely 20 hours after this one ends.", why: "TR1 is already planned for 14.5 hours.", town: "petawawa" },
      { level: "warn", code: "SHIFT_OVER_LIMIT", text: "TR1 is planned for 14.5 hours, over its 12 hour limit.", why: "The breakdown set puts two slots of work on two tractors.", town: "petawawa" },
      { level: "info", code: "SALT_TOO_COLD", text: "It drops to -18 C: rock salt works poorly below -10 C.", why: "Use treated salt or grit.", town: "petawawa" },
      { level: "warn", code: "BREAKDOWN", text: "TR2 is down: TR1 covers PET-A and TR3 covers PET-B.", why: "The breakdown route set is in use.", town: "petawawa" },
    ],
    confidence: event.confidence,
  });
  const pemEvent = makeEvent("pembroke", { totalCm: { low: 3, likely: 4, high: 6 }, planCm: 4, toGoCm: 4, snowType: "average", wind: { maxWindKph: 20, maxGustKph: 30, drift: "none", windDropsAt: null } });
  const pembroke = makeTown("pembroke", {
    status: "STANDBY", phase: "imminent", headline: "STANDBY: 4 cm likely, but the high end of 6 cm reaches the 5 cm Gold trigger.",
    statusReason: "4 cm is under every trigger. The high estimate of 6 cm is not.", event: pemEvent,
    tiers: [tierCall("gold", false, 0, 5, { highCrossesOnly: true }), tierCall("silver", false, 0, 5, { highCrossesOnly: true }), tierCall("bronze", false, 0, 5, { highCrossesOnly: true })],
    salt: { recommended: true, causes: ["refreeze"], applyAt: at("wed", "14:00"), customers: 5, reason: "A refreeze is expected at 3:00 p.m. after the thaw.", slushClearBy: null },
    walkways: [walkway("pembroke", { serviced: false, reportAt: null, startAt: null, finishAt: null, minutes: null, stops: 9, reason: "4 cm is under the 5 cm walkway trigger." })],
    flags: [{ level: "warn", code: "HIGH_CROSSES_TRIGGER", text: "Gold: the high end of 6 cm crosses the 5 cm trigger, the plan number of 4 cm does not.", why: "Be ready to call Pembroke if the totals come up.", town: "pembroke" }],
    confidence: { score: 55, level: "medium", reasons: ["Close to the trigger."] },
  });
  const plan = makePlan({ petawawa, pembroke }, {
    down: ["TR2"], breakdown: true,
    crew: {
      shifts: [
        { who: "TR1", town: "petawawa", reportAt: at("tue", "18:00"), endAt: at("wed", "22:50"), hours: 14.5, limitHours: 12, overLimit: true },
        { who: "TR3", town: "petawawa", reportAt: at("wed", "01:15"), endAt: at("wed", "12:30"), hours: 9.1, limitHours: 12, overLimit: false },
        { who: "shovel:walk-petawawa", town: "petawawa", reportAt: at("wed", "02:35"), endAt: at("wed", "06:15"), hours: 3.7, limitHours: 12, overLimit: false },
      ],
      secondCrew: { needed: true, reason: "TR1 is over its shift limit and the next event starts 20 hours after this one ends — inside the 24 hour mark." },
    },
    money: makeMoney({ saltCostCents: 4750, saltRevenueCents: 47500, totalCostCents: 96750, netCents: -43250 }),
    assumptions: ["TR1 has no shift limit: using 12 hours.", "On-call stops have no minutes each: using 6 minutes."],
  });
  const alert = { town: "petawawa" as TownId, kind: "winter_storm", severity: "warning", headline: "Winter storm warning in effect – 15 to 25 cm", onsetAt: at("tue", "15:00"), expiresAt: at("wed", "10:00") };
  return {
    plan, config,
    outlooks: {
      petawawa: makeOutlook("petawawa", [event], { alerts: [alert], missingSecondOpinion: false, windows: [
        { label: "next24", snowCm: { low: 14, likely: 18, high: 24 }, rainMm: 3, freezingRainMm: 1.5, minC: -4, maxC: 1, maxGustKph: 55 },
        { label: "next48", snowCm: { low: 4, likely: 6, high: 8 }, rainMm: 0, freezingRainMm: 0, minC: -18, maxC: -8, maxGustKph: 35 },
      ] }),
      pembroke: makeOutlook("pembroke", [pemEvent], { missingSecondOpinion: true, standaloneIce: { freezingRainMm: 0.4, startAt: at("wed", "03:00"), refreezeAt: at("wed", "15:00") } }),
    },
  };
}

/** Scenario C: nothing to do anywhere. */
function allQuiet(): Scenario {
  const config = makeConfig();
  const plan = makePlan({ petawawa: makeTown("petawawa"), pembroke: makeTown("pembroke") }, { money: makeMoney({ complete: true, missing: [], operatorHours: 0, operatorCostCents: 0, fuelCostCents: 0, walkwayCostCents: 0, totalCostCents: 0, costPerContractDrivewayCents: 0, netCents: 0, paysForItself: true, verdict: "No event, no cost." }) });
  return { plan, config, outlooks: { petawawa: makeOutlook("petawawa", []), pembroke: makeOutlook("pembroke", []) } };
}

/** Scenario D: no snow anywhere, but freezing rain in Pembroke calls for salt. Both towns are on STAND DOWN for plowing. */
function iceOnly(): Scenario {
  const config = makeConfig();
  const pembroke = makeTown("pembroke", {
    headline: "STAND DOWN: no snow, but freezing rain is coming.", statusReason: "No snow is in the forecast for Pembroke.",
    salt: { recommended: true, causes: ["freezing_rain", "refreeze"], applyAt: at("wed", "05:00"), customers: 5, reason: "0.4 mm of freezing rain from 3:00 a.m., then a refreeze at 3:00 p.m.", slushClearBy: null },
    flags: [{ level: "warn", code: "SALT_CALL", text: "Salt call for Pembroke.", why: "Freezing rain without snow.", town: "pembroke" }],
  });
  const plan = makePlan({ petawawa: makeTown("petawawa"), pembroke });
  return {
    plan, config,
    outlooks: { petawawa: makeOutlook("petawawa", []), pembroke: makeOutlook("pembroke", [], { standaloneIce: { freezingRainMm: 0.4, startAt: at("wed", "03:00"), refreezeAt: at("wed", "15:00") } }) },
  };
}

/** Scenario E: a small calm daytime snowfall tomorrow. One pass after it ends, nothing at night. */
function daytime(): Scenario {
  const config = makeConfig();
  const event = makeEvent("petawawa", {
    startAt: at("wed", "09:00"), endAt: at("wed", "13:00"), totalCm: { low: 5, likely: 6, high: 8 }, planCm: 6, toGoCm: 6, peakAt: at("wed", "11:00"),
    wind: { maxWindKph: 10, maxGustKph: 20, drift: "none", windDropsAt: null },
  });
  const main = makePass("petawawa", 1, "main", "Pass 1: all tiers", ["platinum", "gold", "silver", "bronze"], [
    run("TR1", "petawawa", [["TR1 Gold + Platinum", "gold_platinum", at("wed", "13:30"), at("wed", "16:30"), 48]]),
  ], { depthAtRollCm: 6, reason: "6 cm by 1:00 p.m. is over the 5 cm Gold trigger." });
  const petawawa = makeTown("petawawa", {
    status: "GO", phase: "watch", headline: "GO: 6 cm likely by 1:00 p.m., Gold trigger is 5 cm.", statusReason: "6 cm is likely tomorrow.", event,
    tiers: [tierCall("platinum", true, 1, 3), tierCall("gold", true, 1, 5), tierCall("silver", true, 1, 5), tierCall("bronze", true, 1, 5)],
    passes: [main], confidence: event.confidence,
  });
  const plan = makePlan({ petawawa, pembroke: makeTown("pembroke") }, {
    crew: { shifts: [{ who: "TR1", town: "petawawa", reportAt: at("wed", "13:00"), endAt: at("wed", "16:30"), hours: 3.5, limitHours: 12, overLimit: false }], secondCrew: { needed: false, reason: "No second event inside 48 hours." } },
  });
  return { plan, config, outlooks: { petawawa: makeOutlook("petawawa", [event]), pembroke: makeOutlook("pembroke", []) } };
}

const SCENARIOS: [name: string, build: () => Scenario][] = [
  ["an ordinary night", normalNight], ["everything at once", kitchenSink], ["nothing to do", allQuiet], ["ice without snow", iceOnly], ["a daytime snowfall", daytime],
];

/** Made-up salt stops, the way the app would hand them over. They only ever belong on the crew sheet. */
const SALT_LIST: Record<TownId, string[]> = {
  petawawa: ["12 Example Lane (made-up stop)", "34 Sample Court (made-up stop)"],
  pembroke: ["56 Placeholder Road (made-up stop)"],
};

const dispatch = (s: Scenario, over: Partial<DispatchOpts> = {}): string => dispatchText(s.plan, s.config, { outlooks: s.outlooks, ...over });
const sections = (s: Scenario, over: Partial<DispatchOpts> = {}) => dispatchSections(s.plan, s.config, { outlooks: s.outlooks, ...over });
const section = (s: Scenario, title: string, over: Partial<DispatchOpts> = {}): string[] => sections(s, over).find((x) => x.title === title)?.lines ?? [];
const drafts = (s: Scenario, now: number = NOW) => customerDrafts(s.plan, s.config, now);
const draftFor = (s: Scenario, town: TownId, tier: Tier, now: number = NOW): string => drafts(s, now).find((d) => d.town === town && d.tier === tier)?.text ?? "";
const check = (text: string, s: Scenario) => checkAiText(text, s.plan, s.config, s.outlooks);

/** Every line Scout writes for a scenario, from every text function. */
function everyLine(s: Scenario): string[] {
  const out: string[] = [];
  out.push(...dispatch(s, { shadow: true, saltList: SALT_LIST }).split("\n"));
  out.push(...dispatch(s, { shadow: true, saltList: SALT_LIST, includeMoney: true }).split("\n"));
  for (const sec of sections(s, { shadow: true, saltList: SALT_LIST })) out.push(sec.title, ...sec.lines);
  out.push(...safetyNotes(s.plan, s.config));
  out.push(...explainSentences(s.plan, s.config), explainPlan(s.plan, s.config));
  for (const now of [NOW, at("wed", "01:00")]) for (const d of drafts(s, now)) out.push(d.text);
  out.push(...aiFacts(s.plan, s.config, s.outlooks).split("\n"));
  out.push(...check("Scout says — see the plan – for details.", s).text.split("\n"));
  return out;
}

const ANY_DASH = /[‐-―−⸺⸻﹘﹣－]/;
const CLOCK_TIME = /\d{1,2}:\d{2}|[ap]\.m\.|\b\d{1,2}\s?[ap]m\b/i;

// ---------------------------------------------------------------------------
// noDashes
// ---------------------------------------------------------------------------

test("a dash between two numbers becomes the word to", () => {
  assert.equal(noDashes("5–10 cm of snow"), "5 to 10 cm of snow");
  assert.equal(noDashes("5 cm – 10 cm"), "5 cm to 10 cm");
  assert.equal(noDashes("$30–$50 a stop"), "$30 to $50 a stop");
});

test("a dash used as a pause becomes a comma", () => {
  assert.equal(noDashes("Heavy event — plan a cleanup pass."), "Heavy event, plan a cleanup pass.");
  assert.equal(noDashes("Heavy event—plan a cleanup pass."), "Heavy event, plan a cleanup pass.");
  assert.equal(noDashes("The town may run late – a return pass is planned."), "The town may run late, a return pass is planned.");
});

test("a dash used as a minus sign becomes a plain hyphen", () => {
  assert.equal(noDashes("It drops to −8 C."), "It drops to -8 C.");
  assert.equal(noDashes("The low is –12 C."), "The low is -12 C.");
});

test("a range of two cold temperatures keeps one to and both minus signs", () => {
  assert.equal(noDashes("-12 to –8 C"), "-12 to -8 C");
});

test("a dash that opens a line becomes a plain list hyphen", () => {
  assert.equal(noDashes("— TR1 first\n– TR2 second"), "- TR1 first\n- TR2 second");
});

test("plain hyphens and ordinary text are left alone", () => {
  assert.equal(noDashes("PET-A covers the one-way streets at -12 C."), "PET-A covers the one-way streets at -12 C.");
  assert.equal(noDashes(""), "");
});

test("no kind of dash survives", () => {
  const dashes = ["‐", "‑", "‒", "–", "—", "―", "−", "⸺", "⸻", "﹘", "﹣", "－"];
  for (const d of dashes) assert.doesNotMatch(noDashes(`snow ${d} wind, 5${d}10 cm, well${d}known`), ANY_DASH);
});

// ---------------------------------------------------------------------------
// Rules that hold for every text function
// ---------------------------------------------------------------------------

test("the made-up engine strings really do carry em dashes and en dashes", () => {
  assert.match(JSON.stringify(kitchenSink()), /—/);
  assert.match(JSON.stringify(kitchenSink()), /–/);
});

for (const [name, build] of SCENARIOS) {
  test(`no text function lets a dash through: ${name}`, () => {
    for (const line of everyLine(build())) assert.doesNotMatch(line, ANY_DASH, line);
  });

  test(`no line Scout writes contains two periods in a row: ${name}`, () => {
    for (const line of everyLine(build())) assert.doesNotMatch(line, /\.\./, line);
  });

  test(`Scout's own words pass its own number check: ${name}`, () => {
    const s = build();
    // The salt list is left out here: it holds street numbers, and it never goes to the AI.
    const own = [dispatch(s, { shadow: true }), dispatch(s, { shadow: true, includeMoney: true }), explainPlan(s.plan, s.config), ...safetyNotes(s.plan, s.config), ...drafts(s).map((d) => d.text)];
    for (const text of own) assert.deepEqual(check(text, s).problems, [], text);
  });

  test(`the same plan gives the same words every time: ${name}`, () => {
    const a = build();
    const b = build();
    assert.equal(dispatch(a, { saltList: SALT_LIST }), dispatch(b, { saltList: SALT_LIST }));
    assert.equal(explainPlan(a.plan, a.config), explainPlan(b.plan, b.config));
    assert.deepEqual(safetyNotes(a.plan, a.config), safetyNotes(b.plan, b.config));
    assert.deepEqual(drafts(a), drafts(b));
    assert.equal(aiFacts(a.plan, a.config, a.outlooks), aiFacts(b.plan, b.config, b.outlooks));
  });

  test(`writing the words changes nothing in the plan or the settings: ${name}`, () => {
    const s = build();
    const before = JSON.stringify(s);
    everyLine(s);
    assert.equal(JSON.stringify(s), before);
  });
}

test("a sentence that ends on a time gets one period, not two", () => {
  const s = normalNight();
  assert.match(explainPlan(s.plan, s.config), /the last pass should finish about Wed 3:50 p\.m\. The main risk/);
  assert.ok(section(s, "Weather next 24 and 48 hours").includes("Snow starts Tue 9:00 p.m., ends Wed 4:00 a.m."));
  assert.ok(section(s, "Weather next 24 and 48 hours").includes("Wind eases about Wed 6:00 a.m."));
});

test("an engine sentence that ends on a time is not given a second period", () => {
  const s = normalNight();
  s.plan.towns.petawawa.passes[0].reason = "Rolling early to be clear by 7:00 a.m.";
  s.plan.towns.petawawa.statusReason = "The snow ends at 4:00 a.m..";
  assert.ok(section(s, "Pass plan").includes("Why: Rolling early to be clear by 7:00 a.m."));
  assert.doesNotMatch(dispatch(s), /\.\./);
  assert.doesNotMatch(aiFacts(s.plan, s.config, s.outlooks), /\.\./);
});

// ---------------------------------------------------------------------------
// The Snow Event Dispatch
// ---------------------------------------------------------------------------

test("dispatch sections come in the owner's order", () => {
  assert.deepEqual(sections(normalNight()).map((x) => x.title), [
    "Status", "Weather next 24 and 48 hours", "Pass plan", "Times", "Crew assignments", "Salting list", "Safety notes", "Risks", "Assumptions", "Money",
  ]);
});

test("the Assumptions section is left out when there are none", () => {
  const s = normalNight();
  s.plan.assumptions = [];
  assert.deepEqual(sections(s).map((x) => x.title), [
    "Status", "Weather next 24 and 48 hours", "Pass plan", "Times", "Crew assignments", "Salting list", "Safety notes", "Risks", "Money",
  ]);
});

test("assumptions are listed as written", () => {
  assert.deepEqual(section(normalNight(), "Assumptions"), ["TR1 has no blower depth limit for wet snow: using 15 cm."]);
});

test("shadow mode puts a do-not-dispatch banner first", () => {
  const first = sections(normalNight(), { shadow: true })[0];
  assert.equal(first.title, "Shadow mode");
  assert.deepEqual(first.lines, ["SHADOW MODE: Scout is planning and comparing only.", "Do not dispatch from this sheet. The dispatcher's own call stands."]);
  assert.match(dispatch(normalNight(), { shadow: true }), /^SNOW EVENT DISPATCH\nMade Tue Jan 12, 6:00 p\.m\.\n\nSHADOW MODE\n/);
});

test("there is no shadow banner outside shadow mode", () => {
  assert.doesNotMatch(dispatch(normalNight()), /shadow/i);
  assert.doesNotMatch(dispatch(normalNight(), { shadow: false }), /shadow/i);
});

test("the dispatch text opens with its name and when it was made", () => {
  assert.match(dispatch(normalNight()), /^SNOW EVENT DISPATCH\nMade Tue Jan 12, 6:00 p\.m\.\n\nSTATUS\n/);
});

test("the dispatch text has every section title in capitals, in order", () => {
  const text = dispatch(normalNight());
  const titles = ["STATUS", "WEATHER NEXT 24 AND 48 HOURS", "PASS PLAN", "TIMES", "CREW ASSIGNMENTS", "SALTING LIST", "SAFETY NOTES", "RISKS", "ASSUMPTIONS"];
  const places = titles.map((t) => text.indexOf(`\n\n${t}\n`));
  for (const place of places) assert.notEqual(place, -1);
  assert.deepEqual([...places].sort((a, b) => a - b), places);
});

test("the dispatch text is plain: no markdown and no emoji", () => {
  for (const [, build] of SCENARIOS) {
    const text = dispatch(build(), { shadow: true, saltList: SALT_LIST });
    assert.doesNotMatch(text, /[*#`_~|<>]/);
    assert.doesNotMatch(text, /\p{Extended_Pictographic}/u);
    assert.doesNotMatch(text, /\t| {2,}/);
  }
});

test("the status section gives the call, the phase and the headline, and says the status word once", () => {
  assert.deepEqual(section(normalNight(), "Status"), [
    "Petawawa: GO, starts soon",
    "9 cm likely by 4:00 a.m., Platinum trigger is 3 cm.",
    "Pembroke: STAND DOWN. 1 cm likely, Gold trigger is 5 cm.",
  ]);
});

test("a town on STAND DOWN gets one line in the whole dispatch", () => {
  const lines = dispatch(normalNight(), { saltList: SALT_LIST }).split("\n").filter((l) => l.includes("Pembroke"));
  assert.deepEqual(lines, ["Pembroke: STAND DOWN. 1 cm likely, Gold trigger is 5 cm."]);
});

test("when every town is on STAND DOWN the dispatch is only the status lines", () => {
  assert.equal(dispatch(allQuiet()), [
    "SNOW EVENT DISPATCH", "Made Tue Jan 12, 6:00 p.m.", "", "STATUS",
    "Petawawa: STAND DOWN. 1 cm likely, Gold trigger is 5 cm.", "",
    "Pembroke: STAND DOWN. 1 cm likely, Gold trigger is 5 cm.",
  ].join("\n"));
});

test("a salt call for ice without snow is still shown when every town is on STAND DOWN", () => {
  const s = iceOnly();
  const text = dispatch(s, { saltList: SALT_LIST });
  assert.ok(section(s, "Status").includes("Salt call: see the Salting list."));
  assert.match(text, /\n\nSALTING LIST\nPembroke: SALT CALL\n/);
  assert.match(text, /56 Placeholder Road \(made-up stop\)/);
  assert.match(text, /\n\nRISKS\nWARNING, Pembroke: Salt call for Pembroke\./);
  assert.doesNotMatch(text, /PASS PLAN|CREW ASSIGNMENTS|MONEY/);
  assert.doesNotMatch(text, /Example Lane/);
});

test("the salting section says No salt call when no town needs salt", () => {
  assert.deepEqual(section(normalNight(), "Salting list"), ["No salt call"]);
  assert.match(dispatch(normalNight()), /\n\nSALTING LIST\nNo salt call\n/);
});

test("a salt call gives the reason, the cause, when to apply and how many customers", () => {
  assert.deepEqual(section(kitchenSink(), "Salting list").slice(0, 7), [
    "Petawawa: SALT CALL",
    "1.5 mm of freezing rain ends at 5:00 a.m. and a flash freeze follows at 2:00 p.m.",
    "Because of: freezing rain and a flash freeze",
    "Best time to apply: Wed 5:00 a.m.",
    "Clear the slush before: Wed 2:00 p.m.",
    "Salt add-on customers: 14",
    "The stops are on the crew sheet in the app.",
  ]);
});

test("the salt stops are listed under their town when the caller hands them over", () => {
  const lines = section(kitchenSink(), "Salting list", { saltList: SALT_LIST });
  const pet = lines.indexOf("Petawawa: SALT CALL");
  const pem = lines.indexOf("Pembroke: SALT CALL");
  assert.deepEqual(lines.slice(pem - 2, pem), SALT_LIST.petawawa);
  assert.deepEqual(lines.slice(-1), SALT_LIST.pembroke);
  assert.ok(pet < pem);
  assert.ok(!lines.includes("The stops are on the crew sheet in the app."));
});

test("the weather section gives the next 24 and 48 hours and the event facts", () => {
  const lines = section(normalNight(), "Weather next 24 and 48 hours");
  for (const want of [
    "Petawawa:", "Next 24 hours: 7 to 12 cm of snow, likely 9 cm", "Low -16 C, high -6 C, gusts to 45 km/h", "24 to 48 hours: no snow",
    "Lasts about 7 hours.", "Total: 7 to 12 cm, likely 9 cm", "Planning on 9 cm.", "Peak: 2 cm an hour, about Wed 1:00 a.m.",
    "Snow type: dry powder, about -9 C", "Wind: gusts to 45 km/h, drifting possible", "Ice: none expected", "Confidence: medium (72 out of 100)",
  ]) assert.ok(lines.includes(want), want);
});

test("the weather section spells out ice, a follow-up event, alerts and a missing second opinion", () => {
  const lines = section(kitchenSink(), "Weather next 24 and 48 hours");
  for (const want of [
    "Rain 3 mm, freezing rain 1.5 mm", "Fallen so far 6 cm, still to come 14 cm.", "Measured at the yard: 6 cm at Tue 5:30 p.m.",
    "Snow type: wet and heavy, about -1 C", "Freezing rain: 1.5 mm, Wed 3:00 a.m. to 5:00 a.m.", "Flash freeze about Wed 2:00 p.m.",
    "The forecast sources are 6 cm apart.", "Another event is likely: about 6 cm from Thu 5:00 a.m., 20 hours after this one ends (70% chance).",
    "Alert: Winter storm warning in effect, 15 to 25 cm", "Only one forecast source came in. There is no second opinion.",
  ]) assert.ok(lines.includes(want), want);
});

test("the pass plan gives each pass its label, who it is for and why", () => {
  const lines = section(normalNight(), "Pass plan");
  const i = lines.indexOf("Pass 1: Gold + Platinum night pass");
  assert.deepEqual(lines.slice(0, 5), ["Petawawa:", "Platinum: 2 passes", "Gold: 2 passes", "Silver: 1 pass", "Bronze: 1 pass"]);
  assert.equal(lines[i + 1], "For: Platinum and Gold");
  assert.match(lines[i + 2], /^Why: 9 cm by 4:00 a\.m\. is over the 3 cm Platinum trigger\./);
  assert.ok(lines.includes("For: Platinum, Gold, Silver and Bronze"));
  assert.equal(lines[lines.length - 1], "Ridge: The town usually plows by Wed 12:00 p.m. The Gold + Platinum leg of Pass 2 waits for it.");
});

test("a town on STANDBY with nothing to plow says which packages are close", () => {
  const lines = section(kitchenSink(), "Pass plan");
  const i = lines.indexOf("Pembroke:");
  assert.deepEqual(lines.slice(i), [
    "Pembroke:",
    "Gold: no service, under the 5 cm trigger (the high end would reach it)",
    "Silver: no service, under the 5 cm trigger (the high end would reach it)",
    "Bronze: no service, under the 5 cm trigger (the high end would reach it)",
    "No passes planned.",
    "4 cm is under every trigger. The high estimate of 6 cm is not.",
  ]);
});

test("the times section gives report, roll, finish and the deadline for each pass", () => {
  assert.deepEqual(section(normalNight(), "Times"), [
    "Petawawa:",
    "Pass 1: Gold + Platinum night pass", "Report to yard: Wed 2:05 a.m.", "Wheels rolling: Wed 2:35 a.m.", "Target finish: Wed 6:25 a.m.", "Clear by: Wed 7:00 a.m.", "Snow down at roll: 8 cm, still falling",
    "Pass 2: Silver + Bronze, then Gold + Platinum", "Report to yard: Wed 6:00 a.m.", "Wheels rolling: Wed 6:30 a.m.", "Target finish: Wed 3:50 p.m.", "Snow down at roll: 9 cm",
  ]);
});

test("a pass that will miss the deadline is marked LATE and a finished pass is marked done", () => {
  const lines = section(kitchenSink(), "Times");
  assert.ok(lines.includes("LATE: finishes 20 min after the deadline"));
  assert.ok(lines.includes("Pass 2: storm pass, all tiers: done"));
});

test("crew assignments list each unit's routes in the order they are run", () => {
  const lines = section(normalNight(), "Crew assignments");
  assert.deepEqual(lines.slice(0, 8), [
    "TR1, Petawawa",
    "1. TR1 Gold + Platinum", "Wed 2:35 a.m. to 6:25 a.m., 48 driveways",
    "2. TR1 Silver + Bronze", "Wed 6:30 a.m. to 9:40 a.m., 52 driveways",
    "3. TR1 Gold + Platinum", "Wed 12:00 p.m. to 3:50 p.m., 48 driveways",
    "Shift: 11.8 hours planned, limit 12 hours",
  ]);
});

test("crew assignments give the shovelling crew its start and the second crew call", () => {
  const lines = section(normalNight(), "Crew assignments");
  const i = lines.indexOf("Shovelling crew, Petawawa walkways");
  assert.deepEqual(lines.slice(i, i + 6), [
    "Shovelling crew, Petawawa walkways", "Report to yard: Wed 2:35 a.m.", "Start: Wed 3:05 a.m.", "Finish about: Wed 6:15 a.m.", "22 stops, about 3 h 10 min", "Shift: 3.7 hours planned, limit 12 hours",
  ]);
  assert.deepEqual(lines.slice(-2), ["Second crew: not needed", "No second event inside 48 hours."]);
});

test("a unit covering a breakdown slot says so, and a shift over its limit is called out", () => {
  const lines = section(kitchenSink(), "Crew assignments");
  assert.ok(lines.includes("TR1, covering PET-A, Petawawa"));
  assert.ok(lines.includes("TR3, covering PET-B, Petawawa"));
  assert.ok(lines.includes("1. PET-A Silver + Bronze (done)"));
  assert.ok(lines.includes("OVER THE LIMIT: 14.5 hours planned, limit 12 hours"));
  assert.ok(lines.includes("Second crew: NEEDED"));
  assert.ok(lines.includes("Pembroke walkways: shovelling crew not going out."));
  assert.ok(section(kitchenSink(), "Status").includes("Breakdown routes in use: TR2 down."));
});

test("risks are listed with the critical ones first, each with its reason", () => {
  const lines = section(kitchenSink(), "Risks");
  assert.equal(lines[0], "CRITICAL, Petawawa: Gold and Platinum will not all be clear by 7:00 a.m., TR1 finishes 20 minutes late.");
  assert.equal(lines[1], "Why: PET-A takes 350 minutes on the breakdown set. Best fix: split the route.");
  const rank = (l: string) => (l.startsWith("CRITICAL") ? 0 : l.startsWith("WARNING") ? 1 : 2);
  const levels = lines.filter((l) => /^(CRITICAL|WARNING|NOTE),/.test(l)).map(rank);
  assert.equal(levels.length, 7);
  assert.deepEqual([...levels].sort((a, b) => a - b), levels);
});

test("a plan with no flags says no risks are flagged", () => {
  assert.deepEqual(section(daytime(), "Risks"), ["No risks flagged."]);
});

test("the money section gives the cost, what is not counted, the on-call advice and the verdict", () => {
  assert.deepEqual(section(normalNight(), "Money"), [
    "Event cost: $920 (not everything is counted)",
    "Operators $645, fuel $180",
    "Shovelling $95, salt $0",
    "$5 per contract driveway (184 driveways)",
    "Not counted: TR1 has no fuel cost per hour.",
    "On-call: Open on-call booking now. 6 more stops fit on Pass 2 without making Gold or Platinum late.",
    "This event costs about $920 and brings in $60 from on-call and salt: it does not pay for itself. Contract revenue covers it at $5 per driveway.",
  ]);
});

test("a headline that already opens with the town and the status does not say them twice", () => {
  const s = normalNight();
  s.plan.towns.petawawa.headline = "Petawawa GO: 9 cm. Next: Pass 1, rolling Wed Jan 13, 2:35 a.m.";
  s.plan.towns.pembroke.headline = "Pembroke STAND DOWN: 1 cm likely, not enough to plow.";
  assert.deepEqual(section(s, "Status"), [
    "Petawawa: GO, starts soon",
    "9 cm. Next: Pass 1, rolling Wed Jan 13, 2:35 a.m.",
    "Pembroke: STAND DOWN. 1 cm likely, not enough to plow.",
  ]);
});

test("each forecast source gets its own line only when the sources disagree", () => {
  assert.ok(!section(normalNight(), "Weather next 24 and 48 hours").some((l) => l.startsWith("Test Model")));
  const lines = section(kitchenSink(), "Weather next 24 and 48 hours");
  assert.ok(lines.includes("Test Model A: 16 cm"));
  assert.ok(lines.includes("Test Model B: 22 cm"));
});

test("a salt flag points to the salting list instead of repeating the whole salt reason", () => {
  const s = kitchenSink();
  s.plan.towns.petawawa.flags.push({ level: "warn", code: "SALT_CALL", text: "Salt call for Petawawa: 14 add-on customers.", why: s.plan.towns.petawawa.salt.reason, town: "petawawa" });
  const lines = section(s, "Risks");
  const i = lines.indexOf("WARNING, Petawawa: Salt call for Petawawa: 14 add-on customers.");
  assert.notEqual(i, -1);
  assert.equal(lines[i + 1], "Why: see the Salting list.");
  assert.equal(dispatch(s).split(s.plan.towns.petawawa.salt.reason).length - 1, 1);
});

test("the group chat text never contains a dollar sign or the Money heading", () => {
  for (const [name, build] of SCENARIOS) {
    for (const over of [{}, { shadow: true }, { saltList: SALT_LIST }, { includeMoney: false }]) {
      const text = dispatch(build(), over);
      assert.doesNotMatch(text, /\$/, name);
      assert.doesNotMatch(text, /^MONEY$/m, name);
      assert.doesNotMatch(text, /Event cost|On-call:|per contract driveway|pay for itself/, name);
    }
  }
});

test("the office copy includes Money when asked", () => {
  const text = dispatch(normalNight(), { includeMoney: true });
  assert.match(text, /\n\nMONEY\nEvent cost: \$920 \(not everything is counted\)\nOperators \$645, fuel \$180\n/);
  assert.match(text, /it does not pay for itself\. Contract revenue covers it at \$5 per driveway\.$/);
  assert.ok(text.startsWith(dispatch(normalNight())));
});

test("the sections for the office screen always include Money", () => {
  for (const over of [{}, { includeMoney: false }, { includeMoney: true }]) {
    const titles = sections(normalNight(), over).map((x) => x.title);
    assert.equal(titles[titles.length - 1], "Money");
  }
});

test("a dollar amount in an engine sentence outside Money stays out of the group chat", () => {
  const s = normalNight();
  s.plan.assumptions = ["TR1 has no blower depth limit for wet snow: using 15 cm.", "TR1 has no operator cost per hour: left out of the event cost.", "Salt has no price per application: salt revenue is left out."];
  s.plan.towns.petawawa.flags.push({ level: "warn", code: "MADE_UP", text: "On-call booking could bring in $300 tonight.", why: "6 stops still fit.", town: "petawawa" });
  s.plan.towns.petawawa.flags.push({ level: "warn", code: "MADE_UP", text: "TR2 is close to its shift limit.", why: "Overtime would cost $45 an hour.", town: "petawawa" });
  const text = dispatch(s);
  assert.doesNotMatch(text, /\$/);
  assert.doesNotMatch(text, /On-call booking could bring in|6 stops still fit|Overtime would cost|operator cost|price per application/);
  assert.match(text, /WARNING, Petawawa: TR2 is close to its shift limit\.\n\nNOTE, Petawawa:/);
  assert.match(text, /\n\nASSUMPTIONS\nTR1 has no blower depth limit for wet snow: using 15 cm\.$/);
  const office = dispatch(s, { includeMoney: true });
  for (const want of ["On-call booking could bring in $300 tonight.", "Why: Overtime would cost $45 an hour.", "TR1 has no operator cost per hour: left out of the event cost."]) assert.ok(office.includes(want), want);
});

test("the Assumptions heading is dropped from the group chat when every assumption is about money", () => {
  const s = normalNight();
  s.plan.assumptions = ["TR1 has no fuel cost per hour: left out of the event cost."];
  assert.doesNotMatch(dispatch(s), /ASSUMPTIONS/);
  assert.match(dispatch(s, { includeMoney: true }), /\n\nASSUMPTIONS\nTR1 has no fuel cost per hour: left out of the event cost\.\n\nMONEY\n/);
});

test("the group chat text and the sections carry the same lines", () => {
  for (const [, build] of SCENARIOS) {
    const s = build();
    if (s.plan.towns.petawawa.status === "STAND_DOWN" && s.plan.towns.pembroke.status === "STAND_DOWN") continue;
    const all = sections(s, { saltList: SALT_LIST });
    const lines = (list: typeof all) => list.flatMap((x) => [x.title.toUpperCase(), ...x.lines]);
    const body = (text: string) => text.split("\n").filter((l) => l !== "").slice(2);
    assert.deepEqual(body(dispatch(s, { saltList: SALT_LIST, includeMoney: true })), lines(all));
    assert.deepEqual(body(dispatch(s, { saltList: SALT_LIST })), lines(all.filter((x) => x.title !== "Money")));
  }
});

test("the dispatch still reads when the forecast outlook is missing", () => {
  const s = normalNight();
  const text = dispatchText(s.plan, s.config, { outlooks: {} as Record<TownId, TownOutlook> });
  assert.match(text, /WEATHER NEXT 24 AND 48 HOURS\nPetawawa:\nSnow starts Tue 9:00 p\.m\., ends Wed 4:00 a\.m\.\n/);
});

// ---------------------------------------------------------------------------
// Safety notes
// ---------------------------------------------------------------------------

test("an ordinary windy night gives the drifting, night work and by-law notes", () => {
  assert.deepEqual(safetyNotes(normalNight().plan, normalNight().config), [
    "Drifting snow and low visibility in Petawawa, with gusts to 45 km/h. Slow down in open stretches, keep lights and beacon on, and watch for drifts across driveways.",
    "Night work: wear reflective gear every time you step out, keep beacon and work lights on, and watch for people, pets and parked cars.",
    "Keep snow off the road and the sidewalk: it is a local by-law. Blow it onto the customer's own property.",
  ]);
});

test("a hard event gives every safety note, in a fixed order", () => {
  const notes = safetyNotes(kitchenSink().plan, kitchenSink().config);
  assert.deepEqual(notes.map((n) => n.split(/[ :,]/)[0]), ["Drifting", "Freezing", "Wet", "Night", "Fatigue", "TR2", "Keep", "Rock"]);
});

test("the freezing rain note is about footing", () => {
  const note = safetyNotes(kitchenSink().plan, kitchenSink().config)[1];
  assert.equal(note, "Freezing rain in Petawawa and Pembroke: the footing is slick, often under fresh snow. Wear ice grips, climb in and out slowly holding the handles, and leave extra room to stop.");
});

test("the wet snow note says to take smaller bites and clear the chute safely", () => {
  const note = safetyNotes(kitchenSink().plan, kitchenSink().config)[2];
  assert.match(note, /^Wet heavy snow in Petawawa: take smaller bites and clear the chute often\./);
  assert.match(note, /Stop the blower and the engine before you clear a plugged chute/);
});

test("the fatigue note uses the planned hours, the limit and the gap from the plan", () => {
  const note = safetyNotes(kitchenSink().plan, kitchenSink().config)[4];
  assert.match(note, /^Fatigue: TR1 is planned for 14\.5 hours against a limit of 12 hours and another event is likely 20 hours after this one ends\./);
});

test("the breakdown note names the unit that is down", () => {
  assert.match(safetyNotes(kitchenSink().plan, kitchenSink().config)[5], /^TR2 is down, so the breakdown routes are in use\./);
});

test("the cold salt note takes its temperature from the settings", () => {
  const s = kitchenSink();
  assert.equal(safetyNotes(s.plan, s.config)[7], "Rock salt works poorly below -10 C, and the low in Petawawa and Pembroke is -18 C. Use treated salt or grit.");
  s.config.rules.ice.saltWorksDownToC = -12;
  assert.match(safetyNotes(s.plan, s.config)[7], /^Rock salt works poorly below -12 C,/);
});

test("a calm daytime pass only gets the by-law note", () => {
  assert.deepEqual(safetyNotes(daytime().plan, daytime().config), ["Keep snow off the road and the sidewalk: it is a local by-law. Blow it onto the customer's own property."]);
});

test("there are no safety notes when nobody is going out", () => {
  assert.deepEqual(safetyNotes(allQuiet().plan, allQuiet().config), []);
});

test("a salt run for ice without snow still gets the footing note", () => {
  const notes = safetyNotes(iceOnly().plan, iceOnly().config);
  assert.equal(notes.length, 1);
  assert.match(notes[0], /^Freezing rain in Pembroke: the footing is slick/);
});

// ---------------------------------------------------------------------------
// The plan in a few sentences
// ---------------------------------------------------------------------------

test("the plan is explained in 4 to 8 sentences whatever the event", () => {
  for (const [name, build] of SCENARIOS) {
    const count = explainSentences(build().plan, build().config).length;
    assert.ok(count >= 4 && count <= 8, `${name}: ${count}`);
  }
});

test("each explain entry is one sentence that ends with a period", () => {
  for (const [, build] of SCENARIOS) {
    for (const sentence of explainSentences(build().plan, build().config)) {
      assert.match(sentence, /\.$/);
      // Take out clock times and decimals, then no period may be left inside the sentence.
      const inner = sentence.slice(0, -1).replace(/[ap]\.m\.?/g, "").replace(/\d\.\d/g, "");
      assert.doesNotMatch(inner, /\./, sentence);
    }
  }
});

test("the explanation is the sentences joined by spaces", () => {
  const s = kitchenSink();
  assert.equal(explainPlan(s.plan, s.config), explainSentences(s.plan, s.config).join(" "));
});

test("the explanation of an ordinary night gives the call, why, the plan, the risk and what could change it", () => {
  assert.deepEqual(explainSentences(normalNight().plan, normalNight().config), [
    "The call: Petawawa is GO and Pembroke is on STAND DOWN.",
    "In Petawawa, about 9 cm is expected from Tue 9:00 p.m. to Wed 4:00 a.m., which reaches the trigger for Platinum, Gold, Silver and Bronze.",
    "Petawawa gets 2 passes: wheels roll Wed 2:35 a.m. so Platinum and Gold are clear by Wed 7:00 a.m., and the last pass should finish about Wed 3:50 p.m.",
    "The main risk in Petawawa: Drifting is possible in open areas.",
    "Forecast confidence is medium.",
    "A new forecast or a depth measured at the yard can change this plan.",
  ]);
});

test("the explanation says when the morning promise will be missed", () => {
  const text = explainPlan(kitchenSink().plan, kitchenSink().config);
  assert.match(text, /Petawawa has 2 passes still to run, but Platinum and Gold are planned to finish 20 min after the Wed 7:00 a\.m\. deadline/);
  assert.match(text, /If the snow comes in at the high end, Gold, Silver and Bronze in Pembroke would be called as well\./);
});

test("one package on the morning promise reads is clear, not are clear", () => {
  const s = normalNight();
  s.plan.towns.petawawa.passes[0].tiers = ["gold"];
  assert.match(explainPlan(s.plan, s.config), /wheels roll Wed 2:35 a\.m\. so Gold is clear by Wed 7:00 a\.m\./);
});

test("a status reason that opens with the status word is not read out twice", () => {
  const s = allQuiet();
  s.plan.towns.petawawa.statusReason = "STAND DOWN: 2 cm likely, under the lowest trigger of 3 cm (Platinum).";
  s.plan.towns.pembroke.statusReason = "STAND DOWN: 2 cm likely, under the lowest trigger of 5 cm (Gold).";
  assert.deepEqual(explainSentences(s.plan, s.config).slice(1, 3), [
    "Petawawa: 2 cm likely, under the lowest trigger of 3 cm (Platinum).",
    "Pembroke: 2 cm likely, under the lowest trigger of 5 cm (Gold).",
  ]);
});

test("the explanation of a quiet forecast says nobody is called", () => {
  assert.deepEqual(explainSentences(allQuiet().plan, allQuiet().config), [
    "The call: Petawawa and Pembroke are both on STAND DOWN.",
    "1 cm is likely in the next 48 hours, under every trigger.",
    "No passes are planned and no crews are called.",
    "A new forecast or a depth measured at the yard can change this plan.",
  ]);
});

test("the explanation keeps a salt call for ice without snow", () => {
  assert.deepEqual(explainSentences(iceOnly().plan, iceOnly().config), [
    "The call: Petawawa and Pembroke are both on STAND DOWN.",
    "Petawawa: 1 cm is likely in the next 48 hours, under every trigger.",
    "Pembroke: No snow is in the forecast for Pembroke.",
    "No plow passes are planned.",
    "Salt is called for in Pembroke: 0.4 mm of freezing rain from 3:00 a.m., then a refreeze at 3:00 p.m.",
    "A new forecast or a depth measured at the yard can change this plan.",
  ]);
});

// ---------------------------------------------------------------------------
// Customer drafts
// ---------------------------------------------------------------------------

test("there is one draft per package for a town that is on GO", () => {
  assert.deepEqual(drafts(normalNight()).map((d) => `${d.town} ${d.tier}`), ["petawawa platinum", "petawawa gold", "petawawa silver", "petawawa bronze"]);
});

test("a town on STAND DOWN gets no drafts", () => {
  assert.deepEqual(drafts(allQuiet()), []);
  assert.ok(drafts(normalNight()).every((d) => d.town !== "pembroke"));
});

test("a serviced package hears the forecast, its trigger, its visits and the ridge", () => {
  assert.equal(draftFor(normalNight(), "petawawa", "gold"),
    "Petawawa Gold snow update. Tonight's snow is forecast at about 9 cm, over your package's 5 cm trigger, so we are coming. You get 2 visits: overnight, before the morning, then once the snow has ended. Every visit includes the plow ridge at the end of your driveway. PVS SnowLand");
});

test("a package with one visit is told one visit", () => {
  assert.match(draftFor(normalNight(), "petawawa", "silver"), /You get 1 visit, once the snow has ended\./);
});

test("a package under its trigger in a town that is not standing down hears that no visit is planned", () => {
  assert.equal(draftFor(kitchenSink(), "pembroke", "gold"),
    "Pembroke Gold snow update. Tonight's snow is forecast at about 4 cm, under your package's 5 cm trigger, so no visit is planned for this one. It could reach 6 cm. If it gets to your trigger, we will be out. We are watching it closely. PVS SnowLand");
});

test("a serviced package in a town on STANDBY is told we are getting ready, not that we are coming", () => {
  const s = kitchenSink();
  s.plan.towns.pembroke.tiers[0] = { ...s.plan.towns.pembroke.tiers[0], serviced: true, passes: 1, highCrossesOnly: false };
  const text = draftFor(s, "pembroke", "gold");
  assert.match(text, /so we are getting ready\. If the forecast holds, you get 1 visit once the snow has ended\./);
  assert.doesNotMatch(text, /we are coming/);
});

test("the draft names the snow by when it falls, never by the clock", () => {
  assert.match(draftFor(normalNight(), "petawawa", "gold"), /^Petawawa Gold snow update\. Tonight's snow is forecast/);
  assert.match(draftFor(normalNight(), "petawawa", "gold", at("wed", "01:00")), /^Petawawa Gold snow update\. The snow falling now is forecast/);
  assert.match(draftFor(daytime(), "petawawa", "gold"), /^Petawawa Gold snow update\. Tomorrow's snow is forecast/);
  assert.match(draftFor(daytime(), "petawawa", "gold", at("wed", "07:30")), /^Petawawa Gold snow update\. Today's snow is forecast/);
});

test("no customer draft ever contains a clock time", () => {
  for (const [, build] of SCENARIOS) {
    for (const now of [NOW, at("tue", "23:30"), at("wed", "01:00"), at("wed", "07:30"), at("wed", "14:00")]) {
      for (const d of drafts(build(), now)) assert.doesNotMatch(d.text, CLOCK_TIME, d.text);
    }
  }
});

test("a late night pass is described without a time and without the word late", () => {
  const text = draftFor(kitchenSink(), "petawawa", "gold");
  assert.match(text, /You get 3 visits: the first while the snow is falling, the last once the snow has ended\./);
});

test("every draft is short, signed, and free of prices", () => {
  for (const [, build] of SCENARIOS) {
    for (const d of [...drafts(build()), ...drafts(build(), at("wed", "01:00"))]) {
      assert.ok(d.text.length <= 320, `${d.text.length}: ${d.text}`);
      assert.match(d.text, / PVS SnowLand$/);
      assert.doesNotMatch(d.text, /\$|dollar|price/i);
    }
  }
});

test("a draft still fits when the town name is long", () => {
  const s = kitchenSink();
  s.config.towns.petawawa.name = "Petawawa and the Upper Ottawa Valley Lakes District";
  const mine = drafts(s).filter((d) => d.town === "petawawa");
  assert.equal(mine.length, 4);
  for (const d of mine) {
    assert.ok(d.text.length <= 320, `${d.text.length}: ${d.text}`);
    assert.match(d.text, /visit/);
    assert.match(d.text, / PVS SnowLand$/);
  }
});

test("drafts made outside quiet hours are not held", () => {
  assert.ok(drafts(normalNight(), NOW).every((d) => d.holdUntil === null));
  assert.ok(drafts(normalNight(), at("wed", "07:30")).every((d) => d.holdUntil === null));
});

test("drafts made during quiet hours are held until quiet hours end", () => {
  assert.ok(drafts(normalNight(), at("tue", "23:30")).every((d) => d.holdUntil === at("wed", "07:00")));
  assert.ok(drafts(normalNight(), at("wed", "01:00")).every((d) => d.holdUntil === at("wed", "07:00")));
  assert.equal(drafts(normalNight(), at("wed", "01:00")).length, 4);
});

test("quiet hours end exactly at the end time", () => {
  assert.ok(drafts(normalNight(), at("wed", "06:59")).every((d) => d.holdUntil === at("wed", "07:00")));
  assert.ok(drafts(normalNight(), at("wed", "07:00")).every((d) => d.holdUntil === null));
});

test("quiet hours come from the settings", () => {
  const s = normalNight();
  s.config.rules.quietHours = { start: "21:00", end: "08:00" };
  assert.ok(drafts(s, at("tue", "21:30")).every((d) => d.holdUntil === at("wed", "08:00")));
  assert.ok(drafts(s, at("tue", "20:30")).every((d) => d.holdUntil === null));
});

// ---------------------------------------------------------------------------
// The fact sheet for the AI
// ---------------------------------------------------------------------------

test("the fact sheet never contains the salt list, the yard address or any street", () => {
  for (const [, build] of SCENARIOS) {
    const s = build();
    s.config.yard.address = "1 Made Up Yard Road, Nowhere";
    const facts = aiFacts(s.plan, s.config, s.outlooks);
    for (const stop of [...SALT_LIST.petawawa, ...SALT_LIST.pembroke]) assert.ok(!facts.includes(stop));
    assert.doesNotMatch(facts, /Made Up Yard|Example Lane|Sample Court|Placeholder Road|\b(Road|Street|Lane|Court|Avenue)\b/);
  }
});

test("the fact sheet is labelled lines under plain headings", () => {
  const lines = aiFacts(kitchenSink().plan, kitchenSink().config, kitchenSink().outlooks).split("\n").filter((l) => l !== "");
  assert.equal(lines[0], "SCOUT FACT SHEET");
  for (const heading of ["RULES", "PETAWAWA", "PEMBROKE", "CREW", "MONEY", "ASSUMPTIONS"]) assert.ok(lines.includes(heading), heading);
  for (const line of lines) assert.ok(/^[A-Z ]+$/.test(line) || /^[^:]+: \S/.test(line), line);
});

test("the fact sheet carries the rules, the event, the passes and the money", () => {
  const facts = aiFacts(normalNight().plan, normalNight().config, normalNight().outlooks).split("\n");
  for (const want of [
    "Clear-by time for the morning: 7:00 a.m.",
    "Quiet hours, no customer messages: 11:00 p.m. to 7:00 a.m.",
    "Gold package: trigger 5 cm, 2 passes per event, sold in Petawawa and Pembroke, night pass yes",
    "Status: GO",
    "Event plan number: 9 cm",
    "Event total snow: low 7 cm, likely 9 cm, high 12 cm",
    "Passes planned: 2, still to do: 2",
    "Second crew needed: no. No second event inside 48 hours.",
    "Operator cost: $645",
  ]) assert.ok(facts.includes(want), want);
});

test("the fact sheet covers a town on STAND DOWN too", () => {
  const facts = aiFacts(normalNight().plan, normalNight().config, normalNight().outlooks);
  assert.match(facts, /\nPEMBROKE\nStatus: STAND DOWN\n/);
  assert.match(facts, /Headline: STAND DOWN: 1 cm likely, Gold trigger is 5 cm\./);
});

test("the fact sheet reads the rules from the settings it is given", () => {
  const s = normalNight();
  s.config.rules.clearBy = "06:30";
  s.config.tiers.gold.triggerCm = 4;
  const facts = aiFacts(s.plan, s.config, s.outlooks);
  assert.match(facts, /Clear-by time for the morning: 6:30 a\.m\./);
  assert.match(facts, /Gold package: trigger 4 cm,/);
});

// ---------------------------------------------------------------------------
// Typed names stay off the fact sheet
// ---------------------------------------------------------------------------

/** Names a person might type for a route, made up and marked so a leak is easy to spot. Keyed by the starting name. */
const TYPED: Record<string, string> = {
  "TR1 Gold + Platinum": "ZZTYPED Maple Street run",
  "TR2 Gold + Platinum": "ZZTYPED 4417 Birch Crescent loop",
  "TR1 Silver + Bronze": "ZZTYPED Mrs Example side",
  "TR2 Silver + Bronze": "ZZTYPED back forty",
};
const TYPED_WALK = "ZZTYPED Church Row paths";
const TYPED_WORDS = /ZZTYPED|Maple|Birch|4417|Example|back forty|Church Row/i;

/**
 * An ordinary night where every route and walkway route carries a typed name,
 * in the settings and in the plan, and the engine sentences repeat those names
 * the way the real engine does (route time, routes not set up, crew hours, assumptions).
 */
function typedNames(): Scenario {
  const s = normalNight();
  for (const r of s.config.routes) r.name = TYPED[r.name] ?? r.name;
  for (const w of s.config.walkways.routes) if (w.town === "petawawa") w.name = TYPED_WALK;
  const town = s.plan.towns.petawawa;
  for (const p of town.passes) for (const u of p.units) for (const r of u.routes) r.name = TYPED[r.name] ?? r.name;
  town.walkways[0].name = TYPED_WALK;
  town.flags.push({
    level: "critical", code: "NIGHT_WINDOW_TOO_SHORT", town: "petawawa", text: "The night window is too short in Petawawa.",
    why: `${TYPED["TR1 Gold + Platinum"]} takes 3 h 50 min plus the 30 minute buffer, so it has to roll at Wed 2:35 a.m.`,
  });
  town.flags.push({
    level: "critical", code: "ROUTES_NOT_SET", town: "petawawa", text: "Routes not set up in Petawawa: the times in this plan cannot be trusted.",
    why: `These routes count as 0 minutes because they have no stops or times yet: ${TYPED["TR2 Silver + Bronze"]}, ${TYPED["TR1 Silver + Bronze"]}. Fill in the route table.`,
  });
  s.plan.crew.secondCrew.reason = `Hours already planned: TR1 11.8, TR2 10.7, ${TYPED_WALK} crew 3.7.`;
  s.plan.assumptions.push(`${TYPED_WALK} has no minutes per stop: using 6 minutes each.`);
  return s;
}
const factLines = (s: Scenario): string[] => aiFacts(s.plan, s.config, s.outlooks).split("\n");

test("the fact sheet never uses a name a person typed for a route or a walkway route", () => {
  const s = typedNames();
  assert.match(JSON.stringify(s.plan), /ZZTYPED Maple Street run/);
  assert.doesNotMatch(aiFacts(s.plan, s.config, s.outlooks), TYPED_WORDS);
});

test("the fact sheet calls a route by its unit and its package set", () => {
  const lines = factLines(typedNames());
  for (const label of ["TR1 Gold + Platinum", "TR2 Gold + Platinum", "TR1 Silver + Bronze", "TR2 Silver + Bronze"]) {
    assert.ok(lines.some((l) => l.startsWith(`Route ${label}: `)), label);
  }
  assert.ok(lines.includes("Route TR1 Gold + Platinum: Wed Jan 13, 2:35 a.m. to Wed Jan 13, 6:25 a.m., 230 minutes (3 h 50 min), 48 driveways"));
});

test("the fact sheet calls a breakdown route by its slot code", () => {
  const s = kitchenSink();
  for (const p of s.plan.towns.petawawa.passes) for (const u of p.units) for (const r of u.routes) r.name = `ZZTYPED ${r.routeId} lane`;
  const lines = factLines(s);
  for (const label of ["PET-A Gold + Platinum", "PET-B Gold + Platinum", "PET-A Silver + Bronze", "PET-B Silver + Bronze"]) {
    assert.ok(lines.some((l) => l.startsWith(`Route ${label}: `)), label);
  }
  assert.doesNotMatch(lines.join("\n"), /ZZTYPED/);
});

test("a Gold route is called Gold where Platinum is not sold and Gold + Platinum where it is", () => {
  const withPembrokePass = (): Scenario => {
    const s = normalNight();
    s.plan.towns.pembroke.passes = [makePass("pembroke", 1, "night", "Pass 1: Gold night pass", ["gold"], [
      run("TR3", "pembroke", [["ZZTYPED river side", "gold_platinum", at("wed", "03:00"), at("wed", "06:00"), 30]]),
    ])];
    return s;
  };
  const notSold = withPembrokePass();
  assert.ok(factLines(notSold).some((l) => l.startsWith("Route TR3 Gold: ")));
  const sold = withPembrokePass();
  sold.config.tiers.platinum.towns = ["petawawa", "pembroke"];
  assert.ok(factLines(sold).some((l) => l.startsWith("Route TR3 Gold + Platinum: ")));
  assert.doesNotMatch(factLines(sold).join("\n"), /ZZTYPED|river side/);
});

test("the fact sheet calls a walkway route and its crew by the town", () => {
  const lines = factLines(typedNames());
  assert.ok(lines.some((l) => l.startsWith("Walkways Petawawa walkways: going out; ")));
  assert.ok(lines.some((l) => l.startsWith("Shift The Petawawa walkways shovelling crew (Petawawa): ")));
});

test("two walkway routes in one town are told apart by number on the fact sheet", () => {
  const s = typedNames();
  s.config.walkways.routes.push({ id: "walk-petawawa-b", name: "ZZTYPED second path list", town: "petawawa", stops: 8, minPerStop: 6, totalMinutes: null });
  s.plan.towns.petawawa.walkways.push(walkway("petawawa", { routeId: "walk-petawawa-b", name: "ZZTYPED second path list", stops: 8 }));
  const lines = factLines(s);
  assert.ok(lines.some((l) => l.startsWith("Walkways Petawawa walkways 1: ")));
  assert.ok(lines.some((l) => l.startsWith("Walkways Petawawa walkways 2: ")));
  assert.ok(lines.some((l) => l.startsWith("Shift The Petawawa walkways 1 shovelling crew (Petawawa): ")));
  assert.doesNotMatch(lines.join("\n"), TYPED_WORDS);
});

test("a typed name inside an engine sentence is swapped for the generated label", () => {
  const facts = aiFacts(typedNames().plan, typedNames().config, typedNames().outlooks);
  for (const want of [
    "Why: TR1 Gold + Platinum takes 3 h 50 min plus the 30 minute buffer, so it has to roll at Wed 2:35 a.m.",
    "they have no stops or times yet: TR2 Silver + Bronze, TR1 Silver + Bronze. Fill in the route table.",
    "Second crew needed: no. Hours already planned: TR1 11.8, TR2 10.7, Petawawa walkways crew 3.7.",
    "\nPetawawa walkways has no minutes per stop: using 6 minutes each.",
  ]) assert.ok(facts.includes(want), want);
});

test("a typed name with a long dash or uneven spaces is still kept off the fact sheet", () => {
  const s = normalNight();
  const typed = "ZZTYPED  Elm \u2014 east   side";
  const first = s.plan.towns.petawawa.passes[0].units[0].routes[0];
  first.name = typed;
  s.plan.towns.petawawa.passes[0].reason = `${typed} takes 3 h 50 min.`;
  // The same sentence after the engine has tidied it: single spaces, the long dash already replaced.
  s.plan.towns.petawawa.statusReason = `${noDashes(typed.replace(/\s+/g, " "))} is the longest route.`;
  const facts = aiFacts(s.plan, s.config, s.outlooks);
  assert.doesNotMatch(facts, /ZZTYPED|Elm|east/);
  assert.match(facts, /Pass reason: TR1 Gold \+ Platinum takes 3 h 50 min\./);
  assert.match(facts, /Status reason: TR1 Gold \+ Platinum is the longest route\./);
});

test("a route name that is an everyday word never stays on the fact sheet as a name", () => {
  const s = normalNight();
  s.plan.towns.petawawa.passes[0].units[1].routes[0].name = "zzeveryday";
  s.plan.towns.petawawa.passes[0].reason = "Zzeveryday takes 3 h 30 min, and zzeveryday is the short one.";
  const facts = aiFacts(s.plan, s.config, s.outlooks);
  assert.doesNotMatch(facts, /zzeveryday/i);
  assert.match(facts, /Pass reason: TR2 Gold \+ Platinum takes 3 h 30 min, and TR2 Gold \+ Platinum is the short one\./);
});

test("a typed name that is the start of a generated label does not cut that label in two", () => {
  const s = normalNight();
  // TR2's night route was renamed to the first words of TR1's label. TR1's routes keep their starting names.
  s.plan.towns.petawawa.passes[0].units[1].routes[0].name = "TR1 Gold";
  s.plan.towns.petawawa.passes[0].reason = "TR1 Gold + Platinum takes 3 h 50 min and TR1 Gold takes 3 h 30 min.";
  const facts = aiFacts(s.plan, s.config, s.outlooks);
  assert.match(facts, /Pass reason: TR1 Gold \+ Platinum takes 3 h 50 min and TR2 Gold \+ Platinum takes 3 h 30 min\./);
});

test("the dispatch for the office still shows the typed names", () => {
  const s = typedNames();
  const office = dispatch(s);
  for (const name of [...Object.values(TYPED), TYPED_WALK]) assert.ok(office.includes(name), name);
  assert.ok(section(s, "Crew assignments").includes("1. ZZTYPED Maple Street run"));
});

test("a number typed into a route name is not a number the AI may use", () => {
  assert.deepEqual(check("Start with the 4417 loop.", typedNames()).problems, ["The number 4417 is not in the plan."]);
});

test("AI text written from the generated labels passes the check", () => {
  const text = "TR1 Gold + Platinum runs from 2:35 a.m. to 6:25 a.m. with 48 driveways, then TR1 Silver + Bronze from 6:30 a.m. "
    + "The Petawawa walkways crew starts at 3:05 a.m. with 22 stops.";
  assert.deepEqual(check(text, typedNames()).problems, []);
  assert.deepEqual(check(FAITHFUL, typedNames()).problems, []);
});

test("a note typed with a yard measurement never reaches the fact sheet", () => {
  const s = kitchenSink();
  const event = s.plan.towns.petawawa.event;
  assert.ok(event?.measured);
  // A saved plan could carry the note beside the measurement. The fact sheet prints the depth and the time only.
  Object.assign(event.measured, { note: "ZZTYPED measured beside the Example family's gate" });
  const facts = aiFacts(s.plan, s.config, s.outlooks);
  assert.match(facts, /Event measured at the yard: 6 cm at Tue Jan 12, 5:30 p\.m\./);
  assert.doesNotMatch(facts, /ZZTYPED|Example|gate/);
});

test("a plan the real engine builds from routes with typed names gives a fact sheet with none of them", () => {
  for (const down of [[], ["TR2"]]) {
    const config = fixtureConfig();
    config.routes.forEach((r, i) => { r.name = `ZZTYPED run ${i + 1} on Made Up Street`; });
    config.walkways.routes.forEach((w, i) => { w.name = `ZZTYPED paths ${i + 1} by Sample Court`; });
    // A heavy overnight event in both towns: on the breakdown set the engine writes a route name into its night window warning.
    const heavy = (town: TownId) => fixtureEvent({ town, startAt: fixtureAt("2027-01-12", "18:00"), hourlyCm: Array(12).fill(2) });
    const input = makeInput({ now: fixtureAt("2027-01-12", "16:00"), config, petawawa: [heavy("petawawa")], pembroke: [heavy("pembroke")], down });
    const plan = buildPlan(input);
    assert.match(JSON.stringify(plan), /ZZTYPED run \d+ on Made Up Street/);
    assert.match(dispatchText(plan, config, { outlooks: input.outlooks }), /ZZTYPED run \d+ on Made Up Street/);
    const facts = aiFacts(plan, config, input.outlooks);
    assert.doesNotMatch(facts, /ZZTYPED|Made Up Street|Sample Court/);
    assert.match(facts, /\nRoute (TR\d+M?|PET-[AB]|PEM-1) (Gold \+ Platinum|Gold|Silver \+ Bronze|Platinum only): /);
  }
});

// ---------------------------------------------------------------------------
// The guard on what the AI writes back
// ---------------------------------------------------------------------------

const FAITHFUL = "Petawawa is a go tonight. About 9 cm is expected between 9:00 p.m. and 4:00 a.m., well over the 3 cm Platinum trigger and the 5 cm Gold trigger. "
  + "TR1 and TR2 roll at 2:35 a.m. so Gold and Platinum are clear by 7 a.m., and there are 2 passes in all. Gusts could reach 45 km/h, so watch for drifting. "
  + "The event costs about $920. Pembroke stands down with 1 cm likely.";

test("a faithful paraphrase of the plan passes the check", () => {
  const got = check(FAITHFUL, normalNight());
  assert.deepEqual(got.problems, []);
  assert.equal(got.ok, true);
  assert.equal(got.text, FAITHFUL);
});

test("one invented number fails the check", () => {
  const got = check(FAITHFUL.replace("About 9 cm", "About 17 cm"), normalNight());
  assert.equal(got.ok, false);
  assert.deepEqual(got.problems, ["The number 17 is not in the plan."]);
});

test("one invented time fails the check", () => {
  const got = check(FAITHFUL.replace("roll at 2:35 a.m.", "roll at 4:15 a.m."), normalNight());
  assert.equal(got.ok, false);
  assert.deepEqual(got.problems, ["The time 4:15 a.m. is not in the plan."]);
});

test("one invented dollar amount fails the check", () => {
  const got = check(FAITHFUL.replace("$920", "$9,999"), normalNight());
  assert.equal(got.ok, false);
  assert.deepEqual(got.problems, ["The amount $9,999 is not in the plan."]);
});

test("a real time moved from morning to afternoon fails the check", () => {
  const got = check("Wheels roll at 2:35 p.m.", normalNight());
  assert.equal(got.ok, false);
  assert.deepEqual(got.problems, ["The time 2:35 p.m. is not in the plan."]);
});

test("a plan number dressed up as a dollar amount fails the check", () => {
  assert.deepEqual(check("About 9 cm is coming.", normalNight()).problems, []);
  assert.deepEqual(check("It will cost $9.", normalNight()).problems, ["The amount $9 is not in the plan."]);
});

test("an invented number written as a word fails the check", () => {
  const got = check("Expect seventeen cm by morning.", normalNight());
  assert.equal(got.ok, false);
  assert.equal(got.problems.length, 1);
  assert.match(got.problems[0], /seventeen/);
});

test("a number with its unit stuck on is still checked", () => {
  assert.deepEqual(check("About 9cm tonight, gusts 45km.", normalNight()).problems, []);
  assert.deepEqual(check("About 17cm tonight.", normalNight()).problems, ["The number 17 is not in the plan."]);
});

test("the same wrong number is reported once", () => {
  assert.deepEqual(check("17 cm tonight. Yes, 17 cm.", normalNight()).problems, ["The number 17 is not in the plan."]);
});

test("times are accepted in the forms people write them", () => {
  for (const text of ["Clear by 7 a.m.", "Clear by 7am.", "Clear by 7:00 a.m.", "Clear by 07:00.", "Wheels roll at 02:35.", "Wheels roll at 2:35am.", "Done about 3:50 p.m.", "Done about 15:50."]) {
    assert.deepEqual(check(text, normalNight()).problems, [], text);
  }
});

test("unit names, list markers and temperatures below zero are not mistaken for invented numbers", () => {
  const text = "1. TR1 and TR2 go out in Petawawa.\n2. The low is -16 C.\n3. PET-A is not in use.";
  assert.deepEqual(check(text, normalNight()).problems, []);
});

test("dashes are taken out of the AI text before it is used", () => {
  const got = check("Petawawa is a go — about 7–12 cm tonight.", normalNight());
  assert.equal(got.ok, true);
  assert.equal(got.text, "Petawawa is a go, about 7 to 12 cm tonight.");
});

test("the cleaned text comes back even when the check fails", () => {
  const got = check("  About 17 cm — maybe more.  ", normalNight());
  assert.equal(got.ok, false);
  assert.equal(got.text, "About 17 cm, maybe more.");
});

test("empty AI text fails the check", () => {
  assert.deepEqual(check("", normalNight()), { ok: false, text: "", problems: ["The AI text is empty."] });
  assert.deepEqual(check("   \n ", normalNight()), { ok: false, text: "", problems: ["The AI text is empty."] });
});

test("text with no numbers at all passes the check", () => {
  assert.deepEqual(check("Petawawa is a go tonight and Pembroke stands down.", normalNight()), { ok: true, text: "Petawawa is a go tonight and Pembroke stands down.", problems: [] });
});

test("a number from one plan is not accepted against another plan", () => {
  assert.deepEqual(check("TR1 is planned for 14.5 hours.", kitchenSink()).problems, []);
  assert.deepEqual(check("TR1 is planned for 14.5 hours.", daytime()).problems, ["The number 14.5 is not in the plan."]);
});

// ---------------------------------------------------------------------------
// Keeping addresses and money where they belong
// ---------------------------------------------------------------------------

const ADDRESS = /Example Lane|Sample Court|Placeholder Road/;

test("the group chat text built without the salt list carries no street address", () => {
  for (const [name, build] of SCENARIOS) {
    assert.doesNotMatch(dispatch(build()), ADDRESS, name);
    assert.doesNotMatch(dispatch(build(), { includeMoney: true }), ADDRESS, name);
  }
});

test("taking the salt addresses out drops the Salting list section and nothing else", () => {
  const all = sections(kitchenSink(), { saltList: SALT_LIST });
  const kept = withoutSaltAddresses(all);
  assert.deepEqual(kept.map((x) => x.title), all.map((x) => x.title).filter((t) => t !== "Salting list"));
  assert.deepEqual(kept, all.filter((x) => x.title !== "Salting list"));
  assert.ok(all.some((x) => x.lines.some((l) => ADDRESS.test(l))));
  assert.ok(!kept.some((x) => x.lines.some((l) => ADDRESS.test(l))));
});

test("the Salting list section is found whatever the case of its title", () => {
  const made = [{ title: " SALTING LIST ", lines: ["1 Made Up Street (made-up stop)"] }, { title: "Status", lines: ["Petawawa: GO"] }];
  assert.deepEqual(withoutSaltAddresses(made), [{ title: "Status", lines: ["Petawawa: GO"] }]);
});

test("taking the salt addresses out of sections that are not a list gives an empty list", () => {
  assert.deepEqual(withoutSaltAddresses(null as unknown as []), []);
});

test("old group chat text loses its salting list and keeps every other part", () => {
  for (const [name, build] of [["everything at once", kitchenSink], ["ice without snow", iceOnly]] as const) {
    const s = build();
    const old = dispatch(s, { saltList: SALT_LIST });
    assert.match(old, ADDRESS, name);
    const cut = textWithoutSaltList(old);
    assert.doesNotMatch(cut, ADDRESS, name);
    assert.doesNotMatch(cut, /SALTING LIST|SALT CALL$|Salt add-on customers/m, name);
    assert.match(cut, /\n\nSAFETY NOTES\n/, name);
    assert.match(cut, /\n\nRISKS\n/, name);
    assert.doesNotMatch(cut, /\n\n\n/, name);
    // Exactly the lines of the salting list are gone, in the same order.
    const saltLines = ["SALTING LIST", ...section(s, "Salting list", { saltList: SALT_LIST })];
    const body = (text: string) => text.split("\n").filter((l) => l !== "");
    const expected = body(old);
    expected.splice(expected.indexOf("SALTING LIST"), saltLines.length);
    assert.deepEqual(body(cut), expected, name);
  }
});

test("a salting list at the very end of the text is cut too", () => {
  const old = ["SNOW EVENT DISPATCH", "Made Tue Jan 12, 6:00 p.m.", "", "STATUS", "Petawawa: GO", "", "SALTING LIST", "Petawawa: SALT CALL", "Salt add-on customers: 1", "1 Made Up Street (made-up stop)", "", "Pembroke: no salt call"].join("\n");
  assert.equal(textWithoutSaltList(old), ["SNOW EVENT DISPATCH", "Made Tue Jan 12, 6:00 p.m.", "", "STATUS", "Petawawa: GO"].join("\n"));
});

test("text with no salting list comes back unchanged", () => {
  const quiet = dispatch(allQuiet());
  assert.equal(textWithoutSaltList(quiet), quiet);
  assert.equal(textWithoutSaltList(""), "");
});

test("the crew sections carry no Money section and no dollar amount", () => {
  for (const [name, build] of SCENARIOS) {
    const crew = sectionsWithoutMoney(sections(build(), { saltList: SALT_LIST }));
    assert.ok(!crew.some((x) => /^money/i.test(x.title)), name);
    for (const sec of crew) for (const line of sec.lines) assert.doesNotMatch(line, /\$/, name);
  }
});

test("the crew sections follow the same money rule as the group chat text", () => {
  const s = normalNight();
  s.plan.assumptions = ["TR1 has no blower depth limit for wet snow: using 15 cm.", "TR1 has no operator cost per hour: left out of the event cost.", "Salt has no price per application: salt revenue is left out."];
  s.plan.towns.petawawa.flags.push({ level: "warn", code: "MADE_UP", text: "On-call booking could bring in $300 tonight.", why: "6 stops still fit.", town: "petawawa" });
  s.plan.towns.petawawa.flags.push({ level: "warn", code: "MADE_UP", text: "TR2 is close to its shift limit.", why: "Overtime would cost $45 an hour.", town: "petawawa" });
  const crew = sectionsWithoutMoney(sections(s, { saltList: SALT_LIST }));
  const all = crew.flatMap((x) => x.lines).join("\n");
  assert.doesNotMatch(all, /\$/);
  assert.doesNotMatch(all, /On-call booking could bring in|6 stops still fit|Overtime would cost|operator cost|price per application/);
  assert.ok(all.includes("WARNING, Petawawa: TR2 is close to its shift limit."));
  assert.deepEqual(crew.find((x) => x.title === "Assumptions")?.lines, ["TR1 has no blower depth limit for wet snow: using 15 cm."]);
  // Line for line, it is what the group chat text says.
  const body = dispatch(s, { saltList: SALT_LIST }).split("\n").filter((l) => l !== "").slice(2);
  assert.deepEqual(crew.flatMap((x) => [x.title.toUpperCase(), ...x.lines]), body);
});

test("the crew sections keep the salt stops: the crew sheet is where they belong", () => {
  const crew = sectionsWithoutMoney(sections(kitchenSink(), { saltList: SALT_LIST }));
  const salt = crew.find((x) => x.title === "Salting list")?.lines ?? [];
  for (const stop of [...SALT_LIST.petawawa, ...SALT_LIST.pembroke]) assert.ok(salt.includes(stop), stop);
});

test("a section left with nothing but money lines is dropped from the crew sections", () => {
  const made = [
    { title: "Assumptions", lines: ["TR1 has no fuel cost per hour: left out of the event cost."] },
    { title: "Money and more", lines: ["Anything at all"] },
    { title: "Status", lines: ["Petawawa: GO", "A made-up extra costs $5."] },
  ];
  assert.deepEqual(sectionsWithoutMoney(made), [{ title: "Status", lines: ["Petawawa: GO"] }]);
});

test("crew sections that are not well formed are left out instead of crashing", () => {
  const made = [null, { title: 5, lines: [] }, { title: "Status", lines: "no" }, { title: "Times", lines: ["Roll 9:00 p.m.", 7] }] as unknown as { title: string; lines: string[] }[];
  assert.deepEqual(sectionsWithoutMoney(made), [{ title: "Times", lines: ["Roll 9:00 p.m."] }]);
  assert.deepEqual(sectionsWithoutMoney(undefined as unknown as []), []);
});
