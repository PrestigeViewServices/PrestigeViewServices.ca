import "./fixtures/crm-on";
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import type { Senders } from "../lib/crm/messaging";

/**
 * Database tests for invoices, payments, client credit, deposits, payment
 * schedules and card payments. They need a THROWAWAY Postgres whose name ends
 * in "_test". Everyone is made up; the senders and Stripe are fakes, so
 * nothing leaves this machine.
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
let n = 0;

before(async () => {
  if (!usable) return;
  process.env.DATABASE_URL = url;
  process.env.CRM_LINK_SECRET = "test-only-link-secret-0123456789";
  process.env.NEXT_PUBLIC_SITE_URL = "https://example.test";
  delete process.env.OWNER_NOTIFY_EMAIL;
  delete process.env.OWNER_NOTIFY_PHONE;
  db = new PrismaClient({ datasources: { db: { url } } });
});
beforeEach(async () => {
  if (!usable) return;
  sent.length = 0;
  await db.$executeRawUnsafe('TRUNCATE "Customer", "CrmSmsOptOut", "Crew", "JobberRecord", "CrmSetting", "CrmOutbox", "CrmThread", "CrmTemplate", "CrmReminderRule", "AdminNotification", "ActivityLog" RESTART IDENTITY CASCADE');
});
after(async () => {
  await db?.$disconnect();
});

async function goLive() {
  const { setMessagingMode } = await import("../lib/crm/messaging");
  const { setModuleSource } = await import("../lib/crm/settings");
  await setMessagingMode(db, "live");
  await setModuleSource(db, "invoices", "crm");
}

async function client(extra: Record<string, unknown> = {}) {
  n++;
  const c = await db.customer.create({
    data: { firstName: "Jordan", lastName: `Sample${n}`, phone: `613-555-01${String(n % 100).padStart(2, "0")}`, email: `jordan${n}@example.com`, status: "active", smsConsent: "granted", properties: { create: { streetAddress: `${100 + n} Example Maple Dr`, city: "Petawawa" } }, ...extra },
    include: { properties: true },
  });
  return c;
}

/** A per-visit job with completed visits, each carrying one taxable $60 line. */
async function jobWithVisits(c: Awaited<ReturnType<typeof client>>, days: string[], billing: "per_visit" | "fixed" = "per_visit") {
  const { createJob } = await import("../lib/crm/jobs");
  const jobId = await createJob(db, OWNER, { customerId: c.id });
  await db.crmJob.update({ where: { id: jobId }, data: { division: "lawn", title: "Weekly lawn mowing", billing, status: "active" } });
  await db.crmJobLine.create({ data: { jobId, sort: 0, name: "Lawn mowing", qtyHundredths: 100, unitPriceCents: 6000, unitCostCents: 0, taxable: true } });
  const visits = [];
  for (const date of days) {
    visits.push(await db.crmVisit.create({
      data: {
        jobId, customerId: c.id, propertyId: c.properties[0].id, date, title: "Weekly lawn mowing", status: "completed", completedAt: new Date(`${date}T18:00:00Z`),
        subtotalCents: billing === "fixed" ? 0 : 6000,
        lines: billing === "fixed" ? undefined : { create: { sort: 0, name: "Lawn mowing", qtyHundredths: 100, unitPriceCents: 6000, unitCostCents: 0, taxable: true } },
      },
    }));
  }
  return { jobId, visits };
}

async function sentInvoice(c: Awaited<ReturnType<typeof client>>, days = ["2027-06-03"]) {
  const inv = await import("../lib/crm/invoices");
  const { visits } = await jobWithVisits(c, days);
  const id = await inv.invoiceFromVisits(db, OWNER, visits.map((v) => v.id));
  await inv.markInvoiceSent(db, OWNER, id);
  return id;
}

const get = (id: string) => db.crmInvoice.findUniqueOrThrow({ where: { id }, include: { lines: true, payments: true } });

test("invoice from visits: one draft, numbered, totals with HST, visits claimed once", { skip }, async () => {
  const inv = await import("../lib/crm/invoices");
  const c = await client();
  const { visits, jobId } = await jobWithVisits(c, ["2027-06-03", "2027-06-10"]);
  const id = await inv.invoiceFromVisits(db, OWNER, visits.map((v) => v.id));
  const i = await get(id);
  assert.equal(i.status, "draft");
  assert.equal(i.number, 1);
  assert.equal(i.jobId, jobId);
  assert.equal(i.lines.length, 2);
  assert.equal(i.subtotalCents, 12000);
  assert.equal(i.taxCents, 1560);
  assert.equal(i.totalCents, 13560);
  assert.equal(i.dueDate, i.issueDate); // residential: due on receipt
  // The same visits cannot be invoiced twice.
  await assert.rejects(inv.invoiceFromVisits(db, OWNER, [visits[0].id]), /already on an invoice/);
  // Numbers keep counting up.
  const other = await client();
  const second = await sentInvoice(other);
  assert.equal((await get(second)).number, 2);
});

test("invoice numbers start where the owner says, and never collide", { skip }, async () => {
  const inv = await import("../lib/crm/invoices");
  const { setSetting } = await import("../lib/crm/settings");
  await setSetting(db, "billing.settings", { startNumber: 5000 }, "test");
  const c = await client();
  const ids = await Promise.all([inv.createInvoice(db, OWNER, c.id), inv.createInvoice(db, OWNER, c.id), inv.createInvoice(db, OWNER, c.id)]);
  const numbers = (await db.crmInvoice.findMany({ where: { id: { in: ids } }, select: { number: true } })).map((x) => x.number).sort();
  assert.deepEqual(numbers, [5000, 5001, 5002]);
});

test("only completed, uninvoiced, same-client, per-visit work can be invoiced", { skip }, async () => {
  const inv = await import("../lib/crm/invoices");
  const a = await client();
  const b = await client();
  const ja = await jobWithVisits(a, ["2027-06-03"]);
  const jb = await jobWithVisits(b, ["2027-06-03"]);
  await assert.rejects(inv.invoiceFromVisits(db, OWNER, [ja.visits[0].id, jb.visits[0].id]), /different clients/);
  await db.crmVisit.update({ where: { id: ja.visits[0].id }, data: { status: "scheduled" } });
  await assert.rejects(inv.invoiceFromVisits(db, OWNER, [ja.visits[0].id]), /Only completed/);
  const fixed = await jobWithVisits(a, ["2027-06-05"], "fixed");
  await assert.rejects(inv.invoiceFromVisits(db, OWNER, [fixed.visits[0].id]), /fixed-price/);
  assert.equal(await db.crmInvoice.count(), 0);
});

test("fixed-price job: billed once from the job; a second invoice is refused until the first is void", { skip }, async () => {
  const inv = await import("../lib/crm/invoices");
  const c = await client();
  const { jobId } = await jobWithVisits(c, ["2027-06-03"], "fixed");
  const id = await inv.invoiceFromJob(db, OWNER, jobId);
  assert.equal((await get(id)).totalCents, 6780);
  await assert.rejects(inv.invoiceFromJob(db, OWNER, jobId), /already has an invoice/);
  await inv.markInvoiceSent(db, OWNER, id);
  await inv.voidInvoice(db, OWNER, id, "Wrong price");
  const again = await inv.invoiceFromJob(db, OWNER, jobId);
  assert.notEqual(again, id);
});

test("batch invoicing: one draft per chosen client, covering all their waiting visits", { skip }, async () => {
  const inv = await import("../lib/crm/invoices");
  const a = await client();
  const b = await client();
  const c = await client();
  await jobWithVisits(a, ["2027-06-03", "2027-06-10"]);
  await jobWithVisits(b, ["2027-06-04"]);
  await jobWithVisits(c, ["2027-06-04"]);
  const waiting = await inv.billableByClient(db);
  assert.equal(waiting.length, 3);
  assert.equal(waiting.find((w) => w.customerId === a.id)?.subtotalCents, 12000);
  const r = await inv.batchInvoices(db, OWNER, [a.id, b.id]);
  assert.deepEqual(r, { made: 2, failed: [] });
  assert.equal(await db.crmInvoice.count({ where: { status: "draft" } }), 2);
  assert.equal((await inv.billableByClient(db)).map((w) => w.customerId).join(), c.id);
});

test("a sent invoice is locked; a draft can be edited", { skip }, async () => {
  const inv = await import("../lib/crm/invoices");
  const c = await client();
  const id = await inv.createInvoice(db, OWNER, c.id);
  const input = { title: "Spring cleanup", issueDate: "2027-05-01", dueDate: "2027-05-15", message: "", terms: "" };
  await inv.saveInvoice(db, OWNER, id, input, [{ name: "Spring cleanup", qtyHundredths: 100, unitPriceCents: 25000, taxable: true }]);
  assert.equal((await get(id)).totalCents, 28250);
  await assert.rejects(inv.saveInvoice(db, OWNER, id, { ...input, dueDate: "2027-04-01" }, [{ name: "x", qtyHundredths: 100, unitPriceCents: 100, taxable: true }]));
  await inv.markInvoiceSent(db, OWNER, id);
  await assert.rejects(inv.saveInvoice(db, OWNER, id, input, [{ name: "Changed", qtyHundredths: 100, unitPriceCents: 100, taxable: true }]), /locked/);
  assert.equal((await get(id)).totalCents, 28250);
});

test("partial payment, then the rest: partly paid, then paid, with every payment kept", { skip }, async () => {
  const inv = await import("../lib/crm/invoices");
  const c = await client();
  const id = await sentInvoice(c); // $67.80
  await inv.logManualPayment(db, OWNER, { customerId: c.id, invoiceId: id }, { amountCents: 2000, method: "etransfer", reference: "CA1234", note: "", receivedOn: "2026-06-04" });
  let i = await get(id);
  assert.equal(i.status, "partial");
  assert.equal(i.paidCents, 2000);
  assert.equal(i.paidAt, null);
  await inv.logManualPayment(db, OWNER, { customerId: c.id, invoiceId: id }, { amountCents: 4780, method: "cash", reference: "", note: "", receivedOn: "2026-06-06" });
  i = await get(id);
  assert.equal(i.status, "paid");
  assert.equal(i.paidCents, 6780);
  assert.ok(i.paidAt);
  assert.equal(i.payments.length, 2);
  assert.equal(await inv.creditBalance(db, c.id), 0);
});

test("overpayment: the invoice is paid and the extra becomes client credit, usable on the next invoice", { skip }, async () => {
  const inv = await import("../lib/crm/invoices");
  const c = await client();
  const id = await sentInvoice(c); // $67.80
  const r = await inv.logManualPayment(db, OWNER, { customerId: c.id, invoiceId: id }, { amountCents: 10000, method: "cheque", reference: "#204", note: "", receivedOn: "2026-06-04" });
  assert.equal(r.appliedCents, 6780);
  assert.equal(r.creditCents, 3220);
  assert.equal((await get(id)).status, "paid");
  assert.equal(await inv.creditBalance(db, c.id), 3220);

  const next = await sentInvoice(c, ["2027-06-10"]);
  assert.equal(await inv.applyCredit(db, OWNER, next), 3220);
  const i = await get(next);
  assert.equal(i.status, "partial");
  assert.equal(i.paidCents, 3220);
  assert.equal(i.payments[0].method, "credit");
  assert.equal(await inv.creditBalance(db, c.id), 0);
  await assert.rejects(inv.applyCredit(db, OWNER, next), /no credit/);
});

test("deposit: paying it becomes credit that comes off the final invoice", { skip }, async () => {
  const inv = await import("../lib/crm/invoices");
  const c = await client();
  const { jobId, visits } = await jobWithVisits(c, ["2027-06-03"]);
  const dep = await inv.depositInvoice(db, OWNER, jobId, 3000);
  let d = await get(dep);
  assert.equal(d.kind, "deposit");
  assert.equal(d.taxCents, 0);
  assert.equal(d.totalCents, 3000);
  await inv.markInvoiceSent(db, OWNER, dep);
  await inv.logManualPayment(db, OWNER, { customerId: c.id, invoiceId: dep }, { amountCents: 3000, method: "etransfer", reference: "", note: "", receivedOn: "2026-06-01" });
  d = await get(dep);
  assert.equal(d.status, "paid");
  assert.equal(await inv.creditBalance(db, c.id), 3000);
  // Credit cannot be used to pay a deposit.
  const dep2 = await inv.depositInvoice(db, OWNER, jobId, 1000);
  await inv.markInvoiceSent(db, OWNER, dep2);
  await assert.rejects(inv.applyCredit(db, OWNER, dep2), /deposit/);

  const fin = await inv.invoiceFromVisits(db, OWNER, [visits[0].id]);
  await inv.markInvoiceSent(db, OWNER, fin);
  assert.equal(await inv.applyCredit(db, OWNER, fin), 3000);
  const f = await get(fin);
  assert.equal(f.totalCents - f.paidCents, 3780); // $67.80 less the $30 deposit
  assert.equal(await inv.creditBalance(db, c.id), 0);
});

test("money with no invoice is kept as client credit", { skip }, async () => {
  const inv = await import("../lib/crm/invoices");
  const c = await client();
  const r = await inv.logManualPayment(db, OWNER, { customerId: c.id }, { amountCents: 5000, method: "cash", reference: "", note: "Paid ahead", receivedOn: "2026-06-01" });
  assert.equal(r.appliedCents, 0);
  assert.equal(await inv.creditBalance(db, c.id), 5000);
  await assert.rejects(inv.adjustCredit(db, OWNER, c.id, -6000, "too much"), /more credit than/);
  await inv.adjustCredit(db, OWNER, c.id, -5000, "Returned in cash");
  assert.equal(await inv.creditBalance(db, c.id), 0);
});

test("two payments at the same moment are both counted, exactly once each", { skip }, async () => {
  const inv = await import("../lib/crm/invoices");
  const c = await client();
  const id = await sentInvoice(c); // $67.80
  const pay = (amountCents: number) => inv.logManualPayment(db, OWNER, { customerId: c.id, invoiceId: id }, { amountCents, method: "cash", reference: "", note: "", receivedOn: "2026-06-04" });
  await Promise.all([pay(4000), pay(4000)]);
  const i = await get(id);
  assert.equal(i.paidCents, 6780);
  assert.equal(i.status, "paid");
  assert.equal(await inv.creditBalance(db, c.id), 1220); // 80.00 received, 67.80 owed
});

test("void: only with nothing paid; frees the visits and cancels the pay link", { skip }, async () => {
  const inv = await import("../lib/crm/invoices");
  const { invoicePath, checkInvoiceToken, parseSlug } = await import("../lib/crm/links");
  const c = await client();
  const { visits } = await jobWithVisits(c, ["2027-06-03"]);
  const id = await inv.invoiceFromVisits(db, OWNER, [visits[0].id]);
  await inv.markInvoiceSent(db, OWNER, id);
  const link = parseSlug(invoicePath(id, 0)!.replace("/pay/", ""))!;
  await inv.logManualPayment(db, OWNER, { customerId: c.id, invoiceId: id }, { amountCents: 1000, method: "cash", reference: "", note: "", receivedOn: "2026-06-04" });
  await assert.rejects(inv.voidInvoice(db, OWNER, id, "oops"), /payments on it/);
  const p = await db.crmPayment.findFirstOrThrow({ where: { invoiceId: id } });
  await inv.recordRefund(db, OWNER, p.id, 1000, "Entered by mistake");
  await inv.voidInvoice(db, OWNER, id, "Duplicate");
  const i = await get(id);
  assert.equal(i.status, "void");
  assert.equal(checkInvoiceToken(id, i.linkVersion, link.token), false);
  assert.equal((await db.crmVisit.findUniqueOrThrow({ where: { id: visits[0].id } })).invoiceId, null);
  // The work can be invoiced again.
  await inv.invoiceFromVisits(db, OWNER, [visits[0].id]);
});

test("refund: a new negative row; the invoice opens up again and nothing is refunded twice", { skip }, async () => {
  const inv = await import("../lib/crm/invoices");
  const c = await client();
  const id = await sentInvoice(c); // $67.80
  await inv.logManualPayment(db, OWNER, { customerId: c.id, invoiceId: id }, { amountCents: 8000, method: "etransfer", reference: "", note: "", receivedOn: "2026-06-04" });
  const p = await db.crmPayment.findFirstOrThrow({ where: { invoiceId: id } });
  assert.equal(await inv.creditBalance(db, c.id), 1220);
  // The first $12.20 back comes out of the credit, not the invoice.
  await inv.recordRefund(db, OWNER, p.id, 1220, "Overpaid");
  assert.equal(await inv.creditBalance(db, c.id), 0);
  assert.equal((await get(id)).status, "paid");
  await inv.recordRefund(db, OWNER, p.id, 2000, "Goodwill");
  const i = await get(id);
  assert.equal(i.paidCents, 4780);
  assert.equal(i.status, "partial");
  assert.equal(i.paidAt, null);
  await assert.rejects(inv.recordRefund(db, OWNER, p.id, 5000, "too much"), /left to refund/);
  const original = await db.crmPayment.findUniqueOrThrow({ where: { id: p.id } });
  assert.equal(original.amountCents, 8000); // never edited
  assert.equal(await db.crmPayment.count({ where: { refundOfId: p.id } }), 2);
});

test("sending: staff press sends in live mode; test mode goes to the owner only; a void invoice cannot be sent", { skip }, async () => {
  const inv = await import("../lib/crm/invoices");
  const c = await client();
  const { visits } = await jobWithVisits(c, ["2027-06-03"]);
  const id = await inv.invoiceFromVisits(db, OWNER, [visits[0].id]);
  // Test mode (the default): nothing reaches the client.
  const first = await inv.sendInvoice(db, OWNER, id, { email: true, sms: true }, { senders, now: new Date("2027-06-04T15:00:00Z") });
  assert.equal(first.queued, 2);
  assert.equal(sent.filter((m) => m.to === c.email || m.to === c.phone).length, 0);
  assert.equal((await get(id)).status, "sent");
  await goLive();
  sent.length = 0;
  await inv.sendInvoice(db, OWNER, id, { email: true, sms: false }, { senders, now: new Date("2027-06-04T15:05:00Z") });
  const mail = sent.find((m) => m.to === c.email);
  assert.ok(mail, "the client gets the email in live mode");
  assert.match(mail!.text, /https:\/\/example\.test\/pay\/[a-z0-9]+-[A-Za-z0-9_-]{22}/);
  assert.match(mail!.text, /\$67\.80/);
  // An invoice is a service text: no opt-in on file is fine...
  await db.customer.update({ where: { id: c.id }, data: { smsConsent: "unknown" } });
  sent.length = 0;
  const u = await inv.sendInvoice(db, OWNER, id, { email: false, sms: true }, { senders, now: new Date("2027-06-04T15:08:00Z") });
  assert.equal(u.queued, 1);
  assert.equal(sent.filter((m) => m.channel === "sms").length, 1, "the text reaches a client with no opt-in on file");
  // ...but a client who replied STOP gets no text.
  await db.customer.update({ where: { id: c.id }, data: { smsConsent: "revoked" } });
  const r = await inv.sendInvoice(db, OWNER, id, { email: false, sms: true }, { senders, now: new Date("2027-06-04T15:10:00Z") });
  assert.equal(r.queued, 0);
  assert.match(r.note, /replied STOP/);
});

test("receipts go out only when the owner has switched them on", { skip }, async () => {
  const inv = await import("../lib/crm/invoices");
  const { setAutomation } = await import("../lib/crm/reminders");
  await goLive();
  const c = await client();
  const id = await sentInvoice(c);
  const pay = (amountCents: number) => inv.logManualPayment(db, OWNER, { customerId: c.id, invoiceId: id }, { amountCents, method: "cash", reference: "", note: "", receivedOn: "2026-06-04" }, { senders });
  await pay(1000);
  assert.equal(sent.length, 0);
  await setAutomation(db, "payment_receipt", true, "test");
  await pay(2000);
  const receipt = sent.find((m) => m.to === c.email);
  assert.ok(receipt);
  assert.match(receipt!.text, /\$20\.00/);
  assert.match(receipt!.text, /\$37\.80/); // what is still owed
});

test("overdue reminders: off by default; when on, one per step, never repeated, none once paid", { skip }, async () => {
  const inv = await import("../lib/crm/invoices");
  const { setAutomation } = await import("../lib/crm/reminders");
  await goLive();
  const c = await client();
  const id = await sentInvoice(c);
  await db.crmInvoice.update({ where: { id }, data: { dueDate: "2027-06-01" } });
  const day = (d: string) => new Date(`${d}T15:00:00Z`);
  assert.deepEqual(await inv.runOverdueReminders(db, day("2027-06-10")), { on: false, checked: 0, queued: 0 });
  await setAutomation(db, "invoice_reminder", true, "test");
  assert.equal((await inv.runOverdueReminders(db, day("2027-06-03"))).queued, 0); // 2 days late: too early
  assert.equal((await inv.runOverdueReminders(db, day("2027-06-04"))).queued, 1); // 3 days late
  assert.equal((await inv.runOverdueReminders(db, day("2027-06-04"))).queued, 0); // same day again
  assert.equal((await inv.runOverdueReminders(db, day("2027-06-05"))).queued, 0);
  assert.equal((await inv.runOverdueReminders(db, day("2027-06-11"))).queued, 1); // 10 days late
  await inv.logManualPayment(db, OWNER, { customerId: c.id, invoiceId: id }, { amountCents: 6780, method: "cash", reference: "", note: "", receivedOn: "2026-06-12" });
  assert.equal((await inv.runOverdueReminders(db, day("2027-06-23"))).queued, 0);
  assert.equal(await db.crmOutbox.count({ where: { kind: "invoice_overdue" } }), 2);
});

test("payment schedule: drafts are made ahead of the due date, once each, and never sent on their own", { skip }, async () => {
  const inv = await import("../lib/crm/invoices");
  const c = await client();
  const { jobId } = await jobWithVisits(c, [], "fixed");
  await inv.saveInstallments(db, OWNER, jobId, [
    { label: "Snow season: November", dueDate: "2027-11-01", amountCents: 20000, taxable: true },
    { label: "Snow season: December", dueDate: "2027-12-01", amountCents: 20000, taxable: true },
    { label: "Snow season: January", dueDate: "2028-01-01", amountCents: 20000, taxable: true },
  ]);
  const day = (d: string) => new Date(`${d}T15:00:00Z`);
  assert.equal((await inv.runInstallments(db, day("2027-10-20"))).drafted, 0); // 12 days ahead: too early
  assert.equal((await inv.runInstallments(db, day("2027-10-25"))).drafted, 1); // 7 days ahead
  assert.equal((await inv.runInstallments(db, day("2027-10-26"))).drafted, 0);
  const first = await db.crmInvoice.findFirstOrThrow({ where: { jobId } });
  assert.equal(first.status, "draft");
  assert.equal(first.totalCents, 22600);
  assert.equal(first.dueDate, "2027-11-01");
  assert.equal(await db.crmOutbox.count(), 0);
  // A job on a schedule is not also billed in one piece.
  await assert.rejects(inv.invoiceFromJob(db, OWNER, jobId), /payment schedule/);
  // Changing the schedule keeps what was already invoiced.
  await inv.saveInstallments(db, OWNER, jobId, [{ label: "Snow season: balance", dueDate: "2027-12-15", amountCents: 40000, taxable: true }]);
  const rows = await db.crmInstallment.findMany({ where: { jobId }, orderBy: { sort: "asc" } });
  assert.deepEqual(rows.map((r) => r.status), ["invoiced", "scheduled"]);
  // Voiding the invoice puts the instalment back on the schedule.
  await inv.markInvoiceSent(db, OWNER, first.id);
  await inv.voidInvoice(db, OWNER, first.id, "Client moved");
  assert.equal((await db.crmInstallment.findFirstOrThrow({ where: { jobId, sort: 0 } })).status, "scheduled");
});

test("card payments: Stripe's message is counted once however many times it arrives; refunds follow", { skip }, async () => {
  const inv = await import("../lib/crm/invoices");
  const { handleStripeEvent } = await import("../lib/crm/stripe");
  const c = await client();
  const id = await sentInvoice(c); // $67.80
  const paid = { id: "evt_1", type: "payment_intent.succeeded", data: { object: { id: "pi_test_1", amount_received: 6780, currency: "cad", metadata: { invoiceId: id } } } };
  assert.equal((await handleStripeEvent(db, paid)).note, "recorded");
  assert.equal((await handleStripeEvent(db, paid)).note, "already recorded");
  // The checkout message for the same payment changes nothing either.
  const session = { id: "evt_2", type: "checkout.session.completed", data: { object: { id: "cs_test_1", payment_status: "paid", payment_intent: "pi_test_1", amount_total: 6780, currency: "cad", client_reference_id: id, metadata: { invoiceId: id } } } };
  assert.equal((await handleStripeEvent(db, session)).note, "already recorded");
  let i = await get(id);
  assert.equal(i.status, "paid");
  assert.equal(i.paidCents, 6780);
  assert.equal(i.payments.length, 1);
  assert.equal(i.payments[0].method, "card");

  // A partial refund in Stripe, delivered twice, then a further refund (Stripe reports the running total).
  const refund = (total: number) => ({ id: `evt_r${total}`, type: "charge.refunded", data: { object: { id: "ch_test_1", payment_intent: "pi_test_1", amount_refunded: total } } });
  assert.equal((await handleStripeEvent(db, refund(2000))).note, "refund recorded");
  assert.equal((await handleStripeEvent(db, refund(2000))).note, "already recorded");
  assert.equal((await handleStripeEvent(db, refund(6780))).note, "refund recorded");
  i = await get(id);
  assert.equal(i.paidCents, 0);
  assert.equal(i.status, "sent");
  // Someone else's payment, a foreign currency, an unknown message: nothing recorded.
  assert.equal((await handleStripeEvent(db, { type: "payment_intent.succeeded", data: { object: { id: "pi_x", amount_received: 500, currency: "cad", metadata: {} } } })).handled, false);
  assert.equal((await handleStripeEvent(db, { type: "payment_intent.succeeded", data: { object: { id: "pi_y", amount_received: 500, currency: "usd", metadata: { invoiceId: id } } } })).handled, false);
  assert.equal((await handleStripeEvent(db, { type: "customer.created", data: { object: {} } })).handled, false);
  assert.equal(await db.crmPayment.count({ where: { amountCents: { gt: 0 } } }), 1);
  assert.equal(await inv.creditBalance(db, c.id), 0);
});

test("a card payment for an invoice voided in the meantime is kept as client credit, not lost", { skip }, async () => {
  const inv = await import("../lib/crm/invoices");
  const { handleStripeEvent } = await import("../lib/crm/stripe");
  const c = await client();
  const id = await sentInvoice(c);
  await inv.voidInvoice(db, OWNER, id, "Reissued");
  await handleStripeEvent(db, { type: "payment_intent.succeeded", data: { object: { id: "pi_late", amount_received: 6780, currency: "cad", metadata: { invoiceId: id } } } });
  assert.equal((await get(id)).status, "void");
  assert.equal(await inv.creditBalance(db, c.id), 6780);
});

test("checkout: asks Stripe for the balance in CAD, tied to the invoice; a saved card is charged and recorded once", { skip }, async () => {
  const inv = await import("../lib/crm/invoices");
  const stripe = await import("../lib/crm/stripe");
  process.env.STRIPE_SECRET_KEY = "sk_test_not_a_real_key";
  const calls: { url: string; method: string; body: string }[] = [];
  const fake = (async (u: string | URL | Request, init?: RequestInit) => {
    const urlStr = String(u);
    calls.push({ url: urlStr, method: init?.method ?? "GET", body: String(init?.body ?? "") });
    const json = (o: unknown) => new Response(JSON.stringify(o), { status: 200 });
    if (urlStr.endsWith("/customers")) return json({ id: "cus_test_1" });
    if (urlStr.includes("/payment_methods")) return json({ data: [{ id: "pm_test_1", card: { brand: "visa", last4: "4242", exp_month: 4, exp_year: 2030 } }] });
    if (urlStr.endsWith("/checkout/sessions")) return json({ id: "cs_test_1", url: "https://checkout.stripe.test/pay/cs_test_1" });
    if (urlStr.endsWith("/payment_intents")) return json({ id: "pi_card_1", status: "succeeded", amount_received: 4780 });
    return new Response(JSON.stringify({ error: { message: "unexpected" } }), { status: 400 });
  }) as typeof fetch;
  try {
    const c = await client();
    const id = await sentInvoice(c); // $67.80
    await inv.logManualPayment(db, OWNER, { customerId: c.id, invoiceId: id }, { amountCents: 2000, method: "cash", reference: "", note: "", receivedOn: "2026-06-04" });
    const urlOut = await stripe.createCheckout(db, id, { saveCard: true, fetcher: fake });
    assert.equal(urlOut, "https://checkout.stripe.test/pay/cs_test_1");
    const body = new URLSearchParams(calls.find((x) => x.url.endsWith("/checkout/sessions"))!.body);
    assert.equal(body.get("line_items[0][price_data][unit_amount]"), "4780"); // the balance, not the total
    assert.equal(body.get("line_items[0][price_data][currency]"), "cad");
    assert.equal(body.get("payment_intent_data[metadata][invoiceId]"), id);
    assert.equal(body.get("payment_intent_data[setup_future_usage]"), "off_session");
    assert.equal(body.get("customer"), "cus_test_1");
    assert.equal((await db.customer.findUniqueOrThrow({ where: { id: c.id } })).stripeCustomerId, "cus_test_1");

    await assert.rejects(stripe.chargeSavedCard(db, OWNER, id, "pm_someone_else", { fetcher: fake }), /not on this client's file/);
    await stripe.chargeSavedCard(db, OWNER, id, "pm_test_1", { fetcher: fake });
    let i = await get(id);
    assert.equal(i.status, "paid");
    // Stripe's message about the same charge arrives afterwards: not counted again.
    await stripe.handleStripeEvent(db, { type: "payment_intent.succeeded", data: { object: { id: "pi_card_1", amount_received: 4780, currency: "cad", metadata: { invoiceId: id } } } });
    i = await get(id);
    assert.equal(i.paidCents, 6780);
    assert.equal(i.payments.length, 2);
    await assert.rejects(stripe.createCheckout(db, id, { fetcher: fake }), /already paid/);
  } finally {
    delete process.env.STRIPE_SECRET_KEY;
  }
});

test("receivables: what is owed and what is past due", { skip }, async () => {
  const inv = await import("../lib/crm/invoices");
  const a = await client();
  const b = await client();
  const one = await sentInvoice(a);
  const two = await sentInvoice(b);
  await db.crmInvoice.update({ where: { id: one }, data: { dueDate: "2027-06-01" } });
  await db.crmInvoice.update({ where: { id: two }, data: { dueDate: "2027-07-01" } });
  await inv.logManualPayment(db, OWNER, { customerId: a.id, invoiceId: one }, { amountCents: 2000, method: "cash", reference: "", note: "", receivedOn: "2026-06-04" });
  await inv.createInvoice(db, OWNER, a.id);
  const r = await inv.receivables(db, "2027-06-15");
  assert.deepEqual(r, { openCents: 4780 + 6780, openCount: 2, overdueCents: 4780, overdueCount: 1, draftCount: 1 });
});

test("numbering: invoices here start above Jobber's highest number", { skip }, async () => {
  const inv = await import("../lib/crm/invoices");
  await db.jobberRecord.create({ data: { kind: "invoice", jobberId: "test-inv-1", data: { invoiceNumber: "1841" } } });
  await db.jobberRecord.create({ data: { kind: "invoice", jobberId: "test-inv-2", data: { invoiceNumber: "not a number" } } });
  assert.equal(await inv.jobberLastInvoiceNumber(db), 1841);
  const c = await client();
  const first = await inv.createInvoice(db, OWNER, c.id);
  assert.equal((await get(first)).number, 1842);
  const second = await inv.createInvoice(db, OWNER, c.id);
  assert.equal((await get(second)).number, 1843);
});
