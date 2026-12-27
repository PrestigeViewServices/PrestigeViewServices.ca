import "./fixtures/crm-on";
import { test } from "node:test";
import assert from "node:assert/strict";
import { describeChanges } from "../lib/crm/activity";
import {
  DEFAULT_CLIENT_FILTERS,
  clientFiltersToQuery,
  clientInputSchema,
  clientName,
  clientWhere,
  hasActiveFilters,
  parseClientFilters,
  parseTags,
  propertyInputSchema,
} from "../lib/crm/client-shared";
import { ago, money, oneLineAddress } from "../lib/crm/format";
import { normalizeStreet, parseStreetAddress } from "../lib/crm/geocode";
import { formatPhone, formatPostalCode, normalizeEmail, normalizePhone } from "../lib/crm/phone";

test("phones normalise to E.164 and reject impossible numbers", () => {
  assert.equal(normalizePhone("(613) 555-0123"), "+16135550123");
  assert.equal(normalizePhone("1-613-555-0123"), "+16135550123");
  assert.equal(normalizePhone("613.555.0123 ext. 4"), "+16135550123");
  assert.equal(normalizePhone("555-0123"), null);
  assert.equal(normalizePhone("013-555-0123"), null);
  assert.equal(normalizePhone(""), null);
  assert.equal(formatPhone("6135550123"), "613-555-0123");
  assert.equal(formatPhone("call the office"), "call the office");
});

test("emails and postal codes", () => {
  assert.equal(normalizeEmail("  Pat@Example.COM "), "pat@example.com");
  assert.equal(normalizeEmail("not-an-email"), null);
  assert.equal(formatPostalCode("k8a1b2"), "K8A 1B2");
  assert.equal(formatPostalCode("K8A-1B2"), "K8A 1B2");
  assert.equal(formatPostalCode("90210"), "90210");
});

test("describeChanges lists only real changes and hides secrets", () => {
  const before: Record<string, unknown> = { phone: "613-555-0101", email: null, tags: ["a", "b"], gateCode: "1234", notes: "" };
  const after = { phone: "613-555-0199", email: "", tags: ["b", "a"], gateCode: "9999", notes: null };
  const lines = describeChanges(before, after, { phone: "Phone", email: "Email", tags: "Tags", gateCode: "Gate code", notes: "Notes" }, ["gateCode"]);
  assert.deepEqual(lines, ["Phone: 613-555-0101 to 613-555-0199", "Gate code changed"]);
});

test("describeChanges ignores fields that were not submitted", () => {
  assert.deepEqual(describeChanges({ a: 1, b: 2 }, { a: 1 }, { a: "A", b: "B" }), []);
});

test("tags are trimmed, de-duplicated and capped", () => {
  assert.deepEqual(parseTags(" lawn, Gate code ,  LAWN;snow\n"), ["lawn", "Gate code", "snow"]);
  assert.equal(parseTags(Array.from({ length: 40 }, (_, i) => `t${i}`)).length, 20);
  assert.deepEqual(parseTags(null), []);
});

test("client display name prefers the company for commercial clients", () => {
  assert.equal(clientName({ kind: "commercial", firstName: "Pat", lastName: "Lee", companyName: "Valley Dental" }), "Valley Dental");
  assert.equal(clientName({ kind: "residential", firstName: "Pat", lastName: "Lee", companyName: "Valley Dental" }), "Pat Lee");
  assert.equal(clientName({}), "Unnamed client");
});

test("filters survive a round trip through the URL and ignore junk", () => {
  const f = parseClientFilters({ q: " maple ", status: "lead", city: "Pembroke", tag: "weekly mow", sort: "new", page: "3", kind: "spaceship" });
  assert.equal(f.q, "maple");
  assert.equal(f.kind, "");
  assert.equal(f.page, 3);
  const again = parseClientFilters(new URLSearchParams(clientFiltersToQuery(f)));
  assert.deepEqual(again, f);
  assert.equal(clientFiltersToQuery(DEFAULT_CLIENT_FILTERS), "");
  assert.equal(hasActiveFilters(DEFAULT_CLIENT_FILTERS), false);
  assert.equal(hasActiveFilters({ ...DEFAULT_CLIENT_FILTERS, sort: "new", page: 4 }), false);
  assert.equal(hasActiveFilters(f), true);
});

test("the default list hides archived clients; search needs every word", () => {
  assert.deepEqual(clientWhere(DEFAULT_CLIENT_FILTERS), { AND: [{ status: { not: "archived" } }] });
  const w = clientWhere({ ...DEFAULT_CLIENT_FILTERS, status: "all", q: "pat 555" }) as { AND: unknown[] };
  assert.equal(w.AND.length, 2);
  const digits = JSON.stringify(w.AND[1]);
  assert.ok(digits.includes('"phone"'), "a numeric word also searches phone numbers");
});

test("client form rules", () => {
  assert.equal(clientInputSchema.safeParse({ firstName: "", companyName: "" }).success, false);
  assert.equal(clientInputSchema.safeParse({ firstName: "Pat", phone: "555-01" }).success, false);
  assert.equal(clientInputSchema.safeParse({ firstName: "Pat", email: "nope" }).success, false);
  const ok = clientInputSchema.safeParse({ companyName: "Valley Dental", kind: "commercial", email: "Front@Example.com" });
  assert.ok(ok.success);
  assert.equal(ok.success && ok.data.email, "front@example.com");
  assert.equal(propertyInputSchema.safeParse({ streetAddress: "", city: "Petawawa" }).success, false);
});

test("street addresses parse for local geocoding", () => {
  assert.equal(normalizeStreet("Maple Street West"), "maple st w");
  assert.deepEqual(parseStreetAddress("12 Maple St. W, Unit 2"), { civic: "12", street: "maple st w" });
  assert.deepEqual(parseStreetAddress("2-345 Pine Avenue"), { civic: "345", street: "pine ave" });
  assert.deepEqual(parseStreetAddress("345B Pine Ave"), { civic: "345", street: "pine ave" });
  assert.equal(parseStreetAddress("PO Box 12"), null);
});

test("display helpers", () => {
  assert.equal(money(123456), "$1,234.56");
  assert.equal(money(null), "");
  assert.equal(oneLineAddress({ streetAddress: "12 Maple St", street2: "2", city: "Petawawa" }), "2-12 Maple St, Petawawa");
  const now = new Date("2026-12-04T15:00:00Z");
  assert.equal(ago(new Date("2026-12-04T14:57:00Z"), now), "3 min ago");
  assert.equal(ago(new Date("2026-12-03T13:00:00Z"), now), "yesterday");
});
