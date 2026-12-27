"use client";

import * as React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Tabs as TabsRoot, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { panelTransition } from "./motion";

export type TabItem = {
  id: string;
  label: string;
  /** The panel shown when this tab is chosen. */
  content: React.ReactNode;
};

export type TabsProps = {
  items: TabItem[];
  /** What the tabs choose between, read out by screen readers. */
  label: string;
  /** Controlled: the chosen tab id. Leave out to let the tabs keep their own state. */
  value?: string;
  defaultValue?: string;
  onValueChange?: (id: string) => void;
  className?: string;
};

/**
 * Tabs with a marker that slides to the chosen tab. Built on the existing
 * Radix tabs (components/ui/tabs), so arrow keys, Home and End work.
 */
export function Tabs({ items, label, value, defaultValue, onValueChange, className }: TabsProps) {
  const reduce = useReducedMotion();
  const markerId = React.useId();
  const [own, setOwn] = React.useState(defaultValue ?? items[0]?.id ?? "");
  const active = value ?? own;

  const change = (id: string) => {
    if (value === undefined) setOwn(id);
    onValueChange?.(id);
  };

  return (
    <TabsRoot value={active} onValueChange={change} className={cn("min-w-0", className)}>
      <TabsList
        aria-label={label}
        className="h-auto max-w-full justify-start gap-1 overflow-x-auto rounded-2xl border-pvs-navy-700 bg-pvs-navy-900 p-1 text-pvs-text-muted"
      >
        {items.map((item) => {
          const on = item.id === active;
          return (
            <TabsTrigger
              key={item.id}
              value={item.id}
              className="relative h-12 min-w-12 shrink-0 rounded-xl px-4 text-sm transition-colors duration-pvs-feedback hover:text-pvs-text-strong focus-visible:ring-pvs-sky data-[state=active]:bg-transparent data-[state=active]:bg-none data-[state=active]:text-pvs-navy-950 data-[state=active]:shadow-none"
            >
              {on ? (
                <motion.span
                  layoutId={markerId}
                  aria-hidden
                  className="absolute inset-0 rounded-xl bg-pvs-sun"
                  transition={panelTransition(reduce)}
                />
              ) : null}
              <span className="relative z-10">{item.label}</span>
            </TabsTrigger>
          );
        })}
      </TabsList>
      {items.map((item) => (
        <TabsContent key={item.id} value={item.id} className="mt-4 rounded-2xl focus-visible:ring-pvs-sky">
          {item.content}
        </TabsContent>
      ))}
    </TabsRoot>
  );
}
