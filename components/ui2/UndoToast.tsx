"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Button } from "./Button";
import { panelTransition } from "./motion";
import type { UndoController } from "./useUndo";

export type UndoToastProps = {
  undo: UndoController;
  /** The button's word. Default "Undo". */
  undoLabel?: string;
};

/**
 * The toast for useUndo: what was done, an Undo button, and a bar that
 * empties over the undo window. Place it once, anywhere inside the new
 * design's layout. Screen readers hear the message when it appears.
 */
export function UndoToast({ undo, undoLabel = "Undo" }: UndoToastProps) {
  const reduce = useReducedMotion();
  const { pending, error } = undo;
  return (
    <div className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex justify-center" role="status" aria-live="polite">
      <AnimatePresence>
        {pending ? (
          <motion.div
            key={pending.id}
            initial={reduce ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: reduce ? 0 : 16 }}
            transition={panelTransition(reduce)}
            className="pointer-events-auto w-full max-w-md overflow-hidden rounded-2xl border border-pvs-navy-600 bg-pvs-navy-800"
          >
            <div className="flex items-center justify-between gap-3 py-2 pl-4 pr-2">
              <span className="min-w-0 text-pvs-text-strong">{pending.label}</span>
              <Button variant="secondary" onClick={undo.undo}>
                {undoLabel}
              </Button>
            </div>
            <div aria-hidden className="h-1 bg-pvs-navy-700">
              <div className="pvs-countdown h-full bg-pvs-sun" />
            </div>
          </motion.div>
        ) : error ? (
          <motion.div
            key="error"
            initial={reduce ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={panelTransition(reduce)}
            className="pointer-events-auto w-full max-w-md rounded-2xl border border-pvs-danger bg-pvs-navy-800 px-4 py-3 text-pvs-text-strong"
          >
            {error}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
