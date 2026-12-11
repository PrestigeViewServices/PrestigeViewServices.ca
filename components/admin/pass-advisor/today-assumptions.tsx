import Link from "next/link";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { Panel } from "@/components/admin/page-header";
import { tapBtn } from "@/components/admin/pass-advisor/today-shared";
import { SCOUT_PATH } from "@/lib/pass-advisor/brand";

/**
 * Block 16: every stand-in value the plan had to use because a setting is
 * still blank or unconfirmed, as a checklist to work through in Settings and
 * Routes. Problems with the saved settings are listed first.
 */
export function TodayAssumptions({ assumptions, configProblems }: { assumptions: string[]; configProblems: string[] }) {
  const n = assumptions.length;
  if (n === 0 && configProblems.length === 0) {
    return (
      <section aria-label="Setup" className="flex items-center gap-2 px-1 text-[12.5px] text-slate-500">
        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
        Setup is finished: this plan uses no stand-in values.
      </section>
    );
  }
  return (
    <Panel
      title={n > 0 ? `Setup is not finished: ${n} ${n === 1 ? "value is a stand-in" : "values are stand-ins"}` : "Settings need a look"}
      subtitle={n > 0 ? "The plan works, but these numbers are placeholders until you fill in your own." : undefined}
    >
      {configProblems.length > 0 && (
        <ul className="mb-3 space-y-1.5 rounded-md border border-rose-400/30 bg-rose-400/10 px-3 py-2 text-[13px] leading-snug text-rose-100">
          {configProblems.map((p, i) => (
            <li key={i}>{p}</li>
          ))}
        </ul>
      )}
      {n > 0 && (
        <ul className="space-y-2">
          {assumptions.map((a, i) => (
            <li key={i} className="flex items-start gap-2.5 text-[13.5px] leading-snug text-slate-200">
              <span aria-hidden className="mt-0.5 h-4 w-4 shrink-0 rounded-[4px] border border-amber-400/50 bg-amber-400/10" />
              {a}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <Link href={`${SCOUT_PATH}/settings`} className={tapBtn.secondary}>
          Open Settings
          <ArrowRight className="h-4 w-4" />
        </Link>
        <Link href={`${SCOUT_PATH}/routes`} className={tapBtn.secondary}>
          Open Routes
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </Panel>
  );
}
