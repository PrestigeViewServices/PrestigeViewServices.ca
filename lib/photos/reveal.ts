/**
 * The shapes of the three reveals. Each one wipes the real after photo over
 * the real before photo with a moving edge:
 *
 * - "slider":   a straight upright edge, after on the right (the classic).
 * - "squeegee": a slanted blade pulled left to right (windows).
 * - "water":    a rippled edge running down the wall (house washing).
 * - "snow":     a plow-shaped edge pushed up the driveway (snow clearing).
 *
 * Pure: numbers in, numbers out. tests/photos-reveal.test.ts checks that
 * every shape starts empty, ends covering the whole photo, and only grows.
 */

export type RevealVariant = "slider" | "squeegee" | "water" | "snow";

/** A point in percent of the frame: [x, y], 0 to 100. Values may overshoot. */
export type Pt = readonly [number, number];

/** Which way the handle travels, and which key direction means "more after". */
export const REVEAL_AXIS: Record<RevealVariant, "x" | "y"> = {
  slider: "x",
  squeegee: "x",
  water: "y",
  snow: "y",
};

const clamp01 = (p: number) => (Number.isNaN(p) ? 0 : Math.min(1, Math.max(0, p)));

/** How far the squeegee blade leans, in percent of the width. */
const BLADE_LEAN = 6;
/** Height of the water ripples and of the plow chevron, in percent of the height. */
const RIPPLE = 3;
const CHEVRON = 5;
/** Points along a rippled edge. Fixed, so the shape can be animated. */
const RIPPLE_STEPS = 12;

/**
 * The moving edge as a list of points, left to right (or top to bottom for
 * the upright edges). Used for both the clip shape and the drawn edge line.
 */
export function revealEdge(variant: RevealVariant, progress: number): Pt[] {
  const p = clamp01(progress);
  switch (variant) {
    case "slider": {
      // After sits on the right: the edge travels right to left as p grows.
      const x = 100 - p * 100;
      return [
        [x, 0],
        [x, 100],
      ];
    }
    case "squeegee": {
      // Overshoot by the lean so the photo is fully before at 0, fully after at 1.
      const x = -BLADE_LEAN + p * (100 + 2 * BLADE_LEAN);
      return [
        [x + BLADE_LEAN, 0],
        [x - BLADE_LEAN, 100],
      ];
    }
    case "water": {
      const y = -RIPPLE + p * (100 + 2 * RIPPLE);
      const pts: Pt[] = [];
      for (let i = 0; i <= RIPPLE_STEPS; i++) {
        const x = (i / RIPPLE_STEPS) * 100;
        // The ripples drift sideways as the water runs down.
        const wave = Math.sin((i / RIPPLE_STEPS) * Math.PI * 4 + p * Math.PI * 3) * RIPPLE;
        pts.push([x, y + wave]);
      }
      return pts;
    }
    case "snow": {
      // Bottom to top, with the middle of the blade leading.
      const y = 100 + CHEVRON - p * (100 + 2 * CHEVRON);
      return [
        [0, y + CHEVRON],
        [50, y - CHEVRON],
        [100, y + CHEVRON],
      ];
    }
  }
}

/** The area showing the after photo, as polygon points. */
export function revealPolygon(variant: RevealVariant, progress: number): Pt[] {
  const edge = revealEdge(variant, progress);
  switch (variant) {
    case "slider":
      // Right of the edge.
      return [edge[0], [100, 0], [100, 100], edge[1]];
    case "squeegee":
      // Left of the blade.
      return [[0, 0], edge[0], edge[1], [0, 100]];
    case "water":
      // Above the rippled edge.
      return [[0, 0], [100, 0], ...[...edge].reverse()];
    case "snow":
      // Below the plow edge.
      return [...edge, [100, 100], [0, 100]];
  }
}

const fmt = (n: number) => `${Math.round(n * 100) / 100}%`;

/** CSS clip-path for the after photo. */
export function revealClipPath(variant: RevealVariant, progress: number): string {
  return `polygon(${revealPolygon(variant, progress)
    .map(([x, y]) => `${fmt(x)} ${fmt(y)}`)
    .join(", ")})`;
}

/** SVG points attribute for drawing the edge (viewBox 0 0 100 100). */
export function revealEdgePoints(variant: RevealVariant, progress: number): string {
  return revealEdge(variant, progress)
    .map(([x, y]) => `${Math.round(x * 100) / 100},${Math.round(y * 100) / 100}`)
    .join(" ");
}

/** Where the drag handle sits, in percent of the frame. */
export function revealHandle(variant: RevealVariant, progress: number): { left: number; top: number } {
  const p = clamp01(progress);
  switch (variant) {
    case "slider":
      return { left: 100 - p * 100, top: 50 };
    case "squeegee":
      return { left: p * 100, top: 50 };
    case "water":
      return { left: 50, top: p * 100 };
    case "snow":
      return { left: 50, top: 100 - p * 100 };
  }
}

/**
 * Progress (0 to 1) for a pointer at a fraction along the frame
 * (fx across, fy down). The inverse of revealHandle.
 */
export function revealProgressAt(variant: RevealVariant, fx: number, fy: number): number {
  switch (variant) {
    case "slider":
      return clamp01(1 - fx);
    case "squeegee":
      return clamp01(fx);
    case "water":
      return clamp01(fy);
    case "snow":
      return clamp01(1 - fy);
  }
}

/** The reveal that suits a service. Anything else gets the plain slider. */
export function revealVariantForService(service: string | null | undefined): RevealVariant {
  if (service === "window-cleaning") return "squeegee";
  if (service === "house-washing") return "water";
  if (service === "snow-removal" || service === "seasonal-snow-contract" || service === "walkway-clearing") return "snow";
  return "slider";
}

/**
 * The value a screen reader is told (0 to 1): where the handle sits on its
 * track, counted from the left for the sideways reveals and from the bottom
 * for the upright ones. Counted that way, the standard slider keys (Right
 * and Up raise the value, Left and Down lower it) always move the handle the
 * way the arrow points.
 */
export function revealValue(variant: RevealVariant, progress: number): number {
  const p = clamp01(progress);
  return variant === "squeegee" || variant === "snow" ? p : 1 - p;
}

/** The inverse of revealValue (the mapping is its own inverse). */
export function revealProgressFromValue(variant: RevealVariant, value: number): number {
  return revealValue(variant, value);
}

/** Area of a polygon clipped to the 100 by 100 frame, as a fraction 0 to 1. For tests. */
export function polygonCoverage(points: readonly Pt[]): number {
  // Clip to the frame with Sutherland-Hodgman, then take the shoelace area.
  let poly: Pt[] = [...points];
  const clipEdges: { inside: (p: Pt) => boolean; cut: (a: Pt, b: Pt) => Pt }[] = [
    { inside: (p) => p[0] >= 0, cut: (a, b) => [0, a[1] + ((b[1] - a[1]) * (0 - a[0])) / (b[0] - a[0])] },
    { inside: (p) => p[0] <= 100, cut: (a, b) => [100, a[1] + ((b[1] - a[1]) * (100 - a[0])) / (b[0] - a[0])] },
    { inside: (p) => p[1] >= 0, cut: (a, b) => [a[0] + ((b[0] - a[0]) * (0 - a[1])) / (b[1] - a[1]), 0] },
    { inside: (p) => p[1] <= 100, cut: (a, b) => [a[0] + ((b[0] - a[0]) * (100 - a[1])) / (b[1] - a[1]), 100] },
  ];
  for (const { inside, cut } of clipEdges) {
    const next: Pt[] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const ain = inside(a);
      const bin = inside(b);
      if (ain && bin) next.push(b);
      else if (ain && !bin) next.push(cut(a, b));
      else if (!ain && bin) next.push(cut(a, b), b);
    }
    poly = next;
    if (poly.length === 0) return 0;
  }
  let twice = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    twice += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(twice) / 2 / 10000;
}
