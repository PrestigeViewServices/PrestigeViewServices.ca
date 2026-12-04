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
