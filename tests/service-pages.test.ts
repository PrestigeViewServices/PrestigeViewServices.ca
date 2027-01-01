import test from "node:test";
import assert from "node:assert/strict";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { services } from "../lib/content/services";
import { serviceCopy } from "../lib/content/service-copy";
import { serviceDetails } from "../lib/content/service-details";
import { servicePhotos } from "../lib/content/service-photos";
import { PHOTOS } from "../lib/photos/manifest";
import { serviceFaqs } from "../lib/content/faq";

// The pages use the automatic JSX runtime under Next; plain Node needs the global.
(globalThis as { React?: typeof React }).React = React;

const plain = (html: string) => html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

async function html(slug: string) {
  const { default: Page } = await import("../app/services/[slug]/page");
  return plain(renderToStaticMarkup(await Page({ params: Promise.resolve({ slug }) })));
}

const words = (slug: string) => {
  const d = serviceDetails[slug];
  const c = serviceCopy[slug];
  return [
    d.problem, ...d.fit, ...d.notIncluded, ...d.priceFactors, d.bestTime, d.timing,
    ...c.intro, ...[...c.benefits, ...c.process].flatMap((x) => [x.title, x.body]),
    ...serviceFaqs[slug].flatMap((f) => [f.q, f.a]),
  ];
};

test("every service has its full content", () => {
  for (const { slug } of services) {
    const d = serviceDetails[slug];
    const c = serviceCopy[slug];
    assert.ok(d && c, `${slug} is missing content`);
    assert.ok(d.fit.length >= 3 && d.notIncluded.length >= 3 && d.priceFactors.length >= 3, slug);
    assert.ok(c.intro.length >= 2 && c.benefits.length === 4 && c.process.length === 4, slug);
    const n = serviceFaqs[slug].length;
    assert.ok(n >= 5 && n <= 7, `${slug} has ${n} questions`);
  }
  assert.deepEqual(Object.keys(serviceDetails).sort(), services.map((s) => s.slug).sort());
});

test("no two services share a headline, a paragraph or an answer", () => {
  const seen = new Map<string, string>();
  for (const { slug } of services) {
    const long = [serviceDetails[slug].problem, ...serviceCopy[slug].intro, ...serviceFaqs[slug].map((f) => f.a)];
    for (const line of long) {
      assert.ok(!seen.has(line), `${slug} repeats ${seen.get(line)}: ${line.slice(0, 60)}`);
      seen.set(line, slug);
    }
  }
});

test("the copy keeps to the owner's facts", () => {
  for (const { slug } of services) {
    for (const line of words(slug)) {
      assert.doesNotMatch(line, /LawnPros|ClearView|SnowLand/i, slug);
      assert.doesNotMatch(line, /[\u2012-\u2015]/, `${slug}: long dash in "${line}"`);
      assert.doesNotMatch(line, /water-fed|pure.water/i, slug);
      assert.doesNotMatch(line, /\$\s?\d/, `${slug}: a price in "${line}"`);
    }
  }
  for (const slug of ["snow-removal", "seasonal-snow-contract", "walkway-clearing"]) {
    assert.ok(serviceDetails[slug].notIncluded.some((x) => /^Salt\. It is a separate add-on/.test(x)), slug);
  }
});

test("every page asks for a quote for its own service and shows its answers without JavaScript", async () => {
  for (const { slug } of services) {
    const page = await html(slug);
    assert.ok(page.split(`href="/quote?service=${slug}"`).length - 1 >= 3, `${slug}: quote buttons`);
    assert.ok(page.includes('href="tel:'), slug);
    for (const f of serviceFaqs[slug]) assert.ok(page.includes(`<p class="pb-5 pr-9 leading-relaxed text-muted-foreground">${f.a}</p>`), `${slug}: ${f.q}`);
    for (const [, id] of page.matchAll(/href="#([a-z]+)"/g)) assert.ok(page.includes(`id="${id}"`), `${slug}: #${id} goes nowhere`);
    assert.equal(page.split('"@type":"FAQPage"').length - 1, 1, `${slug}: one FAQPage`);
    assert.equal(page.split("<h1").length - 1, 1, slug);
  }
});

test("a service without photos of its own shows the drawing, not another service's jobs", async () => {
  for (const slug of ["aeration", "overseeding", "spring-cleanup", "fall-cleanup", "walkway-clearing", "property-cleanouts"]) {
    const page = await html(slug);
    assert.ok(page.includes("ptour-stage"), slug);
    assert.ok(!page.includes("From our own jobs"), slug);
  }
});

test("service photos are cleared ones, shown once each, on a real service", () => {
  const cleared = new Set(PHOTOS.map((p) => p.src));
  const seen = new Set<string>();
  for (const [slug, set] of Object.entries(servicePhotos)) {
    assert.ok(services.some((s) => s.slug === slug), slug);
    for (const p of [set.hero, set.lead, ...set.photos]) {
      if (!p) continue;
      assert.ok(cleared.has(p.src), `${p.src} is not in the manifest`);
      assert.ok(!seen.has(p.src), `${p.src} is used twice`);
      seen.add(p.src);
      assert.doesNotMatch(p.alt + (p.caption ?? ""), /[\u2012-\u2015]/);
    }
  }
});
