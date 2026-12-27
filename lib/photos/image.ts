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
