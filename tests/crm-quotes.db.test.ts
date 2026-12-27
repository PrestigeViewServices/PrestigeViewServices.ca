import "./fixtures/crm-on";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";

/**
 * Database tests for requests, quotes and the message outbox. They need a
 * THROWAWAY Postgres whose name ends in "_test" (see crm-import.db.test.ts).
 * Every person here is made up.
 */

const url = process.env.TEST_DATABASE_URL ?? "";
const dbName = url ? new URL(url).pathname.replace(/^\//, "") : "";
const usable = !!url && dbName.endsWith("_test");
const skip = usable ? false : url ? "TEST_DATABASE_URL must name a database ending in _test" : "TEST_DATABASE_URL not set";

process.env.CRM_LINK_SECRET = "unit-test-link-secret-0123456789";
delete process.env.OWNER_NOTIFY_EMAIL;
delete process.env.OWNER_NOTIFY_PHONE;

let db: PrismaClient;
const OWNER = { name: "Test Owner", kind: "owner" as const };
const SIG = `data:image/png;base64,${"A".repeat(900)}`;
// Noon in Toronto, on a date well after any test run. Messages are queued with the real clock as their earliest send
// time, so a fixed "now" in the past would find nothing due (the earlier date here stopped working the moment it passed).
const MIDDAY = new Date("2031-06-04T16:00:00Z");
const NIGHT = new Date("2026-12-05T03:00:00Z"); // 10 p.m. in Toronto

type Sent = { channel: string; to: string; subject?: string; text: string };
function recorder() {
  const sent: Sent[] = [];
  return {
    sent,
    senders: {
      email: async (to: string, subject: string, text: string) => (sent.push({ channel: "email", to, subject, text }), { ok: true, id: `e${sent.length}` }),
      sms: async (to: string, text: string) => (sent.push({ channel: "sms", to, text }), { ok: true, id: `s${sent.length}` }),
    },
  };
}

before(async () => {
  if (!usable) return;
  process.env.DATABASE_URL = url;
  db = new PrismaClient({ datasources: { db: { url } } });
  await db.$executeRawUnsafe('TRUNCATE "Customer", "CrmSmsOptOut", "CrmCatalogItem", "CrmOutbox", "CrmSetting", "JobberRecord", "ActivityLog" RESTART IDENTITY CASCADE');
});

after(async () => {
  await db?.$disconnect();
});

const lines = [
  { name: "Spring cleanup", qtyHundredths: 100, unitPriceCents: 30_000, unitCostCents: 12_000, taxable: true, kind: "item" as const },
  { name: "Gutter cleaning", qtyHundredths: 100, unitPriceCents: 15_000, taxable: true, kind: "optional" as const },
  { name: "Weekly mowing, basic", qtyHundredths: 100, unitPriceCents: 5_500, taxable: true, kind: "package" as const, packageKey: "good" as const },
  { name: "Weekly mowing with edging", qtyHundredths: 100, unitPriceCents: 6_500, taxable: true, kind: "package" as const, packageKey: "better" as const },
];

async function newQuote(extra: { email?: string | null; phone?: string | null; consent?: string } = {}) {
  const { quoteInputSchema } = await import("../lib/crm/quote-shared");
  const { createQuote, saveQuote } = await import("../lib/crm/quotes");
  const n = Math.random().toString(36).slice(2, 8);
  const client = await db.customer.create({
    data: { firstName: "Avery", lastName: `Sample-${n}`, email: extra.email === undefined ? `avery.${n}@example.com` : extra.email, phone: extra.phone === undefined ? "613-555-0101" : extra.phone, smsConsent: extra.consent ?? "granted", status: "lead" },
  });
  const id = await createQuote(db, OWNER, { customerId: client.id, title: "Spring cleanup and mowing" });
  await saveQuote(db, OWNER, id, quoteInputSchema.parse({ title: "Spring cleanup and mowing", lines, depositKind: "percent", depositValue: 2_500 }));
  return { id, client };
}

test("a website request creates a lead, a property and a request; a second one reuses the client", { skip }, async () => {
  const { intakePublicRequest } = await import("../lib/crm/requests");
  const { publicRequestSchema } = await import("../lib/crm/quote-shared");
  const form = publicRequestSchema.parse({ firstName: "Casey", lastName: "Demo", phone: "(613) 555-0144", email: "Casey.Demo@Example.com", streetAddress: "303 Example Cedar Cres", city: "Petawawa", services: ["Window cleaning", "Gutter cleaning"], details: "Two storey.", smsOk: true });
  const first = await intakePublicRequest(db, form);
  assert.equal(first.isNewClient, true);
  const client = await db.customer.findUniqueOrThrow({ where: { id: first.customerId }, include: { properties: true, crmRequests: true } });
  assert.equal(client.status, "lead");
  assert.equal(client.leadSource, "Website");
  assert.equal(client.smsConsent, "granted");
  assert.match(client.smsConsentSource ?? "", /website request form/i);
  assert.equal(client.properties.length, 1);
  assert.equal(client.crmRequests[0].source, "website");
  assert.equal(client.crmRequests[0].title, "Window cleaning, Gutter cleaning");

  // Same person again, different capitalisation, same address: no duplicate client or property.
  const again = await intakePublicRequest(db, publicRequestSchema.parse({ ...form, email: "casey.demo@example.com", phone: "", streetAddress: "303 example cedar cres", services: ["Snow removal"] }));
  assert.equal(again.isNewClient, false);
  assert.equal(again.customerId, first.customerId);
  assert.equal(await db.property.count({ where: { customerId: first.customerId } }), 1);
  assert.equal(await db.crmRequest.count({ where: { customerId: first.customerId } }), 2);
});

test("a website request never overrides a client who said no to texts", { skip }, async () => {
  const { intakePublicRequest } = await import("../lib/crm/requests");
  const { publicRequestSchema } = await import("../lib/crm/quote-shared");
  const { syncPrimaryMethods } = await import("../lib/crm/clients");
  const c = await db.customer.create({ data: { firstName: "Emery", lastName: "Mockford", phone: "613-555-0166", smsConsent: "revoked", smsConsentSource: "Replied STOP" } });
  await syncPrimaryMethods(db, c.id);
  const r = await intakePublicRequest(db, publicRequestSchema.parse({ firstName: "Emery", phone: "6135550166", smsOk: true }));
  assert.equal(r.customerId, c.id);
  assert.equal((await db.customer.findUniqueOrThrow({ where: { id: c.id } })).smsConsent, "revoked");
});

test("a website request can never clear a STOP or record a yes over one", { skip }, async () => {
  const { intakePublicRequest } = await import("../lib/crm/requests");
  const { publicRequestSchema } = await import("../lib/crm/quote-shared");
  const { syncPrimaryMethods } = await import("../lib/crm/clients");
  const { numberOptedOut, recordNumberChoice } = await import("../lib/crm/opt-out");
  // A client whose number replied STOP (kept by number; the client record was never updated, as after the migration).
  const c = await db.customer.create({ data: { firstName: "Harper", lastName: "Stopwell", email: "harper.stopwell@example.com", phone: "613-555-0171", smsConsent: "unknown" } });
  await syncPrimaryMethods(db, c.id);
  await recordNumberChoice(db, "613-555-0171", true, "Replied STOP by text");
  const outboxBefore = await db.crmOutbox.count();

  // Someone uses their email with a different phone and ticks "texts OK".
  const r = await intakePublicRequest(db, publicRequestSchema.parse({ firstName: "Harper", email: "harper.stopwell@example.com", phone: "613-555-0172", smsOk: true }));
  assert.equal(r.customerId, c.id);
  assert.equal(await numberOptedOut(db, "613-555-0171"), true, "the STOP stays");
  const after = await db.customer.findUniqueOrThrow({ where: { id: c.id } });
  assert.notEqual(after.smsConsent, "granted");
  assert.equal(after.smsConsent, "revoked", "the STOP on file now shows on the client");
  assert.equal(await db.crmOutbox.count(), outboxBefore, "nothing is queued to be texted");

  // A number typed on the form that replied STOP itself is not turned into a yes either.
  const d = await db.customer.create({ data: { firstName: "Quinn", lastName: "Sample", email: "quinn.sample@example.com", smsConsent: "unknown" } });
  await syncPrimaryMethods(db, d.id);
  await recordNumberChoice(db, "613-555-0173", true, "Replied STOP by text");
  await intakePublicRequest(db, publicRequestSchema.parse({ firstName: "Quinn", email: "quinn.sample@example.com", phone: "613-555-0173", smsOk: true }));
  assert.equal((await db.customer.findUniqueOrThrow({ where: { id: d.id } })).smsConsent, "unknown");
  assert.equal(await numberOptedOut(db, "613-555-0173"), true);

  // Even a client already marked "granted" by the form is not allowed to clear anything: only staff can.
  const e = await db.customer.create({ data: { firstName: "Rowan", lastName: "Sample", email: "rowan.sample@example.com", phone: "613-555-0174", smsConsent: "unknown" } });
  await syncPrimaryMethods(db, e.id);
  await intakePublicRequest(db, publicRequestSchema.parse({ firstName: "Rowan", email: "rowan.sample@example.com", phone: "613-555-0174", smsOk: true }));
  assert.equal((await db.customer.findUniqueOrThrow({ where: { id: e.id } })).smsConsent, "granted", "no STOP anywhere: the box still records a yes");
});

test("the website form refuses a submission with no way to reach the person", { skip: false }, async () => {
  const { publicRequestSchema } = await import("../lib/crm/quote-shared");
  assert.equal(publicRequestSchema.safeParse({ firstName: "No", lastName: "Contact" }).success, false);
  assert.equal(publicRequestSchema.safeParse({ firstName: "Short", phone: "555-0101" }).success, false);
});

test("saving a quote stores totals worked out from its lines", { skip }, async () => {
  const { id } = await newQuote();
  const q = await db.crmQuote.findUniqueOrThrow({ where: { id }, include: { lines: { orderBy: { sort: "asc" } } } });
  assert.equal(q.status, "draft");
  assert.equal(q.lines.length, 4);
  assert.equal(q.subtotalCents, 30_000, "only the always-included line until choices are made");
  assert.equal(q.taxCents, 3_900);
  assert.equal(q.totalCents, 33_900);
  assert.equal(q.depositCents, 8_475);
});

test("test mode: sending a quote queues messages but the client receives nothing", { skip }, async () => {
  const { sendQuote } = await import("../lib/crm/quotes");
  const { deliverDue } = await import("../lib/crm/messaging");
  const { id, client } = await newQuote();
  const out = await sendQuote(db, OWNER, id, { email: true, sms: true }, MIDDAY);
  assert.equal(out.queuedIds.length, 2);
  assert.match(out.link, /\/q\/c[a-z0-9]+-[A-Za-z0-9_-]{22}$/);
  // A double tap in the same half minute queues nothing more.
  const twice = await sendQuote(db, OWNER, id, { email: true, sms: true }, MIDDAY);
  assert.equal(twice.queuedIds.length, 0);

  const rec = recorder();
  const summary = await deliverDue(db, { now: MIDDAY, senders: rec.senders, onlyIds: out.queuedIds });
  assert.deepEqual(summary, { sent: 0, test: 2, skipped: 0, failed: 0, waiting: 0 });
  assert.equal(rec.sent.length, 0, "no owner address is configured, so nothing leaves the building");
  const rows = await db.crmOutbox.findMany({ where: { entityId: id } });
  assert.ok(rows.every((r) => r.status === "test" && r.deliveredTo === null));
  assert.ok(rows.find((r) => r.channel === "sms")!.body.startsWith("Prestige View Services: "));
  assert.equal((await db.crmQuote.findUniqueOrThrow({ where: { id } })).status, "sent");
  assert.ok(client.email);
});

test("test mode with an owner address: the copy goes to the owner, never the client", { skip }, async () => {
  const { sendQuote } = await import("../lib/crm/quotes");
  const { deliverDue } = await import("../lib/crm/messaging");
  process.env.OWNER_NOTIFY_EMAIL = "owner@example.com";
  try {
    const { id, client } = await newQuote({ phone: null });
    const out = await sendQuote(db, OWNER, id, { email: true, sms: true }, MIDDAY);
    assert.equal(out.queuedIds.length, 1);
    assert.match(out.notes.join(" "), /No phone on file/);
    const rec = recorder();
    await deliverDue(db, { now: MIDDAY, senders: rec.senders, onlyIds: out.queuedIds });
    assert.equal(rec.sent.length, 1);
    assert.equal(rec.sent[0].to, "owner@example.com");
    assert.notEqual(rec.sent[0].to, client.email);
    assert.match(rec.sent[0].subject ?? "", /^\[TEST\]/);
    assert.match(rec.sent[0].text, new RegExp(`would have gone to ${client.email}`));
  } finally {
    delete process.env.OWNER_NOTIFY_EMAIL;
  }
});

test("live needs BOTH switches: messaging live and the quotes module on CRM", { skip }, async () => {
  const { sendQuote } = await import("../lib/crm/quotes");
  const { deliverDue, setMessagingMode } = await import("../lib/crm/messaging");
  const { setModuleSource } = await import("../lib/crm/settings");
  try {
    await setMessagingMode(db, "live", "Test Owner");
    const a = await newQuote();
    const outA = await sendQuote(db, OWNER, a.id, { email: true, sms: false }, MIDDAY);
    const recA = recorder();
    assert.equal((await deliverDue(db, { now: MIDDAY, senders: recA.senders, onlyIds: outA.queuedIds })).test, 1, "quotes still on Jobber: stays in test");
    assert.equal(recA.sent.length, 0);

    await setModuleSource(db, "quotes", "crm", "Test Owner");
    const b = await newQuote();
    const outB = await sendQuote(db, OWNER, b.id, { email: true, sms: true }, MIDDAY);
    const recB = recorder();
    const summary = await deliverDue(db, { now: MIDDAY, senders: recB.senders, onlyIds: outB.queuedIds });
    assert.equal(summary.sent, 2);
    assert.deepEqual(recB.sent.map((s) => s.to).sort(), ["+16135550101", b.client.email].sort());
    // Delivering again sends nothing: the rows are no longer queued.
    const recC = recorder();
    await deliverDue(db, { now: MIDDAY, senders: recC.senders, onlyIds: outB.queuedIds });
    assert.equal(recC.sent.length, 0);
  } finally {
    await setMessagingMode(db, "test", "Test Owner");
    await setModuleSource(db, "quotes", "jobber", "Test Owner");
  }
});

test("texts: held overnight; a quote goes with no opt-in on file, never after STOP; a follow-up needs a recorded yes", { skip }, async () => {
  const { queueMessage, deliverDue, setMessagingMode } = await import("../lib/crm/messaging");
  const { setModuleSource } = await import("../lib/crm/settings");
  await setMessagingMode(db, "live", "Test Owner");
  await setModuleSource(db, "quotes", "crm", "Test Owner");
  try {
    const yes = await db.customer.create({ data: { firstName: "Yes", phone: "613-555-0111", smsConsent: "granted" } });
    const no = await db.customer.create({ data: { firstName: "No", phone: "613-555-0112", smsConsent: "revoked" } });
    const unknown = await db.customer.create({ data: { firstName: "Unknown", phone: "613-555-0113", smsConsent: "unknown" } });
    const key = Math.random().toString(36).slice(2);
    const a = await queueMessage(db, { channel: "sms", to: yes.phone!, body: "Your quote is ready", kind: "quote_sent", dedupeKey: `t:${key}:a`, customerId: yes.id, sendAfter: NIGHT });
    const b = await queueMessage(db, { channel: "sms", to: no.phone!, body: "Your quote is ready", kind: "quote_sent", dedupeKey: `t:${key}:b`, customerId: no.id, sendAfter: NIGHT });
    const c = await queueMessage(db, { channel: "sms", to: unknown.phone!, body: "Your quote is ready", kind: "quote_sent", dedupeKey: `t:${key}:c`, customerId: unknown.id, sendAfter: NIGHT });
    const d = await queueMessage(db, { channel: "sms", to: unknown.phone!, body: "Still thinking it over?", kind: "quote_followup", dedupeKey: `t:${key}:d`, customerId: unknown.id, sendAfter: NIGHT });
    assert.equal((await queueMessage(db, { channel: "sms", to: yes.phone!, body: "again", kind: "quote_sent", dedupeKey: `t:${key}:a` })).created, false, "same key, not queued twice");

    const night = recorder();
    const s1 = await deliverDue(db, { now: NIGHT, senders: night.senders, onlyIds: [a.id] });
    assert.equal(s1.waiting, 1);
    assert.equal(night.sent.length, 0);
    const held = await db.crmOutbox.findUniqueOrThrow({ where: { id: a.id } });
    assert.equal(held.status, "queued");
    assert.equal(held.sendAfter.toISOString(), "2026-12-05T13:00:00.000Z", "8 a.m. Toronto the next morning");

    const morning = recorder();
    const s1b = await deliverDue(db, { now: NIGHT, senders: night.senders, onlyIds: [c.id] });
    assert.equal(s1b.waiting, 1, "a service text with no opt-in on file still waits for 8 a.m.");
    assert.equal(night.sent.length, 0);

    const s2 = await deliverDue(db, { now: new Date("2026-12-05T13:00:00Z"), senders: morning.senders, onlyIds: [a.id, b.id, c.id, d.id] });
    assert.equal(s2.sent, 2);
    assert.equal(s2.skipped, 2);
    assert.deepEqual(morning.sent.map((m) => m.to).sort(), ["+16135550111", "+16135550113"]);
    assert.match((await db.crmOutbox.findUniqueOrThrow({ where: { id: b.id } })).detail ?? "", /replied STOP/);
    assert.match((await db.crmOutbox.findUniqueOrThrow({ where: { id: c.id } })).detail ?? "", /Service text, no opt-in on file/);
    assert.match((await db.crmOutbox.findUniqueOrThrow({ where: { id: d.id } })).detail ?? "", /promotional text/);
  } finally {
    await setMessagingMode(db, "test", "Test Owner");
    await setModuleSource(db, "quotes", "jobber", "Test Owner");
  }
});

test("client flow: view, choose options, sign to approve, then one click to a job", { skip }, async () => {
  const { sendQuote, markViewed, approveByClient, convertQuote } = await import("../lib/crm/quotes");
  const { id, client } = await newQuote();
  const request = await db.crmRequest.create({ data: { customerId: client.id, title: "Spring cleanup" } });
  await db.crmQuote.update({ where: { id }, data: { requestId: request.id } });
  await sendQuote(db, OWNER, id, { email: false, sms: false }, MIDDAY);
  assert.equal((await db.crmRequest.findUniqueOrThrow({ where: { id: request.id } })).status, "quoted");

  assert.equal(await markViewed(db, id), true);
  assert.equal(await markViewed(db, id), false, "only the first open counts");

  const q = await db.crmQuote.findUniqueOrThrow({ where: { id }, include: { lines: true } });
  const gutter = q.lines.find((l) => l.kind === "optional")!;
  await assert.rejects(approveByClient(db, id, { name: "Avery Sample", signature: SIG, selectedPackage: null, optionalIds: [] }), /choose a package/);
  await assert.rejects(approveByClient(db, id, { name: "Avery Sample", signature: "", selectedPackage: "better", optionalIds: [] }), /sign in the box/);
  assert.equal((await db.crmQuote.findUniqueOrThrow({ where: { id } })).status, "viewed", "a refused approval changes nothing");

  const done = await approveByClient(db, id, { name: "Avery Sample", signature: SIG, selectedPackage: "better", optionalIds: [gutter.id], ip: "203.0.113.9" });
  // 300 + 150 + 65 = 515.00, HST 66.95, total 581.95, deposit 25% = 145.49
  assert.equal(done.totalCents, 58_195);
  assert.equal(done.depositCents, 14_549);
  await assert.rejects(approveByClient(db, id, { name: "Avery Sample", signature: SIG, selectedPackage: "good", optionalIds: [] }), /already been approved/);
  const approved = await db.crmQuote.findUniqueOrThrow({ where: { id } });
  assert.equal(approved.status, "approved");
  assert.equal(approved.selectedPackage, "better", "a second attempt cannot change what was signed");
  assert.equal(approved.approvedName, "Avery Sample");

  const jobId = await convertQuote(db, OWNER, id);
  assert.equal(await convertQuote(db, OWNER, id), jobId, "pressing convert twice gives the same job");
  const job = await db.crmJob.findUniqueOrThrow({ where: { id: jobId }, include: { lines: { orderBy: { sort: "asc" } } } });
  assert.deepEqual(job.lines.map((l) => l.name), ["Spring cleanup", "Gutter cleaning", "Weekly mowing with edging"]);
  assert.equal(job.totalCents, 58_195);
  assert.equal((await db.crmQuote.findUniqueOrThrow({ where: { id } })).status, "converted");
  assert.equal((await db.crmRequest.findUniqueOrThrow({ where: { id: request.id } })).status, "converted");
  assert.equal((await db.customer.findUniqueOrThrow({ where: { id: client.id } })).status, "active", "a lead becomes a client on their first job");

  const log = await db.activityLog.findMany({ where: { entityType: "CrmQuote", entityId: id }, orderBy: { createdAt: "asc" } });
  assert.deepEqual(log.map((l) => l.action), ["created", "updated", "sent", "viewed", "approved", "converted"]);
  assert.equal(log.find((l) => l.action === "approved")!.actorKind, "client");
});

test("a draft, expired or cancelled quote cannot be approved from a link", { skip }, async () => {
  const { sendQuote, approveByClient, requestChangesByClient, reviseQuote, convertQuote } = await import("../lib/crm/quotes");
  const { quotePath, parseSlug, checkQuoteToken } = await import("../lib/crm/links");
  const ok = { name: "Avery Sample", signature: SIG, selectedPackage: "good" as const, optionalIds: [] };

  const draft = await newQuote();
  await assert.rejects(approveByClient(db, draft.id, ok), /not open for approval/);
  await assert.rejects(convertQuote(db, OWNER, draft.id), /Only an approved quote/);

  const old = await newQuote();
  await db.crmQuote.update({ where: { id: old.id }, data: { validUntil: "2026-12-01" } });
  await assert.rejects(sendQuote(db, OWNER, old.id, { email: true, sms: false }, MIDDAY), /valid-until date has passed/);
  await db.crmQuote.update({ where: { id: old.id }, data: { status: "sent", sentAt: MIDDAY } });
  await assert.rejects(approveByClient(db, old.id, ok, MIDDAY), /expired/);

  const changed = await newQuote();
  await sendQuote(db, OWNER, changed.id, { email: false, sms: false }, MIDDAY);
  const before = await db.crmQuote.findUniqueOrThrow({ where: { id: changed.id } });
  const token = parseSlug(quotePath(before.id, before.linkVersion)!.slice(3))!.token;
  await requestChangesByClient(db, changed.id, "Please drop the gutter cleaning.");
  assert.equal((await db.crmQuote.findUniqueOrThrow({ where: { id: changed.id } })).status, "changes_requested");
  await reviseQuote(db, OWNER, changed.id);
  const after = await db.crmQuote.findUniqueOrThrow({ where: { id: changed.id } });
  assert.equal(after.status, "draft");
  assert.equal(checkQuoteToken(after.id, after.linkVersion, token), false, "the old link is dead after a revise");
});

test("follow-ups: off by default, then one per step, never twice", { skip }, async () => {
  const { sendQuote, runQuoteFollowUps } = await import("../lib/crm/quotes");
  const { setSetting } = await import("../lib/crm/settings");
  await db.crmQuote.updateMany({ where: { status: { in: ["sent", "viewed"] } }, data: { followUpsOn: false } });
  const { id } = await newQuote();
  await sendQuote(db, OWNER, id, { email: false, sms: false }, MIDDAY);
  const day = (n: number) => new Date(MIDDAY.getTime() + n * 86_400_000 + 60_000);

  assert.deepEqual(await runQuoteFollowUps(db, day(30)), { checked: 0, queued: 0 }, "nothing happens until the owner switches it on");
  await setSetting(db, "auto.quoteFollowUps", { on: true, days: [3, 7], email: true, sms: true });
  try {
    assert.equal((await runQuoteFollowUps(db, day(2))).queued, 0);
    assert.equal((await runQuoteFollowUps(db, day(3))).queued, 2, "email and text");
    assert.equal((await runQuoteFollowUps(db, day(3))).queued, 0, "running it again the same day queues nothing");
    assert.equal((await runQuoteFollowUps(db, day(6))).queued, 0);
    assert.equal((await runQuoteFollowUps(db, day(7))).queued, 2);
    assert.equal((await runQuoteFollowUps(db, day(40))).queued, 0, "both steps used up");
    assert.equal(await db.crmOutbox.count({ where: { entityId: id, kind: "quote_followup" } }), 4);
    const q = await db.crmQuote.findUniqueOrThrow({ where: { id } });
    assert.equal(q.followUpCount, 2);
  } finally {
    await setSetting(db, "auto.quoteFollowUps", { on: false, days: [3, 7, 14], email: true, sms: true });
  }
});

test("a quote follow-up is promotional: no text to a client who was never asked, email still goes", { skip }, async () => {
  const { sendQuote, runQuoteFollowUps } = await import("../lib/crm/quotes");
  const { setSetting } = await import("../lib/crm/settings");
  await db.crmQuote.updateMany({ where: { status: { in: ["sent", "viewed"] } }, data: { followUpsOn: false } });
  const { id } = await newQuote({ consent: "unknown" });
  await sendQuote(db, OWNER, id, { email: false, sms: false }, MIDDAY);
  const day = (n: number) => new Date(MIDDAY.getTime() + n * 86_400_000 + 60_000);
  await setSetting(db, "auto.quoteFollowUps", { on: true, days: [3], email: true, sms: true });
  try {
    assert.equal((await runQuoteFollowUps(db, day(3))).queued, 1, "the email only");
    const rows = await db.crmOutbox.findMany({ where: { entityId: id, kind: "quote_followup" } });
    assert.deepEqual(rows.map((r) => r.channel), ["email"]);
  } finally {
    await setSetting(db, "auto.quoteFollowUps", { on: false, days: [3, 7, 14], email: true, sms: true });
  }
});

test("sending a quote by text to a blank phone says there is no phone, not that they replied STOP", { skip }, async () => {
  const { sendQuote } = await import("../lib/crm/quotes");
  const { id } = await newQuote({ phone: "   ", consent: "unknown" });
  const r = await sendQuote(db, OWNER, id, { email: false, sms: true }, MIDDAY);
  assert.deepEqual(r.notes, ["No phone on file, so no text was queued."]);
  const stopped = await newQuote({ phone: "613-555-0121", consent: "revoked" });
  const r2 = await sendQuote(db, OWNER, stopped.id, { email: false, sms: true }, MIDDAY);
  assert.deepEqual(r2.notes, ["This client replied STOP to texts, so no text was queued."]);
  assert.equal(await db.crmOutbox.count({ where: { entityId: { in: [id, stopped.id] }, channel: "sms" } }), 0);
});

test("Jobber products copy into the catalog once and edits here are kept", { skip }, async () => {
  const { copyJobberProducts, saveCatalogItem } = await import("../lib/crm/catalog");
  await db.jobberRecord.createMany({
    data: [
      { kind: "product", jobberId: "sample-prod-1", data: { id: "sample-prod-1", name: "Weekly lawn mowing", category: "SERVICE", defaultUnitCost: 55, internalUnitCost: 22.5, taxable: true } },
      { kind: "product", jobberId: "sample-prod-2", data: { id: "sample-prod-2", name: "Gutter cleaning", defaultUnitCost: 180, taxable: true } },
      { kind: "product", jobberId: "sample-prod-3", data: { id: "sample-prod-3", name: "" } },
    ],
  });
  assert.deepEqual(await copyJobberProducts(db, OWNER), { added: 2, alreadyHere: 0, skipped: 1 });
  const mow = await db.crmCatalogItem.findFirstOrThrow({ where: { jobberProductId: "sample-prod-1" } });
  assert.equal(mow.unitPriceCents, 5_500);
  assert.equal(mow.unitCostCents, 2_250);
  assert.equal(mow.category, "lawn");
  await saveCatalogItem(db, OWNER, mow.id, { name: mow.name, description: "", category: "lawn", unitPriceCents: 6_000, unitCostCents: 2_250, unit: "visit", taxable: true });
  assert.deepEqual(await copyJobberProducts(db, OWNER), { added: 0, alreadyHere: 2, skipped: 1 });
  assert.equal((await db.crmCatalogItem.findUniqueOrThrow({ where: { id: mow.id } })).unitPriceCents, 6_000, "the price set here survives a second copy");
});
