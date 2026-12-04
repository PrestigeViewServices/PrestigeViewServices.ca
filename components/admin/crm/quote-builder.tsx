"use client";

import { useActionState, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowDown, ArrowUp, CheckCircle2, Loader2, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { saveQuoteAction } from "@/app/admin/crm/quote-actions";
import { money, oneLineAddress } from "@/lib/crm/format";
import {
  PACKAGE_KEYS,
  bpToInput,
  centsToInput,
  lineTotalCents,
  packageTotals,
  packagesIn,
  parseMoney,
  parsePercent,
  parseQty,
  qtyToInput,
  quoteTotals,
  type MathLine,
  type PackageKey,
} from "@/lib/crm/quote-math";
import { CATEGORY_LABEL, PACKAGE_LABEL, type CatalogCategory } from "@/lib/crm/quote-shared";
import { hint, input, label, textarea } from "./styles";

type Mode = "item" | "optional" | PackageKey;

export type BuilderLine = {
  catalogItemId: string | null;
  name: string;
  description: string | null;
  qtyHundredths: number;
  unitPriceCents: number;
  unitCostCents: number;
  taxable: boolean;
  kind: string;
  packageKey: string | null;
  selected: boolean;
};

export type BuilderQuote = {
  title: string;
  propertyId: string | null;
  message: string | null;
  internalNotes: string | null;
  terms: string | null;
  discountKind: string;
  discountValue: number;
  depositKind: string;
  depositValue: number;
  selectedPackage: string | null;
  validUntil: string | null;
  followUpsOn: boolean;
  lines: BuilderLine[];
};

export type CatalogChoice = { id: string; name: string; description: string | null; category: string; unitPriceCents: number; unitCostCents: number; unit: string | null; taxable: boolean };

type Row = {
  key: number;
  catalogItemId: string | null;
  name: string;
  description: string;
  qty: string;
  price: string;
  costCents: number;
  taxable: boolean;
  mode: Mode;
  selected: boolean;
};

const MODE_LABEL: Record<Mode, string> = {
  item: "Always included",
  optional: "Optional add-on",
  good: "Package: Good",
  better: "Package: Better",
  best: "Package: Best",
};

let nextKey = 1;
const toRow = (l: BuilderLine): Row => ({
  key: nextKey++,
  catalogItemId: l.catalogItemId,
  name: l.name,
  description: l.description ?? "",
  qty: qtyToInput(l.qtyHundredths),
  price: centsToInput(l.unitPriceCents),
  costCents: l.unitCostCents,
  taxable: l.taxable,
  mode: l.kind === "package" && PACKAGE_KEYS.includes(l.packageKey as PackageKey) ? (l.packageKey as PackageKey) : l.kind === "optional" ? "optional" : "item",
  selected: l.selected,
});

const adjValue = (kind: string, value: number) => (kind === "percent" ? bpToInput(value) : kind === "amount" ? centsToInput(value) : "");

/**
 * The quote editor. Totals update as you type, using the same arithmetic the
 * server uses. Nothing is saved until "Save quote" is pressed; while there
 * are unsaved changes the side panel (send, approve) is locked so an old
 * version can never be sent by accident.
 */
export function QuoteBuilder({
  quoteId,
  initial,
  properties,
  catalog,
  showCost,
  side,
}: {
  quoteId: string;
  initial: BuilderQuote;
  properties: { id: string; streetAddress: string; street2: string | null; city: string }[];
  catalog: CatalogChoice[];
  /** Owners see cost and margin. */
  showCost: boolean;
  /** Send, approve and the rest. Locked while there are unsaved changes. */
  side: React.ReactNode;
}) {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>(() => initial.lines.map(toRow));
  const [f, setF] = useState(() => ({
    title: initial.title,
    propertyId: initial.propertyId ?? "",
    message: initial.message ?? "",
    internalNotes: initial.internalNotes ?? "",
    terms: initial.terms ?? "",
    discountKind: initial.discountKind,
    discount: adjValue(initial.discountKind, initial.discountValue),
    depositKind: initial.depositKind,
    deposit: adjValue(initial.depositKind, initial.depositValue),
    selectedPackage: initial.selectedPackage ?? "",
    validUntil: initial.validUntil ?? "",
    followUpsOn: initial.followUpsOn,
  }));
  const [dirty, setDirty] = useState(false);
  const [state, formAction] = useActionState(saveQuoteAction, null);
  const [pending, start] = useTransition();
  const sentRef = useRef(false);

  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => {
    setF((p) => ({ ...p, [k]: v }));
    setDirty(true);
  };
  const edit = (key: number, patch: Partial<Row>) => {
    setRows((p) => p.map((r) => (r.key === key ? { ...r, ...patch } : r)));
    setDirty(true);
  };
  const move = (i: number, by: number) => {
    setRows((p) => {
      const j = i + by;
      if (j < 0 || j >= p.length) return p;
      const next = [...p];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
    setDirty(true);
  };
  const add = (c?: CatalogChoice) => {
    setRows((p) => [
      ...p,
      { key: nextKey++, catalogItemId: c?.id ?? null, name: c?.name ?? "", description: c?.description ?? "", qty: "1", price: c ? centsToInput(c.unitPriceCents) : "", costCents: c?.unitCostCents ?? 0, taxable: c?.taxable ?? true, mode: "item", selected: false },
    ]);
    setDirty(true);
  };

  // Everything below is derived from what is typed, on every keystroke.
  const built = useMemo(() => {
    const problems: string[] = [];
    const lines = rows.map((r, i) => {
      const qty = parseQty(r.qty);
      const price = parseMoney(r.price);
      if (!r.name.trim()) problems.push(`Line ${i + 1} needs a name`);
      if (qty === null) problems.push(`Line ${i + 1}: the quantity is not a number above zero`);
      if (price === null) problems.push(`Line ${i + 1}: the price is not a number`);
      return {
        catalogItemId: r.catalogItemId,
        name: r.name.trim(),
        description: r.description.trim(),
        qtyHundredths: qty ?? 0,
        unitPriceCents: price ?? 0,
        unitCostCents: r.costCents,
        taxable: r.taxable,
        kind: r.mode === "item" || r.mode === "optional" ? r.mode : "package",
        packageKey: r.mode === "item" || r.mode === "optional" ? null : r.mode,
        selected: r.mode === "optional" ? r.selected : false,
      };
    });
    const adj = (kind: string, raw: string, what: string) => {
      if (kind === "none") return 0;
      const v = kind === "percent" ? parsePercent(raw) : parseMoney(raw);
      if (v === null) problems.push(kind === "percent" ? `The ${what} percent must be a number from 0 to 100` : `The ${what} amount is not a number`);
      return v ?? 0;
    };
    const discountValue = adj(f.discountKind, f.discount, "discount");
    const depositValue = adj(f.depositKind, f.deposit, "deposit");
    if (!f.title.trim()) problems.push("Give the quote a title");
    const packages = packagesIn(lines as MathLine[]);
    const selectedPackage = packages.includes(f.selectedPackage as PackageKey) ? (f.selectedPackage as PackageKey) : null;
    const terms = { discountKind: f.discountKind, discountValue, depositKind: f.depositKind, depositValue, selectedPackage };
    return {
      problems,
      packages,
      totals: quoteTotals(lines as MathLine[], terms),
      perPackage: packageTotals(lines as MathLine[], terms),
      payload: {
        title: f.title.trim(),
        propertyId: f.propertyId,
        message: f.message,
        internalNotes: f.internalNotes,
        terms: f.terms,
        discountKind: f.discountKind,
        discountValue,
        depositKind: f.depositKind,
        depositValue,
        selectedPackage,
        validUntil: f.validUntil,
        followUpsOn: f.followUpsOn,
        lines,
      },
    };
  }, [rows, f]);

  const save = () => {
    if (pending || built.problems.length) return;
    const fd = new FormData();
    fd.set("id", quoteId);
    fd.set("payload", JSON.stringify(built.payload));
    sentRef.current = true;
    start(() => formAction(fd));
  };

  // A save that worked clears the "unsaved" flag and refreshes the side panel.
  useEffect(() => {
    if (!sentRef.current || pending || !state) return;
    sentRef.current = false;
    if (state.ok) {
      setDirty(false);
      router.refresh();
    }
  }, [state, pending, router]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const t = built.totals;
  const marginPct = t.subtotalCents - t.discountCents > 0 ? Math.round((t.marginCents / (t.subtotalCents - t.discountCents)) * 100) : null;
  const groups = useMemo(() => {
    const by = new Map<string, CatalogChoice[]>();
    for (const c of catalog) by.set(c.category, [...(by.get(c.category) ?? []), c]);
    return [...by.entries()];
  }, [catalog]);
  const small = "h-10 w-full rounded-md border border-white/[0.09] bg-[#0A0E18] px-2.5 text-[14px] text-slate-100 placeholder:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60";

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-5">
        <section className="rounded-xl border border-white/[0.07] bg-[#0E1322] p-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="qb-title" className={label}>Quote title (the client sees this)</label>
              <input id="qb-title" value={f.title} onChange={(e) => set("title", e.target.value)} maxLength={140} className={input} />
            </div>
            {properties.length > 0 && (
              <div>
                <label htmlFor="qb-property" className={label}>Property</label>
                <select id="qb-property" value={f.propertyId} onChange={(e) => set("propertyId", e.target.value)} className={input}>
                  <option value="">Not set</option>
                  {properties.map((p) => (
                    <option key={p.id} value={p.id}>{oneLineAddress(p)}</option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label htmlFor="qb-valid" className={label}>Good until</label>
              <input id="qb-valid" type="date" value={f.validUntil} onChange={(e) => set("validUntil", e.target.value)} className={input} />
              <p className={hint}>After this day the client can no longer approve it. Empty means no expiry.</p>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="qb-message" className={label}>Message to the client</label>
              <textarea id="qb-message" rows={3} value={f.message} onChange={(e) => set("message", e.target.value)} maxLength={3000} placeholder="Thanks for having us out. Here is what we talked about." className={textarea} />
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-white/[0.07] bg-[#0E1322]">
          <div className="border-b border-white/[0.06] px-4 py-3">
            <h2 className="text-[13px] font-semibold text-slate-100">Lines</h2>
            <p className="mt-0.5 text-[11.5px] text-slate-500">
              Optional add-ons are boxes the client can tick. Package lines let them choose Good, Better or Best.
            </p>
          </div>
          {rows.length === 0 && <p className="px-4 py-6 text-center text-[13px] text-slate-500">No lines yet. Add one from the price list below.</p>}
          <ul className="divide-y divide-white/[0.05]">
            {rows.map((r, i) => {
              const qty = parseQty(r.qty);
              const price = parseMoney(r.price);
              const total = qty !== null && price !== null ? lineTotalCents({ qtyHundredths: qty, unitPriceCents: price }) : null;
              return (
                <li key={r.key} className="space-y-2 p-3 sm:p-4">
                  <div className="flex items-start gap-2">
                    <input
                      value={r.name}
                      onChange={(e) => edit(r.key, { name: e.target.value })}
                      maxLength={160}
                      placeholder="What is it"
                      aria-label={`Line ${i + 1} name`}
                      className={cn(small, "font-medium", !r.name.trim() && "border-rose-500/50")}
                    />
                    <div className="flex shrink-0">
                      <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up" className="flex h-10 w-8 items-center justify-center text-slate-500 hover:text-white disabled:opacity-30">
                        <ArrowUp className="h-4 w-4" />
                      </button>
                      <button type="button" onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label="Move down" className="flex h-10 w-8 items-center justify-center text-slate-500 hover:text-white disabled:opacity-30">
                        <ArrowDown className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRows((p) => p.filter((x) => x.key !== r.key));
                          setDirty(true);
                        }}
                        aria-label={`Remove line ${i + 1}`}
                        className="flex h-10 w-8 items-center justify-center text-slate-500 hover:text-rose-300"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <textarea
                    value={r.description}
                    onChange={(e) => edit(r.key, { description: e.target.value })}
                    rows={r.description.length > 90 ? 3 : 1}
                    maxLength={1000}
                    placeholder="Description (optional)"
                    aria-label={`Line ${i + 1} description`}
                    className={cn(textarea, "text-[13px]")}
                  />
                  <div className="grid grid-cols-[72px_1fr] gap-2 sm:grid-cols-[80px_120px_1fr_auto] sm:items-center">
                    <input value={r.qty} onChange={(e) => edit(r.key, { qty: e.target.value })} inputMode="decimal" aria-label={`Line ${i + 1} quantity`} placeholder="Qty" className={cn(small, "text-right tabular-nums", qty === null && "border-rose-500/50")} />
                    <div className="relative">
                      <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[13px] text-slate-500">$</span>
                      <input value={r.price} onChange={(e) => edit(r.key, { price: e.target.value })} inputMode="decimal" aria-label={`Line ${i + 1} price each`} placeholder="0.00" className={cn(small, "pl-6 text-right tabular-nums", price === null && "border-rose-500/50")} />
                    </div>
                    <select value={r.mode} onChange={(e) => edit(r.key, { mode: e.target.value as Mode })} aria-label={`Line ${i + 1} type`} className={cn(small, "col-span-2 sm:col-span-1")}>
                      {(Object.keys(MODE_LABEL) as Mode[]).map((m) => (
                        <option key={m} value={m}>{MODE_LABEL[m]}</option>
                      ))}
                    </select>
                    <p className="col-span-2 text-right text-[14px] font-semibold tabular-nums text-white sm:col-span-1 sm:min-w-[90px]">{total === null ? "?" : money(total)}</p>
                  </div>
                  <div className="flex flex-wrap gap-x-5 gap-y-1">
                    <label className="flex min-h-8 items-center gap-2 text-[12.5px] text-slate-300">
                      <input type="checkbox" checked={r.taxable} onChange={(e) => edit(r.key, { taxable: e.target.checked })} className="h-4 w-4 accent-blue-500" />
                      HST
                    </label>
                    {r.mode === "optional" && (
                      <label className="flex min-h-8 items-center gap-2 text-[12.5px] text-slate-300">
                        <input type="checkbox" checked={r.selected} onChange={(e) => edit(r.key, { selected: e.target.checked })} className="h-4 w-4 accent-blue-500" />
                        Ticked to start with
                      </label>
                    )}
                    {showCost && r.costCents > 0 && price !== null && price > 0 && (
                      <span className="flex min-h-8 items-center text-[12px] text-slate-500">
                        Cost {money(r.costCents)} each · {Math.round(((price - r.costCents) / price) * 100)}% margin
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-col gap-2 border-t border-white/[0.06] p-3 sm:flex-row sm:p-4">
            {catalog.length > 0 && (
              <select
                value=""
                onChange={(e) => {
                  const c = catalog.find((x) => x.id === e.target.value);
                  if (c) add(c);
                }}
                aria-label="Add from the price list"
                className={cn(small, "sm:max-w-xs")}
              >
                <option value="">Add from the price list…</option>
                {groups.map(([cat, items]) => (
                  <optgroup key={cat} label={CATEGORY_LABEL[cat as CatalogCategory] ?? "Other"}>
                    {items.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} · {money(c.unitPriceCents)}
                        {c.unit ? ` / ${c.unit}` : ""}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            )}
            <button type="button" onClick={() => add()} className="inline-flex h-10 items-center justify-center gap-1.5 rounded-md border border-white/[0.09] bg-white/[0.02] px-3 text-[13px] font-medium text-slate-300 hover:bg-white/[0.06] hover:text-white">
              <Plus className="h-3.5 w-3.5" /> Blank line
            </button>
          </div>
        </section>

        <section className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-4 rounded-xl border border-white/[0.07] bg-[#0E1322] p-4">
            <div>
              <span className={label}>Discount</span>
              <div className="grid grid-cols-[1fr_110px] gap-2">
                <select value={f.discountKind} onChange={(e) => set("discountKind", e.target.value)} aria-label="Discount type" className={small}>
                  <option value="none">No discount</option>
                  <option value="percent">Percent off</option>
                  <option value="amount">Dollars off</option>
                </select>
                {f.discountKind !== "none" && (
                  <input value={f.discount} onChange={(e) => set("discount", e.target.value)} inputMode="decimal" aria-label="Discount value" placeholder={f.discountKind === "percent" ? "10" : "50.00"} className={cn(small, "text-right tabular-nums")} />
                )}
              </div>
            </div>
            <div>
              <span className={label}>Deposit to book the work</span>
              <div className="grid grid-cols-[1fr_110px] gap-2">
                <select value={f.depositKind} onChange={(e) => set("depositKind", e.target.value)} aria-label="Deposit type" className={small}>
                  <option value="none">No deposit</option>
                  <option value="percent">Percent of the total</option>
                  <option value="amount">Dollar amount</option>
                </select>
                {f.depositKind !== "none" && (
                  <input value={f.deposit} onChange={(e) => set("deposit", e.target.value)} inputMode="decimal" aria-label="Deposit value" placeholder={f.depositKind === "percent" ? "25" : "100.00"} className={cn(small, "text-right tabular-nums")} />
                )}
              </div>
              <p className={hint}>Shown on the quote. Card payments arrive with invoices; until then collect it by e-transfer.</p>
            </div>
            {built.packages.length > 0 && (
              <div>
                <label htmlFor="qb-package" className={label}>Package picked</label>
                <select id="qb-package" value={built.payload.selectedPackage ?? ""} onChange={(e) => set("selectedPackage", e.target.value)} className={small}>
                  <option value="">Client chooses</option>
                  {built.packages.map((k) => (
                    <option key={k} value={k}>
                      {PACKAGE_LABEL[k]} · {money(built.perPackage[k]?.totalCents ?? 0)}
                    </option>
                  ))}
                </select>
                <p className={hint}>Leave on &quot;Client chooses&quot; when sending. Set it yourself only if they told you by phone.</p>
              </div>
            )}
            <label className="flex min-h-9 items-center gap-2 text-[13px] text-slate-200">
              <input type="checkbox" checked={f.followUpsOn} onChange={(e) => set("followUpsOn", e.target.checked)} className="h-4 w-4 accent-blue-500" />
              Allow automatic follow-ups on this quote
            </label>
          </div>

          <div className="rounded-xl border border-white/[0.07] bg-[#0E1322] p-4">
            <dl className="space-y-1.5 text-[14px]">
              <Line k="Subtotal" v={money(t.subtotalCents)} />
              {t.discountCents > 0 && <Line k="Discount" v={`- ${money(t.discountCents)}`} />}
              <Line k="HST 13%" v={money(t.taxCents)} />
              <div className="flex items-baseline justify-between border-t border-white/[0.08] pt-2">
                <dt className="font-semibold text-white">Total</dt>
                <dd className="text-[22px] font-semibold tabular-nums text-white">{money(t.totalCents)}</dd>
              </div>
              {t.depositCents > 0 && <Line k="Deposit" v={money(t.depositCents)} />}
            </dl>
            {built.packages.length > 0 && !built.payload.selectedPackage && (
              <p className="mt-2 text-[12px] text-slate-500">
                No package picked yet, so package lines are not in this total.{" "}
                {built.packages.map((k) => `${PACKAGE_LABEL[k]} ${money(built.perPackage[k]?.totalCents ?? 0)}`).join(" · ")}
              </p>
            )}
            {showCost && (
              <dl className="mt-3 space-y-1 border-t border-white/[0.06] pt-3 text-[12.5px]">
                <Line k="Your cost" v={money(t.costCents)} dim />
                <div className="flex justify-between">
                  <dt className="text-slate-500">Gross profit</dt>
                  <dd className={cn("tabular-nums", marginPct !== null && marginPct < 40 ? "text-amber-300" : "text-emerald-300")}>
                    {money(t.marginCents)}
                    {marginPct !== null && ` (${marginPct}%)`}
                  </dd>
                </div>
                {t.costCents === 0 && <p className="text-slate-600">Add costs in the price list to see real margin.</p>}
              </dl>
            )}
          </div>
        </section>

        <section className="grid gap-4 rounded-xl border border-white/[0.07] bg-[#0E1322] p-4 sm:grid-cols-2">
          <div>
            <label htmlFor="qb-terms" className={label}>Terms (the client sees these)</label>
            <textarea id="qb-terms" rows={4} value={f.terms} onChange={(e) => set("terms", e.target.value)} maxLength={3000} className={textarea} />
          </div>
          <div>
            <label htmlFor="qb-internal" className={label}>Internal notes (never shown to the client)</label>
            <textarea id="qb-internal" rows={4} value={f.internalNotes} onChange={(e) => set("internalNotes", e.target.value)} maxLength={4000} className={textarea} />
          </div>
        </section>

        <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-3 rounded-xl border border-white/[0.1] bg-[#111830]/95 p-3 shadow-lg backdrop-blur">
          <button type="button" onClick={save} disabled={pending || built.problems.length > 0 || !dirty} className="inline-flex h-10 items-center gap-1.5 rounded-sm bg-primary px-4 text-[13.5px] font-semibold text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50">
            {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Save quote
          </button>
          <p role="status" className="min-w-0 flex-1 text-[12.5px]">
            {built.problems.length > 0 ? (
              <span className="flex items-start gap-1.5 text-rose-300">
                <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0" /> {built.problems[0]}
              </span>
            ) : dirty ? (
              <span className="text-amber-200">Unsaved changes</span>
            ) : state && !state.ok ? (
              <span className="flex items-start gap-1.5 text-rose-300">
                <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0" /> {state.message}
              </span>
            ) : state?.ok ? (
              <span className="flex items-center gap-1.5 text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" /> Saved
              </span>
            ) : (
              <span className="text-slate-500">All changes saved</span>
            )}
          </p>
          <span className="text-[15px] font-semibold tabular-nums text-white">{money(t.totalCents)}</span>
        </div>
      </div>

      <div className="relative min-w-0">
        <div className={cn("space-y-5", dirty && "pointer-events-none select-none opacity-40")} inert={dirty}>
          {side}
        </div>
        {dirty && (
          <p className="absolute inset-x-0 top-3 mx-auto w-fit rounded-md border border-amber-400/30 bg-[#1b1a10] px-3 py-2 text-[12.5px] text-amber-200 shadow">
            Save your changes before sending or approving.
          </p>
        )}
      </div>
    </div>
  );
}

function Line({ k, v, dim = false }: { k: string; v: string; dim?: boolean }) {
  return (
    <div className="flex justify-between">
      <dt className={dim ? "text-slate-500" : "text-slate-400"}>{k}</dt>
      <dd className={cn("tabular-nums", dim ? "text-slate-300" : "text-slate-100")}>{v}</dd>
    </div>
  );
}
