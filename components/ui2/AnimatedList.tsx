"use client";

import * as React from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";
import { panelTransition } from "./motion";

export type AnimatedListProps<T> = {
  items: T[];
  /** A stable id for each item. Never the position in the list. */
  getKey: (item: T) => string;
  renderItem: (item: T, index: number) => React.ReactNode;
  /** "ul" (default) or "ol" when the order means something. */
  as?: "ul" | "ol";
  className?: string;
  itemClassName?: string;
};

/**
 * A list whose rows slide to their new place when the order changes, and
 * fade when added or removed. With reduced motion the rows simply jump.
 */
export function AnimatedList<T>({ items, getKey, renderItem, as = "ul", className, itemClassName }: AnimatedListProps<T>) {
  const reduce = useReducedMotion();
  const List = as;
  const transition = panelTransition(reduce);
  return (
    <List className={cn("flex min-w-0 flex-col gap-2", className)}>
      <AnimatePresence initial={false}>
        {items.map((item, index) => (
          <motion.li
            key={getKey(item)}
            layout={reduce ? false : "position"}
            initial={reduce ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0 }}
            transition={transition}
            className={itemClassName}
          >
            {renderItem(item, index)}
          </motion.li>
        ))}
      </AnimatePresence>
    </List>
  );
}
