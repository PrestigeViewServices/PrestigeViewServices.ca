import { Badge } from "@/components/admin/page-header";
import { HOUR, fmtDay, fmtDayTime, fmtTime, localYmd } from "@/lib/pass-advisor/time";
import type { Flag, Level, Status, Tier, TownPlan } from "@/lib/pass-advisor/types";

/**
 * Small shared pieces for the Scout "Today" screen: colours, big tap targets
 * and the few wordings every block uses. No client code in here, so server
 * components can use all of it. Nothing in this file works out a plan number:
 * it only decides how a stored number is shown.
 */

/** Badge colours, the same tones the rest of the admin uses. */
export const tone = {
  red: "border-rose-400/30 bg-rose-400/10 text-rose-200",
  amber: "border-amber-400/30 bg-amber-400/10 text-amber-200",
  green: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200",
  slate: "border-white/10 bg-white/[0.04] text-slate-300",
  sky: "border-sky-400/30 bg-sky-400/10 text-sky-200",
} as const;

/** Buttons a cold thumb can hit: at least 44 px high. Same colours as the admin's header buttons. */
export const tapBtn = {
  primary:
    "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-sm bg-primary px-4 text-[14px] font-semibold text-white transition-colors hover:bg-blue-500",
  secondary:
    "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-sm border border-white/[0.09] bg-white/[0.02] px-4 text-[14px] font-medium text-slate-200 transition-colors hover:bg-white/[0.06] hover:text-white",
  danger:
    "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-sm border border-rose-500/30 bg-rose-500/10 px-4 text-[14px] font-medium text-rose-200 transition-colors hover:bg-rose-500/20",
} as const;

/** The status the way it is said out loud. */
export const STATUS_WORD: Record<Status, string> = { GO: "GO", STANDBY: "STANDBY", STAND_DOWN: "STAND DOWN" };

/** GO is red (act now), STANDBY amber (get ready), STAND DOWN calm. */
export const STATUS_TEXT: Record<Status, string> = {
  GO: "text-rose-300",
  STANDBY: "text-amber-300",
  STAND_DOWN: "text-emerald-300",
};

export const STATUS_CARD: Record<Status, string> = {
  GO: "border-rose-400/40 bg-rose-500/[0.08]",
  STANDBY: "border-amber-400/40 bg-amber-400/[0.07]",
  STAND_DOWN: "border-white/[0.07] bg-[#0E1322]",
};

export const STATUS_TONE: Record<Status, string> = { GO: tone.red, STANDBY: tone.amber, STAND_DOWN: tone.slate };

export const TIER_LABEL: Record<Tier, string> = { platinum: "Platinum", gold: "Gold", silver: "Silver", bronze: "Bronze" };

export const LEVEL_WORD: Record<Level, string> = { high: "High", medium: "Medium", low: "Low" };

export const LEVEL_TONE: Record<Level, string> = { high: tone.green, medium: tone.amber, low: tone.red };

export const FLAG_WORD: Record<Flag["level"], string> = { critical: "Critical", warn: "Warning", info: "Note" };

export const FLAG_TONE: Record<Flag["level"], string> = { critical: tone.red, warn: tone.amber, info: tone.slate };

/** Service tiers as small chips. Kept neutral so red and amber stay reserved for the call and the risks. */
export function TierChips({ tiers }: { tiers: Tier[] }) {
  if (tiers.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {tiers.map((t) => (
        <Badge key={t}>{TIER_LABEL[t]}</Badge>
      ))}
    </span>
  );
}

/** A number to one decimal at most: 6.5, 9, 0. */
export function num(n: number): string {
  const v = Math.round(n * 10) / 10;
  return v === 0 ? "0" : String(v);
}

/** "6.5 cm". */
export function cmText(n: number): string {
  return `${num(n)} cm`;
}

/** "1 pass", "2 passes". */
export function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** The time alone when it is today, the day and the time when it is not. */
export function when(t: number, now: number, tz: string): string {
  return localYmd(t, tz) === localYmd(now, tz) ? fmtTime(t, tz) : fmtDayTime(t, tz);
}

/** The phase in words: "Snow falling now", "Starts in about 6 hours", "On watch", "All clear". */
export function phaseWords(tp: TownPlan, now: number, tz: string): string {
  if (tp.phase === "happening") return "Snow falling now";
  if (tp.phase === "clear") return "All clear";
  const start = tp.event ? tp.event.startAt : null;
  if (tp.phase === "imminent") {
    if (start == null) return "Starting soon";
    if (start <= now) return "Starting now";
    const hours = Math.round((start - now) / HOUR);
    if (hours < 1) return "Starts within the hour";
    return `Starts in about ${count(hours, "hour", "hours")}`;
  }
  return start == null ? "On watch" : `On watch: starts ${fmtDayTime(start, tz)}`;
}

/** One time with its label, large enough to read at arm's length. */
export function TimeCell({ label, t, now, tz }: { label: string; t: number; now: number; tz: string }) {
  const sameDay = localYmd(t, tz) === localYmd(now, tz);
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">{label}</dt>
      <dd className="whitespace-nowrap text-[15px] font-semibold tabular-nums text-white sm:text-lg">{fmtTime(t, tz)}</dd>
      {!sameDay && <dd className="text-[11px] text-slate-500">{fmtDay(t, tz)}</dd>}
    </div>
  );
}
