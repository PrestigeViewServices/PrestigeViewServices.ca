import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  V2_NOT_FOUND_PATH,
  V2_TWINS,
  canonicalPath,
  createPreviewToken,
  decideUiV2,
  isMarketingPath,
  isUiV2SwitchOn,
  isV2Path,
  previewSecret,
  resolveUiV2,
  v2Robots,
  v2TwinFor,
  verifyPreviewToken,
  type V2Twin,
} from "../lib/ui-v2";
import { isV2Route } from "../components/site-chrome";

/**
 * ui_v2 is a private preview until the owner switches it on.
 *
 * These tests are the proof that with ui_v2 off (no cookie, PVS_UI_V2 unset)
 * every address serves what it serves today, that the dashboard, the API and
 * files are never touched, and that /v2 stays hidden.
 */

const SECRET = "test-signing-key-not-a-real-one";
const NOW = 1_800_000_000_000;

/** A small made-up list, so the tests do not change when pages are added. */
const TWINS: Record<string, V2Twin> = {
  "/": { to: "/v2", ready: true },
  "/quote": { to: "/v2/quote", ready: false },
  "/services/*": { to: "/v2/services/*", ready: true },
};

const run = (pathname: string, cookie: string | null, switchOn: boolean) =>
  resolveUiV2({ pathname, cookie, secret: SECRET, switchOn, now: NOW, twins: TWINS });

test("no cookie, switch off: every address serves the current design", async () => {
  for (const p of ["/", "/quote", "/services", "/services/window-cleaning", "/winter-packages", "/about"]) {
    assert.deepEqual(await run(p, null, false), { action: "pass" }, p);
  }
});

test("a cookie with a bad signature serves the current design", async () => {
  const good = await createPreviewToken(SECRET, NOW);
  const [exp, sig] = good.split(".");
  const flipped = `${exp}.${sig.slice(0, -1)}${sig.endsWith("0") ? "1" : "0"}`;
  const otherKey = await createPreviewToken("another-key", NOW);
  const forgedExpiry = `${Number(exp) + 1000}.${sig}`;
  for (const bad of [flipped, otherKey, forgedExpiry, "1", "abc.def", `${exp}.`, "", "x".repeat(500)]) {
    assert.deepEqual(await run("/", bad, false), { action: "pass" }, `cookie: ${bad.slice(0, 20)}`);
    assert.equal(await verifyPreviewToken(bad, SECRET, NOW), false);
  }
});

test("an expired cookie serves the current design", async () => {
  const token = await createPreviewToken(SECRET, NOW, 60_000);
  assert.equal(await verifyPreviewToken(token, SECRET, NOW + 59_000), true);
  assert.equal(await verifyPreviewToken(token, SECRET, NOW + 61_000), false);
  assert.deepEqual(
    await resolveUiV2({ pathname: "/", cookie: token, secret: SECRET, switchOn: false, now: NOW + 61_000, twins: TWINS }),
    { action: "pass" }
  );
});

test("a valid cookie and a twin: the new page is served at the same address", async () => {
  const token = await createPreviewToken(SECRET, NOW);
  assert.deepEqual(await run("/", token, false), { action: "rewrite", to: "/v2", reason: "preview" });
  // A preview device also sees pages that are not finished.
  assert.deepEqual(await run("/quote", token, false), { action: "rewrite", to: "/v2/quote", reason: "preview" });
  assert.deepEqual(await run("/quote/", token, false), { action: "rewrite", to: "/v2/quote", reason: "preview" });
  assert.deepEqual(await run("/services/window-cleaning", token, false), {
    action: "rewrite",
    to: "/v2/services/window-cleaning",
    reason: "preview",
  });
});

test("a valid cookie and no twin: the current design", async () => {
  const token = await createPreviewToken(SECRET, NOW);
  for (const p of ["/about", "/winter-packages", "/services", "/quoted", "/quote/thanks"]) {
    assert.deepEqual(await run(p, token, false), { action: "pass" }, p);
  }
});

test("switch on and a finished twin: everyone gets the new page", async () => {
  assert.deepEqual(await run("/", null, true), { action: "rewrite", to: "/v2", reason: "switch" });
  assert.deepEqual(await run("/services/lawn-care", null, true), {
    action: "rewrite",
    to: "/v2/services/lawn-care",
    reason: "switch",
  });
});

test("switch on and an unfinished twin: customers keep the current page", async () => {
  assert.deepEqual(await run("/quote", null, true), { action: "pass" });
  // The owner's preview device still sees it.
  const token = await createPreviewToken(SECRET, NOW);
  assert.deepEqual(await run("/quote", token, true), { action: "rewrite", to: "/v2/quote", reason: "preview" });
});

test("the dashboard, API, accounts, crew app, secret links and files are never touched", async () => {
  const token = await createPreviewToken(SECRET, NOW);
  // Even if somebody lists them as twins by mistake.
  const hostile: Record<string, V2Twin> = {
    ...TWINS,
    "/admin": { to: "/v2", ready: true },
    "/admin/*": { to: "/v2/*", ready: true },
    "/api/*": { to: "/v2/*", ready: true },
    "/account": { to: "/v2", ready: true },
    "/crew/*": { to: "/v2/*", ready: true },
    "/portal/*": { to: "/v2/*", ready: true },
    "/q/*": { to: "/v2/*", ready: true },
    "/robots.txt": { to: "/v2", ready: true },
    "/images/*": { to: "/v2/*", ready: true },
  };
  const never = [
    "/admin",
    "/admin/site/preview",
    "/api/leads",
    "/api/admin/login",
    "/account",
    "/account/rewards",
    "/crew",
    "/crew/today",
    "/portal/x",
    "/q/abc",
    "/v/abc",
    "/pay/abc",
    "/hub/abc",
    "/_next/static/chunks/main.js",
    "/_next/image",
    "/robots.txt",
    "/sitemap.xml",
    "/icon.png",
    "/images/logo.png",
    "/manifest.webmanifest",
  ];
  for (const p of never) {
    for (const cookie of [null, token]) {
      for (const switchOn of [false, true]) {
        const d = await resolveUiV2({ pathname: p, cookie, secret: SECRET, switchOn, now: NOW, twins: hostile });
        assert.deepEqual(d, { action: "pass" }, `${p} cookie=${Boolean(cookie)} switch=${switchOn}`);
      }
    }
    assert.equal(isMarketingPath(p), false, p);
  }
});

test("/v2 opened directly without a preview does not exist", async () => {
  for (const p of ["/v2", "/v2/", "/v2/quote", "/v2/kit", "/v2/anything/else"]) {
    assert.deepEqual(await run(p, null, false), { action: "not-found" }, p);
    assert.deepEqual(await run(p, "garbage", false), { action: "not-found" }, p);
    // Switched on for everyone: the new pages live at the REAL addresses, /v2 stays hidden.
    assert.deepEqual(await run(p, null, true), { action: "not-found" }, p);
  }
  const token = await createPreviewToken(SECRET, NOW);
  assert.deepEqual(await run("/v2/kit", token, false), { action: "pass" });
});

test("addresses that only look like /v2 are ordinary pages", () => {
  for (const p of ["/v", "/v/abc", "/v2x", "/v20", "/vault"]) assert.equal(isV2Path(p), false, p);
  for (const p of ["/v2", "/v2/", "/v2/quote"]) assert.equal(isV2Path(p), true, p);
});

test("no signing key: no preview can be made or accepted", async () => {
  await assert.rejects(() => createPreviewToken("", NOW));
  const token = await createPreviewToken(SECRET, NOW);
  assert.equal(await verifyPreviewToken(token, "", NOW), false);
  assert.deepEqual(
    await resolveUiV2({ pathname: "/", cookie: token, secret: "", switchOn: false, now: NOW, twins: TWINS }),
    { action: "pass" }
  );
});

test("the preview cookie is not a staff cookie", async () => {
  // Same key, different signed text: neither can stand in for the other.
  const token = await createPreviewToken(SECRET, NOW);
  const [exp, sig] = token.split(".");
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const staff = Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(`pvs-admin.${exp}`))))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  assert.notEqual(sig, staff);
  assert.equal(await verifyPreviewToken(`${exp}.${staff}`, SECRET, NOW), false);
});

test("the signing key is the staff one, read trimmed", () => {
  assert.equal(previewSecret({ ADMIN_SESSION_SECRET: " a \n", ADMIN_PASSWORD: "b" }), "a");
  assert.equal(previewSecret({ ADMIN_PASSWORD: " b " }), "b");
  assert.equal(previewSecret({}), "");
});

test("only the word on turns the switch on", () => {
  for (const v of ["on", "ON", " on\n"]) assert.equal(isUiV2SwitchOn(v), true, v);
  for (const v of [undefined, "", "off", "true", "1", "yes", "onn"]) assert.equal(isUiV2SwitchOn(v), false, String(v));
});

test("new pages are hidden from search engines until switched on", () => {
  assert.deepEqual(v2Robots(false), { index: false, follow: false });
  assert.equal(v2Robots(true), undefined);
});

test("a new page knows its real address", () => {
  assert.equal(canonicalPath("/v2"), "/");
  assert.equal(canonicalPath("/v2/"), "/");
  assert.equal(canonicalPath("/v2/quote"), "/quote");
  assert.equal(canonicalPath("/quote"), "/quote");
  assert.equal(canonicalPath("/"), "/");
});

test("the old header and footer step aside for the new route group only", () => {
  assert.equal(isV2Route(["(v2)", "v2"]), true);
  assert.equal(isV2Route(["(v2)", "v2", "quote"]), true);
  for (const s of [[], ["quote"], ["services", "window-cleaning"], ["v2"], ["admin"], null, undefined]) {
    assert.equal(isV2Route(s), false, JSON.stringify(s));
  }
});

// ---- The real list -----------------------------------------------------------

test("every listed twin points under /v2 and has a page file", () => {
  const root = process.cwd();
  for (const [from, twin] of Object.entries(V2_TWINS)) {
    assert.ok(from.startsWith("/"), from);
    assert.ok(isV2Path(twin.to), `${from} must point under /v2`);
    assert.equal(from.endsWith("/*"), twin.to.endsWith("/*"), `${from}: both sides end in /* or neither does`);
    assert.ok(isMarketingPath(from.replace(/\/\*$/, "/x")), `${from} is not a public marketing page`);
    const rel = twin.to.replace(/\/\*$/, "");
    const dir = join(root, "app/(v2)", rel);
    const hasPage = twin.to.endsWith("/*")
      ? existsSync(dir)
      : existsSync(join(dir, "page.tsx"));
    assert.ok(hasPage, `${from} is listed but ${join("app/(v2)", rel)} has no page`);
  }
});

test("the stub pages are not served to customers when the switch goes on", () => {
  // The home and quote pages are stubs for now. Flip these to true only with
  // the finished pages (see V2Twin.ready).
  for (const p of ["/", "/quote"]) {
    if (V2_TWINS[p]?.ready) continue;
    assert.deepEqual(decideUiV2({ pathname: p, previewValid: false, switchOn: true }), { action: "pass" }, p);
  }
});

test("the not-found address is not a real page and middleware leaves the API alone", () => {
  assert.ok(!existsSync(join(process.cwd(), "app", V2_NOT_FOUND_PATH)));
  const mw = readFileSync(join(process.cwd(), "middleware.ts"), "utf8");
  for (const part of ["_next/", "api(?:/|$)", "admin(?:/|$)", "account(?:/|$)", "crew(?:/|$)", "portal(?:/|$)"]) {
    assert.ok(mw.includes(part), `the matcher no longer skips ${part}`);
  }
  // Nothing slow or breakable in front of every page.
  assert.ok(!/\bfetch\(/.test(mw), "middleware must not fetch");
  assert.ok(!/prisma|@\/lib\/db|admin-session/.test(mw), "middleware must not load the database or the staff session");
});

test("the sitemap and robots never mention /v2", () => {
  const sitemap = readFileSync(join(process.cwd(), "app/sitemap.ts"), "utf8");
  const robots = readFileSync(join(process.cwd(), "app/robots.ts"), "utf8");
  assert.ok(!sitemap.includes("/v2"));
  assert.ok(!robots.includes("/v2"));
  assert.equal(v2TwinFor("/sitemap.xml"), null);
  assert.equal(v2TwinFor("/robots.txt"), null);
});
