import { test } from "node:test";
import assert from "node:assert/strict";
import {
  APP_ERRORS, APP_LIMITS, APP_ORIGINS, MAX_SAVED_CM, RATE, allowedOrigins, appError, bearerToken, corsHeaders, isAllowedOrigin,
  isWrite, parseAppCall,
} from "../lib/pass-advisor/app-api";

/** Scout in My PVS: the request side of /api/dispatch/scout. */

const ok = (body: unknown) => {
  const r = parseAppCall(body);
  assert.ok(r.ok, `expected ok for ${JSON.stringify(body)}`);
  return r.call;
};
const bad = (body: unknown) => {
  const r = parseAppCall(body);
  assert.equal(r.ok, false, `expected a refusal for ${JSON.stringify(body)}`);
  return r.ok ? "" : r.message;
};

test("app call: the five actions are read as the contract says", () => {
  assert.deepEqual(ok({ action: "view" }), { action: "view" });
  assert.deepEqual(ok({ action: "run" }), { action: "run" });
  assert.deepEqual(ok({ action: "measured", town: "petawawa", cm: 12.5 }), { action: "measured", town: "petawawa", cm: 12.5 });
  assert.deepEqual(ok({ action: "measured", town: "pembroke", cm: 0, note: "  north side  " }), { action: "measured", town: "pembroke", cm: 0, note: "north side" });
  assert.deepEqual(ok({ action: "measured", town: "pembroke", cm: 3, note: "   " }), { action: "measured", town: "pembroke", cm: 3 });
  assert.deepEqual(ok({ action: "pass_done", passId: "petawawa:2027-01-12T21:night:1", done: true }), { action: "pass_done", passId: "petawawa:2027-01-12T21:night:1", done: true });
  assert.deepEqual(ok({ action: "unit_down", unit: "TR2", down: false }), { action: "unit_down", unit: "TR2", down: false });
});

test("app call: the depth limits", () => {
  ok({ action: "measured", town: "petawawa", cm: APP_LIMITS.maxCm });
  for (const cm of [-0.1, APP_LIMITS.maxCm + 0.1, Number.NaN, Number.POSITIVE_INFINITY, "5", null, undefined, true]) {
    bad({ action: "measured", town: "petawawa", cm });
  }
  assert.match(bad({ action: "measured", town: "petawawa", cm: 999 }), new RegExp(`0 to ${MAX_SAVED_CM}`));
  assert.ok(MAX_SAVED_CM <= APP_LIMITS.maxCm);
});

test("app call: towns, notes, pass ids and units", () => {
  for (const town of ["Petawawa", "ottawa", "", 1, null]) bad({ action: "measured", town, cm: 3 });
  ok({ action: "measured", town: "petawawa", cm: 3, note: "x".repeat(APP_LIMITS.maxNoteChars) });
  bad({ action: "measured", town: "petawawa", cm: 3, note: "x".repeat(APP_LIMITS.maxNoteChars + 1) });
  bad({ action: "measured", town: "petawawa", cm: 3, note: 5 });
  // Control characters in a note become spaces.
  assert.deepEqual(ok({ action: "measured", town: "petawawa", cm: 3, note: "a\nb\u0000c" }), { action: "measured", town: "petawawa", cm: 3, note: "a b c" });

  ok({ action: "pass_done", passId: "p".repeat(APP_LIMITS.maxPassIdChars), done: false });
  for (const passId of ["", "p".repeat(APP_LIMITS.maxPassIdChars + 1), " x", "x\n", 7, null]) bad({ action: "pass_done", passId, done: true });
  for (const done of ["true", 1, null, undefined]) bad({ action: "pass_done", passId: "x", done });

  for (const unit of ["", "U".repeat(APP_LIMITS.maxUnitChars + 1), " TR1", 1, null]) bad({ action: "unit_down", unit, down: true });
  for (const down of ["false", 0, null]) bad({ action: "unit_down", unit: "TR1", down });
});

test("app call: unknown actions and extra junk are refused", () => {
  for (const body of [null, undefined, "view", 7, [], [{ action: "view" }], {}, { action: "VIEW" }, { action: "approve" }, { action: "publish" },
    { action: "__proto__" }, { action: "toString" }, { action: ["view"] }]) {
    bad(body);
  }
  // Who is asking never comes from the body.
  bad({ action: "view", role: "admin" });
  bad({ action: "run", name: "Someone" });
  bad({ action: "measured", town: "petawawa", cm: 3, by: "Someone" });
  bad({ action: "pass_done", passId: "x", done: true, stormId: "s1" });
  bad({ action: "unit_down", unit: "TR1", down: true, extra: 1 });
  bad(JSON.parse('{"action":"view","__proto__":{"admin":true}}'));
  bad(Object.assign(Object.create({ inherited: true }), { action: "view" }));
});

test("app call: only view is a read", () => {
  assert.equal(isWrite({ action: "view" }), false);
  for (const c of [{ action: "run" }, { action: "measured", town: "petawawa", cm: 1 }, { action: "pass_done", passId: "x", done: true }, { action: "unit_down", unit: "TR1", down: true }] as const) {
    assert.equal(isWrite(c), true);
  }
  assert.ok(RATE.write.limit < RATE.view.limit);
});

test("app call: the session token", () => {
  const t = "a".repeat(40);
  assert.equal(bearerToken(`Bearer ${t}`), t);
  assert.equal(bearerToken(`bearer ${t}`), t);
  for (const h of [null, undefined, "", t, `Basic ${t}`, `Bearer`, `Bearer short`, `Bearer ${t} more`, `Bearer ${"a".repeat(APP_LIMITS.maxTokenChars + 1)}`]) {
    assert.equal(bearerToken(h), null, String(h).slice(0, 30));
  }
});

test("app CORS: only the app's own addresses, echoed exactly, never a wildcard", () => {
  for (const origin of APP_ORIGINS) {
    const h = corsHeaders(origin);
    assert.equal(h["Access-Control-Allow-Origin"], origin);
    assert.equal(h["Access-Control-Allow-Methods"], "POST, OPTIONS");
    assert.equal(h["Access-Control-Allow-Headers"], "authorization, content-type");
    assert.equal(h.Vary, "Origin");
    assert.equal(h["Access-Control-Allow-Credentials"], undefined);
  }
  assert.deepEqual([...APP_ORIGINS].sort(), ["https://app.prestigeviewservices.ca", "https://pvs-command.vercel.app"]);
});

test("app CORS: a disallowed or missing address gets no allow headers", () => {
  for (const origin of [null, undefined, "", "null", "*", "https://evil.example", "http://app.prestigeviewservices.ca", "https://app.prestigeviewservices.ca.evil.example",
    "https://app.prestigeviewservices.ca/", "https://APP.prestigeviewservices.ca", "https://prestigeviewservices.ca", "https://pvs-command-git-x.vercel.app"]) {
    const h = corsHeaders(origin);
    assert.deepEqual(h, { Vary: "Origin" }, String(origin));
    assert.equal(isAllowedOrigin(origin), false, String(origin));
  }
});

test("app CORS: the configured Dispatch app address is added only when it is a proper one", () => {
  assert.equal(isAllowedOrigin("https://dispatch.example", "https://dispatch.example"), true);
  assert.equal(corsHeaders("https://dispatch.example", "https://dispatch.example")["Access-Control-Allow-Origin"], "https://dispatch.example");
  assert.equal(isAllowedOrigin("https://dispatch.example", null), false);
  for (const extra of ["*", "http://dispatch.example", "https://dispatch.example/path", "not a url", ""]) {
    assert.deepEqual(allowedOrigins(extra), [...APP_ORIGINS], extra);
  }
  assert.deepEqual(allowedOrigins("https://app.prestigeviewservices.ca"), [...APP_ORIGINS]);
});

test("app errors: plain words, the right status, no dashes", () => {
  const statuses = { signed_out: 401, forbidden: 403, bad_request: 400, not_configured: 503, no_database: 503, too_many: 429, server: 500 };
  for (const [code, status] of Object.entries(statuses)) {
    const e = APP_ERRORS[code as keyof typeof APP_ERRORS];
    assert.equal(e.status, status, code);
    assert.ok(e.message.length > 10 && !/[\u2013\u2014]/.test(e.message), code);
  }
  assert.deepEqual(appError("forbidden"), { status: 403, body: { ok: false, error: "forbidden", message: APP_ERRORS.forbidden.message } });
  assert.deepEqual(appError("server", "Try later.", 502), { status: 502, body: { ok: false, error: "server", message: "Try later." } });
});
