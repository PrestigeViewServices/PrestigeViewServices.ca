import { test } from "node:test";
import assert from "node:assert/strict";
import { loginRateLimit, loginRateLimitMemorySize, rateLimit } from "../lib/rate-limit";

/**
 * What the limiter does when its own table cannot be reached.
 * Sign-in routes keep counting (in memory); public forms keep letting people
 * through. No database needed: the store is faked.
 */

const down = { rateLimitBucket: { upsert: async () => { throw new Error("connection refused"); } } } as never;

function working() {
  const counts = new Map<string, number>();
  const db = {
    rateLimitBucket: {
      upsert: async ({ where }: { where: { id: string } }) => {
        const count = (counts.get(where.id) ?? 0) + 1;
        counts.set(where.id, count);
        return { id: where.id, count };
      },
      deleteMany: async () => ({ count: 0 }),
    },
  };
  return { db: db as never, counts };
}

const T0 = 1_800_000_000_000; // a fixed "now", so windows do not roll mid-test

test("login limiter: with the store down, guesses are still limited (it used to be unlimited)", async () => {
  const results: boolean[] = [];
  for (let i = 0; i < 40; i++) results.push((await loginRateLimit("t1-crew-login-ip", "203.0.113.9", 20, 900, down, T0 + i)).ok);
  assert.equal(results.filter(Boolean).length, 20, "exactly the usual allowance gets through");
  assert.deepEqual(results.slice(20), Array(20).fill(false));
  const last = await loginRateLimit("t1-crew-login-ip", "203.0.113.9", 20, 900, down, T0 + 50);
  assert.equal(last.store, "memory");
});

test("login limiter: with no database configured at all, the same floor applies", async () => {
  for (let i = 0; i < 15; i++) assert.equal((await loginRateLimit("t2-admin-login-ip", "203.0.113.9", 15, 900, null, T0)).ok, true);
  assert.equal((await loginRateLimit("t2-admin-login-ip", "203.0.113.9", 15, 900, null, T0)).ok, false);
});

test("login limiter: one address being limited does not limit anyone else", async () => {
  for (let i = 0; i < 30; i++) await loginRateLimit("t3-admin-login-ip", "203.0.113.9", 15, 900, down, T0);
  assert.equal((await loginRateLimit("t3-admin-login-ip", "203.0.113.9", 15, 900, down, T0)).ok, false);
  assert.equal((await loginRateLimit("t3-admin-login-ip", "198.51.100.4", 15, 900, down, T0)).ok, true, "the owner on another connection gets in");
  assert.equal((await loginRateLimit("t3-crew-login-ip", "203.0.113.9", 20, 900, down, T0)).ok, true, "scopes are separate");
});

test("login limiter: the allowance comes back when the window ends", async () => {
  for (let i = 0; i < 16; i++) await loginRateLimit("t4-admin-login-ip", "203.0.113.9", 15, 900, down, T0);
  assert.equal((await loginRateLimit("t4-admin-login-ip", "203.0.113.9", 15, 900, down, T0 + 60_000)).ok, false);
  assert.equal((await loginRateLimit("t4-admin-login-ip", "203.0.113.9", 15, 900, down, T0 + 901_000)).ok, true);
});

test("login limiter: while the shared store works it is the one that counts", async () => {
  const { db, counts } = working();
  const before = loginRateLimitMemorySize();
  for (let i = 0; i < 12; i++) assert.equal((await loginRateLimit("t5-admin-login-ip", "203.0.113.9", 12, 3600, db, T0)).ok, true);
  const over = await loginRateLimit("t5-admin-login-ip", "203.0.113.9", 12, 3600, db, T0);
  assert.deepEqual(over, { ok: false, count: 13, store: "shared" });
  assert.equal([...counts.values()][0], 13);
  assert.equal(loginRateLimitMemorySize(), before, "nothing is kept in memory when the store answers");
});

test("login limiter: the in-memory floor cannot grow without bound", async () => {
  for (let i = 0; i < 6000; i++) await loginRateLimit("t6-flood", `203.0.113.${i}`, 15, 900, null, T0);
  assert.ok(loginRateLimitMemorySize() <= 5000, `kept ${loginRateLimitMemorySize()} buckets`);
  // Expired buckets are the first to go.
  await loginRateLimit("t6-flood", "late", 15, 900, null, T0 + 3_600_000 * 2);
  assert.ok(loginRateLimitMemorySize() <= 5000);
});

test("public forms: the ordinary limiter still lets everyone through when its store is down", async () => {
  for (let i = 0; i < 200; i++) {
    assert.equal((await rateLimit("t7-quote-ip", "203.0.113.9", 5, 900, down)).ok, true);
    assert.equal((await rateLimit("t7-quote-ip", "203.0.113.9", 5, 900, null)).ok, true);
  }
});

test("public forms: the ordinary limiter still limits when its store works", async () => {
  const { db } = working();
  const results: boolean[] = [];
  for (let i = 0; i < 8; i++) results.push((await rateLimit("t8-quote-ip", "203.0.113.9", 5, 3600 * 24 * 365, db)).ok);
  assert.deepEqual(results, [true, true, true, true, true, false, false, false]);
});
