import { test } from "node:test";
import assert from "node:assert/strict";
import { dispatchIdentity, dispatchUsername, safeAdminPath, DISPATCH_APP_ORIGIN } from "../lib/dispatch-embed";
import { dispatchSsoConfig, verifyDispatchAdmin } from "../lib/dispatch-sso";

process.env.ADMIN_SESSION_SECRET ||= "test-secret-for-dispatch-embed";

const ID = "3f0c1a52-9d4e-4b7a-8c11-0a1b2c3d4e5f";
const CFG = { url: "https://dispatch.example", key: "pk_test" };

/** A stand-in for Dispatch's sign-in server: one known token, one account row. */
function standIn(opts: { token?: string; rows?: unknown; userStatus?: number; rowsStatus?: number; id?: unknown }) {
  const calls: { url: string; auth: string | null; apikey: string | null }[] = [];
  const impl = async (url: string, init?: RequestInit) => {
    const h = new Headers(init?.headers);
    calls.push({ url, auth: h.get("authorization"), apikey: h.get("apikey") });
    const good = h.get("authorization") === `Bearer ${opts.token ?? "good-token"}`;
    if (url.endsWith("/auth/v1/user")) {
      if (!good) return new Response("{}", { status: 401 });
      return new Response(JSON.stringify({ id: opts.id ?? ID }), { status: opts.userStatus ?? 200 });
    }
    return new Response(JSON.stringify(opts.rows ?? []), { status: opts.rowsStatus ?? 200 });
  };
  return { impl, calls };
}
const row = (over: Record<string, unknown> = {}) => ({ id: ID, username: "boss", full_name: "The Owner", role: "admin", is_tablet: false, ...over });

test("dispatch sign-in: a Dispatch admin is let in, and is asked about as themselves", async () => {
  const s = standIn({ rows: [row()] });
  const r = await verifyDispatchAdmin("good-token", CFG, s.impl);
  assert.deepEqual(r, { ok: true, username: "boss", name: "The Owner" });
  assert.equal(s.calls.length, 2);
  assert.equal(s.calls[0].url, "https://dispatch.example/auth/v1/user");
  assert.ok(s.calls[1].url.startsWith(`https://dispatch.example/rest/v1/cmd_profiles?id=eq.${ID}&`));
  for (const c of s.calls) {
    assert.equal(c.auth, "Bearer good-token");
    assert.equal(c.apikey, "pk_test");
  }
});

test("dispatch sign-in: every other access level is refused", async () => {
  for (const role of ["manager", "dispatcher", "field_supervisor", "shop_supervisor", "office", "crew_lead", "yard", "crew", "", "ADMIN", null]) {
    const r = await verifyDispatchAdmin("good-token", CFG, standIn({ rows: [row({ role })] }).impl);
    assert.deepEqual(r, { ok: false, reason: "not-admin" }, `role ${role}`);
  }
});

test("dispatch sign-in: a shared tablet login is refused even if marked admin", async () => {
  const r = await verifyDispatchAdmin("good-token", CFG, standIn({ rows: [row({ is_tablet: true })] }).impl);
  assert.deepEqual(r, { ok: false, reason: "not-admin" });
});

test("dispatch sign-in: a token Dispatch does not recognise never reaches the account table", async () => {
  const s = standIn({ rows: [row()] });
  assert.deepEqual(await verifyDispatchAdmin("forged", CFG, s.impl), { ok: false, reason: "bad-token" });
  assert.equal(s.calls.length, 1);
  // An answer without a proper account id is not trusted either.
  assert.deepEqual(await verifyDispatchAdmin("good-token", CFG, standIn({ id: "1 or 1=1", rows: [row()] }).impl), { ok: false, reason: "bad-token" });
  assert.deepEqual(await verifyDispatchAdmin("good-token", CFG, standIn({ id: 42, rows: [row()] }).impl), { ok: false, reason: "bad-token" });
});

test("dispatch sign-in: no account row, two rows, someone else's row or an error all refuse", async () => {
  const no = { ok: false, reason: "no-profile" };
  assert.deepEqual(await verifyDispatchAdmin("good-token", CFG, standIn({ rows: [] }).impl), no);
  assert.deepEqual(await verifyDispatchAdmin("good-token", CFG, standIn({ rows: [row(), row()] }).impl), no);
  assert.deepEqual(await verifyDispatchAdmin("good-token", CFG, standIn({ rows: [row({ id: "00000000-0000-4000-8000-000000000000" })] }).impl), no);
  assert.deepEqual(await verifyDispatchAdmin("good-token", CFG, standIn({ rows: { message: "nope" }, rowsStatus: 403 }).impl), no);
  assert.deepEqual(await verifyDispatchAdmin("good-token", CFG, standIn({ rows: "not a list" }).impl), no);
  const down = async () => { throw new Error("network"); };
  assert.deepEqual(await verifyDispatchAdmin("good-token", CFG, down), { ok: false, reason: "unreachable" });
});

test("dispatch sign-in: off until both settings exist, and never over plain HTTP", () => {
  assert.equal(dispatchSsoConfig({}), null);
  assert.equal(dispatchSsoConfig({ DISPATCH_SUPABASE_URL: "https://x.supabase.co" }), null);
  assert.equal(dispatchSsoConfig({ DISPATCH_SUPABASE_KEY: "k" }), null);
  assert.equal(dispatchSsoConfig({ DISPATCH_SUPABASE_URL: "http://x.supabase.co", DISPATCH_SUPABASE_KEY: "k" }), null);
  assert.equal(dispatchSsoConfig({ DISPATCH_SUPABASE_URL: "not a url", DISPATCH_SUPABASE_KEY: "k" }), null);
  assert.equal(dispatchSsoConfig({ DISPATCH_SUPABASE_URL: "https://x.supabase.co/rest/v1", DISPATCH_SUPABASE_KEY: "k" }), null);
  assert.deepEqual(dispatchSsoConfig({ DISPATCH_SUPABASE_URL: " https://x.supabase.co/ ", DISPATCH_SUPABASE_KEY: " k\n" }), { url: "https://x.supabase.co", key: "k" });
  assert.deepEqual(dispatchSsoConfig({ DISPATCH_SUPABASE_URL: "http://127.0.0.1:5999", DISPATCH_SUPABASE_KEY: "k" }), { url: "http://127.0.0.1:5999", key: "k" });
});

test("dispatch sign-in: the landing page is always a dashboard page on this site", () => {
  for (const ok of ["/admin", "/admin/crm", "/admin/crm/clients/abc123", "/admin/leads?q=smith", "/admin?tab=1"]) assert.equal(safeAdminPath(ok), ok);
  for (const bad of [undefined, null, 7, "", "/", "/account", "/administrator", "/adminx", "admin", "https://evil.example/admin", "//evil.example/admin",
    "/admin//evil.example", "/admin/../account", "/admin\\evil", "/admin#x", "/admin/a b", "/admin/\n", "/admin?next=https://evil.example", "/admin/" + "a".repeat(400)]) {
    assert.equal(safeAdminPath(bad), "/admin", String(bad));
  }
});

test("dispatch sign-in: the session says who it was, and can never pass for a stored sign-in email", () => {
  assert.equal(dispatchIdentity("Boss"), "dispatch:boss");
  assert.equal(dispatchIdentity("a b@c"), "dispatch:admin");
  assert.equal(dispatchUsername("dispatch:boss"), "boss");
  assert.equal(dispatchUsername("owner@example.com"), null);
  assert.equal(dispatchUsername("dispatch:"), null);
  assert.equal(dispatchUsername(null), null);
  assert.ok(!dispatchIdentity("boss").includes("@"));
});

test("dispatch sign-in: a handed-over session is short, and cannot be made longer than a normal one", async () => {
  const { createAdminToken, readAdminToken } = await import("../lib/admin-session");
  const twelveHours = 12 * 3600_000;
  const t = await createAdminToken(dispatchIdentity("boss"), twelveHours);
  const left = Number(t.split(".")[0]) - Date.now();
  assert.ok(left > twelveHours - 5000 && left <= twelveHours, `expires in ${left} ms`);
  assert.deepEqual(await readAdminToken(t), { email: "dispatch:boss" });
  const long = await createAdminToken("dispatch:boss", 400 * 24 * 3600_000);
  assert.ok(Number(long.split(".")[0]) - Date.now() <= 30 * 24 * 3600_000);
  // A normal sign-in is unchanged: 30 days.
  const normal = await createAdminToken("owner@example.com");
  const days = (Number(normal.split(".")[0]) - Date.now()) / 86_400_000;
  assert.ok(days > 29.9 && days <= 30);
});

test("frames: only the Dispatch app may frame the dashboard, and nothing else on the site", async () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const config = require("../next.config.js");
  const sets = (await config.headers()) as { source: string; headers: { key: string; value: string }[] }[];
  const get = (s: (typeof sets)[number], key: string) => s.headers.find((h) => h.key === key)?.value;
  const [rest, ...framed] = sets;
  assert.equal(get(rest, "X-Frame-Options"), "DENY");
  assert.match(get(rest, "Content-Security-Policy") ?? "", /frame-ancestors 'none'/);
  assert.deepEqual(framed.map((s) => s.source), ["/admin/:path*", "/api/admin/sso"]);
  for (const s of framed) {
    assert.equal(get(s, "X-Frame-Options"), undefined);
    const fa = (get(s, "Content-Security-Policy") ?? "").split("; ").find((d) => d.startsWith("frame-ancestors"));
    assert.equal(fa, `frame-ancestors ${DISPATCH_APP_ORIGIN}`);
    // Everything else in the policy is the same as on the rest of the site.
    assert.equal((get(s, "Content-Security-Policy") ?? "").replace(fa!, "frame-ancestors 'none'"), get(rest, "Content-Security-Policy"));
    assert.equal(s.headers.length, rest.headers.length - 1);
  }
  assert.ok(DISPATCH_APP_ORIGIN.startsWith("https://") && !DISPATCH_APP_ORIGIN.includes("*"));
  // The catch-all leaves out exactly the dashboard and the hand-over.
  const m = /^\/\((.*)\)$/.exec(rest.source);
  assert.ok(m, "the catch-all is one group");
  const re = new RegExp(`^/${m![1]}$`);
  for (const p of ["/", "/services", "/crew", "/account", "/administrator", "/api/admin/login", "/api/admin/sso/x", "/q/abc"]) assert.ok(re.test(p), `${p} refuses frames`);
  for (const p of ["/admin", "/admin/crm", "/admin/crm/clients/1", "/api/admin/sso"]) assert.ok(!re.test(p), `${p} is left to the framed set`);
});
