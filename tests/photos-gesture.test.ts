import { test } from "node:test";
import assert from "node:assert/strict";
import {
  IDENTITY,
  MAX_SCALE,
  clamp,
  clampTransform,
  doubleTapTransform,
  dragIntent,
  fitContain,
  fractionAlong,
  historyStep,
  isDoubleTap,
  neighbourIndexes,
  parsePhotoHash,
  photoHash,
  pinchScale,
  sliderKeyValue,
  sliderValueText,
  stepIndex,
  swipeResult,
  zoomAt,
} from "../lib/photos/gesture";

test("clamp and fractionAlong hold their ends and survive bad input", () => {
  assert.equal(clamp(5, 0, 1), 1);
  assert.equal(clamp(-5, 0, 1), 0);
  assert.equal(clamp(Number.NaN, 0, 1), 0);
  assert.equal(fractionAlong(150, 100, 200), 0.25);
  assert.equal(fractionAlong(0, 100, 200), 0);
  assert.equal(fractionAlong(999, 100, 200), 1);
  assert.equal(fractionAlong(10, 0, 0), 0.5);
});

test("slider keys: arrows step, page keys jump, Home and End go to the ends, other keys are left alone", () => {
  assert.ok(Math.abs(sliderKeyValue("ArrowRight", 0.5)! - 0.54) < 1e-9);
  assert.ok(Math.abs(sliderKeyValue("ArrowUp", 0.5)! - 0.54) < 1e-9);
  assert.ok(Math.abs(sliderKeyValue("ArrowLeft", 0.5)! - 0.46) < 1e-9);
  assert.ok(Math.abs(sliderKeyValue("PageUp", 0.5)! - 0.7) < 1e-9);
  assert.ok(Math.abs(sliderKeyValue("PageDown", 0.1)! - 0) < 1e-9);
  assert.equal(sliderKeyValue("Home", 0.5), 0);
  assert.equal(sliderKeyValue("End", 0.5), 1);
  assert.equal(sliderKeyValue("ArrowRight", 0.99), 1);
  assert.equal(sliderKeyValue("Tab", 0.5), null);
  assert.equal(sliderKeyValue(" ", 0.5), null);
});

test("slider value text reads as words", () => {
  assert.equal(sliderValueText(0), "Before photo only");
  assert.equal(sliderValueText(1), "After photo only");
  assert.equal(sliderValueText(0.6), "60 percent after, 40 percent before");
});

test("a touch that moves down the page is a scroll, not a drag of a sideways slider", () => {
  assert.equal(dragIntent(2, 3, "x"), null);
  assert.equal(dragIntent(3, 20, "x"), "across");
  assert.equal(dragIntent(20, 3, "x"), "along");
  assert.equal(dragIntent(3, 20, "y"), "along");
  assert.equal(dragIntent(20, 3, "y"), "across");
});

test("fitContain keeps the photo's shape inside the screen", () => {
  assert.deepEqual(fitContain({ width: 4000, height: 3000 }, { width: 400, height: 800 }), { width: 400, height: 300 });
  assert.deepEqual(fitContain({ width: 3000, height: 4000 }, { width: 800, height: 400 }), { width: 300, height: 400 });
  assert.deepEqual(fitContain({ width: 0, height: 10 }, { width: 800, height: 400 }), { width: 0, height: 0 });
});

test("a zoomed photo cannot be dragged off screen, and an unzoomed one stays centred", () => {
  const fitted = { width: 400, height: 300 };
  const viewport = { width: 400, height: 800 };
  assert.deepEqual(clampTransform({ scale: 1, x: 80, y: -50 }, fitted, viewport), IDENTITY);
  const t = clampTransform({ scale: 2, x: 999, y: 999 }, fitted, viewport);
  assert.equal(t.x, 200); // (800 - 400) / 2
  assert.equal(t.y, 0); // 600 tall is still shorter than the 800 screen
  assert.equal(clampTransform({ scale: 99, x: 0, y: 0 }, fitted, viewport).scale, MAX_SCALE);
  assert.equal(clampTransform({ scale: 0.2, x: 0, y: 0 }, fitted, viewport).scale, 1);
});

test("zooming keeps the point under the finger still", () => {
  const fitted = { width: 800, height: 600 };
  const viewport = { width: 800, height: 600 };
  const point = { x: 100, y: -50 };
  const t = zoomAt(IDENTITY, point, 2, fitted, viewport);
  // The photo point under the finger before: (point - t0) / s0. After: (point - t) / s.
  assert.ok(Math.abs((point.x - t.x) / t.scale - point.x) < 1e-9);
  assert.ok(Math.abs((point.y - t.y) / t.scale - point.y) < 1e-9);
  assert.deepEqual(zoomAt(t, point, 1, fitted, viewport), IDENTITY);
});

test("pinch scales by the change in finger distance, inside the limits", () => {
  assert.equal(pinchScale(1, 100, 200), 2);
  assert.equal(pinchScale(2, 100, 50), 1);
  assert.equal(pinchScale(2, 100, 1000), MAX_SCALE);
  assert.equal(pinchScale(1.5, 0, 100), 1.5);
});

test("double tap: close in time and place, zooms in then back out", () => {
  const a = { time: 1000, x: 10, y: 10 };
  assert.equal(isDoubleTap(null, a), false);
  assert.equal(isDoubleTap(a, { time: 1200, x: 15, y: 12 }), true);
  assert.equal(isDoubleTap(a, { time: 1500, x: 15, y: 12 }), false);
  assert.equal(isDoubleTap(a, { time: 1200, x: 90, y: 12 }), false);
  const fitted = { width: 400, height: 300 };
  const viewport = { width: 400, height: 300 };
  const zoomed = doubleTapTransform(IDENTITY, { x: 0, y: 0 }, fitted, viewport);
  assert.equal(zoomed.scale, 2.5);
  assert.deepEqual(doubleTapTransform(zoomed, { x: 0, y: 0 }, fitted, viewport), IDENTITY);
});

test("swipes: left is next, right is previous, down closes, small moves do nothing", () => {
  const base = { vx: 0, vy: 0, width: 400, height: 800 };
  assert.equal(swipeResult({ ...base, dx: -120, dy: 10 }), "next");
  assert.equal(swipeResult({ ...base, dx: 120, dy: 10 }), "previous");
  assert.equal(swipeResult({ ...base, dx: -30, dy: 5 }), "stay");
  assert.equal(swipeResult({ ...base, dx: -30, dy: 5, vx: -0.9 }), "next");
  assert.equal(swipeResult({ ...base, dx: 5, dy: 200 }), "close");
  assert.equal(swipeResult({ ...base, dx: 5, dy: -200 }), "stay");
  assert.equal(swipeResult({ ...base, dx: 5, dy: 40, vy: 1 }), "close");
  assert.equal(swipeResult({ ...base, dx: 5, dy: 40 }), "stay");
});

test("stepping stops at both ends, and neighbours are the photos either side", () => {
  assert.equal(stepIndex(0, -1, 5), 0);
  assert.equal(stepIndex(4, 1, 5), 4);
  assert.equal(stepIndex(2, 1, 5), 3);
  assert.equal(stepIndex(2, 1, 0), 0);
  assert.deepEqual(neighbourIndexes(0, 5), [1]);
  assert.deepEqual(neighbourIndexes(2, 5), [3, 1]);
  assert.deepEqual(neighbourIndexes(4, 5), [3]);
  assert.deepEqual(neighbourIndexes(0, 1), []);
});

test("photo links round trip, and junk in the address is ignored", () => {
  assert.equal(photoHash("gutter-job-11"), "#photo=gutter-job-11");
  assert.equal(parsePhotoHash("#photo=gutter-job-11"), "gutter-job-11");
  assert.equal(parsePhotoHash("#top&photo=snow-job-06"), "snow-job-06");
  assert.equal(parsePhotoHash(""), null);
  assert.equal(parsePhotoHash("#section"), null);
  assert.equal(parsePhotoHash("#photo=<script>"), null);
  assert.equal(parsePhotoHash("#photo=%E0%A4%A"), null);
});

test("Back closes the viewer in one step and never walks through photos", () => {
  assert.equal(historyStep({ wasOpen: false, isOpen: true, ownsEntry: false }), "push");
  assert.equal(historyStep({ wasOpen: true, isOpen: true, ownsEntry: true }), "replace");
  assert.equal(historyStep({ wasOpen: true, isOpen: false, ownsEntry: true }), "back");
  // Opened straight on a photo link: there is no entry of ours to go back over.
  assert.equal(historyStep({ wasOpen: true, isOpen: false, ownsEntry: false }), "replace");
  assert.equal(historyStep({ wasOpen: false, isOpen: false, ownsEntry: false }), "none");
});
