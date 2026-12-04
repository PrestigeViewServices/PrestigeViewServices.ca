"use client";

import { useState } from "react";

/**
 * Revenue by month as thin columns. One series, so one colour and no legend:
 * the panel title says what is plotted. Every value is reachable three ways:
 * hover or tap a column, tab to it with the keyboard, or switch to the table.
 * The month still running is drawn lighter so it does not read as a drop.
 */

export type MonthPoint = { month: string; label: string; long: string; cents: number; partial?: boolean };

const BAR = "#3B82F6"; // the admin's blue; checked against the panel surface for contrast

const whole = (cents: number) => `$${Math.round(cents / 100).toLocaleString("en-CA")}`;
function compact(cents: number): string {
  const d = cents / 100;
  if (d >= 1_000_000) return `$${+(d / 1_000_000).toFixed(1)}M`;
  if (d >= 10_000) return `$${Math.round(d / 1000)}K`;
  if (d >= 1000) return `$${+(d / 1000).toFixed(1)}K`;
  return `$${Math.round(d)}`;
}

/** A round number at or above the largest value, and the step between gridlines. */
export function niceScale(maxCents: number): { top: number; step: number } {
  const dollars = Math.max(100, maxCents / 100);
  const rough = dollars / 4;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((v) => v >= rough) ?? 10 * pow;
  return { top: Math.ceil(dollars / step) * step * 100, step: step * 100 };
}

export function RevenueChart({ data }: { data: MonthPoint[] }) {
  const [active, setActive] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const max = Math.max(0, ...data.map((d) => d.cents));
  const { top, step } = niceScale(max);
  const ticks: number[] = [];
  for (let v = 0; v <= top + 1; v += step) ticks.push(v);
  const peak = max > 0 ? data.findIndex((d) => d.cents === max) : -1;
  const total = data.reduce((a, d) => a + d.cents, 0);

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-[12px] text-slate-400">
          <span className="font-semibold tabular-nums text-slate-200">{whole(total)}</span> over these {data.length} months, before tax
        </p>
        <button type="button" onClick={() => setTable((t) => !t)} aria-pressed={table} className="inline-flex h-8 shrink-0 items-center rounded-sm px-2 text-[12px] font-medium text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white">
          {table ? "Show chart" : "Show table"}
        </button>
      </div>

      {table ? (
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b border-white/[0.07] text-left text-[11px] uppercase tracking-wide text-slate-500">
              <th className="py-1.5 font-medium">Month</th>
              <th className="py-1.5 text-right font-medium">Invoiced</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.month} className="border-b border-white/[0.04] last:border-0">
                <td className="py-1.5 text-slate-300">{d.long}{d.partial ? " (so far)" : ""}</td>
                <td className="py-1.5 text-right tabular-nums text-white">{whole(d.cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="flex gap-2" role="group" aria-label="Revenue by month">
          {/* Axis labels */}
          <div className="relative h-[180px] w-9 shrink-0" aria-hidden>
            {ticks.map((t) => (
              <span key={t} className="absolute right-0 translate-y-1/2 text-[10.5px] tabular-nums text-slate-500" style={{ bottom: `${(t / top) * 100}%` }}>{compact(t)}</span>
            ))}
          </div>
          <div className="min-w-0 flex-1">
            <div className="relative h-[180px]">
              {ticks.map((t) => (
                <div key={t} className={`absolute inset-x-0 border-t ${t === 0 ? "border-white/20" : "border-white/[0.06]"}`} style={{ bottom: `${(t / top) * 100}%` }} aria-hidden />
              ))}
              <div className="absolute inset-0 flex items-end">
                {data.map((d, i) => {
                  const h = top > 0 ? (d.cents / top) * 100 : 0;
                  const on = active === i;
                  const tipSide = i < 2 ? "left-0" : i > data.length - 3 ? "right-0" : "left-1/2 -translate-x-1/2";
                  return (
                    <button
                      key={d.month}
                      type="button"
                      className="group relative flex h-full min-w-0 flex-1 items-end justify-center focus:outline-none"
                      aria-label={`${d.long}${d.partial ? " so far" : ""}: ${whole(d.cents)}`}
                      onPointerEnter={() => setActive(i)}
                      onPointerLeave={() => setActive((a) => (a === i ? null : a))}
                      onFocus={() => setActive(i)}
                      onBlur={() => setActive((a) => (a === i ? null : a))}
                      onClick={() => setActive(i)}
                    >
                      {i === peak && active === null && (
                        <span className="pointer-events-none absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-[10.5px] font-medium tabular-nums text-slate-300" style={{ bottom: `calc(${h}% + 4px)` }}>{compact(d.cents)}</span>
                      )}
                      <span
                        className="block w-full max-w-[24px] rounded-t-[4px] transition-[filter] group-focus-visible:ring-2 group-focus-visible:ring-white/70"
                        style={{ height: `${h}%`, minHeight: d.cents > 0 ? 2 : 0, margin: "0 1px", background: BAR, opacity: d.partial ? 0.5 : 1, filter: on ? "brightness(1.25)" : undefined }}
                      />
                      {on && (
                        <span role="status" className={`pointer-events-none absolute z-10 whitespace-nowrap rounded-md border border-white/10 bg-[#0A0E18] px-2 py-1 text-left shadow-lg ${tipSide}`} style={{ bottom: `calc(${Math.min(h, 78)}% + 8px)` }}>
                          <span className="block text-[13px] font-semibold tabular-nums text-white">{whole(d.cents)}</span>
                          <span className="block text-[11px] text-slate-400">{d.long}{d.partial ? ", so far" : ""}</span>
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="mt-1.5 flex" aria-hidden>
              {data.map((d) => (
                <span key={d.month} className="min-w-0 flex-1 text-center text-[10.5px] text-slate-500">{d.label}</span>
              ))}
            </div>
          </div>
        </div>
      )}
      {!table && data.some((d) => d.partial) && <p className="mt-2 text-[11.5px] text-slate-500">The lighter column is this month so far.</p>}
    </div>
  );
}
