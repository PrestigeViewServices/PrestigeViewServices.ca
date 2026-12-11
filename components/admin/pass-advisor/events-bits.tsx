import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Badge } from "@/components/admin/page-header";
import { hhmm } from "@/lib/pass-advisor/time";
import type { Status, TownId } from "@/lib/pass-advisor/types";
import type { StormRecord } from "@/lib/pass-advisor/server/records";

/**
 * Small shared pieces for the Scout event, scorecard and print screens: the
 * roles that may open them, money and centimetre wording, badge colours.
 * No client code in here, so any server page can use it.
 */

/** Who may open Scout's event screens and use their buttons. */
export const SCOUT_ROLES = ["ultimate_admin", "admin", "manager"] as const;

/** Badge colours, the same tones the rest of the admin uses. */
export const TONE = {
  go: "border-rose-400/30 bg-rose-400/10 text-rose-200",
  standby: "border-amber-400/30 bg-amber-400/10 text-amber-200",
  calm: "border-white/10 bg-white/[0.04] text-slate-300",
  good: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200",
  info: "border-sky-400/30 bg-sky-400/10 text-sky-200",
} as const;

const CAD = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" });

/** Cents as "$1,234.50". */
export function money(cents: number | null | undefined): string {
  if (cents == null || !Number.isFinite(cents)) return "Not recorded";
  return CAD.format(cents / 100);
}

/** "8.5 cm", or "Not recorded" when there is no number. */
export function cm(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "Not recorded";
  return `${Math.round(n * 10) / 10} cm`;
}

/** A settings clock ("07:00") the way people say it ("7:00 a.m."). */
export function clockWords(clock: string): string {
  const mins = hhmm(clock);
  const h = Math.floor(mins / 60);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(mins % 60).padStart(2, "0")} ${h < 12 ? "a.m." : "p.m."}`;
}

/** The status the way it is said out loud. */
export function statusWords(status: Status): string {
  return status === "STAND_DOWN" ? "STAND DOWN" : status;
}

export function statusTone(status: Status): string {
  return status === "GO" ? TONE.go : status === "STANDBY" ? TONE.standby : TONE.calm;
}

/** A town's display name from the settings, falling back to its key. */
export function townLabel(towns: Record<TownId, { name: string }>, town: TownId): string {
  return towns[town]?.name || town;
}

/** True when crews can see this storm's dispatch right now. */
export function isPublished(storm: StormRecord): boolean {
  return storm.dispatch != null && storm.publishedAt != null;
}

/** Open or closed, shadow or live, and the published version, as badges. */
export function StormBadges({ storm }: { storm: StormRecord }) {
  return (
    <>
      <Badge cls={storm.status === "open" ? TONE.info : TONE.calm}>{storm.status === "open" ? "Open" : "Closed"}</Badge>
      <Badge cls={storm.shadow ? TONE.standby : TONE.good}>{storm.shadow ? "Shadow" : "Live"}</Badge>
      {isPublished(storm) && <Badge cls={TONE.good}>Published, version {storm.dispatch?.version}</Badge>}
    </>
  );
}

/** The quiet "back" link at the top of a page. */
export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="inline-flex min-h-11 items-center gap-1.5 text-[13px] text-slate-400 hover:text-white">
      <ArrowLeft className="h-4 w-4" />
      {children}
    </Link>
  );
}

/** One big number with its label, for the scorecard and the event review. */
export function Stat({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: "good" | "warn" | "bad" }) {
  const colour = tone === "good" ? "text-emerald-300" : tone === "warn" ? "text-amber-200" : tone === "bad" ? "text-rose-300" : "text-white";
  return (
    <div className="min-w-0 rounded-xl border border-white/[0.07] bg-[#0E1322] p-4">
      <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">{label}</p>
      <p className={`mt-1 text-[26px] font-semibold leading-tight tabular-nums ${colour}`}>{value}</p>
      {hint && <p className="mt-1 text-[12px] leading-snug text-slate-400">{hint}</p>}
    </div>
  );
}
