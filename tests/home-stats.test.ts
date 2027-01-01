import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

(globalThis as { React?: typeof React }).React = React;

test("home stats: the page is sent with the real numbers, not 0", async () => {
  const { TrustStrip } = await import("../components/home/trust-strip");
  const { serviceAreas } = await import("../lib/content/service-areas");
  const html = renderToStaticMarkup(React.createElement(TrustStrip, { areaCount: serviceAreas.length }));
  const text = html.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
  for (const stat of ["100%|Insured &amp; guaranteed", "4|Seasons covered", `${serviceAreas.length}|Ottawa Valley service areas`, "3|Local PVS crews"]) {
    assert.ok(text.includes(`|${stat}|`), stat);
  }
  assert.doesNotMatch(text, /\|0%?\|/);
});

test("sections that fade in stay visible without JavaScript", () => {
  const css = readFileSync("app/globals.css", "utf8");
  assert.match(css, /@media \(scripting: none\) \{\s*\[data-reveal\]/);
  assert.match(readFileSync("components/ui/reveal.tsx", "utf8"), /^\s*data-reveal$/m);
});

test("no holiday greeting on the home page, in the banner or in the footer", () => {
  for (const file of ["app/page.tsx", "components/footer.tsx", "components/home/hero.tsx", "components/home/season-banner.tsx"]) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /holiday|christmas|new year/i, file);
  }
});
