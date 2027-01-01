import { test } from "node:test";
import assert from "node:assert/strict";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { services, getService } from "../lib/content/services";
import {
  areasListedForService,
  getServiceArea,
  serviceAreas,
  serviceInAreaHref,
  serviceOfferedInArea,
} from "../lib/content/service-areas";
import { getLocalCopy } from "../lib/content/local-copy";
import { SNOW_TOWNS, snowTownPageHref } from "../lib/content/snow-coverage";
import {
  BUSINESS_ID,
  BUSINESS_REF,
  SERVICE_TOWN_DESCRIPTION_MAX,
  businessJsonLd,
  openGraphFor,
  serviceTownDescription,
} from "../lib/seo";
import { siteConfig } from "../lib/site";

/**
 * Local search: the pages meant to rank for "snow removal Petawawa" and
 * "snow removal Pembroke" are /services/snow-removal/petawawa and
 * /services/snow-removal/pembroke. These tests hold the three things that
 * let them rank: other pages link to them, the business is one entity in
 * structured data, and every service + town page names its service and town
 * in its description.
 *
 * Pages are rendered here the way Next renders them, outside Next. The page
 * files compile to classic `React.createElement`, so React is made global.
 */
(globalThis as { React?: unknown }).React = React;

const ORIGIN = siteConfig.url.replace(/\/$/, "");
const SNOW = "snow-removal";
const PETAWAWA_SNOW = `/services/${SNOW}/petawawa`;
const PEMBROKE_SNOW = `/services/${SNOW}/pembroke`;

type Anchor = { href: string; text: string };

/** Every link in a piece of rendered HTML, with its visible text. */
function anchors(html: string): Anchor[] {
  return [...html.matchAll(/<a\b[^>]*?href="([^"]*)"[^>]*>(.*?)<\/a>/gs)].map((m) => ({
    href: m[1].replace(/&amp;/g, "&"),
    text: m[2].replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").trim(),
  }));
}

/** Is this address one of the service + town pages the site really builds? */
function isBuiltComboRoute(href: string): boolean {
  const m = /^\/services\/([a-z-]+)\/([a-z-]+)$/.exec(href);
  if (!m) return false;
  const area = getServiceArea(m[2]);
  return Boolean(getService(m[1]) && area && serviceOfferedInArea(m[1], area));
}

async function renderServicePage(slug: string): Promise<string> {
  const { default: Page } = await import("../app/services/[slug]/page");
  return renderToStaticMarkup(await Page({ params: Promise.resolve({ slug }) }));
}

async function renderAreaPage(area: string): Promise<string> {
  const { default: Page } = await import("../app/service-areas/[area]/page");
  return renderToStaticMarkup(await Page({ params: Promise.resolve({ area }) }));
}

/**
 * The JSON-LD a page puts in its own <script> tags, read from the element the
 * page returns (no rendering, so pages with async parts can be read too).
 */
function pageJsonLd(node: unknown, out: unknown[] = []): unknown[] {
  if (Array.isArray(node)) {
    for (const child of node) pageJsonLd(child, out);
    return out;
  }
  if (!React.isValidElement(node)) return out;
  const props = node.props as {
    type?: string;
    dangerouslySetInnerHTML?: { __html: string };
    children?: unknown;
  };
  if (node.type === "script" && props.type === "application/ld+json" && props.dangerouslySetInnerHTML) {
    const parsed: unknown = JSON.parse(props.dangerouslySetInnerHTML.__html);
    out.push(...(Array.isArray(parsed) ? parsed : [parsed]));
  }
  pageJsonLd(props.children, out);
  return out;
}

/** Every object anywhere inside a JSON-LD value. */
function allNodes(value: unknown, out: Record<string, unknown>[] = []): Record<string, unknown>[] {
  if (Array.isArray(value)) {
    for (const v of value) allNodes(v, out);
  } else if (value && typeof value === "object") {
    out.push(value as Record<string, unknown>);
    for (const v of Object.values(value)) allNodes(v, out);
  }
  return out;
}

const BUSINESS_TYPES = ["LocalBusiness", "Organization", "HomeAndConstructionBusiness"];

// ---------------------------------------------------------------- links

test("links: the snow removal page links to both town snow pages", async () => {
  const links = anchors(await renderServicePage(SNOW));
  const hrefs = links.map((l) => l.href);
  assert.ok(hrefs.includes(PETAWAWA_SNOW), "no link to the Petawawa snow page");
  assert.ok(hrefs.includes(PEMBROKE_SNOW), "no link to the Pembroke snow page");
  // The link that says so goes there, not to the general town page.
  const named = links.filter((l) => /^Residential Snow Removal in (Petawawa|Pembroke)$/.test(l.text));
  assert.deepEqual(named.map((l) => l.href).sort(), [PEMBROKE_SNOW, PETAWAWA_SNOW, PEMBROKE_SNOW, PETAWAWA_SNOW].sort());
});

test("links: snow is listed for every town where it is offered, top service or not", () => {
  // Pembroke has snow without snow being one of its most-booked services.
  const pembroke = getServiceArea("pembroke");
  assert.ok(pembroke && !pembroke.topServices.includes(SNOW));
  assert.deepEqual(areasListedForService(SNOW).map((a) => a.slug), ["petawawa", "pembroke"]);
  assert.deepEqual(
    areasListedForService(SNOW).map((a) => a.slug),
    serviceAreas.filter((a) => serviceOfferedInArea(SNOW, a)).map((a) => a.slug)
  );
  // Lawn care is the same two towns. Everything else is offered in all of them.
  assert.deepEqual(areasListedForService("lawn-mowing").map((a) => a.slug), ["petawawa", "pembroke"]);
  assert.deepEqual(areasListedForService("window-cleaning"), serviceAreas);
});

test("links: a '{Service} in {Town}' link goes to that page when it exists", () => {
  const petawawa = getServiceArea("petawawa");
  const deepRiver = getServiceArea("deep-river");
  assert.ok(petawawa && deepRiver);
  assert.equal(serviceInAreaHref(SNOW, petawawa), PETAWAWA_SNOW);
  assert.equal(serviceInAreaHref("window-cleaning", deepRiver), "/services/window-cleaning/deep-river");
  // No snow page is built for Deep River, so the link falls back.
  assert.equal(serviceInAreaHref(SNOW, deepRiver), `/services/${SNOW}`);
});

test("links: each town page links to its own snow page, and only where snow is offered", async () => {
  for (const area of serviceAreas) {
    const links = anchors(await renderAreaPage(area.slug));
    const snowLinks = links.filter((l) => l.href.startsWith(`/services/${SNOW}/`));
    if (serviceOfferedInArea(SNOW, area)) {
      assert.ok(
        snowLinks.some((l) => l.href === `/services/${SNOW}/${area.slug}`),
        `${area.name} does not link to its snow page`
      );
    } else {
      assert.deepEqual(snowLinks, [], `${area.name} links to a snow page that is not built`);
    }
    // Text and target agree: "{Service} in {Town}" opens the service + town page.
    // (Both the "most-booked" cards and the "every service" list say it.)
    const named = links.filter((l) => l.text.includes(` in ${area.name}`) && l.href.startsWith("/services/"));
    assert.ok(named.length >= area.topServices.length + 6, `${area.name} is missing service links`);
    for (const l of named) {
      assert.ok(isBuiltComboRoute(l.href), `"${l.text}" on ${area.name} goes to ${l.href}`);
      assert.ok(l.href.endsWith(`/${area.slug}`), `"${l.text}" on ${area.name} goes to ${l.href}`);
    }
  }
});

test("links: the two town snow pages link to each other", async () => {
  const { default: Page } = await import("../app/services/[slug]/[area]/page");
  const from = async (area: string) =>
    anchors(renderToStaticMarkup(await Page({ params: Promise.resolve({ slug: SNOW, area }) }))).map((l) => l.href);
  assert.ok((await from("petawawa")).includes(PEMBROKE_SNOW));
  assert.ok((await from("pembroke")).includes(PETAWAWA_SNOW));
});

test("links: the equipment-by-town cards link each town to its snow page", async () => {
  assert.equal(snowTownPageHref("petawawa"), PETAWAWA_SNOW);
  assert.equal(snowTownPageHref("pembroke"), PEMBROKE_SNOW);
  assert.equal(snowTownPageHref("deep-river"), undefined);
  assert.equal(snowTownPageHref("nowhere"), undefined);

  const { EquipmentByTown } = await import("../components/winter/equipment-by-town");
  const links = anchors(renderToStaticMarkup(React.createElement(EquipmentByTown)));
  assert.deepEqual(
    links.map((l) => [l.text, l.href]),
    SNOW_TOWNS.map((t) => [`Residential Snow Removal in ${t.name}`, `/services/${SNOW}/${t.slug}`])
  );
  for (const l of links) assert.ok(isBuiltComboRoute(l.href), `${l.href} is not a page`);
});

// ------------------------------------------------------- structured data

test("structured data: the business is declared once, with one stable @id", () => {
  // Site URL + "#business". The same on every page, so it names one thing.
  assert.equal(BUSINESS_ID, `${ORIGIN}/#business`);
  assert.match(BUSINESS_ID, /^https:\/\/[^/]+\/#business$/);
  assert.deepEqual(BUSINESS_REF, { "@id": BUSINESS_ID });
  const business = businessJsonLd();
  assert.equal(business["@id"], BUSINESS_ID);
  assert.equal(business["@type"], "LocalBusiness");
  assert.equal(business.name, siteConfig.name);
  // One office, at the address in the site config.
  assert.equal(business.address.addressLocality, siteConfig.address.locality);
  // Nothing that is not already a fact in the code: no ratings, reviews or postal code.
  const text = JSON.stringify(business);
  for (const banned of ["aggregateRating", "review", "postalCode", "ratingValue"]) {
    assert.ok(!text.includes(`"${banned}"`), `the business node carries ${banned}`);
  }
});

test("structured data: pages point at the business instead of declaring another one", async () => {
  const service = await import("../app/services/[slug]/page");
  const combo = await import("../app/services/[slug]/[area]/page");
  const area = await import("../app/service-areas/[area]/page");
  const winter = await import("../app/winter-packages/page");

  const pages: [string, unknown][] = [
    ["/services/snow-removal", await service.default({ params: Promise.resolve({ slug: SNOW }) })],
    [PETAWAWA_SNOW, await combo.default({ params: Promise.resolve({ slug: SNOW, area: "petawawa" }) })],
    [PEMBROKE_SNOW, await combo.default({ params: Promise.resolve({ slug: SNOW, area: "pembroke" }) })],
    ["/winter-packages", winter.default()],
    ...(await Promise.all(
      serviceAreas.map(
        async (a) =>
          [`/service-areas/${a.slug}`, await area.default({ params: Promise.resolve({ area: a.slug }) })] as [string, unknown]
      )
    )),
  ];

  for (const [path, element] of pages) {
    const ld = pageJsonLd(element);
    assert.ok(ld.length > 0, `${path} has no JSON-LD`);
    const nodes = allNodes(ld);

    const declared = nodes.filter((n) => BUSINESS_TYPES.includes(String(n["@type"])));
    assert.deepEqual(declared, [], `${path} declares a second business`);

    const businessIds = nodes.map((n) => n["@id"]).filter((id): id is string => typeof id === "string" && id.endsWith("#business"));
    assert.ok(businessIds.length > 0, `${path} does not refer to the business`);
    assert.deepEqual([...new Set(businessIds)], [BUSINESS_ID], `${path} uses another business @id`);

    const providers = nodes.filter((n) => "provider" in n).map((n) => n.provider);
    assert.ok(providers.length > 0, `${path} names no provider`);
    for (const p of providers) assert.deepEqual(p, { "@id": BUSINESS_ID }, `${path} redeclares its provider`);
  }
});

test("structured data: a town page is a Service for that town, not an office there", async () => {
  const { default: Page } = await import("../app/service-areas/[area]/page");
  for (const a of serviceAreas) {
    const ld = pageJsonLd(await Page({ params: Promise.resolve({ area: a.slug }) })) as Record<string, unknown>[];
    const service = ld.find((n) => n["@type"] === "Service");
    assert.ok(service, `${a.name} has no Service node`);
    assert.equal(service["@id"], `${siteConfig.url}/service-areas/${a.slug}#service`);
    assert.deepEqual(service.provider, { "@id": BUSINESS_ID });
    const served = service.areaServed as { "@type": string; name: string; geo: { latitude: number; longitude: number } };
    assert.equal(served["@type"], "City");
    assert.equal(served.name, a.name);
    assert.deepEqual([served.geo.latitude, served.geo.longitude], [a.geo.lat, a.geo.lng]);
    // The town is where we work. It carries no office details of its own.
    for (const key of ["telephone", "email", "openingHours", "address", "geo"]) {
      assert.ok(!(key in service), `${a.name} Service carries ${key}, as an office would`);
    }
    assert.ok(!String(service.name).startsWith(`${siteConfig.name},`), "the town is named as if it were a branch");
  }
});

// ------------------------------------------------------- meta description

test("description: every service + town page names its service and its town, within 155 characters", () => {
  const seen = new Map<string, string>();
  let pages = 0;
  for (const s of services) {
    for (const a of serviceAreas) {
      if (!serviceOfferedInArea(s.slug, a)) continue;
      pages += 1;
      const where = `${s.slug}/${a.slug}`;
      const d = serviceTownDescription({
        serviceName: s.name,
        areaName: a.name,
        shortDescription: s.shortDescription,
        localIntro: getLocalCopy(s.slug, a.slug)?.intro[0],
      });
      assert.ok(d.length <= SERVICE_TOWN_DESCRIPTION_MAX, `${where} is ${d.length} characters: ${d}`);
      assert.ok(d.toLowerCase().includes(s.name.toLowerCase()), `${where} does not name the service: ${d}`);
      assert.ok(d.includes(a.name), `${where} does not name the town: ${d}`);
      // Ends on a full stop, or on "..." after a whole word. Never mid-word.
      assert.match(d, /(\w\.|\w\.\.\.)$/, `${where} ends badly: ${d}`);
      assert.ok(!seen.has(d), `${where} shares its description with ${seen.get(d)}`);
      seen.set(d, where);
    }
  }
  assert.ok(pages > 50, "the service + town pages were not checked");
});

test("description: the two town snow pages say snow removal and the town", async () => {
  assert.equal(SERVICE_TOWN_DESCRIPTION_MAX, 155);
  const { generateMetadata } = await import("../app/services/[slug]/[area]/page");
  const expected: Record<string, string> = {
    petawawa:
      "Residential snow removal in Petawawa. Petawawa mornings do not wait for shovelling, and neither do parade timings. Free quote within one business day.",
    pembroke:
      "Residential snow removal in Pembroke. Our snow routes now cover Pembroke, and every Pembroke route runs on tractors. Free quote within one business day.",
  };
  for (const [area, description] of Object.entries(expected)) {
    const meta = await generateMetadata({ params: Promise.resolve({ slug: SNOW, area }) });
    assert.equal(meta.description, description);
    assert.match(String(meta.description), new RegExp(`snow removal in ${area}`, "i"));
    assert.ok(description.length <= 155);
    // The page keeps its own address and the share image when it is shared.
    assert.deepEqual(meta.alternates, { canonical: `/services/${SNOW}/${area}` });
    const og = meta.openGraph as { url: string; images: { url: string }[]; siteName: string };
    assert.equal(og.url, `${ORIGIN}/services/${SNOW}/${area}`);
    assert.equal(og.images[0].url, "/images/og-default.png");
    assert.equal(og.siteName, siteConfig.name);
  }
});

test("description: the lead is only added when the local sentence does not already name both", () => {
  const base = { serviceName: "Window Cleaning", areaName: "Petawawa", shortDescription: "Streak-free glass." };
  // Already names both: left alone.
  assert.equal(
    serviceTownDescription({ ...base, localIntro: "Window cleaning in Petawawa is what we are known for. Second sentence." }),
    "Window cleaning in Petawawa is what we are known for. Free quote within one business day."
  );
  // Names the town only: the lead goes in front.
  assert.equal(
    serviceTownDescription({ ...base, localIntro: "Petawawa glass takes a beating from sand. More." }),
    "Window cleaning in Petawawa. Petawawa glass takes a beating from sand. Free quote within one business day."
  );
  // No local copy: the service's own line, behind the same lead.
  assert.equal(
    serviceTownDescription(base),
    "Window cleaning in Petawawa. Streak-free glass. Free quote within one business day."
  );
  // Too long for 155: cut after a whole word, still naming both.
  const long = serviceTownDescription({ ...base, localIntro: `Petawawa ${"sand and grit and salt ".repeat(12)}everywhere. More.` });
  assert.ok(long.length <= 155 && long.endsWith("..."), long);
  assert.ok(long.startsWith("Window cleaning in Petawawa. Petawawa sand and grit"));
  assert.ok(!/\s\.\.\.$/.test(long), "cut left a dangling space");
});

// ------------------------------------------------------- titles, sharing, headings

test("snow passes page: titled for passes and pricing, with the brand added once by the layout", async () => {
  const { metadata } = await import("../app/winter-packages/page");
  const title = String(metadata.title);
  assert.equal(title, "Seasonal Snow Passes & Package Pricing, Bronze to Platinum");
  assert.ok(title.length <= 60, `${title.length} characters`);
  // The layout's title template adds the brand, so the page must not.
  assert.ok(!title.includes(siteConfig.name) && !title.includes(siteConfig.shortName));
  // It leaves "snow removal Petawawa / Pembroke" to the town pages.
  assert.ok(!/snow removal/i.test(title) && !/Petawawa|Pembroke/.test(title));
  assert.deepEqual(metadata.alternates, { canonical: "/winter-packages" });
});

test("sharing: a page's own openGraph keeps its address, the site name and a share image", async () => {
  const og = openGraphFor({ path: "/services", title: "All Services", description: "Everything we do." }) as {
    url: string;
    images: { url: string }[];
    siteName: string;
    locale: string;
    type: string;
  };
  assert.equal(og.url, `${ORIGIN}/services`);
  assert.equal(og.images[0].url, "/images/og-default.png");
  assert.equal(og.siteName, siteConfig.name);
  assert.equal(og.locale, "en_CA");
  assert.equal(og.type, "website");
  // The home page is the bare origin, and a page's own image wins.
  assert.equal(openGraphFor({ path: "/", title: "t", description: "d" }).url, ORIGIN);
  assert.deepEqual(openGraphFor({ path: "/x", title: "t", description: "d", images: ["/a.png"] }).images, ["/a.png"]);

  const home = await import("../app/page");
  assert.equal((home.metadata.openGraph as { url: string }).url, ORIGIN);
  const winter = await import("../app/winter-packages/page");
  const winterOg = winter.metadata.openGraph as { url: string; images: { url: string }[] };
  assert.equal(winterOg.url, `${ORIGIN}/winter-packages`);
  assert.equal(winterOg.images[0].url, "/images/og-winter-packages.png");
});

test("headings: SectionHeading is an h2 unless a page asks for its one h1", async () => {
  const { SectionHeading } = await import("../components/section-heading");
  const h2 = renderToStaticMarkup(React.createElement(SectionHeading, { title: "Our Work" }));
  const h1 = renderToStaticMarkup(React.createElement(SectionHeading, { title: "Our Work", as: "h1" }));
  assert.match(h2, /<h2 class="heading-section text-balance">Our Work<\/h2>/);
  assert.match(h1, /<h1 class="heading-section text-balance">Our Work<\/h1>/);
  // Same classes, so the same look: only the tag differs.
  assert.equal(h1.replace(/h1/g, "h2"), h2);
});
