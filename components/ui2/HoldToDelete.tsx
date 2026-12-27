"use client";

import * as React from "react";
import { Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { Button } from "./Button";
import { createHold, type Hold } from "./hold";
import { MS } from "./motion";

export type HoldToDeleteProps = {
  /** Called once, after a full hold or a confirmed dialog. */
  onDelete: () => void;
  /** The button's words. Default "Hold to delete". */
  label?: string;
  /** Dialog heading for keyboard and screen reader users. */
  confirmTitle?: string;
  confirmBody?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Hold time in ms. Default: the shared token (900). */
  holdMs?: number;
  disabled?: boolean;
  className?: string;
};

/**
 * Delete by pressing and holding. A ring fills while held; letting go early
 * cancels and nothing happens. Nobody deletes by a stray tap.
 *
 * A keyboard or a screen reader cannot "hold", so Enter, Space or an
 * assistive click opens a confirm dialog instead (the existing Radix dialog
 * in components/ui).
 */
export function HoldToDelete({
  onDelete,
  label = "Hold to delete",
  confirmTitle = "Delete this?",
  confirmBody = "This cannot be put back.",
  confirmLabel = "Delete",
  cancelLabel = "Keep it",
  holdMs = MS.holdToDelete,
  disabled = false,
  className,
}: HoldToDeleteProps) {
  const [holding, setHolding] = React.useState(false);
  const [confirming, setConfirming] = React.useState(false);
  const onDeleteRef = React.useRef(onDelete);
  React.useEffect(() => {
    onDeleteRef.current = onDelete;
  }, [onDelete]);
  const holdRef = React.useRef<Hold | null>(null);
  const buttonRef = React.useRef<HTMLButtonElement>(null);

  const hold = React.useCallback((): Hold => {
    if (!holdRef.current) {
      holdRef.current = createHold({
        holdMs,
        onComplete: () => {
          setHolding(false);
          onDeleteRef.current();
        },
      });
    }
    return holdRef.current;
  }, [holdMs]);

  // A new hold time means a new timer; a press never outlives the button.
  React.useEffect(() => {
    return () => {
      holdRef.current?.cancel();
      holdRef.current = null;
    };
  }, [holdMs]);

  const stop = () => {
    hold().cancel();
    setHolding(false);
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          hold().start();
          setHolding(true);
        }}
        onPointerUp={stop}
        onPointerLeave={stop}
        onPointerCancel={stop}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setConfirming(true);
          }
        }}
        onClick={(e) => {
          // detail 0: the click came from a keyboard or assistive technology, not a pointer.
          if (e.detail === 0) setConfirming(true);
        }}
        className={cn(
          "inline-flex min-h-12 select-none items-center gap-3 rounded-2xl border border-pvs-danger px-4 font-semibold text-pvs-danger-soft [-webkit-touch-callout:none] disabled:opacity-50",
          className
        )}
      >
        <span aria-hidden className="relative grid h-6 w-6 shrink-0 place-items-center">
          <svg viewBox="0 0 24 24" className="absolute inset-0 h-6 w-6 -rotate-90">
            <circle cx="12" cy="12" r="10.5" fill="none" strokeWidth="2" className="stroke-pvs-navy-600" />
            <circle
              cx="12"
              cy="12"
              r="10.5"
              fill="none"
              strokeWidth="2"
              strokeLinecap="round"
              pathLength={100}
              data-holding={holding}
              style={{ ["--pvs-dur-hold-to-delete" as string]: `${holdMs}ms` }}
              className="pvs-hold-ring stroke-pvs-danger"
            />
          </svg>
          <Trash2 className="h-3 w-3" />
        </span>
        {label}
      </button>

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent
          data-ui="v2"
          onCloseAutoFocus={(e) => {
            // Back to the button that opened it (it may be gone if the thing was deleted).
            e.preventDefault();
            if (buttonRef.current?.isConnected) buttonRef.current.focus();
          }}
          className="rounded-3xl border-pvs-navy-700 bg-pvs-navy-900 [&>button.absolute]:hidden"
        >
          <DialogHeader>
            <DialogTitle className="text-pvs-text-strong">{confirmTitle}</DialogTitle>
            <DialogDescription className="text-base text-pvs-text-muted">{confirmBody}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-3">
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              {cancelLabel}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                setConfirming(false);
                onDelete();
              }}
            >
              {confirmLabel}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
