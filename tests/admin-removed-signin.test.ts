import { test } from "node:test";
import assert from "node:assert/strict";
import type { AdminAccountLookup } from "../lib/admin-credentials";

/**
 * A dashboard cookie lasts 30 days and only proves "this email signed in
 * once". These tests pin down what a still-valid cookie is worth after the
 * sign-in behind it changed. Every address here is made up.
 */

process.env.ADMIN_PASSWORD ||= "test-only-password";
process.env.ADMIN_SESSION_SECRET ||= "test-only-secret";

const OWNER_EMAIL = "owner@example.com";
const none: AdminAccountLookup = { found: "none" };
const unknown: AdminAccountLookup = { found: "unknown" };

test("removed sign-in: a cookie whose sign-in was deleted gets nothing", async () => {
  const { staffAccessFor } = await import("../lib/auth");
  assert.equal(staffAccessFor("former-office@example.com", none, OWNER_EMAIL), null);
  // It used to resolve to OWNER: deleting an office sign-in promoted its cookie.
  assert.notDeepEqual(staffAccessFor("former-office@example.com", none, OWNER_EMAIL), { role: "owner", name: null });
});

test("removed sign-in: the owner by environment (ADMIN_EMAIL, no stored row by design) still gets in", async () => {
  const { staffAccessFor } = await import("../lib/auth");
  assert.deepEqual(staffAccessFor(OWNER_EMAIL, none, OWNER_EMAIL), { role: "owner", name: null });
  assert.deepEqual(staffAccessFor("Owner@Example.com", none, `  ${OWNER_EMAIL}\n`), { role: "owner", name: null }, "case and stray whitespace do not matter");
});

test("removed sign-in: a stored sign-in keeps exactly its own role", async () => {
  const { staffAccessFor } = await import("../lib/auth");
  assert.deepEqual(staffAccessFor("office@example.com", { found: "row", role: "office", name: "Pat" }, OWNER_EMAIL), { role: "office", name: "Pat" });
  assert.deepEqual(staffAccessFor("partner@example.com", { found: "row", role: "owner", name: null }, OWNER_EMAIL), { role: "owner", name: null });
  // A stored row decides even for the recovery address: an office row there is office.
  assert.deepEqual(staffAccessFor(OWNER_EMAIL, { found: "row", role: "office", name: null }, OWNER_EMAIL), { role: "office", name: null });
});

test("removed sign-in: a database that cannot be asked never locks the owner out", async () => {
  const { staffAccessFor } = await import("../lib/auth");
  assert.deepEqual(staffAccessFor("anyone@example.com", unknown, OWNER_EMAIL), { role: "owner", name: null });
  assert.deepEqual(staffAccessFor(OWNER_EMAIL, unknown, OWNER_EMAIL), { role: "owner", name: null });
});

test("removed sign-in: cookies from before emails were recorded are still the owner's", async () => {
  const { staffAccessFor } = await import("../lib/auth");
  assert.deepEqual(staffAccessFor(null, unknown, OWNER_EMAIL), { role: "owner", name: null });
  assert.deepEqual(staffAccessFor("", none, OWNER_EMAIL), { role: "owner", name: null });
});

test("removed sign-in: without ADMIN_EMAIL the recovery login takes any email, so nobody can be refused (set ADMIN_EMAIL)", async () => {
  // Known gap, written down so it is a decision and not a surprise: with
  // ADMIN_EMAIL unset the owner signs in with ADMIN_PASSWORD and whatever
  // email they type, so "no stored row" cannot be told from "removed".
  const { staffAccessFor } = await import("../lib/auth");
  assert.deepEqual(staffAccessFor("former-office@example.com", none, ""), { role: "owner", name: null });
  assert.deepEqual(staffAccessFor("former-office@example.com", none, "   "), { role: "owner", name: null });
});

test("removed sign-in: with no database the lookup says 'unknown', never 'none'", async () => {
  const { adminAccountLookup } = await import("../lib/admin-credentials");
  assert.deepEqual(await adminAccountLookup("office@example.com", null), { found: "unknown" });
  const broken = { adminCredential: { findFirst: async () => { throw new Error("connection refused"); } } };
  assert.deepEqual(await adminAccountLookup("office@example.com", broken as never), { found: "unknown" });
});

test("removed sign-in: a session handed over from PVS Dispatch is not looked up as an email", async () => {
  const { sessionForIdentity } = await import("../lib/auth");
  const { dispatchIdentity } = await import("../lib/dispatch-embed");
  const boom = { adminCredential: { findFirst: async () => { throw new Error("must not be asked"); } } };
  const s = await sessionForIdentity(dispatchIdentity("boss"), boom as never);
  assert.equal(s?.staffRole, "owner");
  assert.equal(s?.name, "boss (PVS Dispatch)");
});
