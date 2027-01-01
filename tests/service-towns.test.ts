import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import nextConfig from "../next.config.js";
import { areasListedForService, FORMER_TOWNS, isHomeTown, LAWN_CARE_SLUGS, serviceAreas, serviceOfferedInArea, SNOW_SERVICE_SLUGS, townsForService } from "../lib/content/service-areas";
import { localCopy } from "../lib/content/local-copy";
import { services } from "../lib/content/services";
import { businessJsonLd } from "../lib/seo";
import { siteConfig } from "../lib/site";

const TOWNS = ["Petawawa", "Pembroke", "Deep River", "Chalk River"];

test("towns: PVS serves four towns, in the list, the footer line and the structured data", () => {
  assert.deepEqual(serviceAreas.map((a) => a.name), TOWNS);
  assert.equal(siteConfig.serviceArea, "Petawawa, Pembroke, Deep River & Chalk River");
  assert.deepEqual(businessJsonLd().areaServed.map((a) => a.name), TOWNS);
});

test("towns: snow removal and lawn care are Petawawa and Pembroke only", () => {
  for (const slug of [...SNOW_SERVICE_SLUGS, ...LAWN_CARE_SLUGS]) {
    assert.deepEqual(areasListedForService(slug).map((a) => a.name), ["Petawawa", "Pembroke"], slug);
  }
  assert.equal(townsForService("lawn-mowing"), "Petawawa & Pembroke");
  for (const s of services.filter((x) => ![...SNOW_SERVICE_SLUGS, ...LAWN_CARE_SLUGS].some((l) => l === x.slug))) {
    assert.equal(areasListedForService(s.slug).length, 4, s.slug);
  }
  // No town sells, or talks about, lawn care or snow it does not have.
  for (const a of serviceAreas.filter((x) => !isHomeTown(x))) {
    for (const slug of a.topServices) assert.ok(serviceOfferedInArea(slug, a), `${a.name}: ${slug}`);
    const own = [a.tagline, a.intro, ...a.whyHere, ...(a.localNotes ?? []), ...(a.faqs ?? []).flatMap((f) => [f.q, f.a])].join(" ");
    assert.doesNotMatch(own, /lawn|mow|plow/i, a.name);
  }
  for (const key of Object.keys(localCopy)) {
    const [slug, town] = key.split("/");
    const area = serviceAreas.find((a) => a.slug === town);
    assert.ok(area && serviceOfferedInArea(slug, area), `${key} has copy but no page`);
  }
});

test("towns: the old town pages redirect, and no live page is caught by a redirect", async () => {
  const redirects = await nextConfig.redirects!();
  const rule = (start: string) => redirects.find((r) => r.source.startsWith(start))!;
  const list = `(${FORMER_TOWNS.join("|")})`;
  for (const start of ["/service-areas/:town", "/services/:slug/:town"]) {
    assert.ok(rule(start).source.endsWith(list), start);
    assert.equal(rule(start).destination, "/service-areas");
    assert.equal(rule(start).permanent, true);
  }
  assert.equal(rule("/services/:slug(").source, `/services/:slug(${LAWN_CARE_SLUGS.join("|")})/:town(deep-river|chalk-river)`);
  for (const t of FORMER_TOWNS) assert.ok(!serviceAreas.some((a) => a.slug === t), t);
});

test("towns: no public file names a town PVS left, or claims the whole Valley", () => {
  const walk = (d: string): string[] =>
    readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : /\.tsx?$/.test(e.name) ? [join(d, e.name)] : []));
  const skip = /[\\/](admin|crm|crew|pass-advisor|photos)[\\/]/;
  for (const file of ["app", "components", "lib"].flatMap(walk).filter((f) => !skip.test(f))) {
    // File names of old photos and the list of former towns itself are not shown to anyone.
    const text = readFileSync(file, "utf8").replace(/"[^"\n]*\.webp"/g, "").replace(/FORMER_TOWNS = \[[^\]]*\]/, "").replace(/"hillside-garden-refresh-laurentian-valley"/g, "");
    assert.doesNotMatch(text, /renfrew|cobden|arnprior|eganville|laurentian/i, file);
    assert.doesNotMatch(text, /(across|and|&|wider) (the )?(wider |whole )?Ottawa Valley(?! (home|winter|propert))|other Valley towns|AdministrativeArea/i, file);
  }
});
