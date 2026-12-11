import { Clock } from "lucide-react";
import { CopyButton } from "@/components/admin/copy-button";
import { Badge, Panel } from "@/components/admin/page-header";
import { TIER_LABEL, when } from "@/components/admin/pass-advisor/today-shared";
import { SCOUT_NAME } from "@/lib/pass-advisor/brand";
import type { PlanWords } from "@/lib/pass-advisor/server/records";
import { TIERS, TOWNS } from "@/lib/pass-advisor/types";
import type { Config } from "@/lib/pass-advisor/types";

/**
 * Block 15: customer message drafts, per town and tier, each with a copy
 * button. Scout only writes them: a person copies and sends.
 */
export function TodayDrafts({ words, config, now }: { words: PlanWords; config: Config; now: number }) {
  const tz = config.timezone;
  const drafts = [...words.customer].sort(
    (a, b) => TOWNS.indexOf(a.town) - TOWNS.indexOf(b.town) || TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier)
  );
  return (
    <Panel title="Customer message drafts" subtitle={`${SCOUT_NAME} never sends these. Copy one, check it, and send it yourself.`}>
      {drafts.length === 0 ? (
        <p className="text-[13px] text-slate-500">No customer messages to send for this plan.</p>
      ) : (
        <ul className="space-y-3">
          {drafts.map((d) => (
            <li key={`${d.town}:${d.tier}`} className="rounded-md border border-white/[0.07] bg-white/[0.02] p-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <h3 className="text-[14px] font-semibold text-white">{config.towns[d.town].name}</h3>
                <Badge>{TIER_LABEL[d.tier]}</Badge>
              </div>
              {d.holdUntil != null && d.holdUntil > now && (
                <p className="mt-2 flex items-start gap-1.5 rounded-sm border border-amber-400/30 bg-amber-400/10 px-2.5 py-1.5 text-[13px] font-medium leading-snug text-amber-100">
                  <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  Quiet hours: do not send before {when(d.holdUntil, now, tz)}
                </p>
              )}
              <p className="mt-2 whitespace-pre-wrap text-[13.5px] leading-relaxed text-slate-200">{d.text}</p>
              <div className="mt-3">
                <CopyButton text={d.text} label="Copy message" variant="outline" size="md" />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
