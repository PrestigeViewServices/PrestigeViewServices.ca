import * as React from "react";
import { Button as BaseButton, type ButtonProps as BaseButtonProps } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * The new design's button. It is the existing components/ui Button (so
 * `asChild`, the disabled state and the focus handling are the same code)
 * with the new colours, a 48 px minimum height and press feedback.
 */

const VARIANT = {
  /** The one main action on a screen. Sun yellow. */
  primary: "bg-pvs-sun text-pvs-navy-950 hover:bg-pvs-sun-soft",
  secondary: "border border-pvs-navy-600 bg-pvs-navy-800 text-pvs-text-strong hover:bg-pvs-navy-700",
  ghost: "bg-transparent text-pvs-text-body hover:bg-pvs-navy-800",
  danger: "bg-pvs-danger text-pvs-navy-950 hover:bg-pvs-danger-soft",
} as const;

const SIZE = {
  /** 48 px tall. */
  md: "h-12 px-5 text-base",
  /** 56 px tall, for the main action on a phone. */
  lg: "h-14 px-6 text-lg",
} as const;

export type ButtonProps = Omit<BaseButtonProps, "variant" | "size"> & {
  variant?: keyof typeof VARIANT;
  size?: keyof typeof SIZE;
  /** Full width of its container. */
  block?: boolean;
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = "primary", size = "md", block = false, className, ...props }, ref) => (
    <BaseButton
      ref={ref}
      variant="ghost"
      size="lg"
      className={cn(
        "pvs-press rounded-2xl focus-visible:ring-pvs-sky focus-visible:ring-offset-pvs-navy-950",
        VARIANT[variant],
        SIZE[size],
        block && "w-full",
        className
      )}
      {...props}
    />
  )
);
Button.displayName = "Button";
