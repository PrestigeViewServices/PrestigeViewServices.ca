import "./fixtures/crm-on";
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";

/**
 * The QuickBooks sync, against a FAKE QuickBooks (a function standing in for
 * fetch). Nothing leaves this machine and no real company is touched. It
 * needs a THROWAWAY Postgres whose name ends in "_test". Everyone is made up.
 */

const url = process.env.TEST_DATABASE_URL ?? "";
const dbName = url ? new URL(url).pathname.replace(/^\//, "") : "";
const usable = !!url && dbName.endsWith("_test");
const skip = usable ? false : url ? "TEST_DATABASE_URL must name a database ending in _test" : "TEST_DATABASE_URL not set";

let db: PrismaClient;
const OWNER = { name: "Test Owner", kind: "owner" as const };
const NO_SEND = { email: async () => ({ ok: true, id: "x" }), sms: async () => ({ ok: true, id: "x" }) };
let n = 0;

type Call = { method: string; path: string; query: Record<string, string>; body: Record<string, unknown> | null };

/** A pretend QuickBooks: remembers every call, hands out ids, and can be told to refuse invoices. */
function fakeQbo(opts: { refuseInvoices?: boolean; existingCustomer?: string } = {}) {
  const calls: Call[] = [];
  const state = { refuseInvoices: !!opts.refuseInvoices };
  let next = 100;
  const seen = new Map<string, unknown>();
  const reply = (status: number, json: unknown) => new Response(JSON.stringify(json), { status, headers: { "Content-Type": "application/json" } });
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(String(input));
    if (u.hostname === "oauth.platform.intuit.com") return reply(200, { access_token: "fake-access", refresh_token: "fake-refresh-2" });
    const path = u.pathname.replace(/^\/v3\/company\/\d+/, "");
    const query = Object.fromEntries(u.searchParams);
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    const method = init?.method ?? "GET";
    calls.push({ method, path, query, body });
    // The same request id always gets the same answer, as QuickBooks does.
    const rid = query.requestid;
    if (rid && seen.has(rid)) return reply(200, seen.get(rid));
    let out: unknown = {};
    if (path === "/query") out = { QueryResponse: /from Customer/.test(query.query ?? "") && opts.existingCustomer ? { Customer: [{ Id: opts.existingCustomer }] } : {} };
    else if (path === "/customer") out = { Customer: { Id: String(next++) } };
    else if (path === "/invoice" && query.operation === "void") out = { Invoice: { Id: body?.Id } };
    else if (path === "/invoice") {
      if (state.refuseInvoices) return reply(400, { Fault: { Error: [{ Message: "Invalid", Detail: "Tax code is not valid" }] } });
      const lines = (body?.Line ?? []) as { Amount: number; SalesItemLineDetail: { TaxCodeRef: { value: string } } }[];
      const total = lines.reduce((a, l) => a + l.Amount * (l.SalesItemLineDetail.TaxCodeRef.value === "TAX" ? 1.13 : 1), 0);
      out = { Invoice: { Id: String(next++), TotalAmt: Math.round(total * 100) / 100 } };
    } else if (path.startsWith("/invoice/")) out = { Invoice: { Id: path.split("/")[2], SyncToken: "3" } };
    else if (path === "/payment") out = { Payment: { Id: String(next++) } };
    if (rid) seen.set(rid, out);
    return reply(200, out);
  }) as typeof fetch;
  return { calls, fetcher, state, posts: (path: string) => calls.filter((c) => c.method === "POST" && c.path === path && !c.query.operation) };
}

before(async () => {
  if (!usable) return;
  process.env.DATABASE_URL = url;
  process.env.CRM_LINK_SECRET = "test-only-link-secret-0123456789";
  process.env.NEXT_PUBLIC_SITE_URL = "https://example.test";
  process.env.QBO_CLIENT_ID = "fake-client-id";
  process.env.QBO_CLIENT_SECRET = "fake-client-secret";
  process.env.QBO_ENV = "sandbox";
  db = new PrismaClient({ datasources: { db: { url } } });
});
beforeEach(async () => {
  if (!usable) return;
  await db.$executeRawUnsafe('TRUNCATE "Customer", "CrmSmsOptOut", "Crew", "JobberRecord", "CrmSetting", "CrmOutbox", "CrmThread", "CrmTemplate", "CrmReminderRule", "AdminNotification", "ActivityLog" RESTART IDENTITY CASCADE');
});
after(async () => {
  await db?.$disconnect();
});

async function client() {
  n++;
  return db.customer.create({
    data: { firstName: "Robin", lastName: `Sample${n}`, phone: `613-555-01${String(n % 100).padStart(2, "0")}`, email: `robin${n}@example.com`, status: "active", properties: { create: { streetAddress: `${200 + n} Example Birch Rd`, city: "Pembroke" } } },
    include: { properties: true },
  });
}

/** A sent invoice with one taxable $100 line and one non-taxable $20 line: $133.00 in all. */
async function sentInvoice(customerId: string) {
  const inv = await import("../lib/crm/invoices");
  const id = await inv.createInvoice(db, OWNER, customerId);
  const i = await db.crmInvoice.findUniqueOrThrow({ where: { id } });
  await inv.saveInvoice(db, OWNER, id, { title: "Window cleaning", issueDate: i.issueDate, dueDate: i.dueDate ?? i.issueDate, message: "", terms: "" }, [
    { name: "Exterior windows", description: "", qtyHundredths: 100, unitPriceCents: 10000, taxable: true },
    { name: "Disposal fee", description: "", qtyHundredths: 200, unitPriceCents: 1000, taxable: false },
  ]);
  await inv.markInvoiceSent(db, OWNER, id);
  return id;
}

async function connectAndSwitchOn(fetcher: typeof fetch) {
  const qbo = await import("../lib/crm/qbo");
  await qbo.qboConnect(db, "Test Owner", "one-time-code", "1234567890", fetcher);
  await qbo.saveQboSettings(db, "Test Owner", { itemId: "7", itemByDivision: {}, taxableCode: "TAX", exemptCode: "NON" });
  await qbo.setQboSync(db, "Test Owner", true);
  return qbo;
}

test("QuickBooks: the connection token is stored sealed, never in plain text", { skip }, async () => {
  const qbo = await import("../lib/crm/qbo");
  const fake = fakeQbo();
  await qbo.qboConnect(db, "Test Owner", "one-time-code", "1234567890", fake.fetcher);
  const row = await db.crmSetting.findUniqueOrThrow({ where: { key: "qbo.connection" } });
  const stored = JSON.stringify(row.value);
  assert.ok(!stored.includes("fake-refresh-2"), "the token must not be readable in the database");
  assert.equal(qbo.openToken((row.value as { refresh: string }).refresh), "fake-refresh-2");
  // A token sealed under another secret cannot be opened.
  const sealed = qbo.sealToken("abc");
  process.env.CRM_LINK_SECRET = "a-different-secret-0123456789abc";
  assert.equal(qbo.openToken(sealed), null);
  process.env.CRM_LINK_SECRET = "test-only-link-secret-0123456789";
  // It cannot be switched on before the item and tax codes are chosen.
  await assert.rejects(qbo.setQboSync(db, "Test Owner", true), /pick the item/i);
});

test("QuickBooks: nothing is sent until the owner switches the sync on", { skip }, async () => {
  const qbo = await import("../lib/crm/qbo");
  const fake = fakeQbo();
  const c = await client();
  await sentInvoice(c.id);
  await qbo.qboConnect(db, "Test Owner", "one-time-code", "1234567890", fake.fetcher);
  await qbo.saveQboSettings(db, "Test Owner", { itemId: "7", itemByDivision: {}, taxableCode: "TAX", exemptCode: "NON" });
  const r = await qbo.syncQbo(db, { fetcher: fake.fetcher });
  assert.equal(r.on, false);
  assert.equal(fake.calls.length, 0);
});

test("QuickBooks: a sent invoice and its payment go over once, with the right tax codes", { skip }, async () => {
  const inv = await import("../lib/crm/invoices");
  const fake = fakeQbo();
  const qbo = await connectAndSwitchOn(fake.fetcher);
  const c = await client();
  const id = await sentInvoice(c.id);
  await inv.logManualPayment(db, OWNER, { customerId: c.id, invoiceId: id }, { amountCents: 5000, method: "etransfer", reference: "ET-1", receivedOn: "2026-11-20" }, { senders: NO_SEND });
  // A draft stays here.
  await inv.createInvoice(db, OWNER, c.id);

  const r = await qbo.syncQbo(db, { fetcher: fake.fetcher });
  assert.deepEqual({ customers: r.customers, invoices: r.invoices, payments: r.payments, errors: r.errors }, { customers: 1, invoices: 1, payments: 1, errors: 0 });

  const [sentInv] = fake.posts("/invoice");
  assert.equal(sentInv.query.requestid, `crm-inv-${id}`);
  const lines = sentInv.body!.Line as { Amount: number; SalesItemLineDetail: { ItemRef: { value: string }; TaxCodeRef: { value: string }; Qty: number; UnitPrice: number } }[];
  assert.deepEqual(lines.map((l) => [l.Amount, l.SalesItemLineDetail.TaxCodeRef.value, l.SalesItemLineDetail.Qty, l.SalesItemLineDetail.UnitPrice]), [[100, "TAX", 1, 100], [20, "NON", 2, 10]]);
  assert.equal(lines[0].SalesItemLineDetail.ItemRef.value, "7");
  assert.equal(sentInv.body!.GlobalTaxCalculation, "TaxExcluded");

  const row = await db.crmInvoice.findUniqueOrThrow({ where: { id } });
  assert.ok(row.qboInvoiceId);
  assert.equal(row.qboError, null); // QuickBooks' total matched ours ($133.00)

  const [pay] = fake.posts("/payment");
  assert.equal(pay.body!.TotalAmt, 50);
  assert.equal(pay.body!.TxnDate, "2026-11-20");
  assert.deepEqual(pay.body!.Line, [{ Amount: 50, LinkedTxn: [{ TxnId: row.qboInvoiceId, TxnType: "Invoice" }] }]);

  // Running it again sends nothing new.
  const before = fake.calls.filter((c2) => c2.method === "POST").length;
  const again = await qbo.syncQbo(db, { fetcher: fake.fetcher });
  assert.deepEqual({ invoices: again.invoices, payments: again.payments }, { invoices: 0, payments: 0 });
  assert.equal(fake.calls.filter((c2) => c2.method === "POST").length, before);
  // The client was made once and remembered.
  assert.equal(fake.posts("/customer").length, 1);
});

test("QuickBooks: a client with the same name there is matched, not duplicated", { skip }, async () => {
  const fake = fakeQbo({ existingCustomer: "55" });
  const qbo = await connectAndSwitchOn(fake.fetcher);
  const c = await client();
  await sentInvoice(c.id);
  await qbo.syncQbo(db, { fetcher: fake.fetcher });
  assert.equal(fake.posts("/customer").length, 0);
  assert.equal((await db.customer.findUniqueOrThrow({ where: { id: c.id } })).qboCustomerId, "55");
  assert.equal((fake.posts("/invoice")[0].body!.CustomerRef as { value: string }).value, "55");
});

test("QuickBooks: a deposit request is not revenue, but its money goes over unapplied; credit used is not new money", { skip }, async () => {
  const inv = await import("../lib/crm/invoices");
  const { createJob } = await import("../lib/crm/jobs");
  const fake = fakeQbo();
  const qbo = await connectAndSwitchOn(fake.fetcher);
  const c = await client();
  const jobId = await createJob(db, OWNER, { customerId: c.id });
  const dep = await inv.depositInvoice(db, OWNER, jobId, 20000);
  await inv.markInvoiceSent(db, OWNER, dep);
  await inv.logManualPayment(db, OWNER, { customerId: c.id, invoiceId: dep }, { amountCents: 20000, method: "cheque", receivedOn: "2026-11-25" }, { senders: NO_SEND });
  // The final invoice, part paid from the deposit credit.
  const final = await sentInvoice(c.id);
  assert.equal(await inv.applyCredit(db, OWNER, final), 13300);

  const r = await qbo.syncQbo(db, { fetcher: fake.fetcher });
  assert.equal(r.invoices, 1, "only the real invoice is sent");
  assert.equal(r.payments, 1, "only the cheque is sent, not the credit being used");
  const [pay] = fake.posts("/payment");
  assert.equal(pay.body!.TotalAmt, 200);
  assert.equal(pay.body!.Line, undefined, "deposit money arrives unapplied");
});

test("QuickBooks: a refusal is kept on the invoice and retried with the same request id; a payment waits for its invoice", { skip }, async () => {
  const inv = await import("../lib/crm/invoices");
  const fake = fakeQbo({ refuseInvoices: true });
  const qbo = await connectAndSwitchOn(fake.fetcher);
  const c = await client();
  const id = await sentInvoice(c.id);
  await inv.logManualPayment(db, OWNER, { customerId: c.id, invoiceId: id }, { amountCents: 13300, method: "cash", receivedOn: "2026-11-20" }, { senders: NO_SEND });

  const r = await qbo.syncQbo(db, { fetcher: fake.fetcher });
  assert.equal(r.invoices, 0);
  assert.equal(r.payments, 0, "the payment is held back until its invoice is in QuickBooks");
  assert.equal(r.errors, 1);
  assert.match((await db.crmInvoice.findUniqueOrThrow({ where: { id } })).qboError ?? "", /Tax code is not valid/);
  assert.equal((await qbo.qboBacklog(db)).errors, 1);

  // Fixed on the QuickBooks side: the next run sends both, under the same request id.
  fake.state.refuseInvoices = false;
  const again = await qbo.syncQbo(db, { fetcher: fake.fetcher });
  assert.deepEqual({ invoices: again.invoices, payments: again.payments, errors: again.errors }, { invoices: 1, payments: 1, errors: 0 });
  assert.deepEqual([...new Set(fake.posts("/invoice").map((p) => p.query.requestid))], [`crm-inv-${id}`]);
  assert.equal((await db.crmInvoice.findUniqueOrThrow({ where: { id } })).qboError, null);
});

test("QuickBooks: voiding an invoice here voids it there, once", { skip }, async () => {
  const inv = await import("../lib/crm/invoices");
  const fake = fakeQbo();
  const qbo = await connectAndSwitchOn(fake.fetcher);
  const c = await client();
  const id = await sentInvoice(c.id);
  await qbo.syncQbo(db, { fetcher: fake.fetcher });
  await new Promise((r) => setTimeout(r, 15));
  await inv.voidInvoice(db, OWNER, id, "Billed in error");
  const r = await qbo.syncQbo(db, { fetcher: fake.fetcher });
  assert.equal(r.voided, 1);
  const voids = fake.calls.filter((x) => x.query.operation === "void");
  assert.equal(voids.length, 1);
  assert.equal(voids[0].body!.SyncToken, "3");
  const again = await qbo.syncQbo(db, { fetcher: fake.fetcher });
  assert.equal(again.voided, 0);
  assert.equal(fake.calls.filter((x) => x.query.operation === "void").length, 1);
});

test("cross-sell: services a client has are read from their jobs", { skip: false }, async () => {
  const { servicesIn, servicesToOffer } = await import("../lib/crm/cross-sell");
  const have = servicesIn([
    { division: "lawn", title: "Weekly lawn mowing", lines: [{ name: "Lawn mowing" }, { name: "Core aeration" }] },
    { division: "snow", title: "Seasonal contract", lines: [{ name: "Driveway" }] },
  ]);
  assert.deepEqual(have, ["Lawn mowing", "Aeration, dethatching, overseeding", "Snow removal"]);
  const offer = servicesToOffer(have);
  assert.ok(offer.includes("Window cleaning") && offer.includes("Gutter cleaning"));
  assert.ok(!offer.includes("Lawn mowing") && !offer.includes("Snow removal"));
  // A lawn job does not count as a cleanup, and the word "lights" alone is not holiday lights.
  assert.deepEqual(servicesIn([{ division: "lawn", title: "Garden lights repair", lines: [] }]), []);
});
