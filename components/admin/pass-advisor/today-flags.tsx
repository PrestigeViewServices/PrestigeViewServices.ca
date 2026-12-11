import { Badge, Panel } from "@/components/admin/page-header";
import { FLAG_TONE, FLAG_WORD, count } from "@/components/admin/pass-advisor/today-shared";
import { TOWNS } from "@/lib/pass-advisor/types";
import type { Config, Flag, Plan } from "@/lib/pass-advisor/types";
import { cn } from "@/lib/utils";

const ORDER: Record<Flag["level"], number> = { critical: 0, warn: 1, info: 2 };

const ROW: Record<Flag["level"], string> = {
  critical: "border-rose-400/30 bg-rose-500/[0.06]",
  warn: "border-amber-400/25 bg-amber-400/[0.05]",
  info: "border-white/[0.07] bg-white/[0.02]",
};

/**
 * Block 7: the risks, critical first. Each one says what to know and, under
 * it, why, with the numbers.
 */
export function TodayFlags({ plan, config }: { plan: Plan; config: Config }) {
  // A flag about the whole plan can sit on both towns: show it once.
  const seen = new Set<string>();
  const flags: Flag[] = [];
  for (const town of TOWNS) {
    for (const flag of plan.towns[town].flags) {
      const key = `${flag.code}|${flag.text}`;
      if (seen.has(key)) continue;
      seen.add(key);
      flags.push(flag);
    }
  }
  flags.sort((a, b) => ORDER[a.level] - ORDER[b.level]);
  const critical = flags.filter((f) => f.level === "critical").length;

  return (
    <Panel
      title="Risks"
      subtitle={flags.length === 0 ? undefined : critical > 0 ? `${count(critical, "critical", "critical")}, ${flags.length} in all` : `${flags.length} in all`}
    >
      {flags.length === 0 ? (
        <p className="text-[13px] text-slate-400">Nothing flagged on this plan.</p>
      ) : (
        <ul className="space-y-2">
          {flags.map((flag, i) => (
            <li key={i} className={cn("rounded-lg border p-3", ROW[flag.level])}>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge cls={FLAG_TONE[flag.level]}>{FLAG_WORD[flag.level]}</Badge>
                {flag.town && <Badge>{config.towns[flag.town].name}</Badge>}
              </div>
              <p className="mt-1.5 text-[14px] font-medium leading-snug text-slate-100">{flag.text}</p>
              {flag.why && <p className="mt-1 text-[12.5px] leading-snug text-slate-400">{flag.why}</p>}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
