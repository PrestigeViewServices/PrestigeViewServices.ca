"use client";

import * as React from "react";
import { MS } from "./motion";
import { createUndoQueue, type UndoAction, type UndoEntry, type UndoQueue } from "./undo";

export type UndoController = {
  /** The action waiting to become permanent, or null. */
  pending: UndoEntry | null;
  /** Does the change on screen now, and makes it permanent after the undo window. */
  run: (action: UndoAction) => void;
  /** Takes the waiting action back. */
  undo: () => void;
  /** Makes the waiting action permanent right away. */
  flush: () => void;
  /** Set when the last commit failed (the change was put back). */
  error: string | null;
};

/**
 * "Done, with a few seconds to take it back."
 *
 *   const undo = useUndo();
 *   undo.run({ label: "Photo removed", apply: hide, commit: deleteOnServer, revert: show });
 *   <UndoToast undo={undo} />
 *
 * The window is the shared token (6 s). A waiting action is made permanent
 * when the page is left, so nothing is lost by closing the tab.
 */
export function useUndo(options?: { windowMs?: number }): UndoController {
  const windowMs = options?.windowMs ?? MS.undoWindow;
  const [pending, setPending] = React.useState<UndoEntry | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const queueRef = React.useRef<UndoQueue | null>(null);

  const queue = React.useCallback((): UndoQueue => {
    if (!queueRef.current) {
      queueRef.current = createUndoQueue({
        windowMs,
        onChange: setPending,
        onError: (_e, entry) => setError(`${entry.label}: that did not save, so it was put back.`),
      });
    }
    return queueRef.current;
  }, [windowMs]);

  React.useEffect(() => {
    const flush = () => queueRef.current?.flush();
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);

  return React.useMemo(
    () => ({
      pending,
      error,
      run: (action: UndoAction) => {
        setError(null);
        queue().run(action);
      },
      undo: () => {
        queue().undo();
      },
      flush: () => queue().flush(),
    }),
    [pending, error, queue]
  );
}
