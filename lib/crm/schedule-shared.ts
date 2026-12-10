import { z } from "zod";
import { MAX_PEOPLE, isPersonId } from "./people-shared";
import { CATALOG_CATEGORIES, CATEGORY_LABEL, type CatalogCategory } from "./quote-shared";
import { HST_BASIS_POINTS, lineCostCents, lineTotalCents } from "./quote-math";

/**
 * Jobs, visits, the schedule and route math: the parts with no database in
 * them, so the browser, the server and the tests all use the same rules.
 *
 * Days are plain "YYYY-MM-DD" strings in business time (America/Toronto), the
 * same convention the crew game plan uses. A visit has a day and an optional
 * arrival window, never a timestamp, so nothing shifts when the clocks change.
 */

/* ---------- divisions (the schedule's colours) ---------- */

export const DIVISIONS = CATALOG_CATEGORIES;
export type Division = CatalogCategory;
export const DIVISION_LABEL = CATEGORY_LABEL;
/** Solid colours for bars, dots and map pins. */
export const DIVISION_HEX: Record<string, string> = {
  lawn: "#34d399",
  exterior: "#38bdf8",
  snow: "#a5b4fc",
  interlock: "#fb923c",
  lights: "#fde047",
  other: "#94a3b8",
};
export const divisionHex = (d: string | null | undefined) => DIVISION_HEX[d ?? "other"] ?? DIVISION_HEX.other;

/* ---------- statuses ---------- */

export const JOB_STATUSES = ["active", "completed", "archived"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];
export const JOB_STATUS_LABEL: Record<string, string> = { active: "Active", completed: "Completed", archived: "Archived" };
export const JOB_BADGE: Record<string, string> = {
  active: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200",
  completed: "border-sky-400/30 bg-sky-400/10 text-sky-200",
  archived: "border-white/10 bg-white/[0.04] text-slate-400",
};

export const VISIT_STATUSES = ["scheduled", "on_my_way", "in_progress", "completed", "skipped", "cancelled"] as const;
export type VisitStatus = (typeof VISIT_STATUSES)[number];
export const VISIT_STATUS_LABEL: Record<string, string> = {
  scheduled: "Scheduled",
  on_my_way: "On the way",
  in_progress: "In progress",
  completed: "Completed",
  skipped: "Skipped",
  cancelled: "Cancelled",
};
export const VISIT_BADGE: Record<string, string> = {
  scheduled: "border-white/10 bg-white/[0.04] text-slate-300",
  on_my_way: "border-sky-400/30 bg-sky-400/10 text-sky-200",
  in_progress: "border-amber-400/30 bg-amber-400/10 text-amber-200",
  completed: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200",
  skipped: "border-rose-400/30 bg-rose-400/10 text-rose-200",
  cancelled: "border-white/10 bg-white/[0.02] text-slate-500",
};
/** Still to be done. */
export const VISIT_OPEN: string[] = ["scheduled", "on_my_way", "in_progress"];
/** Finished one way or another; the schedule will not move these. */
export const VISIT_CLOSED: string[] = ["completed", "cancelled"];

export const REPEATS = ["weekly", "biweekly", "monthly", "custom"] as const;
export type Repeat = (typeof REPEATS)[number];
export const REPEAT_LABEL: Record<string, string> = {
  weekly: "Every week",
  biweekly: "Every two weeks",
  monthly: "Every month",
  custom: "Every so many days",
};

/* ---------- days ---------- */

const YMD = /^\d{4}-\d{2}-\d{2}$/;
export const isYmd = (v: unknown): v is string => typeof v === "string" && YMD.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
const utc = (d: string) => {
  const [y, m, dd] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, dd));
};
const iso = (d: Date) => d.toISOString().slice(0, 10);

export function addDays(d: string, n: number): string {
  const x = utc(d);
  x.setUTCDate(x.getUTCDate() + n);
  return iso(x);
}
/** Whole days from a to b (negative when b is earlier). */
export const daysBetween = (a: string, b: string) => Math.round((utc(b).getTime() - utc(a).getTime()) / 86_400_000);
/** 0 = Sunday. */
export const weekday = (d: string) => utc(d).getUTCDay();
/** Monday of the week that holds d. */
export const weekStart = (d: string) => addDays(d, -((weekday(d) + 6) % 7));
export const monthStart = (d: string) => `${d.slice(0, 7)}-01`;
export function addMonths(d: string, n: number): string {
  const [y, m] = d.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const want = Number(d.slice(8, 10));
  first.setUTCDate(Math.min(want, last));
  return iso(first);
}
/** The six weeks a month calendar shows, Monday first. */
export function monthGrid(d: string): string[] {
  const start = weekStart(monthStart(d));
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}
const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", ...opts });
export const dayLong = (d: string) => fmt({ weekday: "long", month: "long", day: "numeric" }).format(utc(d));
export const dayShort = (d: string) => fmt({ weekday: "short", month: "short", day: "numeric" }).format(utc(d));
export const dayName = (d: string) => fmt({ weekday: "short" }).format(utc(d));
export const monthLabel = (d: string) => fmt({ month: "long", year: "numeric" }).format(utc(d));
export const dayOfMonth = (d: string) => Number(d.slice(8, 10));

/** "08:00" -> "8 a.m.", "13:30" -> "1:30 p.m." */
export function clock(t: string | null | undefined): string {
  if (!t || !/^\d{2}:\d{2}$/.test(t)) return "";
  const [h, m] = t.split(":").map(Number);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "a.m." : "p.m."}`;
}
/** "8 a.m. to 10 a.m.", "from 8 a.m.", or "" when no window is set. */
export function windowLabel(start: string | null | undefined, end: string | null | undefined): string {
  const a = clock(start);
  const b = clock(end);
  if (a && b) return `${a} to ${b}`;
  if (a) return `from ${a}`;
  if (b) return `by ${b}`;
  return "";
}

/* ---------- recurrence ---------- */

export type Recurrence = {
  kind: string;
  repeat?: string | null;
  intervalDays?: number | null;
  startDate?: string | null;
  endDate?: string | null;
};

/** In plain words: "Every week on Tuesdays, May 4 to Oct 30". */
export function recurrenceLabel(r: Recurrence): string {
  if (r.kind !== "recurring" || !r.startDate) return "One visit";
  const on = fmt({ weekday: "long" }).format(utc(r.startDate));
  const what =
    r.repeat === "weekly" ? `Every week on ${on}s`
    : r.repeat === "biweekly" ? `Every two weeks on ${on}s`
    : r.repeat === "monthly" ? `Every month on day ${dayOfMonth(r.startDate)}`
    : `Every ${Math.max(1, r.intervalDays ?? 7)} days`;
  const span = r.endDate ? `${fmt({ month: "short", day: "numeric" }).format(utc(r.startDate))} to ${fmt({ month: "short", day: "numeric", year: "numeric" }).format(utc(r.endDate))}` : `from ${fmt({ month: "short", day: "numeric", year: "numeric" }).format(utc(r.startDate))}`;
  return `${what}, ${span}`;
}

/**
 * The days a recurring job falls on between `from` and `through`, both
 * inclusive, inside its own start and end. Empty for a one-off job.
 * Monthly keeps the start day of the month, or the last day in short months.
 */
export function occurrences(r: Recurrence, from: string, through: string, cap = 400): string[] {
  if (r.kind !== "recurring" || !isYmd(r.startDate) || !isYmd(from) || !isYmd(through)) return [];
  const start = r.startDate as string;
  const last = isYmd(r.endDate) && (r.endDate as string) < through ? (r.endDate as string) : through;
  const lo = from > start ? from : start;
  if (lo > last) return [];
  const out: string[] = [];
  if (r.repeat === "monthly") {
    for (let i = 0; out.length < cap; i++) {
      const d = addMonths(start, i);
      if (d > last) break;
      if (d >= lo) out.push(d);
    }
    return out;
  }
  const step = r.repeat === "weekly" ? 7 : r.repeat === "biweekly" ? 14 : Math.min(365, Math.max(1, Math.round(r.intervalDays ?? 7)));
  const skip = Math.max(0, Math.ceil(daysBetween(start, lo) / step));
  for (let d = addDays(start, skip * step); d <= last && out.length < cap; d = addDays(d, step)) out.push(d);
  return out;
}

/* ---------- lines and money ---------- */

export type SimpleLine = { qtyHundredths: number; unitPriceCents: number; unitCostCents?: number | null; taxable: boolean };

/** Subtotal, HST on the taxable lines, total, and what it costs PVS. A negative line is a discount. */
export function simpleTotals(lines: SimpleLine[]) {
  let subtotal = 0;
  let taxable = 0;
  let cost = 0;
  for (const l of lines) {
    const t = lineTotalCents(l);
    subtotal += t;
    if (l.taxable) taxable += t;
    cost += lineCostCents(l);
  }
  const tax = Math.round((Math.max(0, taxable) * HST_BASIS_POINTS) / 10_000);
  return { subtotalCents: subtotal, taxCents: tax, totalCents: subtotal + tax, costCents: cost };
}

/* ---------- checklists ---------- */

export type CheckItem = { label: string; done: boolean; by?: string | null };
export function toChecks(v: unknown): CheckItem[] {
  if (!Array.isArray(v)) return [];
  const out: CheckItem[] = [];
  for (const x of v) {
    if (typeof x === "string" && x.trim()) out.push({ label: x.trim().slice(0, 120), done: false, by: null });
    else if (x && typeof x === "object" && typeof (x as CheckItem).label === "string" && (x as CheckItem).label.trim())
      out.push({ label: (x as CheckItem).label.trim().slice(0, 120), done: !!(x as CheckItem).done, by: (x as CheckItem).by ?? null });
  }
  return out.slice(0, 30);
}
/** One item per line, as typed in a text box. */
export const checklistFromText = (raw: string) => raw.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 30).map((l) => l.slice(0, 120));
export const checklistToText = (v: unknown) => toChecks(v).map((c) => c.label).join("\n");
/** New labels, keeping the ticks on items whose wording did not change. */
export function mergeChecks(labels: string[], prev: unknown): CheckItem[] {
  const old = toChecks(prev);
  return labels.map((label) => old.find((o) => o.label === label) ?? { label, done: false, by: null });
}

/* ---------- what staff type ---------- */

const text = (max: number) => z.string().trim().max(max).optional().default("");
const ymdOrBlank = z.string().trim().optional().default("").refine((v) => !v || isYmd(v), "Use a date like 2027-05-04");
const timeOrBlank = z.string().trim().optional().default("").refine((v) => !v || /^([01]\d|2[0-3]):[0-5]\d$/.test(v), "Use a time like 08:00");

/** Ids of people on Crew Team, as picked on a job or visit form. */
export const personIdsSchema = z.array(z.string().refine(isPersonId, "That person could not be read")).max(MAX_PEOPLE, `Up to ${MAX_PEOPLE} people on one job`).optional().default([]);

export const workLineSchema = z.object({
  name: z.string().trim().min(1, "Every line needs a name").max(160),
  description: text(1000),
  qtyHundredths: z.number().int().min(1, "Quantity must be more than zero").max(10_000_000),
  // Negative is allowed: a discount carried over from the quote.
  unitPriceCents: z.number().int().min(-100_000_000).max(100_000_000),
  unitCostCents: z.number().int().min(0).max(100_000_000).optional().default(0),
  taxable: z.boolean().default(true),
});
export type WorkLineInput = z.infer<typeof workLineSchema>;
export const workLinesSchema = z.array(workLineSchema).max(60, "Up to 60 lines");

export const jobInputSchema = z
  .object({
    title: z.string().trim().min(1, "Give the job a title").max(140),
    division: z.enum(DIVISIONS).default("other"),
    propertyId: text(40),
    kind: z.enum(["one_off", "recurring"]).default("one_off"),
    repeat: z.enum(REPEATS).nullable().optional().default(null),
    intervalDays: z.number().int().min(1, "At least 1 day apart").max(365).nullable().optional().default(null),
    startDate: ymdOrBlank,
    endDate: ymdOrBlank,
    crewId: text(40),
    windowStart: timeOrBlank,
    windowEnd: timeOrBlank,
    durationMin: z.number().int().min(0).max(1440).nullable().optional().default(null),
    checklist: z.array(z.string().trim().min(1).max(120)).max(30).optional().default([]),
    instructions: text(2000),
    billing: z.enum(["per_visit", "fixed"]).default("per_visit"),
    notes: text(4000),
    assignees: personIdsSchema,
  })
  .superRefine((j, ctx) => {
    if (j.kind === "recurring") {
      if (!j.repeat) ctx.addIssue({ code: "custom", path: ["repeat"], message: "Choose how often it repeats" });
      if (!j.startDate) ctx.addIssue({ code: "custom", path: ["startDate"], message: "A repeating job needs a first visit date" });
      if (j.repeat === "custom" && !j.intervalDays) ctx.addIssue({ code: "custom", path: ["intervalDays"], message: "Say how many days apart" });
    }
    if (j.startDate && j.endDate && j.endDate < j.startDate) ctx.addIssue({ code: "custom", path: ["endDate"], message: "The end date is before the start date" });
    if (j.windowStart && j.windowEnd && j.windowEnd <= j.windowStart) ctx.addIssue({ code: "custom", path: ["windowEnd"], message: "The window ends before it starts" });
  });
export type JobInput = z.infer<typeof jobInputSchema>;

export const visitInputSchema = z
  .object({
    title: z.string().trim().min(1, "Give the visit a title").max(140),
    date: ymdOrBlank,
    crewId: text(40),
    windowStart: timeOrBlank,
    windowEnd: timeOrBlank,
    durationMin: z.number().int().min(0).max(1440).nullable().optional().default(null),
    instructions: text(2000),
    officeNote: text(2000),
    checklist: z.array(z.string().trim().min(1).max(120)).max(30).optional().default([]),
    assignees: personIdsSchema,
  })
  .superRefine((v, ctx) => {
    if (v.windowStart && v.windowEnd && v.windowEnd <= v.windowStart) ctx.addIssue({ code: "custom", path: ["windowEnd"], message: "The window ends before it starts" });
  });
export type VisitInput = z.infer<typeof visitInputSchema>;

/* ---------- time on site ---------- */

export type TimeSpan = { startedAt: Date | string; endedAt?: Date | string | null; people: number };
/** Person-minutes across entries. An entry still running counts up to `now`. */
export function personMinutes(entries: TimeSpan[], now: Date = new Date()): number {
  let total = 0;
  for (const e of entries) {
    const a = new Date(e.startedAt).getTime();
    const b = e.endedAt ? new Date(e.endedAt).getTime() : now.getTime();
    if (b > a) total += Math.round((b - a) / 60_000) * Math.max(1, e.people);
  }
  return total;
}
/** Clock minutes on site (not multiplied by people). */
export function clockMinutes(entries: TimeSpan[], now: Date = new Date()): number {
  return personMinutes(entries.map((e) => ({ ...e, people: 1 })), now);
}
/** 95 -> "1 h 35 min" */
export function hoursLabel(mins: number): string {
  if (mins <= 0) return "0 min";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h ? `${h} h${m ? ` ${m} min` : ""}` : `${m} min`;
}

/* ---------- routes ---------- */

export type Pt = { lat: number; lng: number };
const rad = (d: number) => (d * Math.PI) / 180;
/** Straight-line distance in km. */
export function haversineKm(a: Pt, b: Pt): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}
/**
 * Road distance and drive time are ESTIMATES from the straight line: roads run
 * about a third longer, and a truck with a trailer averages about 40 km/h
 * across town with a minute lost at each end. Good enough to compare one
 * order against another and to spot a scattered day; not a navigation time.
 */
export const ROAD_FACTOR = 1.35;
export const AVG_KMH = 40;
export function legEstimate(a: Pt, b: Pt): { km: number; minutes: number } {
  const km = haversineKm(a, b) * ROAD_FACTOR;
  return { km, minutes: km < 0.05 ? 0 : Math.round((km / AVG_KMH) * 60 + 1) };
}

export type RouteStats = { km: number; driveMinutes: number; legs: ({ km: number; minutes: number } | null)[]; located: number };
/**
 * Totals for stops in the order given. `legs[i]` is the drive TO stop i (from
 * the yard, or from the stop before); null when either end has no map pin.
 * With a yard, the drive home from the last stop is included in the totals.
 */
export function routeStats(stops: (Pt | null)[], yard?: Pt | null): RouteStats {
  let km = 0;
  let min = 0;
  let prev: Pt | null = yard ?? null;
  const legs: RouteStats["legs"] = [];
  for (const s of stops) {
    if (s && prev) {
      const leg = legEstimate(prev, s);
      legs.push(leg);
      km += leg.km;
      min += leg.minutes;
    } else legs.push(null);
    if (s) prev = s;
  }
  if (yard && prev && prev !== yard) {
    const home = legEstimate(prev, yard);
    km += home.km;
    min += home.minutes;
  }
  return { km, driveMinutes: min, legs, located: stops.filter(Boolean).length };
}

/**
 * A good stop order: nearest neighbour from the yard (or from the first stop
 * when no yard is set), then 2-opt swaps until no swap shortens the drive.
 * Returns the new order as indexes into `stops`. Stops with no pin keep their
 * relative order at the end, since there is nothing to place them by.
 */
export function optimizeOrder(stops: (Pt | null)[], yard?: Pt | null): number[] {
  const have = stops.map((s, i) => ({ s, i })).filter((x): x is { s: Pt; i: number } => !!x.s);
  const none = stops.map((s, i) => ({ s, i })).filter((x) => !x.s).map((x) => x.i);
  if (have.length < 3 && !(yard && have.length === 2)) return [...have.map((x) => x.i), ...none];

  const left = [...have];
  const order: { s: Pt; i: number }[] = [];
  let at: Pt = yard ?? left[0].s;
  if (!yard) order.push(left.shift()!);
  while (left.length) {
    let best = 0;
    let bestD = Infinity;
    for (let k = 0; k < left.length; k++) {
      const d = haversineKm(at, left[k].s);
      if (d < bestD) { bestD = d; best = k; }
    }
    const [next] = left.splice(best, 1);
    order.push(next);
    at = next.s;
  }

  const length = (o: { s: Pt }[]) => {
    let t = 0;
    let p: Pt | null = yard ?? null;
    for (const x of o) { if (p) t += haversineKm(p, x.s); p = x.s; }
    if (yard && p) t += haversineKm(p, yard);
    return t;
  };
  // Without a yard the first stop is the anchor the day starts from, so it stays put.
  const first = yard ? 0 : 1;
  let improved = true;
  let guard = 0;
  let bestLen = length(order);
  while (improved && guard++ < 50) {
    improved = false;
    for (let a = first; a < order.length - 1; a++) {
      for (let b = a + 1; b < order.length; b++) {
        const cand = [...order.slice(0, a), ...order.slice(a, b + 1).reverse(), ...order.slice(b + 1)];
        const len = length(cand);
        if (len + 1e-9 < bestLen) {
          order.splice(0, order.length, ...cand);
          bestLen = len;
          improved = true;
        }
      }
    }
  }
  return [...order.map((x) => x.i), ...none];
}

/** The yard the trucks leave from, set by the owner in CRM Settings. */
export type Yard = { label: string; lat: number; lng: number };
export function cleanYard(v: unknown): Yard | null {
  if (!v || typeof v !== "object") return null;
  const y = v as Partial<Yard>;
  if (typeof y.lat !== "number" || typeof y.lng !== "number" || !Number.isFinite(y.lat) || !Number.isFinite(y.lng)) return null;
  if (Math.abs(y.lat) > 90 || Math.abs(y.lng) > 180) return null;
  return { label: typeof y.label === "string" ? y.label.slice(0, 120) : "Yard", lat: y.lat, lng: y.lng };
}
