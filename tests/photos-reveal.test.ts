import { test } from "node:test";
import assert from "node:assert/strict";
import { sliderKeyValue } from "../lib/photos/gesture";
import {
  REVEAL_AXIS,
  polygonCoverage,
  revealClipPath,
  revealEdge,
  revealHandle,
  revealPolygon,
  revealProgressAt,
  revealProgressFromValue,
  revealValue,
  type RevealVariant,
} from "../lib/photos/reveal";

const VARIANTS: RevealVariant[] = ["slider", "squeegee", "water", "snow"];

test("every reveal starts on the before photo and ends on the after photo", () => {
  for (const v of VARIANTS) {
    assert.ok(polygonCoverage(revealPolygon(v, 0)) < 0.001, `${v} at 0`);
    assert.ok(polygonCoverage(revealPolygon(v, 1)) > 0.999, `${v} at 1`);
  }
});

test("the after photo only ever grows as the reveal moves forward", () => {
  for (const v of VARIANTS) {
    let last = -1;
    for (let i = 0; i <= 50; i++) {
      const area = polygonCoverage(revealPolygon(v, i / 50));
      assert.ok(area >= last - 1e-9, `${v} shrank at ${i / 50}`);
      last = area;
    }
    const half = polygonCoverage(revealPolygon(v, 0.5));
    assert.ok(half > 0.4 && half < 0.6, `${v} half way is ${half}`);
  }
});

test("each shape keeps the same number of points, so it can be animated", () => {
  for (const v of VARIANTS) {
    const counts = new Set([0, 0.3, 0.77, 1].map((p) => revealPolygon(v, p).length));
    assert.equal(counts.size, 1, v);
    assert.ok(/^polygon\(.+\)$/.test(revealClipPath(v, 0.4)));
    assert.ok(!revealClipPath(v, 0.4).includes("NaN"));
  }
});

test("the handle and the pointer agree: dragging to a spot puts the handle there", () => {
  for (const v of VARIANTS) {
    for (const p of [0, 0.25, 0.5, 0.9, 1]) {
      const h = revealHandle(v, p);
      assert.ok(Math.abs(revealProgressAt(v, h.left / 100, h.top / 100) - p) < 1e-9, `${v} ${p}`);
    }
    assert.equal(revealProgressAt(v, -3, -3) >= 0 && revealProgressAt(v, 9, 9) <= 1, true);
  }
});

test("arrow keys move the handle the way the arrow points", () => {
  for (const v of VARIANTS) {
    const axis = REVEAL_AXIS[v];
    const start = revealHandle(v, 0.5);
    const press = (key: string) =>
      revealHandle(v, revealProgressFromValue(v, sliderKeyValue(key, revealValue(v, 0.5))!));
    if (axis === "x") {
      assert.ok(press("ArrowRight").left > start.left, `${v}: Right moves the handle right`);
      assert.ok(press("ArrowLeft").left < start.left, `${v}: Left moves the handle left`);
    } else {
      assert.ok(press("ArrowUp").top < start.top, `${v}: Up moves the handle up`);
      assert.ok(press("ArrowDown").top > start.top, `${v}: Down moves the handle down`);
    }
    for (const p of [0, 0.3, 1]) assert.ok(Math.abs(revealProgressFromValue(v, revealValue(v, p)) - p) < 1e-9);
  }
});

test("bad progress values are held to the ends", () => {
  for (const v of VARIANTS) {
    assert.deepEqual(revealEdge(v, -4), revealEdge(v, 0));
    assert.deepEqual(revealEdge(v, 7), revealEdge(v, 1));
    assert.deepEqual(revealEdge(v, Number.NaN), revealEdge(v, 0));
  }
});

test("a cropped photo asks for a proportionally larger file", async () => {
  const { scaleSizes } = await import("../lib/photos/image");
  assert.equal(scaleSizes("(min-width: 1024px) 60vw, 100vw", 1.5), "(min-width: 1024px) 90vw, 150vw");
  assert.equal(scaleSizes("400px", 1 / 0.64), "625px");
  assert.equal(scaleSizes("100vw", 1), "100vw");
  assert.equal(scaleSizes("calc(100vw - 2rem)", 2), "calc(100vw - 2rem)");
});

test("very dense screens are asked for a 2x file, not a 3x one", async () => {
  const { capDensity, scaleSizes, sizesForWidth } = await import("../lib/photos/image");
  assert.equal(
    capDensity("(min-width: 1024px) 60vw, 100vw"),
    "(min-resolution: 2.5dppx) and (min-width: 1024px) 40vw, (min-resolution: 2.5dppx) 66vw, (min-width: 1024px) 60vw, 100vw"
  );
  assert.equal(sizesForWidth(390.4), "(min-resolution: 2.5dppx) 260px, 390px");
  assert.equal(capDensity("calc(100vw - 2rem)"), "calc(100vw - 2rem)");
  // A cropped photo scales every length, the dense twins too.
  assert.equal(scaleSizes(capDensity("90vw"), 1.5), "(min-resolution: 2.5dppx) 90vw, 135vw");
});

test("a reveal fetches its photos itself: a lazy photo that is clipped away never loads on its own", async () => {
  // At the start the after photo is clipped to nothing (see the first test),
  // so the frame has to switch its photos off lazy loading as it comes near.
  const { readFileSync } = await import("node:fs");
  const src = readFileSync("components/photos/BeforeAfter.tsx", "utf8");
  const frame = src.slice(src.indexOf("export function RevealFrame"), src.indexOf("export type BeforeAfterProps"));
  assert.match(frame, /img\.loading = "eager"/);
  assert.match(frame, /rootMargin/);
});
