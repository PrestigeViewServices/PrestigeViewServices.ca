/**
 * View transitions with a fallback. No React here.
 *
 * `document.startViewTransition` cross-fades the page between two states.
 * Not every browser has it, and people who asked for less motion should not
 * get it, so the update simply runs straight away in both of those cases.
 */

type ViewTransitionLike = { finished: Promise<unknown> };
type DocumentWithViewTransition = Document & {
  startViewTransition?: (update: () => void | Promise<void>) => ViewTransitionLike;
};

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function supportsViewTransitions(): boolean {
  return (
    typeof document !== "undefined" &&
    typeof (document as DocumentWithViewTransition).startViewTransition === "function"
  );
}

/**
 * Runs `update` (the change to the page) inside a view transition when the
 * browser can and the person has not asked for reduced motion; otherwise
 * just runs it. Resolves when the change is on screen. Never rejects because
 * a transition was skipped or interrupted: the update itself still ran.
 *
 * With React state, wrap the change in flushSync so the page has really
 * changed when `update` returns:
 *   startViewTransition(() => flushSync(() => setOpen(true)))
 */
export async function startViewTransition(update: () => void | Promise<void>): Promise<void> {
  if (!supportsViewTransitions() || prefersReducedMotion()) {
    await update();
    return;
  }
  let ran = false;
  const once = async () => {
    ran = true;
    await update();
  };
  try {
    const transition = (document as DocumentWithViewTransition).startViewTransition!(once);
    await transition.finished.catch(() => undefined);
  } catch {
    // The browser refused to start one (a hidden tab, for example).
  }
  if (!ran) await update();
}
