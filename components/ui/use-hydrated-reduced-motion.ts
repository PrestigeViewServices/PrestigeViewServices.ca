"use client";

import { useSyncExternalStore } from "react";
import { useReducedMotion } from "framer-motion";

const never = () => () => {};

/**
 * "Reduce motion", safe to use for choosing WHAT to render.
 *
 * The server cannot know the visitor's setting, so it always renders the page
 * for motion. Framer's own hook already knows it on the browser's first
 * render, and a component that then leaves something out no longer matches the
 * server's page: React reports error 418 and draws the whole page again.
 * This answers false while the page is being taken over, and the real setting
 * straight after.
 */
export function useHydratedReducedMotion(): boolean {
  const reduced = useReducedMotion();
  const hydrated = useSyncExternalStore(never, () => true, () => false);
  return hydrated && Boolean(reduced);
}
