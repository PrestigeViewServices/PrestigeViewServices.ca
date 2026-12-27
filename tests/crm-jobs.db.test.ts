import "./fixtures/crm-on";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";

/**
 * Database tests for jobs, visits, the schedule and the crew hand-off. They
 * need a THROWAWAY Postgres whose name ends in "_test". Everyone is made up.
 */

const url = process.env.TEST_DATABASE_URL ?? "";
const dbName = url ? new URL(url).pathname.replace(/^\//, "") : "";
const usable = !!url && dbName.endsWith("_test");
const skip = usable ? false : url ? "TEST_DATABASE_URL must name a database ending in _test" : "TEST_DATABASE_URL not set";

let db: PrismaClient;
const OWNER = { name: "Test Owner", kind: "owner" as const };
const TODAY = "2027-05-03"; // a Monday
const TUE = "2027-05-04";

before(async () => {
  if (!usable) return;
  process.env.DATABASE_URL = url;
  db = new PrismaClient({ datasources: { db: { url } } });
  await db.$executeRawUnsafe('TRUNCATE "Customer", "CrmSmsOptOut", "Crew", "CrmCatalogItem", "CrmSetting", "ActivityLog" RESTART IDENTITY CASCADE');
});
after(async () => {
  await db?.$disconnect();
});

const mowing = [{ name: "Weekly lawn mowing", description: "", qtyHundredths: 100, unitPriceCents: 5_500, unitCostCents: 2_400, taxable: true }];

async function world() {
  const n = Math.random().toString(36).slice(2, 8);
  const client = await db.customer.create({
    data: {
      firstName: "Jordan", lastName: `Sample-${n}`, phone: "613-555-0123", status: "active",
      properties: { create: { streetAddress: `${Math.floor(Math.random() * 900) + 100} Example Maple Dr`, city: "Petawawa", gateCode: "4321", petNotes: "Friendly dog", accessNotes: "Park on the street" } },
    },
    include: { properties: true },
  });
  const crew = await db.crew.create({ data: { name: `Crew ${n}`, truck: "Truck 2", members: { create: [{ name: "Sam Lead", rank: "CREW_LEAD" }, { name: "Alex Tech" }] } }, include: { members: true } });
  return { client, property: client.properties[0], crew, lead: crew.members.find((m) => m.name === "Sam Lead")! };
}

async function recurringJob(w: Awaited<ReturnType<typeof world>>, extra: Record<string, unknown> = {}) {
  const { createJob, saveJob } = await import("../lib/crm/jobs");
  const { jobInputSchema } = await import("../lib/crm/schedule-shared");
  const id = await createJob(db, OWNER, { customerId: w.client.id });
  const input = jobInputSchema.parse({ title: "Weekly mowing", division: "lawn", propertyId: w.property.id, kind: "recurring", repeat: "weekly", startDate: TUE, endDate: "2027-05-25", crewId: w.crew.id, windowStart: "08:00", windowEnd: "10:00", durationMin: 30, checklist: ["Gate closed", "Blow off driveway"], instructions: "Bag the clippings", ...extra });
  // saveJob uses today's real date; pin "today" for the test by syncing again with a fixed day.
  await saveJob(db, OWNER, id, input, mowing);
  return { id, input };
}

test("a recurring job makes one visit per occurrence, with the job's crew, window, lines and checklist", { skip }, async () => {
  const { syncJobVisits } = await import("../lib/crm/jobs");
  const w = await world();
  const { id } = await recurringJob(w);
  await syncJobVisits(db, OWNER, id, TODAY);
  const visits = await db.crmVisit.findMany({ where: { jobId: id }, orderBy: { date: "asc" }, include: { lines: true } });
  assert.deepEqual(visits.map((v) => v.date), ["2027-05-04", "2027-05-11", "2027-05-18", "2027-05-25"]);
  const v = visits[0];
  assert.equal(v.crewId, w.crew.id);
  assert.equal(v.windowStart, "08:00");
  assert.equal(v.totalCents, 6_215); // 55.00 + 13%
  assert.equal(v.lines.length, 1);
  assert.deepEqual((v.checklist as { label: string }[]).map((c) => c.label), ["Gate closed", "Blow off driveway"]);
  const job = await db.crmJob.findUniqueOrThrow({ where: { id } });
  assert.equal(job.generatedThrough, "2027-05-25");
});

test("making visits twice never doubles them", { skip }, async () => {
  const { syncJobVisits, extendRecurringJobs } = await import("../lib/crm/jobs");
  const w = await world();
  const { id } = await recurringJob(w);
  await syncJobVisits(db, OWNER, id, TODAY);
  const again = await syncJobVisits(db, OWNER, id, TODAY);
  assert.deepEqual(again, { created: 0, removed: 0 });
  await extendRecurringJobs(db, OWNER, TODAY);
  assert.equal(await db.crmVisit.count({ where: { jobId: id } }), 4);
});

test("a visit moved by hand stays where it was put, and its original day is not refilled", { skip }, async () => {
  const { syncJobVisits, moveVisit } = await import("../lib/crm/jobs");
  const w = await world();
  const { id } = await recurringJob(w);
  await syncJobVisits(db, OWNER, id, TODAY);
  const second = await db.crmVisit.findFirstOrThrow({ where: { jobId: id, date: "2027-05-11" } });
  await moveVisit(db, OWNER, second.id, { date: "2027-05-13", crewId: w.crew.id });
  await syncJobVisits(db, OWNER, id, TODAY);
  const days = (await db.crmVisit.findMany({ where: { jobId: id }, orderBy: { date: "asc" } })).map((v) => v.date);
  assert.deepEqual(days, ["2027-05-04", "2027-05-13", "2027-05-18", "2027-05-25"]);
});

test("changing the pattern replaces the visits nobody touched and keeps the ones somebody did", { skip }, async () => {
  const { syncJobVisits, moveVisit, saveJob } = await import("../lib/crm/jobs");
  const w = await world();
  const { id, input } = await recurringJob(w);
  await syncJobVisits(db, OWNER, id, TODAY);
  const kept = await db.crmVisit.findFirstOrThrow({ where: { jobId: id, date: "2027-05-18" } });
  await moveVisit(db, OWNER, kept.id, { date: "2027-05-19", crewId: w.crew.id });
  await saveJob(db, OWNER, id, { ...input, repeat: "biweekly" }, mowing);
  await syncJobVisits(db, OWNER, id, TODAY);
  const days = (await db.crmVisit.findMany({ where: { jobId: id }, orderBy: { date: "asc" } })).map((v) => v.date);
  // Every two weeks from May 4: May 4 and May 18. May 18 was already used by the visit moved to the 19th.
  assert.deepEqual(days, ["2027-05-04", "2027-05-19"]);
});

test("editing the job's price updates upcoming visits, but not one that was edited by hand or already done", { skip }, async () => {
  const { syncJobVisits, saveJob, updateVisit, setVisitStatus } = await import("../lib/crm/jobs");
  const { visitInputSchema } = await import("../lib/crm/schedule-shared");
  const w = await world();
  const { id, input } = await recurringJob(w);
  await syncJobVisits(db, OWNER, id, TODAY);
  const [a, b] = await db.crmVisit.findMany({ where: { jobId: id }, orderBy: { date: "asc" } });
  await setVisitStatus(db, OWNER, a.id, "complete");
  await updateVisit(db, OWNER, b.id, visitInputSchema.parse({ title: "Weekly mowing plus hedge trim", date: b.date, crewId: w.crew.id }), [{ ...mowing[0], unitPriceCents: 9_000 }]);
  await saveJob(db, OWNER, id, input, [{ ...mowing[0], unitPriceCents: 6_000 }]);
  await syncJobVisits(db, OWNER, id, TODAY);
  const after = await db.crmVisit.findMany({ where: { jobId: id }, orderBy: { date: "asc" } });
  assert.equal(after[0].subtotalCents, 5_500, "the completed visit keeps the price it was done at");
  assert.equal(after[1].subtotalCents, 9_000, "the hand-edited visit keeps its own price");
  assert.equal(after[2].subtotalCents, 6_000, "untouched upcoming visits follow the job");
});

test("a one-off job gets exactly one visit, unscheduled until it has a date, and closes itself when done", { skip }, async () => {
  const { createJob, saveJob, setVisitStatus } = await import("../lib/crm/jobs");
  const { jobInputSchema } = await import("../lib/crm/schedule-shared");
  const w = await world();
  const id = await createJob(db, OWNER, { customerId: w.client.id });
  const input = jobInputSchema.parse({ title: "Gutter cleaning", division: "exterior", propertyId: w.property.id });
  await saveJob(db, OWNER, id, input, [{ name: "Gutter cleaning", description: "", qtyHundredths: 100, unitPriceCents: 18_000, unitCostCents: 7_000, taxable: true }]);
  await saveJob(db, OWNER, id, input, [{ name: "Gutter cleaning", description: "", qtyHundredths: 100, unitPriceCents: 18_000, unitCostCents: 7_000, taxable: true }]);
  const visits = await db.crmVisit.findMany({ where: { jobId: id } });
  assert.equal(visits.length, 1);
  assert.equal(visits[0].date, null);
  await setVisitStatus(db, OWNER, visits[0].id, "complete");
  assert.equal((await db.crmJob.findUniqueOrThrow({ where: { id } })).status, "completed");
  await setVisitStatus(db, OWNER, visits[0].id, "reopen");
  assert.equal((await db.crmJob.findUniqueOrThrow({ where: { id } })).status, "active");
});

test("dropping a visit before another puts it there on the route", { skip }, async () => {
  const { moveVisit, reorderDay, addVisit, createJob, saveJob } = await import("../lib/crm/jobs");
  const { jobInputSchema } = await import("../lib/crm/schedule-shared");
  const w = await world();
  const id = await createJob(db, OWNER, { customerId: w.client.id });
  await saveJob(db, OWNER, id, jobInputSchema.parse({ title: "Cleanup", propertyId: w.property.id }), mowing);
  const a = (await db.crmVisit.findFirstOrThrow({ where: { jobId: id } })).id;
  const b = await addVisit(db, OWNER, id, null);
  const c = await addVisit(db, OWNER, id, null);
  await moveVisit(db, OWNER, a, { date: TUE, crewId: w.crew.id });
  await moveVisit(db, OWNER, b, { date: TUE, crewId: w.crew.id });
  await moveVisit(db, OWNER, c, { date: TUE, crewId: w.crew.id, beforeId: a });
  const order = async () => (await db.crmVisit.findMany({ where: { date: TUE, crewId: w.crew.id }, orderBy: { sortOrder: "asc" } })).map((v) => v.id);
  assert.deepEqual(await order(), [c, a, b]);
  await reorderDay(db, OWNER, TUE, w.crew.id, [b, c, a]);
  assert.deepEqual(await order(), [b, c, a]);
  await assert.rejects(() => moveVisit(db, OWNER, a, { date: TUE, crewId: "no-such-crew" }), /no longer exists/);
});

test("nothing reaches a crew until the day is sent; then the stop carries the address and notes but no prices", { skip }, async () => {
  const { syncJobVisits } = await import("../lib/crm/jobs");
  const { pushDay } = await import("../lib/crm/crew-sync");
  const w = await world();
  const { id } = await recurringJob(w);
  await syncJobVisits(db, OWNER, id, TODAY);
  assert.equal(await db.gamePlan.count({ where: { crewId: w.crew.id } }), 0, "making visits does not create a game plan");
  const sent = await pushDay(db, OWNER, TUE, w.crew.id);
  assert.deepEqual({ crews: sent.crews, stops: sent.stops }, { crews: 1, stops: 1 });
  const plan = await db.gamePlan.findUniqueOrThrow({ where: { crewId_date: { crewId: w.crew.id, date: TUE } }, include: { stops: true } });
  assert.equal(plan.published, true);
  assert.equal(plan.truck, "Truck 2");
  const stop = plan.stops[0];
  assert.match(stop.address, /Example Maple Dr, Petawawa/);
  assert.equal(stop.service, "Weekly mowing");
  assert.equal(stop.time, "8 a.m.-10 a.m.");
  assert.match(stop.note ?? "", /Bag the clippings/);
  assert.match(stop.note ?? "", /Gate code: 4321/);
  assert.match(stop.note ?? "", /Friendly dog/);
  const { customerPhone: _phone, id: _id, planId: _plan, crmVisitId: _visit, createdAt: _at, ...shown } = stop;
  assert.doesNotMatch(JSON.stringify(shown), /\$|5500|6215|62\.15|55\.00|cents/i, "no price anywhere on the stop");
  // Sending again changes nothing.
  await pushDay(db, OWNER, TUE, w.crew.id);
  assert.equal(await db.gamePlanStop.count({ where: { planId: plan.id } }), 1);
});

test("once a day is sent, the plan follows the schedule; hand-typed stops are left alone", { skip }, async () => {
  const { syncJobVisits, moveVisit, setVisitStatus } = await import("../lib/crm/jobs");
  const { pushDay } = await import("../lib/crm/crew-sync");
  const w = await world();
  const other = await db.crew.create({ data: { name: "Second crew" } });
  const { id } = await recurringJob(w);
  await syncJobVisits(db, OWNER, id, TODAY);
  await pushDay(db, OWNER, TUE, w.crew.id);
  const plan = await db.gamePlan.findUniqueOrThrow({ where: { crewId_date: { crewId: w.crew.id, date: TUE } } });
  await db.gamePlanStop.create({ data: { planId: plan.id, sortOrder: 5, address: "Yard: load mulch" } });
  const visit = await db.crmVisit.findFirstOrThrow({ where: { jobId: id, date: TUE } });

  // Moved to another crew that has no plan yet: it leaves this crew's plan and waits to be sent to the other.
  await moveVisit(db, OWNER, visit.id, { date: TUE, crewId: other.id });
  let stops = await db.gamePlanStop.findMany({ where: { planId: plan.id } });
  assert.deepEqual(stops.map((s) => s.address), ["Yard: load mulch"]);
  assert.equal(await db.gamePlan.count({ where: { crewId: other.id } }), 0);

  // Moved back: no CRM stop is left on the plan, so it waits for the next send.
  await moveVisit(db, OWNER, visit.id, { date: TUE, crewId: w.crew.id });
  await pushDay(db, OWNER, TUE, w.crew.id);
  stops = await db.gamePlanStop.findMany({ where: { planId: plan.id }, orderBy: { sortOrder: "asc" } });
  assert.equal(stops.length, 2);
  assert.equal(stops[0].crmVisitId, visit.id, "scheduled stops come first");
  assert.equal(stops[1].address, "Yard: load mulch");

  // Cancelled in the office: gone from the crew's phone.
  await setVisitStatus(db, OWNER, visit.id, "cancel", "Client away");
  assert.equal(await db.gamePlanStop.count({ where: { planId: plan.id, crmVisitId: { not: null } } }), 0);
});

test("on my way, start and done flow from the crew app onto the visit, with the clock and the photos", { skip }, async () => {
  const { syncJobVisits, jobCosting } = await import("../lib/crm/jobs");
  const { pushDay, crewProgress, mirrorStop } = await import("../lib/crm/crew-sync");
  const w = await world();
  const { id } = await recurringJob(w);
  await syncJobVisits(db, OWNER, id, TODAY);
  await pushDay(db, OWNER, TUE, w.crew.id);
  const visit = await db.crmVisit.findFirstOrThrow({ where: { jobId: id, date: TUE }, include: { stop: true } });
  const stopId = visit.stop!.id;
  const who = { memberId: w.lead.id, name: "Sam Lead", crewId: w.crew.id };
  const t0 = new Date("2027-05-04T12:00:00Z");

  // Another crew cannot touch it.
  assert.deepEqual(await crewProgress(db, { ...who, crewId: "someone-else" }, stopId, "omw"), { ok: false, error: "Stop not found." });

  await crewProgress(db, who, stopId, "omw", {}, t0);
  assert.equal((await db.crmVisit.findUniqueOrThrow({ where: { id: visit.id } })).status, "on_my_way");
  await crewProgress(db, who, stopId, "start", {}, new Date(t0.getTime() + 10 * 60_000));
  await crewProgress(db, who, stopId, "start", {}, new Date(t0.getTime() + 12 * 60_000)); // tapped twice
  const entries = await db.crmTimeEntry.findMany({ where: { visitId: visit.id } });
  assert.equal(entries.length, 1, "one clock, not two");
  assert.equal(entries[0].people, 2, "both active crew members are counted");

  await crewProgress(db, who, stopId, "check", { index: 0, done: true });
  await crewProgress(db, who, stopId, "check", { index: 1, done: true });

  // What the existing "done" endpoint does to the stop, then the mirror.
  const doneAt = new Date(t0.getTime() + 40 * 60_000);
  await db.gamePlanStop.update({ where: { id: stopId }, data: { status: "DONE", doneAt, doneById: w.lead.id, photoUrls: ["https://res.cloudinary.com/demo/after.jpg"], crewNote: "Back gate was open" } });
  await mirrorStop(db, stopId, { name: "Sam Lead", kind: "crew" }, doneAt);
  await mirrorStop(db, stopId, { name: "Sam Lead", kind: "crew" }, doneAt); // safe twice

  const done = await db.crmVisit.findUniqueOrThrow({ where: { id: visit.id }, include: { timeEntries: true } });
  assert.equal(done.status, "completed");
  assert.equal(done.completedByName, "Sam Lead");
  assert.deepEqual(done.photoUrls, ["https://res.cloudinary.com/demo/after.jpg"]);
  assert.equal(done.crewNote, "Back gate was open");
  assert.ok((done.checklist as { done: boolean }[]).every((c) => c.done));
  assert.equal(done.timeEntries[0].endedAt?.toISOString(), doneAt.toISOString());

  const cost = await jobCosting(db, id, doneAt);
  assert.equal(cost.personMinutes, 60, "30 minutes on site with 2 people");
  assert.equal(cost.revenueCents, 5_500);
  assert.equal(cost.perHourCents, 5_500, "$55 earned in one person-hour");
  assert.equal(cost.visitsDone, 1);

  // The checklist rule is off by default: no points from it.
  assert.equal(await db.pointEntry.count({ where: { stopId } }), 0);
});

test("the checklist point rule pays once per stop, and only when the owner has switched it on", { skip }, async () => {
  const { syncJobVisits } = await import("../lib/crm/jobs");
  const { pushDay, crewProgress, mirrorStop } = await import("../lib/crm/crew-sync");
  const w = await world();
  const { id } = await recurringJob(w);
  await syncJobVisits(db, OWNER, id, TODAY);
  await pushDay(db, OWNER, TUE, w.crew.id);
  const stop = await db.gamePlanStop.findFirstOrThrow({ where: { crmVisit: { jobId: id } } });
  const who = { memberId: w.lead.id, name: "Sam Lead", crewId: w.crew.id };
  await db.pointRule.update({ where: { autoKey: "crm_checklist" }, data: { active: true } });
  try {
    await crewProgress(db, who, stop.id, "check", { index: 0, done: true });
    await crewProgress(db, who, stop.id, "check", { index: 1, done: true });
    await db.gamePlanStop.update({ where: { id: stop.id }, data: { status: "DONE", doneAt: new Date(), doneById: w.lead.id } });
    await mirrorStop(db, stop.id, { name: "Sam Lead", kind: "crew" });
    // Reopened and done again: still one award.
    await db.gamePlanStop.update({ where: { id: stop.id }, data: { status: "PENDING", doneAt: null } });
    await mirrorStop(db, stop.id, { name: "Sam Lead", kind: "crew" });
    assert.equal((await db.crmVisit.findUniqueOrThrow({ where: { id: stop.crmVisitId! } })).status, "scheduled");
    await db.gamePlanStop.update({ where: { id: stop.id }, data: { status: "DONE", doneAt: new Date(), doneById: w.lead.id } });
    await mirrorStop(db, stop.id, { name: "Sam Lead", kind: "crew" });
    const pts = await db.pointEntry.findMany({ where: { stopId: stop.id } });
    assert.equal(pts.length, 1);
    assert.equal(pts[0].points, 5);
  } finally {
    await db.pointRule.update({ where: { autoKey: "crm_checklist" }, data: { active: false } });
  }
});

test("a skip from the crew flags the visit, and rebooking it clears the skip", { skip }, async () => {
  const { syncJobVisits, moveVisit } = await import("../lib/crm/jobs");
  const { pushDay, mirrorStop } = await import("../lib/crm/crew-sync");
  const w = await world();
  const { id } = await recurringJob(w);
  await syncJobVisits(db, OWNER, id, TODAY);
  await pushDay(db, OWNER, TUE, w.crew.id);
  const stop = await db.gamePlanStop.findFirstOrThrow({ where: { crmVisit: { jobId: id } } });
  await db.gamePlanStop.update({ where: { id: stop.id }, data: { status: "SKIPPED", doneAt: new Date(), doneById: w.lead.id, crewNote: "Gate locked" } });
  await mirrorStop(db, stop.id, { name: "Sam Lead", kind: "crew" });
  let v = await db.crmVisit.findUniqueOrThrow({ where: { id: stop.crmVisitId! } });
  assert.equal(v.status, "skipped");
  assert.equal(v.crewNote, "Gate locked");
  await moveVisit(db, OWNER, v.id, { date: "2027-05-06", crewId: w.crew.id });
  v = await db.crmVisit.findUniqueOrThrow({ where: { id: v.id } });
  assert.equal(v.status, "scheduled");
  assert.equal(v.date, "2027-05-06");
  // The skipped stop stays on Tuesday's plan as a record of what happened.
  assert.equal((await db.gamePlanStop.findUniqueOrThrow({ where: { id: stop.id } })).status, "SKIPPED");
});

test("closing a job cancels what is left and takes it off the crew's plan", { skip }, async () => {
  const { syncJobVisits, closeJob, setVisitStatus } = await import("../lib/crm/jobs");
  const { pushDay } = await import("../lib/crm/crew-sync");
  const w = await world();
  const { id } = await recurringJob(w);
  await syncJobVisits(db, OWNER, id, TODAY);
  await pushDay(db, OWNER, TUE, w.crew.id);
  const first = await db.crmVisit.findFirstOrThrow({ where: { jobId: id, date: "2027-05-11" } });
  await setVisitStatus(db, OWNER, first.id, "complete");
  await closeJob(db, OWNER, id);
  const by = await db.crmVisit.groupBy({ by: ["status"], where: { jobId: id }, _count: true });
  assert.deepEqual(Object.fromEntries(by.map((g) => [g.status, g._count])), { cancelled: 3, completed: 1 });
  assert.equal(await db.gamePlanStop.count({ where: { crmVisit: { jobId: id } } }), 0);
  await assert.rejects(() => setVisitStatus(db, OWNER, first.id, "cancel"), /completed visit cannot be cancelled/);
});

test("an approved quote with a discount becomes a job that adds up to the same total, with a visit to schedule", { skip }, async () => {
  const { quoteInputSchema } = await import("../lib/crm/quote-shared");
  const { createQuote, saveQuote, approveByStaff, convertQuote } = await import("../lib/crm/quotes");
  const { simpleTotals } = await import("../lib/crm/schedule-shared");
  const w = await world();
  const item = await db.crmCatalogItem.create({ data: { name: "House wash", category: "exterior", unitPriceCents: 39_000 } });
  const qid = await createQuote(db, OWNER, { customerId: w.client.id, title: "House wash and permit" });
  await saveQuote(db, OWNER, qid, quoteInputSchema.parse({
    title: "House wash and permit", discountKind: "percent", discountValue: 1_000,
    lines: [
      { catalogItemId: item.id, name: "House wash", qtyHundredths: 100, unitPriceCents: 39_000, taxable: true, kind: "item" },
      { name: "Permit fee", qtyHundredths: 100, unitPriceCents: 5_000, taxable: false, kind: "item" },
    ],
  }));
  await db.crmQuote.update({ where: { id: qid }, data: { status: "sent" } });
  await approveByStaff(db, OWNER, qid, "Jordan, by phone");
  const quote = await db.crmQuote.findUniqueOrThrow({ where: { id: qid } });
  const jobId = await convertQuote(db, OWNER, qid);
  const job = await db.crmJob.findUniqueOrThrow({ where: { id: jobId }, include: { lines: true, visits: true } });
  assert.equal(job.division, "exterior", "division comes from the price list item");
  const t = simpleTotals(job.lines);
  assert.equal(t.totalCents, quote.totalCents, "job lines add up to the approved total");
  assert.equal(t.taxCents, quote.taxCents);
  assert.equal(job.visits.length, 1);
  assert.equal(job.visits[0].date, null);
  assert.equal(job.visits[0].totalCents, quote.totalCents);
  // Pressing convert again returns the same job and makes no second visit.
  assert.equal(await convertQuote(db, OWNER, qid), jobId);
  assert.equal(await db.crmVisit.count({ where: { jobId } }), 1);
});
