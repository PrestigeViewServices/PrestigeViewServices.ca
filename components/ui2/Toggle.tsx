"use client";

import * as React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";
import { feedbackTransition } from "./motion";

export type ToggleProps = {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  /** Always needed. Shown beside the switch, or only read out with `hideLabel`. */
  label: string;
  hideLabel?: boolean;
  disabled?: boolean;
  id?: string;
  className?: string;
};

/**
 * An on/off switch (role="switch"). The whole row is the 48 px target; the
 * knob squashes a little while pressed. Space and Enter flip it.
 */
export function Toggle({ checked, onCheckedChange, label, hideLabel = false, disabled = false, id, className }: ToggleProps) {
  const reduce = useReducedMotion();
  const [pressed, setPressed] = React.useState(false);
  const release = () => setPressed(false);

  return (
    <button
      type="button"
      role="switch"
      id={id}
      aria-checked={checked}
      aria-label={hideLabel ? label : undefined}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      onPointerDown={() => setPressed(true)}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      className={cn(
        "inline-flex min-h-12 min-w-12 items-center gap-3 rounded-2xl text-left text-pvs-text-body disabled:opacity-50",
        className
      )}
    >
      <span
        aria-hidden
        className={cn(
          "relative h-7 w-12 shrink-0 rounded-full transition-colors duration-pvs-feedback ease-pvs-out",
          checked ? "bg-pvs-grass" : "bg-pvs-navy-600"
        )}
      >
        <motion.span
          className="absolute left-1 top-1 h-5 w-5 rounded-full bg-pvs-white"
          style={{ originX: checked ? 1 : 0 }}
          initial={false}
          animate={{ x: checked ? 20 : 0, scaleX: pressed && !reduce ? 1.25 : 1 }}
          transition={feedbackTransition(reduce)}
        />
      </span>
      {hideLabel ? null : <span>{label}</span>}
    </button>
  );
}
