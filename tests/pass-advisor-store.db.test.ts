import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mergeConfig } from "../lib/pass-advisor/config-validate";
import { DEFAULT_CONFIG } from "../lib/pass-advisor/defaults";
import { buildPlan } from "../lib/pass-advisor/engine";
import { learnedMinPerDriveway } from "../lib/pass-advisor/learning";
import { planPassCount } from "../lib/pass-advisor/run-shared";
import { HOUR } from "../lib/pass-advisor/time";
import type { ActualLog, Config, Measurement, Plan, PlanChange, TownId, TownOutlook } from "../lib/pass-advisor/types";
import type { AckRecord, DispatchSnapshot, PlanWords, RunRecord, ScoutView, SeasonView, StormRecord, StormState } from "../lib/pass-advisor/server/records";
import { at, makeConfig, makeEvent, makeInput } from "./fixtures/pass-advisor-config";

/**
 * Database tests for Scout's store. They need a THROWAWAY Postgres whose name
 * ends in "_test". Every address, person and number here is made up.
 *
 * The store and the Prisma client are loaded at run time by path, after
 * DATABASE_URL points at the test database. That also keeps this file out of
 * the way of a type check that has no Prisma client: the shapes used here are
 * written out below.
 */

const url = process.env.TEST_DATABASE_URL ?? "";
const dbName = url ? new URL(url).pathname.replace(/^\//, "") : "";
const usable = !!url && dbName.endsWith("_test");
const skip = usable ? false : url ? "TEST_DATABASE_URL must name a database ending in _test" : "TEST_DATABASE_URL not set";

type Where = { where: Record<string, unknown> };
type TestDb = {
  $executeRawUnsafe(query: string): Promise<unknown>;
  $disconnect(): Promise<void>;
  snowSetting: { upsert(a: Where & { create: Record<string, unknown>; update: Record<string, unknown> }): Promise<unknown> };
  snowStorm: { findUnique(a: Where): Promise<{ shadow: boolean; status: string } | null> };
  winterReservation: { create(a: { data: Record<string, unknown> }): Promise<{ id: string }>; deleteMany(a: Where): Promise<unknown> };
  activityLog: {
    findMany(a: Where & { orderBy?: unknown }): Promise<{ action: string; summary: string | null; actorName: string | null }[]>;
    deleteMany(a: Where): Promise<unknown>;
  };
};
type Store = {
  getConfig(): Promise<Config>;
  saveConfig(config: Config, by: string): Promise<{ ok: boolean; problems: string[] }>;
  loadView(now: number): Promise<ScoutView | null>;
  addMeasurement(m: { town: TownId; cm: number; at: number; note?: string }, by: string): Promise<void>;
  deleteMeasurement(id: string, by: string): Promise<void>;
  getStorm(id: string): Promise<StormRecord | null>;
  listStorms(limit: number): Promise<StormRecord[]>;
  setStormState(stormId: string, patch: Partial<StormState>, by: string): Promise<void>;
  approveStorm(stormId: string, runId: string, by: string, now: number): Promise<{ ok: boolean; error?: string }>;
  unpublishStorm(stormId: string, by: string): Promise<void>;
  logActual(stormId: string, actual: ActualLog, by: string): Promise<void>;
  closeStorm(stormId: string, by: string, now: number): Promise<{ ok: boolean; error?: string }>;
  seasonView(): Promise<SeasonView | null>;
  publishedDispatch(): Promise<{ storm: StormRecord; snapshot: DispatchSnapshot } | null>;
  ackDispatch(stormId: string, version: number, member: { id: string; name: string; crewName: string }): Promise<void>;
  listAcks(stormId: string, version: number): Promise<AckRecord[]>;
  saltCounts(): Promise<Record<TownId, number>>;
  saltList(): Promise<Record<TownId, string[]>>;
  openStorm(a: { label: string; startAt: number; endAt: number }, by?: string): Promise<StormRecord | null>;
  saveRun(db: unknown, run: Omit<RunRecord, "id" | "createdAt"> & { createdAt: number }): Promise<RunRecord>;
};

/** Loads a module by path at run time. */
const load = (path: string): Promise<unknown> => import(path);

let db: TestDb;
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
  const prisma = (await load("@prisma/client")) as { PrismaClient: new (options: unknown) => TestDb };
  db = new prisma.PrismaClient({ datasources: { db: { url } } });
  store = (await load("../lib/pass-advisor/server/store")) as Store;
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

const logFor = (entityType: string, entityId: string) =>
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
  assert.doesNotMatch(again[1].summary ?? "", /[–—]/);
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
  assert.deepEqual(storm.state, { down: [], donePassIds: [], onCall: [] });
  assert.equal(storm.dispatch, null);

  await store.setStormState(storm.id, { down: ["TR2"] }, BY);
  await store.setStormState(storm.id, { donePassIds: ["test-pass-1"] }, BY);
  await store.setStormState(storm.id, { onCall: [{ town: "pembroke", size: "two_car", when: "pre" }] }, BY);
  const after = await store.getStorm(storm.id);
  assert.deepEqual(after?.state, { down: ["TR2"], donePassIds: ["test-pass-1"], onCall: [{ town: "pembroke", size: "two_car", when: "pre" }] });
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
  assert.deepEqual(season.storms.map((s) => s.id), [secondStormId, firstStormId]);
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
  assert.doesNotMatch(first.snapshot.text, /[–—]/);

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
  const acks = await store.listAcks(secondStormId, 2);
  assert.deepEqual(acks.map((a) => a.memberId), ["test-member-1", "test-member-2"]);
  assert.equal(acks[0].memberName, "Test Operator One");
  assert.equal(acks[0].crewName, "Test Crew");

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

  const after = await store.getConfig();
  assert.equal(after.routes.find((r) => r.id === route.id)?.minPerDriveway, expected.value);
  // Nothing else in the settings moved.
  const expectedConfig: Config = JSON.parse(JSON.stringify(before));
  const changed = expectedConfig.routes.find((r) => r.id === route.id);
  assert.ok(changed);
  changed.minPerDriveway = expected.value;
  assert.deepEqual(after, expectedConfig);

  const storm = await store.getStorm(secondStormId);
  assert.equal(storm?.status, "closed");
  assert.equal(storm?.publishedAt, null);
  assert.equal(storm?.review?.eventId, secondStormId);
  const log = await logFor("snow_storm", secondStormId);
  assert.equal(log.filter((l) => l.action === "route_pace_learned").length, 1);
  assert.equal(log.filter((l) => l.action === "storm_closed").length, 1);

  const season = await store.seasonView();
  assert.equal(season?.storms.filter((s) => s.status === "closed").length, 2);
  assert.ok(season?.scorecard);
});

test("salt add-on stops are counted by town from live reservations, addresses only", { skip }, async () => {
  const base = { phone: "555-0100", drivewayTier: "GOLD", drivewaySize: "TWO_CAR", estimateLowCents: 10000, estimateHighCents: 20000 };
  const rows = [
    { tag: "a", streetAddress: "101 Example Test Lane", city: "Petawawa", saltingAddOn: true, status: "CONFIRMED" },
    { tag: "b", streetAddress: "202 Made Up Street", city: "PEMBROKE", saltingAddOn: true, status: "COMPLETED" },
    { tag: "c", streetAddress: "303 Pending Place", city: "Petawawa", saltingAddOn: true, status: "NEW" },
    { tag: "d", streetAddress: "404 Contacted Court", city: "Petawawa", saltingAddOn: true, status: "CONTACTED" },
    { tag: "e", streetAddress: "505 Declined Drive", city: "Pembroke", saltingAddOn: true, status: "DECLINED" },
    { tag: "f", streetAddress: "606 No Salt Road", city: "Pembroke", saltingAddOn: false, status: "CONFIRMED" },
    { tag: "g", streetAddress: "707 Elsewhere Avenue", city: "Testville", saltingAddOn: true, status: "CONFIRMED" },
  ];
  for (const { tag, ...row } of rows) {
    await db.winterReservation.create({ data: { ...base, ...row, name: `Test Customer ${tag.toUpperCase()}`, email: `${TEST_EMAIL_START}${tag}@example.invalid` } });
  }

  const list = await store.saltList();
  assert.ok(list.petawawa.includes("101 Example Test Lane"));
  assert.ok(list.pembroke.includes("202 Made Up Street"));
  const all = [...list.petawawa, ...list.pembroke];
  for (const out of ["303 Pending Place", "404 Contacted Court", "505 Declined Drive", "606 No Salt Road", "707 Elsewhere Avenue"]) {
    assert.ok(!all.includes(out), `${out} is not a live salt stop`);
  }
  assert.ok(all.every((line) => !/Test Customer|555-0100|@/.test(line)), "addresses only: no names, phones or emails");

  const counts = await store.saltCounts();
  assert.deepEqual(counts, { petawawa: list.petawawa.length, pembroke: list.pembroke.length });
});
