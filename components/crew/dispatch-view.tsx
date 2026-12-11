"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, RefreshCw } from "lucide-react";
import { fmtDayTime, fmtTime, localYmd } from "@/lib/pass-advisor/time";
import { fetchDispatch, pollWhileVisible, readDispatchPayload } from "./dispatch-card";
import type { CrewDispatch } from "./dispatch-card";

/**
 * /crew/dispatch: the approved Snow Event Dispatch, read only.
 *
 * Phone first, large type, the sections in the order the office approved
 * them, and one big button at the bottom: "I read it". The tap is recorded
 * for this crew member and this version only. When the office publishes a
 * newer version the button comes back.
 */

/** "at 2:14 a.m." today, "on Tue Jan 12, 2:14 a.m." for an earlier day. */
function whenText(at: number, timezone: string): string {
  try {
    return localYmd(at, timezone) === localYmd(Date.now(), timezone)
      ? `at ${fmtTime(at, timezone)}`
      : `on ${fmtDayTime(at, timezone)}`;
  } catch {
    // An unknown timezone name: fall back to the phone's own clock.
    return `at ${new Date(at).toLocaleTimeString("en-CA", { hour: "numeric", minute: "2-digit" })}`;
  }
}

function dayTimeText(at: number, timezone: string): string {
  try {
    return fmtDayTime(at, timezone);
  } catch {
    return new Date(at).toLocaleString("en-CA", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }
}

export function DispatchView({ timezone }: { timezone: string }) {
  const router = useRouter();
  const [phase, setPhase] = useState<"loading" | "ready" | "failed">("loading");
  const [dispatch, setDispatch] = useState<CrewDispatch | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [newer, setNewer] = useState(false);
  /** The storm and version on screen, to notice when the office publishes a newer one. */
  const seen = useRef<{ stormId: string; version: number } | null>(null);
  /** Goes up around every "I read it" tap, so an older answer from the timer cannot undo it. */
  const epoch = useRef(0);
  const alive = useRef(true);

  const show = useCallback((d: CrewDispatch | null) => {
    const before = seen.current;
    if (d && before && (before.stormId !== d.stormId || before.version !== d.version)) setNewer(true);
    seen.current = d ? { stormId: d.stormId, version: d.version } : null;
    setDispatch(d);
    setPhase("ready");
  }, []);

  const load = useCallback(async () => {
    const started = epoch.current;
    const r = await fetchDispatch();
    if (!alive.current || started !== epoch.current) return;
    if (r.kind === "signed-out") {
      router.replace("/crew");
      return;
    }
    if (r.kind === "failed") {
      // Keep what is on screen. Only a first load with nothing to show says so.
      setPhase((p) => (p === "loading" ? "failed" : p));
      return;
    }
    show(r.dispatch);
  }, [router, show]);

  useEffect(() => {
    alive.current = true;
    const stop = pollWhileVisible(load);
    return () => {
      alive.current = false;
      stop();
    };
  }, [load]);

  async function retry() {
    setPhase("loading");
    await load();
  }

  async function confirmRead() {
    if (!dispatch || busy) return;
    setBusy(true);
    setProblem(null);
    epoch.current += 1;
    try {
      const res = await fetch("/api/crew/dispatch", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ stormId: dispatch.stormId, version: dispatch.version }),
      });
      if (res.status === 401) {
        router.replace("/crew");
        return;
      }
      const read = readDispatchPayload(await res.json().catch(() => null));
      if (!alive.current) return;
      if (res.status === 409 && read.ok) {
        // The office published a newer version between opening the page and the tap.
        show(read.dispatch);
        if (read.dispatch) setNewer(true);
        return;
      }
      if (!res.ok || !read.ok) {
        setProblem(res.status === 429 ? "Too many taps. Wait a few minutes and try again." : "Didn't save. Try again.");
        return;
      }
      show(read.dispatch);
      if (read.dispatch && read.dispatch.readAt === null) setProblem("Didn't save. Try again.");
      else setNewer(false);
    } catch {
      if (alive.current) setProblem("Didn't save. Check your signal and try again.");
    } finally {
      epoch.current += 1;
      if (alive.current) setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-5 pt-4">
      <header className="flex items-center justify-between">
        <Link
          href="/crew"
          className="inline-flex h-11 items-center gap-2 rounded-full border border-white/10 px-4 text-sm font-semibold text-slate-200"
        >
          <ArrowLeft className="h-4 w-4" /> Back to the game plan
        </Link>
      </header>

      {phase === "loading" && (
        <div className="flex min-h-[40vh] items-center justify-center text-sm text-slate-400">Loading the dispatch...</div>
      )}

      {phase === "failed" && (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-5">
          <p className="text-[16px] font-semibold text-amber-100">Can't reach the office right now.</p>
          <p className="mt-1 text-sm text-amber-200/80">Check your signal, then try again.</p>
          <button
            type="button"
            onClick={retry}
            className="mt-4 inline-flex h-12 items-center gap-2 rounded-full bg-white px-5 text-sm font-bold text-slate-900"
          >
            <RefreshCw className="h-4 w-4" /> Try again
          </button>
        </div>
      )}

      {phase === "ready" && !dispatch && (
        <div className="rounded-2xl border border-dashed border-white/10 p-8 text-center">
          <p className="text-[16px] font-semibold text-white">No Snow Event Dispatch right now.</p>
          <p className="mt-1 text-sm text-slate-400">When the office approves a snow plan, it shows up here.</p>
        </div>
      )}

      {phase === "ready" && dispatch && (
        <DispatchSheet
          dispatch={dispatch}
          timezone={timezone}
          newer={newer}
          busy={busy}
          problem={problem}
          onConfirm={confirmRead}
        />
      )}
    </div>
  );
}

/** The dispatch as drawn: header, the sections in order, and the "I read it" block. No state of its own. */
export function DispatchSheet({
  dispatch,
  timezone,
  newer,
  busy,
  problem,
  onConfirm,
}: {
  dispatch: CrewDispatch;
  timezone: string;
  /** True when the office published a newer version while this page was open. */
  newer: boolean;
  busy: boolean;
  problem: string | null;
  onConfirm: () => void;
}) {
  return (
    <>
      <section className="rounded-2xl border border-white/[0.08] bg-[#0E1322] p-5">
        <p className="text-[12px] font-bold uppercase tracking-[0.12em] text-sky-300">Snow Event Dispatch</p>
        <h1 className="font-display mt-1 text-[26px] font-bold leading-tight text-white">
          {dispatch.label || "Snow event"}
        </h1>
        <p className="mt-2 text-[15px] text-slate-300">
          Version <b className="text-white">{dispatch.version}</b>
          {dispatch.approvedAt > 0 && <>, approved {dayTimeText(dispatch.approvedAt, timezone)}</>}
        </p>
      </section>

      {newer && dispatch.readAt === null && (
        <p className="rounded-2xl border-2 border-amber-300 bg-amber-300 px-4 py-3 text-[16px] font-bold leading-snug text-slate-950">
          The office published a new version. Read it again, then tap "I read it".
        </p>
      )}

      {dispatch.sections.map((s, i) => (
        <section key={`${i}-${s.title}`} className="rounded-2xl border border-white/[0.08] bg-[#0E1322] p-4">
          <h2 className="text-[13px] font-bold uppercase tracking-[0.14em] text-sky-300">{s.title}</h2>
          <div className="mt-2 flex flex-col gap-2">
            {s.lines.length === 0 && <p className="text-[16px] text-slate-500">Nothing listed.</p>}
            {s.lines.map((line, j) =>
              line.trim() === "" ? (
                <div key={j} className="h-1" />
              ) : (
                <p
                  key={j}
                  className={`whitespace-pre-wrap break-words leading-snug ${i === 0 ? "text-[20px] font-bold text-white" : "text-[17px] text-slate-100"}`}
                >
                  {line}
                </p>
              )
            )}
          </div>
        </section>
      ))}

      <section className="rounded-2xl border border-white/[0.08] bg-[#0E1322] p-4">
        {dispatch.readAt !== null ? (
          <p className="flex items-center gap-3 text-[18px] font-bold leading-snug text-emerald-200">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white">
              <Check className="h-5 w-5" />
            </span>
            You read this {whenText(dispatch.readAt, timezone)}
          </p>
        ) : (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={onConfirm}
              className="h-16 w-full rounded-2xl bg-emerald-500 text-[19px] font-bold text-white disabled:opacity-50"
            >
              {busy ? "Saving..." : "I read it"}
            </button>
            <p className="mt-2 text-center text-[13px] text-slate-400">
              Tells the office you have read version {dispatch.version}.
            </p>
          </>
        )}
        {problem && <p className="mt-3 text-center text-[15px] font-semibold text-red-300">{problem}</p>}
      </section>
    </>
  );
}
