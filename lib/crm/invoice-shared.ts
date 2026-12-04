import { z } from "zod";
import { addDays, addMonths, isYmd, simpleTotals, type SimpleLine } from "./schedule-shared";

/**
 * Invoices and payments: everything that is pure (no database), so the
 * screens, the server and the tests share one set of rules.
 */

export const INVOICE_STATUSES = ["draft", "sent", "partial", "paid", "void"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];
/** What the screens show: the stored status, plus "overdue" worked out from the due date. */
export type InvoiceView = InvoiceStatus | "overdue";

export const INVOICE_LABEL: Record<InvoiceView, string> = { draft: "Draft", sent: "Awaiting payment", partial: "Partly paid", paid: "Paid", void: "Void", overdue: "Past due" };
export const INVOICE_BADGE: Record<InvoiceView, string> = {
  draft: "border-white/10 bg-white/[0.04] text-slate-300",
  sent: "border-sky-400/30 bg-sky-400/10 text-sky-200",
  partial: "border-amber-400/30 bg-amber-400/10 text-amber-200",
  paid: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200",
  void: "border-white/10 bg-white/[0.04] text-slate-500",
  overdue: "border-rose-400/30 bg-rose-400/10 text-rose-200",
};
/** Money is still owed on these. */
export const INVOICE_OPEN: string[] = ["sent", "partial"];

export const balanceCents = (i: { totalCents: number; paidCents: number; status: string }) => (i.status === "void" || i.status === "draft" ? 0 : Math.max(0, i.totalCents - i.paidCents));

export function isOverdue(i: { status: string; dueDate: string | null; totalCents: number; paidCents: number }, today: string): boolean {
  return INVOICE_OPEN.includes(i.status) && !!i.dueDate && i.dueDate < today && i.totalCents - i.paidCents > 0;
}
export const invoiceView = (i: { status: string; dueDate: string | null; totalCents: number; paidCents: number }, today: string): InvoiceView => (isOverdue(i, today) ? "overdue" : (i.status as InvoiceStatus));

/** The stored status that follows from what has been paid. Never touches draft or void. */
export function statusAfterPayment(i: { status: string; totalCents: number }, paidCents: number): InvoiceStatus {
  if (i.status === "draft" || i.status === "void") return i.status as InvoiceStatus;
  if (paidCents >= i.totalCents) return "paid";
  return paidCents > 0 ? "partial" : "sent";
}

/* ---------- payments ---------- */

export const PAYMENT_METHODS = ["etransfer", "cash", "cheque", "card", "other"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number] | "credit";
export const METHOD_LABEL: Record<string, string> = { etransfer: "E-transfer", cash: "Cash", cheque: "Cheque", card: "Card", other: "Other", credit: "Client credit" };

/** "12.50" or "$1,250" to cents. Null when it is not an amount. */
export function parseMoney(raw: string): number | null {
  const v = raw.replace(/[$,\s]/g, "");
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(v)) return null;
  return Math.round(Number(v) * 100);
}

/**
 * Split one payment between the invoice and client credit: the invoice takes
 * what it is still owed and anything over becomes credit.
 */
export function splitPayment(amountCents: number, owedCents: number): { applied: number; credit: number } {
  const applied = Math.max(0, Math.min(amountCents, owedCents));
  return { applied, credit: amountCents - applied };
}

export const paymentInputSchema = z.object({
  amountCents: z.number().int().min(1, "Enter an amount more than zero").max(100_000_000, "That amount is too large"),
  method: z.enum(PAYMENT_METHODS),
  reference: z.string().trim().max(120).optional().default(""),
  note: z.string().trim().max(500).optional().default(""),
  /** YYYY-MM-DD the money arrived. */
  receivedOn: z.string().refine(isYmd, "Pick the date it was received"),
});
export type PaymentInput = z.infer<typeof paymentInputSchema>;

/* ---------- invoice form ---------- */

export const invoiceLineSchema = z.object({
  name: z.string().trim().min(1, "Every line needs a name").max(160),
  description: z.string().trim().max(1000).optional().default(""),
  qtyHundredths: z.number().int().min(1, "Quantity must be more than zero").max(10_000_000),
  // Negative is allowed: a discount line.
  unitPriceCents: z.number().int().min(-100_000_000).max(100_000_000),
  taxable: z.boolean().default(true),
  visitId: z.string().optional().nullable(),
});
export type InvoiceLineInput = z.infer<typeof invoiceLineSchema>;
export const invoiceLinesSchema = z.array(invoiceLineSchema).min(1, "Add at least one line").max(120, "Up to 120 lines");

export const invoiceInputSchema = z
  .object({
    title: z.string().trim().min(1, "Give the invoice a title").max(160),
    issueDate: z.string().refine(isYmd, "Pick the invoice date"),
    dueDate: z.string().refine(isYmd, "Pick the due date"),
    message: z.string().trim().max(2000).optional().default(""),
    terms: z.string().trim().max(2000).optional().default(""),
  })
  .refine((v) => v.dueDate >= v.issueDate, { message: "The due date cannot be before the invoice date", path: ["dueDate"] });
export type InvoiceInput = z.infer<typeof invoiceInputSchema>;

export const invoiceTotals = (lines: Pick<SimpleLine, "qtyHundredths" | "unitPriceCents" | "taxable">[]) => {
  const t = simpleTotals(lines.map((l) => ({ ...l, unitCostCents: 0 })));
  return { subtotalCents: t.subtotalCents, taxCents: t.taxCents, totalCents: t.totalCents };
};

/* ---------- billing settings ---------- */

export type BillingSettings = {
  /** Days to pay: residential and commercial. 0 = due on receipt. */
  residentialDays: number;
  commercialDays: number;
  /** Days after the due date on which an overdue reminder goes out. */
  overdueDays: number[];
  /** How many days before an instalment is due its draft invoice is made. */
  installmentLeadDays: number;
  /** The first invoice number to give out (continue from the old system). */
  startNumber: number;
  /** Shown on every invoice: how to pay by e-transfer, cheque and so on. */
  payInstructions: string;
  terms: string;
};
export const DEFAULT_BILLING: BillingSettings = {
  residentialDays: 0,
  commercialDays: 14,
  overdueDays: [3, 10, 21],
  installmentLeadDays: 7,
  startNumber: 1,
  payInstructions: "",
  terms: "Thank you for your business. HST is included where shown.",
};

const int = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d);

export function parseDayList(raw: string): number[] {
  const out = raw.split(/[,\s]+/).map((x) => Number(x)).filter((n) => Number.isInteger(n) && n >= 1 && n <= 120);
  return [...new Set(out)].sort((a, b) => a - b).slice(0, 6);
}

export function cleanBilling(v: unknown): BillingSettings {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const days = Array.isArray(o.overdueDays) ? parseDayList(o.overdueDays.join(",")) : DEFAULT_BILLING.overdueDays;
  return {
    residentialDays: int(o.residentialDays, 0, 90, DEFAULT_BILLING.residentialDays),
    commercialDays: int(o.commercialDays, 0, 90, DEFAULT_BILLING.commercialDays),
    overdueDays: days,
    installmentLeadDays: int(o.installmentLeadDays, 0, 30, DEFAULT_BILLING.installmentLeadDays),
    startNumber: int(o.startNumber, 1, 9_999_999, DEFAULT_BILLING.startNumber),
    payInstructions: typeof o.payInstructions === "string" ? o.payInstructions.slice(0, 1000) : DEFAULT_BILLING.payInstructions,
    terms: typeof o.terms === "string" ? o.terms.slice(0, 2000) : DEFAULT_BILLING.terms,
  };
}

export const dueDateFor = (issueDate: string, kind: string, s: BillingSettings) => addDays(issueDate, kind === "commercial" ? s.commercialDays : s.residentialDays);

/**
 * Which overdue reminder is due today, if any: the latest step whose day has
 * arrived and that has not been sent. Steps are days after the due date.
 */
export function overdueStep(dueDate: string, today: string, steps: number[], sent: number[]): number | null {
  const late = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${dueDate}T00:00:00Z`)) / 86_400_000);
  const reached = steps.filter((d) => d <= late);
  if (!reached.length) return null;
  const step = reached[reached.length - 1];
  return sent.includes(step) ? null : step;
}

/* ---------- payment schedules ---------- */

/** Split a contract price into equal parts that add up exactly (the first part takes the odd cents). */
export function evenSplit(totalCents: number, parts: number): number[] {
  if (parts < 1 || totalCents < 0) return [];
  const base = Math.floor(totalCents / parts);
  const rest = totalCents - base * parts;
  return Array.from({ length: parts }, (_, i) => base + (i === 0 ? rest : 0));
}

export const monthlyDates = (first: string, parts: number): string[] => Array.from({ length: parts }, (_, i) => addMonths(first, i));

export const installmentSchema = z.object({
  label: z.string().trim().min(1, "Name each instalment").max(80),
  dueDate: z.string().refine(isYmd, "Pick a due date"),
  amountCents: z.number().int().min(1, "Each instalment needs an amount").max(100_000_000),
  taxable: z.boolean().default(true),
});
export const installmentsSchema = z.array(installmentSchema).max(24, "Up to 24 instalments");
export type InstallmentInput = z.infer<typeof installmentSchema>;
export const INSTALLMENT_LABEL: Record<string, string> = { scheduled: "Scheduled", invoiced: "Invoiced", cancelled: "Cancelled" };
