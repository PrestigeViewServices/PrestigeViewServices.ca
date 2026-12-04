/** Shared class strings for CRM forms. Plain module: usable from server and client components. */
export const input =
  "h-10 w-full rounded-md border border-white/[0.09] bg-[#0A0E18] px-3 text-[14px] text-slate-100 placeholder:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 disabled:cursor-not-allowed disabled:opacity-60";
export const textarea =
  "w-full rounded-md border border-white/[0.09] bg-[#0A0E18] px-3 py-2 text-[14px] text-slate-100 placeholder:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60";
export const label = "mb-1 block text-[12px] font-medium text-slate-400";
export const hint = "mt-1 text-[11.5px] text-slate-500";
export const btnDanger =
  "inline-flex h-9 items-center gap-1.5 rounded-sm border border-rose-500/30 bg-rose-500/10 px-3 text-[13px] font-medium text-rose-200 transition-colors hover:bg-rose-500/20";
export const btnGhost =
  "inline-flex h-8 items-center gap-1 rounded-sm px-2 text-[12px] font-medium text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white";
export const chip =
  "inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full border border-white/[0.09] bg-white/[0.02] px-3 text-[12.5px] font-medium text-slate-300 transition-colors hover:bg-white/[0.06] hover:text-white";
export const chipOn =
  "inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full border border-primary/50 bg-primary/15 px-3 text-[12.5px] font-semibold text-white";

export const STATUS_BADGE: Record<string, string> = {
  lead: "border-amber-400/30 bg-amber-400/10 text-amber-200",
  active: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200",
  archived: "border-white/10 bg-white/[0.04] text-slate-400",
};
export const CONSENT_BADGE: Record<string, string> = {
  unknown: "border-white/10 bg-white/[0.04] text-slate-400",
  granted: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200",
  revoked: "border-rose-400/30 bg-rose-400/10 text-rose-200",
};
