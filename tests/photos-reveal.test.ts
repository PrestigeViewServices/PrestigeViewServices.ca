import { test } from "node:test";
import assert from "node:assert/strict";
import {
  REVEAL_AXIS,
  polygonCoverage,
  revealClipPath,
  revealEdge,
  revealHandle,
  revealKeySign,
  revealPolygon,
  revealProgressAt,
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
    const forward = axis === "x" ? "ArrowRight" : "ArrowDown";
    const backward = axis === "x" ? "ArrowLeft" : "ArrowUp";
    const sign = revealKeySign(v, forward);
    assert.notEqual(sign, 0);
    const before = revealHandle(v, 0.5);
    const after = revealHandle(v, 0.5 + 0.1 * sign);
    const moved = axis === "x" ? after.left - before.left : after.top - before.top;
    assert.ok(moved > 0, `${v}: ${forward} should move the handle forward`);
    assert.equal(revealKeySign(v, backward), -sign);
    // Keys on the other axis are not ours: the page keeps them for scrolling.
    assert.equal(revealKeySign(v, axis === "x" ? "ArrowDown" : "ArrowRight"), 0);
  }
});

test("bad progress values are held to the ends", () => {
  for (const v of VARIANTS) {
    assert.deepEqual(revealEdge(v, -4), revealEdge(v, 0));
    assert.deepEqual(revealEdge(v, 7), revealEdge(v, 1));
    assert.deepEqual(revealEdge(v, Number.NaN), revealEdge(v, 0));
  }
});
