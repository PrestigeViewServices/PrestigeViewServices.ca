"use client";

import { useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Eraser, Loader2 } from "lucide-react";
import { money } from "@/lib/crm/format";
import { lineTotalCents, packageTotals, packagesIn, quoteTotals, type PackageKey } from "@/lib/crm/quote-math";

export type PublicLine = {
  id: string;
  name: string;
  description: string | null;
  qtyHundredths: number;
  unitPriceCents: number;
  taxable: boolean;
  kind: string;
  packageKey: string | null;
  selected: boolean;
};

export type PublicTerms = { discountKind: string; discountValue: number; depositKind: string; depositValue: number; selectedPackage: string | null };

const PACKAGE_NAME: Record<PackageKey, string> = { good: "Good", better: "Better", best: "Best" };
const qty = (h: number) => String(h / 100);

/**
 * The client's side of a quote: tick add-ons, choose a package, watch the
 * total change, then sign to approve or ask for changes. When `canAct` is
 * false it is a plain read-only copy (approved, expired or staff preview of
 * a closed quote). Costs and internal notes never reach this component.
 */
export function QuoteClient({
  slug,
  lines,
  terms,
  canAct,
  clientNameHint,
  phone,
  phoneHref,
}: {
  slug: string;
  lines: PublicLine[];
  terms: PublicTerms;
  canAct: boolean;
  clientNameHint: string;
  phone: string;
  phoneHref: string;
}) {
  const router = useRouter();
  const packages = useMemo(() => packagesIn(lines), [lines]);
  const [pick, setPick] = useState<PackageKey | null>(packages.includes(terms.selectedPackage as PackageKey) ? (terms.selectedPackage as PackageKey) : null);
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(lines.filter((l) => l.kind === "optional" && l.selected).map((l) => l.id)));
  const [mode, setMode] = useState<"idle" | "changes">("idle");
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<"" | "approved" | "changes">("");
  const pad = useRef<SignaturePadHandle>(null);

  const live = useMemo(() => lines.map((l) => (l.kind === "optional" ? { ...l, selected: ticked.has(l.id) } : l)), [lines, ticked]);
  const liveTerms = { ...terms, selectedPackage: pick };
  const totals = quoteTotals(live, liveTerms);
  const perPackage = packageTotals(live, liveTerms);
  const always = live.filter((l) => l.kind === "item");
  const optional = live.filter((l) => l.kind === "optional");
  const needPackage = packages.length > 0 && !pick;

  const send = async (payload: Record<string, unknown>, ok: "approved" | "changes") => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/crm/quote", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slug, ...payload }) });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) setError(json.error ?? "That did not go through. Please try again.");
      else {
        setDone(ok);
        router.refresh();
      }
    } catch {
      setError("That did not go through. Check your connection and try again.");
    }
    setBusy(false);
  };

  const approve = () => {
    if (needPackage) return setError("Please choose a package first.");
    if (name.trim().length < 2) return setError("Please type your full name.");
    const signature = pad.current?.read();
    if (!signature) return setError("Please sign in the box.");
    void send({ action: "approve", name, signature, selectedPackage: pick, optionalIds: [...ticked] }, "approved");
  };

  if (done === "approved") {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-600 text-white">
          <Check className="h-6 w-6" />
        </span>
        <h2 className="mt-3 text-xl font-semibold text-emerald-950">Approved. Thank you!</h2>
        <p className="mt-1 text-[15px] text-emerald-900">
          We have your approval for {money(totals.totalCents)} including HST. We will be in touch to book the work.
          {totals.depositCents > 0 && ` A deposit of ${money(totals.depositCents)} holds your spot; we will send you how to pay it.`}
        </p>
      </div>
    );
  }
  if (done === "changes") {
    return (
      <div className="rounded-2xl border border-sky-200 bg-sky-50 p-6 text-center">
        <h2 className="text-xl font-semibold text-sky-950">Got it. We will update your quote.</h2>
        <p className="mt-1 text-[15px] text-sky-900">You will get a new link when it is ready. Need it sooner? Call <a href={phoneHref} className="font-semibold underline">{phone}</a>.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <section aria-label="What is included">
        <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
          {always.map((l) => (
            <LineRow key={l.id} l={l} />
          ))}
          {always.length === 0 && packages.length === 0 && optional.length === 0 && <li className="p-4 text-[15px] text-slate-500">Nothing on this quote yet.</li>}
        </ul>
      </section>

      {packages.length > 0 && (
        <fieldset>
          <legend className="mb-2 text-[13px] font-semibold uppercase tracking-wide text-slate-500">{canAct ? "Choose your package" : "Package"}</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            {packages.map((k) => {
              const on = pick === k;
              if (!canAct && !on) return null;
              const own = live.filter((l) => l.kind === "package" && l.packageKey === k);
              return (
                <label key={k} className={`block cursor-pointer rounded-2xl border-2 bg-white p-4 transition-colors ${on ? "border-blue-600 ring-2 ring-blue-600/15" : "border-slate-200 hover:border-slate-300"} ${canAct ? "" : "cursor-default"}`}>
                  <span className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-[16px] font-semibold text-slate-900">
                      {canAct && <input type="radio" name="package" checked={on} onChange={() => { setPick(k); setError(""); }} className="h-5 w-5 accent-blue-600" />}
                      {PACKAGE_NAME[k]}
                    </span>
                    <span className="text-[15px] font-semibold tabular-nums text-slate-900">{money(own.reduce((a, l) => a + lineTotalCents(l), 0))}</span>
                  </span>
                  <ul className="mt-2 space-y-1.5 text-[14px] text-slate-600">
                    {own.map((l) => (
                      <li key={l.id}>
                        <span className="font-medium text-slate-800">{l.name}</span>
                        {l.description && <span className="block whitespace-pre-wrap text-[13px] text-slate-500">{l.description}</span>}
                      </li>
                    ))}
                  </ul>
                  {canAct && <span className="mt-3 block text-[12.5px] text-slate-500">Quote total with this package: <strong className="tabular-nums text-slate-800">{money(perPackage[k]?.totalCents ?? 0)}</strong></span>}
                </label>
              );
            })}
          </div>
        </fieldset>
      )}

      {optional.length > 0 && (canAct || optional.some((l) => l.selected)) && (
        <fieldset>
          <legend className="mb-2 text-[13px] font-semibold uppercase tracking-wide text-slate-500">{canAct ? "Optional add-ons (tick any you want)" : "Add-ons chosen"}</legend>
          <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
            {optional.map((l) => {
              if (!canAct && !l.selected) return null;
              return (
                <li key={l.id}>
                  <label className={`flex items-start gap-3 p-4 ${canAct ? "cursor-pointer" : ""}`}>
                    {canAct && (
                      <input
                        type="checkbox"
                        checked={ticked.has(l.id)}
                        onChange={(e) => setTicked((p) => { const n = new Set(p); if (e.target.checked) n.add(l.id); else n.delete(l.id); return n; })}
                        className="mt-0.5 h-5 w-5 shrink-0 accent-blue-600"
                      />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-medium text-slate-900">{l.name}</span>
                      {l.description && <span className="block whitespace-pre-wrap text-[13.5px] text-slate-500">{l.description}</span>}
                    </span>
                    <span className="shrink-0 text-[15px] font-semibold tabular-nums text-slate-900">{canAct && "+ "}{money(lineTotalCents(l))}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </fieldset>
      )}

      <section aria-label="Total" className="rounded-2xl border border-slate-200 bg-white p-4">
        <dl className="space-y-1.5 text-[15px]">
          <Sum k="Subtotal" v={money(totals.subtotalCents)} />
          {totals.discountCents > 0 && <Sum k="Discount" v={`- ${money(totals.discountCents)}`} />}
          <Sum k="HST (13%)" v={money(totals.taxCents)} />
          <div className="flex items-baseline justify-between border-t border-slate-200 pt-2">
            <dt className="text-[16px] font-semibold text-slate-900">Total</dt>
            <dd className="text-[26px] font-bold tabular-nums text-slate-900" aria-live="polite">{money(totals.totalCents)}</dd>
          </div>
          {totals.depositCents > 0 && <Sum k="Deposit to book" v={money(totals.depositCents)} />}
        </dl>
        {needPackage && canAct && <p className="mt-2 text-[13.5px] text-amber-700">Choose a package above to see your full total.</p>}
      </section>

      {canAct && mode === "idle" && (
        <section aria-label="Approve this quote" className="rounded-2xl border-2 border-blue-600 bg-white p-4 sm:p-5">
          <h2 className="text-[18px] font-semibold text-slate-900">Approve this quote</h2>
          <p className="mt-0.5 text-[14px] text-slate-600">Type your name and sign with your finger or mouse.</p>
          <label htmlFor="q-name" className="mt-4 block text-[13px] font-medium text-slate-700">Your full name</label>
          <input
            id="q-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
            autoComplete="name"
            placeholder={clientNameHint}
            className="mt-1 h-12 w-full rounded-lg border border-slate-300 bg-white px-3 text-[16px] text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
          <p className="mt-4 text-[13px] font-medium text-slate-700">Signature</p>
          <SignaturePad ref={pad} />
          {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-[14px] text-rose-800">{error}</p>}
          <button
            type="button"
            onClick={approve}
            disabled={busy}
            className="mt-4 flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 text-[17px] font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60"
          >
            {busy && <Loader2 className="h-5 w-5 animate-spin" />}
            Approve for {money(totals.totalCents)}
          </button>
          <p className="mt-2 text-center text-[12.5px] text-slate-500">By approving you accept this quote and the terms below.</p>
          <button type="button" onClick={() => { setMode("changes"); setError(""); }} className="mt-3 block w-full text-center text-[14.5px] font-medium text-slate-600 underline hover:text-slate-900">
            Something not right? Request changes
          </button>
        </section>
      )}

      {canAct && mode === "changes" && (
        <section aria-label="Request changes" className="rounded-2xl border border-slate-300 bg-white p-4 sm:p-5">
          <h2 className="text-[18px] font-semibold text-slate-900">What would you like changed?</h2>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={5}
            maxLength={2000}
            placeholder="For example: please take off the gutter cleaning, and can you start in May?"
            aria-label="What would you like changed"
            className="mt-3 w-full rounded-lg border border-slate-300 bg-white p-3 text-[16px] text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
          {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-[14px] text-rose-800">{error}</p>}
          <button
            type="button"
            onClick={() => (text.trim().length < 3 ? setError("Please tell us what you would like changed.") : void send({ action: "changes", text }, "changes"))}
            disabled={busy}
            className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 text-[16px] font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {busy && <Loader2 className="h-5 w-5 animate-spin" />}
            Send to Prestige View Services
          </button>
          <button type="button" onClick={() => { setMode("idle"); setError(""); }} className="mt-3 block w-full text-center text-[14.5px] font-medium text-slate-600 underline hover:text-slate-900">
            Back to the quote
          </button>
        </section>
      )}
    </div>
  );
}

function LineRow({ l }: { l: PublicLine }) {
  return (
    <li className="flex items-start justify-between gap-3 p-4">
      <div className="min-w-0">
        <p className="text-[15px] font-medium text-slate-900">{l.name}</p>
        {l.description && <p className="whitespace-pre-wrap text-[13.5px] text-slate-500">{l.description}</p>}
        {l.qtyHundredths !== 100 && <p className="text-[13px] text-slate-500">{qty(l.qtyHundredths)} × {money(l.unitPriceCents)}</p>}
      </div>
      <p className="shrink-0 text-[15px] font-semibold tabular-nums text-slate-900">{money(lineTotalCents(l))}</p>
    </li>
  );
}

function Sum({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between">
      <dt className="text-slate-600">{k}</dt>
      <dd className="tabular-nums text-slate-900">{v}</dd>
    </div>
  );
}

/* ---------- signature pad ---------- */

type SignaturePadHandle = { read: () => string | null };
const W = 600;
const H = 200;

/** A small drawing box. `read()` returns a PNG data URL, or null when nothing meaningful was drawn. */
function SignaturePad({ ref }: { ref: React.Ref<SignaturePadHandle> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const ink = useRef(0);
  const [empty, setEmpty] = useState(true);

  const reset = () => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ink.current = 0;
    setEmpty(true);
  };
  useEffect(reset, []);

  useImperativeHandle(ref, () => ({ read: () => (ink.current < 60 || !canvas.current ? null : canvas.current.toDataURL("image/png")) }), []);

  const at = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };

  return (
    <div className="relative mt-1">
      <canvas
        ref={canvas}
        width={W}
        height={H}
        role="img"
        aria-label="Signature box. Draw your signature here."
        className="h-40 w-full touch-none rounded-lg border-2 border-dashed border-slate-300 bg-white"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drawing.current = true;
          last.current = at(e);
        }}
        onPointerMove={(e) => {
          if (!drawing.current || !last.current) return;
          const ctx = e.currentTarget.getContext("2d");
          if (!ctx) return;
          const p = at(e);
          ctx.beginPath();
          ctx.moveTo(last.current.x, last.current.y);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
          ink.current += Math.hypot(p.x - last.current.x, p.y - last.current.y);
          last.current = p;
          if (empty && ink.current >= 60) setEmpty(false);
        }}
        onPointerUp={() => {
          drawing.current = false;
          last.current = null;
        }}
        onPointerCancel={() => {
          drawing.current = false;
          last.current = null;
        }}
      />
      {empty && <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-[15px] text-slate-400">Sign here</span>}
      {!empty && (
        <button type="button" onClick={reset} className="absolute right-2 top-2 inline-flex h-9 items-center gap-1 rounded-md bg-slate-100 px-2.5 text-[13px] font-medium text-slate-700 hover:bg-slate-200">
          <Eraser className="h-3.5 w-3.5" /> Clear
        </button>
      )}
    </div>
  );
}
