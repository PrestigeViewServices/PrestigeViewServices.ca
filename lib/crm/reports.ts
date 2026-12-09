import type { PrismaClient } from "@prisma/client";
import { mergeServices, servicesIn, servicesInJobberWork } from "./cross-sell";
import { toCents } from "./jobber-map";
import { builtJobberIds } from "./jobber-work";
import { torontoDay } from "./quote-shared";
import { addDays, isYmd, personMinutes } from "./schedule-shared";
import { getSetting, setSetting, type ModuleSource } from "./settings";

/**
 * The owner's reports. Nothing here writes to client records, Jobber or
 * QuickBooks: it only reads and adds up.
 *
 * Each number comes from wherever that part of the business is run today.
 * While Invoices (or Quotes) is still on Jobber, revenue (or quote
 * conversion) is read from the copy of Jobber's data made by the import, so
 * the page is useful before anything is switched over. After the switch the
 * CRM's own records are used and the Jobber copy stays in as history.
 * Schedule, crew time and recurring work always come from the CRM's own
 * jobs and visits.
 *
 * The adding-up is in pure functions so it can be tested without a database.
 */

type Db = PrismaClient;

/* ---------- periods ---------- */

export const PERIOD_KEYS = ["month", "last_month", "quarter", "ytd", "last12", "last_year"] as const;
export type PeriodKey = (typeof PERIOD_KEYS)[number];
export const PERIOD_LABEL: Record<PeriodKey, string> = {
  month: "This month",
  last_month: "Last month",
  quarter: "This quarter",
  ytd: "This year",
  last12: "Last 12 months",
  last_year: "Last year",
};
export const isPeriodKey = (v: unknown): v is PeriodKey => typeof v === "string" && (PERIOD_KEYS as readonly string[]).includes(v);

export type Period = { key: PeriodKey; label: string; from: string; to: string; months: string[]; prevFrom: string; prevTo: string };

const pad = (n: number) => String(n).padStart(2, "0");
const ym = (y: number, m: number) => `${y}-${pad(m)}`;
/** Move a year and month (1 to 12) by a number of months. */
export function shiftMonth(y: number, m: number, by: number): [number, number] {
  const i = y * 12 + (m - 1) + by;
  return [Math.floor(i / 12), (i % 12) + 1];
}
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const monthStart = (y: number, m: number) => `${ym(y, m)}-01`;
const monthEnd = (y: number, m: number) => `${ym(y, m)}-${pad(lastDay(y, m))}`;

/** The months (YYYY-MM) from one day to another, both included. */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = [Number(from.slice(0, 4)), Number(from.slice(5, 7))];
  const end = to.slice(0, 7);
  for (let i = 0; i < 240; i++) {
    out.push(ym(y, m));
    if (ym(y, m) >= end) break;
    [y, m] = shiftMonth(y, m, 1);
  }
  return out;
}

/**
 * A reporting period, and the period just before it of the same length to
 * compare against. Periods that are still running end today, and are
 * compared with the same number of days of the one before.
 */
export function periodFor(key: PeriodKey, today: string = torontoDay()): Period {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const d = Number(today.slice(8, 10));
  const sameDay = (yy: number, mm: number) => `${ym(yy, mm)}-${pad(Math.min(d, lastDay(yy, mm)))}`;
  let from: string, to: string, prevFrom: string, prevTo: string;
  if (key === "month") {
    const [py, pm] = shiftMonth(y, m, -1);
    [from, to, prevFrom, prevTo] = [monthStart(y, m), today, monthStart(py, pm), sameDay(py, pm)];
  } else if (key === "last_month") {
    const [ly, lm] = shiftMonth(y, m, -1);
    const [py, pm] = shiftMonth(y, m, -2);
    [from, to, prevFrom, prevTo] = [monthStart(ly, lm), monthEnd(ly, lm), monthStart(py, pm), monthEnd(py, pm)];
  } else if (key === "quarter") {
    const qm = m - ((m - 1) % 3);
    const [py, pm] = shiftMonth(y, qm, -3);
    const [ey, em] = shiftMonth(py, pm, m - qm);
    [from, to, prevFrom, prevTo] = [monthStart(y, qm), today, monthStart(py, pm), sameDay(ey, em)];
  } else if (key === "ytd") {
    [from, to, prevFrom, prevTo] = [`${y}-01-01`, today, `${y - 1}-01-01`, sameDay(y - 1, m)];
  } else if (key === "last12") {
    const [fy, fm] = shiftMonth(y, m, -11);
    const [py, pm] = shiftMonth(fy, fm, -12);
    [from, to, prevFrom, prevTo] = [monthStart(fy, fm), today, monthStart(py, pm), sameDay(y - 1, m)];
  } else {
    [from, to, prevFrom, prevTo] = [`${y - 1}-01-01`, `${y - 1}-12-31`, `${y - 2}-01-01`, `${y - 2}-12-31`];
  }
  return { key, label: PERIOD_LABEL[key], from, to, months: monthsBetween(from, to), prevFrom, prevTo };
}

const within = (day: string | null, from: string, to: string) => !!day && day >= from && day <= to;
/** Change from one number to another as a whole percent, or null when there is nothing to compare with. */
export const changePct = (now: number, before: number): number | null => (before > 0 ? Math.round(((now - before) / before) * 100) : null);
export const pct = (part: number, whole: number): number | null => (whole > 0 ? Math.round((part / whole) * 100) : null);

/* ---------- the rows everything is added up from ---------- */

/** One invoice that was sent, wherever it lives. */
export type InvoiceRow = { client: string; date: string | null; dueDate: string | null; subtotalCents: number; totalCents: number; balanceCents: number };
/** One quote that left the building. */
export type QuoteRow = { client: string; sentOn: string | null; outcome: "open" | "won" | "lost"; valueCents: number };
export type ClientRow = { id: string; name: string; source: string; createdOn: string; status: string };

/* ---------- revenue ---------- */

export type Revenue = { invoicedCents: number; count: number; avgCents: number; prevCents: number; changePct: number | null };

export function revenue(rows: InvoiceRow[], p: Pick<Period, "from" | "to" | "prevFrom" | "prevTo">): Revenue {
  let now = 0, count = 0, before = 0;
  for (const r of rows) {
    if (within(r.date, p.from, p.to)) { now += r.subtotalCents; count++; }
    else if (within(r.date, p.prevFrom, p.prevTo)) before += r.subtotalCents;
  }
  return { invoicedCents: now, count, avgCents: count ? Math.round(now / count) : 0, prevCents: before, changePct: changePct(now, before) };
}

export function revenueByMonth(rows: InvoiceRow[], months: string[]): { month: string; cents: number }[] {
  const by = new Map(months.map((m) => [m, 0]));
  for (const r of rows) {
    const m = r.date?.slice(0, 7);
    if (m && by.has(m)) by.set(m, (by.get(m) ?? 0) + r.subtotalCents);
  }
  return months.map((m) => ({ month: m, cents: by.get(m) ?? 0 }));
}

/* ---------- receivables ---------- */

export type Aging = { totalCents: number; count: number; overdueCents: number; buckets: { label: string; cents: number; count: number }[] };

export function aging(rows: InvoiceRow[], today: string): Aging {
  const b = [
    { label: "Not due yet", cents: 0, count: 0 },
    { label: "1 to 30 days late", cents: 0, count: 0 },
    { label: "31 to 60 days late", cents: 0, count: 0 },
    { label: "Over 60 days late", cents: 0, count: 0 },
  ];
  const out: Aging = { totalCents: 0, count: 0, overdueCents: 0, buckets: b };
  for (const r of rows) {
    if (r.balanceCents <= 0) continue;
    out.totalCents += r.balanceCents;
    out.count++;
    const due = r.dueDate ?? r.date;
    const i = !due || due >= today ? 0 : due >= addDays(today, -30) ? 1 : due >= addDays(today, -60) ? 2 : 3;
    b[i].cents += r.balanceCents;
    b[i].count++;
    if (i > 0) out.overdueCents += r.balanceCents;
  }
  return out;
}

/* ---------- revenue per client ---------- */

export type PerClient = { clients: number; avgCents: number; top: { client: string; cents: number; invoices: number; sharePct: number }[]; topSharePct: number | null };

export function perClient(rows: InvoiceRow[], p: Pick<Period, "from" | "to">, n = 10): PerClient {
  const by = new Map<string, { cents: number; invoices: number }>();
  let total = 0;
  for (const r of rows) {
    if (!within(r.date, p.from, p.to)) continue;
    const c = by.get(r.client) ?? { cents: 0, invoices: 0 };
    c.cents += r.subtotalCents;
    c.invoices++;
    by.set(r.client, c);
    total += r.subtotalCents;
  }
  const all = [...by.entries()].map(([client, v]) => ({ client, ...v, sharePct: pct(v.cents, total) ?? 0 })).sort((a, b) => b.cents - a.cents || a.client.localeCompare(b.client));
  const top = all.slice(0, n);
  return { clients: all.length, avgCents: all.length ? Math.round(total / all.length) : 0, top, topSharePct: pct(top.slice(0, 5).reduce((a, t) => a + t.cents, 0), total) };
}

/* ---------- quotes ---------- */

export type QuoteStats = { sent: number; won: number; lost: number; open: number; winPct: number | null; sentCents: number; wonCents: number; prevWinPct: number | null };

export function quoteStats(rows: QuoteRow[], p: Pick<Period, "from" | "to" | "prevFrom" | "prevTo">): QuoteStats {
  const out: QuoteStats = { sent: 0, won: 0, lost: 0, open: 0, winPct: null, sentCents: 0, wonCents: 0, prevWinPct: null };
  let prevSent = 0, prevWon = 0;
  for (const q of rows) {
    if (within(q.sentOn, p.from, p.to)) {
      out.sent++;
      out.sentCents += q.valueCents;
      out[q.outcome]++;
      if (q.outcome === "won") out.wonCents += q.valueCents;
    } else if (within(q.sentOn, p.prevFrom, p.prevTo)) {
      prevSent++;
      if (q.outcome === "won") prevWon++;
    }
  }
  out.winPct = pct(out.won, out.sent);
  out.prevWinPct = pct(prevWon, prevSent);
  return out;
}

/* ---------- recurring revenue ---------- */

export type RecurringJob = { billing: string; repeat: string | null; intervalDays: number | null; subtotalCents: number; division: string };
export type Recurring = { monthlyCents: number; perVisitJobs: number; contractCents: number; contractJobs: number; byDivision: { division: string; monthlyCents: number; contractCents: number; jobs: number }[] };

/** Visits in an average month for a repeating job. */
export function visitsPerMonth(repeat: string | null, intervalDays: number | null): number {
  if (repeat === "weekly") return 52 / 12;
  if (repeat === "biweekly") return 26 / 12;
  if (repeat === "monthly") return 1;
  if (repeat === "custom" && intervalDays && intervalDays > 0) return 365 / intervalDays / 12;
  return 0;
}

/**
 * What the active repeating jobs are worth. Jobs billed for each visit give a
 * monthly figure while they are in season. Fixed-price repeating jobs (a snow
 * season) are a contract total and are shown on their own, not spread by month.
 */
export function recurring(jobs: RecurringJob[]): Recurring {
  const out: Recurring = { monthlyCents: 0, perVisitJobs: 0, contractCents: 0, contractJobs: 0, byDivision: [] };
  const by = new Map<string, { division: string; monthlyCents: number; contractCents: number; jobs: number }>();
  for (const j of jobs) {
    const d = by.get(j.division) ?? { division: j.division, monthlyCents: 0, contractCents: 0, jobs: 0 };
    d.jobs++;
    if (j.billing === "fixed") {
      out.contractCents += j.subtotalCents;
      out.contractJobs++;
      d.contractCents += j.subtotalCents;
    } else {
      const m = Math.round(j.subtotalCents * visitsPerMonth(j.repeat, j.intervalDays));
      out.monthlyCents += m;
      out.perVisitJobs++;
      d.monthlyCents += m;
    }
    by.set(j.division, d);
  }
  out.byDivision = [...by.values()].sort((a, b) => b.monthlyCents + b.contractCents - (a.monthlyCents + a.contractCents));
  return out;
}

/* ---------- revenue per crew hour ---------- */

export type TimedVisit = { subtotalCents: number; minutes: number; division: string; crew: string | null };
export type CrewHours = {
  revenueCents: number; minutes: number; perHourCents: number | null; visits: number; timed: number;
  byDivision: { key: string; revenueCents: number; minutes: number; perHourCents: number | null; visits: number }[];
  byCrew: { key: string; revenueCents: number; minutes: number; perHourCents: number | null; visits: number }[];
};

/** Only visits with time logged count toward the rate, so a missing clock-in cannot flatter the number. */
export function crewHours(visits: TimedVisit[]): CrewHours {
  const group = (pick: (v: TimedVisit) => string) => {
    const by = new Map<string, { key: string; revenueCents: number; minutes: number; visits: number }>();
    for (const v of visits) {
      if (v.minutes <= 0) continue;
      const g = by.get(pick(v)) ?? { key: pick(v), revenueCents: 0, minutes: 0, visits: 0 };
      g.revenueCents += v.subtotalCents;
      g.minutes += v.minutes;
      g.visits++;
      by.set(g.key, g);
    }
    return [...by.values()].map((g) => ({ ...g, perHourCents: g.minutes > 0 ? Math.round(g.revenueCents / (g.minutes / 60)) : null })).sort((a, b) => (b.perHourCents ?? 0) - (a.perHourCents ?? 0));
  };
  const timed = visits.filter((v) => v.minutes > 0);
  const revenueCents = timed.reduce((a, v) => a + v.subtotalCents, 0);
  const minutes = timed.reduce((a, v) => a + v.minutes, 0);
  return { revenueCents, minutes, perHourCents: minutes > 0 ? Math.round(revenueCents / (minutes / 60)) : null, visits: visits.length, timed: timed.length, byDivision: group((v) => v.division), byCrew: group((v) => v.crew ?? "No crew") };
}

/* ---------- lead sources ---------- */

export const NO_SOURCE = "Not recorded";
export type SourceRow = { source: string; newClients: number; quotesSent: number; quotesWon: number; winPct: number | null; revenueCents: number; spendCents: number; costPerClientCents: number | null; returnPerDollar: number | null };

/**
 * How each lead source is paying off in a period: new clients it brought,
 * quotes sent and won for its clients, and what its clients were invoiced.
 * Revenue counts every client from that source, not only the new ones, so a
 * source is credited for the repeat work it keeps bringing in.
 */
export function leadSources(clients: ClientRow[], invoices: InvoiceRow[], quotes: QuoteRow[], spendBySource: Record<string, number>, p: Pick<Period, "from" | "to">): SourceRow[] {
  const sourceOf = new Map(clients.map((c) => [c.id, c.source || NO_SOURCE]));
  const rows = new Map<string, SourceRow>();
  const row = (source: string) => {
    let r = rows.get(source);
    if (!r) {
      r = { source, newClients: 0, quotesSent: 0, quotesWon: 0, winPct: null, revenueCents: 0, spendCents: 0, costPerClientCents: null, returnPerDollar: null };
      rows.set(source, r);
    }
    return r;
  };
  for (const c of clients) if (within(c.createdOn, p.from, p.to)) row(c.source || NO_SOURCE).newClients++;
  for (const i of invoices) if (within(i.date, p.from, p.to)) row(sourceOf.get(i.client) ?? NO_SOURCE).revenueCents += i.subtotalCents;
  for (const q of quotes) {
    if (!within(q.sentOn, p.from, p.to)) continue;
    const r = row(sourceOf.get(q.client) ?? NO_SOURCE);
    r.quotesSent++;
    if (q.outcome === "won") r.quotesWon++;
  }
  for (const [source, cents] of Object.entries(spendBySource)) if (cents > 0) row(source).spendCents += cents;
  return [...rows.values()]
    .map((r) => ({
      ...r,
      winPct: pct(r.quotesWon, r.quotesSent),
      costPerClientCents: r.spendCents > 0 && r.newClients > 0 ? Math.round(r.spendCents / r.newClients) : null,
      returnPerDollar: r.spendCents > 0 ? Math.round((r.revenueCents / r.spendCents) * 10) / 10 : null,
    }))
    .sort((a, b) => b.revenueCents - a.revenueCents || b.newClients - a.newClients || a.source.localeCompare(b.source));
}

/* ---------- marketing spend (the only thing this page stores) ---------- */

/** Month (YYYY-MM) -> lead source -> cents spent. */
export type Spend = Record<string, Record<string, number>>;

export function cleanSpend(v: unknown): Spend {
  const out: Spend = {};
  if (!v || typeof v !== "object") return out;
  for (const [month, by] of Object.entries(v as Record<string, unknown>)) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !by || typeof by !== "object") continue;
    const m: Record<string, number> = {};
    for (const [source, cents] of Object.entries(by as Record<string, unknown>)) {
      const name = source.trim().slice(0, 80);
      if (name && typeof cents === "number" && Number.isInteger(cents) && cents > 0 && cents <= 100_000_000) m[name] = cents;
    }
    if (Object.keys(m).length) out[month] = m;
  }
  return out;
}

export const marketingSpend = async (db: Db) => cleanSpend(await getSetting<unknown>(db, "reports.spend", {}));

export async function saveMonthSpend(db: Db, by: string, month: string, amounts: Record<string, number>): Promise<void> {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Pick a month");
  const all = await marketingSpend(db);
  const next = cleanSpend({ ...all, [month]: amounts });
  if (!next[month]) delete next[month];
  await setSetting(db, "reports.spend", next, by);
}

/** Spend per source over whole months. */
export function spendIn(spend: Spend, months: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const m of months) for (const [source, cents] of Object.entries(spend[m] ?? {})) out[source] = (out[source] ?? 0) + cents;
  return out;
}

/* ---------- cross-sell gaps ---------- */

export type ServiceGap = { service: string; have: number; without: number };

/** For each service: how many active clients have it, and how many active clients with other work do not. */
export function serviceGaps(clientServices: string[][], services: readonly string[]): ServiceGap[] {
  const withWork = clientServices.filter((s) => s.length > 0);
  return services.map((service) => {
    const have = withWork.filter((s) => s.includes(service)).length;
    return { service, have, without: withWork.length - have };
  });
}

/* ---------- loading the rows ---------- */

const ymd = (v: unknown): string | null => {
  if (v instanceof Date) return torontoDay(v);
  if (typeof v !== "string" || v.length < 10) return null;
  const head = v.slice(0, 10);
  if (!isYmd(head)) return null;
  // A date with a time is a moment: read it in business time. A bare date is already a day.
  return v.length > 10 ? torontoDay(new Date(v)) : head;
};

/**
 * Sent invoices. While Invoices is on Jobber they come from the copy of
 * Jobber's data. Once Invoices is on the CRM they come from the CRM, and the
 * Jobber copy (which the import no longer touches) stays in as history, so
 * the chart and year-over-year comparisons do not start over on switch day.
 * History never counts as money owed: only CRM invoices do from then on.
 */
export async function loadInvoiceRows(db: Db, source: ModuleSource): Promise<{ rows: InvoiceRow[]; taxIncluded: number; history: number }> {
  if (source !== "crm") return { ...(await jobberInvoiceRows(db)), history: 0 };
  // Jobber invoices that were brought over are CRM invoices now, so they are left out of the old copy.
  const old = await jobberInvoiceRows(db, await builtJobberIds(db, "invoice"));
  const list = await db.crmInvoice.findMany({
    where: { kind: "standard", status: { in: ["sent", "partial", "paid"] } },
    select: { customerId: true, issueDate: true, dueDate: true, subtotalCents: true, totalCents: true, paidCents: true },
    take: 50_000,
  });
  const rows: InvoiceRow[] = list.map((i) => ({ client: i.customerId, date: i.issueDate, dueDate: i.dueDate, subtotalCents: i.subtotalCents, totalCents: i.totalCents, balanceCents: Math.max(0, i.totalCents - i.paidCents) }));
  return { rows: [...rows, ...old.rows.map((r) => ({ ...r, balanceCents: 0 }))], taxIncluded: old.taxIncluded, history: old.rows.length };
}

async function jobberInvoiceRows(db: Db, skip: Set<string> = new Set()): Promise<{ rows: InvoiceRow[]; taxIncluded: number }> {
  const [list, map] = await Promise.all([
    db.$queryRaw<{ jid: string; client: string | null; status: string | null; issued: string | null; created: string | null; due: string | null; subtotal: string | null; total: string | null; balance: string | null }[]>`
      SELECT "jobberId" AS jid, "clientJobberId" AS client, data->>'invoiceStatus' AS status, data->>'issuedDate' AS issued, data->>'createdAt' AS created, data->>'dueDate' AS due,
             data->'amounts'->>'subtotal' AS subtotal, COALESCE(data->'amounts'->>'total', data->>'total') AS total, data->'amounts'->>'invoiceBalance' AS balance
      FROM "JobberRecord" WHERE kind = 'invoice' LIMIT 50000`,
    jobberClientMap(db),
  ]);
  let taxIncluded = 0;
  const rows: InvoiceRow[] = [];
  for (const r of list) {
    if (skip.has(r.jid)) continue;
    const status = (r.status ?? "").toLowerCase();
    if (/draft|void/.test(status)) continue;
    const total = toCents(r.total) ?? 0;
    const sub = toCents(r.subtotal);
    if (sub == null && total > 0) taxIncluded++;
    const balance = /paid|bad/.test(status) && !/past|await|unpaid/.test(status) ? 0 : toCents(r.balance) ?? (/(await|past|unpaid)/.test(status) ? total : 0);
    rows.push({ client: (r.client && map.get(r.client)) || `jobber:${r.client ?? "unknown"}`, date: ymd(r.issued) ?? ymd(r.created), dueDate: ymd(r.due), subtotalCents: sub ?? total, totalCents: total, balanceCents: Math.max(0, balance) });
  }
  return { rows, taxIncluded };
}

async function jobberClientMap(db: Db): Promise<Map<string, string>> {
  const list = await db.customer.findMany({ where: { jobberClientId: { not: null } }, select: { id: true, jobberClientId: true }, take: 100_000 });
  return new Map(list.map((c) => [c.jobberClientId as string, c.id]));
}

/** Quotes that were sent. Same rule as invoices: Jobber's copy while Quotes is on Jobber, then the CRM's quotes with the Jobber copy kept as history. */
export async function loadQuoteRows(db: Db, source: ModuleSource): Promise<QuoteRow[]> {
  if (source !== "crm") return jobberQuoteRows(db);
  const old = await jobberQuoteRows(db, await builtJobberIds(db, "quote"));
  const list = await db.crmQuote.findMany({ where: { sentAt: { not: null } }, select: { customerId: true, sentAt: true, status: true, subtotalCents: true, discountCents: true }, take: 50_000 });
  const rows: QuoteRow[] = list.map((q) => ({ client: q.customerId, sentOn: ymd(q.sentAt), outcome: /approved|converted/.test(q.status) ? "won" : /declined|expired|archived/.test(q.status) ? "lost" : "open", valueCents: Math.max(0, q.subtotalCents - q.discountCents) }));
  // A quote still waiting in the frozen Jobber copy will never be answered there: count it as sent, not as open.
  return [...rows, ...old.map((q) => (q.outcome === "open" ? { ...q, outcome: "lost" as const } : q))];
}

async function jobberQuoteRows(db: Db, skip: Set<string> = new Set()): Promise<QuoteRow[]> {
  const [list, map] = await Promise.all([
    db.$queryRaw<{ jid: string; client: string | null; status: string | null; sent: string | null; created: string | null; total: string | null }[]>`
      SELECT "jobberId" AS jid, "clientJobberId" AS client, data->>'quoteStatus' AS status, data->>'sentAt' AS sent, data->>'createdAt' AS created, COALESCE(data->'amounts'->>'subtotal', data->'amounts'->>'total', data->>'total') AS total
      FROM "JobberRecord" WHERE kind = 'quote' LIMIT 50000`,
    jobberClientMap(db),
  ]);
  const rows: QuoteRow[] = [];
  for (const r of list) {
    if (skip.has(r.jid)) continue;
    const status = (r.status ?? "").toLowerCase();
    if (!status || status === "draft") continue;
    rows.push({ client: (r.client && map.get(r.client)) || `jobber:${r.client ?? "unknown"}`, sentOn: ymd(r.sent) ?? ymd(r.created), outcome: /approved|converted/.test(status) ? "won" : /archived|declined|expired/.test(status) ? "lost" : "open", valueCents: toCents(r.total) ?? 0 });
  }
  return rows;
}

/** Money that came in, by the day it was received. CRM payments only: Jobber's copy has no payment dates. */
export async function collected(db: Db, p: Pick<Period, "from" | "to">): Promise<{ cents: number; refundsCents: number; count: number }> {
  const list = await db.crmPayment.findMany({
    where: { method: { not: "credit" }, receivedAt: { gte: new Date(`${addDays(p.from, -1)}T00:00:00Z`), lte: new Date(`${addDays(p.to, 1)}T23:59:59Z`) } },
    select: { amountCents: true, receivedAt: true },
    take: 50_000,
  });
  const out = { cents: 0, refundsCents: 0, count: 0 };
  for (const x of list) {
    if (!within(torontoDay(x.receivedAt), p.from, p.to)) continue;
    out.cents += x.amountCents;
    if (x.amountCents < 0) out.refundsCents += -x.amountCents;
    else out.count++;
  }
  return out;
}

export type Booked = { next7Cents: number; next7: number; next30Cents: number; next30: number; next90Cents: number; next90: number; unscheduledCents: number; unscheduled: number; approvedQuotesCents: number; approvedQuotes: number; notInvoicedCents: number; notInvoiced: number };

/** Work on the books: scheduled visits ahead, visits waiting for a day, approved quotes not yet a job, and finished work not yet invoiced. */
export async function bookedWork(db: Db, today: string = torontoDay()): Promise<Booked> {
  const live = { in: ["scheduled", "on_my_way", "in_progress"] };
  const sum = (to: string) => db.crmVisit.aggregate({ where: { date: { gte: today, lte: to }, status: live, job: { status: "active" } }, _sum: { subtotalCents: true }, _count: true });
  const [w, m, q, un, quotes, ready] = await Promise.all([
    sum(addDays(today, 6)),
    sum(addDays(today, 29)),
    sum(addDays(today, 89)),
    db.crmVisit.aggregate({ where: { job: { status: "active" }, OR: [{ date: null, status: "scheduled" }, { status: "skipped" }] }, _sum: { subtotalCents: true }, _count: true }),
    db.crmQuote.aggregate({ where: { status: "approved" }, _sum: { subtotalCents: true, discountCents: true }, _count: true }),
    db.crmVisit.aggregate({ where: { status: "completed", invoiceId: null, subtotalCents: { gt: 0 }, job: { billing: { not: "fixed" } } }, _sum: { subtotalCents: true }, _count: true }),
  ]);
  return {
    next7Cents: w._sum.subtotalCents ?? 0, next7: w._count,
    next30Cents: m._sum.subtotalCents ?? 0, next30: m._count,
    next90Cents: q._sum.subtotalCents ?? 0, next90: q._count,
    unscheduledCents: un._sum.subtotalCents ?? 0, unscheduled: un._count,
    approvedQuotesCents: Math.max(0, (quotes._sum.subtotalCents ?? 0) - (quotes._sum.discountCents ?? 0)), approvedQuotes: quotes._count,
    notInvoicedCents: ready._sum.subtotalCents ?? 0, notInvoiced: ready._count,
  };
}

export async function loadRecurringJobs(db: Db): Promise<RecurringJob[]> {
  return db.crmJob.findMany({ where: { status: "active", kind: "recurring" }, select: { billing: true, repeat: true, intervalDays: true, subtotalCents: true, division: true }, take: 20_000 });
}

/** Finished per-visit work in the period, with the crew time logged on it. Fixed-price jobs earn over the whole job, so they are left out of the hourly rate. */
export async function loadTimedVisits(db: Db, p: Pick<Period, "from" | "to">): Promise<TimedVisit[]> {
  const list = await db.crmVisit.findMany({
    where: { status: "completed", date: { gte: p.from, lte: p.to }, job: { billing: { not: "fixed" } } },
    select: { subtotalCents: true, crew: { select: { name: true } }, job: { select: { division: true } }, timeEntries: { select: { startedAt: true, endedAt: true, people: true } } },
    take: 50_000,
  });
  return list.map((v) => ({ subtotalCents: v.subtotalCents, minutes: personMinutes(v.timeEntries.filter((t) => t.endedAt)), division: v.job.division, crew: v.crew?.name ?? null }));
}

export async function loadClientRows(db: Db): Promise<ClientRow[]> {
  const list = await db.customer.findMany({ select: { id: true, firstName: true, lastName: true, companyName: true, leadSource: true, createdAt: true, status: true }, take: 100_000 });
  return list.map((c) => ({ id: c.id, name: c.companyName || [c.firstName, c.lastName].filter(Boolean).join(" "), source: (c.leadSource ?? "").trim(), createdOn: torontoDay(c.createdAt), status: c.status }));
}

/**
 * The services each active client has: from the CRM's active jobs, plus the
 * jobs copied from Jobber (by the words in their titles), so the gaps are
 * worth reading before Jobs is switched over.
 */
export async function loadClientServices(db: Db, today: string = torontoDay()): Promise<string[][]> {
  const [jobs, staged, clients] = await Promise.all([
    db.crmJob.findMany({ where: { status: "active", customer: { status: "active" } }, select: { customerId: true, division: true, title: true, lines: { select: { name: true } } }, take: 20_000 }),
    db.$queryRaw<{ client: string | null; title: string | null; status: string | null; started: string | null; created: string | null }[]>`
      SELECT "clientJobberId" AS client, data->>'title' AS title, data->>'jobStatus' AS status, data->>'startAt' AS started, data->>'createdAt' AS created
      FROM "JobberRecord" WHERE kind = 'job' LIMIT 50000`,
    db.customer.findMany({ where: { status: "active", jobberClientId: { not: null } }, select: { id: true, jobberClientId: true }, take: 100_000 }),
  ]);
  const idOf = new Map(clients.map((c) => [c.jobberClientId as string, c.id]));
  const crm = new Map<string, typeof jobs>();
  for (const j of jobs) crm.set(j.customerId, [...(crm.get(j.customerId) ?? []), j]);
  const old = new Map<string, { kind: string; title: string; status: string | null; date: string | null }[]>();
  for (const r of staged) {
    const id = r.client ? idOf.get(r.client) : undefined;
    if (!id || !r.title) continue;
    old.set(id, [...(old.get(id) ?? []), { kind: "job", title: r.title, status: r.status, date: ymd(r.started) ?? ymd(r.created) }]);
  }
  const ids = new Set([...crm.keys(), ...old.keys()]);
  return [...ids].map((id) => mergeServices(servicesIn(crm.get(id) ?? []), servicesInJobberWork(old.get(id) ?? [], today))).filter((s) => s.length > 0);
}
