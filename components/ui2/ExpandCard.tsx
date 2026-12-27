"use client";

import * as React from "react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { cn } from "@/lib/utils";

export type ExpandCardProps = {
  title: React.ReactNode;
  /** A short line shown under the title, open or closed. */
  summary?: React.ReactNode;
  defaultOpen?: boolean;
  /** Controlled open state. Leave out to let the card keep its own. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  children: React.ReactNode;
};

const ITEM = "content";

/**
 * A card that opens to show more. Built on the existing Radix accordion
 * (components/ui/accordion): a real button, Enter and Space work, and screen
 * readers hear whether it is open.
 */
export function ExpandCard({ title, summary, defaultOpen = false, open, onOpenChange, className, children }: ExpandCardProps) {
  const [own, setOwn] = React.useState(defaultOpen);
  const isOpen = open ?? own;

  return (
    <Accordion
      type="single"
      collapsible
      value={isOpen ? ITEM : ""}
      onValueChange={(v) => {
        const next = v === ITEM;
        if (open === undefined) setOwn(next);
        onOpenChange?.(next);
      }}
      className={cn("pvs-card min-w-0", className)}
    >
      <AccordionItem value={ITEM} className="border-b-0">
        <AccordionTrigger className="min-h-12 gap-4 rounded-2xl px-5 py-3 text-pvs-text-strong hover:text-pvs-text-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pvs-sky">
          <span className="min-w-0">
            <span className="block font-semibold">{title}</span>
            {summary ? <span className="block text-sm font-normal text-pvs-text-muted">{summary}</span> : null}
          </span>
        </AccordionTrigger>
        <AccordionContent className="px-5 pb-5 text-base text-pvs-text-body">{children}</AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}
