import { z } from "zod";
import { LINE_KINDS, PACKAGE_KEYS, type PackageKey } from "./quote-math";
import { phoneDigits } from "./phone";

/**
 * Constants and validation for requests, the catalog and quotes. PURE, so the
 * staff screens, the public pages and the tests share one copy.
 */

/* ---------- requests ---------- */

export const REQUEST_STATUSES = ["new", "assessment_scheduled", "quoted", "converted", "archived"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];
export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = {
  new: "New",
  assessment_scheduled: "Assessment booked",
  quoted: "Quoted",
  converted: "Converted",
  archived: "Archived",
};
export const REQUEST_BADGE: Record<string, string> = {
  new: "border-amber-400/30 bg-amber-400/10 text-amber-200",
  assessment_scheduled: "border-sky-400/30 bg-sky-400/10 text-sky-200",
  quoted: "border-violet-400/30 bg-violet-400/10 text-violet-200",
  converted: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200",
  archived: "border-white/10 bg-white/[0.04] text-slate-400",
};
export const REQUEST_SOURCES = ["website", "phone", "email", "referral", "door", "manual"] as const;
export const REQUEST_SOURCE_LABEL: Record<string, string> = {
  website: "Website form",
  phone: "Phone call",
  email: "Email",
  referral: "Referral",
  door: "At the door",
  manual: "Entered by staff",
  jobber: "Jobber",
  client_hub: "Client hub",
};

/** What a client can ask for. The public form and the staff form use the same list. */
export const SERVICE_OPTIONS = [
  "Lawn mowing",
  "Spring or fall cleanup",
  "Aeration, dethatching, overseeding",
  "Window cleaning",
  "Gutter cleaning",
  "Pressure or house washing",
  "Snow removal",
  "Interlock or landscaping",
  "Holiday lights",
  "Something else",
] as const;

const text = (max: number) => z.string().trim().max(max).optional().default("");

export const requestInputSchema = z.object({
  title: z.string().trim().min(1, "Give the request a short title").max(140),
  details: text(4000),
  services: z.array(z.string().trim().max(60)).max(12).optional().default([]),
  source: z.string().trim().max(30).optional().default("manual"),
  propertyId: text(40),
  assignedEmail: text(200),
  /** "YYYY-MM-DDTHH:mm" in the business timezone, or blank. */
  assessmentAt: text(20),
});
export type RequestInput = z.infer<typeof requestInputSchema>;

/** What the public website form sends. */
export const publicRequestSchema = z
  .object({
    firstName: z.string().trim().min(1, "Please enter your first name").max(60),
    lastName: text(60),
    phone: text(40),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .max(200)
      .optional()
      .default("")
      .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "That email address does not look right"),
    streetAddress: text(200),
    city: text(80),
    postalCode: text(20),
    services: z.array(z.string().trim().max(60)).max(12).optional().default([]),
    details: text(3000),
    smsOk: z.boolean().optional().default(false),
    /** Honeypot. Real people never see or fill it. */
    website: text(200),
  })
  .refine((v) => v.phone || v.email, { message: "Please leave a phone number or an email so we can reach you", path: ["phone"] })
  .refine((v) => !v.phone || phoneDigits(v.phone).length >= 10, { message: "Phone numbers need 10 digits", path: ["phone"] });
export type PublicRequestInput = z.infer<typeof publicRequestSchema>;

/* ---------- catalog ---------- */

export const CATALOG_CATEGORIES = ["lawn", "exterior", "snow", "interlock", "lights", "other"] as const;
export type CatalogCategory = (typeof CATALOG_CATEGORIES)[number];
export const CATEGORY_LABEL: Record<CatalogCategory, string> = {
  lawn: "Lawn care",
  exterior: "Exterior cleaning",
  snow: "Snow",
  interlock: "Interlock",
  lights: "Lights",
  other: "Other",
};
/** Division colours, reused on the schedule in Phase 3. */
export const CATEGORY_BADGE: Record<string, string> = {
  lawn: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200",
  exterior: "border-sky-400/30 bg-sky-400/10 text-sky-200",
  snow: "border-indigo-300/30 bg-indigo-300/10 text-indigo-100",
  interlock: "border-orange-400/30 bg-orange-400/10 text-orange-200",
  lights: "border-yellow-300/30 bg-yellow-300/10 text-yellow-100",
  other: "border-white/10 bg-white/[0.04] text-slate-300",
};

export const catalogInputSchema = z.object({
  name: z.string().trim().min(1, "Give it a name").max(120),
  description: text(1000),
  category: z.enum(CATALOG_CATEGORIES).default("other"),
  unitPriceCents: z.number().int().min(0).max(100_000_000),
  unitCostCents: z.number().int().min(0).max(100_000_000),
  unit: text(20),
  taxable: z.boolean().default(true),
});
export type CatalogInput = z.infer<typeof catalogInputSchema>;

/* ---------- quotes ---------- */

export const QUOTE_STATUSES = ["draft", "sent", "viewed", "approved", "changes_requested", "converted", "archived"] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];
export const QUOTE_STATUS_LABEL: Record<QuoteStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  viewed: "Viewed",
  approved: "Approved",
  changes_requested: "Changes requested",
  converted: "Converted to job",
  archived: "Archived",
};
export const QUOTE_BADGE: Record<string, string> = {
  draft: "border-white/10 bg-white/[0.04] text-slate-300",
  sent: "border-sky-400/30 bg-sky-400/10 text-sky-200",
  viewed: "border-violet-400/30 bg-violet-400/10 text-violet-200",
  approved: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200",
  changes_requested: "border-amber-400/30 bg-amber-400/10 text-amber-200",
  converted: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200",
  archived: "border-white/10 bg-white/[0.04] text-slate-400",
};
/** Statuses where the client can still act on the link. */
export const QUOTE_OPEN: QuoteStatus[] = ["sent", "viewed", "changes_requested"];
/** Statuses where staff can edit the lines. */
export const QUOTE_EDITABLE: QuoteStatus[] = ["draft", "sent", "viewed", "changes_requested"];

export const PACKAGE_LABEL: Record<PackageKey, string> = { good: "Good", better: "Better", best: "Best" };
export const LINE_KIND_LABEL: Record<string, string> = {
  item: "Always included",
  optional: "Optional add-on",
  good: "Package: Good",
  better: "Package: Better",
  best: "Package: Best",
};

export const quoteLineSchema = z
  .object({
    catalogItemId: z.string().trim().max(40).nullable().optional().default(null),
    name: z.string().trim().min(1, "Every line needs a name").max(160),
    description: text(1000),
    qtyHundredths: z.number().int().min(1, "Quantity must be more than zero").max(10_000_000),
    unitPriceCents: z.number().int().min(0).max(100_000_000),
    unitCostCents: z.number().int().min(0).max(100_000_000).optional().default(0),
    taxable: z.boolean().default(true),
    kind: z.enum(LINE_KINDS).default("item"),
    packageKey: z.enum(PACKAGE_KEYS).nullable().optional().default(null),
    selected: z.boolean().optional().default(false),
  })
  .refine((l) => l.kind !== "package" || !!l.packageKey, { message: "Pick Good, Better or Best for a package line", path: ["packageKey"] });
export type QuoteLineInput = z.infer<typeof quoteLineSchema>;

export const quoteInputSchema = z.object({
  title: z.string().trim().min(1, "Give the quote a title").max(140),
  propertyId: text(40),
  message: text(3000),
  internalNotes: text(4000),
  terms: text(3000),
  discountKind: z.enum(["none", "percent", "amount"]).default("none"),
  discountValue: z.number().int().min(0).max(100_000_000).default(0),
  depositKind: z.enum(["none", "percent", "amount"]).default("none"),
  depositValue: z.number().int().min(0).max(100_000_000).default(0),
  selectedPackage: z.enum(PACKAGE_KEYS).nullable().optional().default(null),
  validUntil: z
    .string()
    .trim()
    .optional()
    .default("")
    .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), "Use a date like 2027-01-31"),
  followUpsOn: z.boolean().default(true),
  lines: z.array(quoteLineSchema).max(80, "A quote can hold up to 80 lines"),
});
export type QuoteInput = z.infer<typeof quoteInputSchema>;

export const DEFAULT_QUOTE_TERMS =
  "This quote is valid for 30 days. Prices include all labour, equipment and disposal unless noted. HST is shown separately.";

/** Today as "YYYY-MM-DD" in the business timezone. */
export function torontoDay(now: Date = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" });
}

/** True when the quote can no longer be approved because its last day has passed. */
export function isExpired(validUntil: string | null | undefined, now: Date = new Date()): boolean {
  return !!validUntil && torontoDay(now) > validUntil;
}

/* ---------- follow-ups ---------- */

export type FollowUpSettings = { on: boolean; days: number[]; email: boolean; sms: boolean };
export const DEFAULT_FOLLOW_UPS: FollowUpSettings = { on: false, days: [3, 7, 14], email: true, sms: true };

/** "3, 7,14" -> [3, 7, 14]. Whole days from 1 to 90, in order, no repeats, at most 5. */
export function parseFollowUpDays(raw: string): number[] {
  const out = new Set<number>();
  for (const part of raw.split(/[\s,;]+/)) {
    const n = Number.parseInt(part, 10);
    if (Number.isInteger(n) && n >= 1 && n <= 90) out.add(n);
  }
  return [...out].sort((a, b) => a - b).slice(0, 5);
}

export function cleanFollowUps(v: unknown): FollowUpSettings {
  const o = (v && typeof v === "object" ? v : {}) as Partial<FollowUpSettings>;
  const days = Array.isArray(o.days) ? parseFollowUpDays(o.days.join(",")) : DEFAULT_FOLLOW_UPS.days;
  return { on: o.on === true, days: days.length ? days : DEFAULT_FOLLOW_UPS.days, email: o.email !== false, sms: o.sms !== false };
}

/**
 * Which follow-up (0 = first) is due for a quote right now, or null.
 * A quote gets follow-ups only while it is waiting on the client, has not
 * expired, has follow-ups on, and has not had them all.
 */
export function followUpDue(
  q: { status: string; sentAt: Date | null; followUpsOn: boolean; followUpCount: number; validUntil: string | null },
  s: FollowUpSettings,
  now: Date
): number | null {
  if (!s.on || !q.followUpsOn || !q.sentAt) return null;
  if (q.status !== "sent" && q.status !== "viewed") return null;
  if (isExpired(q.validUntil, now)) return null;
  const n = q.followUpCount;
  if (n >= s.days.length) return null;
  const dueAt = q.sentAt.getTime() + s.days[n] * 86_400_000;
  return now.getTime() >= dueAt ? n : null;
}
