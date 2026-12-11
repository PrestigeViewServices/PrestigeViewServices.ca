import { test } from "node:test";
import assert from "node:assert/strict";

import type { Config, HourPoint, Measurement, SnowEvent, SourceSeries, TownId, TownOutlook, WeatherAlert } from "../lib/pass-advisor/types";
import { DEFAULT_CONFIG, cloneConfig } from "../lib/pass-advisor/defaults";
import { HOUR, MINUTE } from "../lib/pass-advisor/time";
import { buildPlan } from "../lib/pass-advisor/engine";
import {
  WEATHER_FIXED, blendHours, blendTotals, buildOutlook, cleanHours, detectEvents, eventId, followUpChance, lookBackFrom,
  measuredTotalFor, snowBefore, snowTypeFrom,
} from "../lib/pass-advisor/weather-shared";
import { makeConfig, makeOutlook } from "./fixtures/pass-advisor-config";

// Everything here is made up. NOW is 6:00 p.m. Eastern on a made-up January evening.
const NOW = Date.UTC(2027, 0, 12, 23);
const CONFIG: Config = cloneConfig(DEFAULT_CONFIG);
/** The instant `h` hours after NOW (negative is before). */
const at = (h: number): number => NOW + h * HOUR;

/** One forecast hour: cold, calm and dry unless told otherwise. */
function hour(t: number, over: Partial<HourPoint> = {}): HourPoint {
  return { t, tempC: -5, snowCm: 0, rainMm: 0, freezingRainMm: 0, icePelletsMm: 0, precipMm: null, windKph: 10, gustKph: 20, ...over };
}

/** A run of hours starting `fromHour` hours after NOW. A plain number is that hour's snow in cm. */
function run(fromHour: number, items: (number | Partial<HourPoint>)[], base: Partial<HourPoint> = {}): HourPoint[] {
  return items.map((item, i) => hour(at(fromHour + i), { ...base, ...(typeof item === "number" ? { snowCm: item } : item) }));
}

function src(primary: boolean, hours: HourPoint[], over: Partial<SourceSeries> = {}): SourceSeries {
  return {
    source: primary ? "made-up-a" : "made-up-b",
    label: primary ? "Made-up Model A" : "Made-up Model B",
    primary, town: "petawawa", fetchedAt: NOW - 30 * MINUTE, modelRunAt: null, hours, ...over,
  };
}
const A = (hours: HourPoint[], over: Partial<SourceSeries> = {}) => src(true, hours, over);
const B = (hours: HourPoint[], over: Partial<SourceSeries> = {}) => src(false, hours, over);

function outlook(series: SourceSeries[], over: { now?: number; town?: TownId; config?: Config; alerts?: WeatherAlert[]; measurements?: Measurement[]; earliestAt?: number | null } = {}): TownOutlook {
  return buildOutlook({ now: NOW, town: "petawawa", config: CONFIG, series, alerts: [], measurements: [], ...over });
}
/** The only event of an outlook. Fails the test when there is not exactly one. */
function onlyEvent(o: TownOutlook): SnowEvent {
  assert.equal(o.events.length, 1, "expected exactly one event");
  return o.events[0];
}
const total = (xs: { cm: number }[]): number => xs.reduce((s, x) => s + x.cm, 0);

// ---------------------------------------------------------------------------
// Event windows
// ---------------------------------------------------------------------------

test("snow hours with a gap of mergeGapHours or less are one event and the gap hours belong to it", () => {
  const e = onlyEvent(outlook([A(run(2, [1, 1, 0, 0, 0, 1, 1]))]));
  assert.equal(e.startAt, at(2));
  assert.equal(e.endAt, at(9));
  assert.equal(e.durationHours, 7);
  assert.deepEqual(e.hourly.map((h) => h.cm), [1, 1, 0, 0, 0, 1, 1]);
});

test("a gap longer than mergeGapHours makes two events", () => {
  const o = outlook([A(run(2, [1, 1, 0, 0, 0, 0, 1, 1]))]);
  assert.deepEqual(o.events.map((e) => [e.startAt, e.endAt]), [[at(2), at(4)], [at(8), at(10)]]);
});

test("hours missing from the data count as gap hours when events are merged", () => {
  const hours = [...run(2, [1, 1]), ...run(9, [1, 1])];
  assert.equal(outlook([A(hours)]).events.length, 2);
});

test("a trace under minEventCm is not an event", () => {
  assert.equal(outlook([A(run(2, [0.2, 0.2]))]).events.length, 0);
});

test("snow that adds up to exactly minEventCm is an event", () => {
  assert.equal(onlyEvent(outlook([A(run(2, [0.3, 0.2]))])).totalCm.likely, 0.5);
});

test("the event window uses the larger source each hour so either source can start or end it", () => {
  const e = onlyEvent(outlook([A(run(2, [1, 1, 1, 0, 0])), B(run(2, [0, 1, 1, 1, 1]))]));
  assert.equal(e.startAt, at(2));
  assert.equal(e.endAt, at(7));
});

test("an event that ended more than 24 hours before now is dropped", () => {
  const old = [{ t: at(-30), snowCm: 2 }, { t: at(-29), snowCm: 2 }];
  assert.deepEqual(detectEvents(old, NOW, CONFIG.rules), []);
});

test("an event that ended exactly 24 hours before now is still listed", () => {
  const edge = [{ t: at(-26), snowCm: 2 }, { t: at(-25), snowCm: 2 }];
  assert.deepEqual(detectEvents(edge, NOW, CONFIG.rules), [{ startAt: at(-26), endAt: at(-24), unionCm: 4 }]);
});

test("the outlook ignores hours older than 24 hours and keeps a recent event", () => {
  const o = outlook([A([...run(-30, [2, 2, 2]), ...run(-6, [1, 1, 1])])]);
  const e = onlyEvent(o);
  assert.equal(e.startAt, at(-6));
  assert.equal(e.ongoing, false);
  assert.equal(e.fallenCm, 3);
  assert.equal(e.toGoCm, 0);
});

test("a storm that began more than 24 hours ago is picked up from 24 hours back", () => {
  const e = onlyEvent(outlook([A(run(-26, [1, 1, 1, 1, 1]))]));
  assert.equal(e.startAt, at(-24));
  assert.equal(e.totalCm.likely, 3);
});

test("snow past the horizon is not planned yet", () => {
  assert.equal(outlook([A(run(CONFIG.rules.horizonHours, [3, 3]))]).events.length, 0);
});

test("ongoing is true only while now is inside the event", () => {
  assert.equal(onlyEvent(outlook([A(run(-2, [1, 1, 1, 1]))])).ongoing, true);
  assert.equal(onlyEvent(outlook([A(run(1, [1, 1, 1, 1]))])).ongoing, false);
});

// ---------------------------------------------------------------------------
// Totals, the plan number and the plan basis
// ---------------------------------------------------------------------------

test("with two sources low is the smaller total, high the larger and likely their mean", () => {
  const e = onlyEvent(outlook([A(run(2, [1, 1, 1, 1, 1, 1])), B(run(2, [1, 1, 1, 1, 1, 2]))]));
  assert.deepEqual(e.totalCm, { low: 6, likely: 6.5, high: 7 });
  assert.equal(e.spreadCm, 1);
  assert.deepEqual(e.sources, [
    { source: "made-up-a", label: "Made-up Model A", primary: true, totalCm: 6 },
    { source: "made-up-b", label: "Made-up Model B", primary: false, totalCm: 7 },
  ]);
});

test("with one source the range is likely plus or minus the single source band", () => {
  const e = onlyEvent(outlook([A(run(2, [1, 1, 1, 1, 1, 1]))]));
  assert.deepEqual(e.totalCm, { low: 3.9, likely: 6, high: 8.1 });
  assert.equal(e.spreadCm, 4.2);
  assert.equal(e.planCm, 6);
  assert.equal(e.disagree, false);
});

test("sources at 4 and 9 cm disagree, so the plan is the higher 9 cm at low confidence", () => {
  const e = onlyEvent(outlook([A(run(2, [1, 1, 1, 1])), B(run(2, [2, 2, 2, 3]))]));
  assert.equal(e.disagree, true);
  assert.equal(e.planCm, 9);
  assert.deepEqual(e.totalCm, { low: 4, likely: 6.5, high: 9 });
  assert.equal(e.confidence.score, 40);
  assert.equal(e.confidence.level, "low");
  assert.equal(e.planBasis, "Sources disagree (4.0 cm and 9.0 cm): planning for the higher, 9.0 cm.");
});

test("when sources disagree the hourly plan is the higher source's own hours", () => {
  const e = onlyEvent(outlook([A(run(2, [1, 1, 1, 1])), B(run(2, [2, 2, 2, 3]))]));
  assert.deepEqual(e.hourly.map((h) => h.cm), [2, 2, 2, 3]);
});

test("sources at 6 and 7 cm do not disagree and the plan is their mean", () => {
  const e = onlyEvent(outlook([A(run(2, [1, 1, 1, 1, 1, 1])), B(run(2, [1, 1, 1, 1, 1, 2]))]));
  assert.equal(e.disagree, false);
  assert.equal(e.planCm, 6.5);
  assert.deepEqual(e.hourly.map((h) => h.cm), [1, 1, 1, 1, 1, 1.5]);
  assert.equal(e.planBasis, "Two sources agree (6.0 cm and 7.0 cm): planning for the middle, 6.5 cm.");
  assert.equal(e.confidence.level, "high");
});

test("a wide gap that is a small share of the larger total is not a disagreement", () => {
  // 3 cm apart, but only a fifth of the larger total: under disagreeShare.
  assert.equal(blendTotals([12, 15], CONFIG.rules.confidence).disagree, false);
});

test("a large share that is under disagreeCm apart is not a disagreement", () => {
  assert.equal(blendTotals([1, 3], CONFIG.rules.confidence).disagree, false);
});

test("the disagreement thresholds are read from the config", () => {
  const config = cloneConfig(CONFIG);
  config.rules.confidence.disagreeCm = 1;
  config.rules.confidence.disagreeShare = 0.1;
  const e = onlyEvent(outlook([A(run(2, [1, 1, 1, 1, 1, 1])), B(run(2, [1, 1, 1, 1, 1, 2]))], { config }));
  assert.equal(e.disagree, true);
  assert.equal(e.planCm, 7);
});

test("a source with no hours inside an event is left out of it rather than counted as zero", () => {
  // The second opinion stops before the snow starts.
  const o = outlook([A(run(0, [0, 0, 0, 0, 2, 2, 2])), B(run(0, [0, 0, 0]))]);
  const e = onlyEvent(o);
  assert.equal(o.missingSecondOpinion, false);
  assert.equal(e.sources.length, 1);
  assert.equal(e.disagree, false);
  assert.equal(e.planCm, 6);
});

test("the hourly plan adds up to planCm", () => {
  const e = onlyEvent(outlook([A(run(2, [0.3, 1.1, 0.7, 2.2])), B(run(2, [0.4, 1.4, 1.0, 2.5]))]));
  assert.ok(Math.abs(total(e.hourly) - e.planCm) < 0.06);
});

test("fallen and still to go split the plan number at now", () => {
  const e = onlyEvent(outlook([A(run(-2, [1, 2, 3, 4]))]));
  assert.equal(e.fallenCm, 3);
  assert.equal(e.toGoCm, 7);
});

test("snow in the current hour is taken to fall evenly through the hour", () => {
  const e = onlyEvent(outlook([A(run(-2, [1, 2, 3, 4]))], { now: NOW + 30 * MINUTE }));
  assert.equal(e.fallenCm, 4.5);
  assert.equal(e.toGoCm, 5.5);
});

test("the peak rate is the largest hourly value and its hour", () => {
  const e = onlyEvent(outlook([A(run(2, [1, 2.5, 4, 1.5]))]));
  assert.equal(e.peakRateCmH, 4);
  assert.equal(e.peakAt, at(4));
});

// ---------------------------------------------------------------------------
// Measured beats forecast
// ---------------------------------------------------------------------------

test("a yard measurement replaces the forecast up to that time and the hourly plan still adds up to planCm", () => {
  const measurements: Measurement[] = [{ town: "petawawa", at: at(-1), cm: 7 }];
  const e = onlyEvent(outlook([A(run(-5, [1.5, 1.5, 1.5, 1.5, 1.5, 1.5]))], { measurements }));
  assert.deepEqual(e.measured, { cm: 7, at: at(-1) });
  assert.equal(e.planCm, 10);
  assert.deepEqual(e.hourly.map((h) => h.cm), [1.75, 1.75, 1.75, 1.75, 1.5, 1.5]);
  assert.equal(total(e.hourly), e.planCm);
  assert.equal(e.fallenCm, 8.5);
  assert.equal(e.toGoCm, 1.5);
  assert.equal(e.planBasis, "Measured 7.0 cm at the yard at 5:00 p.m., plus 3.0 cm still forecast: 10.0 cm.");
});

test("a measurement does not change the forecast range", () => {
  const measurements: Measurement[] = [{ town: "petawawa", at: at(-1), cm: 7 }];
  const e = onlyEvent(outlook([A(run(-5, [1.5, 1.5, 1.5, 1.5, 1.5, 1.5]))], { measurements }));
  assert.equal(e.totalCm.likely, 9);
});

test("a measurement part way through an hour keeps the rest of that hour as forecast", () => {
  const measurements: Measurement[] = [{ town: "petawawa", at: at(-1) + 10 * MINUTE, cm: 5 }];
  const e = onlyEvent(outlook([A(run(-5, [1.5, 1.5, 1.5, 1.5, 1.5, 1.5]))], { measurements }));
  // Forecast before the measurement was 6.25 cm, after it 2.75 cm.
  assert.equal(e.planCm, 7.8);
  assert.deepEqual(e.hourly.map((h) => h.cm), [1.2, 1.2, 1.2, 1.2, 1.45, 1.5]);
  assert.ok(Math.abs(total(e.hourly) - e.planCm) < 0.06);
});

test("a measurement taken where no snow was forecast yet goes into the event as measured snow", () => {
  const measurements: Measurement[] = [{ town: "petawawa", at: NOW, cm: 2 }];
  const e = onlyEvent(outlook([A(run(1, [1, 1, 1]))], { measurements }));
  assert.equal(e.planCm, 5);
  assert.deepEqual(e.hourly.map((h) => h.cm), [3, 1, 1]);
  assert.equal(e.fallenCm, 2);
  assert.equal(e.toGoCm, 3);
});

test("the latest measurement for this town wins and other towns are ignored", () => {
  const measurements: Measurement[] = [
    { town: "petawawa", at: at(-3), cm: 1 },
    { town: "petawawa", at: at(-1), cm: 7 },
    { town: "pembroke", at: NOW, cm: 20 },
  ];
  const e = onlyEvent(outlook([A(run(-5, [1.5, 1.5, 1.5, 1.5, 1.5, 1.5]))], { measurements }));
  assert.deepEqual(e.measured, { cm: 7, at: at(-1) });
});

test("a measurement more than 6 hours after the event ended is not used", () => {
  const measurements: Measurement[] = [{ town: "petawawa", at: at(-1), cm: 7 }];
  const e = onlyEvent(outlook([A(run(-12, [1, 1, 1, 1]))], { measurements }));
  assert.equal(e.measured, null);
  assert.equal(e.planCm, 4);
});

test("a measurement after the snow has ended becomes the whole plan number", () => {
  const measurements: Measurement[] = [{ town: "petawawa", at: at(-1), cm: 6 }];
  const e = onlyEvent(outlook([A(run(-6, [1, 1, 1, 1]))], { measurements }));
  assert.equal(e.planCm, 6);
  assert.equal(e.toGoCm, 0);
  assert.equal(total(e.hourly), 6);
  assert.equal(e.planBasis, "Measured 6.0 cm at the yard at 5:00 p.m., with no more snow forecast: 6.0 cm.");
});

test("when sources disagree a measurement is topped up with the higher source's remaining hours", () => {
  const measurements: Measurement[] = [{ town: "petawawa", at: NOW, cm: 5 }];
  const e = onlyEvent(outlook([A(run(-2, [1, 1, 1, 1])), B(run(-2, [2, 2, 2, 3]))], { measurements }));
  assert.equal(e.disagree, true);
  assert.equal(e.planCm, 10);
  assert.equal(e.planBasis, "Measured 5.0 cm at the yard at 6:00 p.m., plus 5.0 cm still forecast on the higher of two sources that disagree: 10.0 cm.");
});

test("a later measurement that reads lower does not bring the total down, and the plan says so", () => {
  const measurements: Measurement[] = [
    { town: "petawawa", at: at(-3), cm: 7 },
    { town: "petawawa", at: at(-1), cm: 2 },
  ];
  const e = onlyEvent(outlook([A(run(-5, [1.5, 1.5, 1.5, 1.5, 1.5, 1.5]))], { measurements }));
  // The 7 cm at 3:00 p.m. stands, plus the four forecast hours after it.
  assert.deepEqual(e.measured, { cm: 7, at: at(-3) });
  assert.equal(e.planCm, 13);
  assert.ok(e.fallenCm >= 7, "what has fallen is never less than the earlier measured total");
  assert.equal(
    e.planBasis,
    "Measured 7.0 cm at the yard at 3:00 p.m., plus 6.0 cm still forecast: 13.0 cm. The 2.0 cm typed at 5:00 p.m. is not used: it is less than that earlier measurement, and the total since the snow began cannot go down. Measure the full depth on a spot nobody has cleared."
  );
});

test("a later measurement that reads the same or higher is the new total and nothing is set aside", () => {
  const win = { startAt: at(-5), endAt: at(1) };
  const same = measuredTotalFor([{ town: "petawawa", at: at(-3), cm: 7 }, { town: "petawawa", at: at(-1), cm: 7 }], "petawawa", win, NOW);
  assert.deepEqual(same, { used: { town: "petawawa", at: at(-1), cm: 7 }, ignored: null });
  const higher = measuredTotalFor([{ town: "petawawa", at: at(-3), cm: 7 }, { town: "petawawa", at: at(-1), cm: 9 }], "petawawa", win, NOW);
  assert.equal(higher?.used.cm, 9);
  assert.equal(higher?.ignored, null);
});

test("of several earlier measurements the highest one stands against a lower newest one", () => {
  const win = { startAt: at(-8), endAt: at(1) };
  const measurements: Measurement[] = [
    { town: "petawawa", at: at(-6), cm: 3 },
    { town: "petawawa", at: at(-4), cm: 8 },
    { town: "petawawa", at: at(-2), cm: 6 },
    { town: "petawawa", at: at(-1), cm: 2 },
    { town: "pembroke", at: at(-3), cm: 30 },
  ];
  const result = measuredTotalFor(measurements, "petawawa", win, NOW);
  assert.deepEqual(result?.used, { town: "petawawa", at: at(-4), cm: 8 });
  assert.deepEqual(result?.ignored, { town: "petawawa", at: at(-1), cm: 2 });
});

test("an old measurement from long before the event does not stand against a new one", () => {
  const win = { startAt: at(-5), endAt: at(1) };
  const longBefore = at(-5 - WEATHER_FIXED.measurementBeforeHours - 1);
  const result = measuredTotalFor([{ town: "petawawa", at: longBefore, cm: 20 }, { town: "petawawa", at: at(-1), cm: 2 }], "petawawa", win, NOW);
  assert.equal(result?.used.cm, 2);
  assert.equal(result?.ignored, null);
});

test("with no measurement for the event there is no measured total", () => {
  assert.equal(measuredTotalFor([], "petawawa", { startAt: at(-5), endAt: at(1) }, NOW), null);
  assert.equal(measuredTotalFor(null, "petawawa", { startAt: at(-5), endAt: at(1) }, NOW), null);
});

// ---------------------------------------------------------------------------
// A look-back that reaches to the open storm's start
// ---------------------------------------------------------------------------

test("with no open storm the look-back is the last 24 hours", () => {
  assert.equal(lookBackFrom(NOW), at(-24));
  assert.equal(lookBackFrom(NOW + 20 * MINUTE), at(-24));
  assert.equal(lookBackFrom(NOW, null), at(-24));
});

test("an open storm that began earlier pulls the look-back to its start hour", () => {
  assert.equal(lookBackFrom(NOW, at(-40)), at(-40));
  assert.equal(lookBackFrom(NOW, at(-40) + 25 * MINUTE), at(-40));
});

test("a storm that began inside the last 24 hours leaves the look-back alone, and the look-back never passes 96 hours", () => {
  assert.equal(lookBackFrom(NOW, at(-5)), at(-24));
  assert.equal(lookBackFrom(NOW, at(3)), at(-24));
  assert.equal(lookBackFrom(NOW, at(-200)), at(-WEATHER_FIXED.maxLookbackHours));
});

/** A made-up 40 hour snowfall: half a centimetre an hour, starting ten hours before NOW. */
const LONG_STORM_START = at(-10);
const longStorm = (): SourceSeries[] => [A(run(-12, [0, 0, ...Array.from({ length: 40 }, () => 0.5), 0, 0, 0, 0, 0, 0]))];

test("a 40 hour storm keeps one event id on every hourly check when the storm's start is passed in", () => {
  const ids = new Set<string>();
  const starts = new Set<number>();
  for (let k = 0; k <= 45; k++) {
    const o = outlook(longStorm(), { now: at(k), earliestAt: LONG_STORM_START });
    assert.equal(o.events.length, 1, `one event at hour ${k}`);
    ids.add(o.events[0].id);
    starts.add(o.events[0].startAt);
  }
  assert.deepEqual([...ids], [eventId("petawawa", LONG_STORM_START, CONFIG.timezone)]);
  assert.deepEqual([...starts], [LONG_STORM_START]);
});

test("the same storm without its start passed in changes id once its first hours are more than a day old", () => {
  const before = onlyEvent(outlook(longStorm(), { now: at(14) }));
  const after = onlyEvent(outlook(longStorm(), { now: at(16) }));
  assert.equal(before.id, eventId("petawawa", LONG_STORM_START, CONFIG.timezone));
  assert.notEqual(after.id, before.id);
});

test("a long storm's total keeps the snow from its first hours", () => {
  const e = onlyEvent(outlook(longStorm(), { now: at(28), earliestAt: LONG_STORM_START }));
  assert.equal(e.totalCm.likely, 20);
  assert.equal(e.fallenCm, 19);
});

test("a town whose passes are all done does not go back to GO 25 hours after the snow began", () => {
  const config = makeConfig();
  const stormStart = at(-20);
  const series = [A(run(-22, [0, 0, 2, 2, 2, 2, 2, 2, 0, 0, 0]))];
  const planAt = (now: number, donePassIds: string[]) => {
    const petawawa = buildOutlook({ now, town: "petawawa", config, series, alerts: [], measurements: [], earliestAt: stormStart });
    const plan = buildPlan({
      now, config, outlooks: { petawawa, pembroke: makeOutlook("pembroke") },
      down: [], donePassIds, onCall: [], saltCustomers: { petawawa: 0, pembroke: 0 },
    });
    return { event: petawawa.events[0], town: plan.towns.petawawa };
  };

  const first = planAt(NOW, []);
  const passIds = first.town.passes.map((p) => p.id);
  assert.ok(passIds.length > 0, "the made-up storm has passes to do");
  assert.equal(planAt(NOW, passIds).town.status, "STAND_DOWN");

  // Hours 24 to 30 after the first flake: the snow ended long ago and everything is ticked.
  for (let k = 4; k <= 10; k++) {
    const later = planAt(at(k), passIds);
    assert.equal(later.event?.id, first.event.id, `same event id at hour ${k}`);
    assert.notEqual(later.town.status, "GO", `not GO at hour ${k}`);
    assert.equal(later.town.passes.filter((p) => !p.done).length, 0, `nothing left to do at hour ${k}`);
  }
});

// ---------------------------------------------------------------------------
// Snow type
// ---------------------------------------------------------------------------

test("cold snow with no ratio known is dry", () => {
  const e = onlyEvent(outlook([A(run(2, [2, 2, 2], { tempC: -10 }))]));
  assert.equal(e.snowType, "dry");
  assert.equal(e.meanTempC, -10);
  assert.equal(e.slr, null);
});

test("snow between the dry and wet temperatures is average", () => {
  assert.equal(onlyEvent(outlook([A(run(2, [2, 2, 2], { tempC: -5 }))])).snowType, "average");
});

test("snow near freezing is wet", () => {
  assert.equal(onlyEvent(outlook([A(run(2, [2, 2, 2], { tempC: -1 }))])).snowType, "wet");
});

test("the mean temperature is weighted by how much snow falls in each hour", () => {
  const e = onlyEvent(outlook([A(run(2, [{ snowCm: 1, tempC: -10 }, { snowCm: 3, tempC: -2 }]))]));
  assert.equal(e.meanTempC, -4);
});

test("each hour's temperature is the mean of the two sources", () => {
  const e = onlyEvent(outlook([A(run(2, [2, 2], { tempC: -10 })), B(run(2, [2, 2], { tempC: -6 }))]));
  assert.equal(e.meanTempC, -8);
});

test("a high snow to liquid ratio with no temperature is dry", () => {
  const e = onlyEvent(outlook([A(run(2, [1.6, 1.6], { tempC: null, precipMm: 1 }))]));
  assert.equal(e.slr, 16);
  assert.equal(e.meanTempC, null);
  assert.equal(e.snowType, "dry");
});

test("a middling snow to liquid ratio is average", () => {
  const e = onlyEvent(outlook([A(run(2, [1, 1], { tempC: null, precipMm: 1 }))]));
  assert.equal(e.slr, 10);
  assert.equal(e.snowType, "average");
});

test("a low snow to liquid ratio is wet", () => {
  const e = onlyEvent(outlook([A(run(2, [0.7, 0.7], { tempC: null, precipMm: 1 }))]));
  assert.equal(e.slr, 7);
  assert.equal(e.snowType, "wet");
});

test("hours with rain are left out of the snow to liquid ratio", () => {
  const e = onlyEvent(outlook([A(run(2, [
    { snowCm: 1.6, precipMm: 1 },
    { snowCm: 0.5, precipMm: 5, rainMm: 4.5 },
  ], { tempC: null }))]));
  assert.equal(e.slr, 16);
});

test("when temperature and ratio point different ways the wetter type wins", () => {
  const rules = CONFIG.rules.snowType;
  assert.equal(snowTypeFrom(-10, 7, rules), "wet");
  assert.equal(snowTypeFrom(-1, 16, rules), "wet");
  assert.equal(snowTypeFrom(-10, 10, rules), "average");
  assert.equal(snowTypeFrom(-5, 16, rules), "average");
});

test("a cold event with a wet ratio is planned as wet snow", () => {
  const e = onlyEvent(outlook([A(run(2, [0.7, 0.7], { tempC: -10, precipMm: 1 }))]));
  assert.equal(e.snowType, "wet");
});

test("with neither temperature nor ratio the snow type is average", () => {
  assert.equal(snowTypeFrom(null, null, CONFIG.rules.snowType), "average");
  assert.equal(onlyEvent(outlook([A(run(2, [2, 2], { tempC: null }))])).snowType, "average");
});

test("the snow type boundaries are inclusive", () => {
  const rules = CONFIG.rules.snowType;
  assert.equal(snowTypeFrom(rules.dryAtOrBelowC, null, rules), "dry");
  assert.equal(snowTypeFrom(rules.wetAtOrAboveC, null, rules), "wet");
  assert.equal(snowTypeFrom(null, rules.drySlr, rules), "dry");
  assert.equal(snowTypeFrom(null, rules.wetSlr, rules), "wet");
});

// ---------------------------------------------------------------------------
// Wind and drifting
// ---------------------------------------------------------------------------

const drySnow = (gusts: number[], cmEach = 2): HourPoint[] =>
  run(2, gusts.map((gustKph) => ({ snowCm: cmEach, gustKph, windKph: gustKph - 15 })), { tempC: -10 });

test("dry snow with gusts under the drift threshold does not drift", () => {
  const e = onlyEvent(outlook([A(drySnow([30, 30, 30]))]));
  assert.equal(e.wind.drift, "none");
  assert.equal(e.wind.windDropsAt, null);
  assert.equal(e.wind.maxGustKph, 30);
  assert.equal(e.wind.maxWindKph, 15);
});

test("dry snow with gusts at the drift threshold may drift", () => {
  assert.equal(onlyEvent(outlook([A(drySnow([40, 45, 30]))])).wind.drift, "possible");
});

test("dry snow with gusts at the likely threshold is likely to drift", () => {
  assert.equal(onlyEvent(outlook([A(drySnow([40, 50, 30]))])).wind.drift, "likely");
});

test("wet snow does not drift however hard it blows", () => {
  const hours = run(2, [2, 2, 2], { tempC: -1, gustKph: 70 });
  assert.equal(onlyEvent(outlook([A(hours)])).wind.drift, "none");
});

test("too little snow does not drift", () => {
  assert.equal(onlyEvent(outlook([A(drySnow([55, 55, 55], 1))])).wind.drift, "none");
});

test("the strongest gust is the larger of the two sources", () => {
  const e = onlyEvent(outlook([A(drySnow([30, 30, 30])), B(drySnow([30, 52, 30]))]));
  assert.equal(e.wind.maxGustKph, 52);
  assert.equal(e.wind.drift, "likely");
});

test("gusts in the 12 hours after the snow ends still count for drifting", () => {
  const hours = [...drySnow([20, 20, 20]), ...run(5, [0, 0, 0, 0], { gustKph: 55 }), ...run(9, [0, 0, 0], { gustKph: 20 })];
  const e = onlyEvent(outlook([A(hours)]));
  assert.equal(e.wind.drift, "likely");
  assert.equal(e.wind.windDropsAt, at(9));
});

test("the wind has dropped at the first hour gusts stay under the threshold for three hours", () => {
  const snow = drySnow([45, 45, 50, 55, 50, 45]);
  // A two hour lull at hours 9 and 10 is not enough: the wind comes back at hour 11.
  const after = run(8, [0, 0, 0, 0, 0, 0, 0], {}).map((h, i) => ({ ...h, gustKph: [42, 38, 36, 41, 35, 30, 25][i] }));
  const e = onlyEvent(outlook([A([...snow, ...after])]));
  assert.equal(e.wind.windDropsAt, at(12));
});

test("gusts that are under the threshold right to the end of the data count as dropped", () => {
  const snow = drySnow([45, 55, 45]);
  const after = run(5, [0, 0], {}).map((h, i) => ({ ...h, gustKph: [35, 30][i] }));
  const e = onlyEvent(outlook([A([...snow, ...after])]));
  assert.equal(e.wind.windDropsAt, at(5));
});

test("when gusts never fall under the threshold inside the data there is no wind drop time", () => {
  const e = onlyEvent(outlook([A(drySnow([45, 55, 45, 45]))]));
  assert.equal(e.wind.drift, "likely");
  assert.equal(e.wind.windDropsAt, null);
});

// ---------------------------------------------------------------------------
// Ice
// ---------------------------------------------------------------------------

test("rain after the first snow inside the event is a changeover and counts as rain on snow", () => {
  const hours = run(2, [2, 2, { snowCm: 0.5, rainMm: 1 }, { rainMm: 2 }, { rainMm: 0.5 }], { tempC: 1 });
  const e = onlyEvent(outlook([A(hours)]));
  assert.equal(e.endAt, at(5));
  assert.equal(e.ice.changeover, true);
  assert.equal(e.ice.rainOnSnowMm, 3.5);
});

test("rain after the snow has ended is rain on snow but not a changeover", () => {
  const hours = run(2, [2, 2, 2, { rainMm: 2 }], { tempC: 1 });
  const e = onlyEvent(outlook([A(hours)]));
  assert.equal(e.ice.changeover, false);
  assert.equal(e.ice.rainOnSnowMm, 2);
});

test("rain in the first snowing hour is neither a changeover nor rain on snow", () => {
  const hours = run(2, [{ snowCm: 1, rainMm: 1 }, 2, 2]);
  const e = onlyEvent(outlook([A(hours)]));
  assert.equal(e.ice.changeover, false);
  assert.equal(e.ice.rainOnSnowMm, 0);
});

test("rain more than 12 hours after the event is not rain on snow", () => {
  const hours = [...run(2, [2, 2]), ...run(4, new Array<number>(12).fill(0)), ...run(16, [{ rainMm: 3 }], { tempC: 3 })];
  assert.equal(onlyEvent(outlook([A(hours)])).ice.rainOnSnowMm, 0);
});

test("a trace of rain inside the event is not a changeover", () => {
  const hours = run(2, [2, { snowCm: 2, rainMm: 0.1 }, 2]);
  assert.equal(onlyEvent(outlook([A(hours)])).ice.changeover, false);
});

test("freezing rain inside the event is a changeover", () => {
  const hours = run(2, [2, { snowCm: 1, freezingRainMm: 0.4 }, 2]);
  assert.equal(onlyEvent(outlook([A(hours)])).ice.changeover, true);
});

test("freezing rain and ice pellets are totalled with the first and last freezing rain hour", () => {
  const hours = run(2, [2, 2, { freezingRainMm: 0.5, icePelletsMm: 1 }, { freezingRainMm: 0.7 }, { icePelletsMm: 0.5 }]);
  const e = onlyEvent(outlook([A(hours)]));
  assert.equal(e.ice.freezingRainMm, 1.2);
  assert.equal(e.ice.icePelletsMm, 1.5);
  assert.equal(e.ice.freezingRainStartAt, at(4));
  assert.equal(e.ice.freezingRainEndAt, at(6));
});

test("freezing rain takes the larger source each hour, not the sum", () => {
  const e = onlyEvent(outlook([
    A(run(2, [2, 2, { freezingRainMm: 0.5 }])),
    B(run(2, [2, 2, { freezingRainMm: 0.8 }])),
  ]));
  assert.equal(e.ice.freezingRainMm, 0.8);
});

test("an event with no freezing rain has no freezing rain times", () => {
  const e = onlyEvent(outlook([A(run(2, [2, 2]))]));
  assert.equal(e.ice.freezingRainMm, 0);
  assert.equal(e.ice.freezingRainStartAt, null);
  assert.equal(e.ice.freezingRainEndAt, null);
});

// ---------------------------------------------------------------------------
// Temperature
// ---------------------------------------------------------------------------

const temps = (fromHour: number, list: number[], over: Partial<HourPoint> = {}): HourPoint[] =>
  list.map((tempC, i) => hour(at(fromHour + i), { tempC, ...over }));

test("the refreeze is the first hour back at or below zero after a thaw", () => {
  const hours = [
    ...run(2, [{ snowCm: 1, tempC: -1 }, { snowCm: 1, tempC: 0.5 }, { snowCm: 1, tempC: 1 }, { snowCm: 1, tempC: 1 }]),
    ...temps(6, [1, 0.5, -0.5, -2]),
  ];
  assert.equal(onlyEvent(outlook([A(hours)])).temp.refreezeAt, at(8));
});

test("an event that stays below freezing has no refreeze", () => {
  assert.equal(onlyEvent(outlook([A(run(2, [2, 2, 2]))])).temp.refreezeAt, null);
});

test("wet ground just before the event freezing as the snow begins is a refreeze at the start", () => {
  const hours = [...temps(1, [1]), ...run(2, [2, 2], { tempC: -1 })];
  assert.equal(onlyEvent(outlook([A(hours)])).temp.refreezeAt, at(2));
});

test("a refreeze later than refreezeWithinHours after the event is not reported", () => {
  const thaw = new Array<number>(13).fill(2);
  const hours = [...run(2, [2, 2], { tempC: 1 }), ...temps(4, [...thaw, -1, -2])];
  assert.equal(onlyEvent(outlook([A(hours)])).temp.refreezeAt, null);
});

test("a fast drop through freezing after rain is a flash freeze", () => {
  const hours = [
    ...run(0, [2, 2, 2], { tempC: -1 }),
    ...temps(3, [0, 1, 2, 3, 3]),
    ...temps(8, [3, 3, 3], { rainMm: 2 }),
    ...temps(11, [2, 1, -1, -4]),
  ];
  assert.equal(onlyEvent(outlook([A(hours)])).temp.flashFreezeAt, at(13));
});

test("a slow cool down after rain is not a flash freeze", () => {
  const hours = [
    ...run(0, [2, 2, 2], { tempC: -1 }),
    ...temps(3, [3, 3], { rainMm: 2 }),
    ...temps(5, [1.5, 1, 0.5, 0.2, -0.5]),
  ];
  assert.equal(onlyEvent(outlook([A(hours)])).temp.flashFreezeAt, null);
});

test("a fast drop with no rain before it is not a flash freeze", () => {
  const hours = [...run(0, [2, 2, 2], { tempC: -1 }), ...temps(3, [3, 3, 3, 2, 1, -1, -4])];
  assert.equal(onlyEvent(outlook([A(hours)])).temp.flashFreezeAt, null);
});

test("min and max temperature cover the event and the 12 hours after it", () => {
  const hours = [...temps(0, [5]), ...run(1, [2, 2], { tempC: -3 }), ...temps(3, [-8, -1]), ...temps(15, [9])];
  const e = onlyEvent(outlook([A(hours)]));
  assert.equal(e.temp.minC, -8);
  assert.equal(e.temp.maxC, -1);
});

test("a drop of 3 degrees or more over the next 48 hours is a falling trend", () => {
  const list = [...new Array<number>(6).fill(-2), ...new Array<number>(6).fill(-4), ...new Array<number>(6).fill(-6)];
  const hours = temps(0, list).map((h, i) => (i < 3 ? { ...h, snowCm: 2 } : h));
  assert.equal(onlyEvent(outlook([A(hours)])).temp.trend, "falling");
});

test("a rise of 3 degrees or more over the next 48 hours is a rising trend", () => {
  const list = [...new Array<number>(6).fill(-8), ...new Array<number>(6).fill(-5)];
  const hours = temps(0, list).map((h, i) => (i < 3 ? { ...h, snowCm: 2 } : h));
  assert.equal(onlyEvent(outlook([A(hours)])).temp.trend, "rising");
});

test("a change under 3 degrees is a steady trend", () => {
  const list = [...new Array<number>(6).fill(-5), ...new Array<number>(6).fill(-7)];
  const hours = temps(0, list).map((h, i) => (i < 3 ? { ...h, snowCm: 2 } : h));
  assert.equal(onlyEvent(outlook([A(hours)])).temp.trend, "steady");
});

// ---------------------------------------------------------------------------
// Follow-up events
// ---------------------------------------------------------------------------

/** A first event now, then a second one 20 hours later with the given snow per source. */
function twoStorms(secondA: number[], secondB: number[] | null, town: TownId = "petawawa"): SourceSeries[] {
  const a = A([...run(0, [2, 2, 2]), ...run(20, secondA)], { town });
  if (!secondB) return [a];
  return [a, B([...run(0, [2, 2, 2]), ...run(20, secondB)], { town })];
}

test("a follow-up both sources put at the trigger has an 80 percent chance", () => {
  const o = outlook(twoStorms([2, 2], [2, 2]));
  assert.deepEqual(o.events[0].followUp, { likely: true, chancePct: 80, startAt: at(20), gapHours: 17, cm: 4 });
});

test("a follow-up the only source puts at the trigger has a 60 percent chance", () => {
  const f = outlook(twoStorms([2, 2], null)).events[0].followUp;
  assert.equal(f.chancePct, 60);
  assert.equal(f.likely, true);
});

test("a follow-up only one of two sources puts at the trigger has a 50 percent chance", () => {
  const f = outlook(twoStorms([2, 2], [1, 1])).events[0].followUp;
  assert.equal(f.chancePct, 50);
  assert.equal(f.likely, true);
  assert.equal(f.cm, 3);
});

test("a follow-up only the high estimate puts at the trigger has a 30 percent chance and is not likely", () => {
  const f = outlook(twoStorms([1.5, 1], null)).events[0].followUp;
  assert.equal(f.chancePct, 30);
  assert.equal(f.likely, false);
  assert.equal(f.startAt, at(20));
});

test("a second event too small to reach any trigger is not a follow-up", () => {
  const o = outlook(twoStorms([0.5, 0.5], null));
  assert.equal(o.events.length, 2);
  assert.deepEqual(o.events[0].followUp, { likely: false, chancePct: 0, startAt: null, gapHours: null, cm: null });
});

test("a second event later than followUpHours is not a follow-up", () => {
  const config = cloneConfig(CONFIG);
  config.rules.followUpHours = 10;
  assert.equal(outlook(twoStorms([2, 2], [2, 2]), { config }).events[0].followUp.chancePct, 0);
});

test("the last event in the list has no follow-up", () => {
  assert.equal(outlook(twoStorms([2, 2], [2, 2])).events[1].followUp.chancePct, 0);
});

test("the follow-up trigger is the lowest tier sold in the town", () => {
  // 4 cm reaches Petawawa's lowest trigger, but in Pembroke only the high estimate reaches its lowest.
  assert.equal(outlook(twoStorms([2, 2], null)).events[0].followUp.chancePct, 60);
  assert.equal(outlook(twoStorms([2, 2], null, "pembroke"), { town: "pembroke" }).events[0].followUp.chancePct, 30);
});

test("the follow-up chance table reads the sources and the high estimate", () => {
  const s = (totalCm: number) => ({ source: "x", label: "X", primary: true, totalCm });
  const range = (high: number) => ({ low: 0, likely: 0, high });
  assert.equal(followUpChance({ sources: [s(5), s(6)], totalCm: range(6) }, 5), 80);
  assert.equal(followUpChance({ sources: [s(5)], totalCm: range(6.8) }, 5), 60);
  assert.equal(followUpChance({ sources: [s(4), s(6)], totalCm: range(6) }, 5), 50);
  assert.equal(followUpChance({ sources: [s(4)], totalCm: range(5.4) }, 5), 30);
  assert.equal(followUpChance({ sources: [s(2)], totalCm: range(2.7) }, 5), 0);
});

// ---------------------------------------------------------------------------
// Confidence
// ---------------------------------------------------------------------------

const agreeing = (fromHour: number, over: Partial<SourceSeries> = {}): SourceSeries[] =>
  [A(run(fromHour, [2, 2, 2]), over), B(run(fromHour, [2, 2, 2]), over)];

test("two fresh sources that agree on a close event score 85 and high", () => {
  const e = onlyEvent(outlook(agreeing(2)));
  assert.equal(e.confidence.score, 85);
  assert.equal(e.confidence.level, "high");
  assert.equal(e.confidence.reasons.length, 1);
});

test("no second opinion takes 15 off the confidence", () => {
  const o = outlook([A(run(2, [2, 2, 2]))]);
  assert.equal(o.missingSecondOpinion, true);
  assert.equal(onlyEvent(o).confidence.score, 70);
});

test("an event more than 24 hours out takes 10 off the confidence", () => {
  assert.equal(onlyEvent(outlook(agreeing(30))).confidence.score, 75);
});

test("an event more than 36 hours out takes a further 10 off the confidence", () => {
  const e = onlyEvent(outlook(agreeing(40)));
  assert.equal(e.confidence.score, 65);
  assert.equal(e.confidence.level, "medium");
});

test("a changeover takes 10 off the confidence", () => {
  const hours = run(2, [2, { snowCm: 2, rainMm: 1 }, 2]);
  assert.equal(onlyEvent(outlook([A(hours), B(hours)])).confidence.score, 75);
});

test("freezing rain after the snow takes 10 off the confidence", () => {
  const hours = run(2, [2, 2, 2, { freezingRainMm: 0.5 }]);
  assert.equal(onlyEvent(outlook([A(hours), B(hours)])).confidence.score, 75);
});

test("a newest pull more than 6 hours old takes 10 off the confidence", () => {
  assert.equal(onlyEvent(outlook(agreeing(2, { fetchedAt: NOW - 7 * HOUR }))).confidence.score, 75);
});

test("one fresh pull is enough for the forecast not to be stale", () => {
  const series = [A(run(2, [2, 2, 2]), { fetchedAt: NOW - 7 * HOUR }), B(run(2, [2, 2, 2]))];
  assert.equal(onlyEvent(outlook(series)).confidence.score, 85);
});

test("a yard measurement adds 10 to the confidence", () => {
  const measurements: Measurement[] = [{ town: "petawawa", at: NOW, cm: 4 }];
  const e = onlyEvent(outlook([A(run(-2, [2, 2, 2])), B(run(-2, [2, 2, 2]))], { measurements }));
  assert.equal(e.confidence.score, 95);
});

test("the confidence score never goes under 5 and every step has a reason", () => {
  const far = run(40, [1, { snowCm: 1, rainMm: 1 }, 1, 1]);
  const big = run(40, [3, 3, 3, 3]);
  const e = onlyEvent(outlook([A(far, { fetchedAt: NOW - 9 * HOUR }), B(big, { fetchedAt: NOW - 9 * HOUR })]));
  // 85 - 45 (disagree) - 10 - 10 (far out) - 10 (changeover) - 10 (stale) = 0, held at 5.
  assert.equal(e.confidence.score, 5);
  assert.equal(e.confidence.level, "low");
  assert.equal(e.confidence.reasons.length, 5);
});

// ---------------------------------------------------------------------------
// Event id
// ---------------------------------------------------------------------------

test("the event id is the town with the local day and hour the snow starts", () => {
  const e = onlyEvent(outlook([A(run(3, [2, 2]))]));
  // 3 hours after 6 p.m. Eastern.
  assert.equal(e.id, "petawawa:2027-01-12T21");
});

test("the event id uses the local day on both sides of midnight", () => {
  const tz = CONFIG.timezone;
  assert.equal(eventId("petawawa", Date.UTC(2027, 0, 13, 4), tz), "petawawa:2027-01-12T23");
  assert.equal(eventId("petawawa", Date.UTC(2027, 0, 13, 5), tz), "petawawa:2027-01-13T00");
});

test("the event id follows the clocks across the spring daylight saving change", () => {
  const tz = CONFIG.timezone;
  // 1 a.m. standard time is followed by 3 a.m. daylight time.
  assert.equal(eventId("pembroke", Date.UTC(2027, 2, 14, 6), tz), "pembroke:2027-03-14T01");
  assert.equal(eventId("pembroke", Date.UTC(2027, 2, 14, 7), tz), "pembroke:2027-03-14T03");
});

test("the event id follows the clocks across the autumn daylight saving change", () => {
  const tz = CONFIG.timezone;
  // 1 a.m. happens twice: the hour after the second one is 2 a.m. standard time.
  assert.equal(eventId("petawawa", Date.UTC(2026, 10, 1, 5), tz), "petawawa:2026-11-01T01");
  assert.equal(eventId("petawawa", Date.UTC(2026, 10, 1, 6), tz), "petawawa:2026-11-01T01");
  assert.equal(eventId("petawawa", Date.UTC(2026, 10, 1, 7), tz), "petawawa:2026-11-01T02");
});

test("an event built across the spring clock change gets the daylight time id", () => {
  const now = Date.UTC(2027, 2, 14, 3);
  const hours = [0, 1, 2].map((i) => hour(Date.UTC(2027, 2, 14, 7) + i * HOUR, { snowCm: 2 }));
  const e = onlyEvent(outlook([A(hours, { fetchedAt: now })], { now }));
  assert.equal(e.id, "petawawa:2027-03-14T03");
});

// ---------------------------------------------------------------------------
// Sources, alerts, windows, standalone ice
// ---------------------------------------------------------------------------

test("the first source of each kind that has usable hours is the one used", () => {
  const stale = A(run(-40, [5, 5]), { source: "made-up-old", label: "Made-up Old Model" });
  const o = outlook([stale, A(run(2, [2, 2])), B(run(2, [2, 2])), B(run(2, [9, 9]), { source: "made-up-c" })]);
  assert.deepEqual(o.sourcesUsed.map((s) => s.source), ["made-up-a", "made-up-b"]);
  assert.equal(onlyEvent(o).totalCm.high, 4);
});

test("pulls for another town are not used", () => {
  const o = outlook([A(run(2, [2, 2]), { town: "pembroke" })]);
  assert.equal(o.events.length, 0);
  assert.deepEqual(o.sourcesUsed, []);
});

test("each source used is listed with its age in minutes", () => {
  const o = outlook([A(run(2, [2, 2]), { fetchedAt: NOW - 95 * MINUTE }), B(run(2, [2, 2]))]);
  assert.deepEqual(o.sourcesUsed, [
    { source: "made-up-a", label: "Made-up Model A", primary: true, fetchedAt: NOW - 95 * MINUTE, ageMinutes: 95 },
    { source: "made-up-b", label: "Made-up Model B", primary: false, fetchedAt: NOW - 30 * MINUTE, ageMinutes: 30 },
  ]);
  assert.equal(o.missingSecondOpinion, false);
});

test("a second opinion on its own still makes an event and is not a missing second opinion", () => {
  const o = outlook([B(run(2, [2, 2]))]);
  assert.equal(o.missingSecondOpinion, false);
  assert.equal(onlyEvent(o).sources[0].primary, false);
});

test("alerts for the other town and expired alerts are dropped", () => {
  const alert = (over: Partial<WeatherAlert>): WeatherAlert =>
    ({ town: "petawawa", kind: "snowfall", severity: "warning", headline: "Made-up snowfall warning", onsetAt: null, expiresAt: null, ...over });
  const alerts = [
    alert({ headline: "kept, no expiry" }),
    alert({ headline: "expired", expiresAt: NOW - MINUTE }),
    alert({ headline: "other town", town: "pembroke" }),
    alert({ headline: "kept, still in force", expiresAt: NOW + HOUR }),
  ];
  assert.deepEqual(outlook([], { alerts }).alerts.map((x) => x.headline), ["kept, no expiry", "kept, still in force"]);
});

test("the next 24 hour window gives the snow range, rain, ice, temperatures and gusts", () => {
  const a = [...run(1, [2, 2, 2], { tempC: -6, gustKph: 35 }), ...run(4, [{ rainMm: 1.5, tempC: 2 }, { freezingRainMm: 0.4, tempC: -1 }])];
  const b = [...run(1, [2, 2, 3], { tempC: -4, gustKph: 48 }), ...run(4, [{ rainMm: 1, tempC: 1 }, { freezingRainMm: 0.6, tempC: -2 }])];
  const w = outlook([A(a), B(b)]).windows[0];
  assert.deepEqual(w, {
    label: "next24", snowCm: { low: 6, likely: 6.5, high: 7 }, rainMm: 1.5, freezingRainMm: 0.6, minC: -6, maxC: 2, maxGustKph: 48,
  });
});

test("the 24 to 48 hour window only counts hours from 24 to 48 hours out", () => {
  const o = outlook([A([...run(1, [2, 2]), ...run(23, [0, 3, 3], { tempC: -12 })])]);
  assert.deepEqual(o.windows[0].snowCm, { low: 2.6, likely: 4, high: 5.4 });
  assert.deepEqual(o.windows[1], {
    label: "next48", snowCm: { low: 3.9, likely: 6, high: 8.1 }, rainMm: 0, freezingRainMm: 0, minC: -12, maxC: -12, maxGustKph: 20,
  });
});

test("freezing rain away from any snow event is reported as standalone ice", () => {
  const hours = [...temps(28, [1, 1]), ...run(30, [{ freezingRainMm: 0.3 }, { freezingRainMm: 0.2 }], { tempC: -1 })];
  const o = outlook([A(hours)]);
  assert.equal(o.events.length, 0);
  assert.deepEqual(o.standaloneIce, { freezingRainMm: 0.5, startAt: at(30), refreezeAt: at(30) });
});

test("freezing rain inside an event's 12 hours is not standalone ice", () => {
  const hours = run(2, [2, 2, 0, { freezingRainMm: 0.5 }]);
  assert.equal(outlook([A(hours)]).standaloneIce, null);
});

test("freezing rain under the salt threshold is not standalone ice", () => {
  assert.equal(outlook([A(run(30, [{ freezingRainMm: 0.1 }]))]).standaloneIce, null);
});

// ---------------------------------------------------------------------------
// Thin and odd data
// ---------------------------------------------------------------------------

test("no series at all gives no events, a missing second opinion and windows of zeros", () => {
  const empty = { snowCm: { low: 0, likely: 0, high: 0 }, rainMm: 0, freezingRainMm: 0, minC: null, maxC: null, maxGustKph: null };
  assert.deepEqual(outlook([]), {
    town: "petawawa", events: [], alerts: [], sourcesUsed: [], missingSecondOpinion: true,
    windows: [{ label: "next24", ...empty }, { label: "next48", ...empty }],
    standaloneIce: null,
  });
});

test("a series with an empty hours list is the same as no series", () => {
  assert.deepEqual(outlook([A([]), B([])]), outlook([]));
});

test("hours out of order with a repeated hour give the same outlook as tidy hours", () => {
  const tidy = run(2, [1, 2, 3, 1]);
  const messy = [tidy[2], tidy[0], hour(at(3), { snowCm: 9 }), tidy[3], tidy[1]];
  assert.deepEqual(outlook([A(messy)]), outlook([A(tidy)]));
});

test("when an hour is given twice the later entry wins", () => {
  const cleaned = cleanHours([hour(at(1), { snowCm: 1 }), hour(at(1) + 20 * MINUTE, { snowCm: 4 })]);
  assert.deepEqual(cleaned.map((h) => [h.t, h.snowCm]), [[at(1), 4]]);
});

test("nulls, missing lists and bad numbers never throw", () => {
  const odd = [
    hour(at(2), { snowCm: Number.NaN, tempC: Number.NaN }),
    hour(Number.NaN, { snowCm: 5 }),
    hour(at(3), { snowCm: -4, rainMm: -1, gustKph: null, windKph: null, tempC: null }),
    null,
    hour(at(4), { snowCm: 2, precipMm: 0 }),
  ] as unknown as HourPoint[];
  const broken = { ...A([]), hours: null } as unknown as SourceSeries;
  const o = buildOutlook({
    now: NOW, town: "petawawa", config: CONFIG,
    series: [broken, null as unknown as SourceSeries, A(odd)],
    alerts: null as unknown as WeatherAlert[],
    measurements: [{ town: "petawawa", at: Number.NaN, cm: 3 }, null as unknown as Measurement],
  });
  const e = onlyEvent(o);
  assert.equal(e.planCm, 2);
  assert.equal(e.measured, null);
  assert.equal(e.slr, null);
});

test("a now that is not a real time gives an empty outlook instead of throwing", () => {
  const o = outlook([A(run(2, [2, 2]))], { now: Number.NaN });
  assert.equal(o.events.length, 0);
  assert.equal(o.missingSecondOpinion, true);
});

test("the same inputs give the same outlook and the inputs are left untouched", () => {
  const series = [A(run(-2, [1, 2, 3, 1], { tempC: -9, gustKph: 45 })), B(run(-2, [2, 2, 4, 2], { tempC: -8 }))];
  const measurements: Measurement[] = [{ town: "petawawa", at: at(-1), cm: 2 }];
  const before = JSON.stringify({ series, measurements });
  const first = outlook(series, { measurements });
  const second = outlook(series, { measurements });
  assert.deepEqual(first, second);
  assert.equal(JSON.stringify({ series, measurements }), before);
});

test("no text the outlook writes contains an em dash or an en dash", () => {
  const measurements: Measurement[] = [{ town: "petawawa", at: at(-1), cm: 2 }];
  const outlooks = [
    outlook([A(run(-2, [1, 1, 1, 1])), B(run(-2, [2, 2, 2, 3]))]),
    outlook([A(run(40, [1, { snowCm: 1, rainMm: 1 }, 1], {}), { fetchedAt: NOW - 9 * HOUR })]),
    outlook([A(run(-2, [1, 2, 3, 1])), B(run(-2, [1, 2, 3, 2]))], { measurements }),
  ];
  assert.equal(/[\u2013\u2014]/.test(JSON.stringify(outlooks)), false);
});

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

test("blending keeps each source's own snow and takes the larger for the union", () => {
  const blended = blendHours([run(0, [1, 2]), run(1, [5])]);
  assert.deepEqual(blended.map((b) => [b.t, b.snowCm, b.snowBySource]), [[at(0), 1, [1, null]], [at(1), 5, [2, 5]]]);
});

test("snow before an instant counts whole hours and the share of the hour in progress", () => {
  const hourly = [{ t: at(0), cm: 2 }, { t: at(1), cm: 4 }];
  assert.equal(snowBefore(hourly, at(0)), 0);
  assert.equal(snowBefore(hourly, at(1) + 15 * MINUTE), 3);
  assert.equal(snowBefore(hourly, at(5)), 6);
});

test("totals blend to zeros when there is no source", () => {
  assert.deepEqual(blendTotals([], CONFIG.rules.confidence), { totalCm: { low: 0, likely: 0, high: 0 }, spreadCm: 0, disagree: false, higher: -1 });
});
