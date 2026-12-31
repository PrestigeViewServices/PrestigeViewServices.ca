import { test } from "node:test";
import assert from "node:assert/strict";
import { TOUR_GROUPS, TOUR_SCENES, firstSceneIndex, tourQuoteHref } from "../lib/content/property-tour";
import { services } from "../lib/content/services";

test("every service PVS lists is acted out somewhere on the property", () => {
  const shown = new Set(TOUR_SCENES.flatMap((s) => s.services));
  assert.deepEqual(services.map((s) => s.slug).filter((slug) => !shown.has(slug)), []);
});

test("scenes only name services and pages that exist", () => {
  const real = new Set(services.map((s) => s.slug));
  for (const scene of TOUR_SCENES) {
    for (const slug of scene.services) assert.ok(real.has(slug), `${scene.id}: ${slug}`);
    if (!scene.href) continue;
    assert.ok(scene.href === "/winter-packages" || real.has(scene.href.replace("/services/", "")), scene.href);
  }
});

test("ids are unique and every group has scenes", () => {
  assert.equal(new Set(TOUR_SCENES.map((s) => s.id)).size, TOUR_SCENES.length);
  for (const g of TOUR_GROUPS) assert.ok(TOUR_SCENES.some((s) => s.group === g.id), g.id);
});

test("the tour opens on the job of the season", () => {
  assert.equal(TOUR_SCENES[firstSceneIndex("winter")].id, "snow");
  assert.equal(TOUR_SCENES[firstSceneIndex("summer")].id, "mowing");
});

test("quote links carry the service", () => {
  assert.equal(tourQuoteHref(TOUR_SCENES.find((s) => s.id === "gutters")!), "/quote?service=gutter-cleaning");
  assert.equal(tourQuoteHref(TOUR_SCENES.find((s) => s.id === "lights")!), "/quote");
});

test("the words keep to the facts: PVS name only, no long dashes, no poles for windows, no commercial snow", () => {
  const all = TOUR_SCENES.map((s) => `${s.label} ${s.text} ${s.alt}`).join("\n");
  assert.doesNotMatch(all, /\u2014|\u2013/);
  assert.doesNotMatch(all, /clear ?view|lawn ?pros|snow ?land|water.?fed|commercial/i);
  assert.match(TOUR_SCENES.find((s) => s.id === "snow")!.text, /Petawawa and Pembroke.*Salt is a separate add-on/);
});
