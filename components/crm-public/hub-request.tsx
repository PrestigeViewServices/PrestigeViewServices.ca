"use client";

import { useState } from "react";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";

/** "Request more work" on the client hub: tick what you want, add a note, send. */
export function HubRequest({ slug, services, have, properties }: { slug: string; services: string[]; have: string[]; properties: { id: string; label: string }[] }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [details, setDetails] = useState("");
  const [propertyId, setPropertyId] = useState(properties[0]?.id ?? "");
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState("");
  const toggle = (s: string) => setPicked((p) => (p.includes(s) ? p.filter((x) => x !== s) : [...p, s]));
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (state === "sending") return;
    if (!picked.length && !details.trim()) return setError("Tick a service or tell us what you need.");
    setState("sending");
    setError("");
    try {
      const res = await fetch("/api/crm/hub", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slug, services: picked, details, propertyId }) });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (res.ok) return setState("done");
      setError(json.error ?? "That did not go through. Please try again.");
    } catch {
      setError("We could not send that. Check your connection and try again.");
    }
    setState("idle");
  };
  if (state === "done") {
    return (
      <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-950">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <p className="text-[16px] font-semibold">Got it. Thank you!</p>
          <p className="text-[14px]">We will get back to you with a price, usually within one business day.</p>
        </div>
      </div>
    );
  }
  return (
    <form onSubmit={send} className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2">
        {services.map((s) => (
          <label key={s} className={`flex min-h-12 cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-[15px] ${picked.includes(s) ? "border-blue-600 bg-blue-50 text-blue-950" : "border-slate-300 bg-white text-slate-800"}`}>
            <input type="checkbox" checked={picked.includes(s)} onChange={() => toggle(s)} className="h-5 w-5 shrink-0 rounded border-slate-400" />
            <span className="min-w-0 flex-1">{s}</span>
            {have.includes(s) && <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11.5px] font-medium text-slate-600">You have this</span>}
          </label>
        ))}
      </div>
      {properties.length > 1 && (
        <div>
          <label htmlFor="hub-property" className="mb-1 block text-[14px] font-medium text-slate-700">Which property?</label>
          <select id="hub-property" value={propertyId} onChange={(e) => setPropertyId(e.target.value)} className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-[15px] text-slate-900">
            {properties.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </div>
      )}
      <div>
        <label htmlFor="hub-details" className="mb-1 block text-[14px] font-medium text-slate-700">Anything we should know? (optional)</label>
        <textarea id="hub-details" value={details} onChange={(e) => setDetails(e.target.value)} rows={3} maxLength={2000} className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-[15px] text-slate-900" />
      </div>
      {error && <p role="alert" className="flex items-start gap-1.5 text-[14px] text-rose-700"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}</p>}
      <button type="submit" disabled={state === "sending"} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-[16px] font-semibold text-white hover:bg-blue-700 disabled:opacity-70 sm:w-auto">
        {state === "sending" && <Loader2 className="h-4 w-4 animate-spin" />} Ask for a price
      </button>
    </form>
  );
}
