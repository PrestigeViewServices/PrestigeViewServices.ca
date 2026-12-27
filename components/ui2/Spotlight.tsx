"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export type SpotlightProps = React.HTMLAttributes<HTMLDivElement>;

/**
 * A soft light that follows the mouse across whatever it wraps.
 * Mouse only: the light is switched on in CSS under
 * `(hover: hover) and (pointer: fine)`, and touch and pen moves are ignored
 * here, so a phone never shows it. Purely decorative, nothing depends on it.
 * Give the wrapper the same corner radius as its content.
 */
export const Spotlight = React.forwardRef<HTMLDivElement, SpotlightProps>(
  ({ className, onPointerMove, ...props }, ref) => (
    <div
      ref={ref}
      className={cn("pvs-spotlight", className)}
      onPointerMove={(e) => {
        onPointerMove?.(e);
        if (e.pointerType !== "mouse") return;
        const box = e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.setProperty("--pvs-spot-x", `${e.clientX - box.left}px`);
        e.currentTarget.style.setProperty("--pvs-spot-y", `${e.clientY - box.top}px`);
      }}
      {...props}
    />
  )
);
Spotlight.displayName = "Spotlight";
