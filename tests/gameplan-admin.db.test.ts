import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import type { PrismaClient } from "@prisma/client";
import { openDb, seedWorld, shiftDay, skip, TODAY, usable, type World } from "./fixtures/gameplan-db";
import { tickPlanItem } from "../lib/gameplan/checklist";
import { createEnrollment, createSessionToken, memberForSession, signInWithPin, verifySessionToken } from "../lib/gameplan/crew-auth";
import { revokeAccess, setPin, signOutEverywhere, unlock } from "../lib/gameplan/members";
import { deletePlan, savePlan, type PlanData } from "../lib/gameplan/plans";
import { completeStop, stopForCrew } from "../lib/gameplan/stops";

/** What the office does: saving and deleting plans, PIN resets, lock-outs, and two phones ticking at once. */

let db: PrismaClient;
let w: World;
const OFFICE = { name: "Test Office", kind: "office" as const };
const SECRET = "test-secret-not-a-real-one.crew";

before(() => {
  if (usable) db = openDb();
});
after(async () => {
  await db?.$disconnect();
});
beforeEach(async () => {
  if (usable) w = await seedWorld(db);
});

function planData(over: Partial<PlanData> = {}): PlanData {
  return {
    crewId: w.alpha.id, date: TODAY, headline: "Lawns", truck: "", trailer: false, startTime: "", weather: "", mission: "", brief: "", headsUp: "",
    contact: "", tomorrowDrop: "", leadId: "", gear: ["Mowers", "Fuel"], endOfDay: [], published: true,
    stops: w.plan.stops.map((s) => ({ id: s.id, time: "", upsell: "", address: s.address, service: "", note: "", customerName: "", customerPhone: "", phoneVisibility: "LEADS" as const })),
    ...over,
  };
}
const stop = (address: string, id?: string) => ({ id, time: "", upsell: "", address, service: "", note: "", customerName: "", customerPhone: "", phoneVisibility: "LEADS" as const });

async function finish(stopId: string) {
  const found = await stopForCrew(db, w.who(w.tech), stopId);
  assert.ok(found.ok);
  const done = await completeStop(db, w.who(w.tech), found.stop, ["https://res.cloudinary.com/demo/image/upload/v1/a.jpg"], null);
  assert.ok(done.ok);
}

// ---- Plans --------------------------------------------------------------------

test("saving a plan without a finished stop keeps that stop, its photo and its points", { skip }, async () => {
  const [first, second, third] = w.plan.stops;
  await finish(first.id);
  const r = await savePlan(db, OFFICE, planData({ stops: [stop(second.address, second.id)] }));
  assert.ok(r.ok);
  assert.deepEqual(r.kept, [first.address]);
  const left = await db.gamePlanStop.findMany({ where: { planId: w.plan.id }, orderBy: { sortOrder: "asc" } });
  assert.deepEqual(left.map((s) => s.id), [second.id, first.id], "the untouched third stop goes, the finished one stays, at the end");
  assert.equal(left[1].status, "DONE");
  assert.equal(left[1].photoUrls.length, 1);
  assert.equal(await db.gamePlanStop.count({ where: { id: third.id } }), 0);
  const pts = await db.pointEntry.findMany({ where: { stopId: first.id } });
  assert.equal(pts.length, 1);
  assert.equal(pts[0].voidedAt, null);
});

test("a stop id from another crew's plan cannot be edited through this plan", { skip }, async () => {
  const foreign = w.bravoPlan.stops[0];
  const r = await savePlan(db, OFFICE, planData({ stops: [...planData().stops, stop("Hijacked", foreign.id)] }));
  assert.ok(r.ok);
  const theirs = await db.gamePlanStop.findUnique({ where: { id: foreign.id } });
  assert.equal(theirs?.address, "99 Other Road");
  assert.equal(theirs?.planId, w.bravoPlan.id);
  assert.equal(await db.gamePlanStop.count({ where: { planId: w.plan.id, address: "Hijacked" } }), 1, "it is added as a new stop instead");
});

test("a save that fails half-way changes nothing", { skip }, async () => {
  const before = await db.gamePlan.findUnique({ where: { id: w.plan.id }, include: { stops: { orderBy: { sortOrder: "asc" } } } });
  // An address longer than the action allows is stopped by the action's own
  // check; here the database is made to refuse instead, mid-transaction.
  const bad = planData({ headline: "Changed", stops: [stop("New stop one"), { ...stop("x"), phoneVisibility: "NOPE" as unknown as "LEADS" }] });
  await assert.rejects(() => savePlan(db, OFFICE, bad));
  const now = await db.gamePlan.findUnique({ where: { id: w.plan.id }, include: { stops: { orderBy: { sortOrder: "asc" } } } });
  assert.equal(now?.headline, before?.headline);
  assert.deepEqual(now?.stops.map((s) => s.id), before?.stops.map((s) => s.id));
});

test("saving keeps the ticks the crew already made and logs who saved", { skip }, async () => {
  await tickPlanItem(db, { crewId: w.alpha.id, memberId: w.tech.id }, { planId: w.plan.id, kind: "gear", index: 0, done: true });
  const r = await savePlan(db, OFFICE, planData({ gear: ["Mowers", "Blower"] }));
  assert.ok(r.ok);
  const plan = await db.gamePlan.findUnique({ where: { id: w.plan.id } });
  assert.deepEqual(plan?.gear, [{ label: "Mowers", done: true, byId: w.tech.id }, { label: "Blower", done: false, byId: null }]);
  const log = await db.activityLog.findFirst({ where: { entityType: "GamePlan", entityId: w.plan.id } });
  assert.equal(log?.actorName, "Test Office");
});

test("the lead for the day must be on that crew", { skip }, async () => {
  const r = await savePlan(db, OFFICE, planData({ leadId: w.other.id }));
  assert.equal(r.ok, false);
});

test("a plan with finished work cannot be deleted; an untouched one can", { skip }, async () => {
  await finish(w.plan.stops[0].id);
  const refused = await deletePlan(db, OFFICE, w.plan.id);
  assert.equal(refused.ok, false);
  assert.equal(await db.gamePlan.count({ where: { id: w.plan.id } }), 1);
  const fine = await deletePlan(db, OFFICE, w.bravoPlan.id);
  assert.ok(fine.ok);
  assert.equal(await db.gamePlan.count({ where: { id: w.bravoPlan.id } }), 0);
});

test("copying onto a day that already has finished work does not wipe it", { skip }, async () => {
  await finish(w.plan.stops[0].id);
  // What "Copy last" sends: yesterday's stops with no ids, as a draft.
  const r = await savePlan(db, OFFICE, planData({ published: false, stops: [stop("1 Copied Lane"), stop("2 Copied Lane")] }));
  assert.ok(r.ok);
  assert.equal(r.kept.length, 1);
  assert.equal(await db.gamePlanStop.count({ where: { planId: w.plan.id, status: "DONE" } }), 1);
});

// ---- PINs and access ----------------------------------------------------------

test("resetting a PIN ends the old session at once and the old PIN stops working", { skip }, async () => {
  const token = createSessionToken(SECRET, w.tech.id, 0);
  const claim = verifySessionToken(SECRET, token);
  assert.ok(claim);
  assert.ok(await memberForSession(db, claim));
  const r = await setPin(db, OFFICE, w.tech.id, "987654");
  assert.ok(r.ok);
  assert.equal(await memberForSession(db, claim), null);
  const device = { memberId: w.tech.id, deviceVersion: 0 };
  const old = await signInWithPin(db, { pin: "2222", device, ip: "10.0.0.1" });
  assert.equal(old.ok, false);
  const fresh = await signInWithPin(db, { pin: "987654", device, ip: "10.0.0.1" });
  assert.ok(fresh.ok);
});

test("a PIN someone else has is refused, and so is a PIN that is not 4 to 6 digits", { skip }, async () => {
  assert.equal((await setPin(db, OFFICE, w.tech.id, "111111")).ok, false);
  assert.equal((await setPin(db, OFFICE, w.tech.id, "12")).ok, false);
  assert.equal((await setPin(db, OFFICE, w.tech.id, "12ab")).ok, false);
});

test("removing access ends sessions, forgets phones and cancels unused sign-in links", { skip }, async () => {
  const claim = verifySessionToken(SECRET, createSessionToken(SECRET, w.tech.id, 0));
  assert.ok(claim);
  const link = await createEnrollment(db, OFFICE, w.tech.id);
  assert.ok(link);
  assert.ok((await revokeAccess(db, OFFICE, w.tech.id)).ok);
  assert.equal(await memberForSession(db, claim), null);
  const m = await db.crewMember.findUnique({ where: { id: w.tech.id } });
  assert.equal(m?.pinHash, null);
  assert.equal(m?.deviceVersion, 1);
  assert.equal(await db.crewEnrollment.count({ where: { memberId: w.tech.id } }), 0);
  const tried = await signInWithPin(db, { pin: "2222", device: { memberId: w.tech.id, deviceVersion: 0 }, ip: "10.0.0.2" });
  assert.equal(tried.ok, false);
});

test("sign out everywhere ends sessions but keeps the PIN and the phone", { skip }, async () => {
  const claim = verifySessionToken(SECRET, createSessionToken(SECRET, w.tech.id, 0));
  assert.ok(claim);
  assert.ok((await signOutEverywhere(db, OFFICE, w.tech.id)).ok);
  assert.equal(await memberForSession(db, claim), null);
  const again = await signInWithPin(db, { pin: "2222", device: { memberId: w.tech.id, deviceVersion: 0 }, ip: "10.0.0.3" });
  assert.ok(again.ok);
});

test("unlock clears a lock early, and every one of these is logged without the PIN", { skip }, async () => {
  await db.crewMember.update({ where: { id: w.tech.id }, data: { failedPinCount: 5, lockedUntil: new Date(Date.now() + 600_000) } });
  const device = { memberId: w.tech.id, deviceVersion: 0 };
  assert.equal((await signInWithPin(db, { pin: "2222", device, ip: "10.0.0.4" })).ok, false);
  assert.ok((await unlock(db, OFFICE, w.tech.id)).ok);
  assert.ok((await signInWithPin(db, { pin: "2222", device, ip: "10.0.0.4" })).ok);
  await setPin(db, OFFICE, w.tech.id, "246810");
  const logs = await db.activityLog.findMany({ where: { entityType: "CrewMember", entityId: w.tech.id } });
  assert.ok(logs.some((l) => l.action === "unlocked"));
  assert.ok(logs.some((l) => l.action === "pin_reset"));
  assert.ok(logs.every((l) => !`${l.summary} ${JSON.stringify(l.meta ?? "")}`.includes("246810")));
});

// ---- Two phones at once ---------------------------------------------------------

test("two people ticking different boxes at the same moment both land", { skip }, async () => {
  const labels = Array.from({ length: 8 }, (_, i) => ({ label: `Item ${i}`, done: false, byId: null }));
  await db.gamePlan.update({ where: { id: w.plan.id }, data: { gear: labels } });
  const out = await Promise.all(
    labels.map((_, i) => tickPlanItem(db, { crewId: w.alpha.id, memberId: i % 2 ? w.tech.id : w.lead.id }, { planId: w.plan.id, kind: "gear", index: i, done: true }))
  );
  assert.ok(out.every((r) => r.ok), JSON.stringify(out));
  const plan = await db.gamePlan.findUnique({ where: { id: w.plan.id } });
  const gear = plan?.gear as { done: boolean }[];
  assert.equal(gear.filter((g) => g.done).length, 8);
});

test("another crew cannot tick this crew's list, and a draft cannot be ticked", { skip }, async () => {
  const theirs = await tickPlanItem(db, { crewId: w.bravo.id, memberId: w.other.id }, { planId: w.plan.id, kind: "gear", index: 0, done: true });
  assert.deepEqual(theirs, { ok: false, status: 404, error: "not found" });
  await db.gamePlan.update({ where: { id: w.plan.id }, data: { published: false } });
  const draft = await tickPlanItem(db, { crewId: w.alpha.id, memberId: w.tech.id }, { planId: w.plan.id, kind: "gear", index: 0, done: true });
  assert.equal(draft.ok, false);
  void shiftDay;
});
