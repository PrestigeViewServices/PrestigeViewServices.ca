import "./fixtures/crm-on";
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.ADMIN_PASSWORD ||= "test-only-password";
process.env.ADMIN_SESSION_SECRET ||= "test-only-secret";

test("the admin cookie carries the sign-in email and cannot be edited", async () => {
  const { createAdminToken, readAdminToken, verifyAdminToken } = await import("../lib/admin-session");
  const token = await createAdminToken("Office@Example.com");
  assert.deepEqual(await readAdminToken(token), { email: "office@example.com" });
  assert.equal(await verifyAdminToken(token), true);

  // Swap the email for another one: the signature no longer matches.
  const [exp, , sig] = token.split(".");
  const forged = `${exp}.${Buffer.from("owner@example.com").toString("hex")}.${sig}`;
  assert.equal(await readAdminToken(forged), null);
  assert.equal(await readAdminToken("garbage"), null);
  assert.equal(await readAdminToken(""), null);
});

test("sessions from before roles existed still work and carry no email", async () => {
  const { createAdminToken, readAdminToken } = await import("../lib/admin-session");
  const legacy = await createAdminToken();
  assert.equal(legacy.split(".").length, 2);
  assert.deepEqual(await readAdminToken(legacy), { email: null });
});
