import { after, afterEach, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import * as React from "react";
import { PrismaClient } from "@prisma/client";
import { NextRequest } from "next/server";
import { setCrmForTests } from "../lib/crm/enabled";

/**
 * What the live site does with the CRM switched off, against a THROWAWAY
 * Postgres whose name ends in "_test". Every automation is switched ON first
 * and every key is set (made up), so a message that could go out would. A fake
 * fetch stands in for the internet: nothing leaves this machine.
 */

// The components are compiled for Next, which puts React in scope by itself.
(globalThis as { React?: typeof React }).React = React;

const url = process.env.TEST_DATABASE_URL ?? "";
const usable = !!url && new URL(url).pathname.endsWith("_test");
const skip = usable ? false : url ? "TEST_DATABASE_URL must name a database ending in _test" : "TEST_DATABASE_URL not set";

const OWNER = { name: "Test Owner", kind: "owner" as const };
const ENV: Record<string, string> = {
  CRM_LINK_SECRET: "test-only-link-secret-0123456789",
  CRON_SECRET: "test-only-cron-secret-0123456789",
  RESEND_API_KEY: "re_test",
  OWNER_NOTIFY_EMAIL: "owner@example.com",
  OWNER_NOTIFY_PHONE: "+16135550001",
  TWILIO_ACCOUNT_SID: "ACtest",
  TWILIO_AUTH_TOKEN: "twilio-test-token",
  TWILIO_FROM_NUMBER: "+16135550002",
  TWILIO_WEBHOOK_URL: "https://example.com/api/crm/twilio",
  VERCEL_ENV: "production",
  DISPATCH_SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co",
  DISPATCH_SUPABASE_KEY: "sb_publishable_test",
  PVS_BRIDGE_SECRET: "b".repeat(40),
};
const SIG = `data:image/png;base64,${"A".repeat(600)}`;

let db: PrismaClient;
const realFetch = globalThis.fetch;
const real = { log: console.log, warn: console.warn };
let out: { url: string; body: string }[] = [];
/** Everything sent to anyone who is not the owner. */
const toOthers = () => out.filter((c) => !c.body.includes("owner@example.com") && !decodeURIComponent(c.body).includes("+16135550001"));

before(async () => {
  if (!usable) return;
  Object.assign(process.env, ENV, { DATABASE_URL: url });
  db = new PrismaClient({ datasources: { db: { url } } });
  globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => {
    out.push({ url: String(u), body: String(init?.body ?? "") });
    return new Response("{}", { status: 200 });
  }) as typeof fetch;
  console.log = () => {};
  console.warn = () => {};
});
beforeEach(async () => {
  if (!usable) return;
  setCrmForTests(true);
  await db.$executeRawUnsafe('TRUNCATE "Customer", "Lead", "CrmSmsOptOut", "Crew", "JobberRecord", "CrmSetting", "CrmOutbox", "CrmThread", "CrmTemplate", "CrmReminderRule", "AdminNotification", "ActivityLog" RESTART IDENTITY CASCADE');
  const { setMessagingMode } = await import("../lib/crm/messaging");
  const { setAutomation } = await import("../lib/crm/reminders");
  const { CRM_MODULES, setModuleSource, setSetting } = await import("../lib/crm/settings");
  await setMessagingMode(db, "live");
  for (const m of CRM_MODULES) await setModuleSource(db, m, "crm");
  for (const a of ["visit_reminder", "on_my_way", "visit_complete", "review_request", "invoice_reminder", "payment_receipt"] as const) await setAutomation(db, a, true, "test");
  await setSetting(db, "dispatch.tasks", "on");
  out = [];
});
afterEach(() => setCrmForTests(null));
after(async () => {
  globalThis.fetch = realFetch;
  Object.assign(console, real);
  const { getDb } = await import("../lib/db");
  if (usable) await getDb()?.$disconnect();
  await db?.$disconnect();
});

let n = 0;
/** A client with a job, a visit in two days, a sent invoice that is overdue, a scheduled payment and a waiting message. Made while the CRM is on. */
async function world() {
  const { createJob } = await import("../lib/crm/jobs");
  const { torontoDay } = await import("../lib/crm/quote-shared");
  const { addDays } = await import("../lib/crm/schedule-shared");
  n++;
  const local = `55501${String(n).padStart(2, "0")}`;
  const phone = `613-555-01${String(n).padStart(2, "0")}`;
  const today = torontoDay();
  const c = await db.customer.create({
    data: {
      firstName: "Jordan", lastName: `Sample${n}`, phone, email: `jordan${n}@example.com`, status: "active", smsConsent: "granted",
      contactMethods: { create: { kind: "phone", value: phone, normalized: `+1613${local}` } },
      properties: { create: { streetAddress: `${100 + n} Example Maple Dr`, city: "Petawawa" } },
    },
    include: { properties: true },
  });
  const jobId = await createJob(db, OWNER, { customerId: c.id });
  await db.crmJob.update({ where: { id: jobId }, data: { kind: "recurring", division: "lawn", title: "Weekly lawn mowing", repeat: "weekly", startDate: today } });
  const visit = await db.crmVisit.create({ data: { jobId, customerId: c.id, propertyId: c.properties[0].id, date: addDays(today, 1), windowStart: "08:00", windowEnd: "12:00", title: "Weekly lawn mowing", status: "scheduled" } });
  const invoice = await db.crmInvoice.create({ data: { number: 9000 + n, customerId: c.id, title: "Mowing", status: "sent", sentAt: new Date(), issueDate: addDays(today, -40), dueDate: addDays(today, -7), subtotalCents: 6000, taxCents: 780, totalCents: 6780 } });
  await db.crmInstallment.create({ data: { jobId, customerId: c.id, label: "Part 1", dueDate: today, amountCents: 5000, taxable: true, status: "scheduled", sort: 0 } });
  const waiting = await db.crmOutbox.create({ data: { channel: "email", toAddress: c.email!, subject: "Reminder", body: "Hello", kind: "visit_reminder_first", dedupeKey: `waiting:${n}`, customerId: c.id, sendAfter: new Date(Date.now() - 60_000) } });
  out = [];
  setCrmForTests(null);
  return { c, jobId, visit, invoice, waiting, e164: `+1613${local}` };
}

const cron = async () => {
  const { GET } = await import("../app/api/cron/crm/route");
  return GET(new NextRequest("http://localhost/api/cron/crm", { headers: { authorization: `Bearer ${ENV.CRON_SECRET}` } }));
};
const post = (path: string, body: unknown, ip = "203.0.113.20") =>
  new NextRequest(`http://localhost${path}`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify(body) });

async function text(from: string, body: string, sid: string) {
  const { twilioSignature } = await import("../lib/crm/twilio");
  const { POST } = await import("../app/api/crm/twilio/route");
  const params = { From: from, Body: body, MessageSid: sid };
  return POST(new NextRequest("http://localhost/api/crm/twilio", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": twilioSignature(ENV.TWILIO_AUTH_TOKEN, ENV.TWILIO_WEBHOOK_URL, params) }, body: new URLSearchParams(params).toString() }));
}
const counts = async () => ({ outbox: await db.crmOutbox.count(), invoices: await db.crmInvoice.count(), visits: await db.crmVisit.count(), scheduled: await db.crmInstallment.count({ where: { status: "scheduled" } }) });

test("the daily run sends nothing, drafts nothing and books nothing, with every automation on", { skip }, async () => {
  const w = await world();
  const before = await counts();
  const res = await cron();
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.deepEqual(Object.keys(body).sort(), ["crm", "jobber", "ok"]);
  assert.equal(body.crm, "off");
  assert.equal(body.jobber.label, "Never run", "the Jobber copy still gets its turn");
  assert.deepEqual(out, [], "no email, text, Dispatch or QuickBooks call");
  assert.deepEqual(await counts(), before);
  const row = await db.crmOutbox.findUniqueOrThrow({ where: { id: w.waiting.id } });
  assert.equal(row.status, "queued", "a waiting message is left as it was, not sent and not deleted");
});

test("the same day with the CRM on would have done all of it, so the test above proves something", { skip }, async () => {
  await world();
  setCrmForTests(true);
  const before = await counts();
  await cron();
  const now = await counts();
  assert.ok(toOthers().length > 0, "the client would have been written to");
  assert.ok(out.some((c) => c.url.includes("crm-bridge")), "PVS Dispatch would have been called");
  assert.ok(now.invoices > before.invoices, "an invoice would have been drafted");
  assert.ok(now.visits > before.visits, "visits would have been booked");
});

test("crew app: on my way and done still work, and the client gets no message", { skip }, async () => {
  const w = await world();
  const { crewProgress, mirrorStop } = await import("../lib/crm/crew-sync");
  const crew = await db.crew.create({ data: { name: "Truck 1", members: { create: { name: "Sam Lead" } } }, include: { members: true } });
  const plan = await db.gamePlan.create({ data: { crewId: crew.id, date: w.visit.date!, published: true, gear: [], endOfDay: [], stops: { create: { address: "1 Example", service: "Mowing", sortOrder: 0, crmVisitId: w.visit.id } } }, include: { stops: true } });
  const stopId = plan.stops[0].id;
  const who = { memberId: crew.members[0].id, name: "Sam Lead", crewId: crew.id };
  const waiting = await db.crmOutbox.count();
  assert.deepEqual(await crewProgress(db, who, stopId, "omw"), { ok: true });
  assert.deepEqual(await crewProgress(db, who, stopId, "start"), { ok: true });
  await db.gamePlanStop.update({ where: { id: stopId }, data: { status: "DONE", doneAt: new Date(), doneById: who.memberId } });
  await mirrorStop(db, stopId, { name: "Sam Lead", kind: "crew" });
  assert.equal((await db.crmVisit.findUniqueOrThrow({ where: { id: w.visit.id } })).status, "completed", "the record stays right");
  assert.equal(await db.crmOutbox.count(), waiting);
  assert.deepEqual(out, []);
});

test("the lead form is the Aurora form even when the saved setting says CRM", { skip }, async () => {
  const { LeadForm } = await import("../components/lead-form");
  const { AuroraLeadForm } = await import("../components/AuroraLeadForm");
  const { CrmRequestForm } = await import("../components/crm-public/request-form");
  const { moduleSource } = await import("../lib/crm/settings");
  assert.equal(await moduleSource(db, "requests"), "crm");
  setCrmForTests(null);
  assert.equal((await LeadForm({})).type, AuroraLeadForm);
  setCrmForTests(true);
  assert.equal((await LeadForm({})).type, CrmRequestForm);
});

test("a request still posted to the old form lands in the Leads Inbox and the owner is told", { skip }, async () => {
  setCrmForTests(null);
  const { POST } = await import("../app/api/crm/request/route");
  const res = await POST(post("/api/crm/request", { firstName: "Marie", lastName: "Test", phone: "(613) 555-0199", email: "", streetAddress: "12 Test Street", city: "Petawawa", postalCode: "K8H 1A1", services: ["Snow removal"], details: "Side door too.", smsOk: true, website: "" }));
  assert.equal(res.status, 200);
  const leads = await db.lead.findMany();
  assert.equal(leads.length, 1);
  assert.equal(leads[0].name, "Marie Test");
  assert.equal(leads[0].phone, "(613) 555-0199");
  assert.equal(leads[0].status, "NEW");
  assert.equal(leads[0].division, "SNOWLAND");
  assert.deepEqual(leads[0].serviceSlugs, ["snow-removal"]);
  assert.match(leads[0].message ?? "", /Asked for: Snow removal[\s\S]*Side door too\.[\s\S]*texts are OK/);
  assert.equal(await db.customer.count(), 0);
  const mail = out.find((c) => c.url.includes("resend"))!;
  assert.match(mail.body, /New website request: Marie Test/);
  assert.match(mail.body, /\/admin\/leads\?q=/);
  assert.ok(!mail.body.includes("/admin/crm"));
});

test("old client links still work: more work, approve and changes reach the Leads Inbox", { skip }, async () => {
  const w = await world();
  const { hubPath, quotePath } = await import("../lib/crm/links");
  const hub = (await import("../app/api/crm/hub/route")).POST;
  const quote = (await import("../app/api/crm/quote/route")).POST;
  const slugOf = (p: string | null) => p!.split("/").pop()!;

  assert.equal((await hub(post("/api/crm/hub", { slug: slugOf(hubPath(w.c.id, w.c.hubLinkVersion)), services: ["Gutter cleaning"], details: "Before winter" }))).status, 200);
  const line = { create: { sort: 0, name: "Gutters", qtyHundredths: 100, unitPriceCents: 10_000, taxable: true, kind: "item" } };
  const q = await db.crmQuote.create({ data: { customerId: w.c.id, propertyId: w.c.properties[0].id, title: "Gutters", status: "sent", sentAt: new Date(), totalCents: 11_300, lines: line } });
  assert.equal((await quote(post("/api/crm/quote", { slug: slugOf(quotePath(q.id, q.linkVersion)), action: "changes", text: "Please add the shed" }))).status, 200);
  await db.crmQuote.update({ where: { id: q.id }, data: { status: "sent" } });
  assert.equal((await quote(post("/api/crm/quote", { slug: slugOf(quotePath(q.id, q.linkVersion)), action: "approve", name: "Jordan Sample", signature: SIG }))).status, 200);
  assert.equal((await db.crmQuote.findUniqueOrThrow({ where: { id: q.id } })).status, "approved");

  const leads = await db.lead.findMany({ orderBy: { createdAt: "asc" } });
  assert.deepEqual(leads.map((l) => l.customerId), [w.c.id, w.c.id, w.c.id]);
  assert.match(leads[0].message ?? "", /Gutter cleaning[\s\S]*Before winter/);
  assert.match(leads[1].message ?? "", /Please add the shed/);
  assert.match(leads[2].message ?? "", /Approved and signed quote/);
  assert.equal(leads[2].estimateCents, 11_300);
  assert.equal(await db.crmRequest.count(), 0);
  assert.deepEqual(toOthers(), [], "only the owner was told");
  assert.ok(!out.some((c) => c.body.includes("/admin/crm")), "no alert points at a hidden page");
});

test("STOP is still recorded, from a client and from a number nobody knows", { skip }, async () => {
  const w = await world();
  assert.equal((await text(w.e164, "STOP", "SM1")).status, 200);
  assert.equal((await db.customer.findUniqueOrThrow({ where: { id: w.c.id } })).smsConsent, "revoked");
  assert.equal((await text("+16135550777", "stop", "SM2")).status, 200);
  const { numberOptedOut } = await import("../lib/crm/opt-out");
  assert.equal(await numberOptedOut(db, w.e164), true);
  assert.equal(await numberOptedOut(db, "+16135550777"), true);
  assert.deepEqual(out, []);
});

test("any other text is kept and shown to the owner, and nothing is sent back", { skip }, async () => {
  const w = await world();
  // The client was reminded, so "R" is about the visit and would normally get an automatic answer.
  await db.crmOutbox.update({ where: { id: w.waiting.id }, data: { status: "sent", entityType: "CrmVisit", entityId: w.visit.id } });
  const rows = await db.crmOutbox.count();
  await text(w.e164, "R", "SM3");
  await text("+16135550778", "Do you do roofs?", "SM4");
  assert.equal((await db.crmVisit.findUniqueOrThrow({ where: { id: w.visit.id } })).clientReply, "reschedule");
  assert.equal(await db.crmOutbox.count(), rows, "no answer was queued");
  const notes = await db.adminNotification.findMany({ orderBy: { createdAt: "asc" } });
  assert.equal(notes.length, 2);
  assert.match(notes[0].title, new RegExp(`Text from Jordan Sample${n}, \\+1613555`));
  assert.match(notes[1].body ?? "", /Do you do roofs\?/);
  assert.ok(notes.every((x) => x.href === "/admin/notifications"));
  assert.deepEqual(out, []);
});

test("a card payment on an old invoice is still recorded, with no receipt from us", { skip }, async () => {
  const w = await world();
  const { handleStripeEvent } = await import("../lib/crm/stripe");
  const rows = await db.crmOutbox.count();
  const r = await handleStripeEvent(db, { id: "evt_1", type: "payment_intent.succeeded", data: { object: { id: "pi_off_1", amount_received: 6780, currency: "cad", metadata: { invoiceId: w.invoice.id } } } });
  assert.equal(r.note, "recorded");
  assert.equal((await db.crmInvoice.findUniqueOrThrow({ where: { id: w.invoice.id } })).status, "paid");
  assert.equal(await db.crmOutbox.count(), rows);
  const note = await db.adminNotification.findFirstOrThrow();
  assert.match(note.title, new RegExp(`paid by card, Jordan Sample${n}$`));
  assert.equal(note.href, "/admin/notifications");
  assert.deepEqual(out, []);
});
