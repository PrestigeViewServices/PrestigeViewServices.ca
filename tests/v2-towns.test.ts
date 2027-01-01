import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import sitemap from "../app/sitemap";
import { V2_TWINS, v2SwitchRewrites, v2TwinFor } from "../lib/ui-v2";
import { localCopy } from "../lib/content/local-copy";
import { serviceAreas } from "../lib/content/service-areas";
import { services } from "../lib/content/services";
import { workCategories } from "../lib/content/work-categories";
import { PHOTOS } from "../lib/photos/manifest";
import { CUTS, PLACES_LEFT_OUT, plain, turnTo } from "../lib/v2/town-content";

/**
 * The new design's town pages, service-in-a-town pages and gallery pages,
 * checked at EVERY address the current pages have. Pages are rendered here the
 * way Next renders them, outside Next (as tests/local-seo.test.ts does), so
 * React is made global.
 */
(globalThis as { React?: unknown }).React = React;

type Params = Record<string, string>;
type PageModule = {
  default: (props: { params: Promise<never> }) => Promise<React.ReactElement>;
  generateStaticParams: () => Params[];
  generateMetadata: (props: { params: Promise<never> }) => Promise<{ title?: unknown; description?: unknown; openGraph?: unknown; alternates?: { canonical?: unknown }; robots?: unknown }>;
};
type Kind = { name: string; count: number; address: (p: Params) => string; current: () => Promise<PageModule>; next: () => Promise<PageModule>; unknown: Params[] };

const KINDS: Kind[] = [
  {
    name: "town",
    count: 4,
    address: (p) => `/service-areas/${p.area}`,
    current: async () => (await import("../app/service-areas/[area]/page")) as unknown as PageModule,
    next: async () => (await import("../app/(v2)/v2/service-areas/[area]/page")) as unknown as PageModule,
    unknown: [{ area: "ottawa" }],
  },
  {
    name: "gallery",
    count: 9,
    address: (p) => `/our-work/${p.category}`,
    current: async () => (await import("../app/our-work/[category]/page")) as unknown as PageModule,
    next: async () => (await import("../app/(v2)/v2/our-work/[category]/page")) as unknown as PageModule,
    unknown: [{ category: "landscaping-services" }, { category: "nothing" }],
  },
  {
    name: "service in a town",
    count: 62,
    address: (p) => `/services/${p.slug}/${p.area}`,
    current: async () => (await import("../app/services/[slug]/[area]/page")) as unknown as PageModule,
    next: async () => (await import("../app/(v2)/v2/services/[slug]/[area]/page")) as unknown as PageModule,
    // Snow is not offered in Deep River, so that page does not exist today either.
    unknown: [{ slug: "snow-removal", area: "deep-river" }, { slug: "lawn-mowing", area: "deep-river" }, { slug: "window-cleaning", area: "ottawa" }, { slug: "nothing", area: "petawawa" }],
  },
];

const give = (p: Params) => ({ params: Promise.resolve(p) as Promise<never> });

/** The structured data a page puts in its own script tags, read from the element it returns. */
function jsonLd(node: unknown, out: unknown[] = []): unknown[] {
  if (Array.isArray(node)) {
    for (const child of node) jsonLd(child, out);
  } else if (React.isValidElement(node)) {
    const props = node.props as { type?: string; dangerouslySetInnerHTML?: { __html: string }; children?: unknown };
    if (node.type === "script" && props.type === "application/ld+json" && props.dangerouslySetInnerHTML) out.push(JSON.parse(props.dangerouslySetInnerHTML.__html));
    jsonLd(props.children, out);
  }
  return out;
}

const decode = (s: string) => s.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const withoutScripts = (html: string) => html.replace(/<script\b[\s\S]*?<\/script>/g, "");
/** What a visitor can read, with alt text and labels. */
const visible = (html: string) => {
  const body = withoutScripts(html);
  const attrs = [...body.matchAll(/\s(?:alt|aria-label|title)="([^"]*)"/g)].map((m) => m[1]);
  return decode(`${body.replace(/<[^>]+>/g, "\n")}\n${attrs.join("\n")}`);
};
const paragraphs = (html: string) => [...withoutScripts(html).matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)].map((m) => decode(m[1].replace(/<[^>]+>/g, "")).trim());
const hrefs = (html: string) => [...new Set([...withoutScripts(html).matchAll(/<a\b[^>]*?href="([^"]*)"/g)].map((m) => decode(m[1])))];

type Rendered = { kind: string; address: string; params: Params; html: string; oldHtml: string };
let rendered: Promise<Rendered[]> | undefined;
/** Every page, once. */
function all(): Promise<Rendered[]> {
  rendered ??= (async () => {
    const out: Rendered[] = [];
    for (const kind of KINDS) {
      const [current, next] = [await kind.current(), await kind.next()];
      for (const params of current.generateStaticParams()) {
        out.push({
          kind: kind.name,
          address: kind.address(params),
          params,
          html: renderToStaticMarkup(await next.default(give(params))),
          oldHtml: renderToStaticMarkup(await current.default(give(params))),
        });
      }
    }
    return out;
  })();
  return rendered;
}

// ---- Addresses ----------------------------------------------------------------

test("every address the current pages have goes to its own new page, and none is switched on", async () => {
  let total = 0;
  for (const kind of KINDS) {
    const params = (await kind.current()).generateStaticParams();
    assert.equal(params.length, kind.count, `${kind.name}: a page was added or removed. Update the count here once the new page is checked too`);
    for (const p of params) {
      const address = kind.address(p);
      assert.deepEqual(v2TwinFor(address), { to: `/v2${address}`, ready: false }, address);
      total++;
    }
  }
  assert.equal(total, 75);
  // The sitemap is the outside list of the same addresses.
  const listed = sitemap().map((e) => new URL(e.url).pathname).filter((p) => /^\/(service-areas|our-work)\/|^\/services\/[^/]+\/[^/]+$/.test(p));
  assert.equal(listed.length, total);
  for (const p of listed) assert.equal(v2TwinFor(p)?.to, `/v2${p}`, p);
});

test("the town lines cover nothing they should not", () => {
  const wild = Object.keys(V2_TWINS).filter((k) => k.endsWith("/*")).sort();
  assert.deepEqual(wild, ["/our-work/*", "/service-areas/*", ...services.map((s) => `/services/${s.slug}/*`)].sort());
  for (const key of wild) assert.equal(V2_TWINS[key].to, `/v2${key}`);
  // The pages above them keep their own lines.
  for (const p of ["/service-areas", "/our-work", ...services.map((s) => `/services/${s.slug}`)]) assert.equal(v2TwinFor(p)?.to, `/v2${p}`);
  assert.equal(v2TwinFor("/services/no-such-service/petawawa"), null);
  // Switching on only the town pages of one service does not switch on the service page.
  const one = v2SwitchRewrites("on", { ...V2_TWINS, "/services/lawn-mowing/*": { to: "/v2/services/lawn-mowing/*", ready: true } });
  assert.deepEqual(one, [{ source: "/services/lawn-mowing/:path+", destination: "/v2/services/lawn-mowing/:path+" }]);
  assert.deepEqual(v2SwitchRewrites("on"), [], "nothing is switched on");
});

test("the new pages are built for the same list, and an unknown address is not found on both", async () => {
  for (const kind of KINDS) {
    const [current, next] = [await kind.current(), await kind.next()];
    assert.deepEqual(next.generateStaticParams(), current.generateStaticParams(), kind.name);
    assert.ok(!("dynamic" in next) && !("revalidate" in next), `${kind.name}: static, like the current page`);
    for (const p of kind.unknown) {
      const isNotFound = (e: unknown) => /NEXT_(HTTP_ERROR_FALLBACK;404|NOT_FOUND)/.test(String((e as { digest?: string }).digest));
      await assert.rejects(() => current.default(give(p)), isNotFound, `${kind.address(p)} today`);
      await assert.rejects(() => next.default(give(p)), isNotFound, `${kind.address(p)} new`);
    }
  }
});

// ---- Search -------------------------------------------------------------------

test("title, description, canonical, Open Graph and structured data equal the current page's, at every address", async () => {
  for (const kind of KINDS) {
    const [current, next] = [await kind.current(), await kind.next()];
    for (const p of current.generateStaticParams()) {
      const address = kind.address(p);
      const [a, b] = [await current.generateMetadata(give(p)), await next.generateMetadata(give(p))];
      assert.ok(a.title && a.description && a.openGraph, address);
      assert.deepEqual(b, a, `${address}: title, description, canonical and Open Graph`);
      assert.equal(b.alternates?.canonical, address);
      assert.equal(b.robots, undefined, `${address}: the layout sets robots`);
      const [before, after] = [jsonLd(await current.default(give(p))), jsonLd(await next.default(give(p)))];
      assert.equal(before.length, 1, address);
      assert.deepEqual(after, before, `${address}: structured data`);
    }
  }
});

test("one h1 on every page, and no link of the current page is lost", async () => {
  const pages = await all();
  const real = new Set(sitemap().map((e) => new URL(e.url).pathname));
  for (const { address, html, oldHtml } of pages) {
    assert.equal((html.match(/<h1\b/g) ?? []).length, 1, address);
    const have = hrefs(html);
    // The phone link is in the header of every new page (tests/v2-site.test.ts), written without dashes.
    for (const href of hrefs(oldHtml).filter((h) => !h.startsWith("tel:"))) assert.ok(have.includes(href), `${address} lost its link to ${href}`);
    for (const href of have.filter((h) => /^\/(services|service-areas|our-work)\//.test(h))) assert.ok(real.has(href), `${address} links to ${href}, which is not a page`);
    for (const href of have) assert.ok(!/^\/(v2|hub|q|pay|v|portal|crm|admin|crew)(\/|$)/.test(href), `${address} links to ${href}`);
  }
});

// ---- Words --------------------------------------------------------------------

/** Every line of current content the new pages read. */
const CONTENT = [
  ...serviceAreas.flatMap((a) => [a.tagline, a.intro, ...a.whyHere, ...(a.localNotes ?? []), ...(a.faqs ?? []).flatMap((f) => [f.q, f.a])]),
  ...Object.values(localCopy).flatMap((c) => [...c.intro, ...(c.faqs ?? []).flatMap((f) => [f.q, f.a])]),
  ...services.flatMap((s) => [s.shortDescription, ...s.features]),
  ...workCategories.map((c) => c.description),
];
const words = (s: string) => s.toLowerCase().match(/[a-z0-9'+-]+/g) ?? [];

test("a cut only removes words: nothing is written in, and every cut is still needed", () => {
  for (const { said, keep } of CUTS) {
    assert.ok(CONTENT.some((line) => line.includes(said)), `no longer on the current pages, so delete this cut: ${said}`);
    const from = words(said);
    let i = 0;
    for (const word of words(keep)) {
      while (i < from.length && from[i] !== word) i++;
      assert.ok(i < from.length, `"${word}" is not in the current line: ${said}`);
      i++;
    }
  }
  for (const [slug, places] of Object.entries(PLACES_LEFT_OUT)) {
    const area = serviceAreas.find((a) => a.slug === slug);
    for (const place of places) assert.ok(area?.neighbourhoods.includes(place), `${slug}: ${place}`);
  }
  for (const line of CONTENT) assert.ok(!/[,;:]$| [.,]|\.\.|\s$/.test(plain(line)), `a cut left a broken end: ${plain(line)}`);
});

test("no new page shows a shortened line in full, names a price, or shows a long dash", async () => {
  for (const { address, html, params } of await all()) {
    const text = visible(html);
    for (const { said } of CUTS) assert.ok(!text.includes(said), `${address} still says: ${said}`);
    for (const place of PLACES_LEFT_OUT[params.area ?? ""] ?? []) assert.ok(!text.split("\n").includes(place), `${address} still lists ${place}`);
    assert.ok(!/crews routed weekly|\d+ km\b/i.test(text), `${address}: weekly crews and kilometres`);
    assert.ok(!/same[- ](day|week) (quotes?|service|availability|pickup)|ten-dollar|pocket change|cheaper|surcharge|call-out|better pricing/i.test(text), `${address}: speed or price talk`);
    assert.ok(!/\$\s?\d/.test(text), `${address}: a price`);
    assert.ok(!/[\u2012-\u2015]/.test(text), `${address}: a long dash`);
    assert.ok(!/plow trucks?\b/i.test(text) || /do not run plow trucks/.test(text), address);
  }
});

test("a page's own local words are on it", async () => {
  for (const { address, html, params, kind } of await all()) {
    const text = visible(html);
    if (kind === "service in a town") {
      for (const p of localCopy[`${params.slug}/${params.area}`]?.intro ?? []) assert.ok(text.includes(plain(p)), `${address}: ${plain(p).slice(0, 50)}`);
    }
    if (kind === "town") {
      for (const p of serviceAreas.find((a) => a.slug === params.area)?.localNotes ?? []) assert.ok(text.includes(plain(p)), `${address}: ${plain(p).slice(0, 50)}`);
    }
  }
});

test("no paragraph is repeated from town to town with the name swapped", async () => {
  const pages = (await all()).filter((p) => p.kind !== "gallery");
  // The same on every page of the new design: the closing step, the photo note and where snow and lawn care run.
  const shared = [/^Tell us what you need and we will quote it within one business day\.$/, /^Real PVS work from across the Valley, not sorted by town\.$/, /^Snow removal and lawn care are available in Petawawa and Pembroke only\.$/];
  for (const slug of ["", ...services.map((s) => s.slug)]) {
    const seen = new Map<string, string>();
    for (const { address, html, params } of pages.filter((p) => (p.params.slug ?? "") === slug)) {
      const town = serviceAreas.find((a) => a.slug === params.area)!.name;
      const service = services.find((s) => s.slug === slug);
      for (const p of paragraphs(html)) {
        if (p.length < 60 || shared.some((r) => r.test(p))) continue;
        if (service && p === plain(service.shortDescription)) continue; // what the service is: one line, the same everywhere
        const key = p.split(town).join("TOWN");
        assert.ok(!seen.has(key), `${address} repeats a paragraph of ${seen.get(key)}: ${p.slice(0, 80)}`);
        seen.set(key, address);
      }
    }
  }
});

test("the pages that need real local words are the ones listed in docs/decisions/site.md", async () => {
  const doc = readFileSync(join(__dirname, "..", "docs/decisions/site.md"), "utf8");
  const thinTowns = serviceAreas.filter((a) => !a.localNotes?.length).map((a) => a.name);
  assert.deepEqual(thinTowns, []);
  const combos = (await KINDS[2].current()).generateStaticParams();
  const thin = combos.filter((p) => !localCopy[`${p.slug}/${p.area}`]);
  assert.ok(doc.includes(`${thin.length} of the ${combos.length}`), `${thin.length} of the ${combos.length}`);
});

// ---- Photos -------------------------------------------------------------------

test("every photo on the new pages is on the cleared list, and towns do not all show the same ones", async () => {
  const cleared = new Set(PHOTOS.map((p) => p.src));
  const pages = await all();
  const shown = (html: string) => [...html.matchAll(/<img\b[^>]*?\ssrc="([^"]*)"/g)].map((m) => decode(m[1])).map((src) => new URL(src, "https://x.test")).map((u) => u.searchParams.get("url") ?? u.pathname);
  for (const { address, html } of pages) {
    const photos = shown(html);
    assert.ok(photos.length > 0, `${address} has photos`);
    for (const src of photos) assert.ok(cleared.has(src), `${address}: ${src}`);
    assert.equal(new Set(photos).size, photos.length, `${address} shows a photo twice`);
  }
  const towns = pages.filter((p) => p.kind === "town").map((p) => shown(p.html)[0]);
  assert.equal(new Set(towns).size, serviceAreas.length, "a different first photo for each town");
  assert.deepEqual([0, 1, 2].map((t) => turnTo(["a", "b", "c", "d", "e"], t, 3).join("")), ["abc", "dea", "bcd"]);
  assert.deepEqual(turnTo(["a", "b"], 4, 3), ["a", "b"]);
  assert.deepEqual(turnTo([], 4, 3), []);
});
