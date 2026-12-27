/**
 * The arithmetic behind the photo viewer and the before and after slider.
 * Pure: no React, no DOM, so every rule here is covered by
 * tests/photos-gesture.test.ts.
 */

export type Point = { x: number; y: number };
export type Size = { width: number; height: number };

export function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min;
  // The + 0 turns a negative zero into a plain zero.
  return Math.min(max, Math.max(min, value)) + 0;
}

// ---------------------------------------------------------------------------
// Before and after slider
// ---------------------------------------------------------------------------

/** Where a pointer sits along a track, as 0 to 1. A zero-size track gives 0.5. */
export function fractionAlong(pointer: number, start: number, length: number): number {
  if (!(length > 0)) return 0.5;
  return clamp((pointer - start) / length, 0, 1);
}

export const SLIDER_STEP = 0.04;
export const SLIDER_BIG_STEP = 0.2;

/**
 * The new slider value (0 to 1) for a key, or null when the key is not ours
 * and must be left to the browser. `forward` keys raise the value.
 */
export function sliderKeyValue(key: string, value: number): number | null {
  switch (key) {
    case "ArrowRight":
    case "ArrowUp":
      return clamp(value + SLIDER_STEP, 0, 1);
    case "ArrowLeft":
    case "ArrowDown":
      return clamp(value - SLIDER_STEP, 0, 1);
    case "PageUp":
      return clamp(value + SLIDER_BIG_STEP, 0, 1);
    case "PageDown":
      return clamp(value - SLIDER_BIG_STEP, 0, 1);
    case "Home":
      return 0;
    case "End":
      return 1;
    default:
      return null;
  }
}

/** What a screen reader says for a slider value. */
export function sliderValueText(value: number): string {
  const after = Math.round(clamp(value, 0, 1) * 100);
  if (after === 0) return "Before photo only";
  if (after === 100) return "After photo only";
  return `${after} percent after, ${100 - after} percent before`;
}

export type DragIntent = "along" | "across" | null;

/**
 * Has a touch moved far enough to tell a drag from a scroll?
 * "along" means it follows the slider's own axis (take it); "across" means
 * the finger is scrolling the page (let it go); null means too early to say.
 */
export function dragIntent(dx: number, dy: number, axis: "x" | "y", slop = 8): DragIntent {
  const along = Math.abs(axis === "x" ? dx : dy);
  const across = Math.abs(axis === "x" ? dy : dx);
  if (along < slop && across < slop) return null;
  return along >= across ? "along" : "across";
}

// ---------------------------------------------------------------------------
// Viewer: zoom and pan
// ---------------------------------------------------------------------------

export const MIN_SCALE = 1;
export const MAX_SCALE = 4;
export const DOUBLE_TAP_SCALE = 2.5;

export type Transform = { scale: number; x: number; y: number };
export const IDENTITY: Transform = { scale: 1, x: 0, y: 0 };

/** The largest box of the photo's shape that fits inside the viewport. */
export function fitContain(photo: Size, viewport: Size): Size {
  if (!(photo.width > 0) || !(photo.height > 0) || !(viewport.width > 0) || !(viewport.height > 0)) {
    return { width: 0, height: 0 };
  }
  const scale = Math.min(viewport.width / photo.width, viewport.height / photo.height);
  return { width: photo.width * scale, height: photo.height * scale };
}

/**
 * Keep a zoomed photo from being dragged off screen. `fitted` is the photo's
 * size at scale 1 (see fitContain). x and y are offsets from centre.
 * A photo smaller than the viewport on an axis stays centred on that axis.
 */
export function clampTransform(t: Transform, fitted: Size, viewport: Size): Transform {
  const scale = clamp(t.scale, MIN_SCALE, MAX_SCALE);
  const maxX = Math.max(0, (fitted.width * scale - viewport.width) / 2);
  const maxY = Math.max(0, (fitted.height * scale - viewport.height) / 2);
  return { scale, x: clamp(t.x, -maxX, maxX), y: clamp(t.y, -maxY, maxY) };
}

/**
 * Zoom to `nextScale` keeping the point under the finger still.
 * `point` is measured from the centre of the viewport.
 */
export function zoomAt(t: Transform, point: Point, nextScale: number, fitted: Size, viewport: Size): Transform {
  const scale = clamp(nextScale, MIN_SCALE, MAX_SCALE);
  const ratio = scale / t.scale;
  return clampTransform(
    { scale, x: point.x - (point.x - t.x) * ratio, y: point.y - (point.y - t.y) * ratio },
    fitted,
    viewport
  );
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** The scale a pinch asks for. A zero starting distance changes nothing. */
export function pinchScale(startScale: number, startDistance: number, nowDistance: number): number {
  if (!(startDistance > 0)) return startScale;
  return clamp(startScale * (nowDistance / startDistance), MIN_SCALE, MAX_SCALE);
}

export type Tap = { time: number; x: number; y: number };

/** Two taps close together in time and place. */
export function isDoubleTap(previous: Tap | null, next: Tap, maxMs = 300, maxPx = 30): boolean {
  if (!previous) return false;
  const dt = next.time - previous.time;
  return dt >= 0 && dt <= maxMs && Math.hypot(next.x - previous.x, next.y - previous.y) <= maxPx;
}

/** Double tap: zoom in on the point, or back out if already zoomed. */
export function doubleTapTransform(t: Transform, point: Point, fitted: Size, viewport: Size): Transform {
  if (t.scale > 1.01) return IDENTITY;
  return zoomAt(t, point, DOUBLE_TAP_SCALE, fitted, viewport);
}

// ---------------------------------------------------------------------------
// Viewer: swipes
// ---------------------------------------------------------------------------

export type SwipeResult = "next" | "previous" | "close" | "stay";

/**
 * What a finished one-finger drag means when the photo is not zoomed.
 * dx, dy in px; vx, vy in px per ms (signed); width, height of the viewport.
 * Left goes to the next photo, right to the previous, down closes.
 */
export function swipeResult(input: {
  dx: number;
  dy: number;
  vx: number;
  vy: number;
  width: number;
  height: number;
}): SwipeResult {
  const { dx, dy, vx, vy, width, height } = input;
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  if (horizontal) {
    const far = Math.abs(dx) > Math.max(48, width * 0.2);
    const fast = Math.abs(vx) > 0.5 && Math.abs(dx) > 24;
    if (!far && !fast) return "stay";
    return dx < 0 ? "next" : "previous";
  }
  const far = dy > Math.max(96, height * 0.18);
  const fast = vy > 0.6 && dy > 32;
  return far || fast ? "close" : "stay";
}

/** Step through a list without running off either end. */
export function stepIndex(index: number, delta: number, count: number): number {
  if (count <= 0) return 0;
  return clamp(index + delta, 0, count - 1);
}

/** The photos either side of the current one, for preloading. */
export function neighbourIndexes(index: number, count: number): number[] {
  const out: number[] = [];
  if (index + 1 < count) out.push(index + 1);
  if (index - 1 >= 0) out.push(index - 1);
  return out;
}

// ---------------------------------------------------------------------------
// Viewer: a link to one photo
// ---------------------------------------------------------------------------

const HASH_KEY = "photo";

/** "#photo=gutter-job-11" */
export function photoHash(id: string): string {
  return `#${HASH_KEY}=${encodeURIComponent(id)}`;
}

/** The photo id in a location hash, or null. Accepts "#photo=x" and "#a=b&photo=x". */
export function parsePhotoHash(hash: string): string | null {
  const body = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!body) return null;
  for (const part of body.split("&")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    if (part.slice(0, eq) !== HASH_KEY) continue;
    try {
      const id = decodeURIComponent(part.slice(eq + 1));
      return /^[a-z0-9][a-z0-9-]*$/.test(id) ? id : null;
    } catch {
      return null;
    }
  }
  return null;
}

export type HistoryStep = "push" | "replace" | "back" | "none";

/**
 * How the address bar should change so Back always does the obvious thing:
 * - opening the viewer adds ONE history entry;
 * - moving between photos rewrites that entry (Back closes, it does not walk
 *   through every photo);
 * - closing goes back over our entry, or, when the page was opened straight
 *   on a photo link (no entry of ours), just removes the hash.
 */
export function historyStep(input: { wasOpen: boolean; isOpen: boolean; ownsEntry: boolean }): HistoryStep {
  const { wasOpen, isOpen, ownsEntry } = input;
  if (!wasOpen && isOpen) return "push";
  if (wasOpen && isOpen) return "replace";
  if (wasOpen && !isOpen) return ownsEntry ? "back" : "replace";
  return "none";
}
