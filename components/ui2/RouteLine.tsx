import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export type RouteStop = {
  id: string;
  label: string;
  /** A second, quieter line. */
  detail?: string;
};

export type RouteLineProps = {
  stops: RouteStop[];
  /** Index of the stop being worked on now. Stops before it are done. Use stops.length when all are done. */
  current: number;
  /** What the route is, read out by screen readers. */
  label: string;
  className?: string;
};

/**
 * Stops joined by a line, top to bottom. The line fills in green up to the
 * current stop. A plain ordered list underneath, so it reads in order.
 */
export function RouteLine({ stops, current, label, className }: RouteLineProps) {
  return (
    <ol aria-label={label} className={cn("flex flex-col", className)}>
      {stops.map((stop, i) => {
        const done = i < current;
        const now = i === current;
        const last = i === stops.length - 1;
        return (
          <li key={stop.id} aria-current={now ? "step" : undefined} className="relative flex min-h-12 gap-4 pb-4 last:pb-0">
            {!last ? (
              <span aria-hidden className="absolute left-[11px] top-6 h-full w-0.5 bg-pvs-navy-700">
                <span
                  className={cn(
                    "block h-full w-full origin-top bg-pvs-grass transition-transform duration-pvs-panel ease-pvs-out",
                    done ? "scale-y-100" : "scale-y-0"
                  )}
                />
              </span>
            ) : null}
            <span
              aria-hidden
              className={cn(
                "relative z-10 mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 transition-colors duration-pvs-panel",
                done && "border-pvs-grass bg-pvs-grass text-pvs-navy-950",
                now && "border-pvs-sun bg-pvs-navy-950",
                !done && !now && "border-pvs-navy-600 bg-pvs-navy-950"
              )}
            >
              {done ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : null}
              {now ? <span className="h-2 w-2 rounded-full bg-pvs-sun" /> : null}
            </span>
            <span className="min-w-0">
              <span className={cn("block font-semibold", done || now ? "text-pvs-text-strong" : "text-pvs-text-muted")}>
                {stop.label}
                <span className="sr-only">{done ? " (done)" : now ? " (now)" : " (to come)"}</span>
              </span>
              {stop.detail ? <span className="block text-sm text-pvs-text-muted">{stop.detail}</span> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
