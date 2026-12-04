"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowDown, ArrowUp, Check, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { reorderRouteAction } from "@/app/admin/crm/job-actions";
import { adminBtn } from "@/components/admin/page-header";
import { VISIT_BADGE, VISIT_STATUS_LABEL } from "@/lib/crm/schedule-shared";

export type RouteStop = { id: string; client: string; title: string; address: string; window: string; status: string; color: string; hasPin: boolean; legKm: number | null; legMin: number | null; durationMin: number | null; onApp: boolean };

/** One crew's stops in order. Arrows change the order; nothing is saved until "Save order". */
export function RouteList({ date, crewId, stops }: { date: string; crewId: string; stops: RouteStop[] }) {
  const router = useRouter();
  const [order, setOrder] = useState(stops.map((s) => s.id));
  const [saved, setSaved] = useState(stops.map((s) => s.id).join());
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // Fresh data from the server (someone else moved a stop, or "Best order" ran) replaces the local order.
  const incoming = stops.map((s) => s.id).join();
  if (incoming !== saved) {
    setSaved(incoming);
    setOrder(stops.map((s) => s.id));
  }
  const dirty = order.join() !== saved;
  const byId = new Map(stops.map((s) => [s.id, s]));
  const list = order.map((id) => byId.get(id)).filter((s): s is RouteStop => !!s);
  const move = (i: number, by: number) => {
    const j = i + by;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    setOrder(next);
    setMsg(null);
  };
  const save = () => {
    const fd = new FormData();
    fd.set("date", date);
    fd.set("crewId", crewId);
    fd.set("ids", JSON.stringify(order));
    start(async () => {
      const r = await reorderRouteAction(null, fd);
      setMsg(r ? { ok: r.ok, text: r.message } : null);
      router.refresh();
    });
  };

  return (
    <div>
      <ol className="divide-y divide-white/[0.05]">
        {list.map((s, i) => (
          <li key={s.id} className="flex items-center gap-2 py-2">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-[12px] font-bold text-white" style={{ backgroundColor: s.color }}>{i + 1}</span>
            <Link href={`/admin/crm/visits/${s.id}`} className="min-w-0 flex-1">
              <span className="flex items-center gap-2">
                <span className="truncate text-[14px] font-semibold text-white">{s.client}</span>
                {s.status !== "scheduled" && <span className={cn("shrink-0 rounded-full border px-1.5 text-[10.5px] font-medium", VISIT_BADGE[s.status])}>{VISIT_STATUS_LABEL[s.status]}</span>}
              </span>
              <span className="block truncate text-[12.5px] text-slate-400">{[s.window, s.title].filter(Boolean).join(" · ")}</span>
              <span className="block truncate text-[12px] text-slate-500">{s.address || "No address"}{!s.hasPin && <span className="text-amber-200"> · no map pin</span>}</span>
              {!dirty && (
                <span className="block text-[11.5px] text-slate-500">
                  {s.legKm != null ? `${s.legKm.toFixed(1)} km, about ${s.legMin} min drive to here` : i === 0 ? "First stop" : "Distance unknown"}
                  {s.durationMin ? ` · ${s.durationMin} min on site` : ""}
                </span>
              )}
            </Link>
            <span className="flex shrink-0 flex-col">
              <button type="button" aria-label={`Move ${s.client} earlier`} disabled={i === 0 || pending} onClick={() => move(i, -1)} className="grid h-8 w-9 place-items-center rounded text-slate-400 hover:bg-white/[0.06] hover:text-white disabled:opacity-25"><ArrowUp className="h-4 w-4" /></button>
              <button type="button" aria-label={`Move ${s.client} later`} disabled={i === list.length - 1 || pending} onClick={() => move(i, 1)} className="grid h-8 w-9 place-items-center rounded text-slate-400 hover:bg-white/[0.06] hover:text-white disabled:opacity-25"><ArrowDown className="h-4 w-4" /></button>
            </span>
          </li>
        ))}
      </ol>
      <div className="mt-2 flex min-h-9 flex-wrap items-center gap-3" aria-live="polite">
        {dirty && (
          <>
            <button type="button" onClick={save} disabled={pending} className={cn(adminBtn.primary, pending && "opacity-70")}>{pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Save order</button>
            <button type="button" onClick={() => setOrder(saved.split(","))} disabled={pending} className={adminBtn.secondary}>Undo</button>
            <span className="text-[12px] text-amber-200">Order changed. Save to update distances{stops.some((s) => s.onApp) ? " and the crew app" : ""}.</span>
          </>
        )}
        {!dirty && msg && <span className={cn("flex items-center gap-1.5 text-[12.5px]", msg.ok ? "text-emerald-300" : "text-rose-300")}>{msg.ok ? <Check className="h-3.5 w-3.5" /> : <AlertCircle className="h-3.5 w-3.5" />} {msg.text}</span>}
      </div>
    </div>
  );
}
