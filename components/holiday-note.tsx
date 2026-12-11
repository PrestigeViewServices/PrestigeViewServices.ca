"use client";

import { useEffect, useState } from "react";
import { Snowflake } from "lucide-react";
import { holidayGreeting } from "@/lib/content/holiday";
import { cn } from "@/lib/utils";

/**
 * One short seasonal line for the footer, safe on statically built pages.
 *
 * A server-rendered date would freeze at build time on a static page, so the
 * date is checked in the browser instead: nothing renders on the server or on
 * the first client render (no hydration mismatch), then after mount the line
 * appears if today falls in the holiday window (December 1 through January 2,
 * Toronto time, whatever time zone the visitor is in). It says "Happy New
 * Year" on January 1 and 2 and disappears by itself on January 3.
 */
export function HolidayNote({ className }: { className?: string }) {
  const [line, setLine] = useState<string | null>(null);

  useEffect(() => {
    setLine(holidayGreeting()?.chip ?? null);
  }, []);

  if (!line) return null;

  return (
    <p
      className={cn(
        "inline-flex items-center gap-1.5 text-xs font-medium text-amber-100/80",
        className
      )}
    >
      <Snowflake className="h-3.5 w-3.5 shrink-0 text-sky-300" aria-hidden />
      {line}
    </p>
  );
}
