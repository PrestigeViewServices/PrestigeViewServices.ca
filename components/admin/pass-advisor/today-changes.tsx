import { AlertTriangle } from "lucide-react";
import { count } from "@/components/admin/pass-advisor/today-shared";
import { fmtDayTime } from "@/lib/pass-advisor/time";
import type { PlanChange } from "@/lib/pass-advisor/types";

/**
 * Block 6: what changed since the plan before this one. A change that matters
 * is highlighted; anything else is one quiet line.
 */
export function TodayChanges({
  change,
  previousAt,
  tz,
}: {
  change: PlanChange;
  /** When the plan before this one was made, or null when this is the first. */
  previousAt: number | null;
  tz: string;
}) {
  if (change.material) {
    return (
      <section aria-label="What changed" className="rounded-xl border border-amber-400/40 bg-amber-400/[0.08] p-4">
        <h2 className="flex items-center gap-2 text-[14px] font-semibold text-amber-100">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" />
          What changed
          {previousAt != null && <span className="font-normal text-amber-200/80">since {fmtDayTime(previousAt, tz)}</span>}
        </h2>
        <ul className="mt-2 space-y-1.5 text-[14px] leading-snug text-amber-50">
          {change.lines.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      </section>
    );
  }
  return (
    <section aria-label="What changed" className="px-1 text-[12.5px] text-slate-500">
      <p>{previousAt != null ? `No material change since ${fmtDayTime(previousAt, tz)}.` : "This is the first plan, so there is nothing to compare it with yet."}</p>
      {previousAt != null && change.lines.length > 0 && (
        <details className="mt-1">
          <summary className="flex min-h-[44px] cursor-pointer items-center text-slate-400 hover:text-slate-200">
            {count(change.lines.length, "small change", "small changes")}
          </summary>
          <ul className="space-y-1 pb-1 text-slate-400">
            {change.lines.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
