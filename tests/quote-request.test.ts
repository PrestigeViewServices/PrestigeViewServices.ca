import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { quoteRequestFrom } from "../lib/content/quote-request";
import { services } from "../lib/content/services";

test("quote request: every service link names that service, with the town when given", () => {
  for (const s of services) {
    assert.equal(quoteRequestFrom({ service: s.slug })?.service, s.name);
  }
  assert.deepEqual(quoteRequestFrom({ service: "gutter-cleaning", area: "petawawa" }), {
    service: "Gutter Cleaning",
    area: "Petawawa",
    box: "Gutter Cleaning",
  });
});

test("quote request: a box is named only for services the form lists", () => {
  assert.equal(quoteRequestFrom({ service: "seasonal-snow-contract" })?.box, "Snow Removal");
  assert.equal(quoteRequestFrom({ service: "aeration" })?.box, "Lawn Mowing & Lawn Care");
  assert.equal(quoteRequestFrom({ service: "window-cleaning" })?.box, undefined);
});

test("quote request: nothing unknown from the address is shown", () => {
  assert.equal(quoteRequestFrom({}), null);
  assert.equal(quoteRequestFrom({ service: "<b>free</b>" }), null);
  assert.equal(quoteRequestFrom({ area: "petawawa" }), null);
  assert.equal(quoteRequestFrom({ service: "junk-removal", area: "toronto" })?.area, undefined);
  assert.equal(quoteRequestFrom({ service: ["junk-removal", "aeration"] })?.service, "Junk Removal");
});

test("the Aurora form keeps its one signed address, with nothing added", () => {
  const src = readFileSync("components/AuroraLeadForm.tsx", "utf8");
  assert.match(src, /lead-form\/114\?signature=[0-9a-f]{64}`;/);
  assert.match(src, /src=\{AURORA_SRC\}/);
});
