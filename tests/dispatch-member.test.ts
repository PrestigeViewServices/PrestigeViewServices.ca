import { test } from "node:test";
import assert from "node:assert/strict";
import { verifyDispatchAdmin, verifyDispatchMember } from "../lib/dispatch-sso";

/**
 * Scout in My PVS: who may use Scout from inside the app. A stand-in plays
 * My PVS's sign-in server and its two tables. Every id and name is made up.
 */

const ID = "3f0c1a52-9d4e-4b7a-8c11-0a1b2c3d4e5f";
const CFG = { url: "https://dispatch.example", key: "pk_test" };

type Opts = { token?: string; id?: unknown; userStatus?: number; rows?: unknown; rowsStatus?: number; caps?: unknown; capsStatus?: number; capsThrow?: boolean };

function standIn(opts: Opts) {
  const calls: { url: string; auth: string | null; apikey: string | null }[] = [];
  const impl = async (url: string, init?: RequestInit) => {
    const h = new Headers(init?.headers);
    calls.push({ url, auth: h.get("authorization"), apikey: h.get("apikey") });
    const good = h.get("authorization") === `Bearer ${opts.token ?? "good-token"}`;
    if (url.endsWith("/auth/v1/user")) {
      if (!good) return new Response("{}", { status: 401 });
      return new Response(JSON.stringify({ id: opts.id ?? ID }), { status: opts.userStatus ?? 200 });
    }
    if (url.includes("/rest/v1/cmd_account_caps")) {
      if (opts.capsThrow) throw new Error("network");
      return new Response(JSON.stringify(opts.caps ?? []), { status: opts.capsStatus ?? 200 });
    }
    return new Response(JSON.stringify(opts.rows ?? []), { status: opts.rowsStatus ?? 200 });
  };
  return { impl, calls };
}

const row = (over: Record<string, unknown> = {}) => ({
  id: ID, username: "tester", full_name: "Test Person", role: "dispatcher", is_tablet: false, disabled_at: null, ...over,
});
const member = (opts: Opts) => verifyDispatchMember("good-token", CFG, standIn(opts).impl);
const NO = { ok: false, reason: "forbidden" };

test("scout sign-in: owner, manager and dispatcher are let in, with their own name and id", async () => {
  for (const role of ["admin", "manager", "dispatcher"] as const) {
    assert.deepEqual(await member({ rows: [row({ role })] }), { ok: true, role, name: "Test Person", userId: ID }, role);
  }
});

test("scout sign-in: asked about as themselves, the switches read for that account only", async () => {
  const s = standIn({ rows: [row()] });
  await verifyDispatchMember("good-token", CFG, s.impl);
  assert.equal(s.calls.length, 3);
  assert.equal(s.calls[0].url, "https://dispatch.example/auth/v1/user");
  assert.ok(s.calls[1].url.startsWith(`https://dispatch.example/rest/v1/cmd_profiles?id=eq.${ID}&select=`));
  assert.ok(s.calls[1].url.includes("disabled_at"));
  assert.equal(s.calls[2].url, `https://dispatch.example/rest/v1/cmd_account_caps?user_id=eq.${ID}&cap=eq.advisor.use&select=cap,allow`);
  for (const c of s.calls) {
    assert.equal(c.auth, "Bearer good-token");
    assert.equal(c.apikey, "pk_test");
  }
  // The owner's account never has switches, so they are not asked about.
  const owner = standIn({ rows: [row({ role: "admin" })] });
  await verifyDispatchMember("good-token", CFG, owner.impl);
  assert.equal(owner.calls.length, 2);
});

test("scout sign-in: crew, shop and every other access level are refused", async () => {
  for (const role of ["field_supervisor", "shop_supervisor", "office", "crew_lead", "yard", "crew", "", "ADMIN", "owner", null, 1]) {
    assert.deepEqual(await member({ rows: [row({ role })] }), NO, `role ${role}`);
  }
});

test("scout sign-in: a shared tablet login is refused, even as owner", async () => {
  for (const role of ["admin", "manager", "dispatcher"]) {
    assert.deepEqual(await member({ rows: [row({ role, is_tablet: true })] }), NO, role);
  }
  assert.deepEqual(await member({ rows: [row({ is_tablet: "yes" })] }), NO);
});

test("scout sign-in: a switched-off account is refused", async () => {
  assert.deepEqual(await member({ rows: [row({ disabled_at: "2027-01-01T00:00:00Z" })] }), NO);
  assert.deepEqual(await member({ rows: [row({ role: "admin", disabled_at: "2027-01-01T00:00:00Z" })] }), NO);
  // My PVS hides a switched-off account's own row from it: that reads as no account at all.
  assert.deepEqual(await member({ rows: [] }), { ok: false, reason: "no-profile" });
});

test("scout sign-in: the owner's switch for Scout is honoured", async () => {
  const off = [{ cap: "advisor.use", allow: false }];
  assert.deepEqual(await member({ rows: [row({ role: "dispatcher" })], caps: off }), NO);
  assert.deepEqual(await member({ rows: [row({ role: "manager" })], caps: off }), NO);
  // The owner's own account cannot be switched off (as in My PVS).
  assert.equal((await member({ rows: [row({ role: "admin" })], caps: off })).ok, true);
  // Switched on for an account whose access level lacks it: let in, at the dispatcher level (no money).
  const on = [{ cap: "advisor.use", allow: true }];
  assert.deepEqual(await member({ rows: [row({ role: "office" })], caps: on }), { ok: true, role: "dispatcher", name: "Test Person", userId: ID });
  assert.deepEqual(await member({ rows: [row({ role: "crew", is_tablet: true })], caps: on }), NO);
  // Other switches, and rows that are not a proper switch, change nothing.
  assert.equal((await member({ rows: [row()], caps: [{ cap: "ops.status", allow: false }] })).ok, true);
  assert.equal((await member({ rows: [row()], caps: [{ cap: "advisor.use", allow: "false" }] })).ok, true);
  assert.deepEqual(await member({ rows: [row({ role: "crew" })], caps: [{ cap: "advisor.use", allow: "true" }] }), NO);
});

test("scout sign-in: switches that cannot be read refuse rather than guess", async () => {
  const down = { ok: false, reason: "unreachable" };
  assert.deepEqual(await member({ rows: [row()], capsStatus: 500, caps: { message: "nope" } }), down);
  assert.deepEqual(await member({ rows: [row()], caps: "not a list" }), down);
  assert.deepEqual(await member({ rows: [row()], capsThrow: true }), down);
});

test("scout sign-in: a bad token never reaches the account table", async () => {
  const s = standIn({ rows: [row()] });
  assert.deepEqual(await verifyDispatchMember("forged", CFG, s.impl), { ok: false, reason: "bad-token" });
  assert.equal(s.calls.length, 1);
  assert.deepEqual(await member({ id: "1 or 1=1", rows: [row()] }), { ok: false, reason: "bad-token" });
  assert.deepEqual(await member({ id: 42, rows: [row()] }), { ok: false, reason: "bad-token" });
  assert.deepEqual(await member({ userStatus: 500, rows: [row()] }), { ok: false, reason: "bad-token" });
});

test("scout sign-in: unreachable, malformed or someone else's rows refuse", async () => {
  const down = async () => {
    throw new Error("network");
  };
  assert.deepEqual(await verifyDispatchMember("good-token", CFG, down), { ok: false, reason: "unreachable" });
  const no = { ok: false, reason: "no-profile" };
  assert.deepEqual(await member({ rows: [row(), row()] }), no);
  assert.deepEqual(await member({ rows: [row({ id: "00000000-0000-4000-8000-000000000000" })] }), no);
  assert.deepEqual(await member({ rows: { message: "nope" }, rowsStatus: 403 }), no);
  assert.deepEqual(await member({ rows: "not a list" }), no);
  assert.equal((await member({ rows: [null] })).ok, false);
  assert.equal((await member({ rows: ["text"] })).ok, false);
});

test("scout sign-in: the name falls back to the username, never to anything from the request", async () => {
  const r = await member({ rows: [row({ full_name: "  " })] });
  assert.ok(r.ok && r.name === "tester");
  const r2 = await member({ rows: [row({ full_name: null, username: null })] });
  assert.ok(r2.ok && r2.name === "My PVS user");
});

test("scout sign-in: the owner-only hand-over is unchanged by the wider check", async () => {
  // A dispatcher passes the Scout check but still never gets the dashboard hand-over.
  const rows = [row({ role: "dispatcher" })];
  assert.equal((await member({ rows })).ok, true);
  assert.deepEqual(await verifyDispatchAdmin("good-token", CFG, standIn({ rows }).impl), { ok: false, reason: "not-admin" });
  const s = standIn({ rows: [row({ role: "admin", username: "boss", full_name: "The Owner" })] });
  assert.deepEqual(await verifyDispatchAdmin("good-token", CFG, s.impl), { ok: true, username: "boss", name: "The Owner" });
  assert.equal(s.calls.length, 2);
  assert.ok(!s.calls[1].url.includes("disabled_at"));
});
