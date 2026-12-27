/**
 * Small helpers for the `sizes` hint next/image needs.
 * Pure, tested in tests/photos-reveal.test.ts.
 */

/**
 * Multiply every length in a `sizes` string. A photo shown cropped is laid
 * out larger than its frame, so it needs a proportionally larger file.
 * scaleSizes("(min-width: 1024px) 60vw, 100vw", 1.5)
 *   gives "(min-width: 1024px) 90vw, 150vw".
 * Media conditions are left alone.
 */
export function scaleSizes(sizes: string, factor: number): string {
  if (!(factor > 0) || factor === 1) return sizes;
  return sizes
    .split(",")
    .map((part) => {
      const trimmed = part.trim();
      // The length is the last token; anything before it is the condition.
      const cut = trimmed.lastIndexOf(" ");
      const condition = cut >= 0 ? trimmed.slice(0, cut + 1) : "";
      const length = cut >= 0 ? trimmed.slice(cut + 1) : trimmed;
      const m = /^(\d*\.?\d+)(vw|px)$/.exec(length);
      if (!m) return trimmed;
      const scaled = Math.ceil(Number(m[1]) * factor);
      return `${condition}${scaled}${m[2]}`;
    })
    .join(", ");
}

const HIGH_DENSITY = "(min-resolution: 2.5dppx)";

/**
 * Ask for at most a 2x file on 3x phones. A 3x file of a photo is more
 * than twice the download of a 2x one and no eye can tell them apart.
 * Each length gets a twin, two thirds its size, for very dense screens:
 * capDensity("(min-width: 1024px) 60vw, 100vw") gives
 *   "(min-resolution: 2.5dppx) and (min-width: 1024px) 40vw,
 *    (min-resolution: 2.5dppx) 66vw, (min-width: 1024px) 60vw, 100vw".
 * A browser that does not know the condition just uses the plain lengths.
 */
export function capDensity(sizes: string): string {
  const parts = sizes.split(",").map((part) => part.trim()).filter(Boolean);
  const dense: string[] = [];
  for (const part of parts) {
    const cut = part.lastIndexOf(" ");
    const condition = cut >= 0 ? part.slice(0, cut).trim() : "";
    const length = cut >= 0 ? part.slice(cut + 1) : part;
    const m = /^(\d*\.?\d+)(vw|px)$/.exec(length);
    if (!m) continue;
    const scaled = `${Math.floor((Number(m[1]) * 2) / 3)}${m[2]}`;
    dense.push(condition ? `${HIGH_DENSITY} and ${condition} ${scaled}` : `${HIGH_DENSITY} ${scaled}`);
  }
  return [...dense, ...parts].join(", ");
}

/** The `sizes` for a photo shown at a known width in CSS pixels (the viewer). */
export function sizesForWidth(cssPixels: number): string {
  const px = Math.max(1, Math.round(cssPixels));
  return capDensity(`${px}px`);
}
