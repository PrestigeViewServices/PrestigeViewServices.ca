import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { passDoneEdit, singleFlight, unitDownEdit } from "../lib/pass-advisor/app-api";
import type { StormState } from "../lib/pass-advisor/server/records";
import { HOUR } from "../lib/pass-advisor/time";
import { at } from "./fixtures/pass-advisor-config";
// @ts-ignore A type check that has no Prisma client cannot see this module. The project's own type check can.
import type { PrismaClient } from "@prisma/client";

/**
 * Database tests for what the My PVS app route adds to Scout's store: the
 * one-run-at-a-time lease and storm changes made against the stored row. They
 * need a THROWAWAY Postgres whose name ends in "_test", like the other store
 * tests. Every name and id here is made up.
 */

const url = process.env.TEST_DATABASE_URL ?? "";
const dbName = url ? new URL(url).pathname.replace(/^\//, "") : "";
const usable = !!url && dbName.endsWith("_test");
const skip = usable ? false : url ? "TEST_DATABASE_URL must name a database ending in _test" : "TEST_DATABASE_URL not set";

// @ts-ignore Same reason as the Prisma import above.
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
    const byPlace = "../lib/pass-advisor/server/store";
    return (await import(byPlace)) as Store;
  }
}

let db: PrismaClient;
let store: Store;

const BY = "My PVS: Test Dispatcher (00000000)";
const SNOW_START = at("2027-01-12", "21:00");
const SNOW_TABLES = '"SnowSetting", "SnowWeatherPull", "SnowMeasurement", "SnowPlanRun", "SnowStorm", "SnowDispatchAck"';
const LOG_TYPES = ["snow_storm", "snow_setting", "snow_measurement"];

before(async () => {
  if (!usable) return;
  process.env.DATABASE_URL = url;
  const Client = await loadPrismaClient();
  db = new Client({ datasources: { db: { url } } });
  store = await loadStore();
  await db.$executeRawUnsafe(`TRUNCATE ${SNOW_TABLES} RESTART IDENTITY`);
  await db.activityLog.deleteMany({ where: { entityType: { in: LOG_TYPES } } });
});
after(async () => {
  if (!db) return;
  await db.$executeRawUnsafe(`TRUNCATE ${SNOW_TABLES} RESTART IDENTITY`);
  await db.activityLog.deleteMany({ where: { entityType: { in: LOG_TYPES } } });
  await db.$disconnect();
});

test("the run lease: one holder at a time, given back only by its holder, and it runs out", { skip }, async () => {
  const now = Date.now();
  const first = await store.claimRunLease(60_000, now);
  assert.ok(first, "the first claim gets the lease");
  assert.equal(await store.claimRunLease(60_000, now + 1_000), null, "a second claim while it is held");

  await store.releaseRunLease("not-the-holder");
  assert.equal(await store.claimRunLease(60_000, now + 2_000), null, "a wrong token does not give it back");

  await store.releaseRunLease(first);
  const second = await store.claimRunLease(60_000, now + 3_000);
  assert.ok(second, "free again once given back");
  assert.notEqual(second, first);

  // Never given back (a crash): after its time it can be taken over.
  assert.equal(await store.claimRunLease(60_000, now + 62_000), null);
  const third = await store.claimRunLease(60_000, now + 64_000);
  assert.ok(third, "taken over once it ran out");
  // The old holder giving it back late does not free the new one.
  await store.releaseRunLease(second);
  assert.equal(await store.claimRunLease(60_000, now + 65_000), null);
  await store.releaseRunLease(third);

  // The settings themselves are untouched by the lease.
  const config = await store.getConfig();
  assert.ok(config.units.length > 0);
});

test("the run lease: many claims at the same moment, exactly one wins", { skip }, async () => {
  const now = Date.now();
  const claims = await Promise.all(Array.from({ length: 8 }, () => store.claimRunLease(60_000, now)));
  assert.equal(claims.filter(Boolean).length, 1);
  const winner = claims.find(Boolean)!;
  let ran = 0;
  const loser = await singleFlight(() => store.claimRunLease(60_000, now), store.releaseRunLease, async () => { ran++; });
  assert.deepEqual(loser, { ran: false });
  assert.equal(ran, 0);
  await store.releaseRunLease(winner);
  const ok = await singleFlight(() => store.claimRunLease(60_000, now), store.releaseRunLease, async () => { ran++; return "made"; });
  assert.deepEqual(ok, { ran: true, value: "made" });
  assert.ok(await store.claimRunLease(60_000, now), "given back after the work");
});

test("storm changes from the app are made against the stored row, say whether anything changed, and lose nothing", { skip }, async () => {
  const storm = await store.openStorm({ label: "Storm of Tue Jan 12", startAt: SNOW_START, endAt: SNOW_START + 4 * HOUR }, BY);
  assert.ok(storm);

  const a = await store.editStormState(storm.id, (s: StormState) => ({ donePassIds: passDoneEdit(s.donePassIds, "test-pass-1", true) }), BY);
  assert.deepEqual(a, { gone: false, changed: true, state: { down: [], donePassIds: ["test-pass-1"], onCall: [], pinnedRolls: {} } });

  // The same tap again changes nothing and logs nothing.
  const logsBefore = await db.activityLog.count({ where: { entityType: "snow_storm" } });
  const again = await store.editStormState(storm.id, (s: StormState) => ({ donePassIds: passDoneEdit(s.donePassIds, "test-pass-1", true) }), BY);
  assert.equal(again.gone, false);
  assert.equal(again.gone === false && again.changed, false);
  assert.equal(await db.activityLog.count({ where: { entityType: "snow_storm" } }), logsBefore);

  // Many people at once, each marking a different pass and unit: every change is kept.
  const passes = Array.from({ length: 6 }, (_, i) => `test-pass-${i + 2}`);
  await Promise.all([
    ...passes.map((p) => store.editStormState(storm.id, (s: StormState) => ({ donePassIds: passDoneEdit(s.donePassIds, p, true) }), BY)),
    store.editStormState(storm.id, (s: StormState) => ({ down: unitDownEdit(s.down, "TR1", true) }), BY),
    store.editStormState(storm.id, (s: StormState) => ({ down: unitDownEdit(s.down, "TR2", true) }), BY),
  ]);
  const stored = await store.getStorm(storm.id);
  assert.deepEqual([...(stored?.state.donePassIds ?? [])].sort(), ["test-pass-1", ...passes].sort());
  assert.deepEqual([...(stored?.state.down ?? [])].sort(), ["TR1", "TR2"]);

  // Un-marking takes out only that one.
  const off = await store.editStormState(storm.id, (s: StormState) => ({ donePassIds: passDoneEdit(s.donePassIds, "test-pass-1", false) }), BY);
  assert.ok(off.gone === false && off.changed && !off.state.donePassIds.includes("test-pass-1") && off.state.donePassIds.length === passes.length);

  // The log names the app user as given.
  const log = await db.activityLog.findFirst({ where: { entityType: "snow_storm" }, orderBy: { createdAt: "desc" } });
  assert.ok(JSON.stringify(log).includes(BY));

  // A storm that does not exist, or is no longer open, is gone.
  assert.deepEqual(await store.editStormState("no-such-storm", () => ({ down: [] }), BY), { gone: true });
  await db.snowStorm.update({ where: { id: storm.id }, data: { status: "closed" } });
  assert.deepEqual(await store.editStormState(storm.id, (s: StormState) => ({ down: unitDownEdit(s.down, "TR3", true) }), BY), { gone: true });
});
