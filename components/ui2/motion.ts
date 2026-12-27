/**
 * Timings and curves for the interaction kit, read from the shared tokens so
 * the website and the My PVS app move the same way. Pure: no React, no DOM.
 */
import tokens from "../../tokens/pvs-tokens.json";

function ms(value: string): number {
  const n = Number.parseFloat(value);
  if (!Number.isFinite(n)) throw new Error(`Not a time token: ${value}`);
  return n;
}

/** "cubic-bezier(0.2, 0, 0, 1)" as the four numbers Framer Motion takes. */
function bezier(value: string): [number, number, number, number] {
  const parts = (value.match(/-?\d*\.?\d+/g) ?? []).map(Number);
  if (parts.length !== 4) throw new Error(`Not a cubic-bezier token: ${value}`);
  return [parts[0], parts[1], parts[2], parts[3]];
}

/** Milliseconds. */
export const MS = {
  feedback: ms(tokens.motion.feedback),
  feedbackMax: ms(tokens.motion.feedbackMax),
  panel: ms(tokens.motion.panel),
  panelMax: ms(tokens.motion.panelMax),
  undoWindow: ms(tokens.motion.undoWindow),
  holdToDelete: ms(tokens.motion.holdToDelete),
} as const;

export const EASE = {
  out: bezier(tokens.motion.easeOut),
  inOut: bezier(tokens.motion.easeInOut),
} as const;

/** Framer Motion transitions (seconds). Pass `reduce` from useReducedMotion(). */
export function feedbackTransition(reduce: boolean | null) {
  return reduce ? { duration: 0 } : { duration: MS.feedback / 1000, ease: EASE.out };
}

export function panelTransition(reduce: boolean | null) {
  return reduce ? { duration: 0 } : { duration: MS.panel / 1000, ease: EASE.out };
}
