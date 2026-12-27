import "./fixtures/crm-on";
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";

/**
 * Database tests for the reports: that each number is read from the right
 * place (the copy of Jobber's data, or the CRM's own tables). They need a
 * THROWAWAY Postgres whose name ends in "_test". Everyone is made up.
 */

const url = process.env.TEST_DATABASE_URL ?? "";
const dbName = url ? new URL(url).pathname.replace(/^\//, "") : "";
const usable = !!url && dbName.endsWith("_test");
const skip = usable ? false : url ? "TEST_DATABASE_URL must name a database ending in _test" : "TEST_DATABASE_URL not set";

let db: PrismaClient;
const OWNER = { name: "Test Owner", kind: "owner" as const };
let n = 0;

before(async () => {
  if (!usable) return;
  process.env.DATABASE_URL = url;
  process.env.CRM_LINK_SECRET = "test-only-link-secret-0123456789";
  db = new PrismaClient({ datasources: { db: { url } } });
});
beforeEach(async () => {
  if (!usable) return;
  await db.$executeRawUnsafe('TRUNCATE "Customer", "CrmSmsOptOut", "Crew", "JobberRecord", "CrmSetting", "CrmOutbox", "CrmThread", "AdminNotification", "ActivityLog" RESTART IDENTITY CASCADE');
});
after(async () => {
  await db?.$disconnect();
});

async function client(extra: Record<string, unknown> = {}) {
  n++;
  return db.customer.create({
    data: { firstName: "Robin", lastName: `Sample${n}`, email: `robin${n}@example.com`, status: "active", properties: { create: { streetAddress: `${200 + n} Example Birch Rd`, city: "Pembroke" } }, ...extra },
    include: { properties: true },
  });
}

const jobber = (kind: string, jobberId: string, clientJobberId: string, data: Record<string, unknown>) => db.jobberRecord.create({ data: { kind, jobberId, clientJobberId, data: data as object } });

test("while Invoices is on Jobber, revenue and receivables come from the Jobber copy", { skip }, async () => {
  const { loadInvoiceRows, revenue, aging, periodFor } = await import("../lib/crm/reports");
  const c = await client({ jobberClientId: "jc-1" });
  await jobber("invoice", "ji-1", "jc-1", { invoiceNumber: "301", invoiceStatus: "paid", issuedDate: "2026-11-10", dueDate: "2026-11-10", amounts: { subtotal: 200, total: 226, invoiceBalance: 0 } });
  await jobber("invoice", "ji-2", "jc-1", { invoiceNumber: "302", invoiceStatus: "awaiting_payment", issuedDate: "2026-11-20T15:00:00Z", dueDate: "2026-11-25", amounts: { subtotal: 100, total: 113, invoiceBalance: 113 } });
  await jobber("invoice", "ji-3", "jc-1", { invoiceNumber: "303", invoiceStatus: "draft", issuedDate: "2026-11-21", amounts: { subtotal: 999, total: 999, invoiceBalance: 999 } });
  // No subtotal in the copy: the total is used and the page is told so.
  await jobber("invoice", "ji-4", "jc-unknown", { invoiceNumber: "304", invoiceStatus: "past_due", issuedDate: "2026-09-01", dueDate: "2026-09-15", amounts: { total: 56.5 } });

  const { rows, taxIncluded } = await loadInvoiceRows(db, "jobber");
  assert.equal(rows.length, 3);
  assert.equal(taxIncluded, 1);
  const mine = rows.filter((r) => r.client === c.id);
  assert.deepEqual(mine.map((r) => [r.date, r.subtotalCents, r.balanceCents]).sort(), [["2026-11-10", 20000, 0], ["2026-11-20", 10000, 11300]]);
  const stray = rows.find((r) => r.client === "jobber:jc-unknown");
  assert.deepEqual([stray?.subtotalCents, stray?.balanceCents], [5650, 5650]);

  const r = revenue(rows, periodFor("last_month", "2026-12-04"));
  assert.equal(r.invoicedCents, 30000);
  const a = aging(rows, "2026-12-04");
  assert.equal(a.totalCents, 16950);
  assert.equal(a.overdueCents, 16950);

  // After the switch the Jobber copy stays in as history: it still counts as past revenue, never as money owed.
  const after = await loadInvoiceRows(db, "crm");
  assert.equal(after.history, 3);
  assert.equal(revenue(after.rows, periodFor("last_month", "2026-12-04")).invoicedCents, 30000);
  assert.equal(aging(after.rows, "2026-12-04").totalCents, 0);
});

test("once Invoices is on the CRM, revenue is sent CRM invoices before tax; deposits and drafts are left out", { skip }, async () => {
  const inv = await import("../lib/crm/invoices");
  const { createJob } = await import("../lib/crm/jobs");
  const { loadInvoiceRows, collected, loadTimedVisits, crewHours, bookedWork, periodFor } = await import("../lib/crm/reports");
  const { torontoDay } = await import("../lib/crm/quote-shared");
  const today = torontoDay();
  const c = await client();
  const crew = await db.crew.create({ data: { name: "Sample Crew A" } });
  const jobId = await createJob(db, OWNER, { customerId: c.id });
  await db.crmJob.update({ where: { id: jobId }, data: { division: "lawn", title: "Weekly lawn mowing", billing: "per_visit", status: "active" } });
  const visit = (status: string, date: string | null, extra: Record<string, unknown> = {}) =>
    db.crmVisit.create({ data: { jobId, customerId: c.id, propertyId: c.properties[0].id, date, title: "Weekly lawn mowing", status, subtotalCents: 6000, lines: { create: { sort: 0, name: "Lawn mowing", qtyHundredths: 100, unitPriceCents: 6000, unitCostCents: 0, taxable: true } }, ...extra } });
  const done = await visit("completed", today, { crewId: crew.id, completedAt: new Date(), timeEntries: { create: { startedAt: new Date("2026-06-01T14:00:00Z"), endedAt: new Date("2026-06-01T14:30:00Z"), people: 2 } } });
  const notBilled = await visit("completed", today, { completedAt: new Date() });
  await visit("scheduled", today);
  await visit("scheduled", null);

  const id = await inv.invoiceFromVisits(db, OWNER, [done.id]);
  await inv.createInvoice(db, OWNER, c.id); // a blank draft: not revenue
  assert.equal((await loadInvoiceRows(db, "crm")).rows.length, 0); // nothing sent yet
  await inv.markInvoiceSent(db, OWNER, id);
  await inv.recordPayment(db, OWNER, { customerId: c.id, invoiceId: id, amountCents: 3000, method: "cash" });
  const dep = await inv.depositInvoice(db, OWNER, jobId, 10000);
  await inv.markInvoiceSent(db, OWNER, dep);

  const { rows } = await loadInvoiceRows(db, "crm");
  assert.deepEqual(rows.map((r) => [r.client, r.subtotalCents, r.totalCents, r.balanceCents]), [[c.id, 6000, 6780, 3780]]);

  const p = periodFor("month", today);
  const money = await collected(db, p);
  assert.deepEqual([money.cents, money.count], [3000, 1]);

  // 30 minutes with two people is one crew hour: $60 an hour. The visit with no time logged is not counted.
  const hours = crewHours(await loadTimedVisits(db, p));
  assert.deepEqual([hours.visits, hours.timed, hours.minutes, hours.perHourCents], [2, 1, 60, 6000]);
  assert.equal(hours.byCrew[0].key, "Sample Crew A");

  const booked = await bookedWork(db, today);
  assert.deepEqual([booked.next7, booked.next7Cents], [1, 6000]);
  assert.deepEqual([booked.unscheduled, booked.unscheduledCents], [1, 6000]);
  assert.deepEqual([booked.notInvoiced, booked.notInvoicedCents], [1, 6000]);
  assert.ok(notBilled.id);
});

test("quote conversion follows the Quotes switch: Jobber's copy, or the CRM's own quotes", { skip }, async () => {
  const { loadQuoteRows } = await import("../lib/crm/reports");
  const c = await client({ jobberClientId: "jc-9" });
  await jobber("quote", "jq-1", "jc-9", { quoteNumber: "11", quoteStatus: "approved", sentAt: "2026-11-02T16:00:00Z", amounts: { subtotal: 500, total: 565 } });
  await jobber("quote", "jq-2", "jc-9", { quoteNumber: "12", quoteStatus: "awaiting_response", createdAt: "2026-11-05T16:00:00Z", amounts: { subtotal: 300, total: 339 } });
  await jobber("quote", "jq-3", "jc-9", { quoteNumber: "13", quoteStatus: "draft", amounts: { subtotal: 100, total: 113 } });
  await jobber("quote", "jq-4", "jc-9", { quoteNumber: "14", quoteStatus: "archived", sentAt: "2026-11-06T16:00:00Z", amounts: { subtotal: 80, total: 90.4 } });
  const fromJobber = await loadQuoteRows(db, "jobber");
  assert.deepEqual(fromJobber.map((q) => [q.client, q.sentOn, q.outcome, q.valueCents]).sort(), [[c.id, "2026-11-02", "won", 50000], [c.id, "2026-11-05", "open", 30000], [c.id, "2026-11-06", "lost", 8000]]);

  const mk = (status: string, sentAt: Date | null, subtotalCents: number) => db.crmQuote.create({ data: { customerId: c.id, title: "Sample quote", status, sentAt, subtotalCents, discountCents: 1000, totalCents: Math.round((subtotalCents - 1000) * 1.13) } });
  await mk("draft", null, 20000);
  await mk("sent", new Date("2026-11-10T16:00:00Z"), 20000);
  await mk("converted", new Date("2026-11-11T16:00:00Z"), 40000);
  await mk("archived", new Date("2026-11-12T16:00:00Z"), 30000);
  const fromCrm = await loadQuoteRows(db, "crm");
  // CRM quotes, plus the Jobber copy as history. A quote left waiting in Jobber counts as sent and not won.
  assert.deepEqual(fromCrm.map((q) => [q.sentOn, q.outcome, q.valueCents]).sort(), [
    ["2026-11-02", "won", 50000], ["2026-11-05", "lost", 30000], ["2026-11-06", "lost", 8000],
    ["2026-11-10", "open", 19000], ["2026-11-11", "won", 39000], ["2026-11-12", "lost", 29000],
  ]);
});

test("recurring jobs, client services and marketing spend load as the reports expect", { skip }, async () => {
  const { createJob } = await import("../lib/crm/jobs");
  const { loadRecurringJobs, recurring, loadClientServices, loadClientRows, saveMonthSpend, marketingSpend } = await import("../lib/crm/reports");
  const a = await client({ leadSource: " Google " });
  const b = await client({ status: "archived" });
  const job = async (customerId: string, data: Record<string, unknown>) => {
    const id = await createJob(db, OWNER, { customerId });
    await db.crmJob.update({ where: { id }, data: { status: "active", ...data } });
    return id;
  };
  await job(a.id, { kind: "recurring", repeat: "weekly", billing: "per_visit", division: "lawn", title: "Weekly lawn mowing", subtotalCents: 6000 });
  await job(a.id, { kind: "recurring", repeat: "weekly", billing: "fixed", division: "snow", title: "Snow season", subtotalCents: 85000 });
  await job(a.id, { kind: "one_off", billing: "per_visit", division: "exterior", title: "Window cleaning", subtotalCents: 30000 });
  await job(a.id, { kind: "recurring", repeat: "weekly", billing: "per_visit", division: "lawn", title: "Old mowing", subtotalCents: 5000, status: "archived" });
  await job(b.id, { kind: "one_off", billing: "per_visit", division: "exterior", title: "Gutter cleaning", subtotalCents: 20000 });

  const r = recurring(await loadRecurringJobs(db));
  assert.deepEqual([r.monthlyCents, r.perVisitJobs, r.contractCents, r.contractJobs], [26000, 1, 85000, 1]);

  // Archived clients are not cross-sell targets.
  assert.deepEqual(await loadClientServices(db, "2026-12-04"), [["Lawn mowing", "Window cleaning", "Snow removal"]]);
  // Work copied from Jobber counts too: live jobs, and jobs from the last 18 months. Old archived ones do not.
  const j = await client({ jobberClientId: "jc-5" });
  await jobber("job", "jj-1", "jc-5", { title: "Gutter cleaning", jobStatus: "archived", startAt: "2026-10-01T13:00:00Z" });
  await jobber("job", "jj-2", "jc-5", { title: "Holiday lights install", jobStatus: "archived", startAt: "2023-11-01T13:00:00Z" });
  await jobber("job", "jj-3", "jc-5", { title: "Weekly mowing", jobStatus: "active", startAt: "2024-05-01T13:00:00Z" });
  await jobber("job", "jj-4", "jc-nobody", { title: "Snow plowing", jobStatus: "active" });
  const all = await loadClientServices(db, "2026-12-04");
  assert.equal(all.length, 2);
  assert.ok(all.some((x) => x.join("|") === "Lawn mowing|Gutter cleaning"));
  assert.ok(j.id);

  const rows = await loadClientRows(db);
  assert.equal(rows.find((x) => x.id === a.id)?.source, "Google");

  await saveMonthSpend(db, "Test Owner", "2026-11", { Google: 25000, Facebook: 0 });
  await saveMonthSpend(db, "Test Owner", "2026-10", { "Door hanger": 9000 });
  assert.deepEqual(await marketingSpend(db), { "2026-11": { Google: 25000 }, "2026-10": { "Door hanger": 9000 } });
  await saveMonthSpend(db, "Test Owner", "2026-10", {});
  assert.deepEqual(await marketingSpend(db), { "2026-11": { Google: 25000 } });
  await assert.rejects(saveMonthSpend(db, "Test Owner", "2026-1", { Google: 1 }), /Pick a month/);
});
