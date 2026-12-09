import type { PrismaClient } from "@prisma/client";
import type { WorkSummary } from "./jobber-map";

/**
 * A client's quotes, jobs, visits and invoices held in the CRM, in the shape
 * the client page lists. Read-only.
 *
 * The client page used to list only the copies of Jobber's records. Once the
 * transfer turns those copies into real CRM records they are listed from
 * here instead, each one opening its CRM page, so the page stays complete
 * after Jobber is gone.
 */

const label = (status: string) => status.replace(/_/g, " ");

/** A "YYYY-MM-DD" day as a sortable stamp that still reads as that day in the business's timezone. */
const stamp = (day: string | null) => (day ? `${day}T17:00:00.000Z` : null);

export type CrmWork = WorkSummary & { href: string; when: string | null };

export async function crmWorkFor(db: PrismaClient, customerId: string): Promise<CrmWork[]> {
  const [quotes, jobs, visits, invoices] = await Promise.all([
    db.crmQuote.findMany({ where: { customerId }, orderBy: { createdAt: "desc" }, take: 60, select: { id: true, number: true, title: true, status: true, totalCents: true, sentAt: true, createdAt: true } }),
    db.crmJob.findMany({ where: { customerId }, orderBy: { createdAt: "desc" }, take: 60, select: { id: true, number: true, title: true, status: true, totalCents: true, startDate: true, createdAt: true } }),
    db.crmVisit.findMany({ where: { customerId }, orderBy: [{ date: "desc" }, { createdAt: "desc" }], take: 150, select: { id: true, title: true, status: true, totalCents: true, date: true } }),
    db.crmInvoice.findMany({ where: { customerId }, orderBy: { number: "desc" }, take: 60, select: { id: true, number: true, title: true, status: true, totalCents: true, paidCents: true, issueDate: true, createdAt: true } }),
  ]);
  const base = { propertyJobberId: null, url: null };
  return [
    ...quotes.map((q) => ({ ...base, kind: "quote" as const, jobberId: q.id, number: String(q.number), title: q.title, status: label(q.status), date: (q.sentAt ?? q.createdAt).toISOString(), when: null, totalCents: q.totalCents, balanceCents: null, href: `/admin/crm/quotes/${q.id}` })),
    ...jobs.map((j) => ({ ...base, kind: "job" as const, jobberId: j.id, number: String(j.number), title: j.title, status: label(j.status), date: stamp(j.startDate) ?? j.createdAt.toISOString(), when: j.startDate, totalCents: j.totalCents, balanceCents: null, href: `/admin/crm/jobs/${j.id}` })),
    ...visits.map((v) => ({ ...base, kind: "visit" as const, jobberId: v.id, number: null, title: v.title, status: label(v.status), date: stamp(v.date), when: v.date, totalCents: v.totalCents > 0 ? v.totalCents : null, balanceCents: null, href: `/admin/crm/visits/${v.id}` })),
    ...invoices.map((i) => ({ ...base, kind: "invoice" as const, jobberId: i.id, number: String(i.number), title: i.title, status: label(i.status), date: stamp(i.issueDate) ?? i.createdAt.toISOString(), when: i.issueDate, totalCents: i.totalCents, balanceCents: i.status === "void" || i.status === "draft" ? 0 : Math.max(0, i.totalCents - i.paidCents), href: `/admin/crm/invoices/${i.id}` })),
  ];
}

/** Visits still to come: dated today or later and not finished, cancelled or skipped. Soonest first. */
export function upcomingVisits<T extends { kind: string; status: string | null; date: string | null; when?: string | null }>(work: T[], today: string, nowIso: string): T[] {
  return work
    .filter((w) => w.kind === "visit" && !/complet|cancel|skip/.test(w.status ?? ""))
    .filter((w) => (w.when ? w.when >= today : (w.date ?? "") >= nowIso))
    .sort((a, b) => (a.when ?? a.date ?? "").localeCompare(b.when ?? b.date ?? ""));
}
