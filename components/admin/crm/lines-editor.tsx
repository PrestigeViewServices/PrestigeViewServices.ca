"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { money } from "@/lib/crm/format";
import { centsToInput, parseMoney, parseQty, qtyToInput } from "@/lib/crm/quote-math";
import { CATEGORY_LABEL, type CatalogCategory } from "@/lib/crm/quote-shared";
import { simpleTotals, type WorkLineInput } from "@/lib/crm/schedule-shared";
import { input, label } from "./styles";

export type LineRow = { key: number; name: string; description: string; qty: string; price: string; costCents: number; taxable: boolean };
export type LineChoice = { id: string; name: string; description: string | null; category: string; unitPriceCents: number; unitCostCents: number; taxable: boolean };
type StoredLine = { name: string; description: string | null; qtyHundredths: number; unitPriceCents: number; unitCostCents: number; taxable: boolean };

let nextKey = 1;
export const toLineRows = (lines: StoredLine[]): LineRow[] =>
  lines.map((l) => ({ key: nextKey++, name: l.name, description: l.description ?? "", qty: qtyToInput(l.qtyHundredths), price: centsToInput(l.unitPriceCents), costCents: l.unitCostCents, taxable: l.taxable }));

/** Money typed by a person, allowing a leading minus for a discount line. */
function signedMoney(raw: string): number | null {
  const t = raw.trim();
  const neg = t.startsWith("-");
  const v = parseMoney(neg ? t.slice(1) : t);
  return v == null ? null : neg ? -v : v;
}

/** What the rows mean, in the shape the server checks. Rows with nothing typed are dropped. */
export function rowsToLines(rows: LineRow[]): WorkLineInput[] {
  return rows
    .filter((r) => r.name.trim() || r.price.trim())
    .map((r) => ({ name: r.name.trim(), description: r.description, qtyHundredths: parseQty(r.qty) ?? 0, unitPriceCents: signedMoney(r.price) ?? 0, unitCostCents: r.costCents, taxable: r.taxable }));
}

/**
 * Line items for a job or a visit: name, quantity, price, HST or not. Add
 * from the price list or type a line in. Totals use the same arithmetic as
 * the server. Controlled: the parent holds the rows and saves them.
 */
export function LinesEditor({ rows, onChange, catalog, showCost, flagUnpriced = false }: { rows: LineRow[]; onChange: (rows: LineRow[]) => void; catalog: LineChoice[]; showCost: boolean; /** point out named lines still at $0 (jobs and visits, where a preset can leave a price empty) */ flagUnpriced?: boolean }) {
  const set = (key: number, patch: Partial<LineRow>) => onChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const move = (i: number, by: number) => {
    const j = i + by;
    if (j < 0 || j >= rows.length) return;
    const next = [...rows];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const blank = (): LineRow => ({ key: nextKey++, name: "", description: "", qty: "1", price: "", costCents: 0, taxable: true });
  const addFromList = (id: string) => {
    const c = catalog.find((x) => x.id === id);
    if (!c) return;
    onChange([...rows, { key: nextKey++, name: c.name, description: c.description ?? "", qty: "1", price: centsToInput(c.unitPriceCents), costCents: c.unitCostCents, taxable: c.taxable }]);
  };
  const totals = simpleTotals(rowsToLines(rows));
  /** A named line with no price: easy to miss, and it would go on the job at $0. */
  const noPrice = (r: LineRow) => flagUnpriced && !!r.name.trim() && (signedMoney(r.price) ?? 0) === 0;
  const unpricedCount = rows.filter(noPrice).length;
  const byCategory = new Map<string, LineChoice[]>();
  for (const c of catalog) byCategory.set(c.category, [...(byCategory.get(c.category) ?? []), c]);

  return (
    <div>
      {rows.length === 0 && <p className="rounded-md border border-dashed border-white/10 p-3 text-[13px] text-slate-500">No lines yet. Add one from the price list or type one in.</p>}
      <ul className="space-y-2">
        {rows.map((r, i) => (
          <li key={r.key} className="rounded-lg border border-white/[0.07] bg-white/[0.015] p-2.5">
            <div className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[1fr_84px_110px_auto]">
              <input aria-label={`Line ${i + 1} name`} className={`${input} col-span-2 sm:col-span-1`} value={r.name} onChange={(e) => set(r.key, { name: e.target.value })} placeholder="What is being done" />
              <input aria-label={`Line ${i + 1} quantity`} className={input} inputMode="decimal" value={r.qty} onChange={(e) => set(r.key, { qty: e.target.value })} placeholder="Qty" />
              <input aria-label={`Line ${i + 1} price`} className={`${input} ${noPrice(r) ? "border-amber-400/60" : ""}`} inputMode="decimal" value={r.price} onChange={(e) => set(r.key, { price: e.target.value })} placeholder="Price each" />
              <div className="col-span-2 flex items-center justify-between gap-1 sm:col-span-1 sm:justify-end">
                <label className="flex h-10 items-center gap-1.5 px-1 text-[12px] text-slate-400">
                  <input type="checkbox" className="h-4 w-4 accent-blue-500" checked={r.taxable} onChange={(e) => set(r.key, { taxable: e.target.checked })} /> HST
                </label>
                <div className="flex items-center">
                  <button type="button" aria-label={`Move line ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)} className="grid h-10 w-9 place-items-center rounded text-slate-500 hover:bg-white/[0.06] hover:text-white disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
                  <button type="button" aria-label={`Move line ${i + 1} down`} disabled={i === rows.length - 1} onClick={() => move(i, 1)} className="grid h-10 w-9 place-items-center rounded text-slate-500 hover:bg-white/[0.06] hover:text-white disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
                  <button type="button" aria-label={`Remove line ${i + 1}`} onClick={() => onChange(rows.filter((x) => x.key !== r.key))} className="grid h-10 w-9 place-items-center rounded text-slate-500 hover:bg-rose-500/15 hover:text-rose-200"><Trash2 className="h-4 w-4" /></button>
                </div>
              </div>
            </div>
            <input aria-label={`Line ${i + 1} details`} className={`${input} mt-2 h-9 text-[13px]`} value={r.description} onChange={(e) => set(r.key, { description: e.target.value })} placeholder="Details (optional)" />
            {noPrice(r) && <p className="mt-1.5 text-[12px] text-amber-200">No price yet: this line is at $0.00. Type the price each.</p>}
          </li>
        ))}
      </ul>

      <div className="mt-3 flex flex-wrap items-end gap-2">
        {catalog.length > 0 && (
          <div className="min-w-0 flex-1 sm:max-w-xs">
            <label className={label} htmlFor="crm-line-pick">Add from the price list</label>
            <select id="crm-line-pick" className={input} value="" onChange={(e) => addFromList(e.target.value)}>
              <option value="">Choose a service…</option>
              {[...byCategory.entries()].map(([cat, items]) => (
                <optgroup key={cat} label={CATEGORY_LABEL[cat as CatalogCategory] ?? cat}>
                  {items.map((c) => <option key={c.id} value={c.id}>{c.name} · {money(c.unitPriceCents)}</option>)}
                </optgroup>
              ))}
            </select>
          </div>
        )}
        <button type="button" onClick={() => onChange([...rows, blank()])} className="inline-flex h-10 items-center gap-1.5 rounded-sm border border-white/[0.09] bg-white/[0.02] px-3 text-[13px] font-medium text-slate-300 hover:bg-white/[0.06] hover:text-white">
          <Plus className="h-4 w-4" /> Blank line
        </button>
      </div>

      {unpricedCount > 0 && (
        <p role="status" className="mt-3 rounded-md border border-amber-400/25 bg-amber-400/[0.07] px-2.5 py-1.5 text-[12.5px] text-amber-100">
          {unpricedCount === 1 ? "1 line has no price yet" : `${unpricedCount} lines have no price yet`}, so the total below is too low. Fill in each price before this is billed.
        </p>
      )}
      <dl className="mt-3 space-y-1 border-t border-white/[0.08] pt-3 text-[14px]">
        <div className="flex justify-between"><dt className="text-slate-400">Before tax</dt><dd className="tabular-nums text-slate-100">{money(totals.subtotalCents)}</dd></div>
        <div className="flex justify-between"><dt className="text-slate-400">HST 13%</dt><dd className="tabular-nums text-slate-100">{money(totals.taxCents)}</dd></div>
        <div className="flex items-baseline justify-between"><dt className="font-semibold text-white">Total</dt><dd className="text-[18px] font-semibold tabular-nums text-white">{money(totals.totalCents)}</dd></div>
        {showCost && totals.costCents > 0 && (
          <div className="flex justify-between text-[12.5px]"><dt className="text-slate-500">Expected gross profit</dt><dd className="tabular-nums text-emerald-300">{money(totals.subtotalCents - totals.costCents)}</dd></div>
        )}
      </dl>
    </div>
  );
}
