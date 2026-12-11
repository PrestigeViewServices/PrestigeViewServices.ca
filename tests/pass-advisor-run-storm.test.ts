import { test } from "node:test";
import assert from "node:assert/strict";
import { comparePlans, signatureOf } from "../lib/pass-advisor/diff";
import { HOUR, MINUTE } from "../lib/pass-advisor/time";
import type { Flag, Plan, PlanSignature, SourceSeries, Status, TownId, TownPlan } from "../lib/pass-advisor/types";
import {
  MARK_KEYS, alertLines, assembleWeather, backfillPullTimes, crewSheetStormId, markDay, markTime, measurementTime,
  newCriticalFlags, nextPinnedRolls, pinStartedRolls, reachBack, samePins, staleForecastFlags, statusChanged,
  stormIsShadow, stormLookBackStart, withStaleForecastFlags,
} from "../lib/pass-advisor/run-shared";
import type { StoredPull } from "../lib/pass-advisor/run-shared";
import { stitchSeries } from "../lib/pass-advisor/weather-parse";
import { TZ, at, makeConfig, makeOutlook } from "./fixtures/pass-advisor-config";

/**
 * What the run loop does over the life of one storm: roll times that stay
 * put once a pass is out, alerts that do not repeat every hour, a look-back
 * that reaches to the storm's start, shadow mode worked out when it is asked,
 * the one storm the crew app may show, the stale forecast flag and the time
 * of a yard measurement. Everything here is made up.
 */

const NOW = at("2027-01-12", "18:00");

type PassSpec = { id: string; rollAt: number; done?: boolean };

/** A plan with only the parts these functions read: each town's passes, status and flags. */
function planWith(petawawa: PassSpec[], pembroke: PassSpec[] = [], flags: Partial<Record<TownId, Flag[]>> = {}): Plan {
  const town = (t: TownId, passes: PassSpec[]) => ({
    town: t, status: passes.length > 0 ? "GO" : "STAND_DOWN", event: null,
    passes: passes.map((p) => ({ id: p.id, rollAt: p.rollAt, done: p.done === true })),
    flags: flags[t] ?? [],
  });
  return { towns: { petawawa: town("petawawa", petawawa), pembroke: town("pembroke", pembroke) } } as unknown as Plan;
}

const flag = (town: TownId, code: string, level: Flag["level"] = "critical", text = `Test flag ${code}.`): Flag => ({
  level, code, text, why: "Test reason.", town,
});

// --- roll times that stay put ----------------------------------------------

test("a pass whose roll time has gone by is pinned at the time it was planned for", () => {
  const before = planWith([{ id: "p:night:1", rollAt: NOW - 30 * MINUTE }, { id: "p:main:2", rollAt: NOW + 2 * HOUR }]);
  assert.deepEqual(pinStartedRolls({}, before, NOW), { "p:night:1": NOW - 30 * MINUTE });
});

test("a pass that rolls exactly now counts as started", () => {
  assert.deepEqual(pinStartedRolls({}, planWith([{ id: "p:night:1", rollAt: NOW }]), NOW), { "p:night:1": NOW });
});

test("a pin that is already there is never moved by a later plan", () => {
  const later = planWith([{ id: "p:night:1", rollAt: NOW }]);
  assert.deepEqual(pinStartedRolls({ "p:night:1": NOW - 3 * HOUR }, later, NOW), { "p:night:1": NOW - 3 * HOUR });
});

test("a pass marked done is pinned at its roll time", () => {
  const plan = planWith([{ id: "p:night:1", rollAt: NOW - 5 * HOUR, done: true }], [{ id: "q:night:1", rollAt: NOW + HOUR, done: true }]);
  assert.deepEqual(pinStartedRolls({}, plan, NOW), { "p:night:1": NOW - 5 * HOUR, "q:night:1": NOW + HOUR });
});

test("with no plan before, the pins stay as they are", () => {
  assert.deepEqual(pinStartedRolls({ "p:night:1": NOW }, null, NOW), { "p:night:1": NOW });
});

test("pinning does not change the pins it was given", () => {
  const pins = { "p:night:1": NOW - HOUR };
  pinStartedRolls(pins, planWith([{ id: "p:main:2", rollAt: NOW - MINUTE }]), NOW);
  assert.deepEqual(pins, { "p:night:1": NOW - HOUR });
});

test("a pin is dropped when its pass is no longer in the plan", () => {
  const plan = planWith([{ id: "p:main:2", rollAt: NOW + HOUR }]);
  assert.deepEqual(nextPinnedRolls({ "p:night:1": NOW - HOUR }, plan, NOW), {});
});

test("a pass the dispatcher marked done keeps its pin even when the forecast no longer shows it", () => {
  const plan = planWith([{ id: "p:main:2", rollAt: NOW + HOUR }]);
  assert.deepEqual(nextPinnedRolls({ "p:night:1": NOW - HOUR }, plan, NOW, ["p:night:1"]), { "p:night:1": NOW - HOUR });
});

test("a new plan adds pins for the passes that have started and keeps the ones before", () => {
  const plan = planWith([{ id: "p:night:1", rollAt: NOW - 2 * HOUR }, { id: "p:main:2", rollAt: NOW - 10 * MINUTE }, { id: "p:main:3", rollAt: NOW + 4 * HOUR }]);
  assert.deepEqual(nextPinnedRolls({ "p:night:1": NOW - 3 * HOUR }, plan, NOW), { "p:night:1": NOW - 3 * HOUR, "p:main:2": NOW - 10 * MINUTE });
});

test("two sets of pins are the same only when every pass and time matches", () => {
  assert.equal(samePins({}, {}), true);
  assert.equal(samePins({ a: 1, b: 2 }, { b: 2, a: 1 }), true);
  assert.equal(samePins({ a: 1 }, { a: 2 }), false);
  assert.equal(samePins({ a: 1 }, { a: 1, b: 2 }), false);
  assert.equal(samePins({ a: 1, b: 2 }, { a: 1 }), false);
});

// --- time going by is not a change of plan ---------------------------------

const townPlan = (town: TownId, status: Status, passes: PassSpec[]): TownPlan =>
  ({ town, status, event: null, passes: passes.map((p) => ({ id: p.id, rollAt: p.rollAt, done: p.done === true })) }) as unknown as TownPlan;

const signature = (passes: PassSpec[], madeAt?: number): PlanSignature =>
  signatureOf({ petawawa: townPlan("petawawa", "GO", passes), pembroke: townPlan("pembroke", "STAND_DOWN", []) }, false, madeAt);

test("a started pass that is planned an hour later only because an hour went by is not a material change", () => {
  const config = makeConfig();
  const before = signature([{ id: "p:night:1", rollAt: NOW - 30 * MINUTE }]);
  const after = signature([{ id: "p:night:1", rollAt: NOW + 30 * MINUTE }]);
  const change = comparePlans(before, after, config, NOW + 30 * MINUTE);
  assert.equal(change.material, false);
  assert.deepEqual(change.lines, ["No change from the last plan."]);
});

test("without the time the plan was made, the same move is still reported as before", () => {
  const before = signature([{ id: "p:night:1", rollAt: NOW - 30 * MINUTE }]);
  const after = signature([{ id: "p:night:1", rollAt: NOW + 30 * MINUTE }]);
  assert.equal(comparePlans(before, after, makeConfig()).material, true);
});

test("the time the plan was made can come from the new signature itself", () => {
  const before = signature([{ id: "p:night:1", rollAt: NOW - 30 * MINUTE }]);
  const after = signature([{ id: "p:night:1", rollAt: NOW + 30 * MINUTE }], NOW + 30 * MINUTE);
  assert.equal(after.madeAt, NOW + 30 * MINUTE);
  assert.equal(comparePlans(before, after, makeConfig()).material, false);
});

test("a pass that has not started and moves an hour is still a material change", () => {
  const before = signature([{ id: "p:night:1", rollAt: NOW + 3 * HOUR }]);
  const after = signature([{ id: "p:night:1", rollAt: NOW + 4 * HOUR }]);
  const change = comparePlans(before, after, makeConfig(), NOW);
  assert.equal(change.material, true);
  assert.match(change.lines.join(" "), /first roll moved/);
});

test("with a started pass left out, a later pass that moves is still caught", () => {
  const before = signature([{ id: "p:night:1", rollAt: NOW - HOUR }, { id: "p:main:2", rollAt: NOW + 5 * HOUR }]);
  const after = signature([{ id: "p:night:1", rollAt: NOW - HOUR }, { id: "p:main:2", rollAt: NOW + 7 * HOUR }]);
  assert.equal(comparePlans(before, after, makeConfig(), NOW).material, true);
});

test("a signature carries the time it was made only when that time is given", () => {
  assert.equal("madeAt" in signature([]), false);
  assert.equal(signature([], NOW).madeAt, NOW);
});

// --- alerts ----------------------------------------------------------------

const sig = (petawawa: Status, pembroke: Status): PlanSignature => ({
  towns: {
    petawawa: { status: petawawa, passCount: 0, firstRollAt: null, planCm: 0 },
    pembroke: { status: pembroke, passCount: 0, firstRollAt: null, planCm: 0 },
  },
  breakdown: false,
});

test("a status change is a town whose status is not what it was", () => {
  assert.equal(statusChanged(sig("STANDBY", "STAND_DOWN"), sig("GO", "STAND_DOWN")), true);
  assert.equal(statusChanged(sig("GO", "GO"), sig("GO", "STAND_DOWN")), true);
  assert.equal(statusChanged(sig("GO", "STANDBY"), sig("GO", "STANDBY")), false);
});

test("with no plan before, nothing counts as a status change", () => {
  assert.equal(statusChanged(null, sig("GO", "GO")), false);
});

test("a critical flag the plan before did not have for that town is new", () => {
  const before = planWith([], [], { petawawa: [flag("petawawa", "LATE_FOR_7AM")] });
  const after = planWith([], [], { petawawa: [flag("petawawa", "LATE_FOR_7AM"), flag("petawawa", "STALE_FORECAST")], pembroke: [flag("pembroke", "LATE_FOR_7AM")] });
  assert.deepEqual(newCriticalFlags(before, after).map((f) => `${f.town}:${f.code}`), ["petawawa:STALE_FORECAST", "pembroke:LATE_FOR_7AM"]);
});

test("a flag that was a warning before and is critical now is new", () => {
  const before = planWith([], [], { petawawa: [flag("petawawa", "DRIFT", "warn")] });
  const after = planWith([], [], { petawawa: [flag("petawawa", "DRIFT", "critical")] });
  assert.equal(newCriticalFlags(before, after).length, 1);
});

test("warnings and notes are never new critical flags, and with no plan before nothing is new", () => {
  const after = planWith([], [], { petawawa: [flag("petawawa", "DRIFT", "warn"), flag("petawawa", "FYI", "info")] });
  assert.deepEqual(newCriticalFlags(planWith([]), after), []);
  assert.deepEqual(newCriticalFlags(null, planWith([], [], { petawawa: [flag("petawawa", "STALE_FORECAST")] })), []);
});

test("an alert lists what changed and then each new critical flag with its town", () => {
  const config = makeConfig();
  const lines = alertLines(
    { material: true, lines: ["Petawawa: status changed from standby to go."] },
    [flag("petawawa", "STALE_FORECAST", "critical", "Forecast is 7 hours old.")], config
  );
  assert.deepEqual(lines, ["Petawawa: status changed from standby to go.", "Petawawa: Forecast is 7 hours old."]);
});

test("when a new critical flag is the only news, the alert does not say nothing changed", () => {
  const lines = alertLines({ material: false, lines: ["No change from the last plan."] }, [flag("pembroke", "X", "critical", "Pembroke: test flag.")], makeConfig());
  assert.deepEqual(lines, ["Pembroke: test flag."]);
});

test("with no critical flag the alert is the change lines as they are", () => {
  assert.deepEqual(alertLines({ material: true, lines: ["One.", "Two."] }, [], makeConfig()), ["One.", "Two."]);
});

test("the last alert time and the last housekeeping day are read back only when they are sound", () => {
  assert.equal(markTime({ at: NOW }), NOW);
  for (const bad of [null, undefined, 5, "x", {}, { at: "soon" }, { at: Number.NaN }]) assert.equal(markTime(bad), null);
  assert.equal(markDay({ day: "2027-01-12" }), "2027-01-12");
  for (const bad of [null, {}, { day: 20270112 }, { day: "Jan 12" }]) assert.equal(markDay(bad), null);
  assert.notEqual(MARK_KEYS.lastAlert, MARK_KEYS.housekeeping);
});

// --- the look-back reaches to the storm's start ----------------------------

test("an open storm that began 40 hours ago and is still going sets the look-back start", () => {
  const open = [{ id: "storm-a", startAt: NOW - 40 * HOUR, endAt: NOW + 3 * HOUR }];
  assert.equal(stormLookBackStart(open, NOW), NOW - 40 * HOUR);
});

test("a storm that has not started, or ended more than 30 hours ago, does not widen the look-back", () => {
  assert.equal(stormLookBackStart([{ id: "storm-a", startAt: NOW + 2 * HOUR, endAt: NOW + 9 * HOUR }], NOW), null);
  assert.equal(stormLookBackStart([{ id: "storm-a", startAt: NOW - 80 * HOUR, endAt: NOW - 31 * HOUR }], NOW), null);
  assert.equal(stormLookBackStart([], NOW), null);
});

test("a storm whose snow ended inside the last 30 hours still sets the look-back start", () => {
  assert.equal(stormLookBackStart([{ id: "storm-a", startAt: NOW - 50 * HOUR, endAt: NOW - 30 * HOUR }], NOW), NOW - 50 * HOUR);
});

test("with two live storms the earlier start is used", () => {
  const open = [{ id: "storm-b", startAt: NOW - 10 * HOUR, endAt: NOW }, { id: "storm-a", startAt: NOW - 44 * HOUR, endAt: NOW - 20 * HOUR }];
  assert.equal(stormLookBackStart(open, NOW), NOW - 44 * HOUR);
});

const hoursFrom = (from: number, count: number, snowCm: number): SourceSeries["hours"] =>
  Array.from({ length: count }, (_, i) => ({
    t: from + i * HOUR, tempC: -5, snowCm, rainMm: 0, freezingRainMm: 0, icePelletsMm: 0, precipMm: snowCm, windKph: 10, gustKph: 20,
  }));

const series = (fetchedAt: number, hours: SourceSeries["hours"], town: TownId = "petawawa"): SourceSeries => ({
  source: "test-model", label: "Test model", primary: true, town, fetchedAt, modelRunAt: null, hours,
});

test("hours before a series' first hour are filled in from older pulls back to the look-back start", () => {
  const newest = series(NOW, hoursFrom(NOW - 24 * HOUR, 30, 1));
  const older = series(NOW - 30 * HOUR, hoursFrom(NOW - 54 * HOUR, 40, 2));
  const out = reachBack(newest, [older], NOW - 40 * HOUR);
  assert.equal(out.hours[0].t, NOW - 40 * HOUR);
  assert.equal(out.hours.length, 30 + 16);
  assert.deepEqual(out.hours.slice(0, 16).map((h) => h.snowCm), Array.from({ length: 16 }, () => 2));
  assert.deepEqual(out.hours.slice(16).map((h) => h.snowCm), Array.from({ length: 30 }, () => 1));
  for (let i = 1; i < out.hours.length; i++) assert.equal(out.hours[i].t - out.hours[i - 1].t, HOUR);
});

test("when two older pulls hold the same hour the newer of them wins", () => {
  const newest = series(NOW, hoursFrom(NOW - 24 * HOUR, 26, 1));
  const mid = series(NOW - 20 * HOUR, hoursFrom(NOW - 44 * HOUR, 30, 3));
  const old = series(NOW - 40 * HOUR, hoursFrom(NOW - 64 * HOUR, 60, 9));
  const out = reachBack(newest, [mid, old], NOW - 50 * HOUR);
  const cmAt = (t: number) => out.hours.find((h) => h.t === t)?.snowCm;
  assert.equal(cmAt(NOW - 30 * HOUR), 3);
  assert.equal(cmAt(NOW - 48 * HOUR), 9);
  assert.equal(cmAt(NOW - 10 * HOUR), 1);
  assert.equal(out.hours[0].t, NOW - 50 * HOUR);
});

test("a series that already reaches the look-back start, or has no hours, is left alone", () => {
  const full = series(NOW, hoursFrom(NOW - 24 * HOUR, 30, 1));
  assert.equal(reachBack(full, [series(NOW - 30 * HOUR, hoursFrom(NOW - 54 * HOUR, 40, 2))], NOW - 24 * HOUR), full);
  const empty = series(NOW, []);
  assert.equal(reachBack(empty, [series(NOW - 30 * HOUR, hoursFrom(NOW - 54 * HOUR, 40, 2))], NOW - 40 * HOUR), empty);
  assert.equal(reachBack(full, [], NOW - 40 * HOUR), full);
});

const pull = (fetchedAt: number, hours: SourceSeries["hours"]): StoredPull => ({
  feed: "open-meteo", town: "petawawa", ok: true, fetchedAt, series: [series(fetchedAt, hours)], alerts: [], official: null, observation: null,
});

const realStitch = { stitch: stitchSeries, applyOfficial: (s: SourceSeries) => s };

test("with an open storm's start the assembled series reaches back to it", () => {
  const pulls = [pull(NOW, hoursFrom(NOW - 24 * HOUR, 30, 1)), pull(NOW - 23 * HOUR, hoursFrom(NOW - 47 * HOUR, 30, 2))];
  const weather = assembleWeather({ now: NOW, pulls, ...realStitch, earliestAt: NOW - 40 * HOUR });
  const hours = weather.series.petawawa[0].hours;
  assert.equal(hours[0].t, NOW - 40 * HOUR);
  assert.equal(hours.find((h) => h.t === NOW - 30 * HOUR)?.snowCm, 2);
  for (let i = 1; i < hours.length; i++) assert.equal(hours[i].t - hours[i - 1].t, HOUR);
});

test("without an open storm the assembled series keeps to the last day", () => {
  const pulls = [pull(NOW, hoursFrom(NOW - 24 * HOUR, 30, 1)), pull(NOW - 23 * HOUR, hoursFrom(NOW - 47 * HOUR, 30, 2))];
  const weather = assembleWeather({ now: NOW, pulls, ...realStitch });
  assert.equal(weather.series.petawawa[0].hours[0].t, NOW - 24 * HOUR);
});

test("however old the storm is, the assembled series never reaches back more than 96 hours", () => {
  const pulls = [0, 23, 46, 69, 92, 115].map((h) => pull(NOW - h * HOUR, hoursFrom(NOW - (h + 24) * HOUR, 30, 1)));
  const weather = assembleWeather({ now: NOW, pulls, ...realStitch, earliestAt: NOW - 130 * HOUR });
  assert.equal(weather.series.petawawa[0].hours[0].t, NOW - 96 * HOUR);
});

test("one older pull is read for each day between what is covered and the look-back start", () => {
  const hourly = Array.from({ length: 96 }, (_, i) => NOW - (i + 1) * HOUR);
  assert.deepEqual(backfillPullTimes({ times: hourly, coveredFrom: NOW - 24 * HOUR, fromT: NOW - 60 * HOUR }), [NOW - 23 * HOUR, NOW - 46 * HOUR]);
});

test("no older pull is read when the look-back is already covered or no pull is old enough", () => {
  const hourly = Array.from({ length: 96 }, (_, i) => NOW - (i + 1) * HOUR);
  assert.deepEqual(backfillPullTimes({ times: hourly, coveredFrom: NOW - 24 * HOUR, fromT: NOW - 24 * HOUR }), []);
  assert.deepEqual(backfillPullTimes({ times: [NOW, NOW - 2 * HOUR], coveredFrom: NOW - 24 * HOUR, fromT: NOW - 60 * HOUR }), []);
  assert.deepEqual(backfillPullTimes({ times: [], coveredFrom: NOW - 24 * HOUR, fromT: NOW - 60 * HOUR }), []);
});

test("with a gap in the pulls the newest pull before the gap is read", () => {
  const times = [NOW - 2 * HOUR, NOW - 31 * HOUR, NOW - 33 * HOUR];
  assert.deepEqual(backfillPullTimes({ times, coveredFrom: NOW - 24 * HOUR, fromT: NOW - 50 * HOUR }), [NOW - 31 * HOUR]);
});

// --- shadow mode and the crew sheet ----------------------------------------

test("a storm is in shadow mode while fewer storms are closed than the settings ask for", () => {
  const config = makeConfig();
  config.rules.shadowEvents = 2;
  assert.equal(stormIsShadow(0, config), true);
  assert.equal(stormIsShadow(1, config), true);
});

test("a storm opened in shadow mode is out of it once enough storms are closed", () => {
  const config = makeConfig();
  config.rules.shadowEvents = 2;
  assert.equal(stormIsShadow(2, config), false);
  assert.equal(stormIsShadow(5, config), false);
});

test("with no shadow events asked for, no storm is in shadow mode", () => {
  const config = makeConfig();
  config.rules.shadowEvents = 0;
  assert.equal(stormIsShadow(0, config), false);
});

test("the crew app shows the open storm opened last when it is published", () => {
  const open = [
    { id: "storm-a", createdAt: NOW - 50 * HOUR, publishedAt: NOW - 40 * HOUR },
    { id: "storm-b", createdAt: NOW - 2 * HOUR, publishedAt: NOW - HOUR },
  ];
  assert.equal(crewSheetStormId(open), "storm-b");
});

test("an older published storm never shows once a newer storm is open and not approved yet", () => {
  const open = [
    { id: "storm-a", createdAt: NOW - 50 * HOUR, publishedAt: NOW - 40 * HOUR },
    { id: "storm-b", createdAt: NOW - 2 * HOUR, publishedAt: null },
  ];
  assert.equal(crewSheetStormId(open), null);
});

test("with no open storm, or none published, the crew app shows nothing", () => {
  assert.equal(crewSheetStormId([]), null);
  assert.equal(crewSheetStormId([{ id: "storm-a", createdAt: NOW, publishedAt: null }]), null);
});

// --- stale weather ---------------------------------------------------------

const sources = (...agesHours: number[]) =>
  agesHours.map((h, i) => ({ source: `test-${i}`, label: `Test source ${i}`, primary: i === 0, fetchedAt: NOW - h * HOUR, ageMinutes: h * 60 }));

test("a town whose newest forecast is more than six hours old gets a critical flag in plain words", () => {
  const config = makeConfig();
  const outlooks = {
    petawawa: makeOutlook("petawawa", [], { sourcesUsed: sources(9, 7) }),
    pembroke: makeOutlook("pembroke", [], { sourcesUsed: sources(1, 30) }),
  };
  const flags = staleForecastFlags(outlooks, config, NOW);
  assert.equal(flags.length, 1);
  assert.equal(flags[0].town, "petawawa");
  assert.equal(flags[0].level, "critical");
  assert.equal(flags[0].code, "STALE_FORECAST");
  assert.equal(flags[0].text, "Forecast is 7 hours old: the weather feeds are not answering. Check Environment Canada before acting.");
  assert.match(flags[0].why, /more than 6 hours ago/);
});

test("a forecast six hours old or newer is not stale, and a town with no forecast at all gets no stale flag", () => {
  const config = makeConfig();
  const outlooks = {
    petawawa: makeOutlook("petawawa", [], { sourcesUsed: sources(6) }),
    pembroke: makeOutlook("pembroke", [], { sourcesUsed: [] }),
  };
  assert.deepEqual(staleForecastFlags(outlooks, config, NOW), []);
});

test("the stale forecast flag goes first in its town's list and is not added twice", () => {
  const config = makeConfig();
  const outlooks = {
    petawawa: makeOutlook("petawawa", [], { sourcesUsed: sources(26) }),
    pembroke: makeOutlook("pembroke", [], { sourcesUsed: sources(26) }),
  };
  const plan = planWith([], [], { petawawa: [flag("petawawa", "DRIFT", "warn")] });
  const once = withStaleForecastFlags(plan, outlooks, config, NOW);
  const twice = withStaleForecastFlags(once, outlooks, config, NOW);
  assert.deepEqual(twice.towns.petawawa.flags.map((f) => f.code), ["STALE_FORECAST", "DRIFT"]);
  assert.deepEqual(twice.towns.pembroke.flags.map((f) => f.code), ["STALE_FORECAST"]);
  assert.match(twice.towns.petawawa.flags[0].text, /^Forecast is 26 hours old: /);
  assert.deepEqual(plan.towns.petawawa.flags.map((f) => f.code), ["DRIFT"], "the plan it was given is not changed");
});

test("with fresh forecasts the plan comes back as it was", () => {
  const outlooks = { petawawa: makeOutlook("petawawa", [], { sourcesUsed: sources(1) }), pembroke: makeOutlook("pembroke", [], { sourcesUsed: sources(2) }) };
  const plan = planWith([]);
  assert.equal(withStaleForecastFlags(plan, outlooks, makeConfig(), NOW), plan);
});

// --- the time of a yard measurement ----------------------------------------

test("a measurement with no time typed is taken right now", () => {
  assert.deepEqual(measurementTime(NOW, "", TZ), { ok: true, at: NOW });
  assert.deepEqual(measurementTime(NOW, "  ", TZ), { ok: true, at: NOW });
});

test("a time earlier today is today's", () => {
  assert.deepEqual(measurementTime(NOW, "17:30", TZ), { ok: true, at: at("2027-01-12", "17:30") });
  assert.deepEqual(measurementTime(NOW, "5:05", TZ), { ok: true, at: at("2027-01-12", "05:05") });
});

test("a time up to ten minutes ahead of the clock is taken as right now", () => {
  assert.deepEqual(measurementTime(NOW, "18:10", TZ), { ok: true, at: NOW });
});

test("a time more than ten minutes ahead is refused with a clear message, not dated a day back", () => {
  const result = measurementTime(NOW, "18:11", TZ);
  assert.equal(result.ok, false);
  assert.equal(result.ok === false && result.message, "That time is later than now. Enter the time the depth was measured, or leave it empty to use right now.");
  assert.equal(measurementTime(NOW, "23:00", TZ).ok, false);
});

test("ten to midnight typed just after midnight is last night's", () => {
  const justAfterMidnight = at("2027-01-13", "00:10");
  assert.deepEqual(measurementTime(justAfterMidnight, "23:50", TZ), { ok: true, at: at("2027-01-12", "23:50") });
});

test("a time that is not a clock time is refused", () => {
  for (const bad of ["25:00", "12:75", "noon", "7:5"]) assert.equal(measurementTime(NOW, bad, TZ).ok, false, bad);
});

// --- words -----------------------------------------------------------------

test("no line these functions write for people contains an em dash or an en dash", () => {
  const config = makeConfig();
  const outlooks = { petawawa: makeOutlook("petawawa", [], { sourcesUsed: sources(8) }), pembroke: makeOutlook("pembroke", [], { sourcesUsed: sources(8) }) };
  const stale = staleForecastFlags(outlooks, config, NOW);
  const refused = measurementTime(NOW, "23:00", TZ);
  const lines = [
    ...stale.flatMap((f) => [f.text, f.why]),
    ...alertLines({ material: true, lines: ["Petawawa: status changed."] }, stale, config),
    refused.ok ? "" : refused.message,
  ];
  assert.ok(lines.length >= 6);
  for (const line of lines) assert.doesNotMatch(line, /[\u2013\u2014]/);
});
