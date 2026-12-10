"use client";

import { useState } from "react";
import { money } from "@/lib/crm/format";
import { unpriced } from "@/lib/crm/preset-shared";
import type { PresetChoice } from "@/lib/crm/presets";
import { DIVISIONS, DIVISION_LABEL, REPEAT_LABEL, simpleTotals } from "@/lib/crm/schedule-shared";
import { input, label } from "./styles";

/** What a preset costs, in a few words for the pick list. Never shows $0 as if it were the price. */
function priceWord(p: PresetChoice): string {
  const missing = unpriced(p.lines);
  if (p.lines.length === 0 || missing === p.lines.length) return "price not set";
  const total = money(simpleTotals(p.lines).subtotalCents);
  return missing ? `${total} + ${missing} line${missing === 1 ? "" : "s"} with no price` : total;
}

/**
 * The preset pick on a new job. Choosing one shows what it will put on the
 * job before anything is created: what the client gets, each line with its
 * price, and a clear flag on every line that has no price yet.
 */
export function PresetPick({ presets }: { presets: PresetChoice[] }) {
  const [id, setId] = useState("");
  const p = presets.find((x) => x.id === id) ?? null;
  const missing = p ? unpriced(p.lines) : 0;
  return (
    <div>
      <label className={label} htmlFor="new-job-preset">Start from a preset</label>
      <select id="new-job-preset" name="presetId" className={input} value={id} onChange={(e) => setId(e.target.value)}>
        <option value="">Blank job (no preset)</option>
        {DIVISIONS.filter((d) => presets.some((x) => x.division === d)).map((d) => (
          <optgroup key={d} label={DIVISION_LABEL[d]}>
            {presets.filter((x) => x.division === d).map((x) => (
              <option key={x.id} value={x.id}>{x.name} · {priceWord(x)}</option>
            ))}
          </optgroup>
        ))}
      </select>
      {p && (
        <div className="mt-2 rounded-lg border border-white/[0.08] bg-white/[0.015] p-3" aria-live="polite">
          <p className="text-[13.5px] font-semibold text-white">
            {p.name}
            <span className="ml-2 text-[12px] font-normal text-slate-400">{p.kind === "recurring" ? (REPEAT_LABEL[p.repeat ?? "weekly"] ?? "Repeats") : "One time"}</span>
          </p>
          {p.description && <p className="mt-0.5 text-[13px] text-slate-300">{p.description}</p>}
          <ul className="mt-2 divide-y divide-white/[0.05] border-y border-white/[0.05]">
            {p.lines.map((l, i) => (
              <li key={i} className="flex items-start justify-between gap-3 py-1.5 text-[13px]">
                <span className="min-w-0">
                  <span className="block text-slate-100">{l.name}</span>
                  {l.description && <span className="block text-[12px] text-slate-500">{l.description}</span>}
                </span>
                {l.unitPriceCents === 0 ? (
                  <span className="shrink-0 rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[11.5px] font-medium text-amber-200">No price yet</span>
                ) : (
                  <span className="shrink-0 tabular-nums text-slate-100">{money(l.unitPriceCents)}</span>
                )}
              </li>
            ))}
          </ul>
          {missing > 0 ? (
            <p className="mt-2 text-[12.5px] text-amber-200">
              {missing === p.lines.length ? "No price is on file for this service" : `No price is on file for ${missing} of these lines`}, so {missing === 1 ? "it starts" : "they start"} at $0.00. You type the price on the next screen. Nothing is guessed.
            </p>
          ) : (
            <p className="mt-2 text-[12.5px] text-slate-400">Before tax: {money(simpleTotals(p.lines).subtotalCents)}. You can change any price on the next screen.</p>
          )}
          {(p.checklist.length > 0 || p.instructions) && (
            <p className="mt-1 text-[12px] text-slate-500">
              Also fills in {[p.checklist.length ? `a crew checklist of ${p.checklist.length}` : "", p.instructions ? "crew instructions" : ""].filter(Boolean).join(" and ")}.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
