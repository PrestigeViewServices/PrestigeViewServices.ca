import "./fixtures/crm-on";
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import type { Senders } from "../lib/crm/messaging";

/**
 * Database tests for job presets, people on jobs and visits, and the booking
 * confirmation. They need a THROWAWAY Postgres whose name ends in "_test".
 * Everyone is made up, and the senders are fakes: nothing leaves this machine.
 */

const url = process.env.TEST_DATABASE_URL ?? "";
const dbName = url ? new URL(url).pathname.replace(/^\//, "") : "";
const usable = !!url && dbName.endsWith("_test");
const skip = usable ? false : url ? "TEST_DATABASE_URL must name a database ending in _test" : "TEST_DATABASE_URL not set";

let db: PrismaClient;
const OWNER = { name: "Test Owner", kind: "owner" as const };
const OFFICE = { name: "Test Office", kind: "office" as const };
const sent: { channel: string; to: string; text: string; subject?: string }[] = [];
const senders: Senders = {
  email: async (to, subject, text) => { sent.push({ channel: "email", to, subject, text }); return { ok: true, id: `e${sent.length}` }; },
  sms: async (to, text) => { sent.push({ channel: "sms", to, text }); return { ok: true, id: `s${sent.length}` }; },
};
const READY = { sms: true, email: true };
// Thursday June 10 2027. 14:00Z is 10 a.m. in Toronto.
const VISIT_DAY = "2027-06-10";
const NOW = new Date("2027-06-01T14:00:00Z");
let n = 0;

before(async () => {
  if (!usable) return;
  process.env.DATABASE_URL = url;
  process.env.CRM_LINK_SECRET = "test-only-link-secret-0123456789";
  delete process.env.OWNER_NOTIFY_EMAIL;
  delete process.env.OWNER_NOTIFY_PHONE;
  db = new PrismaClient({ datasources: { db: { url } } });
});
beforeEach(async () => {
  if (!usable) return;
  sent.length = 0;
  await db.$executeRawUnsafe('TRUNCATE "Customer", "CrmSmsOptOut", "Crew", "CrmCatalogItem", "CrmJobPreset", "CrmSetting", "CrmOutbox", "CrmTemplate", "ActivityLog" RESTART IDENTITY CASCADE');
});
after(async () => {
  await db?.$disconnect();
});

async function goLive() {
  const { setMessagingMode } = await import("../lib/crm/messaging");
  const { setModuleSource } = await import("../lib/crm/settings");
  await setMessagingMode(db, "live");
  await setModuleSource(db, "jobs", "crm");
}

async function client(extra: Record<string, unknown> = {}) {
  n++;
  const tail = `01${String(n).padStart(2, "0")}`;
  const c = await db.customer.create({
    data: {
      firstName: "Jordan", lastName: `Sample${n}`, phone: `613-555-${tail}`, email: `jordan${n}@example.com`, status: "active", smsConsent: "granted",
      properties: { create: { streetAddress: `${100 + n} Example Maple Dr`, city: "Petawawa" } },
      ...extra,
    },
    include: { properties: true },
  });
  return { ...c, e164: `+1613555${tail}` };
}

async function team() {
  n++;
  return db.crew.create({
    data: { name: `Crew ${n}`, truck: "Truck 2", members: { create: [{ name: "Sam Lead", rank: "CREW_LEAD" }, { name: "Alex Tech" }, { name: "Riley Former", active: false }] } },
    include: { members: true },
  });
}

async function visit(c: Awaited<ReturnType<typeof client>>, date: string | null = VISIT_DAY, extra: Record<string, unknown> = {}) {
  const { createJob } = await import("../lib/crm/jobs");
  const jobId = await createJob(db, OWNER, { customerId: c.id });
  await db.crmJob.update({ where: { id: jobId }, data: { division: "exterior", title: "Gutter cleaning" } });
  return db.crmVisit.create({ data: { jobId, customerId: c.id, propertyId: c.properties[0].id, date, windowStart: "08:00", windowEnd: "12:00", title: "Gutter cleaning", status: "scheduled", ...extra } });
}

const outbox = (where: Record<string, unknown> = {}) => db.crmOutbox.findMany({ where, orderBy: { createdAt: "asc" } });

/* ---------- presets ---------- */

test("loading the starter set adds every preset once, and never touches one that was edited or retired", { skip }, async () => {
  const { loadStarterPresets, savePreset, setPresetActive } = await import("../lib/crm/presets");
  const { STARTER_PRESETS } = await import("../lib/crm/preset-starter");
  const { presetInputSchema } = await import("../lib/crm/preset-shared");
  assert.deepEqual(await loadStarterPresets(db, OWNER), { added: STARTER_PRESETS.length, alreadyHere: 0 });
  assert.equal(await db.crmJobPreset.count(), STARTER_PRESETS.length);

  const gutters = await db.crmJobPreset.findFirstOrThrow({ where: { key: "clear_gutters" } });
  await savePreset(db, OWNER, gutters.id, presetInputSchema.parse({ name: "Gutter cleaning (our way)", division: "exterior", description: "Changed by the owner", checklist: ["One item"] }), [
    { name: "Gutter cleaning", description: "", qtyHundredths: 100, unitPriceCents: 19_900, unitCostCents: 0, taxable: true },
  ]);
  const mowing = await db.crmJobPreset.findFirstOrThrow({ where: { key: "lawn_mow_weekly" } });
  await setPresetActive(db, OWNER, mowing.id, false);

  assert.deepEqual(await loadStarterPresets(db, OWNER), { added: 0, alreadyHere: STARTER_PRESETS.length });
  assert.equal(await db.crmJobPreset.count(), STARTER_PRESETS.length);
  const after1 = await db.crmJobPreset.findUniqueOrThrow({ where: { id: gutters.id } });
  assert.equal(after1.name, "Gutter cleaning (our way)");
  assert.equal((after1.lines as { unitPriceCents: number }[])[0].unitPriceCents, 19_900);
  assert.equal((await db.crmJobPreset.findUniqueOrThrow({ where: { id: mowing.id } })).active, false);

  // One that was deleted outright comes back on the next load, and only that one.
  await db.crmJobPreset.delete({ where: { id: mowing.id } });
  assert.deepEqual(await loadStarterPresets(db, OWNER), { added: 1, alreadyHere: STARTER_PRESETS.length - 1 });
});

test("a job made from a preset starts with its title, lines, checklist and crew instructions", { skip }, async () => {
  const { loadStarterPresets } = await import("../lib/crm/presets");
  const { createJob } = await import("../lib/crm/jobs");
  await loadStarterPresets(db, OWNER);
  const preset = await db.crmJobPreset.findFirstOrThrow({ where: { key: "lawn_mow_weekly" } });
  const c = await client();
  const id = await createJob(db, OFFICE, { customerId: c.id, presetId: preset.id });
  const job = await db.crmJob.findUniqueOrThrow({ where: { id }, include: { lines: { orderBy: { sort: "asc" } } } });
  assert.equal(job.title, "Weekly lawn mowing");
  assert.equal(job.division, "lawn");
  assert.equal(job.kind, "recurring");
  assert.equal(job.repeat, "weekly");
  assert.equal(job.propertyId, c.properties[0].id);
  assert.deepEqual(job.lines.map((l) => l.name), ["Lawn mowing"]);
  assert.ok((job.checklist as string[]).length >= 3);
  // No price on file for mowing, so the line is at $0 for the office to fill in. Nothing is guessed.
  assert.equal(job.lines[0].unitPriceCents, 0);
  assert.equal(job.totalCents, 0);
  const log = await db.activityLog.findFirstOrThrow({ where: { entityType: "CrmJob", entityId: id, action: "created" } });
  assert.match(log.summary ?? "", /from the preset "Weekly lawn mowing"/);
  // Nothing was booked or sent by making the job.
  assert.equal(await db.crmVisit.count({ where: { jobId: id } }), 0);
  assert.equal((await outbox()).length, 0);
});

test("a preset line with no price takes the price-list price of the same name; a typed title wins over the preset's name", { skip }, async () => {
  const { loadStarterPresets, presetChoices } = await import("../lib/crm/presets");
  const { createJob } = await import("../lib/crm/jobs");
  await loadStarterPresets(db, OWNER);
  await db.crmCatalogItem.create({ data: { name: "Gutter cleaning", category: "exterior", unitPriceCents: 18_000, unitCostCents: 6_000, taxable: true } });
  const preset = await db.crmJobPreset.findFirstOrThrow({ where: { key: "clear_gutters" } });
  const choice = (await presetChoices(db)).find((p) => p.id === preset.id)!;
  assert.equal(choice.lines[0].unitPriceCents, 18_000, "the pick list shows the price the job will get");
  const c = await client();
  const id = await createJob(db, OWNER, { customerId: c.id, presetId: preset.id, title: "Gutters, front and back" });
  const job = await db.crmJob.findUniqueOrThrow({ where: { id }, include: { lines: true } });
  assert.equal(job.title, "Gutters, front and back");
  assert.equal(job.lines[0].unitPriceCents, 18_000);
  assert.equal(job.lines[0].unitCostCents, 6_000);
  assert.equal(job.subtotalCents, 18_000);
  assert.equal(job.totalCents, 20_340); // 180.00 + 13%
});

test("the seasonal snow passes carry the single-driveway price from the winter packages list", { skip }, async () => {
  const { loadStarterPresets } = await import("../lib/crm/presets");
  const { createJob } = await import("../lib/crm/jobs");
  const { DRIVEWAY_TIER_DEFS } = await import("../lib/content/winter-packages");
  await loadStarterPresets(db, OWNER);
  const gold = DRIVEWAY_TIER_DEFS.find((t) => t.slug === "GOLD")!;
  const preset = await db.crmJobPreset.findFirstOrThrow({ where: { key: "snow_seasonal_gold" } });
  const c = await client();
  const job = await db.crmJob.findUniqueOrThrow({ where: { id: await createJob(db, OWNER, { customerId: c.id, presetId: preset.id }) }, include: { lines: true } });
  assert.equal(job.division, "snow");
  assert.equal(job.lines[0].unitPriceCents, gold.priceCents.ONE_CAR);
  assert.equal(job.subtotalCents, gold.priceCents.ONE_CAR);
});

test("a retired preset is not offered and cannot start a job", { skip }, async () => {
  const { loadStarterPresets, presetChoices, setPresetActive } = await import("../lib/crm/presets");
  const { createJob } = await import("../lib/crm/jobs");
  await loadStarterPresets(db, OWNER);
  const preset = await db.crmJobPreset.findFirstOrThrow({ where: { key: "clear_house_wash" } });
  await setPresetActive(db, OWNER, preset.id, false);
  assert.equal((await presetChoices(db)).some((p) => p.id === preset.id), false);
  const c = await client();
  await assert.rejects(() => createJob(db, OWNER, { customerId: c.id, presetId: preset.id }), /no longer available/);
  await assert.rejects(() => createJob(db, OWNER, { customerId: c.id, presetId: "not-a-preset" }), /no longer available/);
  assert.equal(await db.crmJob.count({ where: { customerId: c.id } }), 0);
});

/* ---------- people instead of (or as well as) a crew ---------- */

test("a job can be given to people one by one, with no crew, and its visits carry them", { skip }, async () => {
  const { createJob, saveJob } = await import("../lib/crm/jobs");
  const { peopleChoices } = await import("../lib/crm/people");
  const { jobInputSchema } = await import("../lib/crm/schedule-shared");
  const { toAssignees } = await import("../lib/crm/people-shared");
  const t = await team();
  const [sam, alex, riley] = ["Sam Lead", "Alex Tech", "Riley Former"].map((name) => t.members.find((m) => m.name === name)!);
  // Only active people are offered, with no phone number or PIN among what is read.
  const offered = await peopleChoices(db);
  assert.deepEqual(offered.map((p) => p.name).sort(), ["Alex Tech", "Sam Lead"]);
  assert.deepEqual(Object.keys(offered[0]).sort(), ["crew", "id", "name", "title"]);
  assert.equal(offered.some((p) => p.id === riley.id), false);

  const c = await client();
  const id = await createJob(db, OWNER, { customerId: c.id });
  await saveJob(db, OWNER, id, jobInputSchema.parse({ title: "Gutter cleaning", division: "exterior", propertyId: c.properties[0].id, startDate: "2099-06-10", assignees: [sam.id, alex.id, sam.id] }), []);
  const job = await db.crmJob.findUniqueOrThrow({ where: { id } });
  assert.equal(job.crewId, null);
  assert.deepEqual(toAssignees(job.assignees), [{ id: sam.id, name: "Sam Lead" }, { id: alex.id, name: "Alex Tech" }]);
  const visits = await db.crmVisit.findMany({ where: { jobId: id } });
  assert.equal(visits.length, 1);
  assert.equal(visits[0].crewId, null);
  assert.deepEqual(toAssignees(visits[0].assignees).map((p) => p.name), ["Sam Lead", "Alex Tech"]);
  const log = await db.activityLog.findFirstOrThrow({ where: { entityType: "CrmJob", entityId: id, action: "updated" } });
  assert.match(log.summary ?? "", /people: Sam Lead, Alex Tech/);
  // Giving a job to people books nothing with the client: no message is queued.
  assert.equal((await outbox()).length, 0);
});

test("someone who is not on Crew Team, or is no longer active, cannot be added; someone already on the job stays until taken off", { skip }, async () => {
  const { createJob, saveJob } = await import("../lib/crm/jobs");
  const { jobInputSchema } = await import("../lib/crm/schedule-shared");
  const { toAssignees } = await import("../lib/crm/people-shared");
  const t = await team();
  const [sam, alex, riley] = ["Sam Lead", "Alex Tech", "Riley Former"].map((name) => t.members.find((m) => m.name === name)!);
  const c = await client();
  const id = await createJob(db, OWNER, { customerId: c.id });
  const input = (assignees: string[]) => jobInputSchema.parse({ title: "Gutter cleaning", startDate: "2099-06-10", assignees });

  await assert.rejects(() => saveJob(db, OWNER, id, input(["cmtestperson0000000000009"]), []), /no longer on Crew Team/);
  await assert.rejects(() => saveJob(db, OWNER, id, input([riley.id]), []), /no longer on Crew Team/);
  assert.deepEqual(toAssignees((await db.crmJob.findUniqueOrThrow({ where: { id } })).assignees), []);

  await saveJob(db, OWNER, id, input([sam.id, alex.id]), []);
  await db.crewMember.update({ where: { id: alex.id }, data: { active: false } });
  await db.crewMember.delete({ where: { id: sam.id } });
  // Saving the job again for another reason does not throw them off it.
  await saveJob(db, OWNER, id, input([sam.id, alex.id]), []);
  assert.deepEqual(toAssignees((await db.crmJob.findUniqueOrThrow({ where: { id } })).assignees).map((p) => p.name), ["Sam Lead", "Alex Tech"]);
  // Once taken off, a person who left cannot be put back.
  await saveJob(db, OWNER, id, input([]), []);
  await assert.rejects(() => saveJob(db, OWNER, id, input([alex.id]), []), /no longer on Crew Team/);
});

test("people named on one visit by hand stay on it when the job's people change later", { skip }, async () => {
  const { createJob, saveJob, syncJobVisits, updateVisit } = await import("../lib/crm/jobs");
  const { jobInputSchema, visitInputSchema } = await import("../lib/crm/schedule-shared");
  const { toAssignees } = await import("../lib/crm/people-shared");
  const t = await team();
  const [sam, alex] = ["Sam Lead", "Alex Tech"].map((name) => t.members.find((m) => m.name === name)!);
  const c = await client();
  const id = await createJob(db, OWNER, { customerId: c.id });
  const input = (assignees: string[]) => jobInputSchema.parse({ title: "Weekly mowing", division: "lawn", kind: "recurring", repeat: "weekly", startDate: "2099-06-02", endDate: "2099-06-16", crewId: t.id, assignees });
  await saveJob(db, OWNER, id, input([sam.id]), []);
  await syncJobVisits(db, OWNER, id, "2099-06-01");
  const visits = await db.crmVisit.findMany({ where: { jobId: id }, orderBy: { date: "asc" } });
  assert.deepEqual(visits.map((v) => v.date), ["2099-06-02", "2099-06-09", "2099-06-16"]);
  assert.ok(visits.every((v) => v.crewId === t.id && toAssignees(v.assignees)[0]?.name === "Sam Lead"), "a job can have a crew and people at once");

  const first = visits[0];
  await updateVisit(db, OFFICE, first.id, visitInputSchema.parse({ title: first.title, date: first.date, crewId: t.id, assignees: [alex.id] }), null);
  const edited = await db.crmVisit.findUniqueOrThrow({ where: { id: first.id } });
  assert.equal(edited.pinned, true);
  assert.deepEqual(toAssignees(edited.assignees).map((p) => p.name), ["Alex Tech"]);
  const log = await db.activityLog.findFirstOrThrow({ where: { entityType: "CrmVisit", entityId: first.id, action: "updated" } });
  assert.match(log.summary ?? "", /given to Alex Tech/);

  await saveJob(db, OWNER, id, input([]), []);
  await syncJobVisits(db, OWNER, id, "2099-06-01");
  const after2 = await db.crmVisit.findMany({ where: { jobId: id }, orderBy: { date: "asc" } });
  assert.deepEqual(after2.map((v) => toAssignees(v.assignees).map((p) => p.name).join()), ["Alex Tech", "", ""]);
});

/* ---------- booking confirmation ---------- */

test("nothing is sent on its own: making a job, giving it a day and adding a visit queue no message", { skip }, async () => {
  const { createJob, saveJob, addVisit, moveVisit } = await import("../lib/crm/jobs");
  const { jobInputSchema } = await import("../lib/crm/schedule-shared");
  await goLive();
  const c = await client();
  const id = await createJob(db, OWNER, { customerId: c.id });
  await saveJob(db, OWNER, id, jobInputSchema.parse({ title: "Gutter cleaning", division: "exterior", propertyId: c.properties[0].id, startDate: "2099-06-10", windowStart: "08:00", windowEnd: "12:00" }), []);
  const extra = await addVisit(db, OWNER, id, "2099-06-17");
  await moveVisit(db, OWNER, extra, { date: "2099-06-18", crewId: null });
  assert.equal(await db.crmVisit.count({ where: { jobId: id } }), 2);
  assert.equal((await outbox()).length, 0);
  assert.equal(sent.length, 0);
  assert.equal(await db.crmVisit.count({ where: { jobId: id, confirmSentAt: { not: null } } }), 0);
});

test("the preview shows the exact text and email, and reading it sends and writes nothing", { skip }, async () => {
  const { confirmationPreview } = await import("../lib/crm/reminders");
  const c = await client();
  const v = await visit(c);
  const p = (await confirmationPreview(db, v.id, { now: NOW, ready: READY }))!;
  assert.equal(p.blocked, null);
  assert.equal(p.live, false, "test mode is the default");
  assert.match(p.modeNote ?? "", /Test mode is on, so the client will not receive this/);
  assert.equal(p.when, "Thursday, June 10, 8 a.m. to 12 p.m.");
  assert.equal(p.sms.state, "ok");
  assert.equal(p.sms.to, c.phone);
  assert.equal(p.sms.body, "Prestige View Services: Hi Jordan, your Gutter cleaning with Prestige View Services is booked for Thursday, June 10, arriving 8 a.m. to 12 p.m. Reply C to confirm or R to ask for a new time. Reply STOP to opt out.");
  assert.equal(p.email.state, "ok");
  assert.equal(p.email.to, c.email);
  assert.equal(p.email.subject, "Booked: Gutter cleaning on Thursday, June 10");
  assert.match(p.email.body ?? "", /^Hi Jordan,\n\nYour Gutter cleaning at \d+ Example Maple Dr, Petawawa is booked for Thursday, June 10, arriving 8 a\.m\. to 12 p\.m\./);
  assert.equal(p.sms.already || p.email.already, false);
  assert.match(p.stamp, /^[0-9a-f]{32}$/);
  // Asking twice gives the same fingerprint, and nothing was written or sent.
  assert.equal((await confirmationPreview(db, v.id, { now: NOW, ready: READY }))!.stamp, p.stamp);
  assert.equal((await outbox()).length, 0);
  assert.equal(sent.length, 0);
  assert.equal(await db.activityLog.count({ where: { entityType: "CrmVisit", entityId: v.id } }), 0);
  assert.equal((await db.crmVisit.findUniqueOrThrow({ where: { id: v.id } })).confirmSentAt, null);
  assert.equal(await confirmationPreview(db, "no-such-visit"), null);
});

test("in test mode pressing send saves exactly what was shown and the client gets nothing", { skip }, async () => {
  const { confirmationPreview, sendVisitConfirmation } = await import("../lib/crm/reminders");
  const c = await client();
  const v = await visit(c);
  const p = (await confirmationPreview(db, v.id, { now: NOW, ready: READY }))!;
  const r = await sendVisitConfirmation(db, v.id, { sms: true, email: true, stamp: p.stamp }, OFFICE, { now: NOW, senders, ready: READY });
  assert.deepEqual(r, { sent: [], test: ["sms", "email"], held: [], problems: [] });
  assert.equal(sent.length, 0, "no test address is set, so not even a copy left");
  const rows = await outbox();
  assert.equal(rows.length, 2);
  const text = rows.find((x) => x.channel === "sms")!;
  const mail = rows.find((x) => x.channel === "email")!;
  assert.equal(text.body, p.sms.body);
  assert.equal(text.toAddress, p.sms.to);
  assert.equal(mail.body, p.email.body);
  assert.equal(mail.subject, p.email.subject);
  assert.equal(mail.toAddress, p.email.to);
  assert.ok(rows.every((x) => x.status === "test" && x.kind === "visit_booked" && x.entityId === v.id && x.createdByName === "Test Office"));
  const after3 = await db.crmVisit.findUniqueOrThrow({ where: { id: v.id } });
  assert.equal(after3.confirmSentAt?.toISOString(), NOW.toISOString());
  assert.equal(after3.confirmSentVia, "sms+email");
  const log = await db.activityLog.findFirstOrThrow({ where: { entityType: "CrmVisit", entityId: v.id, action: "confirmation_sent" } });
  assert.match(log.summary ?? "", /sent by text and email in test mode/);
  assert.equal(log.actorName, "Test Office");
});

test("live, the client gets exactly the words that were shown, by text and by email", { skip }, async () => {
  const { confirmationPreview, sendVisitConfirmation } = await import("../lib/crm/reminders");
  await goLive();
  const c = await client();
  const v = await visit(c);
  const p = (await confirmationPreview(db, v.id, { now: NOW, ready: READY }))!;
  assert.equal(p.live, true);
  assert.equal(p.modeNote, null);
  const r = await sendVisitConfirmation(db, v.id, { sms: true, email: true, stamp: p.stamp }, OWNER, { now: NOW, senders, ready: READY });
  assert.deepEqual(r, { sent: ["sms", "email"], test: [], held: [], problems: [] });
  assert.deepEqual(sent, [
    { channel: "sms", to: c.e164, text: p.sms.body },
    { channel: "email", to: c.email, subject: p.email.subject, text: p.email.body },
  ]);
});

test("pressing send delivers on that press, on the real clock, not on some later run", { skip }, async () => {
  const { confirmationPreview, sendVisitConfirmation } = await import("../lib/crm/reminders");
  await goLive();
  const c = await client();
  const v = await visit(c);
  // No `now` given, as on the real page. Email only, because a text depends on the hour the tests run at.
  const p = (await confirmationPreview(db, v.id, { ready: READY }))!;
  const r = await sendVisitConfirmation(db, v.id, { sms: false, email: true, stamp: p.stamp }, OWNER, { senders, ready: READY });
  assert.deepEqual(r, { sent: ["email"], test: [], held: [], problems: [] });
  assert.equal(sent.length, 1);
  assert.deepEqual((await outbox()).map((x) => x.status), ["sent"]);
});

test("only the ways that were ticked go out", { skip }, async () => {
  const { confirmationPreview, sendVisitConfirmation } = await import("../lib/crm/reminders");
  await goLive();
  const c = await client();
  const v = await visit(c);
  const p = (await confirmationPreview(db, v.id, { now: NOW, ready: READY }))!;
  await assert.rejects(() => sendVisitConfirmation(db, v.id, { sms: false, email: false, stamp: p.stamp }, OWNER, { now: NOW, senders, ready: READY }), /Tick Text, Email or both/);
  const r = await sendVisitConfirmation(db, v.id, { sms: false, email: true, stamp: p.stamp }, OWNER, { now: NOW, senders, ready: READY });
  assert.deepEqual(r.sent, ["email"]);
  assert.deepEqual(sent.map((s) => s.channel), ["email"]);
  assert.equal((await db.crmVisit.findUniqueOrThrow({ where: { id: v.id } })).confirmSentVia, "email");
});

test("if the visit or the wording changed after the page was opened, nothing is sent", { skip }, async () => {
  const { confirmationPreview, sendVisitConfirmation } = await import("../lib/crm/reminders");
  await goLive();
  const c = await client();
  const v = await visit(c);
  const p = (await confirmationPreview(db, v.id, { now: NOW, ready: READY }))!;
  const send = (stamp: string) => sendVisitConfirmation(db, v.id, { sms: true, email: true, stamp }, OWNER, { now: NOW, senders, ready: READY });

  await assert.rejects(() => send(""), /Nothing was sent/);
  await assert.rejects(() => send("0".repeat(32)), /Nothing was sent/);
  // The arrival window moved.
  await db.crmVisit.update({ where: { id: v.id }, data: { windowStart: "13:00", windowEnd: "16:00" } });
  await assert.rejects(() => send(p.stamp), /changed after this page was opened/);
  await db.crmVisit.update({ where: { id: v.id }, data: { windowStart: "08:00", windowEnd: "12:00" } });
  // The owner rewrote the wording under Messages.
  await db.crmTemplate.create({ data: { kind: "visit_booked", channel: "sms", division: "", subject: null, body: "Hi {{name}}, see you {{date}}." } });
  await assert.rejects(() => send(p.stamp), /changed after this page was opened/);
  await db.crmTemplate.deleteMany({});
  // The client's number changed.
  await db.customer.update({ where: { id: c.id }, data: { phone: "613-555-0199" } });
  await assert.rejects(() => send(p.stamp), /changed after this page was opened/);

  assert.equal((await outbox()).length, 0);
  assert.equal(sent.length, 0);
  assert.equal((await db.crmVisit.findUniqueOrThrow({ where: { id: v.id } })).confirmSentAt, null);
});

test("a page opened in test mode cannot send for real after messaging goes live", { skip }, async () => {
  const { confirmationPreview, sendVisitConfirmation } = await import("../lib/crm/reminders");
  const c = await client();
  const v = await visit(c);
  const p = (await confirmationPreview(db, v.id, { now: NOW, ready: READY }))!;
  assert.equal(p.live, false);
  await goLive();
  await assert.rejects(() => sendVisitConfirmation(db, v.id, { sms: true, email: true, stamp: p.stamp }, OWNER, { now: NOW, senders, ready: READY }), /Nothing was sent/);
  assert.equal((await outbox()).length, 0);
  assert.equal(sent.length, 0);
});

test("a booking confirmation is a service text: it goes with no opt-in on file", { skip }, async () => {
  const { confirmationPreview, sendVisitConfirmation } = await import("../lib/crm/reminders");
  await goLive();
  const unknown = await client({ smsConsent: "unknown" });
  const v = await visit(unknown);
  const p = (await confirmationPreview(db, v.id, { now: NOW, ready: READY }))!;
  assert.equal(p.sms.state, "ok");
  assert.equal(p.sms.why, null);
  assert.match(p.sms.body ?? "", /^Prestige View Services: .* Reply STOP to opt out\.$/);
  const r = await sendVisitConfirmation(db, v.id, { sms: true, email: true, stamp: p.stamp }, OWNER, { now: NOW, senders, ready: READY });
  assert.deepEqual(r.sent.sort(), ["email", "sms"]);
  assert.deepEqual(r.problems, []);
  const text = sent.find((m) => m.channel === "sms")!;
  assert.equal(text.text, p.sms.body, "exactly what the preview showed");
  assert.equal(text.text.match(/Reply STOP/g)!.length, 1, "the opt-out line is there once");
  const row = (await outbox()).find((x) => x.channel === "sms")!;
  assert.match(row.detail ?? "", /Service text, no opt-in on file/);
});

test("a booking confirmation by text is held overnight, even with no opt-in needed", { skip }, async () => {
  const { confirmationPreview, sendVisitConfirmation } = await import("../lib/crm/reminders");
  await goLive();
  const night = new Date("2027-06-02T03:00:00Z"); // 11 p.m. Toronto
  const v = await visit(await client({ smsConsent: "unknown" }));
  const p = (await confirmationPreview(db, v.id, { now: night, ready: READY }))!;
  assert.equal(p.sms.state, "ok");
  const r = await sendVisitConfirmation(db, v.id, { sms: true, email: false, stamp: p.stamp }, OWNER, { now: night, senders, ready: READY });
  assert.deepEqual(r.held, ["sms"]);
  assert.equal(sent.length, 0);
  const [row] = await outbox();
  assert.equal(row.status, "queued");
  assert.equal(row.sendAfter.toISOString(), "2027-06-02T12:00:00.000Z");
});

test("a client with no number, who replied STOP, or with no email is told apart, in words, and nothing is queued for that way", { skip }, async () => {
  const { confirmationPreview, sendVisitConfirmation } = await import("../lib/crm/reminders");
  await goLive();
  const stopped = await client({ smsConsent: "revoked" });
  const v1 = await visit(stopped);
  const p1 = (await confirmationPreview(db, v1.id, { now: NOW, ready: READY }))!;
  assert.equal(p1.sms.state, "opted_out");
  assert.equal(p1.sms.why, "This client replied STOP, so texts cannot be sent. Email or call instead.");
  assert.equal(p1.sms.body, null);
  assert.equal(p1.email.state, "ok");
  const r1 = await sendVisitConfirmation(db, v1.id, { sms: true, email: true, stamp: p1.stamp }, OWNER, { now: NOW, senders, ready: READY });
  assert.deepEqual(r1.sent, ["email"]);
  assert.deepEqual(r1.problems, ["No text sent. This client replied STOP, so texts cannot be sent. Email or call instead."]);
  assert.deepEqual((await outbox()).map((x) => x.channel), ["email"]);

  const bare = await client({ phone: null, email: null });
  const v2 = await visit(bare);
  const p2 = (await confirmationPreview(db, v2.id, { now: NOW, ready: READY }))!;
  assert.equal(p2.sms.state, "no_number");
  assert.equal(p2.email.state, "no_address");
  const r2 = await sendVisitConfirmation(db, v2.id, { sms: true, email: true, stamp: p2.stamp }, OWNER, { now: NOW, senders, ready: READY });
  assert.deepEqual(r2.sent, []);
  assert.equal(r2.problems.length, 2);
  assert.match(r2.problems[0], /no mobile number/);
  assert.match(r2.problems[1], /no email address/);
  assert.equal((await outbox({ entityId: v2.id })).length, 0);
  assert.equal((await db.crmVisit.findUniqueOrThrow({ where: { id: v2.id } })).confirmSentAt, null);
});

test("when no text provider is connected the text is refused with a plain reason, not queued to fail; the email still goes", { skip }, async () => {
  const { confirmationPreview, sendVisitConfirmation } = await import("../lib/crm/reminders");
  await goLive();
  const c = await client();
  const v = await visit(c);
  const ready = { sms: false, email: true };
  const p = (await confirmationPreview(db, v.id, { now: NOW, ready }))!;
  assert.equal(p.sms.state, "not_set_up");
  assert.match(p.sms.why ?? "", /^Texting is not set up on the website yet/);
  assert.equal(p.sms.body, null);
  assert.equal(p.email.state, "ok");
  const r = await sendVisitConfirmation(db, v.id, { sms: true, email: true, stamp: p.stamp }, OWNER, { now: NOW, senders, ready });
  assert.deepEqual(r.sent, ["email"]);
  assert.equal(r.problems.length, 1);
  assert.match(r.problems[0], /^No text sent\. Texting is not set up on the website yet/);
  const rows = await outbox();
  assert.deepEqual(rows.map((x) => [x.channel, x.status]), [["email", "sent"]]);
  assert.deepEqual(sent.map((s) => s.channel), ["email"]);

  // With neither provider connected nothing can go at all, and it says so for both.
  const v2 = await visit(await client());
  const none = { sms: false, email: false };
  const p2 = (await confirmationPreview(db, v2.id, { now: NOW, ready: none }))!;
  assert.equal(p2.email.state, "not_set_up");
  assert.match(p2.email.why ?? "", /^Email sending is not set up on the website yet/);
  const r2 = await sendVisitConfirmation(db, v2.id, { sms: true, email: true, stamp: p2.stamp }, OWNER, { now: NOW, senders, ready: none });
  assert.deepEqual([r2.sent, r2.test, r2.held], [[], [], []]);
  assert.equal(r2.problems.length, 2);
  assert.equal((await outbox({ entityId: v2.id })).length, 0);
});

test("in test mode a missing provider is pointed out but the rehearsal still works", { skip }, async () => {
  const { confirmationPreview, sendVisitConfirmation } = await import("../lib/crm/reminders");
  const c = await client();
  const v = await visit(c);
  const ready = { sms: false, email: false };
  const p = (await confirmationPreview(db, v.id, { now: NOW, ready }))!;
  assert.equal(p.sms.state, "ok");
  assert.match(p.sms.notes.join(" "), /Texting is not set up on the website yet/);
  assert.match(p.email.notes.join(" "), /Email sending is not set up on the website yet/);
  const r = await sendVisitConfirmation(db, v.id, { sms: true, email: true, stamp: p.stamp }, OWNER, { now: NOW, senders, ready });
  assert.deepEqual(r.test, ["sms", "email"]);
  assert.equal(sent.length, 0);
});

test("one confirmation per day and time: a second press is refused unless Send it again is ticked", { skip }, async () => {
  const { confirmationPreview, sendVisitConfirmation } = await import("../lib/crm/reminders");
  await goLive();
  const c = await client();
  const v = await visit(c);
  const opts = { now: NOW, senders, ready: READY };
  const p = (await confirmationPreview(db, v.id, opts))!;
  await sendVisitConfirmation(db, v.id, { sms: true, email: true, stamp: p.stamp }, OWNER, opts);
  const p2 = (await confirmationPreview(db, v.id, opts))!;
  assert.equal(p2.stamp, p.stamp, "sending does not change what would be sent");
  assert.equal(p2.sms.already && p2.email.already, true);

  const second = await sendVisitConfirmation(db, v.id, { sms: true, email: true, stamp: p2.stamp }, OWNER, opts);
  assert.deepEqual(second.sent, []);
  assert.equal(second.problems.length, 2);
  assert.match(second.problems[0], /Text already sent for this day and time/);
  assert.equal(sent.length, 2);

  const third = await sendVisitConfirmation(db, v.id, { sms: true, email: false, stamp: p2.stamp }, OWNER, { ...opts, again: true });
  assert.deepEqual(third.sent, ["sms"]);
  assert.equal(sent.length, 3);
  assert.equal((await outbox({ channel: "sms" })).length, 2);
});

test("after the visit moves to a new day, a fresh confirmation for the new day can be sent", { skip }, async () => {
  const { confirmationPreview, sendVisitConfirmation } = await import("../lib/crm/reminders");
  const { moveVisit } = await import("../lib/crm/jobs");
  await goLive();
  const c = await client();
  const v = await visit(c);
  const opts = { now: NOW, senders, ready: READY };
  const p = (await confirmationPreview(db, v.id, opts))!;
  await sendVisitConfirmation(db, v.id, { sms: true, email: false, stamp: p.stamp }, OWNER, opts);
  await moveVisit(db, OWNER, v.id, { date: "2027-06-11", crewId: null });
  assert.equal(sent.length, 1, "moving a visit sends nothing by itself");
  const moved = (await confirmationPreview(db, v.id, opts))!;
  assert.notEqual(moved.stamp, p.stamp);
  assert.equal(moved.sms.already, false);
  assert.match(moved.sms.body ?? "", /Friday, June 11/);
  await assert.rejects(() => sendVisitConfirmation(db, v.id, { sms: true, email: false, stamp: p.stamp }, OWNER, opts), /Nothing was sent/);
  const r = await sendVisitConfirmation(db, v.id, { sms: true, email: false, stamp: moved.stamp }, OWNER, opts);
  assert.deepEqual(r.sent, ["sms"]);
  assert.match(sent[1].text, /Friday, June 11/);
});

test("a text pressed in the evening is held until 8 a.m., and the page says so before the press", { skip }, async () => {
  const { confirmationPreview, sendVisitConfirmation } = await import("../lib/crm/reminders");
  await goLive();
  const c = await client();
  const v = await visit(c);
  const late = new Date("2027-06-02T01:30:00Z"); // 9:30 p.m. in Toronto
  const opts = { now: late, senders, ready: READY };
  const p = (await confirmationPreview(db, v.id, opts))!;
  assert.match(p.sms.notes.join(" "), /held and goes at 8 a\.m\./);
  assert.deepEqual(p.email.notes, []);
  const r = await sendVisitConfirmation(db, v.id, { sms: true, email: true, stamp: p.stamp }, OWNER, opts);
  assert.deepEqual(r, { sent: ["email"], test: [], held: ["sms"], problems: [] });
  assert.deepEqual(sent.map((s) => s.channel), ["email"]);
  const held = (await outbox({ channel: "sms" }))[0];
  assert.equal(held.status, "queued");
  assert.ok(held.sendAfter > late);
});

test("there is nothing to confirm for a visit with no day, a visit under way, or a closed job", { skip }, async () => {
  const { confirmationPreview, sendVisitConfirmation } = await import("../lib/crm/reminders");
  await goLive();
  const opts = { now: NOW, senders, ready: READY };
  const noDay = await visit(await client(), null);
  const p1 = (await confirmationPreview(db, noDay.id, opts))!;
  assert.match(p1.blocked ?? "", /Give the visit a day first/);
  assert.equal(p1.sms.body, null);
  await assert.rejects(() => sendVisitConfirmation(db, noDay.id, { sms: true, email: true, stamp: p1.stamp }, OWNER, opts), /Give the visit a day first/);

  const started = await visit(await client(), VISIT_DAY, { status: "in_progress" });
  const p2 = (await confirmationPreview(db, started.id, opts))!;
  assert.match(p2.blocked ?? "", /already under way or closed/);
  await assert.rejects(() => sendVisitConfirmation(db, started.id, { sms: true, email: true, stamp: p2.stamp }, OWNER, opts), /already under way or closed/);

  const closed = await visit(await client());
  await db.crmJob.update({ where: { id: closed.jobId }, data: { status: "archived" } });
  const p3 = (await confirmationPreview(db, closed.id, opts))!;
  assert.match(p3.blocked ?? "", /job is closed/);
  await assert.rejects(() => sendVisitConfirmation(db, closed.id, { sms: true, email: true, stamp: p3.stamp }, OWNER, opts), /job is closed/);
  await assert.rejects(() => sendVisitConfirmation(db, "no-such-visit", { sms: true, email: true, stamp: "x" }, OWNER, opts), /Visit not found/);

  assert.equal((await outbox()).length, 0);
  assert.equal(sent.length, 0);
});

test("while Jobs is still run from Jobber the confirmation stays a test even with messaging live", { skip }, async () => {
  const { confirmationPreview, sendVisitConfirmation } = await import("../lib/crm/reminders");
  const { setMessagingMode } = await import("../lib/crm/messaging");
  await setMessagingMode(db, "live");
  const c = await client();
  const v = await visit(c);
  const opts = { now: NOW, senders, ready: READY };
  const p = (await confirmationPreview(db, v.id, opts))!;
  assert.equal(p.live, false);
  assert.match(p.modeNote ?? "", /Jobs are still run from Jobber/);
  const r = await sendVisitConfirmation(db, v.id, { sms: true, email: true, stamp: p.stamp }, OWNER, opts);
  assert.deepEqual(r.test, ["sms", "email"]);
  assert.equal(sent.length, 0);
});
