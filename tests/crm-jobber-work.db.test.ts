import "./fixtures/crm-on";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { fakeJobber, fakeJobberData } from "./fixtures/jobber-fake";

/**
 * Database tests for the Jobber transfer: staged quotes, jobs, invoices,
 * visits and requests become real CRM records. Same throwaway database rule
 * as the other db tests (name must end in "_test"). Every name is made up.
 */

const url = process.env.TEST_DATABASE_URL ?? "";
const dbName = url ? new URL(url).pathname.replace(/^\//, "") : "";
const usable = !!url && dbName.endsWith("_test");
const skip = usable ? false : url ? "TEST_DATABASE_URL must name a database ending in _test" : "TEST_DATABASE_URL not set";

let db: PrismaClient;
const day = (ymd: string) => new Date(`${ymd}T15:00:00Z`);

/** Made-up Jobber data: the shared fixture plus the work this transfer is about. */
function data() {
  const d = fakeJobberData();
  d.quotes.push({ id: "q2", quoteNumber: "18", title: "Fall cleanup", quoteStatus: "approved", createdAt: "2026-09-01T14:00:00Z", transitionedAt: "2026-09-03T14:00:00Z", client: { id: "c1" }, property: { id: "p1" }, amounts: { subtotal: 200, discountAmount: 20, total: 203.4 }, lineItems: { nodes: [{ name: "Leaf cleanup", quantity: 2, unitPrice: 100, totalPrice: 200 }] } });
  d.jobs[0].lineItems = { nodes: [{ name: "Weekly mow", quantity: 1, unitPrice: 55, totalPrice: 55 }] };
  d.jobs.push({ id: "j2", jobNumber: 45, title: "Snow season", jobStatus: "upcoming", jobType: "RECURRING", billingType: "FIXED_PRICE", startAt: "2026-11-15T05:00:00Z", total: 678, client: { id: "c1" }, property: { id: "p1" }, quote: { id: "q2" }, visitSchedule: { recurrenceSchedule: { friendly: "As needed" } } });
  d.jobs.push({ id: "j3", jobNumber: 46, title: "Gutter cleaning", jobStatus: "archived", jobType: "ONE_OFF", startAt: "2026-06-02T13:00:00Z", completedAt: "2026-06-02T17:00:00Z", total: 226, client: { id: "c2" } });
  d.invoices[0].jobs = { nodes: [{ id: "j1" }] };
  d.invoices[0].lineItems = { nodes: [{ name: "Weekly mow", quantity: 4, unitPrice: 55, totalPrice: 220 }] };
  d.invoices[0].receivedDate = "2026-06-05T16:00:00Z";
  d.invoices[1].dueDate = "2026-09-27T04:00:00Z";
  d.invoices.push(
    { id: "i3", invoiceNumber: "119", subject: "Not sent yet", invoiceStatus: "draft", total: 100, client: { id: "c1" }, amounts: { total: 100, invoiceBalance: 100 } },
    { id: "i4", invoiceNumber: "120", subject: "Written off", invoiceStatus: "bad_debt", issuedDate: "2026-03-01", total: 80, client: { id: "c2" }, amounts: { total: 80, invoiceBalance: 80 } },
    { id: "i5", invoiceNumber: "121", subject: "Half paid", invoiceStatus: "awaiting_payment", issuedDate: "2026-10-01", total: 400, client: { id: "c1" }, amounts: { total: 400, invoiceBalance: 150, paymentsTotal: 250 } }
  );
  return d;
}

/** Visits and requests are not in the fake Jobber's schema, so their copies are staged directly. */
async function stageExtras(tomorrow: string) {
  const rows = [
    { kind: "visit", jobberId: "v1", clientJobberId: "c1", data: { id: "v1", title: "Mow", isComplete: true, startAt: "2026-05-05T13:00:00Z", endAt: "2026-05-05T14:00:00Z", completedAt: "2026-05-05T14:10:00Z", job: { id: "j1" }, invoice: { id: "i1" }, client: { id: "c1" }, property: { id: "p1" }, assignedUsers: { nodes: [{ name: { full: "Sam Example" } }] } } },
    { kind: "visit", jobberId: "v2", clientJobberId: "c1", data: { id: "v2", isComplete: false, allDay: true, startAt: `${tomorrow}T05:00:00Z`, job: { id: "j2" }, client: { id: "c1" } } },
    { kind: "visit", jobberId: "v3", clientJobberId: "c1", data: { id: "v3", isComplete: false, startAt: `${tomorrow}T15:00:00Z`, job: { id: "j-missing" }, client: { id: "c1" } } },
    { kind: "request", jobberId: "r1", clientJobberId: "c2", data: { id: "r1", title: "Window quote", requestStatus: "new", createdAt: "2026-10-10T12:00:00Z", client: { id: "c2" } } },
  ];
  for (const r of rows) {
    await db.jobberRecord.upsert({ where: { kind_jobberId: { kind: r.kind, jobberId: r.jobberId } }, create: r, update: { data: r.data } });
  }
}

async function runImport(d = data()) {
  const { startJobberImport, stepJobberImport, importTiming } = await import("../lib/crm/jobber-import");
  importTiming.throttleWaitMs = 0;
  importTiming.idleWaitMs = 0;
  const fake = fakeJobber(d);
  await startJobberImport(db, "Test Owner");
  let status = await stepJobberImport(db, { query: fake.query, budgetMs: 15_000 });
  for (let i = 0; i < 30 && status.state?.status === "running"; i++) {
    status = await stepJobberImport(db, { query: fake.query, budgetMs: 15_000 });
  }
  return status;
}

const totals = async () => ({
  quotes: await db.crmQuote.count(),
  quoteLines: await db.crmQuoteLine.count(),
  jobs: await db.crmJob.count(),
  jobLines: await db.crmJobLine.count(),
  invoices: await db.crmInvoice.count(),
  invoiceLines: await db.crmInvoiceLine.count(),
  payments: await db.crmPayment.count(),
  visits: await db.crmVisit.count(),
  requests: await db.crmRequest.count(),
  catalog: await db.crmCatalogItem.count(),
  outbox: await db.crmOutbox.count(),
});

let tomorrow = "";

before(async () => {
  if (!usable) return;
  process.env.DATABASE_URL = url;
  process.env.CRM_LINK_SECRET = "test-only-link-secret-0123456789";
  process.env.NEXT_PUBLIC_SITE_URL = "https://example.test";
  delete process.env.OWNER_NOTIFY_EMAIL;
  delete process.env.OWNER_NOTIFY_PHONE;
  db = new PrismaClient({ datasources: { db: { url } } });
  await db.$executeRawUnsafe('TRUNCATE "Customer", "CrmSmsOptOut", "JobberRecord", "CrmSetting", "CrmSyncRun", "ActivityLog", "CrmCatalogItem", "CrmOutbox" RESTART IDENTITY CASCADE');
  const { addDays } = await import("../lib/crm/schedule-shared");
  const { torontoDay } = await import("../lib/crm/quote-shared");
  tomorrow = addDays(torontoDay(), 1);
});

after(async () => {
  await db?.$disconnect();
});

test("Jobber's quotes, jobs, invoices, visits and requests come over as real CRM records", { skip }, async () => {
  // A quote already made in the CRM holds number 17, the same as a Jobber quote.
  const walkIn = await db.customer.create({ data: { firstName: "Walk", lastName: "In" } });
  await db.crmQuote.create({ data: { number: 17, customerId: walkIn.id, title: "Made here" } });
  await stageExtras(tomorrow);

  const status = await runImport();
  assert.equal(status.state?.status, "done");
  assert.equal(status.percent, 100);

  const pat = await db.customer.findUniqueOrThrow({ where: { jobberClientId: "c1" } });
  const maple = await db.property.findUniqueOrThrow({ where: { jobberPropertyId: "p1" } });

  // Quotes: Jobber's number where it is free, a fresh one above everything where it is not.
  const q2 = await db.crmQuote.findUniqueOrThrow({ where: { jobberQuoteId: "q2" }, include: { lines: true } });
  assert.equal(q2.number, 18);
  assert.equal(q2.status, "approved");
  assert.equal(q2.customerId, pat.id);
  assert.equal(q2.propertyId, maple.id);
  assert.deepEqual([q2.subtotalCents, q2.discountCents, q2.taxCents, q2.totalCents], [20000, 2000, 2340, 20340]);
  assert.equal(q2.discountKind, "amount");
  assert.deepEqual(q2.lines.map((l) => [l.name, l.qtyHundredths, l.unitPriceCents]), [["Leaf cleanup", 200, 10000]]);
  assert.ok(q2.approvedAt);
  const q1 = await db.crmQuote.findUniqueOrThrow({ where: { jobberQuoteId: "q1" } });
  assert.equal(q1.status, "sent");
  assert.ok(q1.number > 18, "a taken number is never reused; the quote gets one above both systems");
  assert.match(q1.internalNotes ?? "", /quote #17 there/);
  assert.equal(q1.followUpsOn, false, "a quote from Jobber is never followed up automatically");
  assert.equal(q2.followUpsOn, false);
  const next = await db.crmQuote.create({ data: { customerId: pat.id, title: "Made after the transfer" } });
  assert.ok(next.number > q1.number, "quotes made here afterwards continue above Jobber's numbers");

  // Jobs: a repeating Jobber job is ONE job here and is not set to repeat.
  const j1 = await db.crmJob.findUniqueOrThrow({ where: { jobberJobId: "j1" }, include: { lines: true } });
  assert.deepEqual([j1.number, j1.status, j1.kind, j1.division, j1.propertyId], [44, "active", "one_off", "lawn", maple.id]);
  assert.equal(j1.lines.length, 1);
  const j2 = await db.crmJob.findUniqueOrThrow({ where: { jobberJobId: "j2" } });
  assert.deepEqual([j2.kind, j2.billing, j2.division, j2.quoteId], ["one_off", "fixed", "snow", q2.id]);
  assert.match(j2.notes ?? "", /repeated in Jobber: As needed/);
  const j3 = await db.crmJob.findUniqueOrThrow({ where: { jobberJobId: "j3" } });
  assert.equal(j3.status, "completed");
  assert.ok(j3.completedAt);

  // Invoices and what was paid on them.
  const inv = async (id: string) => db.crmInvoice.findUniqueOrThrow({ where: { jobberInvoiceId: id }, include: { lines: true, payments: true } });
  const i1 = await inv("i1");
  assert.deepEqual([i1.number, i1.status, i1.totalCents, i1.paidCents, i1.jobId, i1.issueDate], [104, "paid", 24860, 24860, j1.id, "2026-06-01"]);
  assert.deepEqual(i1.payments.map((p) => [p.amountCents, p.appliedCents, p.method, p.createdByName, p.stripeId]), [[24860, 24860, "other", "Jobber import", null]]);
  assert.equal(i1.payments[0].receivedAt.toISOString(), "2026-06-05T16:00:00.000Z", "the payment carries the day it was received in Jobber");
  assert.equal(i1.lines.length, 1);
  const i2 = await inv("i2");
  assert.deepEqual([i2.status, i2.paidCents, i2.dueDate, i2.payments.length], ["sent", 0, "2026-09-27", 0]);
  const i3 = await inv("i3");
  assert.deepEqual([i3.status, i3.sentAt, i3.payments.length], ["draft", null, 0]);
  const i4 = await inv("i4");
  assert.deepEqual([i4.status, i4.voidReason], ["void", "Marked as bad debt in Jobber"]);
  const i5 = await inv("i5");
  assert.deepEqual([i5.status, i5.paidCents, i5.payments[0]?.amountCents], ["partial", 25000, 25000]);

  // Visits: Toronto day and time, pinned, tied to their job and invoice.
  const v1 = await db.crmVisit.findUniqueOrThrow({ where: { jobberVisitId: "v1" } });
  assert.deepEqual([v1.jobId, v1.status, v1.date, v1.windowStart, v1.windowEnd, v1.pinned, v1.invoiceId], [j1.id, "completed", "2026-05-05", "09:00", "10:00", true, i1.id]);
  assert.match(v1.officeNote ?? "", /Assigned in Jobber: Sam Example/);
  const v2 = await db.crmVisit.findUniqueOrThrow({ where: { jobberVisitId: "v2" } });
  assert.deepEqual([v2.jobId, v2.status, v2.date, v2.windowStart, v2.title, v2.propertyId], [j2.id, "scheduled", tomorrow, null, "Snow season", maple.id]);
  assert.equal(await db.crmVisit.count({ where: { jobberVisitId: "v3" } }), 0);
  assert.ok(status.state?.warnings.some((w) => /visits belong to a job that did not come over/.test(w)));

  const r1 = await db.crmRequest.findUniqueOrThrow({ where: { jobberRequestId: "r1" } });
  assert.deepEqual([r1.title, r1.status, r1.source], ["Window quote", "new", "jobber"]);
  assert.equal(await db.crmCatalogItem.count({ where: { jobberProductId: "s1" } }), 1);

  assert.deepEqual(status.state?.counts.quotes, { created: 2 });
  assert.deepEqual(status.state?.counts.jobs, { created: 3 });
  assert.deepEqual(status.state?.counts.invoices, { created: 5 });
  assert.deepEqual(status.state?.counts.visits, { created: 2, skipped: 1 });
  assert.equal((await totals()).outbox, 0, "bringing records over queues no message to anyone");
});

test("running the transfer again makes no second copy of anything", { skip }, async () => {
  const before = await totals();
  const status = await runImport();
  assert.equal(status.state?.status, "done");
  assert.deepEqual(await totals(), before);
  for (const k of ["quotes", "jobs", "invoices", "requests", "catalog"]) assert.equal(status.state?.counts[k], undefined, `${k}: nothing created or updated`);
  assert.deepEqual(status.state?.counts.visits, { skipped: 1 });
});

test("nothing brought over from Jobber is chased, reminded or booked twice", { skip }, async () => {
  const { setAutomation, runVisitReminders } = await import("../lib/crm/reminders");
  const { runOverdueReminders } = await import("../lib/crm/invoices");
  const { runQuoteFollowUps } = await import("../lib/crm/quotes");
  const { extendRecurringJobs } = await import("../lib/crm/jobs");
  const { setSetting } = await import("../lib/crm/settings");
  const { SYSTEM_ACTOR } = await import("../lib/crm/activity");
  await setAutomation(db, "invoice_reminder", true, "test");
  await setAutomation(db, "visit_reminder", true, "test");
  await setSetting(db, "quotes.followups", { on: true, days: [1], email: true, sms: true }, "test");

  // The Jobber invoice from September is months overdue, and its client has an email.
  assert.equal((await runOverdueReminders(db, day("2026-12-09"))).checked, 0);
  assert.deepEqual(await runVisitReminders(db, new Date()), { on: true, checked: 0, queued: 0 });
  assert.equal((await runQuoteFollowUps(db, day("2026-12-09"))).checked, 0);
  assert.deepEqual(await extendRecurringJobs(db, SYSTEM_ACTOR), { jobs: 0, created: 0 }, "a job that repeated in Jobber is not set to repeat here");
  assert.equal(await db.crmOutbox.count(), 0);

  // An invoice made here is still chased as before, so the filter is not simply everything-off.
  const pat = await db.customer.findUniqueOrThrow({ where: { jobberClientId: "c1" } });
  await db.crmInvoice.create({ data: { number: 500, customerId: pat.id, title: "Made here", status: "sent", issueDate: "2026-11-01", dueDate: "2026-11-15", totalCents: 5000, sentAt: day("2026-11-01") } });
  assert.equal((await runOverdueReminders(db, day("2026-12-09"))).checked, 1);

  // Once the owner moves Jobs to the CRM, tomorrow's visit is an ordinary visit and is looked at.
  const { setModuleSource } = await import("../lib/crm/settings");
  await setModuleSource(db, "jobs", "crm", "test");
  assert.equal((await runVisitReminders(db, new Date())).checked, 1);
  await setModuleSource(db, "jobs", "jobber", "test");
  await db.crmOutbox.deleteMany({});
});

test("a change in Jobber flows through, until the owner moves that part to the CRM", { skip }, async () => {
  const d = data();
  // The overdue invoice got paid in Jobber, and the half-paid one was refunded.
  Object.assign(d.invoices[1], { invoiceStatus: "paid", amounts: { total: 226, invoiceBalance: 0 }, receivedDate: "2026-12-01T15:00:00Z" });
  Object.assign(d.invoices[4], { amounts: { total: 400, invoiceBalance: 400, paymentsTotal: 0 } });
  d.quotes[1].lineItems = { nodes: [{ name: "Leaf cleanup", quantity: 3, unitPrice: 100, totalPrice: 300 }] };
  d.quotes[1].amounts = { subtotal: 300, total: 339 };
  let status = await runImport(d);
  assert.equal(status.state?.status, "done");

  const i2 = await db.crmInvoice.findUniqueOrThrow({ where: { jobberInvoiceId: "i2" }, include: { payments: true } });
  assert.deepEqual([i2.status, i2.paidCents, i2.payments.map((p) => p.amountCents)], ["paid", 22600, [22600]]);
  const i5 = await db.crmInvoice.findUniqueOrThrow({ where: { jobberInvoiceId: "i5" }, include: { payments: true } });
  assert.deepEqual([i5.status, i5.paidCents, i5.payments.length], ["sent", 0, 0]);
  const q2 = await db.crmQuote.findUniqueOrThrow({ where: { jobberQuoteId: "q2" }, include: { lines: true } });
  assert.deepEqual([q2.totalCents, q2.lines.length, q2.lines[0].qtyHundredths], [33900, 1, 300]);
  assert.deepEqual(status.state?.counts.invoices, { updated: 2 });
  assert.deepEqual(status.state?.counts.quotes, { updated: 1 });

  // Quotes are now run from the CRM: Jobber no longer changes the quotes that are here.
  const { setModuleSource } = await import("../lib/crm/settings");
  await setModuleSource(db, "quotes", "crm", "test");
  d.quotes[1].title = "Renamed in Jobber";
  status = await runImport(d);
  assert.equal((await db.crmQuote.findUniqueOrThrow({ where: { jobberQuoteId: "q2" } })).title, "Fall cleanup");
  await setModuleSource(db, "quotes", "jobber", "test");
});

test("a visit removed in Jobber leaves the schedule here; finished ones stay", { skip }, async () => {
  const { cancelVanishedVisits } = await import("../lib/crm/jobber-work");
  const { torontoDay } = await import("../lib/crm/quote-shared");
  // Nothing vanished: every staged visit was seen after this moment.
  assert.equal(await cancelVanishedVisits(db, new Date(Date.now() - 3_600_000 * 24 * 365), torontoDay()), 0);
  // This run did not see any of them (they were last read before it began).
  assert.equal(await cancelVanishedVisits(db, new Date(Date.now() + 60_000), torontoDay()), 1);
  assert.equal((await db.crmVisit.findUniqueOrThrow({ where: { jobberVisitId: "v2" } })).status, "cancelled");
  assert.equal((await db.crmVisit.findUniqueOrThrow({ where: { jobberVisitId: "v1" } })).status, "completed");
});

test("reports and the client page count each Jobber record once", { skip }, async () => {
  const { loadInvoiceRows, loadQuoteRows } = await import("../lib/crm/reports");
  const { stagedWorkFor } = await import("../lib/crm/jobber-import");
  // Still on Jobber: the numbers come from Jobber's copy alone, as before.
  const onJobber = await loadInvoiceRows(db, "jobber");
  assert.equal(onJobber.rows.length, 4, "the four Jobber invoices that were sent (the written-off one still counts as billed there)");
  // On the CRM: the same invoices are CRM invoices now and the old copy adds nothing on top.
  const onCrm = await loadInvoiceRows(db, "crm");
  assert.equal(onCrm.history, 0);
  assert.equal(onCrm.rows.length, 4, "three live ones from Jobber plus the one made here; the written-off one is void and adds nothing");
  assert.equal((await loadQuoteRows(db, "crm")).length, (await db.crmQuote.count({ where: { sentAt: { not: null } } })));
  // Only the one visit that could not come over (its job is not in Jobber's data) is still shown as a Jobber copy.
  assert.deepEqual((await stagedWorkFor(db, "c1")).map((w) => w.jobberId), ["v3"]);
  // The client page lists the records now held in the CRM, each opening its own page.
  const { crmWorkFor } = await import("../lib/crm/client-work");
  const pat = await db.customer.findFirstOrThrow({ where: { jobberClientId: "c1" } });
  const held = await crmWorkFor(db, pat.id);
  for (const kind of ["quote", "job", "visit", "invoice"]) assert.ok(held.some((w) => w.kind === kind), `the client's ${kind}s are listed`);
  assert.ok(held.every((w) => w.href.startsWith("/admin/crm/")));
  const half = held.find((w) => w.kind === "invoice" && w.number === "121");
  assert.equal(half?.balanceCents, 40000, "what is still owed on it (an earlier test took its payment back in Jobber)");
  // A job Jobber priced with no items listed carries its price on one line, never $0.
  const snow = await db.crmJob.findFirstOrThrow({ where: { jobberJobId: "j2" }, include: { lines: true } });
  assert.equal(snow.lines.length, 1);
  assert.equal(snow.lines[0].unitPriceCents, 67800);
});
