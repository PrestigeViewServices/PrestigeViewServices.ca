import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Layout primitives for the new design. Plain markup, no client code.
 * Spacing comes only from the 4 px scale (the `gap` prop takes a step of it).
 */

/** A step of the 4 px scale: 4 is 16px. */
export type Space = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 8 | 10 | 12 | 16;

const GAP: Record<Space, string> = {
  0: "gap-0",
  1: "gap-1",
  2: "gap-2",
  3: "gap-3",
  4: "gap-4",
  5: "gap-5",
  6: "gap-6",
  8: "gap-8",
  10: "gap-10",
  12: "gap-12",
  16: "gap-16",
};

const ALIGN = {
  start: "items-start",
  center: "items-center",
  end: "items-end",
  stretch: "items-stretch",
  baseline: "items-baseline",
} as const;

const JUSTIFY = {
  start: "justify-start",
  center: "justify-center",
  end: "justify-end",
  between: "justify-between",
} as const;

type BoxProps = React.HTMLAttributes<HTMLElement> & {
  /** The tag to render. Default div. */
  as?: React.ElementType;
};

export type StackProps = BoxProps & {
  gap?: Space;
  align?: keyof typeof ALIGN;
};

/** Children one under the other. */
export function Stack({ as: Tag = "div", gap = 4, align = "stretch", className, ...props }: StackProps) {
  return <Tag className={cn("flex min-w-0 flex-col", GAP[gap], ALIGN[align], className)} {...props} />;
}

export type RowProps = BoxProps & {
  gap?: Space;
  align?: keyof typeof ALIGN;
  justify?: keyof typeof JUSTIFY;
  /** Wraps onto a second line on a narrow screen. Default true, so a row never pushes the page sideways. */
  wrap?: boolean;
};

/** Children side by side. */
export function Row({
  as: Tag = "div",
  gap = 3,
  align = "center",
  justify = "start",
  wrap = true,
  className,
  ...props
}: RowProps) {
  return (
    <Tag
      className={cn("flex min-w-0 flex-row", wrap && "flex-wrap", GAP[gap], ALIGN[align], JUSTIFY[justify], className)}
      {...props}
    />
  );
}

export type SectionProps = Omit<BoxProps, "title"> & {
  /** Section heading (an h2). Leave out for a section with its own heading inside. */
  title?: React.ReactNode;
  /** A line under the heading. */
  intro?: React.ReactNode;
  /** Narrower text column for reading pages. */
  narrow?: boolean;
};

/** A band of the page: centred, with side padding that fits every screen. */
export function Section({ as: Tag = "section", title, intro, narrow, className, children, ...props }: SectionProps) {
  const headingId = React.useId();
  return (
    <Tag
      aria-labelledby={title ? headingId : undefined}
      className={cn(
        "mx-auto w-full px-4 py-12 sm:px-6 sm:py-16 lg:px-8",
        narrow ? "max-w-3xl" : "max-w-[1200px]",
        className
      )}
      {...props}
    >
      {title ? (
        <div className="mb-8">
          <h2 id={headingId} className="text-2xl font-bold text-pvs-text-strong sm:text-[32px] sm:leading-tight">
            {title}
          </h2>
          {intro ? <p className="mt-2 max-w-2xl text-pvs-text-muted">{intro}</p> : null}
        </div>
      ) : null}
      {children}
    </Tag>
  );
}

export type CardProps = BoxProps & {
  /** Inner padding as a step of the 4 px scale. Default 5 (20px). */
  padding?: 0 | 4 | 5 | 6;
};

const PAD = { 0: "p-0", 4: "p-4", 5: "p-5", 6: "p-6" } as const;

/**
 * A solid navy-900 surface with a 1 px navy-700 border.
 * Never put a Card inside a Card: the inner one loses its surface and shows
 * as plain content (styles/pvs-v2.css), so a nested card can never ship.
 */
export function Card({ as: Tag = "div", padding = 5, className, ...props }: CardProps) {
  return <Tag className={cn("pvs-card min-w-0", PAD[padding], className)} {...props} />;
}
