"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, RefreshCw, TriangleAlert } from "lucide-react";
import { adminBtn } from "@/components/admin/page-header";

type Counts = Record<string, { seen?: number; created?: number; updated?: number; skipped?: number }>;
type Status = {
  state: { status: "running" | "done" | "failed"; counts: Counts; warnings: string[]; error?: string; finishedAt?: string; startedAt: string } | null;
  label: string;
  percent: number;
  error?: string;
};

const LABEL: Record<string, string> = {
  client: "Clients read",
  property: "Properties read",
  product: "Products and services read",
  quote: "Quotes read",
  job: "Jobs read",
  visit: "Visits read",
  invoice: "Invoices read",
  request: "Requests read",
  clients: "CRM clients",
  properties: "CRM properties",
  catalog: "Catalog items",
  requests: "CRM requests",
  quotes: "CRM quotes",
  jobs: "CRM jobs",
  invoices: "CRM invoices",
  visits: "CRM visits",
};

/**
 * Runs the Jobber import from the browser: one "start", then "step" calls
 * until it reports done. Closing the tab only pauses it; pressing the button
 * again picks up where it stopped.
 */
export function JobberImportPanel({ initial, connected }: { initial: Status; connected: boolean }) {
  const router = useRouter();
  const [status, setStatus] = useState<Status>(initial);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const stop = useRef(false);

  useEffect(() => () => { stop.current = true; }, []);

  const call = async (action: string): Promise<Status | null> => {
    const res = await fetch("/api/admin/crm/jobber-import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const json = (await res.json().catch(() => ({}))) as Status;
    if (!res.ok) {
      setError(json.error ?? "The import could not continue.");
      return null;
    }
    setStatus(json);
    return json;
  };

  const run = async (first: "start" | "step") => {
    setRunning(true);
    setError("");
    stop.current = false;
    let s = await call(first);
    let misses = 0;
    while (s?.state?.status === "running" && !stop.current) {
      const next = await call("step").catch(() => null);
      if (!next) {
        if (++misses >= 3) break;
        await new Promise((r) => setTimeout(r, 3000));
        continue;
      }
      misses = 0;
      s = next;
    }
    setRunning(false);
    router.refresh();
  };

  const state = status.state;
  const inProgress = state?.status === "running";

  return (
    <div className="space-y-4">
      {!connected && (
        <p className="flex items-start gap-2 rounded-lg border border-amber-400/25 bg-amber-400/[0.07] p-3 text-[13px] text-amber-100/90">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          Jobber is not connected yet. Connect it on the Prestige Club Members page (Admin, Prestige Club, Members), then come back here.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={running || !connected} onClick={() => run(inProgress ? "step" : "start")} className={adminBtn.primary}>
          {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          {running ? "Importing..." : inProgress ? "Continue the import" : state ? "Run the import again" : "Import from Jobber"}
        </button>
        {inProgress && !running && (
          <button type="button" onClick={() => call("cancel").then(() => router.refresh())} className={adminBtn.secondary}>
            Stop this run
          </button>
        )}
        {running && (
          <button type="button" onClick={() => { stop.current = true; }} className={adminBtn.secondary}>
            Pause
          </button>
        )}
      </div>

      {state && (
        <div>
          <div className="flex items-center justify-between text-[12.5px] text-slate-400">
            <span className="flex items-center gap-1.5">
              {state.status === "done" && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />}
              {state.status === "failed" && <TriangleAlert className="h-3.5 w-3.5 text-rose-400" />}
              {status.label}
            </span>
            <span className="tabular-nums">{status.percent}%</span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
            <div className={`h-full rounded-full transition-all ${state.status === "failed" ? "bg-rose-500" : "bg-primary"}`} style={{ width: `${status.percent}%` }} />
          </div>
        </div>
      )}

      {error && <p className="text-[13px] text-rose-300">{error}</p>}

      {state && Object.keys(state.counts).length > 0 && (
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-[13px] sm:grid-cols-3">
          {Object.entries(state.counts).map(([k, c]) => (
            <div key={k}>
              <dt className="text-[11.5px] text-slate-500">{LABEL[k] ?? k}</dt>
              <dd className="text-slate-200">
                {c.seen !== undefined && <span className="tabular-nums">{c.seen.toLocaleString("en-CA")}</span>}
                {(c.created !== undefined || c.updated !== undefined || c.skipped !== undefined) && (
                  <span className="tabular-nums">
                    {c.created ?? 0} new, {c.updated ?? 0} updated{c.skipped ? `, ${c.skipped} left alone` : ""}
                  </span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {state && state.warnings.length > 0 && (
        <div className="rounded-lg border border-amber-400/25 bg-amber-400/[0.06] p-3">
          <p className="text-[12.5px] font-medium text-amber-100">Worth knowing</p>
          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[12.5px] text-amber-100/80">
            {state.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
