"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Check, Loader2, Smartphone, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { moveVisitAction } from "@/app/admin/crm/job-actions";
import { adminBtn } from "@/components/admin/page-header";
import { VISIT_BADGE, VISIT_STATUS_LABEL, dayLong, dayName, dayOfMonth, divisionHex } from "@/lib/crm/schedule-shared";
import { btnGhost, input, label } from "./styles";

export type BoardVisit = {
  id: string;
  date: string | null;
  crewId: string | null;
  status: string;
  title: string;
  division: string;
  client: string;
  address: string;
  window: string;
  jobNumber: number;
  /** Already on the crew's game plan. */
  onApp: boolean;
  /** Completed, cancelled and in-progress visits stay put. */
  movable: boolean;
  /** Client's answer to the reminder, once reminders are on. */
  reply?: string | null;
  note?: string | null;
  /** Names of the people picked one by one for this visit, if any. */
  people?: string;
  /** Who the PVS Dispatch app gave this visit to (read only). Null when it is not on Dispatch. */
  inApp?: { text: string; needs: boolean } | null;
};
export type BoardCrew = { id: string; name: string };
type Target = { date: string | null; crewId?: string | null; beforeId?: string | null };

/**
 * The schedule as a board you can rearrange. On a laptop, drag a visit to
 * another day, another crew or the Unscheduled panel. On a phone (or with a
 * keyboard), tap a visit and use the move form: same result, no dragging.
 */
export function ScheduleBoard({
  view,
  anchor,
  days,
  today,
  visits,
  unscheduled,
  crews,
  query,
}: {
  view: "month" | "week" | "day";
  anchor: string;
  days: string[];
  today: string;
  visits: BoardVisit[];
  unscheduled: BoardVisit[];
  crews: BoardCrew[];
  /** Current filters as a query string fragment ("&crew=x&div=y"), kept on links. */
  query: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [open, setOpen] = useState<BoardVisit | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const all = [...visits, ...unscheduled];
  const crewName = (id: string | null) => (id ? (crews.find((c) => c.id === id)?.name ?? "Crew") : "No crew");

  useEffect(() => {
    if (!msg?.ok) return;
    const t = setTimeout(() => setMsg(null), 2500);
    return () => clearTimeout(t);
  }, [msg]);

  function move(id: string, to: Target) {
    const v = all.find((x) => x.id === id);
    if (!v) return;
    const crewId = to.crewId === undefined ? v.crewId : to.crewId;
    if (v.date === to.date && v.crewId === crewId && !to.beforeId && v.status !== "skipped") return;
    const fd = new FormData();
    fd.set("id", id);
    fd.set("date", to.date ?? "");
    fd.set("crewId", crewId ?? "");
    if (to.beforeId) fd.set("beforeId", to.beforeId);
    setBusyId(id);
    start(async () => {
      const r = await moveVisitAction(null, fd);
      setMsg(r ? { ok: r.ok, text: r.message } : null);
      setBusyId(null);
      if (r?.ok) setOpen(null);
      router.refresh();
    });
  }

  const zone = (key: string, to: Target) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!dragging) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (over !== key) setOver(key);
    },
    onDragLeave: () => setOver((o) => (o === key ? null : o)),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const id = e.dataTransfer.getData("text/plain") || dragging;
      setOver(null);
      setDragging(null);
      if (id && id !== to.beforeId) move(id, to);
    },
  });

  // A plain function, not a component: a component declared in here would be
  // a new type on every render, and React would rebuild the card mid-drag.
  function card(v: BoardVisit, { compact = false, showCrew = false, dropBefore }: { compact?: boolean; showCrew?: boolean; dropBefore?: Target } = {}) {
    const done = v.status === "completed";
    return (
      <li
        key={v.id}
        draggable={v.movable}
        onDragStart={(e) => {
          e.dataTransfer.setData("text/plain", v.id);
          e.dataTransfer.effectAllowed = "move";
          setDragging(v.id);
        }}
        onDragEnd={() => {
          setDragging(null);
          setOver(null);
        }}
        {...(dropBefore ? zone(`before:${v.id}`, dropBefore) : {})}
        className={cn("list-none", over === `before:${v.id}` && "border-t-2 border-primary pt-1")}
      >
        <button
          type="button"
          onClick={() => setOpen(v)}
          style={{ borderLeftColor: divisionHex(v.division) }}
          className={cn(
            "block w-full rounded-md border border-l-[3px] border-white/[0.07] bg-[#131a2c] text-left transition-colors hover:bg-[#182038]",
            compact ? "px-1.5 py-1" : "px-2 py-1.5",
            v.movable && "cursor-grab active:cursor-grabbing",
            (done || v.status === "cancelled") && "opacity-60",
            busyId === v.id && "opacity-40"
          )}
        >
          <span className="flex items-center gap-1">
            {done && <Check className="h-3 w-3 shrink-0 text-emerald-300" />}
            <span className={cn("min-w-0 flex-1 truncate font-semibold text-white", compact ? "text-[11.5px]" : "text-[13px]")}>{v.client}</span>
            {compact && v.reply === "confirmed" && <span role="img" aria-label="Client confirmed" title="Client confirmed" className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />}
            {compact && v.reply === "reschedule" && <span role="img" aria-label="Client asked for a new time" title="Client asked for a new time" className="h-1.5 w-1.5 shrink-0 rounded-full bg-rose-400" />}
            {v.onApp && <Smartphone className="h-3 w-3 shrink-0 text-sky-300" aria-label="On the crew app" />}
          </span>
          {!compact && (
            <>
              <span className="block truncate text-[12px] text-slate-300">{v.title}</span>
              <span className="block truncate text-[11.5px] text-slate-500">{[v.window, showCrew && (v.crewId || !v.people) ? crewName(v.crewId) : "", v.people, v.address].filter(Boolean).join(" · ")}</span>
              {v.inApp && <span className={cn("block truncate text-[11.5px]", v.inApp.needs ? "font-medium text-amber-200" : "text-slate-400")}>{v.inApp.text}</span>}
              {v.status !== "scheduled" && v.status !== "completed" && (
                <span className={cn("mt-1 inline-block rounded-full border px-1.5 text-[10.5px] font-medium", VISIT_BADGE[v.status])}>{VISIT_STATUS_LABEL[v.status]}</span>
              )}
              {v.reply === "confirmed" && <span className="mt-1 inline-block rounded-full border border-emerald-400/30 bg-emerald-400/10 px-1.5 text-[10.5px] font-medium text-emerald-200">Confirmed</span>}
              {v.reply === "reschedule" && <span className="mt-1 inline-block rounded-full border border-rose-400/40 bg-rose-400/10 px-1.5 text-[10.5px] font-medium text-rose-200">Wants a new time</span>}
            </>
          )}
        </button>
      </li>
    );
  }

  const byDay = (d: string) => visits.filter((v) => v.date === d);
  const dayHref = (d: string) => `/admin/crm/schedule?view=day&d=${d}${query}`;

  return (
    <div>
      <div aria-live="polite" className="min-h-5">
        {pending && <p className="flex items-center gap-1.5 text-[12.5px] text-slate-400"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving…</p>}
        {!pending && msg && (
          <p className={cn("flex items-center gap-1.5 text-[12.5px]", msg.ok ? "text-emerald-300" : "text-rose-300")}>
            {msg.ok ? <Check className="h-3.5 w-3.5" /> : <AlertCircle className="h-3.5 w-3.5" />} {msg.text}
          </p>
        )}
      </div>

      <div className="mt-1 grid gap-4 xl:grid-cols-[minmax(0,1fr)_250px]">
        <div className="min-w-0">
          {view === "week" && (
            <div className="grid gap-2 md:grid-cols-7">
              {days.map((d) => {
                const list = byDay(d);
                return (
                  <section key={d} {...zone(d, { date: d })} className={cn("min-w-0 rounded-lg border bg-[#0E1322] p-1.5", over === d ? "border-primary/70 bg-primary/[0.06]" : "border-white/[0.07]", d === today && "ring-1 ring-primary/40")}>
                    <h3 className="flex items-baseline justify-between gap-1 px-1 pb-1.5">
                      <Link href={dayHref(d)} className="text-[12.5px] font-semibold text-white hover:underline">
                        {dayName(d)} <span className={d === today ? "text-primary" : "text-slate-400"}>{dayOfMonth(d)}</span>
                      </Link>
                      <span className="text-[11px] tabular-nums text-slate-500">{list.length || ""}</span>
                    </h3>
                    <ul className="min-h-10 space-y-1.5 md:min-h-40">
                      {list.map((v) => card(v, { showCrew: true }))}
                      {list.length === 0 && <li className="px-1 py-2 text-[11.5px] text-slate-600">Nothing booked</li>}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}

          {view === "month" && (
            <div>
              <div className="grid grid-cols-7 gap-px pb-1 text-center text-[11px] font-medium uppercase tracking-wide text-slate-500">
                {days.slice(0, 7).map((d) => <span key={d}>{dayName(d)}</span>)}
              </div>
              <div className="grid grid-cols-7 gap-1">
                {days.map((d) => {
                  const list = byDay(d);
                  const inMonth = d.slice(0, 7) === anchor.slice(0, 7);
                  return (
                    <section key={d} {...zone(d, { date: d })} className={cn("min-h-14 min-w-0 rounded-md border p-1 md:min-h-28", over === d ? "border-primary/70 bg-primary/[0.06]" : "border-white/[0.06] bg-[#0E1322]", !inMonth && "opacity-45", d === today && "ring-1 ring-primary/50")}>
                      <Link href={dayHref(d)} className="flex items-center justify-between text-[12px] font-semibold text-slate-200 hover:text-white">
                        <span className={d === today ? "text-primary" : ""}>{dayOfMonth(d)}</span>
                        {list.length > 0 && <span className="rounded-full bg-white/10 px-1.5 text-[10.5px] tabular-nums text-slate-200 md:hidden">{list.length}</span>}
                      </Link>
                      <ul className="mt-1 hidden space-y-1 md:block">
                        {list.slice(0, 3).map((v) => card(v, { compact: true }))}
                        {list.length > 3 && <li><Link href={dayHref(d)} className="block px-1 text-[11px] text-slate-400 hover:text-white">+{list.length - 3} more</Link></li>}
                      </ul>
                    </section>
                  );
                })}
              </div>
              <p className="mt-2 text-[12px] text-slate-500 md:hidden">Tap a day to see and move its visits.</p>
            </div>
          )}

          {view === "day" && (
            <div className="overflow-x-auto pb-1">
              <div className="grid gap-2 md:[grid-template-columns:repeat(var(--cols),minmax(190px,1fr))]" style={{ "--cols": crews.length + 1 } as React.CSSProperties}>
                {[...crews, { id: "", name: "No crew yet" }].map((c) => {
                  const list = byDay(anchor).filter((v) => (v.crewId ?? "") === c.id);
                  if (!c.id && list.length === 0 && crews.length > 0) return <div key="none" className="hidden" />;
                  const key = `crew:${c.id}`;
                  return (
                    <section key={c.id || "none"} {...zone(key, { date: anchor, crewId: c.id || null })} className={cn("min-w-0 rounded-lg border bg-[#0E1322] p-1.5", over === key ? "border-primary/70 bg-primary/[0.06]" : "border-white/[0.07]")}>
                      <h3 className="flex items-baseline justify-between gap-2 px-1 pb-1.5">
                        <span className={cn("text-[13px] font-semibold", c.id ? "text-white" : "text-amber-200")}>{c.name}</span>
                        <span className="flex items-center gap-2 text-[11.5px] text-slate-500">
                          {list.length} stop{list.length === 1 ? "" : "s"}
                          {c.id && list.length > 0 && <Link href={`/admin/crm/routes?d=${anchor}&crew=${c.id}`} className="text-primary hover:underline">Route</Link>}
                        </span>
                      </h3>
                      <ol className="min-h-16 space-y-1.5 md:min-h-48">
                        {list.map((v) => card(v, { dropBefore: { date: anchor, crewId: c.id || null, beforeId: v.id } }))}
                        {list.length === 0 && <li className="list-none px-1 py-2 text-[11.5px] text-slate-600">Nothing booked</li>}
                      </ol>
                    </section>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <aside aria-label="Unscheduled visits" {...zone("unscheduled", { date: null })} className={cn("order-first min-w-0 rounded-lg border p-2 xl:order-last xl:sticky xl:top-4 xl:max-h-[80vh] xl:overflow-y-auto", over === "unscheduled" ? "border-primary/70 bg-primary/[0.06]" : unscheduled.length ? "border-amber-400/25 bg-amber-400/[0.04]" : "border-white/[0.07] bg-[#0E1322]")}>
          <details open={unscheduled.length > 0 && unscheduled.length <= 6} className="group xl:hidden">
            <summary className="cursor-pointer text-[13px] font-semibold text-white">Unscheduled <span className="tabular-nums text-amber-200">{unscheduled.length}</span></summary>
            <ul className="mt-2 space-y-1.5">{unscheduled.map((v) => card(v, { showCrew: true }))}</ul>
          </details>
          <div className="hidden xl:block">
            <h3 className="px-1 text-[13px] font-semibold text-white">Unscheduled <span className="tabular-nums text-amber-200">{unscheduled.length}</span></h3>
            <p className="px-1 pb-2 text-[11.5px] text-slate-500">Drag onto a day. Drop a visit here to take it off the schedule.</p>
            <ul className="space-y-1.5">{unscheduled.map((v) => card(v, { showCrew: true }))}</ul>
          </div>
          {unscheduled.length === 0 && <p className="hidden px-1 text-[12px] text-slate-500 xl:block">Everything has a day.</p>}
        </aside>
      </div>

      {open && <MoveSheet v={open} crews={crews} today={today} pending={pending} onClose={() => setOpen(null)} onMove={(to) => move(open.id, to)} error={msg && !msg.ok ? msg.text : null} />}
    </div>
  );
}

function MoveSheet({ v, crews, today, pending, onClose, onMove, error }: { v: BoardVisit; crews: BoardCrew[]; today: string; pending: boolean; onClose: () => void; onMove: (to: Target) => void; error: string | null }) {
  const [date, setDate] = useState(v.status === "skipped" ? "" : (v.date ?? ""));
  const [crewId, setCrewId] = useState(v.crewId ?? "");
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`Visit for ${v.client}`} className="w-full max-w-md rounded-t-2xl border border-white/10 bg-[#0E1322] p-4 pb-6 shadow-2xl sm:rounded-2xl sm:pb-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[16px] font-semibold text-white">{v.client}</p>
            <p className="text-[13px] text-slate-300">{v.title} · Job #{v.jobNumber}</p>
            <p className="text-[12.5px] text-slate-500">{v.address || "No address"}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-9 w-9 shrink-0 place-items-center rounded-md text-slate-400 hover:bg-white/[0.06] hover:text-white"><X className="h-4 w-4" /></button>
        </div>
        <p className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px] text-slate-400">
          <span className={cn("rounded-full border px-2 py-0.5 text-[11.5px] font-medium", VISIT_BADGE[v.status])}>{VISIT_STATUS_LABEL[v.status]}</span>
          {v.date ? dayLong(v.date) : "Not scheduled"}{v.window ? `, ${v.window}` : ""}
          {v.onApp && <span className="inline-flex items-center gap-1 text-sky-300"><Smartphone className="h-3.5 w-3.5" /> on the crew app</span>}
        </p>
        {v.inApp && <p className={cn("mt-2 text-[12.5px]", v.inApp.needs ? "font-medium text-amber-200" : "text-slate-300")}>{v.inApp.text}</p>}
        {v.reply === "reschedule" && <p className="mt-2 rounded-md border border-rose-400/30 bg-rose-400/10 p-2 text-[12.5px] text-rose-100">The client replied to the reminder asking for a new time. Moving the visit clears this.</p>}
        {v.reply === "confirmed" && <p className="mt-2 text-[12.5px] text-emerald-200">The client confirmed this visit.</p>}
        {v.note && <p className="mt-2 text-[12.5px] text-amber-200">Crew note: {v.note}</p>}

        {v.movable ? (
          <form
            className="mt-3 border-t border-white/[0.07] pt-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (date) onMove({ date, crewId: crewId || null });
            }}
          >
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={label} htmlFor="move-date">Move to day</label>
                <input id="move-date" type="date" className={input} value={date} min={v.status === "skipped" ? today : undefined} onChange={(e) => setDate(e.target.value)} required />
              </div>
              <div>
                <label className={label} htmlFor="move-crew">Crew</label>
                <select id="move-crew" className={input} value={crewId} onChange={(e) => setCrewId(e.target.value)}>
                  <option value="">No crew yet</option>
                  {crews.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
            </div>
            {error && <p className="mt-2 flex items-center gap-1.5 text-[12.5px] text-rose-300"><AlertCircle className="h-3.5 w-3.5" /> {error}</p>}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="submit" disabled={pending || !date} className={cn(adminBtn.primary, "h-10", (pending || !date) && "opacity-60")}>{pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} {v.status === "skipped" ? "Rebook" : "Move"}</button>
              {v.date && v.status !== "skipped" && <button type="button" disabled={pending} onClick={() => onMove({ date: null, crewId: crewId || null })} className={cn(btnGhost, "h-10")}>Take off the schedule</button>}
              <Link href={`/admin/crm/visits/${v.id}`} className={cn(adminBtn.secondary, "ml-auto h-10")}>Open visit</Link>
            </div>
          </form>
        ) : (
          <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/[0.07] pt-3">
            <p className="text-[12.5px] text-slate-500">This visit can no longer be moved.</p>
            <Link href={`/admin/crm/visits/${v.id}`} className={cn(adminBtn.secondary, "h-10")}>Open visit</Link>
          </div>
        )}
      </div>
    </div>
  );
}
