/**
 * Quote arithmetic. PURE (no database, no clock), so the quote builder in the
 * browser, the server and the tests all get the same numbers.
 *
 * Rules:
 *   - Money is integer cents. Quantities are hundredths (150 = 1.5).
 *   - A line counts when it is a plain item, a ticked optional add-on, or part
 *     of the package that has been picked.
 *   - A discount comes off before tax and is shared between taxable and
 *     non-taxable lines in proportion.
 *   - HST 13% applies to the taxable part and is rounded once per document.
 *   - A percent deposit is a percent of the total including HST.
 */

export const HST_BASIS_POINTS = 1300;
export const PACKAGE_KEYS = ["good", "better", "best"] as const;
export type PackageKey = (typeof PACKAGE_KEYS)[number];
export const LINE_KINDS = ["item", "optional", "package"] as const;
export type LineKind = (typeof LINE_KINDS)[number];

export type MathLine = {
  qtyHundredths: number;
  unitPriceCents: number;
  unitCostCents?: number | null;
  taxable: boolean;
  kind: string;
  packageKey?: string | null;
  selected?: boolean | null;
};

export type QuoteTerms = {
  discountKind: string;
  discountValue: number;
  depositKind: string;
  depositValue: number;
  selectedPackage?: string | null;
};

export type QuoteTotals = {
  subtotalCents: number;
  discountCents: number;
  /** The part of the subtotal HST applies to, after the discount. */
  taxableCents: number;
  taxCents: number;
  totalCents: number;
  depositCents: number;
  /** What the included lines cost PVS. Never shown to a client. */
  costCents: number;
  /** Subtotal after discount, less cost. */
  marginCents: number;
};

export function lineTotalCents(l: Pick<MathLine, "qtyHundredths" | "unitPriceCents">): number {
  return Math.round((l.qtyHundredths * l.unitPriceCents) / 100);
}

export function lineCostCents(l: Pick<MathLine, "qtyHundredths" | "unitCostCents">): number {
  return Math.round((l.qtyHundredths * (l.unitCostCents ?? 0)) / 100);
}

export function isIncluded(l: MathLine, selectedPackage?: string | null): boolean {
  if (l.kind === "optional") return !!l.selected;
  if (l.kind === "package") return !!selectedPackage && l.packageKey === selectedPackage;
  return true;
}

/** The packages that have at least one line, in good / better / best order. */
export function packagesIn(lines: MathLine[]): PackageKey[] {
  return PACKAGE_KEYS.filter((k) => lines.some((l) => l.kind === "package" && l.packageKey === k));
}

export function quoteTotals(lines: MathLine[], terms: QuoteTerms): QuoteTotals {
  let subtotal = 0;
  let taxable = 0;
  let cost = 0;
  for (const l of lines) {
    if (!isIncluded(l, terms.selectedPackage)) continue;
    const t = lineTotalCents(l);
    subtotal += t;
    if (l.taxable) taxable += t;
    cost += lineCostCents(l);
  }

  let discount = 0;
  if (subtotal > 0) {
    if (terms.discountKind === "percent") discount = Math.round((subtotal * clamp(terms.discountValue, 0, 10_000)) / 10_000);
    else if (terms.discountKind === "amount") discount = clamp(terms.discountValue, 0, subtotal);
  }
  const taxableDiscount = subtotal > 0 ? Math.round((discount * taxable) / subtotal) : 0;
  const taxableAfter = Math.max(0, taxable - taxableDiscount);
  const tax = Math.round((taxableAfter * HST_BASIS_POINTS) / 10_000);
  const total = subtotal - discount + tax;

  let deposit = 0;
  if (terms.depositKind === "percent") deposit = Math.round((total * clamp(terms.depositValue, 0, 10_000)) / 10_000);
  else if (terms.depositKind === "amount") deposit = clamp(terms.depositValue, 0, total);

  return {
    subtotalCents: subtotal,
    discountCents: discount,
    taxableCents: taxableAfter,
    taxCents: tax,
    totalCents: total,
    depositCents: deposit,
    costCents: cost,
    marginCents: subtotal - discount - cost,
  };
}

/** Totals for each package on the quote, as if that one were picked. Empty when the quote has no packages. */
export function packageTotals(lines: MathLine[], terms: QuoteTerms): Partial<Record<PackageKey, QuoteTotals>> {
  const out: Partial<Record<PackageKey, QuoteTotals>> = {};
  for (const k of packagesIn(lines)) out[k] = quoteTotals(lines, { ...terms, selectedPackage: k });
  return out;
}

function clamp(n: number, lo: number, hi: number): number {
  if (!Number.isFinite(n)) return lo;
  return Math.min(hi, Math.max(lo, Math.round(n)));
}

/* ---------- reading what people type ---------- */

/** "1,250.50", "$45", "45" -> cents. Null when it is not a number or is negative. */
export function parseMoney(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).replace(/[$,\s]/g, "");
  if (!s || !/^\d*(\.\d{0,4})?$/.test(s) || s === ".") return null;
  const n = Number.parseFloat(s);
  if (!Number.isFinite(n) || n < 0 || n > 10_000_000) return null;
  return Math.round(n * 100);
}

/** "1", "1.5", "0.25" -> hundredths. Null when not a positive number. */
export function parseQty(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).replace(/[,\s]/g, "");
  if (!s || !/^\d*(\.\d{0,4})?$/.test(s) || s === ".") return null;
  const n = Number.parseFloat(s);
  if (!Number.isFinite(n) || n <= 0 || n > 100_000) return null;
  return Math.round(n * 100);
}

/** "10", "12.5", "10%" -> basis points (1000, 1250). Null outside 0 to 100. */
export function parsePercent(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).replace(/[%\s]/g, "");
  if (!s || !/^\d*(\.\d{0,2})?$/.test(s) || s === ".") return null;
  const n = Number.parseFloat(s);
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return Math.round(n * 100);
}

export const centsToInput = (cents: number) => (cents / 100).toFixed(2);
export const qtyToInput = (h: number) => String(h / 100);
export const bpToInput = (bp: number) => String(bp / 100);
