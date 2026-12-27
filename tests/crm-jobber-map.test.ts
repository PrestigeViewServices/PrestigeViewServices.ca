import "./fixtures/crm-on";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildKindQuery,
  buildSelection,
  mapJobberClient,
  mapJobberProperty,
  missingTypes,
  planRoot,
  safeKindQuery,
  summarizeWork,
  toCents,
  unwrapType,
  KIND_WANT,
} from "../lib/crm/jobber-map";
import { FAKE_SCHEMA } from "./fixtures/jobber-fake";

test("unwrapType strips non-null and list wrappers", () => {
  assert.deepEqual(unwrapType({ kind: "NON_NULL", name: null, ofType: { kind: "LIST", name: null, ofType: { kind: "NON_NULL", name: null, ofType: { kind: "OBJECT", name: "Email" } } } }), { kind: "OBJECT", name: "Email" });
  assert.equal(unwrapType(null), null);
});

test("the query only asks for fields Jobber's schema has", () => {
  const sel = buildSelection("Client", KIND_WANT.client, FAKE_SCHEMA);
  assert.ok(sel.includes("firstName"));
  assert.ok(sel.includes("emails { address primary }"), "nested fields are trimmed to what exists");
  assert.ok(!sel.includes("sourceAttribution"), "a type that is not in the schema is dropped");
  assert.ok(!sel.includes("isLead"), "a field that is not in the schema is dropped");
  assert.ok(!sel.includes("balance"), "an object field asked for as a plain value is dropped");
  assert.ok(sel.includes("tags(first: 15) { nodes { label } }"), "lists that page get a first argument");
});

test("root fields are found by candidate name, and a full query is built", () => {
  assert.equal(planRoot("product", FAKE_SCHEMA)?.rootField, "productOrServices");
  assert.equal(planRoot("client", FAKE_SCHEMA)?.nodeType, "Client");
  assert.equal(planRoot("visit", FAKE_SCHEMA), null, "this fake account has no visits field");
  const q = buildKindQuery("client", FAKE_SCHEMA)!;
  assert.match(q, /^query CrmImport\(\$first: Int!, \$after: String\) \{ clients\(first: \$first, after: \$after\) \{ nodes \{/);
  assert.ok(q.includes("pageInfo { hasNextPage endCursor }"));
  assert.equal(buildKindQuery("visit", FAKE_SCHEMA), null);
  assert.ok(safeKindQuery("client")?.includes("clients(first: $first"));
  assert.equal(safeKindQuery("visit"), null);
});

test("missingTypes reports what still needs introspecting", () => {
  const partial = { Client: FAKE_SCHEMA.Client };
  assert.deepEqual(missingTypes("Client", KIND_WANT.client, partial).sort(), ["ClientAddress", "Email", "Phone", "PropertyConnection", "TagConnection"]);
  assert.deepEqual(missingTypes("Client", KIND_WANT.client, FAKE_SCHEMA), []);
});

test("a Jobber client maps to CRM fields", () => {
  const m = mapJobberClient({
    id: "c1",
    firstName: " Pat ",
    lastName: "Lee",
    isCompany: false,
    emails: [{ address: "Old@Example.com", primary: false }, { address: "pat@example.com", primary: true }],
    phones: [{ number: "6135550101", primary: true, smsAllowed: true }, { number: "613-555-0199", description: "Work", primary: false, smsAllowed: false }],
    billingAddress: { street1: "12 Maple St", city: "Petawawa", province: "ON", postalCode: "k8h1a1" },
    tags: { nodes: [{ label: "weekly mow" }] },
    clientProperties: { nodes: [{ id: "p1" }] },
  })!;
  assert.equal(m.kind, "residential");
  assert.equal(m.firstName, "Pat");
  assert.equal(m.email, "pat@example.com");
  assert.equal(m.phone, "613-555-0101");
  assert.equal(m.smsAllowed, true);
  assert.deepEqual(m.extraEmails, [{ value: "old@example.com", label: null }]);
  assert.deepEqual(m.extraPhones, [{ value: "613-555-0199", label: "Work", smsOk: false }]);
  assert.equal(m.billing.postalCode, "K8H 1A1");
  assert.deepEqual(m.tags, ["weekly mow"]);
  assert.deepEqual(m.propertyIds, ["p1"]);
  assert.equal(mapJobberClient({ firstName: "No id" }), null);
});

test("a company with no person's name becomes a commercial client", () => {
  const m = mapJobberClient({ id: "c2", companyName: "Valley Dental", emails: [], phones: [] })!;
  assert.equal(m.kind, "commercial");
  assert.equal(m.firstName, "Valley Dental");
  assert.equal(m.email, null);
  assert.equal(m.smsAllowed, false);
});

test("a Jobber property maps, with coordinates in either shape", () => {
  const a = mapJobberProperty({ id: "p1", client: { id: "c1" }, address: { street1: "12 Maple St", street2: "Unit 2", city: "Petawawa", province: "ON", postalCode: "K8H1A1", coordinates: { latitudeString: "45.9", longitudeString: "-77.28" } } })!;
  assert.equal(a.clientJobberId, "c1");
  assert.equal(a.street, "12 Maple St");
  assert.equal(a.street2, "Unit 2");
  assert.equal(a.lat, 45.9);
  assert.equal(a.lng, -77.28);
  const b = mapJobberProperty({ id: "p2", address: { street: "9 Birch Rd", city: "Pembroke", latitude: 0, longitude: 0 } })!;
  assert.equal(b.street, "9 Birch Rd");
  assert.equal(b.lat, null, "0,0 is not a real pin");
  assert.equal(b.clientJobberId, null);
});

test("money and work summaries", () => {
  assert.equal(toCents(12.345), 1235);
  assert.equal(toCents("80.10"), 8010);
  assert.equal(toCents(null), null);
  const inv = summarizeWork("invoice", { id: "i1", invoiceNumber: 104, subject: "Fall cleanup", invoiceStatus: "PAST_DUE", issuedDate: "2026-10-01", amounts: { total: 226, invoiceBalance: "113.00" } })!;
  assert.deepEqual(
    { n: inv.number, t: inv.title, s: inv.status, total: inv.totalCents, bal: inv.balanceCents },
    { n: "104", t: "Fall cleanup", s: "past due", total: 22600, bal: 11300 }
  );
  const visit = summarizeWork("visit", { id: "v1", title: "Weekly mow", isComplete: true, startAt: "2026-06-01T13:00:00Z" })!;
  assert.equal(visit.status, "completed");
  assert.equal(summarizeWork("job", {}), null);
});

// ---- The transfer's mapping rules (quotes, jobs, visits, invoices, requests) ----

test("Jobber invoice statuses map to the cautious CRM status, and money never goes negative", async () => {
  const { mapJobberInvoice } = await import("../lib/crm/jobber-map");
  const base = { id: "i", invoiceNumber: "7", client: { id: "c" }, total: 113 };
  const status = (extra: Record<string, unknown>) => {
    const m = mapJobberInvoice({ ...base, ...extra });
    return [m?.status, m?.paidCents];
  };
  assert.deepEqual(status({ invoiceStatus: "paid" }), ["paid", 11300]);
  assert.deepEqual(status({ invoiceStatus: "PAST_DUE", amounts: { total: 113, invoiceBalance: 113 } }), ["sent", 0]);
  assert.deepEqual(status({ invoiceStatus: "awaiting_payment", amounts: { total: 113, invoiceBalance: 13 } }), ["partial", 10000]);
  assert.deepEqual(status({ invoiceStatus: "awaiting_payment", amounts: { total: 113, paymentsTotal: 500 } }), ["paid", 11300], "an overpayment or tip never counts for more than the invoice");
  assert.deepEqual(status({ invoiceStatus: "awaiting_payment", amounts: { total: 113, invoiceBalance: 400 } }), ["sent", 0]);
  assert.deepEqual(status({ invoiceStatus: "draft" }), ["draft", 0]);
  assert.deepEqual(status({ invoiceStatus: "voided" }), ["void", 0]);
  assert.deepEqual(status({ invoiceStatus: "bad_debt" }), ["void", 0]);
  assert.deepEqual(status({}), ["draft", 0], "no status at all is a draft, never something a client owes");
  assert.equal(mapJobberInvoice({ id: "" }), null);
  // Jobber stores a due day as midnight Toronto time; it must not slip to the day before.
  assert.equal(mapJobberInvoice({ ...base, invoiceStatus: "paid", dueDate: "2026-12-06T05:00:00Z" })?.dueDate, "2026-12-06");
  assert.equal(mapJobberInvoice({ ...base, invoiceStatus: "paid", dueDate: "2026-07-06T04:00:00Z" })?.dueDate, "2026-07-06");
});

test("Jobber quotes, jobs, visits and requests map to CRM fields", async () => {
  const { mapJobberQuote, mapJobberJob, mapJobberVisit, mapJobberRequest, mapJobberLines } = await import("../lib/crm/jobber-map");
  const q = (quoteStatus: string) => mapJobberQuote({ id: "q", quoteStatus, createdAt: "2026-04-02T14:00:00Z", client: { id: "c" } });
  assert.deepEqual(["draft", "awaiting_response", "changes_requested", "approved", "converted", "archived", "something_new"].map((s) => q(s)?.status), ["draft", "sent", "changes_requested", "approved", "converted", "archived", "draft"]);
  assert.equal(q("draft")?.sentAt, null);
  assert.ok(q("awaiting_response")?.sentAt, "a quote that left draft counts as sent on the day it was made when Jobber gives no sent time");

  assert.deepEqual(mapJobberLines({ nodes: [{ name: "Mow", quantity: 2.5, unitPrice: 40.1 }, { description: "No name", quantity: 2, totalPrice: 30 }, { name: "Free", quantity: 0, unitPrice: -5, taxable: false }] }).map((l) => [l.name, l.qtyHundredths, l.unitPriceCents, l.taxable]), [["Mow", 250, 4010, true], ["No name", 200, 1500, true], ["Free", 100, 0, false]]);

  const recurring = mapJobberJob({ id: "j", jobNumber: 9, jobType: "RECURRING", jobStatus: "requires_invoicing", completedAt: "2026-06-01T12:00:00Z", total: 100, client: { id: "c" } });
  assert.deepEqual([recurring?.status, recurring?.recurring, recurring?.repeats, recurring?.title], ["active", true, "Repeating job", "Job #9"], "a repeating job with finished visits is still running");
  const done = mapJobberJob({ id: "j", jobType: "ONE_OFF", jobStatus: "requires_invoicing", completedAt: "2026-06-01T12:00:00Z", total: 100 });
  assert.deepEqual([done?.status, done?.totalCents, done?.subtotalCents], ["completed", 10000, 10000]);
  assert.equal(mapJobberJob({ id: "j", jobStatus: "archived" })?.status, "completed");

  // 23:30 Toronto on Dec 8 is already Dec 9 in UTC: the visit stays on Dec 8.
  const late = mapJobberVisit({ id: "v", startAt: "2026-12-09T04:30:00Z", endAt: "2026-12-09T05:00:00Z", job: { id: "j" } });
  assert.deepEqual([late?.date, late?.windowStart, late?.windowEnd, late?.status], ["2026-12-08", "23:30", "00:00", "scheduled"]);
  const allDay = mapJobberVisit({ id: "v", allDay: true, startAt: "2026-07-01T04:00:00Z", visitStatus: "COMPLETED" });
  assert.deepEqual([allDay?.date, allDay?.windowStart, allDay?.status], ["2026-07-01", null, "completed"]);
  assert.equal(mapJobberVisit({ id: "v" })?.date, null, "a visit with no time is not on the calendar");

  assert.deepEqual(["new", "converted", "archived", "completed", "whatever"].map((s) => mapJobberRequest({ id: "r", requestStatus: s })?.status), ["new", "converted", "archived", "archived", "archived"]);
  assert.equal(mapJobberRequest({ id: "r", requestStatus: "upcoming", assessment: { startAt: "2026-12-10T15:00:00Z" } })?.status, "assessment_scheduled");
});

test("the import asks Jobber for requests and payment records, and skips them cleanly when Jobber does not offer them", async () => {
  const { JOBBER_KINDS, KIND_WANT, buildKindQuery } = await import("../lib/crm/jobber-map");
  assert.ok((JOBBER_KINDS as readonly string[]).includes("request"));
  assert.ok("paymentRecords" in KIND_WANT.invoice);
  assert.equal(buildKindQuery("request", { Query: [] }), null);
});

test("a record Jobber priced without listing items still gets one line, so it never shows $0", async () => {
  const { linesOrOne, mapJobberJob, linesSubtotal } = await import("../lib/crm/jobber-map");
  assert.deepEqual(linesOrOne([], 0, 0), [], "nothing priced, nothing invented");
  const kept = [{ name: "Mow", description: null, qtyHundredths: 100, unitPriceCents: 5500, unitCostCents: 0, taxable: true }];
  assert.equal(linesOrOne(kept, 5500, 715), kept, "real lines are left alone");
  const job = mapJobberJob({ id: "j9", jobNumber: 9, title: "Snow season", jobStatus: "upcoming", total: 678, client: { id: "c1" } });
  assert.ok(job);
  assert.equal(job.lines.length, 1);
  assert.equal(linesSubtotal(job.lines), 67800);
  assert.equal(job.lines[0].taxable, false, "no tax was shown apart, so saving the job must not add tax on top");
  assert.equal(job.totalCents, 67800);
  assert.equal(linesOrOne([], 10000, 1300)[0].taxable, true);
});

test("upcoming visits are the ones still to do, today included, soonest first", async () => {
  const { upcomingVisits } = await import("../lib/crm/client-work");
  const rows = [
    { kind: "visit", status: "scheduled", date: null, when: "2026-12-12" },
    { kind: "visit", status: "scheduled", date: null, when: "2026-12-09" },
    { kind: "visit", status: "completed", date: null, when: "2026-12-10" },
    { kind: "visit", status: "cancelled", date: null, when: "2026-12-11" },
    { kind: "visit", status: "scheduled", date: null, when: "2026-12-01" },
    { kind: "visit", status: "upcoming", date: "2026-12-20T15:00:00Z" },
    { kind: "visit", status: "upcoming", date: "2026-12-01T15:00:00Z" },
    { kind: "job", status: "active", date: null, when: "2026-12-30" },
  ];
  assert.deepEqual(upcomingVisits(rows, "2026-12-09", "2026-12-09T18:00:00.000Z").map((r) => r.when ?? r.date), ["2026-12-09", "2026-12-12", "2026-12-20T15:00:00Z"]);
});
