import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";

/**
 * The removed-sign-in check against a real database, with real signed
 * cookies. Needs a THROWAWAY Postgres whose name ends in "_test" (see
 * crm-import.db.test.ts). Every address here is made up.
 */

const url = process.env.TEST_DATABASE_URL ?? "";
const dbName = url ? new URL(url).pathname.replace(/^\//, "") : "";
const usable = !!url && dbName.endsWith("_test");
const skip = usable ? false : url ? "TEST_DATABASE_URL must name a database ending in _test" : "TEST_DATABASE_URL not set";

process.env.ADMIN_PASSWORD ||= "test-only-password";
process.env.ADMIN_SESSION_SECRET ||= "test-only-secret";

const OWNER_ENV = "recovery-owner@signin-test.example";
const OFFICE = "office@signin-test.example";
const PARTNER = "partner@signin-test.example";
const ids = ["adm_signin_test_office", "adm_signin_test_partner"];

let db: PrismaClient;
let savedAdminEmail: string | undefined;

/** What a request carrying this cookie resolves to right now. */
async function sessionFromCookie(token: string) {
  const { readAdminToken } = await import("../lib/admin-session");
  const { sessionForIdentity } = await import("../lib/auth");
  const read = await readAdminToken(token);
  assert.ok(read, "the cookie itself is still valid");
  return sessionForIdentity(read.email, db);
}

before(async () => {
  if (!usable) return;
  db = new PrismaClient({ datasources: { db: { url } } });
  savedAdminEmail = process.env.ADMIN_EMAIL;
  process.env.ADMIN_EMAIL = OWNER_ENV;
  await db.adminCredential.deleteMany({ where: { id: { in: ids } } });
  await db.adminCredential.create({ data: { id: ids[0], email: OFFICE, passwordHash: "scrypt$00$00", role: "office", name: "Pat Office" } });
  await db.adminCredential.create({ data: { id: ids[1], email: PARTNER, passwordHash: "scrypt$00$00", role: "owner" } });
});

after(async () => {
  if (!usable) return;
  await db.adminCredential.deleteMany({ where: { id: { in: ids } } });
  if (savedAdminEmail === undefined) delete process.env.ADMIN_EMAIL;
  else process.env.ADMIN_EMAIL = savedAdminEmail;
  await db.$disconnect();
});

test("removed sign-in (database): staff keep their role, and lose everything the moment the sign-in is removed", { skip }, async () => {
  const { createAdminToken } = await import("../lib/admin-session");
  const officeCookie = await createAdminToken(OFFICE);
  const partnerCookie = await createAdminToken(PARTNER);

  const office = await sessionFromCookie(officeCookie);
  assert.equal(office?.staffRole, "office");
  assert.equal(office?.role, "admin");
  assert.equal(office?.name, "Pat Office");
  assert.equal((await sessionFromCookie(partnerCookie))?.staffRole, "owner");
  // Sign-in emails match whatever the case.
  assert.equal((await sessionFromCookie(await createAdminToken(OFFICE.toUpperCase())))?.staffRole, "office");

  // The owner removes the office sign-in. The cookie is untouched and still
  // has weeks to run. It used to become an OWNER session here.
  await db.adminCredential.delete({ where: { id: ids[0] } });
  assert.equal(await sessionFromCookie(officeCookie), null);
  // Everyone else is unaffected.
  assert.equal((await sessionFromCookie(partnerCookie))?.staffRole, "owner");
});

test("removed sign-in (database): changing a sign-in's email ends the sessions of the old address", { skip }, async () => {
  const { createAdminToken } = await import("../lib/admin-session");
  const before = await createAdminToken(PARTNER);
  await db.adminCredential.update({ where: { id: ids[1] }, data: { email: "renamed@signin-test.example" } });
  assert.equal(await sessionFromCookie(before), null);
  assert.equal((await sessionFromCookie(await createAdminToken("renamed@signin-test.example")))?.staffRole, "owner");
  await db.adminCredential.update({ where: { id: ids[1] }, data: { email: PARTNER } });
});

test("removed sign-in (database): the owner by environment has no row and still gets in as owner", { skip }, async () => {
  const { createAdminToken } = await import("../lib/admin-session");
  assert.equal(await db.adminCredential.count({ where: { email: OWNER_ENV } }), 0);
  const s = await sessionFromCookie(await createAdminToken(OWNER_ENV));
  assert.equal(s?.staffRole, "owner");
  assert.equal(s?.role, "ultimate_admin");
});
