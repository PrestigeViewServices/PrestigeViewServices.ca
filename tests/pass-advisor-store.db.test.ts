import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mergeConfig } from "../lib/pass-advisor/config-validate";
import { DEFAULT_CONFIG } from "../lib/pass-advisor/defaults";
import { buildPlan } from "../lib/pass-advisor/engine";
import { learnedMinPerDriveway } from "../lib/pass-advisor/learning";
import { planPassCount } from "../lib/pass-advisor/run-shared";
import { HOUR } from "../lib/pass-advisor/time";
import type { ActualLog, Config, Measurement, Plan, PlanChange, TownId, TownOutlook } from "../lib/pass-advisor/types";
import type { AckRecord, PlanWords, RunRecord, StormRecord } from "../lib/pass-advisor/server/records";
import { at, makeConfig, makeEvent, makeInput } from "./fixtures/pass-advisor-config";
// @ts-ignore A type check that has no Prisma client cannot see this module. The project's own type check can.
import type { PrismaClient } from "@prisma/client";

/**
 * Database tests for Scout's store. They need a THROWAWAY Postgres whose name
 * ends in "_test". Every address, person and number here is made up.
 *
 * The Prisma client and the store are loaded when the tests start, after
 * DATABASE_URL points at the test database, so this file loads (and skips)
 * where there is no database and no Prisma client.
 */

const url = process.env.TEST_DATABASE_URL ?? "";
const dbName = url ? new URL(url).pathname.replace(/^\//, "") : "";
const usable = !!url && dbName.endsWith("_test");
const skip = usable ? false : url ? "TEST_DATABASE_URL must name a database ending in _test" : "TEST_DATABASE_URL not set";

// @ts-ignore Same reason as the Prisma import above: the store needs the Prisma client and the "@/" paths.
type Store = typeof import("@/lib/pass-advisor/server/store");
type ClientClass = new (options: { datasources: { db: { url: string } } }) => PrismaClient;

async function loadPrismaClient(): Promise<ClientClass> {
  // @ts-ignore Same reason as the Prisma import above.
  const mod = (await import("@prisma/client")) as unknown as { PrismaClient?: ClientClass; default?: { PrismaClient?: ClientClass } };
  const found = mod.PrismaClient ?? mod.default?.PrismaClient;
  assert.ok(found, "the Prisma client is installed");
  return found;
}

async function loadStore(): Promise<Store> {
  try {
    // @ts-ignore Same reason as the Prisma import above.
    return await import("@/lib/pass-advisor/server/store");
  } catch {
    // A test runner that does not follow the "@/" paths: the same file by its place on disk.
    const byPlace = "../lib/pass-advisor/server/store";
    return (await import(byPlace)) as Store;
  }
}

let db: PrismaClient;
let store: Store;

const BY = "Test Dispatcher";
const NOW = at("2027-01-12", "15:00");
const SNOW_START = at("2027-01-12", "21:00");
const SNOW_TABLES = '"SnowSetting", "SnowWeatherPull", "SnowMeasurement", "SnowPlanRun", "SnowStorm", "SnowDispatchAck"';
const LOG_TYPES = ["snow_storm", "snow_setting", "snow_measurement"];
const TEST_EMAIL_START = "scout-store-test-";

before(async () => {
  if (!usable) return;
  process.env.DATABASE_URL = url;
  const Client = await loadPrismaClient();
  db = new Client({ datasources: { db: { url } } });
  store = await loadStore();
  await db.$executeRawUnsafe(`TRUNCATE ${SNOW_TABLES} RESTART IDENTITY`);
  await db.winterReservation.deleteMany({ where: { email: { startsWith: TEST_EMAIL_START } } });
  await db.activityLog.deleteMany({ where: { entityType: { in: LOG_TYPES } } });
});
after(async () => {
  if (!db) return;
  await db.winterReservation.deleteMany({ where: { email: { startsWith: TEST_EMAIL_START } } });
  await db.activityLog.deleteMany({ where: { entityType: { in: LOG_TYPES } } });
  await db.$disconnect();
});

/** A made-up snow night in Petawawa: 10 cm from 9 p.m., planned that afternoon. */
function makePlan(config: Config, now = NOW): { plan: Plan; outlooks: Record<TownId, TownOutlook> } {
  const input = makeInput({ now, config, petawawa: [makeEvent({ startAt: SNOW_START, hourlyCm: [2, 3, 3, 2] })] });
  return { plan: buildPlan(input), outlooks: input.outlooks };
}

const RULE_WORDS: PlanWords = { source: "rules", model: null, explanation: "Test words for a test plan.", customer: [] };
const CHANGE: PlanChange = { material: true, lines: ["Test change line."] };

async function saveRunFor(stormId: string, config: Config, createdAt: number): Promise<RunRecord> {
  const { plan, outlooks } = makePlan(config);
  return store.saveRun(db, {
    createdAt, trigger: "manual", stormId, plan, outlooks, change: CHANGE, words: RULE_WORDS,
    official: { petawawa: null, pembroke: null }, observation: null,
  });
}

function makeActual(routeId: string, minutes: number): ActualLog {
  return {
    measuredCm: { petawawa: 9.5, pembroke: null },
    passes: [{ town: "petawawa", kind: "other", rollAt: at("2027-01-13", "01:00"), finishAt: at("2027-01-13", "05:00"), units: ["TR1"] }],
    routeMinutes: { [routeId]: minutes },
    goldPlatinumClearAt: { petawawa: at("2027-01-13", "05:00"), pembroke: null },
    missedStops: 0, complaints: 0, damage: 0, saltApplications: 0, onCallRevenueCents: 0, saltRevenueCents: 0,
  };
}

type LogLine = { action: string; summary: string | null; actorName: string | null };
const logFor = (entityType: string, entityId: string): Promise<LogLine[]> =>
  db.activityLog.findMany({ where: { entityType, entityId }, orderBy: { createdAt: "asc" } });

/** The route whose real times the learning tests log. */
const learningRoute = (config: Config) => {
  const route = config.routes.find((r) => r.town === "petawawa" && r.set === "gold_platinum" && !r.breakdown);
  assert.ok(route, "the fixture has a Petawawa Gold and Platinum route");
  return route;
};

test("with nothing saved the settings are the defaults, and saved settings come back whole", { skip }, async () => {
  assert.deepEqual(await store.getConfig(), mergeConfig(null));

  const config = makeConfig();
  config.rules.shadowEvents = 1;
  const saved = await store.saveConfig(config, BY);
  assert.deepEqual(saved, { ok: true, problems: [] });
  assert.deepEqual(await store.getConfig(), mergeConfig(JSON.parse(JSON.stringify(config))));
  assert.equal((await store.getConfig()).yard.address, "1 Example Yard Road, Testville");

  const log = await logFor("snow_setting", "config");
  assert.equal(log.length, 1);
  assert.equal(log[0].action, "settings_saved");
  assert.equal(log[0].actorName, BY);

  // A second save says what changed in one line.
  config.rules.shadowEvents = 2;
  assert.equal((await store.saveConfig(config, BY)).ok, true);
  const again = await logFor("snow_setting", "config");
  assert.equal(again.length, 2);
  assert.match(again[1].summary ?? "", /shadowEvents: 1 to 2/);
  assert.doesNotMatch(again[1].summary ?? "", /[\u2013\u2014]/);
});

test("a part-saved setting is laid over the defaults", { skip }, async () => {
  const value = { rules: { shadowEvents: 1 } };
  await db.snowSetting.upsert({ where: { key: "config" }, create: { key: "config", value }, update: { value } });
  const config = await store.getConfig();
  assert.equal(config.rules.shadowEvents, 1);
  assert.equal(config.timezone, DEFAULT_CONFIG.timezone);
  assert.equal(config.routes.length, DEFAULT_CONFIG.routes.length);
  assert.deepEqual(config, mergeConfig(value));
});

test("settings with a problem are refused and nothing is saved", { skip }, async () => {
  const good = makeConfig();
  good.rules.shadowEvents = 1;
  assert.equal((await store.saveConfig(good, BY)).ok, true);

  const bad = makeConfig();
  bad.rules.shadowEvents = -1;
  const result = await store.saveConfig(bad, BY);
  assert.equal(result.ok, false);
  assert.ok(result.problems.length > 0);
  assert.equal((await store.getConfig()).rules.shadowEvents, 1);
});

test("a yard measurement is saved, shown for 48 hours, and can be removed", { skip }, async () => {
  await store.addMeasurement({ town: "petawawa", cm: 7.5, at: NOW - HOUR, note: "  Test reading at the yard  " }, BY);
  await store.addMeasurement({ town: "pembroke", cm: 3, at: NOW - 60 * HOUR }, BY);
  await assert.rejects(() => store.addMeasurement({ town: "petawawa", cm: -1, at: NOW }, BY));

  const view = await store.loadView(NOW);
  assert.ok(view);
  const shown: (Measurement & { id: string; by: string | null })[] = view.measurements;
  assert.equal(shown.length, 1, "the reading from 60 hours ago is too old to show");
  assert.equal(shown[0].town, "petawawa");
  assert.equal(shown[0].cm, 7.5);
  assert.equal(shown[0].at, NOW - HOUR);
  assert.equal(shown[0].note, "Test reading at the yard");
  assert.equal(shown[0].by, BY);

  const log = await logFor("snow_measurement", shown[0].id);
  assert.equal(log.length, 1);
  assert.equal(log[0].action, "measurement_added");

  await store.deleteMeasurement(shown[0].id, BY);
  assert.equal((await store.loadView(NOW))?.measurements.length, 0);
  assert.equal((await logFor("snow_measurement", shown[0].id)).length, 2);
});

let firstStormId = "";
let secondStormId = "";

test("a new storm starts in shadow mode, takes state changes, and cannot be approved", { skip }, async () => {
  const config = await store.getConfig();
  assert.equal(config.rules.shadowEvents, 1);

  const storm = await store.openStorm({ label: "Storm of Tue Jan 12", startAt: SNOW_START, endAt: SNOW_START + 4 * HOUR }, BY);
  assert.ok(storm);
  firstStormId = storm.id;
  assert.equal(storm.status, "open");
  assert.equal(storm.shadow, true);
  assert.deepEqual(storm.state, { down: [], donePassIds: [], onCall: [], pinnedRolls: {} });
  assert.equal(storm.dispatch, null);

  await store.setStormState(storm.id, { down: ["TR2"] }, BY);
  await store.setStormState(storm.id, { donePassIds: ["test-pass-1"] }, BY);
  await store.setStormState(storm.id, { onCall: [{ town: "pembroke", size: "two_car", when: "pre" }] }, BY);
  const after = await store.getStorm(storm.id);
  assert.deepEqual(after?.state, { down: ["TR2"], donePassIds: ["test-pass-1"], onCall: [{ town: "pembroke", size: "two_car", when: "pre" }], pinnedRolls: {} });
  await assert.rejects(() => store.setStormState("no-such-storm", { down: [] }, BY));

  const run = await saveRunFor(storm.id, config, NOW);
  assert.ok(planPassCount(run.plan) > 0, "the test plan has passes");
  const refused = await store.approveStorm(storm.id, run.id, BY, NOW);
  assert.equal(refused.ok, false);
  assert.match(refused.error ?? "", /^Shadow mode: the first 1 event is plan and compare only\.$/);
  assert.equal((await store.getStorm(storm.id))?.dispatch, null);
  assert.equal(await store.publishedDispatch(), null);

  const view = await store.loadView(NOW);
  assert.equal(view?.storm?.id, storm.id);
  assert.equal(view?.run?.id, run.id);
  assert.deepEqual(view?.shadow, { shadow: true, remaining: 1 });
  assert.equal(typeof view?.crewTotal, "number");
  assert.deepEqual(view?.acks, []);
});

test("closing needs what was really done, then stores the review and ends shadow mode", { skip }, async () => {
  const config = await store.getConfig();
  const route = learningRoute(config);

  const early = await store.closeStorm(firstStormId, BY, NOW + 20 * HOUR);
  assert.equal(early.ok, false);
  assert.match(early.error ?? "", /what was really done/);
  assert.equal((await store.getStorm(firstStormId))?.status, "open");

  await store.logActual(firstStormId, makeActual(route.id, 200), BY);
  const closedAt = NOW + 21 * HOUR;
  assert.deepEqual(await store.closeStorm(firstStormId, BY, closedAt), { ok: true });

  const storm = await store.getStorm(firstStormId);
  assert.equal(storm?.status, "closed");
  assert.equal(storm?.closedAt, closedAt);
  assert.equal(storm?.review?.eventId, firstStormId);
  assert.equal(storm?.costCents, makePlan(config).plan.money.totalCostCents);
  assert.equal(storm?.actual?.routeMinutes[route.id], 200);
  assert.equal((await store.closeStorm(firstStormId, BY, closedAt)).ok, false, "a closed storm cannot be closed again");
  await assert.rejects(() => store.setStormState(firstStormId, { down: [] }, BY), /closed/);

  // One real time is not enough to learn from: the settings are as they were.
  assert.deepEqual(await store.getConfig(), config);

  // One storm closed, and the settings ask for one shadow event: the next storm is live.
  const view = await store.loadView(closedAt);
  assert.deepEqual(view?.shadow, { shadow: false, remaining: 0 });
  const next = await store.openStorm({ label: "Storm of Thu Jan 14", startAt: SNOW_START + 48 * HOUR, endAt: SNOW_START + 52 * HOUR }, BY);
  assert.ok(next);
  assert.equal(next.shadow, false);
  secondStormId = next.id;

  const season = await store.seasonView();
  assert.ok(season);
  assert.deepEqual(season.storms.map((s: StormRecord) => s.id), [secondStormId, firstStormId]);
});

test("approving freezes the newest plan as the dispatch, and each approval is a new version", { skip }, async () => {
  const config = await store.getConfig();
  const older = await saveRunFor(secondStormId, config, NOW + 30 * HOUR);
  const newest = await saveRunFor(secondStormId, config, NOW + 31 * HOUR);

  const stale = await store.approveStorm(secondStormId, older.id, BY, NOW + 32 * HOUR);
  assert.equal(stale.ok, false);
  assert.match(stale.error ?? "", /newer plan/);
  assert.equal((await store.approveStorm("no-such-storm", newest.id, BY, NOW)).ok, false);

  const approvedAt = NOW + 32 * HOUR;
  assert.deepEqual(await store.approveStorm(secondStormId, newest.id, BY, approvedAt), { ok: true });
  const first = await store.publishedDispatch();
  assert.ok(first);
  assert.equal(first.storm.id, secondStormId);
  assert.equal(first.storm.publishedAt, approvedAt);
  assert.equal(first.snapshot.version, 1);
  assert.equal(first.snapshot.runId, newest.id);
  assert.equal(first.snapshot.approvedBy, BY);
  assert.equal(first.snapshot.approvedAt, approvedAt);
  assert.deepEqual(first.snapshot.plan.signature, newest.plan.signature);
  assert.ok(first.snapshot.sections.length > 0);
  assert.match(first.snapshot.text, /SNOW EVENT DISPATCH/);
  assert.doesNotMatch(first.snapshot.text, /[\u2013\u2014]/);

  // A later run, approved, is version 2 and the frozen plan is the new one.
  const later = await saveRunFor(secondStormId, config, NOW + 33 * HOUR);
  assert.equal((await store.approveStorm(secondStormId, newest.id, BY, NOW + 34 * HOUR)).ok, false, "the old run is no longer the newest");
  assert.deepEqual(await store.approveStorm(secondStormId, later.id, BY, NOW + 34 * HOUR), { ok: true });
  const second = await store.publishedDispatch();
  assert.equal(second?.snapshot.version, 2);
  assert.equal(second?.snapshot.runId, later.id);

  const log = await logFor("snow_storm", secondStormId);
  assert.equal(log.filter((l) => l.action === "dispatch_approved").length, 2);
});

test("a crew member's read is counted once per version", { skip }, async () => {
  const one = { id: "test-member-1", name: "Test Operator One", crewName: "Test Crew" };
  const two = { id: "test-member-2", name: "Test Operator Two", crewName: "Test Crew" };
  await store.ackDispatch(secondStormId, 2, one);
  await store.ackDispatch(secondStormId, 2, one);
  await store.ackDispatch(secondStormId, 2, two);
  const acks: AckRecord[] = await store.listAcks(secondStormId, 2);
  assert.deepEqual(acks.map((a) => a.memberId).sort(), ["test-member-1", "test-member-2"]);
  const first = acks.find((a) => a.memberId === "test-member-1");
  assert.equal(first?.memberName, "Test Operator One");
  assert.equal(first?.crewName, "Test Crew");

  // The same person reading another version is a separate read.
  assert.deepEqual(await store.listAcks(secondStormId, 1), []);
  await store.ackDispatch(secondStormId, 1, one);
  assert.equal((await store.listAcks(secondStormId, 1)).length, 1);
  assert.equal((await store.listAcks(secondStormId, 2)).length, 2);

  const view = await store.loadView(NOW + 35 * HOUR);
  assert.equal(view?.storm?.id, secondStormId);
  assert.equal(view?.acks.length, 2, "the page shows the reads of the published version");

  await store.unpublishStorm(secondStormId, BY);
  assert.equal(await store.publishedDispatch(), null);
  const storm = await store.getStorm(secondStormId);
  assert.equal(storm?.publishedAt, null);
  assert.equal(storm?.dispatch?.version, 2, "the frozen plan is kept so the next approval is version 3");
});

test("closing a second storm writes the learned minutes per driveway into the settings", { skip }, async () => {
  const before = await store.getConfig();
  const route = learningRoute(before);
  const expected = learnedMinPerDriveway(route, [200, 220], before);
  assert.ok(expected.value != null, "two real times are enough to learn from");
  assert.notEqual(expected.value, route.minPerDriveway);

  await store.logActual(secondStormId, makeActual(route.id, 220), BY);
  assert.deepEqual(await store.closeStorm(secondStormId, BY, NOW + 60 * HOUR), { ok: true });

  const after: Config = await store.getConfig();
  assert.equal(after.routes.find((r) => r.id === route.id)?.minPerDriveway, expected.value);
  // Nothing else in the settings moved.
  const expectedConfig: Config = JSON.parse(JSON.stringify(before));
  const changed = expectedConfig.routes.find((r) => r.id === route.id);
  assert.ok(changed);
  changed.minPerDriveway = expected.value;
  assert.deepEqual(after, mergeConfig(expectedConfig));

  const storm = await store.getStorm(secondStormId);
  assert.equal(storm?.status, "closed");
  assert.equal(storm?.publishedAt, null);
  assert.equal(storm?.review?.eventId, secondStormId);
  const log = await logFor("snow_storm", secondStormId);
  assert.equal(log.filter((l) => l.action === "route_pace_learned").length, 1);
  assert.equal(log.filter((l) => l.action === "storm_closed").length, 1);

  const season = await store.seasonView();
  assert.equal(season?.storms.filter((s: StormRecord) => s.status === "closed").length, 2);
  assert.ok(season?.scorecard);
});

test("salt add-on stops are counted by town from this winter's live reservations, addresses only", { skip }, async () => {
  const base = { phone: "555-0100", drivewayTier: "GOLD" as const, drivewaySize: "TWO_CAR" as const, estimateLowCents: 10000, estimateHighCents: 20000 };
  type Status = "NEW" | "CONTACTED" | "CONFIRMED" | "DECLINED" | "COMPLETED";
  // The test clock is January 12, 2027 and the season starts on August 1: this winter began at midnight on August 1, 2026.
  const thisWinter = at("2026-10-05", "10:00");
  const rows: { tag: string; streetAddress: string; city: string; saltingAddOn: boolean; status: Status; madeAt: number }[] = [
    { tag: "a", streetAddress: "101 Example Test Lane", city: "Petawawa", saltingAddOn: true, status: "CONFIRMED", madeAt: thisWinter },
    { tag: "b", streetAddress: "202 Made Up Street", city: "PEMBROKE", saltingAddOn: true, status: "COMPLETED", madeAt: thisWinter },
    { tag: "c", streetAddress: "303 Pending Place", city: "Petawawa", saltingAddOn: true, status: "NEW", madeAt: thisWinter },
    { tag: "d", streetAddress: "404 Contacted Court", city: "Petawawa", saltingAddOn: true, status: "CONTACTED", madeAt: thisWinter },
    { tag: "e", streetAddress: "505 Declined Drive", city: "Pembroke", saltingAddOn: true, status: "DECLINED", madeAt: thisWinter },
    { tag: "f", streetAddress: "606 No Salt Road", city: "Pembroke", saltingAddOn: false, status: "CONFIRMED", madeAt: thisWinter },
    { tag: "g", streetAddress: "707 Elsewhere Avenue", city: "Testville", saltingAddOn: true, status: "CONFIRMED", madeAt: thisWinter },
    // Inside the season by a hair: made in the first minute of the start day.
    { tag: "h", streetAddress: "808 First Day Crescent", city: "Pembroke", saltingAddOn: true, status: "CONFIRMED", madeAt: at("2026-08-01", "00:00") },
    // Outside the season: last winter's reservations, one from the spring and one from the last evening before the start day.
    { tag: "i", streetAddress: "909 Last Winter Way", city: "Petawawa", saltingAddOn: true, status: "CONFIRMED", madeAt: at("2026-03-10", "10:00") },
    { tag: "j", streetAddress: "1010 Day Before Drive", city: "Pembroke", saltingAddOn: true, status: "COMPLETED", madeAt: at("2026-07-31", "23:30") },
  ];
  for (const { tag, madeAt, ...row } of rows) {
    await db.winterReservation.create({
      data: { ...base, ...row, createdAt: new Date(madeAt), name: `Test Customer ${tag.toUpperCase()}`, email: `${TEST_EMAIL_START}${tag}@example.invalid` },
    });
  }

  const config = makeConfig();
  assert.equal(config.rules.saltSeasonStart, "08-01");
  const list = await store.saltList(NOW, config);
  assert.ok(list.petawawa.includes("101 Example Test Lane"));
  assert.ok(list.pembroke.includes("202 Made Up Street"));
  assert.ok(list.pembroke.includes("808 First Day Crescent"), "a reservation made on the start day counts for this winter");
  const all = [...list.petawawa, ...list.pembroke];
  for (const out of ["303 Pending Place", "404 Contacted Court", "505 Declined Drive", "606 No Salt Road", "707 Elsewhere Avenue"]) {
    assert.ok(!all.includes(out), `${out} is not a live salt stop`);
  }
  for (const out of ["909 Last Winter Way", "1010 Day Before Drive"]) {
    assert.ok(!all.includes(out), `${out} was reserved before this winter's season started`);
  }
  assert.ok(all.every((line) => !/Test Customer|555-0100|@/.test(line)), "addresses only: no names, phones or emails");

  const counts = await store.saltCounts(NOW, config);
  assert.deepEqual(counts, { petawawa: list.petawawa.length, pembroke: list.pembroke.length });

  // The start day comes from the settings: with March 1 the spring reservation is this season's too.
  const early = makeConfig();
  early.rules.saltSeasonStart = "03-01";
  const longer = await store.saltList(NOW, early);
  assert.ok(longer.petawawa.includes("909 Last Winter Way"));
  assert.ok(longer.pembroke.includes("1010 Day Before Drive"));

  // The same list read the next fall, after the next start day: every one of these is last winter's by then.
  const nextFall = await store.saltList(at("2027-09-15", "09:00"), config);
  for (const row of rows) assert.ok(![...nextFall.petawawa, ...nextFall.pembroke].includes(row.streetAddress), `${row.streetAddress} is not on next winter's list`);
});
