import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { V2_TWINS } from "../lib/ui-v2";
import { services } from "../lib/content/services";
import { serviceAreas } from "../lib/content/service-areas";
import { V2_NAV, V2_NAV_MAX } from "../components/v2/nav";
import { allFooterHrefs } from "../lib/v2/footer-links";
import { HOUSE_PARTS, jobsFor, parseParts, quoteHrefForParts, servicesFor } from "../lib/v2/house-parts";
import { HOME_REASONS, VETERAN_CALLOUT } from "../lib/v2/home-content";
import { ABOUT_INTRO_AFTER_NAME, ABOUT_PROMISE, ABOUT_SAM, ABOUT_STORY, ABOUT_TITLE, ABOUT_VALUES } from "../lib/v2/about-content";
import { WINTER_FAQS, WINTER_TRUST_STRIP } from "../lib/v2/winter-content";
import { HOURS_PLAIN, SERVICE_AREA_PLAIN, VETERAN_LINE, VETERAN_SHORT } from "../lib/v2/brand";
import { isSnowingNow, seasonFor, type Season } from "../lib/v2/season";
import { PHOTOS, PHOTO_SERVICES, getPair, getPhoto } from "../lib/photos/manifest";
import { quoteHref } from "../lib/photos/quote";
import { PRIVATE_PHOTO_PATHS } from "../lib/photos-private";
import { SITE_PHOTOS } from "../components/v2/photos";
import { photoPlanFor, photosForPlan } from "../lib/v2/service-photos";
import {
  QUOTE_SERVICES,
  QUOTE_STEPS,
  QUOTE_STORAGE_MAX_AGE_MS,
  QUOTE_STORAGE_VERSION,
  applyQuery,
  composeSummary,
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
  property: { kind: "My home", storeys: "Two", driveway: "Double" },
  timing: "In the next few weeks",
  note: "The dog is friendly.",
  ...over,
});

// ---- Addresses, metadata, robots ---------------------------------------------

test("every twinned page built here keeps the current page's metadata, word for word", async () => {
  const mine = Object.entries(V2_TWINS).filter(([, twin]) => !twin.to.includes("*") && !twin.to.startsWith("/v2/our-work") && !twin.to.startsWith("/v2/services/"));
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

test("every service has a twin of its own, with the current page's metadata, word for word", async () => {
  // The town pages below each service have "/*" lines of their own: tests/v2-towns.test.ts.
  const listed = Object.keys(V2_TWINS).filter((k) => k.startsWith("/services/") && !k.endsWith("/*")).sort();
  assert.deepEqual(listed, services.map((s) => `/services/${s.slug}`).sort(), "one twin per service");
  const v1 = await import("../app/services/[slug]/page");
  const v2 = await import("../app/(v2)/v2/services/[slug]/page");
  assert.deepEqual(v2.generateStaticParams(), v1.generateStaticParams());
  for (const s of services) {
    assert.equal(V2_TWINS[`/services/${s.slug}`].to, `/v2/services/${s.slug}`);
    const params = Promise.resolve({ slug: s.slug });
    const [a, b] = [await v1.generateMetadata({ params }), await v2.generateMetadata({ params })];
    assert.ok(a.title && a.description, s.slug);
    assert.deepEqual(b, a, `${s.slug}: title, description, canonical and Open Graph are identical`);
    assert.equal(b.alternates?.canonical, `/services/${s.slug}`);
  }
  // The search-engine markup is built by the same lines as on the current page.
  const ld = (text: string) => {
    const from = text.indexOf("const jsonLd: object[] = [");
    const last = text.indexOf('acceptedAnswer: { "@type": "Answer", text: f.a }', from);
    assert.ok(from > 0 && last > from);
    return flat(text.slice(from, text.indexOf("\n  }\n", last)));
  };
  assert.equal(ld(read("app/(v2)/v2/services/[slug]/page.tsx")), ld(read("app/services/[slug]/page.tsx")));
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
  assert.equal(SERVICE_AREA_PLAIN, "Petawawa, Pembroke, Deep River and Chalk River");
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
  const home = read("app/(v2)/v2/page.tsx") + read("components/v2/SixReasons.tsx");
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

test("house parts turn into services on the guided questions' list, in every season", () => {
  for (const season of SEASONS) {
    for (const p of HOUSE_PARTS) {
      assert.ok((QUOTE_SERVICES as readonly string[]).includes(p.service(season)), `${p.label} in ${season}`);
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

// ---- Guided quote questions ------------------------------------------------------

test("the guided questions ask one thing at a time, and only the first must be answered", () => {
  assert.deepEqual(QUOTE_STEPS.map((s) => s.id), ["services", "property", "timing", "review"]);
  assert.deepEqual(stepErrors("services", emptyDraft()), { services: "Pick at least one thing we can help with" });
  assert.equal(firstStepWithErrors(emptyDraft()), "services");
  assert.equal(firstStepWithErrors({ ...emptyDraft(), services: ["Lawn mowing"] }), null);
  for (const step of QUOTE_STEPS) assert.deepEqual(stepErrors(step.id, filled()), {}, `${step.id} is complete`);
});

test("the written request carries every answer in plain lines, with no price", () => {
  const text = composeSummary(filled(), "winter");
  assert.equal(
    text,
    [
      "I would like a quote for: Window cleaning, Snow removal.",
      "Picked on the house: Clean the windows; Clear snow from the driveway.",
      "What kind of property is it? My home.",
      "How many storeys? Two.",
      "How big is the driveway? Double.",
      "Timing: In the next few weeks.",
      "The dog is friendly.",
    ].join("\n")
  );
  assert.ok(!/\$\s?\d/.test(text));
  assert.equal(composeSummary(emptyDraft(), "summer"), "");
});

test("the guided questions ask for nothing personal: the request form asks for that, once", () => {
  const keys = Object.keys(emptyDraft()).sort();
  assert.deepEqual(keys, ["askedFor", "note", "parts", "property", "services", "timing"]);
  const flow = read("components/v2/quote/QuoteFlow.tsx");
  for (const field of ['type="email"', 'type="tel"', "firstName", "lastName", "streetAddress", "postalCode", 'autoComplete="']) {
    assert.ok(!flow.includes(field), `the questions do not ask for ${field}`);
  }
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
  assert.ok(composeSummary(fromBuilder, "winter").includes("Asked about: Hedge Trimming & Shrub Care."));
  const kept = applyQuery(filled(), { service: "lawn-mowing" }, "winter");
  assert.ok(kept.services.includes("Snow removal") && kept.services.includes("Lawn mowing"), "answers already given are kept");
  assert.equal(kept.note, "The dog is friendly.");
});

test("answers are saved under a version, come back after a reload, and a bad save is dropped", () => {
  const now = 1_800_000_000_000;
  const raw = serializeSaved(filled(), "timing", now);
  const back = parseSaved(raw, now + 1000);
  assert.ok(back);
  assert.equal(back.step, "timing");
  assert.deepEqual(back.draft, filled(), "every answer comes back");
  assert.equal(JSON.parse(raw).v, QUOTE_STORAGE_VERSION);
  assert.equal(parseSaved(raw, now + QUOTE_STORAGE_MAX_AGE_MS + 1), null, "an old save is dropped");
  assert.equal(parseSaved(raw.replace(`"v":${QUOTE_STORAGE_VERSION}`, '"v":1'), now), null, "the earlier version, which kept a name and number, is dropped");
  for (const bad of [null, "", "not json", "[]", "{}", '{"v":2}', '{"v":2,"at":"x","draft":{}}']) assert.equal(parseSaved(bad, now), null);
  const hostile = parseSaved(
    JSON.stringify({
      v: QUOTE_STORAGE_VERSION,
      at: now,
      step: "nowhere",
      draft: { services: ["Snow removal", "Free money"], parts: ["windows", 7, "roof"], firstName: "Marie", phone: "6135550199", note: "x".repeat(5000), property: { kind: "My home", storeys: "Nine" }, timing: "Yesterday" },
    }),
    now
  );
  assert.ok(hostile);
  assert.equal(hostile.step, "services");
  assert.deepEqual(hostile.draft.services, ["Snow removal"]);
  assert.deepEqual(hostile.draft.parts, ["windows"]);
  assert.deepEqual(hostile.draft.property, { kind: "My home" });
  assert.equal(hostile.draft.timing, "");
  assert.equal(hostile.draft.note.length, 2000);
  assert.deepEqual(Object.keys(hostile.draft).sort(), Object.keys(emptyDraft()).sort(), "nothing personal from an old save is carried over");
  assert.equal(hasAnswers(emptyDraft()), false);
  assert.equal(hasAnswers({ ...emptyDraft(), note: "hi" }), true);
  const flow = read("components/v2/quote/QuoteFlow.tsx");
  assert.ok(flow.includes("removeItem(QUOTE_STORAGE_KEY)"), "Start over clears the save");
  assert.ok(flow.includes("popstate") && flow.includes("pushState"), "the browser's Back moves between questions");
});

// ---- Where a request goes: only the site's own request form ------------------------

const CODE = MINE.filter((f) => /\.tsx?$/.test(f));

test("a request is sent only by the site's request form: the new pages send nothing themselves", () => {
  // The one network call in the new pages is the weather report for the snow.
  for (const file of CODE) {
    const text = read(file);
    const calls = [...text.matchAll(/\bfetch\(([^)]*)\)/g)].map((m) => m[1]);
    for (const call of calls) assert.ok(file === "components/v2/home/SnowFall.tsx" && call.includes("/api/site/weather"), `${file} must not call a server: fetch(${call})`);
    assert.ok(!text.includes("XMLHttpRequest") && !text.includes("sendBeacon") && !text.includes('"use server"'), `${file} sends nothing`);
    // The only form with an address is the Preview badge's "leave the preview" button.
    for (const m of text.matchAll(/<form[^>]*\saction="([^"]*)"/g)) assert.equal(m[1], "/api/ui-v2/exit", `${file} has no form that posts a request`);
  }
  // The quote page shows the request form to every visitor, with no condition around it.
  const page = read("app/(v2)/v2/quote/page.tsx");
  assert.ok(page.includes('import { LeadForm } from "@/components/lead-form"'));
  assert.ok(/<div id="send"[^>]*>[\s\S]*?<LeadForm \/>\s*<\/div>/.test(page), "the request form is on the quote page");
  assert.ok(!/\?\s*\(?\s*<LeadForm|&&\s*\(?\s*<LeadForm/.test(page), "and is never hidden behind a condition");
  assert.ok(page.includes('href="#send"'), "a visitor can skip the questions");
  // The other pages that take requests use the same form, unchanged.
  assert.ok(read("app/(v2)/v2/contact/page.tsx").includes("<LeadForm"));
});

test("the new pages use nothing from the CRM and link to no customer hub, CRM quote or pay page", () => {
  for (const file of CODE) {
    const text = read(file);
    for (const banned of ["lib/crm", "components/crm", "/api/crm", "crm-public"]) assert.ok(!text.includes(banned), `${file} must not use ${banned}`);
    for (const m of text.matchAll(/href[=:]\s*\{?["'`](\/[^"'`#?]*)/g)) {
      assert.ok(!/^\/(hub|q|pay|v|portal|crm|admin|crew)(\/|$)/.test(m[1]), `${file} must not link to ${m[1]}`);
    }
  }
  for (const href of allFooterHrefs()) assert.ok(!/^\/(hub|q|pay|v|portal|crm|admin|crew)(\/|$)/.test(href), `footer must not link to ${href}`);
});

// ---- Photos ------------------------------------------------------------------

/**
 * The new pages show photos only from the photo system's cleared list
 * (lib/photos/manifest.ts). A photo gets on that list by being opened and
 * looked at first (docs/decisions/site-photos.md), and nothing on the private
 * list (lib/photos-private.ts) can be on it.
 */
test("photos: the new pages show only photos on the cleared list, never a private one, and each file exists", () => {
  const cleared = new Set(PHOTOS.map((p) => p.src));
  const hidden = new Set<string>(PRIVATE_PHOTO_PATHS);
  const allowed = (src: string, where: string) => {
    assert.ok(cleared.has(src), `${where}: ${src} is not on the cleared list`);
    assert.ok(!hidden.has(src), `${where}: a private photo`);
    assert.ok(existsSync(join(ROOT, "public", src)), `${where}: ${src} exists`);
  };
  for (const [key, id] of Object.entries(SITE_PHOTOS)) {
    const photo = getPhoto(id);
    assert.ok(photo, `${key}: ${id} is not on the cleared list`);
    allowed(photo.src, key);
  }
  // No page names a photo file itself: it goes through the list.
  for (const file of MINE) {
    for (const m of read(file).matchAll(/["'`](\/images\/[^"'`]+)["'`]/g)) {
      assert.equal(m[1], "/images/logo.png", `${file} names a photo file: pick it from the cleared list instead`);
    }
  }
  assert.deepEqual(
    photosForPlan(photoPlanFor("snow-removal")!, SITE_PHOTOS.aerialDriveway).photos.map((p) => p.id).slice(0, 2),
    ["tractor-snowblowing-dawn-residential", "night-snow-plume-tractor"],
    "the chosen photos come first"
  );
  for (const s of services) {
    const plan = photoPlanFor(s.slug);
    assert.ok(plan, `${s.slug} has photos`);
    const { pairs, photos } = photosForPlan(plan, SITE_PHOTOS[plan.hero]);
    assert.ok(photos.length > 0, `${s.slug} has single photos`);
    for (const p of photos) {
      allowed(p.src, s.slug);
      assert.equal(p.service, plan.from);
      assert.notEqual(p.id, SITE_PHOTOS[plan.hero], `${s.slug}: the first photo is not repeated`);
    }
    if (!plan.own) assert.equal(pairs.length, 0, `${s.slug}: a before and after from another service is not shown as its own`);
    for (const pair of pairs) assert.ok(pair.services.includes(plan.from));
  }
});

test("photos: the home page shows a true pair, and every photo's quote link picks a service on the quote page", () => {
  assert.equal(getPair("window-siding-wash")?.registration, "close");
  assert.ok(read("app/(v2)/v2/page.tsx").includes('getPair("window-siding-wash")'));
  for (const { slug } of PHOTO_SERVICES) {
    assert.equal(quoteHref(slug), `/quote?service=${slug}`);
    const draft = applyQuery(emptyDraft(), { service: new URL(quoteHref(slug), "https://x.test").searchParams.get("service") }, "winter");
    assert.equal(draft.services.length, 1, `${slug} is ticked`);
    if (draft.services[0] === "Something else") assert.ok(draft.askedFor, `${slug} is named in the request`);
  }
  // Coming from a photo, the visitor lands on the question that shows the tick, even with saved answers.
  assert.ok(read("components/v2/quote/QuoteFlow.tsx").includes('(asked ? "services" : saved?.step)'));
});

test("photos: none of the current site's flagged photos or mismatched pairs is reused", () => {
  // The held photos come from the one list; the rest are the current site's mismatched pairs and their widgets.
  const held = PRIVATE_PHOTO_PATHS.map((p) => p.split("/").pop()!.replace(/\.[^.]+$/, ""));
  const flagged = [...held, "interlock-walkway", "before-after-slider", "before-after-section"];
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

test("snow passes: the copied lists match the current page character for character, and its working parts are reused", () => {
  const current = read("app/winter-packages/page.tsx");
  const mine = read("lib/v2/winter-content.ts");
  const block = (text: string, start: string) => {
    const i = text.indexOf(start);
    assert.ok(i >= 0, `${start} is in the file`);
    return text.slice(i + start.length, text.indexOf("\n];", i));
  };
  const noIcons = (text: string) => text.replace(/\n\s*icon: \w+,/g, "");
  assert.equal(block(mine, "export const WINTER_HOW_IT_WORKS = ["), noIcons(block(current, "const HOW_IT_WORKS = [")));
  assert.equal(block(mine, "export const WINTER_PROOF = ["), block(current, "const PROOF = ["));
  assert.equal(block(mine, "export const WINTER_FAQS = ["), block(current, "const WINTER_FAQS = ["));
  const labels = [...block(current, "const TRUST_STRIP = [").matchAll(/label: "([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...WINTER_TRUST_STRIP], labels);
  assert.equal(WINTER_FAQS.length, 12);

  // Prices and requests: the page must use the current page's own components, not copies.
  const page = read("app/(v2)/v2/winter-packages/page.tsx");
  for (const part of ["PackageSelector", "LeadForm", "OfferCountdown", "LiveFleetMapSection", "PortalShowcase", "EquipmentByTown"]) {
    assert.ok(page.includes(`<${part}`), `the snow passes page renders the current ${part}`);
  }
  assert.ok(page.includes('form={<LeadForm id="quote-form" />}'), "the request form is the current one, with the current id");
  assert.ok(!/\$\s?\d/.test(page) && !/\$\s?\d/.test(read("components/v2/SixReasons.tsx")), "no price is typed into the new page: prices come from the current picker");
  // The search-engine markup is built the same way as on the current page.
  const ld = (text: string) => flat(text.slice(text.indexOf('"@type": "Service"'), text.indexOf("];", text.indexOf('"@type": "FAQPage"'))));
  assert.equal(ld(page), ld(current));
});
