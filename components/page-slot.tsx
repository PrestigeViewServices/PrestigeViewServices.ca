"use client";

/**
 * Sits between <main> and the page in app/layout.tsx. It looks like it does
 * nothing. Do not remove it.
 *
 * The page arrives in the browser as "still waiting" until the code of
 * app/error.tsx has loaded. When that small file lost the race, React paused
 * with <main> already matched to the HTML, started <main> again, looked for it
 * inside itself and gave up on the whole page (error 418): it threw away the
 * HTML the visitor was already reading and drew the page again. About 1 load
 * in 15 under stress. A component may pause here safely; a plain tag may not.
 *
 * scripts/check-hydration.mjs repeats the race. tests/hydration.test.ts keeps
 * this component in place.
 */
export function PageSlot({ children }: { children: React.ReactNode }) {
  return children;
}
