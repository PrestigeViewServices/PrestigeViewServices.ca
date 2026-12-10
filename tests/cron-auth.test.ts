import { test } from "node:test";
import assert from "node:assert/strict";
import { cronAuthorized } from "../lib/cron-auth";

/** The cron secret check. The secret here is made up and used only by this test. */
const SECRET = "test-only-cron-secret-0123456789";

test("cron auth: only the exact bearer header passes", () => {
  assert.equal(cronAuthorized(`Bearer ${SECRET}`, SECRET), true);
  assert.equal(cronAuthorized(`Bearer ${SECRET}`, ` ${SECRET} `), true, "the stored secret is trimmed");
  for (const h of [null, undefined, "", SECRET, `bearer ${SECRET}`, `Bearer ${SECRET}x`, `Bearer ${SECRET.slice(0, -1)}`, `Bearer  ${SECRET}`]) {
    assert.equal(cronAuthorized(h, SECRET), false, String(h));
  }
});

test("cron auth: no secret set means nobody gets in", () => {
  assert.equal(cronAuthorized("Bearer ", ""), false);
  assert.equal(cronAuthorized("Bearer undefined", ""), false);
  assert.equal(cronAuthorized("Bearer ", "   "), false);
});
