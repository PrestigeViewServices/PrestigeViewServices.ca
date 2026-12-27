import "./fixtures/crm-on";
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import type { Senders } from "../lib/crm/messaging";

/**
 * Database tests for reminders, client replies and the inbox. They need a
 * THROWAWAY Postgres whose name ends in "_test". Everyone is made up, and the
 * senders are fakes: nothing leaves this machine.
 */

const url = process.env.TEST_DATABASE_URL ?? "";
const dbName = url ? new URL(url).pathname.replace(/^\//, "") : "";
const usable = !!url && dbName.endsWith("_test");
const skip = usable ? false : url ? "TEST_DATABASE_URL must name a database ending in _test" : "TEST_DATABASE_URL not set";

let db: PrismaClient;
const OWNER = { name: "Test Owner", kind: "owner" as const };
const sent: { channel: string; to: string; text: string; subject?: string }[] = [];
const senders: Senders = {
  email: async (to, subject, text) => { sent.push({ channel: "email", to, subject, text }); return { ok: true, id: `e${sent.length}` }; },
  sms: async (to, text) => { sent.push({ channel: "sms", to, text }); return { ok: true, id: `s${sent.length}` }; },
};
// Thursday June 10 2027. 14:00Z is 10 a.m. in Toronto.
const VISIT_DAY = "2027-06-10";
const at = (day: string, hhmmZ = "14:00") => new Date(`${day}T${hhmmZ}:00Z`);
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
  await db.$executeRawUnsafe('TRUNCATE "Customer", "CrmSmsOptOut", "Crew", "CrmSetting", "CrmOutbox", "CrmThread", "CrmTemplate", "CrmReminderRule", "AdminNotification", "ActivityLog" RESTART IDENTITY CASCADE');
});
after(async () => {
  await db?.$disconnect();
});

async function goLive() {
  const { setMessagingMode } = await import("../lib/crm/messaging");
  const { setModuleSource } = await import("../lib/crm/settings");
  await setMessagingMode(db, "live");
  await setModuleSource(db, "jobs", "crm");
  await setModuleSource(db, "inbox", "crm");
}

async function turnOn(...names: ("visit_reminder" | "on_my_way" | "visit_complete" | "review_request")[]) {
  const { setAutomation } = await import("../lib/crm/reminders");
  for (const a of names) await setAutomation(db, a, true, "test");
}

async function client(extra: Record<string, unknown> = {}) {
  n++;
  const phone = `613-555-01${String(n).padStart(2, "0")}`;
  const c = await db.customer.create({
    data: {
      firstName: "Jordan", lastName: `Sample${n}`, phone, email: `jordan${n}@example.com`, status: "active", smsConsent: "granted",
      contactMethods: { create: { kind: "phone", value: phone, normalized: `+1613555${`01${String(n).padStart(2, "0")}`}` } },
      properties: { create: { streetAddress: `${100 + n} Example Maple Dr`, city: "Petawawa" } },
      ...extra,
    },
    include: { properties: true },
  });
  return { ...c, e164: `+1613555${`01${String(n).padStart(2, "0")}`}` };
}

async function visit(c: Awaited<ReturnType<typeof client>>, date = VISIT_DAY, extra: Record<string, unknown> = {}) {
  const { createJob } = await import("../lib/crm/jobs");
  const jobId = await createJob(db, OWNER, { customerId: c.id });
  await db.crmJob.update({ where: { id: jobId }, data: { division: "lawn", title: "Weekly lawn mowing" } });
  return db.crmVisit.create({ data: { jobId, customerId: c.id, propertyId: c.properties[0].id, date, windowStart: "08:00", windowEnd: "12:00", title: "Weekly lawn mowing", status: "scheduled", ...extra } });
}

const outbox = (where: Record<string, unknown> = {}) => db.crmOutbox.findMany({ where, orderBy: { createdAt: "asc" } });

test("reminders are off until an owner switches them on", { skip }, async () => {
  const { runVisitReminders } = await import("../lib/crm/reminders");
  await visit(await client());
  const r = await runVisitReminders(db, at("2027-06-08"));
  assert.deepEqual(r, { on: false, checked: 0, queued: 0 });
  assert.equal((await outbox()).length, 0);
});

test("first reminder two mornings before, second the morning before, each exactly once", { skip }, async () => {
  const { runVisitReminders } = await import("../lib/crm/reminders");
  const { deliverDue } = await import("../lib/crm/messaging");
  await goLive();
  await turnOn("visit_reminder");
  const c = await client();
  const v = await visit(c);

  assert.equal((await runVisitReminders(db, at("2027-06-07"))).queued, 0);
  assert.equal((await runVisitReminders(db, at("2027-06-08"))).queued, 2); // text and email
  assert.equal((await runVisitReminders(db, at("2027-06-08", "18:00"))).queued, 0); // a second run the same day
  await deliverDue(db, { now: at("2027-06-08"), senders });
  assert.equal(sent.length, 2);
  const text = sent.find((s) => s.channel === "sms")!;
  assert.equal(text.to, c.e164);
  assert.match(text.text, /^Prestige View Services: Hi Jordan, a reminder that your Weekly lawn mowing is booked for Thursday, June 10, arriving 8 a\.m\. to 12 p\.m\. Reply C to confirm or R to ask for a new time\. Reply STOP to opt out\.$/);
  const email = sent.find((s) => s.channel === "email")!;
  assert.equal(email.subject, "Reminder: Weekly lawn mowing on Thursday, June 10");
  assert.match(email.text, /at \d+ Example Maple Dr, Petawawa/);

  assert.equal((await runVisitReminders(db, at("2027-06-09"))).queued, 2);
  assert.equal((await runVisitReminders(db, at("2027-06-10"))).queued, 0); // already started
  const kinds = (await outbox({ entityId: v.id })).map((o) => `${o.kind}:${o.channel}`).sort();
  assert.deepEqual(kinds, ["visit_reminder_first:email", "visit_reminder_first:sms", "visit_reminder_second:email", "visit_reminder_second:sms"]);
});

test("a reminder is a service text: no opt-in needed, never after STOP; a client who prefers texts gets only the text", { skip }, async () => {
  const { runVisitReminders } = await import("../lib/crm/reminders");
  const { deliverDue } = await import("../lib/crm/messaging");
  await goLive();
  await turnOn("visit_reminder");
  const unknown = await client({ smsConsent: "unknown" });
  const stopped = await client({ smsConsent: "revoked" });
  const prefersText = await client({ contactPref: "sms" });
  const a = await visit(unknown);
  const s = await visit(stopped);
  const b = await visit(prefersText);
  await runVisitReminders(db, at("2027-06-08"));
  assert.deepEqual((await outbox({ entityId: a.id })).map((o) => o.channel).sort(), ["email", "sms"]);
  assert.deepEqual((await outbox({ entityId: s.id })).map((o) => o.channel), ["email"]);
  assert.deepEqual((await outbox({ entityId: b.id })).map((o) => o.channel), ["sms"]);

  await deliverDue(db, { now: at("2027-06-08"), senders });
  const text = sent.find((m) => m.channel === "sms" && m.to === unknown.e164);
  assert.ok(text, "the client with no opt-in on file gets the reminder text");
  assert.match(text!.text, /^Prestige View Services: .* Reply STOP to opt out\.$/);
  assert.equal(text!.text.match(/Reply STOP/g)!.length, 1, "the opt-out line is there once");
  const row = (await outbox({ entityId: a.id, channel: "sms" }))[0];
  assert.equal(row.status, "sent");
  assert.match(row.detail ?? "", /Service text, no opt-in on file/);
  const granted = (await outbox({ entityId: b.id, channel: "sms" }))[0];
  assert.match(granted.detail ?? "", /Client agreed to texts/);
});

test("a review request is promotional: no text without a recorded yes, email instead", { skip }, async () => {
  const { onVisitCompleted } = await import("../lib/crm/reminders");
  const { setSetting } = await import("../lib/crm/settings");
  await turnOn("review_request");
  await setSetting(db, "reviews.settings", { url: "https://example.com/review", delayHours: 2 });
  const c = await client({ smsConsent: "unknown", contactPref: "sms" });
  const v = await visit(c);
  const now = at("2027-06-10", "15:00");
  await db.crmVisit.update({ where: { id: v.id }, data: { status: "completed", completedAt: now } });
  await onVisitCompleted(db, v.id, now, senders);
  assert.deepEqual((await outbox({ kind: "visit_review" })).map((o) => o.channel), ["email"]);
});

test("a promotional text already queued is skipped when the client never agreed", { skip }, async () => {
  const { queueMessage, deliverDue } = await import("../lib/crm/messaging");
  await goLive();
  const c = await client({ smsConsent: "unknown" });
  const q = await queueMessage(db, { channel: "sms", to: c.phone!, body: "How did we do?", kind: "visit_review", dedupeKey: `t:review:${c.id}`, customerId: c.id });
  const r = await deliverDue(db, { now: at("2027-06-08"), senders, onlyIds: [q.id] });
  assert.equal(r.skipped, 1);
  assert.equal(sent.length, 0);
  assert.match((await db.crmOutbox.findUniqueOrThrow({ where: { id: q.id } })).detail ?? "", /promotional text/);
});

test("a service type's own schedule and wording are used", { skip }, async () => {
  const { runVisitReminders } = await import("../lib/crm/reminders");
  await turnOn("visit_reminder");
  await db.crmReminderRule.create({ data: { division: "lawn", firstHours: null, secondHours: 24, sms: true, email: false } });
  await db.crmTemplate.create({ data: { kind: "visit_reminder_second", channel: "sms", division: "lawn", body: "Mowing tomorrow, {{name}}. Reply C or R." } });
  const v = await visit(await client());
  assert.equal((await runVisitReminders(db, at("2027-06-08"))).queued, 0); // first reminder is off for lawn
  assert.equal((await runVisitReminders(db, at("2027-06-09"))).queued, 1);
  const [row] = await outbox({ entityId: v.id });
  assert.equal(row.channel, "sms");
  assert.equal(row.body, "Prestige View Services: Mowing tomorrow, Jordan. Reply C or R. Reply STOP to opt out.");
});

test("in test mode the client receives nothing", { skip }, async () => {
  const { runVisitReminders } = await import("../lib/crm/reminders");
  const { deliverDue } = await import("../lib/crm/messaging");
  await turnOn("visit_reminder");
  await visit(await client());
  await runVisitReminders(db, at("2027-06-08"));
  await deliverDue(db, { now: at("2027-06-08"), senders });
  assert.equal(sent.length, 0);
  assert.deepEqual([...new Set((await outbox()).map((o) => o.status))], ["test"]);
});

test("C confirms the reminded visit and thanks the client once, even if Twilio repeats itself", { skip }, async () => {
  const { runVisitReminders } = await import("../lib/crm/reminders");
  const { deliverDue } = await import("../lib/crm/messaging");
  const { handleInboundSms } = await import("../lib/crm/inbox");
  await goLive();
  await turnOn("visit_reminder");
  const c = await client();
  const later = await visit(c, "2027-06-17");
  const v = await visit(c);
  await runVisitReminders(db, at("2027-06-08"));
  await deliverDue(db, { now: at("2027-06-08"), senders });
  sent.length = 0;

  const r = await handleInboundSms(db, { from: c.e164, body: "C", sid: "SM-confirm-1" }, { now: at("2027-06-08", "15:00"), senders });
  assert.equal(r.intent, "confirm");
  assert.equal(r.visitId, v.id);
  assert.equal((await db.crmVisit.findUniqueOrThrow({ where: { id: v.id } })).clientReply, "confirmed");
  assert.equal((await db.crmVisit.findUniqueOrThrow({ where: { id: later.id } })).clientReply, null);
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /Thanks Jordan, you are confirmed for Thursday, June 10/);
  const thread = await db.crmThread.findUniqueOrThrow({ where: { customerId: c.id }, include: { messages: true } });
  assert.equal(thread.unread, false);
  assert.equal(thread.flag, null);

  const again = await handleInboundSms(db, { from: c.e164, body: "C", sid: "SM-confirm-1" }, { now: at("2027-06-08", "15:01"), senders });
  assert.equal(again.duplicate, true);
  assert.equal(sent.length, 1);
  assert.equal((await db.crmMessage.count({ where: { threadId: thread.id, direction: "in" } })), 1);
});

test("R flags the visit and the conversation, and tells the office", { skip }, async () => {
  const { runVisitReminders } = await import("../lib/crm/reminders");
  const { deliverDue } = await import("../lib/crm/messaging");
  const { handleInboundSms, inboxCounts } = await import("../lib/crm/inbox");
  await goLive();
  await turnOn("visit_reminder");
  const c = await client();
  const v = await visit(c);
  await runVisitReminders(db, at("2027-06-08"));
  await deliverDue(db, { now: at("2027-06-08"), senders });
  sent.length = 0;

  await handleInboundSms(db, { from: c.e164, body: "r", sid: "SM-r-1" }, { now: at("2027-06-08", "15:00"), senders });
  assert.equal((await db.crmVisit.findUniqueOrThrow({ where: { id: v.id } })).clientReply, "reschedule");
  const thread = await db.crmThread.findUniqueOrThrow({ where: { customerId: c.id } });
  assert.equal(thread.flag, "reschedule");
  assert.equal(thread.unread, true);
  assert.deepEqual(await inboxCounts(db), { open: 1, unread: 1, reschedule: 1 });
  assert.match(sent[0].text, /We got your request for a new time/);
  const bell = await db.adminNotification.findFirstOrThrow();
  assert.match(bell.title, /Jordan asked to reschedule/);
  assert.equal(bell.href, `/admin/crm/inbox/${thread.id}`);
});

test("moving a visit clears the client's answer, stops waiting reminders, and the new day gets its own", { skip }, async () => {
  const { runVisitReminders } = await import("../lib/crm/reminders");
  const { moveVisit } = await import("../lib/crm/jobs");
  await turnOn("visit_reminder");
  const c = await client();
  const v = await visit(c, VISIT_DAY, { clientReply: "reschedule", clientReplyAt: new Date() });
  const thread = await db.crmThread.create({ data: { customerId: c.id, flag: "reschedule" } });
  await runVisitReminders(db, at("2027-06-08"));
  assert.equal((await outbox({ status: "queued" })).length, 2);

  await moveVisit(db, OWNER, v.id, { date: "2027-06-15", crewId: null });
  assert.equal((await db.crmVisit.findUniqueOrThrow({ where: { id: v.id } })).clientReply, null);
  assert.equal((await db.crmThread.findUniqueOrThrow({ where: { id: thread.id } })).flag, null, "the conversation is no longer flagged");
  const old = await outbox({ entityId: v.id });
  assert.deepEqual([...new Set(old.map((o) => o.status))], ["skipped"]);
  assert.match(old[0].detail ?? "", /moved to another day/);

  assert.equal((await runVisitReminders(db, at("2027-06-13"))).queued, 2);
  assert.equal((await outbox({ status: "queued" })).every((o) => o.dedupeKey.includes("2027-06-15")), true);
});

test("STOP ends texts at once, START allows them again, and a sentence with 'stop' in it is just a message", { skip }, async () => {
  const { handleInboundSms, sendReply, threadForCustomer } = await import("../lib/crm/inbox");
  await goLive();
  const c = await client();

  const chat = await handleInboundSms(db, { from: c.e164, body: "Can you stop by Tuesday instead?", sid: "SM-1" }, { senders });
  assert.equal(chat.intent, "message");
  assert.equal((await db.customer.findUniqueOrThrow({ where: { id: c.id } })).smsConsent, "granted");
  assert.equal((await db.crmThread.findUniqueOrThrow({ where: { customerId: c.id } })).unread, true);

  await handleInboundSms(db, { from: c.e164, body: "STOP", sid: "SM-2" }, { senders });
  const stopped = await db.customer.findUniqueOrThrow({ where: { id: c.id } });
  assert.equal(stopped.smsConsent, "revoked");
  assert.equal(stopped.smsConsentSource, "Replied STOP by text");
  assert.equal(sent.length, 0); // no reply is ever sent to a STOP
  const threadId = await threadForCustomer(db, c.id);
  await assert.rejects(() => sendReply(db, OWNER, { threadId, channel: "sms", body: "Are you sure?" }, { senders }), /replied STOP/);
  assert.equal(sent.length, 0);

  await handleInboundSms(db, { from: c.e164, body: "Start", sid: "SM-3" }, { senders });
  assert.equal((await db.customer.findUniqueOrThrow({ where: { id: c.id } })).smsConsent, "granted");
  const log = await db.activityLog.findMany({ where: { entityId: c.id }, orderBy: { createdAt: "asc" } });
  assert.deepEqual(log.map((l) => l.action), ["sms_opt_out", "sms_opt_in"]);
});

test("a text already queued is not sent after the client replies STOP", { skip }, async () => {
  const { runVisitReminders } = await import("../lib/crm/reminders");
  const { deliverDue } = await import("../lib/crm/messaging");
  const { handleInboundSms } = await import("../lib/crm/inbox");
  await goLive();
  await turnOn("visit_reminder");
  const c = await client({ contactPref: "sms" });
  await visit(c);
  await runVisitReminders(db, at("2027-06-08"));
  await handleInboundSms(db, { from: c.e164, body: "stop", sid: "SM-stop" }, { senders });
  await deliverDue(db, { now: at("2027-06-08"), senders });
  assert.equal(sent.length, 0);
  const [row] = await outbox();
  assert.equal(row.status, "skipped");
});

test("a text from an unknown number opens a conversation that can be linked to a client", { skip }, async () => {
  const { handleInboundSms, linkThread } = await import("../lib/crm/inbox");
  const r = await handleInboundSms(db, { from: "+16135550999", body: "Do you do eavestroughs?", sid: "SM-new" }, { senders });
  assert.equal(r.customerId, null);
  const t = await db.crmThread.findUniqueOrThrow({ where: { id: r.threadId! } });
  assert.equal(t.phone, "+16135550999");
  assert.equal(t.unread, true);
  const c = await client();
  const target = await linkThread(db, OWNER, t.id, c.id);
  const linked = await db.crmThread.findUniqueOrThrow({ where: { id: target }, include: { messages: true } });
  assert.equal(linked.customerId, c.id);
  assert.equal(linked.messages.length, 1);
});

test("a STOP from a number on no client's file is kept by number and never texted", { skip }, async () => {
  const { handleInboundSms } = await import("../lib/crm/inbox");
  const { deliverDue, queueMessage } = await import("../lib/crm/messaging");
  const { numberOptedOut } = await import("../lib/crm/opt-out");
  await goLive();
  const r = await handleInboundSms(db, { from: "+16135550191", body: "STOP", sid: "SM-unknown-stop" }, { senders });
  assert.equal(r.customerId, null);
  assert.equal(await numberOptedOut(db, "613-555-0191"), true);
  assert.equal(sent.length, 0);

  // A client whose number replied STOP before it was on file (written straight to the table, as an old import would).
  const c = await client({ smsConsent: "unknown", phone: "613-555-0191" });
  const q = await queueMessage(db, { channel: "sms", to: "613-555-0191", kind: "inbox_reply", customerId: c.id, body: "Hi Jordan.", dedupeKey: "t:stop-number:1" });
  // And one not linked to any client at all.
  const u = await queueMessage(db, { channel: "sms", to: "+16135550191", kind: "visit_booked", body: "Booked.", dedupeKey: "t:stop-number:2" });
  await deliverDue(db, { now: at("2027-06-08"), senders });
  assert.equal(sent.length, 0);
  for (const id of [q.id, u.id]) {
    const row = await db.crmOutbox.findUniqueOrThrow({ where: { id } });
    assert.equal(row.status, "skipped");
    assert.equal(row.detail, "Not sent: This phone number replied STOP, so texts cannot be sent to it. Email or call instead.");
  }

  // START from that number clears it.
  await handleInboundSms(db, { from: "+16135550191", body: "start", sid: "SM-unknown-start" }, { senders });
  assert.equal(await numberOptedOut(db, "+16135550191"), false);
});

test("linking a conversation that said STOP turns the client's texts off", { skip }, async () => {
  const { handleInboundSms, linkThread, sendReply } = await import("../lib/crm/inbox");
  await goLive();
  const r = await handleInboundSms(db, { from: "+16135550192", body: "Stop.", sid: "SM-link-stop" }, { senders });
  const c = await client({ smsConsent: "unknown" });
  const target = await linkThread(db, OWNER, r.threadId!, c.id);
  const after = await db.customer.findUniqueOrThrow({ where: { id: c.id } });
  assert.equal(after.smsConsent, "revoked");
  assert.equal(after.smsConsentSource, "This number replied STOP by text");
  await assert.rejects(() => sendReply(db, OWNER, { threadId: target, channel: "sms", body: "Hello?" }, { senders, now: at("2027-06-08") }), /replied STOP/);
  assert.equal(sent.length, 0);
});

test("a new or edited client whose number replied STOP is marked do-not-text", { skip }, async () => {
  const { handleInboundSms } = await import("../lib/crm/inbox");
  const { createClient, updateClient, addContactMethod } = await import("../lib/crm/clients");
  await handleInboundSms(db, { from: "+16135550193", body: "UNSUBSCRIBE", sid: "SM-new-stop" }, { senders });
  await handleInboundSms(db, { from: "+16135550194", body: "end", sid: "SM-edit-stop" }, { senders });
  await handleInboundSms(db, { from: "+16135550195", body: "quit", sid: "SM-extra-stop" }, { senders });
  const base = {
    kind: "residential" as const, firstName: "Riley", lastName: "Sample", companyName: "", email: "riley@example.com", phone: "613-555-0193",
    status: "active" as const, tags: "", leadSource: "", contactPref: "" as const, emailMarketingOk: true,
    billingStreet: "", billingStreet2: "", billingCity: "", billingRegion: "", billingPostalCode: "", notes: "",
  };
  const created = await createClient(db, OWNER, base);
  assert.equal((await db.customer.findUniqueOrThrow({ where: { id: created } })).smsConsent, "revoked");

  const other = await createClient(db, OWNER, { ...base, email: "riley2@example.com", phone: "613-555-0196" });
  assert.equal((await db.customer.findUniqueOrThrow({ where: { id: other } })).smsConsent, "unknown");
  await updateClient(db, OWNER, other, { ...base, email: "riley2@example.com", phone: "613-555-0194" }, { lockJobber: false });
  assert.equal((await db.customer.findUniqueOrThrow({ where: { id: other } })).smsConsent, "revoked");

  const third = await createClient(db, OWNER, { ...base, email: "riley3@example.com", phone: "613-555-0197" });
  await addContactMethod(db, OWNER, third, { kind: "phone", value: "613-555-0195", label: "Cell" });
  assert.equal((await db.customer.findUniqueOrThrow({ where: { id: third } })).smsConsent, "revoked");
});

test("staff cannot undo a STOP by choosing 'not asked'; a yes needs a note and clears the number", { skip }, async () => {
  const { handleInboundSms } = await import("../lib/crm/inbox");
  const { setSmsConsent, CONSENT_UNDO_REFUSED, CONSENT_NOTE_NEEDED } = await import("../lib/crm/clients");
  const { numberOptedOut } = await import("../lib/crm/opt-out");
  const { deliverDue, queueMessage } = await import("../lib/crm/messaging");
  await goLive();
  const c = await client({ smsConsent: "unknown" });
  await handleInboundSms(db, { from: c.e164, body: "STOP", sid: "SM-undo" }, { senders });
  assert.equal((await db.customer.findUniqueOrThrow({ where: { id: c.id } })).smsConsent, "revoked");

  await assert.rejects(() => setSmsConsent(db, OWNER, c.id, "unknown", ""), (e: Error) => e.message === CONSENT_UNDO_REFUSED);
  await assert.rejects(() => setSmsConsent(db, OWNER, c.id, "unknown", "They called and said it was fine"), (e: Error) => e.message === CONSENT_UNDO_REFUSED);
  await assert.rejects(() => setSmsConsent(db, OWNER, c.id, "granted", "  "), (e: Error) => e.message === CONSENT_NOTE_NEEDED);
  assert.equal((await db.customer.findUniqueOrThrow({ where: { id: c.id } })).smsConsent, "revoked");
  assert.equal(await numberOptedOut(db, c.e164), true);

  await setSmsConsent(db, OWNER, c.id, "granted", "Verbal, at the door, 2027-06-07");
  const after = await db.customer.findUniqueOrThrow({ where: { id: c.id } });
  assert.equal(after.smsConsent, "granted");
  assert.equal(after.smsConsentSource, "Verbal, at the door, 2027-06-07");
  assert.equal(await numberOptedOut(db, c.e164), false);
  const q = await queueMessage(db, { channel: "sms", to: c.phone!, kind: "inbox_reply", customerId: c.id, body: "Thanks!", dedupeKey: "t:undo:1" });
  await deliverDue(db, { onlyIds: [q.id], now: at("2027-06-08"), senders });
  assert.equal(sent.length, 1);

  // A client who was never opted out can still be moved to "not asked".
  const d = await client();
  await setSmsConsent(db, OWNER, d.id, "unknown", "");
  assert.equal((await db.customer.findUniqueOrThrow({ where: { id: d.id } })).smsConsent, "unknown");
});

test("a staff yes clears the client's own numbers, never a contact's own STOP, and an edit does not undo it", { skip }, async () => {
  const { handleInboundSms } = await import("../lib/crm/inbox");
  const { setSmsConsent, updateClient } = await import("../lib/crm/clients");
  const { numberOptedOut } = await import("../lib/crm/opt-out");
  const { deliverDue, queueMessage } = await import("../lib/crm/messaging");
  await goLive();
  const c = await client({ smsConsent: "unknown" });
  // A tenant on the file with their own number, and a second number on the client itself.
  await db.crmContact.create({
    data: { customerId: c.id, firstName: "Tenant", role: "Tenant", methods: { create: { customerId: c.id, kind: "phone", value: "613-555-0181", normalized: "+16135550181" } } },
  });
  await db.crmContactMethod.create({ data: { customerId: c.id, kind: "phone", value: "613-555-0182", normalized: "+16135550182", label: "work" } });
  await handleInboundSms(db, { from: "+16135550181", body: "STOP", sid: "SM-tenant-stop" }, { senders });
  await handleInboundSms(db, { from: "+16135550182", body: "STOP", sid: "SM-work-stop" }, { senders });
  await handleInboundSms(db, { from: c.e164, body: "STOP", sid: "SM-main-stop" }, { senders });
  assert.equal((await db.customer.findUniqueOrThrow({ where: { id: c.id } })).smsConsent, "revoked");

  await setSmsConsent(db, OWNER, c.id, "granted", "Verbal, at the door, 2027-06-07");
  assert.equal(await numberOptedOut(db, c.e164), false);
  assert.equal(await numberOptedOut(db, "+16135550182"), false, "the client's own second number is cleared");
  assert.equal(await numberOptedOut(db, "+16135550181"), true, "the tenant's own STOP stays");

  // Editing the client later does not undo the staff yes...
  const base = {
    kind: "residential" as const, firstName: "Jordan", lastName: "Renamed", companyName: "", email: c.email!, phone: c.phone!,
    status: "active" as const, tags: "", leadSource: "", contactPref: "" as const, emailMarketingOk: true,
    billingStreet: "", billingStreet2: "", billingCity: "", billingRegion: "", billingPostalCode: "", notes: "",
  };
  await updateClient(db, OWNER, c.id, base, { lockJobber: false });
  assert.equal((await db.customer.findUniqueOrThrow({ where: { id: c.id } })).smsConsent, "granted");

  // ...and the tenant's number is still never texted.
  const main = await queueMessage(db, { channel: "sms", to: c.phone!, kind: "inbox_reply", customerId: c.id, body: "Thanks!", dedupeKey: "t:contact:main" });
  const tenant = await queueMessage(db, { channel: "sms", to: "613-555-0181", kind: "inbox_reply", customerId: c.id, body: "Hello", dedupeKey: "t:contact:tenant" });
  await deliverDue(db, { onlyIds: [main.id, tenant.id], now: at("2027-06-08"), senders });
  assert.deepEqual(sent.map((s) => s.to), [c.e164]);
  assert.equal((await db.crmOutbox.findUniqueOrThrow({ where: { id: tenant.id } })).status, "skipped");
});

test("a yes that does not come from staff never clears a STOP", { skip }, async () => {
  const { setSmsConsent } = await import("../lib/crm/clients");
  const { numberOptedOut, recordNumberChoice } = await import("../lib/crm/opt-out");
  const c = await client({ smsConsent: "unknown" });
  await recordNumberChoice(db, c.e164, true, "Replied STOP by text");
  for (const actor of [{ name: "Website form", kind: "client" as const }, { name: "Crew", kind: "crew" as const }, { name: "System", kind: "system" as const }]) {
    await db.customer.update({ where: { id: c.id }, data: { smsConsent: "unknown", smsConsentSource: null } });
    await setSmsConsent(db, actor, c.id, "granted", `Said yes (${actor.kind})`);
    assert.equal(await numberOptedOut(db, c.e164), true, `${actor.kind} must not clear a STOP`);
  }
});

test("the outbox checks the exact number it sends to against the STOP list", { skip }, async () => {
  const { deliverDue, queueMessage } = await import("../lib/crm/messaging");
  const { recordNumberChoice } = await import("../lib/crm/opt-out");
  await goLive();
  // An exchange starting with 1 is not a valid North American number, so the CRM's normaliser cannot read it,
  // but the sender would still send to "+12131550123". A STOP from that exact sender id must block it.
  const c = await client({ smsConsent: "granted", phone: "(213) 155-0123" });
  await recordNumberChoice(db, "+12131550123", true, "Replied STOP by text");
  const q = await queueMessage(db, { channel: "sms", to: "(213) 155-0123", kind: "inbox_reply", customerId: c.id, body: "Hi.", dedupeKey: "t:exact:1" });
  await deliverDue(db, { onlyIds: [q.id], now: at("2027-06-08"), senders });
  assert.equal(sent.length, 0);
  assert.equal((await db.crmOutbox.findUniqueOrThrow({ where: { id: q.id } })).status, "skipped");
});

test("visit messages to a number that replied STOP go by email instead", { skip }, async () => {
  const { onVisitCompleted, runVisitReminders, confirmationPreview } = await import("../lib/crm/reminders");
  const { recordNumberChoice } = await import("../lib/crm/opt-out");
  await goLive();
  await turnOn("visit_reminder", "visit_complete");
  // Their number replied STOP from a thread never linked to them, so the client record still says "granted".
  const c = await client({ contactPref: "sms" });
  await recordNumberChoice(db, c.e164, true, "Replied STOP by text");
  const v = await visit(c);
  await runVisitReminders(db, at("2027-06-08"));
  const reminders = await outbox();
  assert.ok(reminders.length >= 1);
  assert.ok(reminders.every((r) => r.channel === "email"), "the reminder falls back to email");

  await db.crmVisit.update({ where: { id: v.id }, data: { status: "completed", completedAt: at(VISIT_DAY, "16:00") } });
  await onVisitCompleted(db, v.id, at(VISIT_DAY, "16:00"), senders);
  assert.deepEqual(sent.map((s) => s.channel), ["email"]);

  const v2 = await visit(c, "2027-06-17");
  const preview = await confirmationPreview(db, v2.id, { now: at("2027-06-08"), ready: { sms: true, email: true } });
  assert.equal(preview?.sms.state, "opted_out");
  assert.match(preview?.sms.why ?? "", /phone number replied STOP/);
  assert.equal(preview?.email.state, "ok");
});

test("a reply from the inbox goes through the outbox; a note never does", { skip }, async () => {
  const { sendReply, threadForCustomer } = await import("../lib/crm/inbox");
  const c = await client();
  const threadId = await threadForCustomer(db, c.id);

  const note = await sendReply(db, OWNER, { threadId, channel: "note", body: "Prefers mornings." }, { senders });
  assert.match(note.note, /never see notes/);
  assert.equal((await outbox()).length, 0);

  // Test mode first: saved, shown, not delivered to the client.
  const test1 = await sendReply(db, OWNER, { threadId, channel: "sms", body: "We can do Tuesday at 9." }, { senders, now: at("2027-06-08") });
  assert.match(test1.note, /Test mode: the client did not receive this/);
  assert.equal(sent.length, 0);

  await goLive();
  const live = await sendReply(db, OWNER, { threadId, channel: "email", subject: "Your visit", body: "We can do Tuesday at 9." }, { senders, now: at("2027-06-08") });
  assert.equal(live.note, "Sent.");
  assert.deepEqual(sent.map((s) => [s.channel, s.to, s.subject]), [["email", c.email, "Your visit"]]);
  const msg = await db.crmMessage.findUniqueOrThrow({ where: { id: live.messageId } });
  assert.ok(msg.outboxId);
  assert.equal(msg.authorName, "Test Owner");
});

test("a staff reply by text goes to a client with no opt-in on file; STOP still blocks it", { skip }, async () => {
  const { sendReply, threadForCustomer } = await import("../lib/crm/inbox");
  await goLive();
  const c = await client({ smsConsent: "unknown" });
  const threadId = await threadForCustomer(db, c.id);
  const r = await sendReply(db, OWNER, { threadId, channel: "sms", body: "We can do Tuesday at 9." }, { senders, now: at("2027-06-08") });
  assert.equal(r.note, "Sent.");
  assert.deepEqual(sent.map((s) => [s.channel, s.to]), [["sms", c.e164]]);
  assert.match(sent[0].text, /^Prestige View Services: We can do Tuesday at 9\. Reply STOP to opt out\.$/);

  await db.customer.update({ where: { id: c.id }, data: { smsConsent: "revoked" } });
  await assert.rejects(() => sendReply(db, OWNER, { threadId, channel: "sms", body: "Hello?" }, { senders, now: at("2027-06-08") }), /replied STOP, so texts cannot be sent\. Email or call instead\./);
  assert.equal(sent.length, 1);
});

test("a text reply at night waits for 8 a.m.", { skip }, async () => {
  const { sendReply, threadForCustomer } = await import("../lib/crm/inbox");
  await goLive();
  const c = await client({ smsConsent: "unknown" }); // a service text with no opt-in on file still keeps quiet hours
  const threadId = await threadForCustomer(db, c.id);
  const r = await sendReply(db, OWNER, { threadId, channel: "sms", body: "See you tomorrow." }, { senders, now: at("2027-06-09", "02:30") }); // 10:30 p.m. Toronto
  assert.match(r.note, /Held until 8 a\.m\./);
  assert.equal(sent.length, 0);
  const [row] = await outbox();
  assert.equal(row.status, "queued");
  assert.equal(row.sendAfter.toISOString(), "2027-06-09T12:00:00.000Z");
});

test("on my way, job complete and review request each go once, and only when switched on", { skip }, async () => {
  const { onVisitOnMyWay, onVisitCompleted } = await import("../lib/crm/reminders");
  const { setSetting } = await import("../lib/crm/settings");
  await goLive();
  const c = await client({ contactPref: "sms" });
  const v = await visit(c);
  const now = at("2027-06-10", "13:00");

  // A daytime clock (9 a.m. in Toronto), so the text is not held for quiet hours whatever time the suite runs.
  await onVisitOnMyWay(db, v.id, senders, now);
  assert.equal(sent.length, 0); // off

  await turnOn("on_my_way", "visit_complete", "review_request");
  await setSetting(db, "reviews.settings", { url: "https://example.com/review", delayHours: 2 });
  await onVisitOnMyWay(db, v.id, senders, now);
  await onVisitOnMyWay(db, v.id, senders, now);
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /our crew is on the way to \d+ Example Maple Dr, Petawawa/);

  await db.crmVisit.update({ where: { id: v.id }, data: { status: "completed", completedAt: now } });
  await onVisitCompleted(db, v.id, now, senders);
  await onVisitCompleted(db, v.id, now, senders);
  assert.equal(sent.length, 2);
  assert.match(sent[1].text, /is done\. Photos: https?:\/\/\S+\/v\/c[a-z0-9]+-[A-Za-z0-9_-]{22}/);
  const review = await outbox({ kind: "visit_review" });
  assert.equal(review.length, 1);
  assert.equal(review[0].status, "queued");
  assert.equal(review[0].sendAfter.toISOString(), "2027-06-10T15:00:00.000Z");
  assert.match(review[0].body, /https:\/\/example\.com\/review/);

  // A second visit a week later: completion message yes, a second review request no.
  const v2 = await visit(c, "2027-06-17");
  const later = at("2027-06-17", "13:00");
  await db.crmVisit.update({ where: { id: v2.id }, data: { status: "completed", completedAt: later } });
  await onVisitCompleted(db, v2.id, later, senders);
  assert.equal((await outbox({ kind: "visit_review" })).length, 1);
  assert.equal((await outbox({ kind: "visit_complete" })).length, 2);
});

test("the private visit link opens only with the right token", { skip }, async () => {
  const { visitPath, parseSlug, checkVisitToken } = await import("../lib/crm/links");
  const v = await visit(await client());
  const slug = visitPath(v.id, 0)!.replace("/v/", "");
  const p = parseSlug(slug)!;
  assert.equal(checkVisitToken(p.id, 0, p.token), true);
  assert.equal(checkVisitToken(p.id, 1, p.token), false); // links cancelled
  assert.equal(checkVisitToken(p.id, 0, p.token.slice(0, 21) + (p.token.endsWith("A") ? "B" : "A")), false);
});
