import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

/**
 * With ADMIN_SESSION_SECRET unset, the staff, customer and crew cookies are
 * signed with ADMIN_PASSWORD. That fallback is KEPT (taking it away would sign
 * everyone out and could lock the owner out). These tests pin down two things:
 * the fallback still signs with exactly the same key as before, so no existing
 * session is invalidated, and the server says so once, naming the variable and
 * never a value.
 */

const PASSWORD = "test-only-password-never-printed";
const env = process.env;
delete env.ADMIN_SESSION_SECRET;
delete env.CUSTOMER_SESSION_SECRET;
env.ADMIN_PASSWORD = PASSWORD;

const lines: string[] = [];
const realWarn = console.warn;
console.warn = (...args: unknown[]) => {
  lines.push(args.map(String).join(" "));
};
test.after(() => {
  console.warn = realWarn;
});

const hex = (key: string, message: string) => createHmac("sha256", key).update(message).digest("hex");

test("signing fallback: cookies are still signed with the same key as before, so nobody is signed out", async () => {
  const { createAdminToken, verifyAdminToken, readAdminToken } = await import("../lib/admin-session");
  const { createMemberToken, verifyMemberToken } = await import("../lib/customer-auth");
  const { createCrewToken, verifyCrewToken } = await import("../lib/crew-app");

  const staff = await createAdminToken("owner@example.com");
  assert.equal(await verifyAdminToken(staff), true);
  assert.deepEqual(await readAdminToken(staff), { email: "owner@example.com" });

  // The signature is the plain HMAC under ADMIN_PASSWORD, exactly as it was
  // before this file existed: a cookie issued last week still checks out.
  const member = await createMemberToken("member123");
  const [memberId, exp, sig] = member.split(".");
  assert.equal(sig, hex(PASSWORD, `pvs-member.${memberId}.${exp}`));
  assert.equal(await verifyMemberToken(member), "member123");

  const crew = await createCrewToken("crewA", "memberB");
  const parts = crew.split(".");
  assert.equal(parts[3], hex(`${PASSWORD}.crew`, `pvs-crew.crewA.memberB.${parts[2]}`));
  assert.equal((await verifyCrewToken(crew))?.memberId, "memberB");
});

test("signing fallback: the server says so once per cookie kind, names the variable, never prints a value", async () => {
  const { createAdminToken, verifyAdminToken } = await import("../lib/admin-session");
  const { createMemberToken } = await import("../lib/customer-auth");
  const { createCrewToken } = await import("../lib/crew-app");
  for (let i = 0; i < 5; i++) {
    await verifyAdminToken(await createAdminToken("owner@example.com"));
    await createMemberToken("member123");
    await createCrewToken("crewA", "memberB");
  }
  assert.equal(lines.length, 3, `one line each for staff, customer and crew, not one per request. Got:\n${lines.join("\n")}`);
  for (const kind of ["staff", "customer", "crew"]) {
    assert.equal(lines.filter((l) => l.includes(`${kind} sign-in cookies`)).length, 1);
  }
  for (const line of lines) {
    assert.match(line, /ADMIN_SESSION_SECRET/);
    assert.match(line, /is not set/);
    assert.ok(!line.includes(PASSWORD), "the password must never be written to the log");
  }
});

test("signing fallback: once the variable is set, it is used and nothing more is logged", async () => {
  const { createAdminToken, verifyAdminToken } = await import("../lib/admin-session");
  const before = await createAdminToken("owner@example.com");
  const logged = lines.length;
  env.ADMIN_SESSION_SECRET = "a-long-random-value-set-by-the-owner";
  try {
    const after = await createAdminToken("owner@example.com");
    assert.equal(await verifyAdminToken(after), true);
    // This is the one-time cost of setting it, and why it is the owner's call:
    assert.equal(await verifyAdminToken(before), false, "cookies signed with the password stop working");
    assert.equal(lines.length, logged);
  } finally {
    delete env.ADMIN_SESSION_SECRET;
  }
});
