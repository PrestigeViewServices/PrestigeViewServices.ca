import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { PrismaClient } from "@prisma/client";
import { openDb, seedWorld, shiftDay, skip, TODAY, usable, type World } from "./fixtures/gameplan-db";
import { completeStop, reopenStop, skipStop, stopForCrew, type StopForCrew } from "../lib/gameplan/stops";
import { awardManual, awardOnce, COUNTED, duplicateAwards, voidPointEntry } from "../lib/gameplan/points";

/**
 * Points logic. The headline case is the bug found in the Phase 0 audit:
 * Reopen then Mark done paid the photo points again, every time.
 */

let db: PrismaClient;
let w: World;
const OWNER = { name: "Test Owner", kind: "owner" as const };

before(async () => {
  if (!usable) return;
  db = openDb();
});
after(async () => {
  await db?.$disconnect();
});

const total = async (memberId: string) =>
  (await db.pointEntry.aggregate({ where: { memberId, ...COUNTED }, _sum: { points: true } }))._sum.points ?? 0;

async function load(stopId: string, who = w.who(w.tech)): Promise<StopForCrew> {
  const r = await stopForCrew(db, who, stopId);
  assert.equal(r.ok, true);
  if (!r.ok) throw new Error("unreachable");
  return r.stop;
}

test("a finished stop pays its photo points once", { skip }, async () => {
  w = await seedWorld(db);
  const stop = w.plan.stops[0];
  const r = await completeStop(db, w.who(w.tech), await load(stop.id), ["https://img.test/a.jpg"], null);
  assert.deepEqual(r, { ok: true, awarded: true, photos: 1 });
  assert.equal(await total(w.tech.id), 10);
  const entry = await db.pointEntry.findFirstOrThrow({ where: { stopId: stop.id } });
  assert.equal(entry.awardedByKind, "system");
  assert.equal(entry.dedupeKey, `stop_photo:${stop.id}`);
});

test("reopen then mark done again does not pay twice (the farming bug)", { skip }, async () => {
  w = await seedWorld(db);
  const stop = w.plan.stops[0];
  const who = w.who(w.tech);
  await completeStop(db, who, await load(stop.id), ["https://img.test/a.jpg"], null);
  for (let i = 0; i < 5; i++) {
    await reopenStop(db, { name: who.memberName, kind: "crew" }, stop.id);
    assert.equal(await total(w.tech.id), 0, "reopening takes the points back");
    const again = await completeStop(db, who, await load(stop.id), [], null);
    assert.equal(again.ok, true);
  }
  assert.equal(await total(w.tech.id), 10, "six completions, one award that counts");
  const all = await db.pointEntry.findMany({ where: { stopId: stop.id } });
  assert.equal(all.filter((e) => !e.voidedAt).length, 1);
  assert.equal(all.filter((e) => e.voidedAt).length, 5, "the taken-back awards stay in the ledger, voided");
  assert.ok(all.filter((e) => e.voidedAt).every((e) => e.voidReason === "Stop reopened" && e.voidedByName === "Tom Tech"));
});

test("marking done twice without reopening does not pay twice", { skip }, async () => {
  w = await seedWorld(db);
  const stop = w.plan.stops[0];
  const who = w.who(w.tech);
  await completeStop(db, who, await load(stop.id), ["https://img.test/a.jpg"], null);
  const second = await completeStop(db, who, await load(stop.id), ["https://img.test/b.jpg"], null);
  assert.deepEqual(second, { ok: true, awarded: false, photos: 1 });
  assert.equal(await total(w.tech.id), 10);
  assert.equal((await db.gamePlanStop.findUniqueOrThrow({ where: { id: stop.id } })).photoUrls.length, 2);
});

test("two taps landing together pay once", { skip }, async () => {
  w = await seedWorld(db);
  const stop = w.plan.stops[0];
  const a = await load(stop.id, w.who(w.tech));
  const b = await load(stop.id, w.who(w.trainee));
  const results = await Promise.all([
    completeStop(db, w.who(w.tech), a, ["https://img.test/a.jpg"], null),
    completeStop(db, w.who(w.trainee), b, ["https://img.test/b.jpg"], null),
  ]);
  assert.equal(results.filter((r) => r.ok && r.awarded).length, 1);
  assert.equal((await total(w.tech.id)) + (await total(w.trainee.id)), 10);
});

test("an award made before the ledger had dedupe keys still blocks a second one", { skip }, async () => {
  w = await seedWorld(db);
  const stop = w.plan.stops[0];
  await db.pointEntry.create({ data: { memberId: w.tech.id, points: 10, reason: "After photo uploaded", date: TODAY, ruleId: w.rule.id, stopId: stop.id } });
  const paid = await awardOnce(db, { autoKey: "stop_photo", key: stop.id, memberId: w.tech.id, stopId: stop.id });
  assert.equal(paid, false);
  assert.equal(await total(w.tech.id), 10);
});

test("a stop needs a photo; skipping needs a reason; skipping a done stop takes the points back", { skip }, async () => {
  w = await seedWorld(db);
  const stop = w.plan.stops[1];
  const who = w.who(w.tech);
  const noPhoto = await completeStop(db, who, await load(stop.id), [], null);
  assert.equal(noPhoto.ok, false);
  const noReason = await skipStop(db, who, await load(stop.id), null);
  assert.equal(noReason.ok, false);
  await completeStop(db, who, await load(stop.id), ["https://img.test/a.jpg"], null);
  assert.equal(await total(w.tech.id), 10);
  await skipStop(db, who, await load(stop.id), "Gate locked");
  assert.equal(await total(w.tech.id), 0);
});

test("a crew cannot touch another crew's stop, a draft plan, or another day", { skip }, async () => {
  w = await seedWorld(db);
  const foreign = await stopForCrew(db, w.who(w.tech), w.bravoPlan.stops[0].id);
  assert.deepEqual(foreign, { ok: false, status: 404, error: "Stop not found." });

  await db.gamePlan.update({ where: { id: w.plan.id }, data: { published: false } });
  assert.equal((await stopForCrew(db, w.who(w.tech), w.plan.stops[0].id)).ok, false);
  await db.gamePlan.update({ where: { id: w.plan.id }, data: { published: true } });

  for (const [offset, open] of [[1, false], [0, true], [-1, true], [-2, false]] as const) {
    await db.gamePlan.update({ where: { id: w.plan.id }, data: { date: shiftDay(TODAY, offset) } });
    const r = await stopForCrew(db, w.who(w.tech), w.plan.stops[0].id);
    assert.equal(r.ok, open, `plan ${offset} day(s) from today`);
  }
});

test("a manual award records who gave it; limits hold", { skip }, async () => {
  w = await seedWorld(db);
  const ok = await awardManual(db, OWNER, { memberId: w.tech.id, points: 25, reason: "Five-star review", note: "Named on Google" });
  assert.equal(ok.ok, true);
  const entry = await db.pointEntry.findFirstOrThrow({ where: { memberId: w.tech.id } });
  assert.equal(entry.awardedByName, "Test Owner");
  assert.equal(entry.awardedByKind, "owner");
  assert.equal(entry.approvedByName, "Test Owner");

  assert.equal((await awardManual(db, OWNER, { memberId: w.tech.id, points: 0, reason: "x" })).ok, false);
  assert.equal((await awardManual(db, OWNER, { memberId: w.tech.id, points: 501, reason: "x" })).ok, false);
  assert.equal((await awardManual(db, OWNER, { memberId: w.tech.id, points: 5, reason: "  " })).ok, false);
  assert.equal((await awardManual(db, OWNER, { memberId: "nobody", points: 5, reason: "x" })).ok, false);
  await db.crewMember.update({ where: { id: w.trainee.id }, data: { active: false } });
  assert.equal((await awardManual(db, OWNER, { memberId: w.trainee.id, points: 5, reason: "x" })).ok, false);

  const log = await db.activityLog.findFirstOrThrow({ where: { entityType: "PointEntry", entityId: entry.id } });
  assert.equal(log.actorName, "Test Owner");
  assert.match(log.summary ?? "", /\+25 to Tom Tech/);
});

test("removing an entry voids it: it stops counting but stays in the ledger", { skip }, async () => {
  w = await seedWorld(db);
  const made = await awardManual(db, OWNER, { memberId: w.tech.id, points: 40, reason: "Mistake" });
  assert.equal(made.ok, true);
  if (!made.ok) return;
  assert.equal((await voidPointEntry(db, OWNER, made.id, "")).ok, false, "a reason is required");
  assert.equal((await voidPointEntry(db, OWNER, made.id, "Wrong person")).ok, true);
  assert.equal(await total(w.tech.id), 0);
  const row = await db.pointEntry.findUniqueOrThrow({ where: { id: made.id } });
  assert.equal(row.voidedByName, "Test Owner");
  assert.equal(row.voidReason, "Wrong person");
  assert.equal(await db.activityLog.count({ where: { entityType: "PointEntry", entityId: made.id, action: "voided" } }), 1);
});

test("a person with points cannot be erased", { skip }, async () => {
  w = await seedWorld(db);
  await awardManual(db, OWNER, { memberId: w.tech.id, points: 5, reason: "x" });
  await assert.rejects(db.crewMember.delete({ where: { id: w.tech.id } }));
  assert.equal(await db.pointEntry.count({ where: { memberId: w.tech.id } }), 1);
});

test("old double-paid stops are reported, not changed", { skip }, async () => {
  w = await seedWorld(db);
  const stop = w.plan.stops[2];
  for (let i = 0; i < 3; i++) {
    await db.pointEntry.create({ data: { memberId: w.tech.id, points: 10, reason: "After photo uploaded", date: TODAY, ruleId: w.rule.id, stopId: stop.id } });
  }
  const dupes = await duplicateAwards(db);
  assert.deepEqual(dupes, [{ stopId: stop.id, ruleId: w.rule.id, count: 3, points: 30 }]);
  assert.equal(await db.pointEntry.count({ where: { stopId: stop.id, voidedAt: null } }), 3);
});
