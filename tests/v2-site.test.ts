import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { V2_TWINS } from "../lib/ui-v2";
import { SERVICE_OPTIONS, publicRequestSchema } from "../lib/crm/quote-shared";
import { services } from "../lib/content/services";
import { serviceAreas } from "../lib/content/service-areas";
import { V2_NAV, V2_NAV_MAX } from "../components/v2/nav";
import { allFooterHrefs } from "../lib/v2/footer-links";
import { HOUSE_PARTS, jobsFor, parseParts, quoteHrefForParts, servicesFor } from "../lib/v2/house-parts";
import { HOME_REASONS, VETERAN_CALLOUT } from "../lib/v2/home-content";
import { ABOUT_INTRO_AFTER_NAME, ABOUT_PROMISE, ABOUT_SAM, ABOUT_STORY, ABOUT_TITLE, ABOUT_VALUES } from "../lib/v2/about-content";
import { HOURS_PLAIN, SERVICE_AREA_PLAIN, VETERAN_LINE, VETERAN_SHORT } from "../lib/v2/brand";
import { isSnowingNow, seasonFor, type Season } from "../lib/v2/season";
import {
  OTHER_TOWN,
  QUOTE_ENDPOINT,
  QUOTE_STEPS,
  QUOTE_STORAGE_MAX_AGE_MS,
  QUOTE_STORAGE_VERSION,
  applyQuery,
  buildPayload,
  composeDetails,
  emptyDraft,
  firstStepWithErrors,
  hasAnswers,
  parseSaved,
  preselectForSlug,
  questionsFor,
  serializeSaved,
  stepErrors,
  type QuoteDraft,
} from "../lib/v2/quote-flow";

/**
 * The redesigned public site (ui_v2): chrome, home, house builder, quote form.
 * Nothing here talks to the network or a database: the one test that runs the
 * request address uses a fake fetch and fake keys, as tests/lead-safety.test.ts does.
 */

const ROOT = join(__dirname, "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
/** Page source as a reader sees it: entities decoded, line breaks folded. */
const flat = (s: string) => s.replace(/&apos;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const SEASONS: Season[] = ["winter", "spring", "summer", "fall"];

function walk(dir: string): string[] {
  const full = join(ROOT, dir);
  if (!existsSync(full)) return [];
  return readdirSync(full).flatMap((name) => {
    const rel = `${dir}/${name}`;
    return statSync(join(ROOT, rel)).isDirectory() ? walk(rel) : [rel];
  });
}

/** Files this work owns. The kit page and the photo pages belong to others. */
const MINE = [
  ...walk("components/v2"),
  ...walk("lib/v2"),
  ...walk("app/(v2)/v2").filter((f) => !f.includes("/kit/") && !f.includes("/our-work/") && !f.includes("/photos/")),
  "docs/decisions/site.md",
].filter((f) => existsSync(join(ROOT, f)));

const filled = (over: Partial<QuoteDraft> = {}): QuoteDraft => ({
  ...emptyDraft(),
  services: ["Window cleaning", "Snow removal"],
  parts: ["windows", "driveway"],
  streetAddress: "12 Test Street",
  town: "Petawawa",
  postalCode: "K8H 1A1",
  property: { kind: "My home", storeys: "Two", driveway: "Double" },
  timing: "In the next few weeks",
  firstName: "Marie",
  lastName: "Tester",
  phone: "(613) 555-0199",
  email: "marie@example.com",
  smsOk: true,
  note: "Gate code is on the fence.",
  ...over,
});

// ---- Addresses, metadata, robots ---------------------------------------------

test("every twinned page built here keeps the current page's metadata, word for word", async () => {
  const mine = Object.entries(V2_TWINS).filter(([, twin]) => !twin.to.includes("*") && !twin.to.startsWith("/v2/our-work"));
  assert.ok(mine.length >= 2, "home and quote are twinned");
  for (const [path, twin] of mine) {
    const v1File = `app${path === "/" ? "" : path}/page.tsx`;
    const v2File = `app/(v2)${twin.to}/page.tsx`;
    assert.ok(existsSync(join(ROOT, v1File)), `${v1File} exists`);
    assert.ok(existsSync(join(ROOT, v2File)), `${v2File} exists`);
    const v1 = (await import(`../${v1File}`)) as { metadata?: unknown };
    const v2 = (await import(`../${v2File}`)) as { metadata?: unknown };
    assert.ok(v1.metadata, `${path}: the current page has metadata`);
    assert.deepEqual(v2.metadata, v1.metadata, `${path}: title, description, canonical and Open Graph are identical`);
    const canonical = (v2.metadata as { alternates?: { canonical?: string } }).alternates?.canonical;
    assert.equal(canonical, path, `${path}: the canonical address is the real one`);
  }
});

test("twins stay a private preview: none is switched on, none sets robots, none links to /v2", () => {
  for (const [path, twin] of Object.entries(V2_TWINS)) assert.equal(twin.ready, false, `${path} stays off until the owner switches it on`);
  for (const file of MINE.filter((f) => /\.(tsx?|css)$/.test(f))) {
    const src = read(file);
    if (file.endsWith("page.tsx")) assert.ok(!/\brobots\b\s*[:=]/.test(src), `${file} must not set robots`);
    assert.ok(!/href=["'`{]+\/v2(\/|["'`])/.test(src), `${file} links to a real address, never /v2`);
  }
});

test("no long dashes and no emoji in the new pages or their notes", () => {
  for (const file of MINE) {
    const src = read(file).replace(/\\u20\d\d/g, "");
    assert.ok(!/[\u2012-\u2015]/.test(src), `${file} has a long dash`);
    assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(src), `${file} has an emoji`);
  }
});

// ---- Chrome ----------------------------------------------------------------

test("the menu has five items or fewer, all real addresses, and the header has one filled button", () => {
  assert.ok(V2_NAV.length <= V2_NAV_MAX && V2_NAV_MAX <= 5);
  for (const item of V2_NAV) assert.ok(item.href.startsWith("/") && !item.href.startsWith("/v2"), item.href);
  const header = read("components/v2/Header.tsx");
  assert.equal((header.match(/<HeaderQuoteButton/g) ?? []).length, 1, "one quote button");
  assert.ok(!/variant="primary"/.test(header), "no other filled button in the header");
  assert.ok(header.includes("telHref()"), "the phone number is a tap-to-call link");
  assert.ok(header.includes("VETERAN_LINE"), "who PVS is, in the header");
});

test("the footer keeps every link the current footer has", () => {
  const src = read("components/footer.tsx");
  const have = new Set(allFooterHrefs());
  const literal = [...src.matchAll(/href="(\/[^"]*)"/g)].map((m) => m[1]);
  assert.ok(literal.length >= 15, "found the current footer's links");
  for (const href of literal) assert.ok(have.has(href), `footer is missing ${href}`);
  const core = [...src.matchAll(/^\s+"([a-z-]+)",$/gm)].map((m) => m[1]);
  assert.ok(core.length >= 9, "found the current footer's service list");
  for (const slug of core) assert.ok(have.has(`/services/${slug}`), `footer is missing /services/${slug}`);
  for (const area of serviceAreas) assert.ok(have.has(`/service-areas/${area.slug}`), `footer is missing ${area.name}`);
  for (const start of ["tel:", "mailto:", "https://"]) assert.ok([...have].some((h) => h.startsWith(start)), `footer has a ${start} link`);
  assert.ok(read("components/v2/Footer.tsx").includes("VETERAN_LINE"), "who PVS is, in the footer");
});

test("brand wording is the site's own, with dashes written as words", () => {
  assert.equal(VETERAN_SHORT, "Veteran operated");
  assert.ok(read("components/home/crew-strip.tsx").includes(VETERAN_SHORT), "wording exists on the current site");
  assert.ok(flat(read("components/home/hero.tsx")).includes("Locally owned & veteran operated"));
  assert.equal(VETERAN_LINE, "Locally owned and veteran operated");
  assert.equal(HOURS_PLAIN, "Mon to Fri, 8:00am to 5:00pm");
  assert.equal(SERVICE_AREA_PLAIN, "Petawawa, Pembroke and the Ottawa Valley");
});

test("home page wording is copied from the current site, not invented", () => {
  const why = flat(read("components/home/why-number-one.tsx"));
  for (const r of HOME_REASONS) {
    assert.ok(why.includes(r.title), `reason title: ${r.title}`);
    assert.ok(why.includes(r.body), `reason text: ${r.title}`);
    if (r.link) assert.ok(why.includes(r.link.href) && why.includes(r.link.label), `reason link: ${r.title}`);
  }
  const vet = flat(read("components/home/veteran-callout.tsx"));
  assert.ok(vet.includes(VETERAN_CALLOUT.title));
  for (const sentence of [...VETERAN_CALLOUT.body.split(/(?<=[.?]) /), ...VETERAN_CALLOUT.points, "Just mention your service when you request a quote.", "Not combinable with other offers above 10%, we always apply whichever discount saves you more."]) {
    assert.ok(vet.includes(sentence), `veteran wording: ${sentence}`);
  }
  const home = read("app/(v2)/v2/page.tsx");
  assert.ok(home.includes("Built to be the #1 snow removal company in town. Here is why."), "the #1 line is the existing one, with its reasons");
  assert.ok(!/fastest in|#1 in|number one in|best in town/i.test(home), "no bare #1 or fastest claim");
  assert.ok(!/\$\s?\d/.test(home + read("components/v2/home/HouseBuilder.tsx") + read("components/v2/quote/QuoteFlow.tsx") + read("lib/v2/house-parts.ts") + read("lib/v2/quote-flow.ts")), "no prices");
});

// ---- Season and snow -----------------------------------------------------------

test("the scene follows the season in the Ottawa Valley, and snow falls only on a snow report", () => {
  assert.equal(seasonFor(new Date("2026-12-27T15:00:00Z")), "winter");
  assert.equal(seasonFor(new Date("2026-07-15T15:00:00Z")), "summer");
  assert.equal(seasonFor(new Date("2026-04-15T15:00:00Z")), "spring");
  assert.equal(seasonFor(new Date("2026-10-15T15:00:00Z")), "fall");
  // 1 March, 02:00 UTC is still 28 February in the Valley.
  assert.equal(seasonFor(new Date("2026-03-01T02:00:00Z")), "winter");
  assert.equal(isSnowingNow({ weather: { towns: [{ icon: "cloud" }, { icon: "snow" }] } }), true);
  assert.equal(isSnowingNow({ weather: { towns: [{ icon: "heavy-snow" }] } }), true);
  assert.equal(isSnowingNow({ weather: { towns: [{ icon: "cloud" }, { icon: "rain" }] } }), false);
  for (const odd of [null, undefined, {}, { weather: null }, { weather: { towns: "snow" } }, "snow"]) assert.equal(isSnowingNow(odd), false);
  const snow = read("components/v2/home/SnowFall.tsx");
  assert.ok(snow.includes("/api/site/weather") && snow.includes("prefers-reduced-motion"), "weather feed and reduced motion");
});

// ---- House builder -----------------------------------------------------------

test("every part of the house is a big enough target, inside the drawing, and none overlap", () => {
  assert.equal(HOUSE_PARTS.length, 9);
  for (const p of HOUSE_PARTS) {
    // 67 of 400 units is 48 px when the drawing is 288 px wide (a 320 px phone).
    assert.ok(p.box.w >= 67 && p.box.h >= 67, `${p.label} is at least 48 px both ways on a 320 px phone`);
    assert.ok(p.label.toLowerCase().includes(p.short.toLowerCase()), `${p.label}: the word on the picture is part of the button's full name`);
    assert.ok(p.box.x >= 0 && p.box.y >= 0 && p.box.x + p.box.w <= 400 && p.box.y + p.box.h <= 400, `${p.label} is inside the drawing`);
  }
  for (const a of HOUSE_PARTS) {
    for (const b of HOUSE_PARTS) {
      if (a.id >= b.id) continue;
      const apart = a.box.x + a.box.w <= b.box.x || b.box.x + b.box.w <= a.box.x || a.box.y + a.box.h <= b.box.y || b.box.y + b.box.h <= a.box.y;
      assert.ok(apart, `${a.label} and ${b.label} do not overlap`);
    }
  }
  const builder = read("components/v2/home/HouseBuilder.tsx");
  assert.ok(builder.includes("aria-pressed") && builder.includes('type="checkbox"'), "real buttons with a pressed state, and a checklist");
});

test("house parts turn into the request form's own services, in every season", () => {
  for (const season of SEASONS) {
    for (const p of HOUSE_PARTS) {
      assert.ok((SERVICE_OPTIONS as readonly string[]).includes(p.service(season)), `${p.label} in ${season}`);
      assert.ok(p.job(season).length > 5);
    }
  }
  assert.deepEqual(parseParts("gutters, WINDOWS,nonsense,windows"), ["gutters", "windows"]);
  assert.deepEqual(parseParts(null), []);
  assert.deepEqual(servicesFor(["driveway", "walkway", "windows"], "winter"), ["Window cleaning", "Snow removal"]);
  assert.deepEqual(servicesFor(["driveway"], "summer"), ["Pressure or house washing"]);
  assert.deepEqual(jobsFor(["driveway"], "winter"), ["Clear snow from the driveway"]);
  assert.equal(quoteHrefForParts(["windows", "gutters"]), "/quote?parts=gutters,windows");
  assert.equal(quoteHrefForParts([]), "/quote");
});

// ---- Quote form ----------------------------------------------------------------

test("the quote form asks one thing at a time and checks each step with the server's own rules", () => {
  assert.deepEqual(QUOTE_STEPS.map((s) => s.id), ["services", "address", "property", "timing", "name", "contact", "review"]);
  const blank = emptyDraft();
  assert.ok(stepErrors("services", blank, "winter").services, "a service is needed");
  assert.deepEqual(stepErrors("address", blank, "winter"), {}, "the address is optional, as on the current form");
  assert.deepEqual(stepErrors("property", blank, "winter"), {});
  assert.deepEqual(stepErrors("timing", blank, "winter"), {});
  assert.equal(stepErrors("name", blank, "winter").firstName, "Please enter your first name");
  assert.equal(stepErrors("contact", { ...blank, firstName: "Sam" }, "winter").phone, "Please leave a phone number or an email so we can reach you");
  assert.equal(stepErrors("contact", { ...blank, firstName: "Sam", phone: "555-0199" }, "winter").phone, "Phone numbers need 10 digits");
  assert.equal(stepErrors("contact", { ...blank, firstName: "Sam", email: "not-an-email" }, "winter").email, "That email address does not look right");
  assert.deepEqual(stepErrors("contact", { ...blank, firstName: "Sam", email: "sam@example.com" }, "winter"), {});
  assert.ok(stepErrors("address", { ...blank, town: OTHER_TOWN }, "winter").city, "the other town must be typed");
  assert.equal(firstStepWithErrors(blank, "winter"), "services");
  assert.equal(firstStepWithErrors({ ...filled(), firstName: "" }, "winter"), "name");
  assert.equal(firstStepWithErrors(filled(), "winter"), null);
  assert.ok(stepErrors("review", filled({ note: "x".repeat(2000), streetAddress: "y" }), "winter").details === undefined, "a full note still fits");
});

test("what the quote form sends is field for field what the current form sends, to the same address", () => {
  assert.equal(QUOTE_ENDPOINT, "/api/crm/request");
  const v1 = read("components/crm-public/request-form.tsx");
  assert.ok(v1.includes('fetch("/api/crm/request"'), "the current form posts to the same address");
  const payload = buildPayload(filled(), "winter");
  assert.deepEqual(Object.keys(payload).sort(), ["city", "details", "email", "firstName", "lastName", "phone", "postalCode", "services", "smsOk", "streetAddress", "website"]);
  const parsed = publicRequestSchema.safeParse(payload);
  assert.ok(parsed.success, "the server's schema accepts it");
  assert.deepEqual(payload.services, ["Window cleaning", "Snow removal"], "services in the form's own order");
  assert.equal(payload.city, "Petawawa");
  assert.equal(buildPayload(filled({ town: OTHER_TOWN, townOther: " Barry's Bay " }), "winter").city, "Barry's Bay");
  const details = composeDetails(filled(), "winter");
  for (const part of ["Picked on the house: Clean the windows; Clear snow from the driveway.", "How many storeys? Two.", "How big is the driveway? Double.", "Timing: In the next few weeks.", "Gate code is on the fence."]) {
    assert.ok(details.includes(part), part);
  }
  assert.ok(!details.includes("yard"), "a question for a service not chosen is left out");
  assert.equal(composeDetails({ ...emptyDraft(), note: "  Just this.  " }, "winter"), "Just this.");
  const flow = read("components/v2/quote/QuoteFlow.tsx");
  assert.ok(flow.includes('name="website"') && flow.includes("tabIndex={-1}"), "the same spam trap field");
  assert.ok(flow.includes("Text me about my quote and appointments. Message rates may apply. Reply STOP any time to opt out."), "the same texting consent wording");
  assert.ok(!/gtag|fbq|dataLayer|\/api\/track/.test(flow + read("components/v2/home/HouseBuilder.tsx")), "no new analytics events: page views stay with the root layout, as today");
});

test("property questions follow the services chosen", () => {
  assert.deepEqual(questionsFor([]).map((q) => q.id), ["kind"]);
  assert.deepEqual(questionsFor(["Snow removal"]).map((q) => q.id), ["kind", "driveway"]);
  assert.deepEqual(questionsFor(["Gutter cleaning", "Lawn mowing"]).map((q) => q.id), ["kind", "storeys", "yard"]);
});

test("a service named in the address is preselected, and none is ever lost", () => {
  for (const s of services) assert.ok(preselectForSlug(s.slug), `${s.slug} is understood`);
  assert.deepEqual(preselectForSlug("gutter-cleaning"), { option: "Gutter cleaning", askedFor: "" });
  assert.deepEqual(preselectForSlug("junk-removal"), { option: "Something else", askedFor: "Junk Removal" });
  assert.equal(preselectForSlug("<script>"), null);
  assert.equal(preselectForSlug(undefined), null);
  const fromBuilder = applyQuery(emptyDraft(), { parts: "windows,driveway", service: "hedge-trimming" }, "winter");
  assert.deepEqual(fromBuilder.services, ["Window cleaning", "Snow removal", "Something else"]);
  assert.deepEqual(fromBuilder.parts, ["windows", "driveway"]);
  assert.ok(composeDetails(fromBuilder, "winter").includes("Asked about: Hedge Trimming & Shrub Care."));
  const kept = applyQuery(filled(), { service: "lawn-mowing" }, "winter");
  assert.ok(kept.services.includes("Snow removal") && kept.services.includes("Lawn mowing"), "answers already given are kept");
  assert.equal(kept.firstName, "Marie");
});

test("answers are saved under a version, come back after a reload, and a bad save is dropped", () => {
  const now = 1_800_000_000_000;
  const raw = serializeSaved(filled({ website: "http://spam.example" }), "contact", now);
  const back = parseSaved(raw, now + 1000);
  assert.ok(back);
  assert.equal(back.step, "contact");
  assert.deepEqual(back.draft, filled(), "every answer comes back, the spam trap does not");
  assert.equal(JSON.parse(raw).v, QUOTE_STORAGE_VERSION);
  assert.equal(parseSaved(raw, now + QUOTE_STORAGE_MAX_AGE_MS + 1), null, "an old save is dropped");
  assert.equal(parseSaved(raw.replace(`"v":${QUOTE_STORAGE_VERSION}`, '"v":0'), now), null, "another version is dropped");
  for (const bad of [null, "", "not json", "[]", "{}", '{"v":1}', '{"v":1,"at":"x","draft":{}}']) assert.equal(parseSaved(bad, now), null);
  const hostile = parseSaved(JSON.stringify({ v: QUOTE_STORAGE_VERSION, at: now, step: "nowhere", draft: { services: ["Snow removal", "Free money"], parts: ["windows", 7, "roof"], town: "Mars", firstName: "x".repeat(500), property: { storeys: "Nine", kind: "My home" }, smsOk: "yes", timing: "never" } }), now);
  assert.ok(hostile);
  assert.equal(hostile.step, "services");
  assert.deepEqual(hostile.draft.services, ["Snow removal"]);
  assert.deepEqual(hostile.draft.parts, ["windows"]);
  assert.equal(hostile.draft.town, "");
  assert.equal(hostile.draft.firstName.length, 60);
  assert.deepEqual(hostile.draft.property, { kind: "My home" });
  assert.equal(hostile.draft.smsOk, false);
  assert.equal(hostile.draft.timing, "");
  assert.equal(hasAnswers(emptyDraft()), false);
  assert.equal(hasAnswers({ ...emptyDraft(), note: "hi" }), true);
  const flow = read("components/v2/quote/QuoteFlow.tsx");
  assert.ok(flow.includes("removeItem(QUOTE_STORAGE_KEY)"), "cleared after a successful send");
  assert.ok(flow.includes("popstate") && flow.includes("pushState"), "the browser's Back moves between questions");
});

test("the quote page never changes where a request goes", () => {
  const page = read("app/(v2)/v2/quote/page.tsx");
  assert.ok(page.includes('import { LeadForm } from "@/components/lead-form"'), "the current form is used as it is while requests go through Aurora");
  assert.ok(page.includes("requestsMode()"), "the same switch decides");
  const mode = read("lib/v2/requests-mode.ts");
  assert.ok(mode.includes('moduleSource(db, "requests")') && mode.includes('return "aurora"'), "fail safe to the Aurora form, as the current form does");
  assert.ok(/mode === "live"\)\s*\{\s*const res = await fetch\(QUOTE_ENDPOINT/.test(read("components/v2/quote/QuoteFlow.tsx")), "practice mode never calls the request address");
});

// ---- The request address, with a fake fetch: nothing leaves this machine ---------

type Sent = { url: string; body: Record<string, unknown> };

async function sandbox<T>(env: Record<string, string>, fn: (sent: Sent[]) => Promise<T>): Promise<T> {
  const saved = { ...process.env };
  const realFetch = globalThis.fetch;
  const real = { log: console.log, warn: console.warn, error: console.error };
  const sent: Sent[] = [];
  try {
    for (const k of ["DATABASE_URL", "RESEND_API_KEY", "OWNER_NOTIFY_EMAIL", "OWNER_NOTIFY_PHONE", "OWNER_SMS_GATEWAY", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM_NUMBER"]) delete process.env[k];
    Object.assign(process.env, env);
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      let body: Record<string, unknown> = {};
      try { body = JSON.parse(String(init?.body ?? "{}")); } catch { /* not JSON: not needed here */ }
      sent.push({ url: String(url), body });
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
    console.log = () => {};
    console.warn = () => {};
    console.error = () => {};
    return await fn(sent);
  } finally {
    globalThis.fetch = realFetch;
    Object.assign(console, real);
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
}

const post = (body: unknown, ip: string) =>
  new NextRequest(`http://localhost${QUOTE_ENDPOINT}`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify(body) });

test("a request from the new quote form reaches the owner through the same request address", async () => {
  await sandbox({ RESEND_API_KEY: "re_test", OWNER_NOTIFY_EMAIL: "owner@example.com" }, async (sent) => {
    const { POST } = await import("../app/api/crm/request/route");
    const res = await POST(post(buildPayload(filled(), "winter"), "203.0.113.41"));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
    assert.equal(sent.length, 1, "one owner alert, to the fake email service");
    assert.ok(sent[0].url.includes("resend.com"));
    const text = JSON.stringify(sent[0].body);
    for (const part of ["Marie Tester", "(613) 555-0199", "12 Test Street", "Petawawa", "Snow removal", "Window cleaning", "How many storeys? Two.", "Gate code is on the fence."]) assert.ok(text.includes(part), part);
  });
});

test("the spam trap still works for the new form, and a bad request is turned away by the same rules", async () => {
  await sandbox({ RESEND_API_KEY: "re_test", OWNER_NOTIFY_EMAIL: "owner@example.com" }, async (sent) => {
    const { POST } = await import("../app/api/crm/request/route");
    const trapped = await POST(post(buildPayload(filled({ website: "http://spam.example" }), "winter"), "203.0.113.42"));
    assert.equal(trapped.status, 200);
    assert.equal(sent.length, 0, "a robot's request alerts nobody");
    const bad = await POST(post(buildPayload(filled({ phone: "", email: "" }), "winter"), "203.0.113.42"));
    assert.equal(bad.status, 400);
    assert.deepEqual(await bad.json(), { error: "Please leave a phone number or an email so we can reach you", field: "phone" });
    assert.equal(sent.length, 0);
  });
});

// ---- Photos ------------------------------------------------------------------

/**
 * The only photo files the new pages may show. Each was opened and looked at,
 * and each is on the photo audit's cleared list (docs/decisions/site.md).
 * A photo with a house number, a street address, a licence plate or a client's
 * sign must never be added here. Adding any file means looking at it first.
 */
const VETTED_PHOTOS = [
  "/images/beforeafter/window-after.jpg",
  "/images/beforeafter/window-before.jpg",
  "/images/careers/crew-roof-gutter-work.webp",
  "/images/careers/crew-window-squeegee.webp",
  "/images/fleet/crew-group-tractors-shop.webp",
  "/images/fleet/tractor-lineup-blue-sky.webp",
  "/images/gallery/house-washing/white-siding-clean-after-wash-pembroke.webp",
  "/images/gallery/junk-removal/dump-trailer-loaded-renovation-debris.webp",
  "/images/gallery/lawn-mowing/fresh-mow-stripes-front-lawn.webp",
  "/images/gallery/snow-removal/aerial-tractor-plowing-snowy-street.webp",
  "/images/gallery/snow-removal/aerial-tractor-wooded-driveway.webp",
  "/images/gallery/snow-removal/night-snow-plume-tractor.webp",
  "/images/gallery/window-cleaning/ladder-second-storey-window-cleaning.webp",
];

test("photos: the new pages show only vetted photo files, and each file exists", () => {
  const found = new Set<string>();
  for (const file of MINE) {
    for (const m of read(file).matchAll(/["'`](\/images\/[^"'`]+)["'`]/g)) found.add(m[1]);
  }
  found.delete("/images/logo.png");
  assert.ok(found.size > 0, "the scan found the photo list");
  for (const src of found) {
    assert.ok(VETTED_PHOTOS.includes(src), `${src} is not on the vetted list: look at the photo before adding it`);
    assert.ok(existsSync(join(ROOT, "public", src)), `${src} exists`);
  }
});

test("photos: none of the current site's flagged photos or mismatched pairs is reused", () => {
  const flagged = [
    "tractor-cleared-driveway-bluebird-day",
    "tractor-snowblowing-sunrise-residential",
    "crew-ladder-gutters",
    "interlock-walkway",
    "house-before",
    "house-after",
    "before-after-slider",
    "before-after-section",
  ];
  for (const file of MINE.filter((f) => !f.endsWith(".md"))) {
    const text = read(file);
    for (const name of flagged) assert.ok(!text.includes(name), `${file} must not use ${name}`);
  }
});

test("about: every sentence is the current About page's own", () => {
  const source = flat(read("app/about/page.tsx"));
  const lines = [
    ABOUT_TITLE,
    ABOUT_INTRO_AFTER_NAME,
    ...ABOUT_STORY,
    ABOUT_PROMISE.before,
    ABOUT_PROMISE.strong,
    ABOUT_PROMISE.after,
    ...ABOUT_VALUES.flatMap((v) => [v.title, v.body]),
    ABOUT_SAM.kicker,
    ABOUT_SAM.title,
    ABOUT_SAM.before,
    ABOUT_SAM.plannerLabel,
    ABOUT_SAM.between,
    ABOUT_SAM.guidesLabel,
  ];
  for (const line of lines) assert.ok(source.includes(flat(line)), `not on the current About page: ${line.slice(0, 60)}`);
  const page = read("app/(v2)/v2/about/page.tsx");
  for (const href of ["/seasonal-planner", "/guides"]) assert.ok(page.includes(`href="${href}"`), `the About page keeps its link to ${href}`);
});
