"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { AnimatePresence, motion, useDragControls, useReducedMotion } from "framer-motion";
import { X } from "lucide-react";
import { SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { panelTransition } from "./motion";

export type SheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Always needed: it names the panel for screen readers. */
  title: string;
  description?: string;
  /** Word on the close button, read out by screen readers. Default "Close". */
  closeLabel?: string;
  className?: string;
  children: React.ReactNode;
};

/** Dragged this far down, or flicked this fast, the sheet closes. */
const CLOSE_DISTANCE = 96;
const CLOSE_VELOCITY = 600;

/**
 * A panel that rises from the bottom of the screen. Drag the handle down to
 * close it; Escape, the close button and a tap outside close it too.
 * It is the Radix dialog the site already uses (focus is kept inside and
 * goes back to the opener), with dragging added.
 */
export function Sheet({ open, onOpenChange, title, description, closeLabel = "Close", className, children }: SheetProps) {
  const reduce = useReducedMotion();
  const controls = useDragControls();
  const transition = panelTransition(reduce);

  // Remember what had focus when the sheet opened (the button that opened
  // it), to hand focus back on close. A layout effect runs before Radix moves
  // focus into the sheet.
  const openerRef = React.useRef<HTMLElement | null>(null);
  React.useLayoutEffect(() => {
    if (open && document.activeElement instanceof HTMLElement) openerRef.current = document.activeElement;
  }, [open]);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open ? (
          <DialogPrimitive.Portal forceMount>
            <DialogPrimitive.Overlay asChild forceMount>
              <motion.div
                className="fixed inset-0 z-50 bg-black/70"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={transition}
              />
            </DialogPrimitive.Overlay>
            <DialogPrimitive.Content
              asChild
              forceMount
              // No description is a valid choice; saying so keeps Radix quiet.
              {...(description ? {} : { "aria-describedby": undefined })}
              onCloseAutoFocus={(e) => {
                e.preventDefault();
                if (openerRef.current?.isConnected) openerRef.current.focus();
              }}
            >
              <motion.div
                data-ui="v2"
                className={cn(
                  "fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[85dvh] w-full max-w-xl flex-col rounded-t-3xl border border-b-0 border-pvs-navy-700 bg-pvs-navy-900 focus:outline-none",
                  className
                )}
                initial={reduce ? { opacity: 0 } : { y: "100%" }}
                animate={reduce ? { opacity: 1 } : { y: 0 }}
                exit={reduce ? { opacity: 0 } : { y: "100%" }}
                transition={transition}
                drag={reduce ? false : "y"}
                dragControls={controls}
                dragListener={false}
                dragConstraints={{ top: 0, bottom: 0 }}
                dragElastic={{ top: 0, bottom: 0.7 }}
                onDragEnd={(_e, info) => {
                  if (info.offset.y > CLOSE_DISTANCE || info.velocity.y > CLOSE_VELOCITY) onOpenChange(false);
                }}
              >
                {/* The handle is the only part that drags, so the content can still scroll. */}
                <div
                  aria-hidden
                  onPointerDown={(e) => controls.start(e)}
                  className="grid h-8 shrink-0 cursor-grab touch-none place-items-center active:cursor-grabbing"
                >
                  <span className="h-1 w-10 rounded-full bg-pvs-navy-600" />
                </div>
                <div className="flex items-start justify-between gap-3 pl-5 pr-2">
                  <div className="min-w-0 pt-2">
                    <SheetTitle className="text-xl font-bold text-pvs-text-strong">{title}</SheetTitle>
                    {description ? (
                      <SheetDescription className="mt-1 text-base text-pvs-text-muted">{description}</SheetDescription>
                    ) : null}
                  </div>
                  <DialogPrimitive.Close
                    aria-label={closeLabel}
                    className="pvs-press grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-pvs-text-muted hover:bg-pvs-navy-800 hover:text-pvs-text-strong"
                  >
                    <X aria-hidden className="h-5 w-5" />
                  </DialogPrimitive.Close>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6 pt-4">{children}</div>
              </motion.div>
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        ) : null}
      </AnimatePresence>
    </DialogPrimitive.Root>
  );
}
