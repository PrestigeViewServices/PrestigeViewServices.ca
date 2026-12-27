/**
 * Class names shared by the photo components.
 *
 * Colours come from the new design's CSS variables (styles/pvs-tokens.css),
 * each with its hex value as a fallback so a component still looks right
 * where the variables are not loaded.
 */

export const FOCUS =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--pvs-sky,#38B6FF)]";

/** 120 ms colour feedback; nothing moves, so it is safe with reduced motion. */
export const FEEDBACK = "transition-colors duration-[120ms] [transition-timing-function:cubic-bezier(0.2,0,0,1)]";

export const TEXT_STRONG = "text-[color:var(--pvs-text-strong,#FFFFFF)]";
export const TEXT_BODY = "text-[color:var(--pvs-text-body,#E6EDF7)]";
export const TEXT_MUTED = "text-[color:var(--pvs-text-muted,#A9B6CB)]";

export const SURFACE = "bg-[var(--pvs-navy-900,#0D1424)]";
export const SURFACE_RAISED = "bg-[var(--pvs-navy-800,#121B2F)]";
export const BORDER = "border-[color:var(--pvs-navy-700,#1E2A44)]";

/** A quiet 48 px button: the secondary look of the kit's Button. */
export const BUTTON_QUIET = [
  "inline-flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-2xl border px-4 text-base font-semibold",
  "border-[color:var(--pvs-navy-600,#33456B)]",
  SURFACE_RAISED,
  TEXT_STRONG,
  "hover:bg-[var(--pvs-navy-700,#1E2A44)]",
  "disabled:cursor-not-allowed disabled:opacity-40",
  FEEDBACK,
  FOCUS,
].join(" ");

/** A small word on a photo's legend: "Before", "After". */
export const CHIP = [
  "inline-flex items-center gap-1 rounded-full border px-3 py-1 text-sm font-semibold",
  BORDER,
  SURFACE_RAISED,
  TEXT_BODY,
].join(" ");
