import { Panel } from "@/components/admin/page-header";
import { SCOUT_NAME } from "@/lib/pass-advisor/brand";
import type { PlanWords } from "@/lib/pass-advisor/server/records";

/**
 * Block 5: the plan in plain words. The label says who wrote them: the
 * rules, or the AI working only from the plan's numbers.
 */
export function TodayScoutSays({ words }: { words: PlanWords }) {
  const paragraphs = words.explanation
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  return (
    <Panel
      title={`${SCOUT_NAME} says`}
      subtitle={words.source === "ai" ? "Written by AI from the plan's numbers" : "Written by the rules"}
    >
      {paragraphs.length === 0 ? (
        <p className="text-[13px] text-slate-500">No explanation was written for this plan.</p>
      ) : (
        <div className="space-y-2 text-[14.5px] leading-relaxed text-slate-200">
          {paragraphs.map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </div>
      )}
    </Panel>
  );
}
