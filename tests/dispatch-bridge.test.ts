import "./fixtures/crm-on";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bridgeReadiness, callBridge, dispatchBridgeConfig, signBridge, verifyBridgeSignature } from "../lib/dispatch-bridge";

/**
 * The signed line to PVS Dispatch. Everything here is made up: the secret is
 * the one in the shared test vector, which is used only by tests.
 */

const vector = JSON.parse(readFileSync(new URL("./fixtures/crm-bridge-vector.json", import.meta.url), "utf8")) as {
  signature: { secret: string; ts: string; body: string; sig: string };
};
const V = vector.signature;
const TS = Number(V.ts);
const SECRET = "test-only-bridge-secret-0123456789abcdefghij";
const ENV = { VERCEL_ENV: "production", DISPATCH_SUPABASE_URL: "https://dispatch.example", DISPATCH_SUPABASE_KEY: "pk_test_only", PVS_BRIDGE_SECRET: SECRET };

test("signature: matches the shared vector byte for byte", () => {
  assert.equal(signBridge(V.secret, TS, V.body), V.sig);
  assert.equal(verifyBridgeSignature(V.secret, V.ts, V.body, V.sig, TS), true);
});

test("signature: a tampered body or signature is refused", () => {
  assert.equal(verifyBridgeSignature(V.secret, V.ts, V.body.replace("people", "peoplf"), V.sig, TS), false);
  const flipped = (V.sig[0] === "0" ? "1" : "0") + V.sig.slice(1);
  assert.equal(verifyBridgeSignature(V.secret, V.ts, V.body, flipped, TS), false);
  assert.equal(verifyBridgeSignature(V.secret, V.ts, V.body, "not-hex", TS), false);
  assert.equal(verifyBridgeSignature(`${V.secret}x`, V.ts, V.body, V.sig, TS), false);
});

test("signature: more than five minutes old or new is refused", () => {
  assert.equal(verifyBridgeSignature(V.secret, V.ts, V.body, V.sig, TS + 300), true);
  assert.equal(verifyBridgeSignature(V.secret, V.ts, V.body, V.sig, TS - 300), true);
  assert.equal(verifyBridgeSignature(V.secret, V.ts, V.body, V.sig, TS + 301), false);
  assert.equal(verifyBridgeSignature(V.secret, V.ts, V.body, V.sig, TS - 301), false);
  assert.equal(verifyBridgeSignature(V.secret, "12x", V.body, V.sig, TS), false);
});

test("signature: a secret under 32 characters never signs in and never turns the bridge on", () => {
  const short = "x".repeat(31);
  assert.equal(verifyBridgeSignature(short, TS, V.body, signBridge(short, TS, V.body), TS), false);
  assert.equal(dispatchBridgeConfig({ ...ENV, PVS_BRIDGE_SECRET: short }), null);
  assert.equal(bridgeReadiness({ ...ENV, PVS_BRIDGE_SECRET: short }).secretTooShort, true);
});

test("config: production only, so previews and laptops never reach Dispatch", () => {
  assert.deepEqual(dispatchBridgeConfig(ENV), { url: "https://dispatch.example", key: "pk_test_only", secret: SECRET });
  for (const VERCEL_ENV of ["preview", "development", "", "Production"]) assert.equal(dispatchBridgeConfig({ ...ENV, VERCEL_ENV }), null, VERCEL_ENV);
  assert.equal(dispatchBridgeConfig({ ...ENV, VERCEL_ENV: undefined }), null);
  assert.equal(dispatchBridgeConfig({ ...ENV, DISPATCH_SUPABASE_URL: "" }), null);
  assert.equal(dispatchBridgeConfig({ ...ENV, DISPATCH_SUPABASE_URL: "http://dispatch.example" }), null, "never over plain HTTP");
  assert.equal(dispatchBridgeConfig({ ...ENV, PVS_BRIDGE_SECRET: undefined }), null);
});

test("config: the secret is trimmed, so a stray space or newline pasted into Vercel still signs the same", () => {
  assert.equal(dispatchBridgeConfig({ ...ENV, PVS_BRIDGE_SECRET: `  ${SECRET}\n` })?.secret, SECRET);
  assert.equal(dispatchBridgeConfig({ ...ENV, PVS_BRIDGE_SECRET: `  ${"x".repeat(31)}  ` }), null, "spaces never count toward the 32 characters");
});

test("readiness: says yes or no only, never the secret", () => {
  const r = bridgeReadiness(ENV);
  assert.deepEqual(r, { production: true, address: true, secret: true, secretTooShort: false });
  assert.ok(!JSON.stringify(r).includes(SECRET));
});

type Call = { url: string; init: RequestInit };
function fakeFetch(reply: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const impl = async (url: string, init?: RequestInit) => {
    const call = { url, init: init ?? {} };
    calls.push(call);
    return reply(call);
  };
  return { impl, calls };
}

test("callBridge: POSTs signed JSON to the crm-bridge function, with no Origin header", async () => {
  const cfg = dispatchBridgeConfig(ENV)!;
  const f = fakeFetch(() => new Response(JSON.stringify({ ok: true, people: [] }), { status: 200 }));
  const r = await callBridge(cfg, { action: "people" }, { fetchImpl: f.impl, nowS: TS });
  assert.equal(r.ok, true);
  assert.equal(f.calls.length, 1);
  const { url, init } = f.calls[0];
  assert.equal(url, "https://dispatch.example/functions/v1/crm-bridge");
  assert.equal(init.method, "POST");
  const h = new Headers(init.headers);
  assert.equal(h.get("apikey"), "pk_test_only");
  assert.equal(h.get("authorization"), "Bearer pk_test_only");
  assert.equal(h.get("x-pvs-ts"), String(TS));
  assert.equal(h.get("origin"), null);
  assert.equal(verifyBridgeSignature(SECRET, h.get("x-pvs-ts")!, String(init.body), h.get("x-pvs-sig")!, TS), true);
  assert.ok(![...h.values()].some((v) => v.includes(SECRET)), "the secret itself is never sent");
});

test("callBridge: refusals become plain words, and never echo what Dispatch said", async () => {
  const cfg = dispatchBridgeConfig(ENV)!;
  const forbidden = await callBridge(cfg, { action: "people" }, { fetchImpl: fakeFetch(() => new Response(JSON.stringify({ ok: false, error: "forbidden <script>" }), { status: 403 })).impl });
  assert.equal(forbidden.ok, false);
  if (!forbidden.ok) {
    assert.equal(forbidden.status, 403);
    assert.match(forbidden.error, /signature/);
    assert.ok(!forbidden.error.includes("<script>"));
  }
  const down = await callBridge(cfg, { action: "people" }, { fetchImpl: async () => { throw new Error("offline"); } });
  assert.deepEqual(down.ok, false);
  if (!down.ok) assert.equal(down.status, 0);
  const notJson = await callBridge(cfg, { action: "people" }, { fetchImpl: fakeFetch(() => new Response("<html>", { status: 200 })).impl });
  assert.equal(notJson.ok, false);
});

test("callBridge: a body over 256 KB is never sent", async () => {
  const cfg = dispatchBridgeConfig(ENV)!;
  const f = fakeFetch(() => new Response("{}"));
  const r = await callBridge(cfg, { action: "upsert", visits: [{ note: "x".repeat(300 * 1024) }] }, { fetchImpl: f.impl });
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.status, 413);
  assert.equal(f.calls.length, 0);
});
