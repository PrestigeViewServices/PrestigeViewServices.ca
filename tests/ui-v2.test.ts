import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  UI_V2_COOKIE,
  UI_V2_HEADER,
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
  v2LayoutMetadata,
  v2Robots,
  v2SwitchRewrites,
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
 *
 * Two mechanisms, tested separately:
 *  - the PREVIEW (middleware, only for a request that carries the cookie):
 *    resolveUiV2 / decideUiV2;
 *  - ON FOR EVERYONE (a routing table fixed at build time): v2SwitchRewrites.
 */

const SECRET = "test-signing-key-not-a-real-one";
const NOW = 1_800_000_000_000;

/** A small made-up list, so the tests do not change when pages are added. */
const TWINS: Record<string, V2Twin> = {
  "/": { to: "/v2", ready: true },
  "/quote": { to: "/v2/quote", ready: false },
  "/services/*": { to: "/v2/services/*", ready: true },
};

const run = (pathname: string, cookie: string | null) =>
  resolveUiV2({ pathname, cookie, secret: SECRET, now: NOW, twins: TWINS });

test("no cookie: every address serves the current design", async () => {
  // Such a request never reaches middleware at all (see the matcher test
  // below). Even if it did, the answer would be "leave it alone".
  for (const p of ["/", "/quote", "/services", "/services/window-cleaning", "/winter-packages", "/about"]) {
    assert.deepEqual(await run(p, null), { action: "pass" }, p);
  }
});

test("a cookie with a bad signature serves the current design", async () => {
  const good = await createPreviewToken(SECRET, NOW);
  const [exp, sig] = good.split(".");
  const flipped = `${exp}.${sig.slice(0, -1)}${sig.endsWith("0") ? "1" : "0"}`;
  const otherKey = await createPreviewToken("another-key", NOW);
  const forgedExpiry = `${Number(exp) + 1000}.${sig}`;
  for (const bad of [flipped, otherKey, forgedExpiry, "1", "abc.def", `${exp}.`, "", "x".repeat(500)]) {
    assert.deepEqual(await run("/", bad), { action: "pass" }, `cookie: ${bad.slice(0, 20)}`);
    assert.equal(await verifyPreviewToken(bad, SECRET, NOW), false);
  }
});

test("an expired cookie serves the current design", async () => {
  const token = await createPreviewToken(SECRET, NOW, 60_000);
  assert.equal(await verifyPreviewToken(token, SECRET, NOW + 59_000), true);
  assert.equal(await verifyPreviewToken(token, SECRET, NOW + 61_000), false);
  assert.deepEqual(
    await resolveUiV2({ pathname: "/", cookie: token, secret: SECRET, now: NOW + 61_000, twins: TWINS }),
    { action: "pass" }
  );
});

test("a valid cookie and a twin: the new page is served at the same address", async () => {
  const token = await createPreviewToken(SECRET, NOW);
  assert.deepEqual(await run("/", token), { action: "rewrite", to: "/v2" });
  // A preview device also sees pages that are not finished.
  assert.deepEqual(await run("/quote", token), { action: "rewrite", to: "/v2/quote" });
  assert.deepEqual(await run("/quote/", token), { action: "rewrite", to: "/v2/quote" });
  assert.deepEqual(await run("/services/window-cleaning", token), {
    action: "rewrite",
    to: "/v2/services/window-cleaning",
  });
});

test("a valid cookie and no twin: the current design", async () => {
  const token = await createPreviewToken(SECRET, NOW);
  for (const p of ["/about", "/winter-packages", "/services", "/quoted", "/quote/thanks"]) {
    assert.deepEqual(await run(p, token), { action: "pass" }, p);
  }
});

// ---- On for everyone: the build-time routing table ------------------------------

test("switch off: the routing table is empty, whatever the twins say", () => {
  for (const v of [undefined, "", "off", "true", "1", "yes"]) {
    assert.deepEqual(v2SwitchRewrites(v, TWINS), [], String(v));
  }
});

test("switch on and a finished twin: everyone gets the new page", () => {
  assert.deepEqual(v2SwitchRewrites("on", TWINS), [
    { source: "/", destination: "/v2" },
    { source: "/services/:path+", destination: "/v2/services/:path+" },
  ]);
  assert.deepEqual(v2SwitchRewrites(" ON\n", { "/quote/": { to: "/v2/quote", ready: true } }), [
    { source: "/quote", destination: "/v2/quote" },
  ]);
});

test("switch on and an unfinished twin: customers keep the current page", async () => {
  const sources = v2SwitchRewrites("on", TWINS).map((r) => r.source);
  assert.ok(!sources.includes("/quote"));
  assert.deepEqual(v2SwitchRewrites("on", { "/quote": { to: "/v2/quote", ready: false } }), []);
  // The owner's preview device still sees it.
  const token = await createPreviewToken(SECRET, NOW);
  assert.deepEqual(await run("/quote", token), { action: "rewrite", to: "/v2/quote" });
});

test("the routing table never takes over the dashboard, the API, files or anything odd", () => {
  const hostile = {
    "/admin": { to: "/v2", ready: true },
    "/admin/*": { to: "/v2/*", ready: true },
    "/api/*": { to: "/v2/*", ready: true },
    "/account": { to: "/v2", ready: true },
    "/crew/*": { to: "/v2/*", ready: true },
    "/q/*": { to: "/v2/*", ready: true },
    "/robots.txt": { to: "/v2", ready: true },
    "/sitemap.xml": { to: "/v2", ready: true },
    "/v2/kit": { to: "/v2", ready: true },
    "/*": { to: "/v2/*", ready: true },
    // Does not point under /v2.
    "/about": { to: "/admin", ready: true },
    // One side is a wildcard and the other is not.
    "/blog/*": { to: "/v2/blog", ready: true },
    // Characters Next would read as a pattern.
    "/:path*": { to: "/v2", ready: true },
    "/(.*)": { to: "/v2", ready: true },
    "/contact": { to: "/v2/:x", ready: true },
    // Not a real boolean.
    "/faq": { to: "/v2/faq", ready: "yes" },
  } as unknown as Record<string, V2Twin>;
  assert.deepEqual(v2SwitchRewrites("on", hostile), []);
});

test("the routing table and the preview agree on where a page goes", () => {
  for (const { source, destination } of v2SwitchRewrites("on", TWINS)) {
    const sample = source.replace(":path+", "window-cleaning");
    assert.deepEqual(
      decideUiV2({ pathname: sample, previewValid: true, twins: TWINS }),
      { action: "rewrite", to: destination.replace(":path+", "window-cleaning") },
      source
    );
  }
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
      const d = await resolveUiV2({ pathname: p, cookie, secret: SECRET, now: NOW, twins: hostile });
      assert.deepEqual(d, { action: "pass" }, `${p} cookie=${Boolean(cookie)}`);
    }
    assert.equal(isMarketingPath(p), false, p);
  }
});

test("/v2 opened directly without a preview does not exist", async () => {
  for (const p of ["/v2", "/v2/", "/v2/quote", "/v2/kit", "/v2/anything/else"]) {
    // Switch on or off makes no difference here: the new pages live at the
    // REAL addresses, and /v2 itself stays hidden.
    assert.deepEqual(await run(p, null), { action: "not-found" }, p);
    assert.deepEqual(await run(p, "garbage"), { action: "not-found" }, p);
  }
  const token = await createPreviewToken(SECRET, NOW);
  assert.deepEqual(await run("/v2/kit", token), { action: "pass" });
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
    await resolveUiV2({ pathname: "/", cookie: token, secret: "", now: NOW, twins: TWINS }),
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
  assert.deepEqual(v2LayoutMetadata(false), { robots: { index: false, follow: false } });
  // On: no robots key at all, so the site's own "index, follow" is inherited.
  assert.deepEqual(v2LayoutMetadata(true), {});
  assert.ok(!("robots" in v2LayoutMetadata(true)));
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

/** "/v2/services/window-cleaning": the [slug] page beside it is built for exactly that name. */
async function isBuiltBySlugPage(rel: string): Promise<boolean> {
  const cut = rel.lastIndexOf("/");
  const file = join(process.cwd(), "app/(v2)", rel.slice(0, cut), "[slug]", "page.tsx");
  if (!existsSync(file)) return false;
  const page = (await import(file)) as { generateStaticParams?: () => { slug: string }[] };
  return (page.generateStaticParams?.() ?? []).some((p) => p.slug === rel.slice(cut + 1));
}

/**
 * "/v2/services/lawn-mowing/*": the page that answers the addresses below it.
 * Folders are looked up by name, or through a [folder] built for any name.
 */
function hasPageBelow(rel: string): boolean {
  let dirs = [join(process.cwd(), "app/(v2)")];
  const slots = (dir: string) => readdirSync(dir).filter((n) => /^\[[A-Za-z]+\]$/.test(n) && statSync(join(dir, n)).isDirectory());
  for (const part of rel.split("/").filter(Boolean)) {
    dirs = dirs.flatMap((d) => [...(existsSync(join(d, part)) ? [join(d, part)] : []), ...slots(d).map((n) => join(d, n))]);
  }
  return dirs.some((d) => slots(d).some((n) => existsSync(join(d, n, "page.tsx"))));
}

test("every listed twin points under /v2 and has a page file", async () => {
  const root = process.cwd();
  for (const [from, twin] of Object.entries(V2_TWINS)) {
    assert.ok(from.startsWith("/"), from);
    assert.ok(isV2Path(twin.to), `${from} must point under /v2`);
    assert.equal(from.endsWith("/*"), twin.to.endsWith("/*"), `${from}: both sides end in /* or neither does`);
    assert.ok(isMarketingPath(from.replace(/\/\*$/, "/x")), `${from} is not a public marketing page`);
    const rel = twin.to.replace(/\/\*$/, "");
    const dir = join(root, "app/(v2)", rel);
    const hasPage = twin.to.endsWith("/*")
      ? hasPageBelow(rel)
      : existsSync(join(dir, "page.tsx")) || (await isBuiltBySlugPage(rel));
    assert.ok(hasPage, `${from} is listed but ${join("app/(v2)", rel)} has no page`);
  }
});

test("the stub pages are not served to customers when the switch goes on", () => {
  // The home and quote pages are stubs for now. Flip these to true only with
  // the finished pages (see V2Twin.ready).
  const sources = v2SwitchRewrites("on").map((r) => r.source);
  for (const p of ["/", "/quote"]) {
    if (V2_TWINS[p]?.ready) continue;
    assert.ok(!sources.includes(p), `${p} is a stub and must not be switched on`);
  }
  // And with the switch off the real list gives nothing at all.
  assert.deepEqual(v2SwitchRewrites(undefined), []);
});

/**
 * An ordinary visitor's request must not run ANY of our code before the
 * page. Next decides that from the matcher, which it reads as text when the
 * site is built, so the text is what is checked here.
 */
test("middleware only runs for /v2 and for requests that carry the preview cookie", () => {
  const mw = readFileSync(join(process.cwd(), "middleware.ts"), "utf8");
  const matcher = mw.slice(mw.indexOf("matcher: ["), mw.lastIndexOf("]") + 1);
  assert.ok(matcher.startsWith("matcher: ["), "no matcher found");

  // Exactly two doors.
  const sources = [...matcher.matchAll(/^\s*(?:source:\s*)?("\/[^"\n]*")/gm)].map((m) => JSON.parse(m[1]) as string);
  assert.equal(sources.length, 2, `expected two matcher entries, found ${sources.length}`);
  assert.equal(sources[0], "/v2/:path*");

  // The public-page door is conditional on the cookie, by its real name.
  const has = /has:\s*\[\{\s*type:\s*"cookie",\s*key:\s*"([^"]+)"\s*\}\]/.exec(matcher);
  assert.ok(has, "the public-page matcher must require the preview cookie");
  assert.equal(has[1], UI_V2_COOKIE);
  assert.equal([...matcher.matchAll(/has:/g)].length, 1);
  assert.ok(matcher.indexOf("has:") > matcher.indexOf(sources[1].slice(0, 12)), "`has` belongs to the public-page entry");

  // That door still skips everything that is not a public page.
  const pattern = new RegExp(`^${sources[1]}$`);
  for (const p of ["/", "/quote", "/services", "/services/window-cleaning", "/about"]) {
    assert.ok(pattern.test(p), `${p} should be previewable`);
  }
  for (const p of [
    "/_next/static/chunks/main.js",
    "/api/leads",
    "/api",
    "/admin",
    "/admin/site/preview",
    "/account/rewards",
    "/crew/today",
    "/portal/x",
    "/q/abc",
    "/v/abc",
    "/pay/abc",
    "/hub/abc",
    "/robots.txt",
    "/sitemap.xml",
    "/images/logo.png",
  ]) {
    assert.ok(!pattern.test(p), `${p} must never reach middleware`);
  }

  // The switch is not read per request any more.
  assert.ok(!/PVS_UI_V2|isUiV2SwitchOn|v2SwitchRewrites\(/.test(mw.replace(/\/\*[\s\S]*?\*\//g, "")), "middleware must not read the site-wide switch");
  // Every response it returns is marked, so its absence proves it did not run.
  assert.ok(mw.includes("UI_V2_HEADER"));
  assert.equal(UI_V2_HEADER, "x-pvs-ui-v2");
  // Nothing slow or breakable.
  assert.ok(!/\bfetch\(/.test(mw), "middleware must not fetch");
  assert.ok(!/prisma|@\/lib\/db|admin-session/.test(mw), "middleware must not load the database or the staff session");
  assert.ok(!existsSync(join(process.cwd(), "app", V2_NOT_FOUND_PATH)));
});

test("lib/ui-v2.ts can be loaded by next.config.js: no imports", () => {
  const src = readFileSync(join(process.cwd(), "lib/ui-v2.ts"), "utf8");
  assert.ok(!/^\s*import\s/m.test(src), "lib/ui-v2.ts must not import anything");
  assert.ok(!/^\s*(export\s+)?(enum|namespace)\s/m.test(src), "no enums or namespaces: Node cannot strip them");
});

test("if next.config.js wires the switch, it does so before the files and from the shared list", () => {
  const cfg = readFileSync(join(process.cwd(), "next.config.js"), "utf8");
  if (!cfg.includes("v2SwitchRewrites")) return; // not wired yet: the switch then does nothing, which is safe
  assert.match(cfg, /beforeFiles/);
  assert.match(cfg, /lib\/ui-v2/);
});

test("the sitemap and robots never mention /v2", () => {
  const sitemap = readFileSync(join(process.cwd(), "app/sitemap.ts"), "utf8");
  const robots = readFileSync(join(process.cwd(), "app/robots.ts"), "utf8");
  assert.ok(!sitemap.includes("/v2"));
  assert.ok(!robots.includes("/v2"));
  assert.equal(v2TwinFor("/sitemap.xml"), null);
  assert.equal(v2TwinFor("/robots.txt"), null);
});
