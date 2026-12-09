import type { PrismaClient } from "@prisma/client";
import { guessCategory } from "./catalog";
import {
  mapJobberInvoice,
  mapJobberJob,
  mapJobberQuote,
  mapJobberRequest,
  mapJobberVisit,
  listOf,
  type MappedLine,
} from "./jobber-map";

/**
 * The second half of the Jobber transfer: turns the staged copies of Jobber's
 * requests, quotes, jobs, invoices and visits into real CRM records, so the
 * business can run from here and Jobber can be closed.
 *
 * Still one-way and still never writes to Jobber. What keeps it safe:
 *
 *   * Every record keeps Jobber's id, so running it again updates the same
 *     record and never makes a second one.
 *   * Nothing here sends anything. Records are written straight to the
 *     database, past every "tell the client" hook. Imported quotes have
 *     follow-ups off, imported invoices are never chased automatically and
 *     never copied to QuickBooks, and imported visits get no reminders while
 *     Jobs is still on Jobber (see the filters in quotes, invoices, qbo and
 *     reminders).
 *   * A repeating Jobber job comes over as one job with the visits Jobber
 *     booked, each pinned in place. It is NOT set to repeat here, or the CRM
 *     would book a second set of visits beside Jobber's.
 *   * While a module is still on Jobber, Jobber wins and its records here are
 *     refreshed. Once the owner moves a module to the CRM, records already
 *     here are left exactly as they are.
 */

type Db = PrismaClient;

export const WORK_KINDS = ["request", "quote", "job", "invoice", "visit"] as const;
export type WorkKind = (typeof WORK_KINDS)[number];

export type WorkOutcome = "created" | "updated" | "same" | { skipped: string };

/** Which modules the owner has already moved to the CRM. */
export type WorkModules = { requests: boolean; quotes: boolean; jobs: boolean; invoices: boolean };

export const NO_CLIENT = "could not be matched to a client and were left out";
const BY = "Jobber import";

const skipped = (why: string): WorkOutcome => ({ skipped: why });

async function customerFor(db: Db, clientJobberId: string | null): Promise<string | null> {
  if (!clientJobberId) return null;
  return (await db.customer.findUnique({ where: { jobberClientId: clientJobberId }, select: { id: true } }))?.id ?? null;
}

/** The CRM property for a Jobber property, only when it belongs to this client. */
async function propertyFor(db: Db, propertyJobberId: string | null, customerId: string): Promise<string | null> {
  if (!propertyJobberId) return null;
  const p = await db.property.findUnique({ where: { jobberPropertyId: propertyJobberId }, select: { id: true, customerId: true } });
  return p && p.customerId === customerId ? p.id : null;
}

type LineRow = { name: string; description: string | null; qtyHundredths: number; unitPriceCents: number; unitCostCents?: number; taxable: boolean };
const lineKey = (l: LineRow, cost: boolean) => [l.name, l.description ?? "", l.qtyHundredths, l.unitPriceCents, cost ? l.unitCostCents ?? 0 : 0, l.taxable].join("|");
const sameLines = (a: LineRow[], b: MappedLine[], cost = true) => a.length === b.length && a.every((l, i) => lineKey(l, cost) === lineKey(b[i], cost));

/** True when any owned field differs. Dates compare by time. */
function dirty(before: Record<string, unknown>, next: Record<string, unknown>): boolean {
  return Object.keys(next).some((k) => {
    const a = before[k];
    const b = next[k];
    if (a instanceof Date || b instanceof Date) return (a instanceof Date ? a.getTime() : a) !== (b instanceof Date ? b.getTime() : b);
    return a !== b;
  });
}

// ---- Numbers ------------------------------------------------------------------

const SERIAL: Partial<Record<WorkKind, { table: string; field: string }>> = {
  quote: { table: "CrmQuote", field: "quoteNumber" },
  job: { table: "CrmJob", field: "jobNumber" },
};

/**
 * Quotes and jobs keep Jobber's number where it is free. Before a kind is
 * built, its counter is moved past both the CRM's highest number and Jobber's
 * highest, so a record that cannot keep its number (the CRM already used it)
 * gets a fresh one above everything, and so do records made here afterwards.
 */
export async function prepareNumbers(db: Db, kind: WorkKind): Promise<void> {
  const s = SERIAL[kind];
  if (!s) return;
  const staged = await db.$queryRawUnsafe<{ max: number | null }[]>(
    `SELECT MAX((data->>'${s.field}')::int) AS max FROM "JobberRecord" WHERE kind = $1 AND data->>'${s.field}' ~ '^[0-9]{1,8}$'`,
    kind
  );
  const top = Number(staged[0]?.max ?? 0) || 0;
  await db.$queryRawUnsafe(
    `SELECT setval(pg_get_serial_sequence('"${s.table}"', 'number'), GREATEST((SELECT COALESCE(MAX(number), 0) FROM "${s.table}"), $1::int, 1))`,
    top
  );
}

// ---- Requests -----------------------------------------------------------------

export async function buildRequest(db: Db, raw: unknown, on: WorkModules): Promise<WorkOutcome> {
  const m = mapJobberRequest(raw);
  if (!m) return skipped("could not be read");
  const customerId = await customerFor(db, m.clientJobberId);
  if (!customerId) return skipped(NO_CLIENT);
  const propertyId = await propertyFor(db, m.propertyJobberId, customerId);
  const existing = await db.crmRequest.findUnique({ where: { jobberRequestId: m.jobberId } });
  const owned = { customerId, propertyId, title: m.title, status: m.status, details: m.details, assessmentAt: m.assessmentAt };
  if (!existing) {
    await db.crmRequest.create({
      data: { ...owned, source: "jobber", jobberRequestId: m.jobberId, createdByName: BY, ...(m.createdAt ? { createdAt: m.createdAt } : {}) },
    });
    return "created";
  }
  if (on.requests || !dirty(existing as unknown as Record<string, unknown>, owned)) return "same";
  await db.crmRequest.update({ where: { id: existing.id }, data: owned });
  return "updated";
}

// ---- Quotes -------------------------------------------------------------------

export async function buildQuote(db: Db, raw: unknown, on: WorkModules): Promise<WorkOutcome> {
  const m = mapJobberQuote(raw);
  if (!m) return skipped("could not be read");
  const customerId = await customerFor(db, m.clientJobberId);
  if (!customerId) return skipped(NO_CLIENT);
  const propertyId = await propertyFor(db, m.propertyJobberId, customerId);
  const existing = await db.crmQuote.findUnique({ where: { jobberQuoteId: m.jobberId }, include: { lines: { orderBy: { sort: "asc" } } } });

  const owned = {
    customerId,
    propertyId,
    title: m.title,
    status: m.status,
    message: m.message,
    discountKind: m.discountCents > 0 ? "amount" : "none",
    discountValue: m.discountCents,
    depositKind: m.depositCents > 0 ? "amount" : "none",
    depositValue: m.depositCents,
    subtotalCents: m.subtotalCents,
    discountCents: m.discountCents,
    taxCents: m.taxCents,
    totalCents: m.totalCents,
    depositCents: m.depositCents,
    sentAt: m.sentAt,
    approvedAt: m.approvedAt,
    convertedAt: m.convertedAt,
    archivedAt: m.archivedAt,
  };
  const lines = m.lines.map((l, sort) => ({ ...l, sort, kind: "item" }));

  if (!existing) {
    const free = m.number !== null && !(await db.crmQuote.findUnique({ where: { number: m.number }, select: { id: true } }));
    await db.crmQuote.create({
      data: {
        ...owned,
        ...(free && m.number !== null ? { number: m.number } : {}),
        jobberQuoteId: m.jobberId,
        // Never chased automatically: the client was dealt with in Jobber.
        followUpsOn: false,
        internalNotes: `Brought over from Jobber${m.number !== null && !free ? ` (quote #${m.number} there)` : ""}.`,
        approvedVia: m.approvedAt ? "jobber" : null,
        approvedName: m.approvedAt ? "Approved in Jobber" : null,
        createdByName: BY,
        ...(m.createdAt ? { createdAt: m.createdAt } : {}),
        lines: { create: lines },
      },
    });
    return "created";
  }
  // A quote someone already turned into a job here is no longer Jobber's to change.
  if (on.quotes) return "same";
  const linesChanged = !sameLines(existing.lines, m.lines);
  if (!linesChanged && !dirty(existing as unknown as Record<string, unknown>, owned)) return "same";
  await db.$transaction([
    ...(linesChanged ? [db.crmQuoteLine.deleteMany({ where: { quoteId: existing.id } })] : []),
    db.crmQuote.update({ where: { id: existing.id }, data: { ...owned, ...(linesChanged ? { lines: { create: lines } } : {}) } }),
  ]);
  return "updated";
}

// ---- Jobs ---------------------------------------------------------------------

export async function buildJob(db: Db, raw: unknown, on: WorkModules): Promise<WorkOutcome> {
  const m = mapJobberJob(raw);
  if (!m) return skipped("could not be read");
  const customerId = await customerFor(db, m.clientJobberId);
  if (!customerId) return skipped(NO_CLIENT);
  const propertyId = await propertyFor(db, m.propertyJobberId, customerId);
  const existing = await db.crmJob.findUnique({ where: { jobberJobId: m.jobberId }, include: { lines: { orderBy: { sort: "asc" } } } });

  const owned = {
    customerId,
    propertyId,
    title: m.title,
    status: m.status,
    subtotalCents: m.subtotalCents,
    taxCents: m.taxCents,
    totalCents: m.totalCents,
    startDate: m.startDate,
    endDate: m.endDate,
    instructions: m.instructions,
    billing: m.billing,
    completedAt: m.completedAt,
  };
  const lines = m.lines.map((l, sort) => ({ ...l, sort }));

  if (!existing) {
    const free = m.number !== null && !(await db.crmJob.findUnique({ where: { number: m.number }, select: { id: true } }));
    // Link the quote it came from, when that quote is here and not already tied to a job.
    const quote = m.quoteJobberId
      ? await db.crmQuote.findUnique({ where: { jobberQuoteId: m.quoteJobberId }, select: { id: true, job: { select: { id: true } } } })
      : null;
    const notes = [
      `Brought over from Jobber${m.number !== null && !free ? ` (job #${m.number} there)` : ""}.`,
      m.repeats
        ? `It repeated in Jobber: ${m.repeats}. The visits Jobber booked came over as they were. It is not set to repeat here, so nothing gets booked twice: set the repeat on this job when you move Jobs to the CRM.`
        : null,
    ]
      .filter(Boolean)
      .join("\n");
    await db.crmJob.create({
      data: {
        ...owned,
        ...(free && m.number !== null ? { number: m.number } : {}),
        jobberJobId: m.jobberId,
        quoteId: quote && !quote.job ? quote.id : null,
        division: guessCategory([m.title, ...m.lines.map((l) => l.name)].join(" ")),
        // Always one-off here, even when it repeated in Jobber. See the note at the top.
        kind: "one_off",
        notes,
        createdByName: BY,
        ...(m.createdAt ? { createdAt: m.createdAt } : {}),
        lines: { create: lines },
      },
    });
    return "created";
  }
  if (on.jobs) return "same";
  const linesChanged = !sameLines(existing.lines, m.lines);
  if (!linesChanged && !dirty(existing as unknown as Record<string, unknown>, owned)) return "same";
  await db.$transaction([
    ...(linesChanged ? [db.crmJobLine.deleteMany({ where: { jobId: existing.id } })] : []),
    db.crmJob.update({ where: { id: existing.id }, data: { ...owned, ...(linesChanged ? { lines: { create: lines } } : {}) } }),
  ]);
  return "updated";
}

// ---- Invoices and what was paid on them -----------------------------------------

/** The newest payment date Jobber recorded on the invoice, when it shares them. */
function lastPaymentDate(raw: unknown): Date | null {
  let best: Date | null = null;
  for (const p of listOf((raw as { paymentRecords?: unknown } | null)?.paymentRecords)) {
    const s = typeof p.entryDate === "string" ? p.entryDate : "";
    const d = s ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T12:00:00Z` : s) : null;
    if (d && !Number.isNaN(d.getTime()) && (!best || d > best)) best = d;
  }
  return best;
}

export async function buildInvoice(db: Db, raw: unknown, on: WorkModules): Promise<WorkOutcome> {
  const m = mapJobberInvoice(raw);
  if (!m) return skipped("could not be read");
  const customerId = await customerFor(db, m.clientJobberId);
  if (!customerId) return skipped(NO_CLIENT);
  const job = m.jobJobberIds.length
    ? await db.crmJob.findFirst({ where: { jobberJobId: { in: m.jobJobberIds }, customerId }, select: { id: true, propertyId: true } })
    : null;
  const existing = await db.crmInvoice.findUnique({ where: { jobberInvoiceId: m.jobberId }, include: { lines: { orderBy: { sort: "asc" } } } });

  const voided = m.status === "void";
  const owned = {
    customerId,
    jobId: job?.id ?? null,
    propertyId: job?.propertyId ?? null,
    title: m.title,
    status: m.status,
    issueDate: m.issueDate,
    dueDate: m.dueDate,
    subtotalCents: m.subtotalCents,
    taxCents: m.taxCents,
    totalCents: m.totalCents,
    paidCents: m.paidCents,
    message: m.message,
    sentAt: m.sentAt,
    paidAt: m.paidAt,
    voidReason: m.voidReason,
  };
  const lines = m.lines.map(({ unitCostCents: _cost, ...l }, sort) => ({ ...l, sort }));

  let invoiceId: string;
  let outcome: WorkOutcome;
  if (!existing) {
    let number = m.number;
    if (number === null || (await db.crmInvoice.findUnique({ where: { number }, select: { id: true } }))) {
      // The number is missing or already used here: take the next one above both systems.
      const [crm, staged] = await Promise.all([
        db.crmInvoice.aggregate({ _max: { number: true } }),
        db.$queryRaw<{ max: number | null }[]>`SELECT MAX((data->>'invoiceNumber')::int) AS max FROM "JobberRecord" WHERE kind = 'invoice' AND data->>'invoiceNumber' ~ '^[0-9]{1,8}$'`,
      ]);
      number = Math.max(crm._max.number ?? 0, Number(staged[0]?.max ?? 0) || 0) + 1;
    }
    const created = await db.crmInvoice.create({
      data: {
        ...owned,
        number,
        kind: "standard",
        jobberInvoiceId: m.jobberId,
        voidedAt: voided ? m.sentAt ?? m.createdAt ?? new Date() : null,
        terms: m.number !== null && number !== m.number ? `Invoice #${m.number} in Jobber.` : null,
        createdByName: BY,
        ...(m.createdAt ? { createdAt: m.createdAt } : {}),
        lines: { create: lines },
      },
      select: { id: true },
    });
    invoiceId = created.id;
    outcome = "created";
  } else if (on.invoices) {
    return "same";
  } else {
    invoiceId = existing.id;
    const linesChanged = !sameLines(existing.lines, m.lines, false);
    if (!linesChanged && !dirty(existing as unknown as Record<string, unknown>, owned)) {
      outcome = "same";
    } else {
      await db.$transaction([
        ...(linesChanged ? [db.crmInvoiceLine.deleteMany({ where: { invoiceId } })] : []),
        db.crmInvoice.update({
          where: { id: invoiceId },
          data: { ...owned, voidedAt: voided ? existing.voidedAt ?? new Date() : null, ...(linesChanged ? { lines: { create: lines } } : {}) },
        }),
      ]);
      outcome = "updated";
    }
  }

  // One summary payment per invoice: Jobber's total received, on the day it was last paid.
  const paid = voided || m.status === "draft" ? 0 : m.paidCents;
  const payment = await db.crmPayment.findFirst({ where: { invoiceId, createdByName: BY }, select: { id: true, amountCents: true, appliedCents: true } });
  if (paid > 0) {
    const receivedAt = lastPaymentDate(raw) ?? m.paidAt ?? m.sentAt ?? m.createdAt ?? new Date();
    if (!payment) {
      await db.crmPayment.create({
        data: { customerId, invoiceId, amountCents: paid, appliedCents: paid, method: "other", note: "Paid in Jobber (the total received there)", receivedAt, createdByName: BY },
      });
      if (outcome === "same") outcome = "updated";
    } else if (payment.amountCents !== paid || payment.appliedCents !== paid) {
      await db.crmPayment.update({ where: { id: payment.id }, data: { amountCents: paid, appliedCents: paid, receivedAt } });
      if (outcome === "same") outcome = "updated";
    }
  } else if (payment) {
    // Jobber no longer shows money on it (a payment was reversed there).
    await db.crmPayment.delete({ where: { id: payment.id } });
    if (outcome === "same") outcome = "updated";
  }
  return outcome;
}

// ---- Visits -------------------------------------------------------------------

export async function buildVisit(db: Db, raw: unknown, on: WorkModules): Promise<WorkOutcome> {
  const m = mapJobberVisit(raw);
  if (!m) return skipped("could not be read");
  const job = m.jobJobberId
    ? await db.crmJob.findUnique({ where: { jobberJobId: m.jobJobberId }, select: { id: true, customerId: true, propertyId: true, title: true } })
    : null;
  if (!job) return skipped("belong to a job that did not come over and were left out");
  const propertyId = (await propertyFor(db, m.propertyJobberId, job.customerId)) ?? job.propertyId;
  const invoice = m.invoiceJobberId ? await db.crmInvoice.findUnique({ where: { jobberInvoiceId: m.invoiceJobberId }, select: { id: true } }) : null;
  const existing = await db.crmVisit.findUnique({ where: { jobberVisitId: m.jobberId } });

  const owned = {
    propertyId,
    date: m.date,
    windowStart: m.windowStart,
    windowEnd: m.windowEnd,
    status: m.status as string,
    title: m.title ?? job.title,
    instructions: m.instructions,
    completedAt: m.completedAt,
    invoiceId: invoice?.id ?? null,
  };
  if (!existing) {
    await db.crmVisit.create({
      data: {
        ...owned,
        jobId: job.id,
        customerId: job.customerId,
        jobberVisitId: m.jobberId,
        // Pinned: the CRM's own scheduling never moves or removes a visit Jobber booked.
        pinned: true,
        completedByName: m.status === "completed" ? "Jobber" : null,
        officeNote: m.assigned.length ? `Assigned in Jobber: ${m.assigned.join(", ")}` : null,
      },
    });
    return "created";
  }
  if (on.jobs) return "same";
  // A visit the crew is on right now, or one staff skipped or cancelled here, keeps its status.
  if (!["scheduled", "completed"].includes(existing.status)) owned.status = existing.status;
  if (!dirty(existing as unknown as Record<string, unknown>, owned)) return "same";
  await db.crmVisit.update({ where: { id: existing.id }, data: owned });
  return "updated";
}

/**
 * Visits Jobber no longer has (cancelled or deleted there) leave the schedule
 * here too. Only upcoming visits that are still simply "scheduled" are
 * touched, and only when this run read the whole visit list from Jobber.
 */
export async function cancelVanishedVisits(db: Db, runStartedAt: Date, today: string): Promise<number> {
  const gone = await db.jobberRecord.findMany({ where: { kind: "visit", updatedAt: { lt: runStartedAt } }, select: { jobberId: true }, take: 20_000 });
  if (!gone.length) return 0;
  let n = 0;
  for (let i = 0; i < gone.length; i += 500) {
    const res = await db.crmVisit.updateMany({
      where: { jobberVisitId: { in: gone.slice(i, i + 500).map((g) => g.jobberId) }, status: "scheduled", OR: [{ date: null }, { date: { gte: today } }] },
      data: { status: "cancelled", officeNote: "Removed in Jobber, so it was taken off the schedule here." },
    });
    n += res.count;
  }
  return n;
}

export const WORK_BUILDERS: Record<WorkKind, (db: Db, raw: unknown, on: WorkModules) => Promise<WorkOutcome>> = {
  request: buildRequest,
  quote: buildQuote,
  job: buildJob,
  invoice: buildInvoice,
  visit: buildVisit,
};

/** For the client page and reports: which staged records are now real CRM records. */
export async function builtJobberIds(db: Db, kind: "quote" | "job" | "invoice" | "visit", jobberIds?: string[]): Promise<Set<string>> {
  const where = jobberIds ? { in: jobberIds } : { not: null };
  const rows: { id: string | null }[] =
    kind === "quote"
      ? (await db.crmQuote.findMany({ where: { jobberQuoteId: where }, select: { jobberQuoteId: true }, take: 100_000 })).map((r) => ({ id: r.jobberQuoteId }))
      : kind === "job"
        ? (await db.crmJob.findMany({ where: { jobberJobId: where }, select: { jobberJobId: true }, take: 100_000 })).map((r) => ({ id: r.jobberJobId }))
        : kind === "invoice"
          ? (await db.crmInvoice.findMany({ where: { jobberInvoiceId: where }, select: { jobberInvoiceId: true }, take: 100_000 })).map((r) => ({ id: r.jobberInvoiceId }))
          : (await db.crmVisit.findMany({ where: { jobberVisitId: where }, select: { jobberVisitId: true }, take: 200_000 })).map((r) => ({ id: r.jobberVisitId }));
  return new Set(rows.map((r) => r.id).filter((x): x is string => !!x));
}

