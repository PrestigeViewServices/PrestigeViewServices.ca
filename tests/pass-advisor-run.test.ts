import { test } from "node:test";
import assert from "node:assert/strict";
import { HOUR, MINUTE } from "../lib/pass-advisor/time";
import type {
  Plan, PlanSignature, SnowEvent, SourceSeries, Status, TownId, WeatherAlert,
} from "../lib/pass-advisor/types";
import {
  FEEDS, RUN_FIXED, anyTownActive, assembleWeather, carriedAiWords, cleanStormState, dedupeAlerts,
  describeConfigChange, describeStateChange, dropClosedEvents, duePulls, feedHealth, groupSalt, housekeepingDue,
  lowestTrigger, matchStorm, mergeAiWords, monthDayText, nextDispatchVersion, nextEventStartAt, parseMonthDay, patchStormState, planPassCount,
  plannedEvents, pullPayload, reachesTrigger, routeHistory, saltTown, sameSignature, seasonStartAt, shouldAlert, shouldStoreRun,
  shouldTryAi, stormLabel,
} from "../lib/pass-advisor/run-shared";
import type { FeedLast, StoredPull, Words } from "../lib/pass-advisor/run-shared";
import { TZ, at, makeConfig, makeEvent, makeOutlook } from "./fixtures/pass-advisor-config";

/**
 * The decisions of the Scout run loop, one at a time. Everything here is made
 * up: the times, the snow, the addresses.
 */

const NOW = at("2027-01-12", "18:00");

const sig = (petawawa: Status, pembroke: Status, over: Partial<PlanSignature["towns"]["petawawa"]> = {}): PlanSignature => ({
  towns: {
    petawawa: { status: petawawa, passCount: petawawa === "STAND_DOWN" ? 0 : 2, firstRollAt: petawawa === "STAND_DOWN" ? null : NOW + 8 * HOUR, planCm: 9, ...over },
    pembroke: { status: pembroke, passCount: pembroke === "STAND_DOWN" ? 0 : 2, firstRollAt: pembroke === "STAND_DOWN" ? null : NOW + 8 * HOUR, planCm: 9 },
  },
  breakdown: false,
});

/** Every feed last pulled, and last good, this many minutes ago. */
const allPulled = (minutesAgo: number): FeedLast[] =>
  FEEDS.map((f) => ({ ...f, lastOkAt: NOW - minutesAgo * MINUTE, lastTryAt: NOW - minutesAgo * MINUTE }));

/** A plan with only the parts the run loop reads. */
function planWith(towns: Partial<Record<TownId, { status: Status; event: SnowEvent | null; passes?: number }>>): Plan {
  const town = (t: TownId) => ({
    town: t, status: towns[t]?.status ?? "STAND_DOWN", event: towns[t]?.event ?? null,
    passes: Array.from({ length: towns[t]?.passes ?? 0 }, (_, i) => ({ id: `${t}:pass:${i + 1}` })),
  });
  return { towns: { petawawa: town("petawawa"), pembroke: town("pembroke") } } as unknown as Plan;
}

const series = (source: string, town: TownId, fetchedAt: number, primary: boolean, hours: number[] = []): SourceSeries => ({
  source, label: source, primary, town, fetchedAt, modelRunAt: null,
  hours: hours.map((t) => ({ t, tempC: -5, snowCm: 1, rainMm: 0, freezingRainMm: 0, icePelletsMm: 0, precipMm: 1, windKph: 10, gustKph: 20 })),
});

const pull = (over: Partial<StoredPull> & Pick<StoredPull, "feed" | "town" | "fetchedAt">): StoredPull => ({
  ok: true, series: [], alerts: [], official: null, observation: null, ...over,
});

const alert = (town: TownId, headline: string, kind = "snowfall"): WeatherAlert => ({
  town, kind, severity: "warning", headline, onsetAt: null, expiresAt: null,
});

// --- which feeds are due ---------------------------------------------------

test("every feed is due when nothing has ever been pulled", () => {
  const due = duePulls({ now: NOW, last: [], dueMinutes: 180, force: false });
  assert.deepEqual(due, FEEDS);
  assert.equal(due.length, 6);
});

test("no feed is due while its last good pull is younger than the pull interval", () => {
  assert.deepEqual(duePulls({ now: NOW, last: allPulled(100), dueMinutes: 180, force: false }), []);
});

test("a feed is due once its last good pull is as old as the pull interval", () => {
  assert.equal(duePulls({ now: NOW, last: allPulled(180), dueMinutes: 180, force: false }).length, 6);
});

test("only the feed that failed last time is pulled again", () => {
  const last = allPulled(30).map((l) => (l.feed === "eccc-alerts" ? { ...l, lastOkAt: null } : l));
  assert.deepEqual(duePulls({ now: NOW, last, dueMinutes: 180, force: false }), [{ feed: "eccc-alerts", town: "all" }]);
});

test("a feed that just failed is left alone for five minutes", () => {
  const last = allPulled(30).map((l) => (l.feed === "eccc-alerts" ? { ...l, lastOkAt: null, lastTryAt: NOW - 2 * MINUTE } : l));
  assert.deepEqual(duePulls({ now: NOW, last, dueMinutes: 180, force: false }), []);
});

test("the Refresh button pulls every feed even when none is due", () => {
  assert.equal(duePulls({ now: NOW, last: allPulled(20), dueMinutes: 180, force: true }).length, 6);
});

test("the Refresh button does not pull a feed that was tried in the last five minutes", () => {
  assert.deepEqual(duePulls({ now: NOW, last: allPulled(4), dueMinutes: 180, force: true }), []);
  assert.equal(duePulls({ now: NOW, last: allPulled(RUN_FIXED.minPullGapMin), dueMinutes: 180, force: true }).length, 6);
});

test("an hourly pull still happens when the schedule runs a few minutes early", () => {
  // Pulled at 1:55, checked again at 2:03: eight minutes on the clock, but the next clock hour.
  const base = Math.floor(NOW / HOUR) * HOUR;
  const last = FEEDS.map((f) => ({ ...f, lastOkAt: base - 5 * MINUTE, lastTryAt: base - 5 * MINUTE }));
  assert.equal(duePulls({ now: base + 3 * MINUTE, last, dueMinutes: 60, force: false }).length, 6);
  assert.deepEqual(duePulls({ now: base + 3 * MINUTE, last, dueMinutes: 180, force: false }), []);
});

test("a three hour pull happens on the third hourly check even when that check is early", () => {
  const base = Math.floor(NOW / HOUR) * HOUR;
  const last = FEEDS.map((f) => ({ ...f, lastOkAt: base + 50 * MINUTE, lastTryAt: base + 50 * MINUTE }));
  assert.deepEqual(duePulls({ now: base + 2 * HOUR + 55 * MINUTE, last, dueMinutes: 180, force: false }), []);
  assert.equal(duePulls({ now: base + 3 * HOUR + 5 * MINUTE, last, dueMinutes: 180, force: false }).length, 6);
});

test("the next event start is the earliest planned event that is not standing down", () => {
  const early = makeEvent({ town: "pembroke", startAt: NOW + 4 * HOUR, hourlyCm: [2, 3, 3] });
  const late = makeEvent({ town: "petawawa", startAt: NOW + 9 * HOUR, hourlyCm: [2, 3, 3] });
  const plan = planWith({ petawawa: { status: "GO", event: late }, pembroke: { status: "STANDBY", event: early } });
  assert.equal(nextEventStartAt(plan, NOW), early.startAt);
});

test("there is no next event start when every town stands down, when the snow has ended, or before the first plan", () => {
  const trace = makeEvent({ startAt: NOW + 4 * HOUR, hourlyCm: [0.5, 0.5] });
  assert.equal(nextEventStartAt(planWith({ petawawa: { status: "STAND_DOWN", event: trace } }), NOW), null);
  const over = makeEvent({ startAt: NOW - 10 * HOUR, hourlyCm: [3, 3, 3] });
  assert.equal(nextEventStartAt(planWith({ petawawa: { status: "GO", event: over } }), NOW), null);
  assert.equal(nextEventStartAt(null, NOW), null);
});

test("an event that is still snowing counts as the next event", () => {
  const ongoing = makeEvent({ startAt: NOW - 2 * HOUR, hourlyCm: [2, 2, 2, 2, 2] });
  assert.equal(nextEventStartAt(planWith({ petawawa: { status: "GO", event: ongoing } }), NOW), ongoing.startAt);
});

test("the sources strip shows the newest pull of each feed with its age", () => {
  const health = feedHealth([
    { feed: "open-meteo", town: "petawawa", ok: true, fetchedAt: NOW - 90 * MINUTE, error: null },
    { feed: "open-meteo", town: "petawawa", ok: false, fetchedAt: NOW - 30 * MINUTE, error: "Timed out after 8 seconds" },
    { feed: "eccc-swob", town: "all", ok: true, fetchedAt: NOW - 10 * MINUTE, error: null },
  ], NOW);
  assert.deepEqual(health, [
    { feed: "open-meteo", town: "petawawa", ok: false, fetchedAt: NOW - 30 * MINUTE, ageMinutes: 30, error: "Timed out after 8 seconds" },
    { feed: "eccc-swob", town: "all", ok: true, fetchedAt: NOW - 10 * MINUTE, ageMinutes: 10, error: null },
  ]);
});

// --- stored pulls to weather -----------------------------------------------

const passThrough = {
  stitch: (latest: SourceSeries, earlier: SourceSeries[]): SourceSeries => ({ ...latest, label: `${latest.label} +${earlier.length}` }),
  applyOfficial: (s: SourceSeries, official: unknown): SourceSeries => ({ ...s, label: `${s.label} ${official ? "official" : "no official"}` }),
};

test("the newest good model pull is used and stitched with the same source's earlier pulls", () => {
  const weather = assembleWeather({
    now: NOW,
    pulls: [
      pull({ feed: "open-meteo", town: "petawawa", fetchedAt: NOW - 3 * HOUR, series: [series("eccc-hrdps", "petawawa", NOW - 3 * HOUR, true), series("ecmwf", "petawawa", NOW - 3 * HOUR, false)] }),
      pull({ feed: "open-meteo", town: "petawawa", fetchedAt: NOW - 6 * HOUR, series: [series("eccc-hrdps", "petawawa", NOW - 6 * HOUR, true)] }),
      pull({ feed: "open-meteo", town: "petawawa", fetchedAt: NOW, series: [series("eccc-hrdps", "petawawa", NOW, true), series("ecmwf", "petawawa", NOW, false)] }),
      pull({ feed: "open-meteo", town: "pembroke", fetchedAt: NOW, series: [series("eccc-hrdps", "pembroke", NOW, true)] }),
    ],
    ...passThrough,
  });
  assert.deepEqual(weather.series.petawawa.map((s) => [s.source, s.fetchedAt, s.label]), [
    ["eccc-hrdps", NOW, "eccc-hrdps +2 no official"],
    ["ecmwf", NOW, "ecmwf +1"],
  ]);
  assert.deepEqual(weather.series.pembroke.map((s) => s.label), ["eccc-hrdps +0 no official"]);
});

test("only the primary series is corrected with the forecaster's hourly words", () => {
  const official = { town: "petawawa" as TownId, issuedAt: NOW, periods: [], hourly: [] };
  const weather = assembleWeather({
    now: NOW,
    pulls: [
      pull({ feed: "open-meteo", town: "petawawa", fetchedAt: NOW, series: [series("eccc-hrdps", "petawawa", NOW, true), series("ecmwf", "petawawa", NOW, false)] }),
      pull({ feed: "eccc-citypage", town: "petawawa", fetchedAt: NOW, official }),
    ],
    ...passThrough,
  });
  assert.deepEqual(weather.series.petawawa.map((s) => s.label), ["eccc-hrdps +0 official", "ecmwf +0"]);
  assert.deepEqual(weather.official, { petawawa: official, pembroke: null });
});

test("a failed pull is never used, and a town with no good model pull gets no series", () => {
  const weather = assembleWeather({
    now: NOW,
    pulls: [
      pull({ feed: "open-meteo", town: "petawawa", fetchedAt: NOW, ok: false }),
      pull({ feed: "open-meteo", town: "petawawa", fetchedAt: NOW - 2 * HOUR, series: [series("eccc-hrdps", "petawawa", NOW - 2 * HOUR, true)] }),
    ],
    ...passThrough,
  });
  assert.equal(weather.series.petawawa[0].fetchedAt, NOW - 2 * HOUR);
  assert.deepEqual(weather.series.pembroke, []);
});

test("an old model pull is still used when it is the newest good one, but it is not stitched with pulls more than a day older", () => {
  const weather = assembleWeather({
    now: NOW,
    pulls: [
      pull({ feed: "open-meteo", town: "petawawa", fetchedAt: NOW - 30 * HOUR, series: [series("eccc-hrdps", "petawawa", NOW - 30 * HOUR, true)] }),
      pull({ feed: "open-meteo", town: "petawawa", fetchedAt: NOW - 60 * HOUR, series: [series("eccc-hrdps", "petawawa", NOW - 60 * HOUR, true)] }),
    ],
    ...passThrough,
  });
  assert.deepEqual(weather.series.petawawa.map((s) => [s.fetchedAt, s.label]), [[NOW - 30 * HOUR, "eccc-hrdps +0 no official"]]);
});

test("warnings from the alerts feed and the city page are merged, one per town, kind and headline", () => {
  const weather = assembleWeather({
    now: NOW,
    pulls: [
      pull({ feed: "eccc-alerts", town: "all", fetchedAt: NOW, alerts: [alert("petawawa", "Snowfall warning in effect"), alert("pembroke", "Snowfall warning in effect")] }),
      pull({ feed: "eccc-citypage", town: "petawawa", fetchedAt: NOW, alerts: [alert("petawawa", "SNOWFALL WARNING IN EFFECT "), alert("petawawa", "Freezing rain warning", "freezing_rain")] }),
    ],
    ...passThrough,
  });
  assert.deepEqual(weather.alerts.petawawa.map((a) => a.headline), ["Snowfall warning in effect", "Freezing rain warning"]);
  assert.deepEqual(weather.alerts.pembroke.map((a) => a.headline), ["Snowfall warning in effect"]);
});

test("warnings, the public forecast and the station reading older than a day are not used", () => {
  const old = NOW - 25 * HOUR;
  const weather = assembleWeather({
    now: NOW,
    pulls: [
      pull({ feed: "eccc-alerts", town: "all", fetchedAt: old, alerts: [alert("petawawa", "Old warning")] }),
      pull({ feed: "eccc-citypage", town: "petawawa", fetchedAt: old, official: { town: "petawawa", issuedAt: old, periods: [], hourly: [] } }),
      pull({ feed: "eccc-swob", town: "all", fetchedAt: old, observation: { station: "Test station", at: old, tempC: -4, windKph: 10, gustKph: null, snowDepthCm: 12 } }),
    ],
    ...passThrough,
  });
  assert.deepEqual(weather.alerts, { petawawa: [], pembroke: [] });
  assert.equal(weather.official.petawawa, null);
  assert.equal(weather.observation, null);
});

test("the newest station reading from the last day is passed on", () => {
  const reading = { station: "Test station", at: NOW - HOUR, tempC: -4, windKph: 10, gustKph: null, snowDepthCm: 12 };
  const weather = assembleWeather({ now: NOW, pulls: [pull({ feed: "eccc-swob", town: "all", fetchedAt: NOW - HOUR, observation: reading })], ...passThrough });
  assert.deepEqual(weather.observation, reading);
});

test("a stored pull with nothing in it reads back as empty lists, never as undefined", () => {
  for (const junk of [null, undefined, "text", 7, {}, { series: "no", alerts: 3 }]) {
    assert.deepEqual(pullPayload(junk), { series: [], alerts: [], official: null, observation: null });
  }
});

test("removing duplicate warnings keeps the first of each", () => {
  const out = dedupeAlerts([alert("petawawa", "A"), alert("petawawa", " a "), alert("pembroke", "A"), alert("petawawa", "A", "blowing_snow")]);
  assert.equal(out.length, 3);
});

// --- storms ----------------------------------------------------------------

test("the lowest trigger in Petawawa is Platinum's and in Pembroke it is Gold's", () => {
  const config = makeConfig();
  assert.equal(lowestTrigger(config, "petawawa"), 3);
  assert.equal(lowestTrigger(config, "pembroke"), 5);
});

test("an event counts when the plan number or only the high estimate reaches a trigger", () => {
  const config = makeConfig();
  assert.equal(reachesTrigger(makeEvent({ town: "pembroke", startAt: NOW, hourlyCm: [3, 3] }), config), true);
  assert.equal(reachesTrigger(makeEvent({ town: "pembroke", startAt: NOW, hourlyCm: [2, 2], totalCm: { low: 3, likely: 4, high: 5.5 } }), config), true);
  assert.equal(reachesTrigger(makeEvent({ town: "pembroke", startAt: NOW, hourlyCm: [2, 2] }), config), false);
  assert.equal(reachesTrigger(makeEvent({ town: "petawawa", startAt: NOW, hourlyCm: [2, 2] }), config), true);
});

test("each town's planned event is its first one that reaches a trigger", () => {
  const config = makeConfig();
  const trace = makeEvent({ town: "petawawa", startAt: NOW + 2 * HOUR, hourlyCm: [1] });
  const real = makeEvent({ town: "petawawa", startAt: NOW + 12 * HOUR, hourlyCm: [3, 3, 3] });
  const later = makeEvent({ town: "petawawa", startAt: NOW + 40 * HOUR, hourlyCm: [4, 4] });
  const pem = makeEvent({ town: "pembroke", startAt: NOW + 10 * HOUR, hourlyCm: [3, 3, 3] });
  const events = plannedEvents({ petawawa: makeOutlook("petawawa", [trace, real, later]), pembroke: makeOutlook("pembroke", [pem]) }, config);
  assert.deepEqual(events.map((e) => e.id), [pem.id, real.id]);
});

test("with nothing to plan and no storm open there is no storm", () => {
  assert.deepEqual(matchStorm({ events: [], open: [], tz: TZ }), { kind: "none" });
});

test("with nothing left in the forecast the open storm is kept as it stands", () => {
  const open = [{ id: "storm-a", startAt: NOW - 30 * HOUR, endAt: NOW - 20 * HOUR }, { id: "storm-b", startAt: NOW - 10 * HOUR, endAt: NOW - 4 * HOUR }];
  assert.deepEqual(matchStorm({ events: [], open, tz: TZ }), { kind: "keep", stormId: "storm-b" });
});

test("a new storm is opened around the first planned event and named for the local day the snow starts", () => {
  const pet = makeEvent({ town: "petawawa", startAt: at("2027-01-12", "21:00"), hourlyCm: [2, 3, 3, 1] });
  const pem = makeEvent({ town: "pembroke", startAt: at("2027-01-12", "22:00"), hourlyCm: [2, 3, 3, 1, 1] });
  assert.deepEqual(matchStorm({ events: [pem, pet], open: [], tz: TZ }), {
    kind: "create", startAt: pet.startAt, endAt: pem.endAt, label: "Storm of Tue Jan 12",
  });
  assert.equal(stormLabel(at("2027-01-13", "00:30"), TZ), "Storm of Wed Jan 13");
});

test("an event in the other town two days later is not folded into the new storm", () => {
  const pet = makeEvent({ town: "petawawa", startAt: NOW + 3 * HOUR, hourlyCm: [3, 3] });
  const pem = makeEvent({ town: "pembroke", startAt: NOW + 40 * HOUR, hourlyCm: [3, 3] });
  const match = matchStorm({ events: [pet, pem], open: [], tz: TZ });
  assert.deepEqual(match, { kind: "create", startAt: pet.startAt, endAt: pet.endAt, label: stormLabel(pet.startAt, TZ) });
});

test("an open storm within six hours of the planned event is that event's storm, and its window follows the forecast", () => {
  const event = makeEvent({ town: "petawawa", startAt: NOW + 5 * HOUR, hourlyCm: [2, 3, 3, 2] });
  const open = [{ id: "storm-a", startAt: NOW - 4 * HOUR, endAt: NOW }];
  assert.deepEqual(matchStorm({ events: [event], open, tz: TZ }), { kind: "existing", stormId: "storm-a", startAt: event.startAt, endAt: event.endAt });
});

test("an open storm more than six hours away from the planned event is left alone and a new storm is opened", () => {
  const event = makeEvent({ town: "petawawa", startAt: NOW + 7 * HOUR, hourlyCm: [2, 3, 3, 2] });
  const open = [{ id: "storm-a", startAt: NOW - 4 * HOUR, endAt: NOW }];
  assert.equal(matchStorm({ events: [event], open, tz: TZ }).kind, "create");
});

test("a matched storm's window spans both towns' events", () => {
  const pet = makeEvent({ town: "petawawa", startAt: NOW + HOUR, hourlyCm: [3, 3, 3] });
  const pem = makeEvent({ town: "pembroke", startAt: NOW + 2 * HOUR, hourlyCm: [3, 3, 3, 3] });
  const open = [{ id: "storm-a", startAt: NOW + HOUR, endAt: NOW + 4 * HOUR }];
  assert.deepEqual(matchStorm({ events: [pet, pem], open, tz: TZ }), { kind: "existing", stormId: "storm-a", startAt: pet.startAt, endAt: pem.endAt });
});

test("an event that had ended when its storm was closed is dropped from the outlook", () => {
  const done = makeEvent({ town: "petawawa", startAt: NOW - 12 * HOUR, hourlyCm: [3, 3, 3] });
  const next = makeEvent({ town: "petawawa", startAt: NOW + 20 * HOUR, hourlyCm: [3, 3, 3] });
  const outlook = makeOutlook("petawawa", [done, next]);
  const closed = [{ id: "storm-a", startAt: done.startAt, endAt: done.endAt, closedAt: NOW - HOUR }];
  assert.deepEqual(dropClosedEvents(outlook, closed).events.map((e) => e.id), [next.id]);
  assert.equal(dropClosedEvents(outlook, []), outlook);
});

test("snow still falling after a storm was closed stays in the outlook", () => {
  const ongoing = makeEvent({ town: "petawawa", startAt: NOW - 6 * HOUR, hourlyCm: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1] });
  const closed = [{ id: "storm-a", startAt: ongoing.startAt, endAt: NOW - HOUR, closedAt: NOW - HOUR }];
  const outlook = makeOutlook("petawawa", [ongoing]);
  assert.equal(dropClosedEvents(outlook, closed), outlook);
});

// --- store, alert, AI ------------------------------------------------------

test("two signatures are the same only when every town's status, pass count, first roll and plan depth match", () => {
  assert.equal(sameSignature(sig("GO", "GO"), sig("GO", "GO")), true);
  assert.equal(sameSignature(sig("GO", "GO"), sig("GO", "STANDBY")), false);
  assert.equal(sameSignature(sig("GO", "GO"), sig("GO", "GO", { passCount: 3 })), false);
  assert.equal(sameSignature(sig("GO", "GO"), sig("GO", "GO", { firstRollAt: NOW })), false);
  assert.equal(sameSignature(sig("GO", "GO"), sig("GO", "GO", { planCm: 9.5 })), false);
  assert.equal(sameSignature(sig("GO", "GO"), { ...sig("GO", "GO"), breakdown: true }), false);
  assert.equal(sameSignature(sig("GO", "GO"), null), false);
});

/** Petawawa's pass list the way the engine writes it into a signature: one made-up pass per mark, four hours apart. */
const marks = (...done: boolean[]) => done.map((d, i) => ({ id: `petawawa:pass:${i + 1}`, rollAt: NOW + (8 + 4 * i) * HOUR, done: d }));

test("ticking a pass done makes the signature different", () => {
  const before = sig("GO", "GO", { passes: marks(false, false) });
  assert.equal(sameSignature(before, sig("GO", "GO", { passes: marks(false, false) })), true);
  assert.equal(sameSignature(before, sig("GO", "GO", { passes: marks(true, false) })), false);
  assert.equal(sameSignature(before, sig("GO", "GO", { passes: marks(false, true) })), false);
});

test("ticking a pass done is stored as a new run even on a look at the page that pulled nothing", () => {
  const previous = { createdAt: NOW - 20 * MINUTE, signature: sig("GO", "GO", { passes: marks(false, false) }), stormId: "storm-a" };
  const look = { trigger: "view", pulled: false, now: NOW, stormId: "storm-a", previous };
  assert.equal(shouldStoreRun({ ...look, signature: sig("GO", "GO", { passes: marks(false, false) }) }), false);
  assert.equal(shouldStoreRun({ ...look, signature: sig("GO", "GO", { passes: marks(true, false) }) }), true);
});

test("a pass with a new start, a new id or a pass more or less makes the signature different", () => {
  const before = sig("GO", "GO", { passes: marks(false, false) });
  const moved = marks(false, false);
  moved[1].rollAt += 30 * MINUTE;
  assert.equal(sameSignature(before, sig("GO", "GO", { passes: moved })), false);
  const renamed = marks(false, false);
  renamed[1].id = "petawawa:pass:other";
  assert.equal(sameSignature(before, sig("GO", "GO", { passes: renamed })), false);
  assert.equal(sameSignature(before, sig("GO", "GO", { passes: marks(false, false, false) })), false);
  assert.equal(sameSignature(before, sig("GO", "GO", { passes: marks(false) })), false);
});

test("the same passes in a different order are the same signature", () => {
  const inOrder = sig("GO", "GO", { passes: marks(true, false, false) });
  const shuffled = sig("GO", "GO", { passes: [marks(true, false, false)[2], marks(true, false, false)[0], marks(true, false, false)[1]] });
  assert.equal(sameSignature(inOrder, shuffled), true);
  assert.equal(sameSignature(shuffled, inOrder), true);
});

test("two old signatures without the pass list compare by the four old fields", () => {
  assert.equal(sameSignature(sig("GO", "GO"), sig("GO", "GO")), true);
  assert.equal(sameSignature(sig("GO", "GO"), sig("STANDBY", "GO")), false);
  assert.equal(sameSignature(sig("GO", "GO"), sig("GO", "GO", { passCount: 3 })), false);
  assert.equal(sameSignature(sig("GO", "GO"), sig("GO", "GO", { firstRollAt: NOW + 9 * HOUR })), false);
  assert.equal(sameSignature(sig("GO", "GO"), sig("GO", "GO", { planCm: 10 })), false);
});

test("a signature with the pass list and an old one without it are different", () => {
  assert.equal(sameSignature(sig("GO", "GO", { passes: marks(false, false) }), sig("GO", "GO")), false);
  assert.equal(sameSignature(sig("GO", "GO"), sig("GO", "GO", { passes: marks(false, false) })), false);
  assert.equal(sameSignature(sig("GO", "GO", { passes: [] }), sig("GO", "GO")), false);
});

const storeBase = { trigger: "view", pulled: false, now: NOW, signature: sig("GO", "GO"), stormId: "storm-a" };
const previousRun = (minutesAgo: number) => ({ createdAt: NOW - minutesAgo * MINUTE, signature: sig("GO", "GO"), stormId: "storm-a" });

test("the first run is always stored", () => {
  assert.equal(shouldStoreRun({ ...storeBase, previous: null }), true);
});

test("a look at the page that pulled nothing and reached the same plan within the hour is not stored", () => {
  assert.equal(shouldStoreRun({ ...storeBase, previous: previousRun(20) }), false);
  assert.equal(shouldStoreRun({ ...storeBase, trigger: "cron", previous: previousRun(59) }), false);
});

test("the same plan is stored again once the run before it is an hour old", () => {
  assert.equal(shouldStoreRun({ ...storeBase, previous: previousRun(60) }), true);
});

test("a run is stored when the weather was pulled, when the plan changed, when the storm changed, or when a person asked for it", () => {
  assert.equal(shouldStoreRun({ ...storeBase, pulled: true, previous: previousRun(20) }), true);
  assert.equal(shouldStoreRun({ ...storeBase, signature: sig("GO", "STANDBY"), previous: previousRun(20) }), true);
  assert.equal(shouldStoreRun({ ...storeBase, stormId: "storm-b", previous: previousRun(20) }), true);
  for (const trigger of ["manual", "breakdown", "measured", "state"]) {
    assert.equal(shouldStoreRun({ ...storeBase, trigger, previous: previousRun(20) }), true);
  }
});

/** A scheduled check that found a material change, with a town active and no alert sent before. */
const alertBase = { trigger: "cron", material: true, statusChanged: false, newCritical: false, active: true, lastAlertAt: null as number | null, now: NOW };

test("the dispatcher is alerted on a material change found by a scheduled check or a look at the page", () => {
  assert.equal(shouldAlert(alertBase), true);
  assert.equal(shouldAlert({ ...alertBase, trigger: "view" }), true);
});

test("a plan made because the dispatcher did something never alerts them", () => {
  for (const trigger of ["manual", "breakdown", "measured", "state"]) {
    assert.equal(shouldAlert({ ...alertBase, trigger, statusChanged: true, newCritical: true }), false, trigger);
  }
});

test("a second material change inside 60 minutes of the last alert is held back", () => {
  assert.equal(shouldAlert({ ...alertBase, lastAlertAt: NOW - 59 * MINUTE }), false);
});

test("a material change alerts again once the last alert is 60 minutes old", () => {
  assert.equal(shouldAlert({ ...alertBase, lastAlertAt: NOW - 60 * MINUTE }), true);
});

test("a town changing status always alerts, even right after another alert", () => {
  assert.equal(shouldAlert({ ...alertBase, statusChanged: true, lastAlertAt: NOW - 5 * MINUTE }), true);
  assert.equal(shouldAlert({ ...alertBase, statusChanged: true, active: false, lastAlertAt: NOW - 5 * MINUTE }), true);
});

test("a new critical flag always alerts, even when nothing else changed", () => {
  assert.equal(shouldAlert({ ...alertBase, material: false, newCritical: true, lastAlertAt: NOW - 5 * MINUTE }), true);
});

test("there is no alert for a change that is not material, or while every town stands down before and after", () => {
  assert.equal(shouldAlert({ ...alertBase, material: false }), false);
  assert.equal(shouldAlert({ ...alertBase, active: false }), false);
});

test("an alert time that could not be read does not hold an alert back", () => {
  assert.equal(shouldAlert({ ...alertBase, lastAlertAt: Number.NaN }), true);
});

test("a town counts as active on GO or STANDBY only", () => {
  assert.equal(anyTownActive(sig("STAND_DOWN", "STANDBY")), true);
  assert.equal(anyTownActive(sig("STAND_DOWN", "STAND_DOWN")), false);
  assert.equal(anyTownActive(null), false);
});

test("the AI is never asked while every town stands down", () => {
  assert.equal(shouldTryAi({ signature: sig("STAND_DOWN", "STAND_DOWN"), material: true, haveAiWords: false }), false);
});

test("the AI is asked on a material change, or when the storm has no AI words that still hold", () => {
  assert.equal(shouldTryAi({ signature: sig("GO", "STAND_DOWN"), material: true, haveAiWords: true }), true);
  assert.equal(shouldTryAi({ signature: sig("GO", "STAND_DOWN"), material: false, haveAiWords: false }), true);
  assert.equal(shouldTryAi({ signature: sig("GO", "STAND_DOWN"), material: false, haveAiWords: true }), false);
});

const rulesWords: Words = {
  source: "rules", model: null, explanation: "Rules explanation.",
  customer: [
    { town: "petawawa", tier: "gold", text: "Rules Gold text.", holdUntil: NOW + 13 * HOUR },
    { town: "petawawa", tier: "silver", text: "Rules Silver text.", holdUntil: NOW + 13 * HOUR },
  ],
};

test("AI customer texts take the hold time from the rules draft for the same town and package", () => {
  const words = mergeAiWords(rulesWords, {
    model: "test-model", explanation: "AI explanation.",
    customer: [{ town: "petawawa", tier: "gold", text: "AI Gold text." }, { town: "pembroke", tier: "gold", text: "Not drafted by the rules." }],
  });
  assert.equal(words.source, "ai");
  assert.equal(words.model, "test-model");
  assert.equal(words.explanation, "AI explanation.");
  assert.deepEqual(words.customer, [
    { town: "petawawa", tier: "gold", text: "AI Gold text.", holdUntil: NOW + 13 * HOUR },
    { town: "petawawa", tier: "silver", text: "Rules Silver text.", holdUntil: NOW + 13 * HOUR },
  ]);
});

const aiWords: Words = {
  source: "ai", model: "test-model", explanation: "AI explanation with 9 cm.",
  customer: [
    { town: "petawawa", tier: "gold", text: "AI Gold text.", holdUntil: 1 },
    { town: "petawawa", tier: "silver", text: "AI Silver text.", holdUntil: 1 },
  ],
};
const carryBase = { previous: aiWords, sameStorm: true, material: false, rulesDrafts: rulesWords.customer, stillTrue: () => true };

test("AI words from the run before are kept when nothing material changed, with fresh hold times", () => {
  const words = carriedAiWords(carryBase);
  assert.equal(words?.source, "ai");
  assert.equal(words?.explanation, "AI explanation with 9 cm.");
  assert.deepEqual(words?.customer.map((c) => [c.text, c.holdUntil]), [["AI Gold text.", NOW + 13 * HOUR], ["AI Silver text.", NOW + 13 * HOUR]]);
});

test("AI words are not kept after a material change, for another storm, or when the run before used rules words", () => {
  assert.equal(carriedAiWords({ ...carryBase, material: true }), null);
  assert.equal(carriedAiWords({ ...carryBase, sameStorm: false }), null);
  assert.equal(carriedAiWords({ ...carryBase, previous: rulesWords }), null);
  assert.equal(carriedAiWords({ ...carryBase, previous: null }), null);
});

test("AI words are not kept once a number in them is no longer in the plan", () => {
  assert.equal(carriedAiWords({ ...carryBase, stillTrue: (text) => !text.includes("9 cm") }), null);
  assert.equal(carriedAiWords({ ...carryBase, stillTrue: (text) => !text.includes("Silver") }), null);
});

test("AI words are not kept when the set of customer drafts changed", () => {
  assert.equal(carriedAiWords({ ...carryBase, rulesDrafts: rulesWords.customer.slice(0, 1) }), null);
  const other = [rulesWords.customer[0], { ...rulesWords.customer[1], tier: "bronze" as const }];
  assert.equal(carriedAiWords({ ...carryBase, rulesDrafts: other }), null);
});

test("housekeeping runs on the first scheduled check at or after four in the morning on a day it has not run", () => {
  assert.equal(housekeepingDue({ trigger: "cron", now: at("2027-01-12", "04:07"), tz: TZ, lastDay: "2027-01-11" }), true);
  assert.equal(housekeepingDue({ trigger: "cron", now: at("2027-07-12", "04:59"), tz: TZ, lastDay: null }), true);
});

test("housekeeping still runs later in the day when the four o'clock check was missed", () => {
  assert.equal(housekeepingDue({ trigger: "cron", now: at("2027-01-12", "13:20"), tz: TZ, lastDay: "2027-01-11" }), true);
});

test("housekeeping does not run twice in one local day, before four in the morning, or on a look at the page", () => {
  assert.equal(housekeepingDue({ trigger: "cron", now: at("2027-01-12", "05:07"), tz: TZ, lastDay: "2027-01-12" }), false);
  assert.equal(housekeepingDue({ trigger: "cron", now: at("2027-01-12", "03:59"), tz: TZ, lastDay: "2027-01-11" }), false);
  assert.equal(housekeepingDue({ trigger: "view", now: at("2027-01-12", "04:07"), tz: TZ, lastDay: null }), false);
});

// --- salt add-on customers -------------------------------------------------

test("a reservation's town comes from its city text, whatever the capitals, and other towns are left out", () => {
  assert.equal(saltTown("Petawawa"), "petawawa");
  assert.equal(saltTown("  PEMBROKE, ON "), "pembroke");
  assert.equal(saltTown("Garrison Petawawa"), "petawawa");
  assert.equal(saltTown("Deep River"), null);
  assert.equal(saltTown(null), null);
});

test("the salt list is street addresses by town, each once, in a steady order", () => {
  const list = groupSalt([
    { streetAddress: "12 Example Maple Dr", city: "Petawawa" },
    { streetAddress: " 3  Example Birch Cres ", city: "petawawa" },
    { streetAddress: "12 example maple dr", city: "Petawawa" },
    { streetAddress: "8 Example Pine St", city: "Pembroke" },
    { streetAddress: "99 Example Far Rd", city: "Deep River" },
    { streetAddress: "", city: "Pembroke" },
  ]);
  assert.deepEqual(list, { petawawa: ["3 Example Birch Cres", "12 Example Maple Dr"], pembroke: ["8 Example Pine St"] });
});

test("a month and day is read from MM-DD, with or without the leading zeros", () => {
  assert.deepEqual(parseMonthDay("08-01"), { month: 8, day: 1 });
  assert.deepEqual(parseMonthDay("8-1"), { month: 8, day: 1 });
  assert.deepEqual(parseMonthDay(" 12-31 "), { month: 12, day: 31 });
  assert.equal(monthDayText({ month: 8, day: 1 }), "08-01");
  assert.equal(monthDayText({ month: 11, day: 15 }), "11-15");
});

test("a month and day that no year or not every year has is not read", () => {
  for (const bad of ["", "August 1", "08/01", "13-01", "00-10", "04-31", "02-30", "02-29", "2026-08-01", "8"]) assert.equal(parseMonthDay(bad), null, bad);
  assert.equal(parseMonthDay(801 as unknown as string), null);
});

test("before the start day the season is the one that began last year", () => {
  assert.equal(seasonStartAt(at("2027-07-31", "23:59"), "08-01", TZ), at("2026-08-01", "00:00"));
  assert.equal(seasonStartAt(at("2027-03-15", "12:00"), "08-01", TZ), at("2026-08-01", "00:00"));
});

test("on the start day the new season has begun, from local midnight", () => {
  assert.equal(seasonStartAt(at("2027-08-01", "00:00"), "08-01", TZ), at("2027-08-01", "00:00"));
  assert.equal(seasonStartAt(at("2027-08-01", "14:30"), "08-01", TZ), at("2027-08-01", "00:00"));
  assert.equal(seasonStartAt(at("2027-08-01", "00:00") - MINUTE, "08-01", TZ), at("2026-08-01", "00:00"));
});

test("after the start day the season is the one that began this year", () => {
  assert.equal(seasonStartAt(at("2027-08-02", "10:00"), "08-01", TZ), at("2027-08-01", "00:00"));
  assert.equal(seasonStartAt(at("2027-12-24", "18:00"), "08-01", TZ), at("2027-08-01", "00:00"));
});

test("the season carries across New Year: a January storm belongs to the season that began in the fall", () => {
  assert.equal(seasonStartAt(at("2026-12-31", "23:59"), "11-15", TZ), at("2026-11-15", "00:00"));
  assert.equal(seasonStartAt(at("2027-01-01", "00:00"), "11-15", TZ), at("2026-11-15", "00:00"));
  assert.equal(seasonStartAt(NOW, "08-01", TZ), at("2026-08-01", "00:00"));
});

test("a season that starts on January 1 turns over at New Year", () => {
  assert.equal(seasonStartAt(at("2026-12-31", "23:59"), "01-01", TZ), at("2026-01-01", "00:00"));
  assert.equal(seasonStartAt(at("2027-01-01", "00:00"), "01-01", TZ), at("2027-01-01", "00:00"));
});

test("the season start is midnight in the company time zone, not in UTC", () => {
  // August 1 at midnight in Toronto is 4:00 a.m. UTC (daylight time).
  assert.equal(seasonStartAt(Date.UTC(2027, 7, 1, 12), "08-01", TZ), Date.UTC(2027, 7, 1, 4));
  // 2:00 a.m. UTC on August 1 is still July 31 in Toronto: last year's season.
  assert.equal(seasonStartAt(Date.UTC(2027, 7, 1, 2), "08-01", TZ), Date.UTC(2026, 7, 1, 4));
  assert.equal(seasonStartAt(Date.UTC(2027, 7, 1, 2), "08-01", "UTC"), Date.UTC(2027, 7, 1, 0));
});

test("a season start that cannot be read gives no season start", () => {
  for (const bad of ["", "August 1", "13-01", "02-29"]) assert.equal(seasonStartAt(NOW, bad, TZ), null, bad);
});

// --- storm state, versions, learning ---------------------------------------

test("a storm state read from the database comes back whole even when parts are missing or wrong", () => {
  assert.deepEqual(cleanStormState(null), { down: [], donePassIds: [], onCall: [], pinnedRolls: {} });
  assert.deepEqual(cleanStormState({ down: ["TR2", "TR2", 7, " "], donePassIds: "x", onCall: [{ town: "pembroke", size: "two_car", when: "during" }, { town: "ottawa", size: "two_car" }, { town: "petawawa", size: "huge" }] }), {
    down: ["TR2"], donePassIds: [], onCall: [{ town: "pembroke", size: "two_car", when: "during" }], pinnedRolls: {},
  });
});

test("pinned roll times read from the database keep only real times", () => {
  const read = cleanStormState({ pinnedRolls: { "a:night:1": NOW, "a:main:2": "soon", "a:main:3": Number.NaN, " ": NOW } });
  assert.deepEqual(read.pinnedRolls, { "a:night:1": NOW });
  assert.deepEqual(cleanStormState({ pinnedRolls: [NOW] }).pinnedRolls, {});
});

test("a state change replaces only the parts it names", () => {
  const before = { down: ["TR2"], donePassIds: ["a:night:1"], onCall: [], pinnedRolls: { "a:night:1": NOW } };
  assert.deepEqual(patchStormState(before, { donePassIds: ["a:night:1", "a:main:2"] }), { down: ["TR2"], donePassIds: ["a:night:1", "a:main:2"], onCall: [], pinnedRolls: { "a:night:1": NOW } });
  assert.deepEqual(patchStormState(before, { down: [] }), { down: [], donePassIds: ["a:night:1"], onCall: [], pinnedRolls: { "a:night:1": NOW } });
  assert.deepEqual(patchStormState(before, { pinnedRolls: {} }), { down: ["TR2"], donePassIds: ["a:night:1"], onCall: [], pinnedRolls: {} });
});

test("a state change is described in one plain line, and no change gives no line", () => {
  const before = { down: [], donePassIds: [], onCall: [], pinnedRolls: {} };
  const after = { down: ["TR2"], donePassIds: ["a:night:1"], onCall: [{ town: "petawawa" as TownId, size: "one_car" as const, when: "pre" as const }], pinnedRolls: {} };
  assert.equal(describeStateChange(before, after), "Units down: none to TR2. Passes marked done: 0 to 1. On-call stops booked: 0 to 1");
  assert.equal(describeStateChange(before, before), "");
});

test("the first approved dispatch is version 1 and each one after it goes up by one", () => {
  assert.equal(nextDispatchVersion(null), 1);
  assert.equal(nextDispatchVersion({ version: 1 }), 2);
  assert.equal(nextDispatchVersion({ version: 7 }), 8);
  assert.equal(nextDispatchVersion({ version: "x" }), 1);
});

test("a plan's pass count adds both towns", () => {
  assert.equal(planPassCount(planWith({ petawawa: { status: "GO", event: null, passes: 3 }, pembroke: { status: "GO", event: null, passes: 2 } })), 5);
  assert.equal(planPassCount(planWith({})), 0);
});

test("a route's real times come back oldest first, skipping storms that did not time it", () => {
  const history = routeHistory("tr1-gold_platinum", [
    { closedAt: 300, routeMinutes: { "tr1-gold_platinum": 172 } },
    { closedAt: 100, routeMinutes: { "tr1-gold_platinum": 190, "tr2-gold_platinum": 200 } },
    { closedAt: 200, routeMinutes: { "tr2-gold_platinum": 210 } },
    { closedAt: 250, routeMinutes: null },
    { closedAt: 260, routeMinutes: { "tr1-gold_platinum": 0 } },
  ]);
  assert.deepEqual(history, [190, 172]);
});

// --- settings change line --------------------------------------------------

test("saving settings unchanged says nothing changed", () => {
  assert.equal(describeConfigChange(makeConfig(), makeConfig()), "No settings changed.");
});

test("a changed setting is named with its old and new value", () => {
  const after = makeConfig();
  after.rules.clearBy = "06:30";
  after.tiers.gold.triggerCm = 6;
  assert.equal(describeConfigChange(makeConfig(), after), "Settings changed: rules.clearBy: 07:00 to 06:30; tiers.gold.triggerCm: 5 to 6.");
});

test("a change to the route table is counted, not listed", () => {
  const after = makeConfig();
  after.routes[0].minPerDriveway = 4.5;
  after.routes[1].stops.gold = 31;
  after.units[0].maxShiftHours = 11;
  assert.equal(describeConfigChange(makeConfig(), after), "Settings changed: Units: 1 changed; Routes: 2 changed.");
});

test("a long list of changed settings is cut short with a count of the rest", () => {
  const after = makeConfig();
  after.rules.bufferMin = 45;
  after.rules.heavyCm = 18;
  after.rules.longEventHours = 10;
  after.rules.restHours = 9;
  const line = describeConfigChange(makeConfig(), after, 2);
  assert.match(line, /^Settings changed: rules\.bufferMin: 30 to 45; rules\.heavyCm: 15 to 18; and 2 more\.$/);
});

test("no line the run loop writes for people contains an em dash or an en dash", () => {
  const after = makeConfig();
  after.rules.clearBy = "06:30";
  after.routes[0].minPerDriveway = 4.5;
  const lines = [
    stormLabel(NOW, TZ),
    describeConfigChange(makeConfig(), after),
    describeStateChange({ down: [], donePassIds: [], onCall: [], pinnedRolls: {} }, { down: ["TR1"], donePassIds: ["x"], onCall: [], pinnedRolls: {} }),
  ];
  for (const line of lines) assert.doesNotMatch(line, /[\u2013\u2014]/);
});
