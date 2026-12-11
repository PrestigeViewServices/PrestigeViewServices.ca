"use client";

import Link from "next/link";
import { Component, useEffect, useState } from "react";
import type { ReactNode } from "react";

/**
 * The Snow Event Dispatch on the crew home.
 *
 * This card shows only after the office has approved and published a snow
 * plan. With nothing published it renders nothing at all, so the crew home
 * looks exactly the way it always has. It asks the office on its own timer
 * and never touches the game plan's own refresh. A failed request is
 * silent: the card must never get in the way of the day's work.
 */

/** One block of the dispatch as crews see it: a title and its lines. */
export type CrewDispatchSection = { title: string; lines: string[] };

/** The published dispatch for the signed-in crew member. Times are UTC milliseconds. */
export type CrewDispatch = {
  stormId: string;
  /** "Storm of Tue Jan 12". */
  label: string;
  /** Goes up each time the office approves a new plan for the same storm. */
  version: number;
  approvedAt: number;
  sections: CrewDispatchSection[];
  /** When THIS member tapped "I read it" for this version, or null. */
  readAt: number | null;
};

/** What /api/crew/dispatch answers with. */
export type CrewDispatchPayload = { dispatch: CrewDispatch | null };

export type DispatchRead =
  | { ok: true; dispatch: CrewDispatch | null }
  | { ok: false };

/** How often the card and the dispatch page ask the office for news. */
export const DISPATCH_POLL_MS = 60_000;

/**
 * Checks an answer from the office before anything is drawn from it. A
 * reply that is not shaped like a dispatch is refused here, so a bad reply
 * can never break the screen.
 */
export function readDispatchPayload(json: unknown): DispatchRead {
  if (!json || typeof json !== "object" || !("dispatch" in json)) return { ok: false };
  const raw = (json as { dispatch: unknown }).dispatch;
  if (raw === null) return { ok: true, dispatch: null };
  if (typeof raw !== "object") return { ok: false };
  const d = raw as Record<string, unknown>;
  if (typeof d.stormId !== "string" || d.stormId === "") return { ok: false };
  if (typeof d.version !== "number" || !Number.isFinite(d.version)) return { ok: false };
  if (!Array.isArray(d.sections)) return { ok: false };
  const sections: CrewDispatchSection[] = [];
  for (const s of d.sections as unknown[]) {
    if (!s || typeof s !== "object") continue;
    const { title, lines } = s as { title?: unknown; lines?: unknown };
    if (typeof title !== "string" || !Array.isArray(lines)) continue;
    sections.push({ title, lines: (lines as unknown[]).filter((l): l is string => typeof l === "string") });
  }
  return {
    ok: true,
    dispatch: {
      stormId: d.stormId,
      label: typeof d.label === "string" ? d.label : "",
      version: d.version,
      approvedAt: typeof d.approvedAt === "number" && Number.isFinite(d.approvedAt) ? d.approvedAt : 0,
      sections,
      readAt: typeof d.readAt === "number" && Number.isFinite(d.readAt) ? d.readAt : null,
    },
  };
}

export type DispatchFetch =
  | { kind: "ok"; dispatch: CrewDispatch | null }
  | { kind: "signed-out" }
  | { kind: "failed" };

/** Asks the office for the published dispatch. Never throws. */
export async function fetchDispatch(): Promise<DispatchFetch> {
  try {
    const res = await fetch("/api/crew/dispatch", { cache: "no-store" });
    if (res.status === 401) return { kind: "signed-out" };
    if (!res.ok) return { kind: "failed" };
    const read = readDispatchPayload(await res.json());
    return read.ok ? { kind: "ok", dispatch: read.dispatch } : { kind: "failed" };
  } catch {
    return { kind: "failed" };
  }
}

/**
 * Runs `ask` now, then once a minute while the screen is showing, and again
 * the moment the phone is reopened after a minute or more away. One request
 * at a time, nothing while the screen is hidden, and a failure inside `ask`
 * is swallowed. Returns the function that stops it.
 */
export function pollWhileVisible(ask: () => Promise<unknown>, everyMs: number = DISPATCH_POLL_MS): () => void {
  let stopped = false;
  let busy = false;
  /** When the last request started. Never, to begin with. */
  let lastAt = Number.NEGATIVE_INFINITY;
  const run = async () => {
    if (stopped || busy || document.visibilityState !== "visible") return;
    busy = true;
    lastAt = Date.now();
    try {
      await ask();
    } catch {
      // Quiet on purpose: the next turn of the timer tries again.
    } finally {
      busy = false;
    }
  };
  void run();
  const timer = setInterval(() => void run(), everyMs);
  const onVisible = () => {
    if (Date.now() - lastAt >= everyMs) void run();
  };
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    stopped = true;
    clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisible);
  };
}

/** The first line of the Status block: the call, in one line. */
function firstStatusLine(sections: CrewDispatchSection[]): string | null {
  const status = sections.find((s) => s.title.trim().toLowerCase() === "status") ?? sections[0];
  const line = status?.lines.find((l) => l.trim() !== "");
  return line ? line.trim() : null;
}

function Card() {
  const [dispatch, setDispatch] = useState<CrewDispatch | null>(null);

  useEffect(() => {
    let alive = true;
    const stop = pollWhileVisible(async () => {
      const r = await fetchDispatch();
      if (!alive) return;
      if (r.kind === "ok") setDispatch(r.dispatch);
      else if (r.kind === "signed-out") setDispatch(null);
      // A failed request changes nothing: with no dispatch loaded yet the card stays hidden.
    });
    return () => {
      alive = false;
      stop();
    };
  }, []);

  if (!dispatch) return null;
  return <DispatchCardFace dispatch={dispatch} />;
}

/** The card as drawn for one published dispatch. */
export function DispatchCardFace({ dispatch }: { dispatch: CrewDispatch }) {
  const unread = dispatch.readAt === null;
  const status = firstStatusLine(dispatch.sections);

  return (
    <Link
      href="/crew/dispatch"
      prefetch={false}
      className={`block rounded-2xl border-2 p-4 ${unread ? "border-amber-300 bg-amber-300 text-slate-950" : "border-sky-400/50 bg-[#0E1322] text-white"}`}
    >
      <span className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <span className={`block text-[12px] font-bold uppercase tracking-[0.12em] ${unread ? "text-slate-950" : "text-sky-300"}`}>
            Snow Event Dispatch, version {dispatch.version}
          </span>
          {dispatch.label && (
            <span className={`block text-[12px] ${unread ? "text-slate-800" : "text-slate-400"}`}>{dispatch.label}</span>
          )}
        </span>
        {unread && (
          <span className="shrink-0 rounded-full bg-slate-950 px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.1em] text-amber-300">
            New
          </span>
        )}
      </span>
      {status && <span className="mt-2 block break-words text-[17px] font-bold leading-snug">{status}</span>}
      <span className="mt-3 flex items-center justify-between gap-3">
        <span className={`text-[13px] ${unread ? "text-slate-900" : "text-slate-400"}`}>
          {unread ? "The office needs you to read this." : "You read this version."}
        </span>
        <span
          className={`inline-flex h-11 shrink-0 items-center rounded-full px-5 text-sm font-bold ${unread ? "bg-slate-950 text-white" : "border border-white/15 bg-white/[0.04] text-white"}`}
        >
          Read it
        </span>
      </span>
    </Link>
  );
}

/**
 * A safety net around the card: if anything inside it ever goes wrong while
 * drawing, the card disappears and the rest of the crew home carries on.
 */
class Quiet extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    // Nothing to do: the card is an extra, the game plan is the job.
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function DispatchCard() {
  return (
    <Quiet>
      <Card />
    </Quiet>
  );
}
