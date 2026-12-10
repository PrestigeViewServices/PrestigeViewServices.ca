import { Prisma, type PrismaClient } from "@prisma/client";
import { recordNotification } from "@/lib/admin-notifications";
import { siteConfig } from "@/lib/site";
import { logCrm, SYSTEM_ACTOR, type Actor } from "./activity";
import { money } from "./format";
import {
  balanceCents,
  cleanBilling,
  dueDateFor,
  INVOICE_OPEN,
  installmentsSchema,
  invoiceInputSchema,
  invoiceLinesSchema,
  invoiceTotals,
  METHOD_LABEL,
  overdueStep,
  paymentInputSchema,
  splitPayment,
  statusAfterPayment,
  type BillingSettings,
  type InvoiceLineInput,
} from "./invoice-shared";
import { invoicePath, siteOrigin } from "./links";
import { BUSINESS_NAME, cancelQueued, deliverDue, fillTemplate, queueMessage, type Senders } from "./messaging";
import type { MsgChannel, TemplateKind } from "./message-shared";
import { torontoDay } from "./quote-shared";
import { automationOn, templateFor } from "./reminders";
import { addDays, dayShort } from "./schedule-shared";
import { getSetting } from "./settings";
import { numberOptedOut } from "./opt-out";
import { canText } from "./text-consent";

/**
 * Invoices, payments, client credit and payment schedules.
 *
 * Rules that keep the books honest:
 * - An invoice can be edited only while it is a draft. Once sent it is
 *   locked; to change it, void it and issue a new one.
 * - Every movement of money is its own CrmPayment row and is never edited.
 *   A mistake is corrected with a refund row, so the history stays whole.
 * - A payment can never be counted twice: card payments carry Stripe's id,
 *   which is unique, and each payment locks its invoice while it is applied.
 * - Nothing here messages a client unless staff pressed Send or an owner
 *   switched the automation on; all of it goes through the outbox.
 */

type Db = PrismaClient;
type Tx = Prisma.TransactionClient;

export async function billingSettings(db: Db): Promise<BillingSettings> {
  return cleanBilling(await getSetting<unknown>(db, "billing.settings", {}));
}

const ref = (id: string) => ({ entityType: "CrmInvoice", entityId: id });
const isDup = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

/* ---------- creating invoices ---------- */

type NewInvoice = {
  customerId: string;
  propertyId?: string | null;
  jobId?: string | null;
  kind?: "standard" | "deposit";
  title: string;
  issueDate?: string;
  dueDate?: string;
  message?: string | null;
  lines: InvoiceLineInput[];
};

/** Insert with the next free number. Two people invoicing at once cannot get the same number. */
/**
 * The highest invoice number in the copy of Jobber's data, or 0. New
 * invoices here are numbered above it, so the two never share a number.
 */
export async function jobberLastInvoiceNumber(db: Db): Promise<number> {
  try {
    const rows = await db.$queryRaw<{ max: number | null }[]>`SELECT MAX((data->>'invoiceNumber')::int) AS max FROM "JobberRecord" WHERE kind = 'invoice' AND data->>'invoiceNumber' ~ '^[0-9]{1,7}$'`;
    return Number(rows[0]?.max ?? 0) || 0;
  } catch {
    return 0;
  }
}

async function insertInvoice(db: Db, actor: Actor, n: NewInvoice): Promise<{ id: string; number: number }> {
  const [settings, client, jobberLast] = await Promise.all([billingSettings(db), db.customer.findUnique({ where: { id: n.customerId }, select: { kind: true, archivedAt: true } }), jobberLastInvoiceNumber(db)]);
  if (!client) throw new Error("Client not found");
  const issueDate = n.issueDate ?? torontoDay();
  const totals = invoiceTotals(n.lines);
  for (let attempt = 0; ; attempt++) {
    const max = await db.crmInvoice.aggregate({ _max: { number: true } });
    const number = Math.max(settings.startNumber, jobberLast + 1, (max._max.number ?? 0) + 1);
    try {
      const inv = await db.crmInvoice.create({
        data: {
          number,
          customerId: n.customerId,
          propertyId: n.propertyId ?? null,
          jobId: n.jobId ?? null,
          kind: n.kind ?? "standard",
          title: n.title.slice(0, 160),
          issueDate,
          dueDate: n.dueDate ?? dueDateFor(issueDate, client.kind, settings),
          message: n.message ?? null,
          terms: settings.terms || null,
          ...totals,
          createdByName: actor.name,
          lines: { create: n.lines.map((l, i) => ({ sort: i, name: l.name, description: l.description || null, qtyHundredths: l.qtyHundredths, unitPriceCents: l.unitPriceCents, taxable: l.taxable, visitId: l.visitId ?? null })) },
        },
        select: { id: true, number: true },
      });
      return inv;
    } catch (e) {
      if (isDup(e) && attempt < 5) continue;
      throw e;
    }
  }
}

/** A blank draft for a client, to fill in by hand. */
export async function createInvoice(db: Db, actor: Actor, customerId: string): Promise<string> {
  const inv = await insertInvoice(db, actor, { customerId, title: "Services", lines: [{ name: "Service", description: "", qtyHundredths: 100, unitPriceCents: 0, taxable: true }] });
  await logCrm(db, actor, ref(inv.id), "created", `Invoice #${inv.number} started`);
  return inv.id;
}

/** One draft invoice for completed visits of ONE client that have not been invoiced yet. */
export async function invoiceFromVisits(db: Db, actor: Actor, visitIds: string[]): Promise<string> {
  const ids = [...new Set(visitIds)].slice(0, 200);
  if (!ids.length) throw new Error("Pick at least one visit");
  const visits = await db.crmVisit.findMany({
    where: { id: { in: ids } },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    select: { id: true, date: true, title: true, status: true, invoiceId: true, customerId: true, propertyId: true, jobId: true, job: { select: { number: true, title: true, billing: true } }, lines: { orderBy: { sort: "asc" } } },
  });
  if (visits.length !== ids.length) throw new Error("One of those visits no longer exists");
  const customerId = visits[0].customerId;
  if (visits.some((v) => v.customerId !== customerId)) throw new Error("Those visits belong to different clients. Invoice one client at a time, or use batch invoicing.");
  if (visits.some((v) => v.status !== "completed")) throw new Error("Only completed visits can be invoiced");
  if (visits.some((v) => v.invoiceId)) throw new Error("One of those visits is already on an invoice");
  if (visits.some((v) => v.job.billing === "fixed")) throw new Error("A fixed-price job is billed from the job page, not visit by visit");

  const many = visits.length > 1;
  const lines: InvoiceLineInput[] = visits.flatMap((v) =>
    v.lines.map((l) => ({ name: l.name, description: [many && v.date ? dayShort(v.date) : "", l.description ?? ""].filter(Boolean).join(": ").slice(0, 1000), qtyHundredths: l.qtyHundredths, unitPriceCents: l.unitPriceCents, taxable: l.taxable, visitId: v.id }))
  );
  if (!lines.length) throw new Error("Those visits have no charges on them");
  const oneJob = visits.every((v) => v.jobId === visits[0].jobId);
  const inv = await insertInvoice(db, actor, {
    customerId,
    jobId: oneJob ? visits[0].jobId : null,
    propertyId: visits.every((v) => v.propertyId === visits[0].propertyId) ? visits[0].propertyId : null,
    title: oneJob ? visits[0].job.title : "Services",
    lines,
  });
  // Claim the visits. If someone else invoiced one in the same moment, back out.
  const claimed = await db.crmVisit.updateMany({ where: { id: { in: ids }, invoiceId: null }, data: { invoiceId: inv.id } });
  if (claimed.count !== ids.length) {
    await db.crmVisit.updateMany({ where: { invoiceId: inv.id }, data: { invoiceId: null } });
    await db.crmInvoice.delete({ where: { id: inv.id } });
    throw new Error("One of those visits was just invoiced by someone else. Refresh and try again.");
  }
  await logCrm(db, actor, ref(inv.id), "created", `Invoice #${inv.number} drafted from ${visits.length} visit${many ? "s" : ""}`);
  return inv.id;
}

/** Invoice a job: its uninvoiced completed visits, or for a fixed-price job the contract price once. */
export async function invoiceFromJob(db: Db, actor: Actor, jobId: string): Promise<string> {
  const job = await db.crmJob.findUnique({
    where: { id: jobId },
    select: { id: true, number: true, title: true, billing: true, customerId: true, propertyId: true, lines: { orderBy: { sort: "asc" } }, _count: { select: { installments: { where: { status: { not: "cancelled" } } } } } },
  });
  if (!job) throw new Error("Job not found");
  if (job.billing !== "fixed") {
    const visits = await db.crmVisit.findMany({ where: { jobId, status: "completed", invoiceId: null }, select: { id: true } });
    if (!visits.length) throw new Error("No completed visits are waiting to be invoiced on this job");
    return invoiceFromVisits(db, actor, visits.map((v) => v.id));
  }
  if (job._count.installments) throw new Error("This job is billed by its payment schedule. Each instalment becomes its own invoice.");
  const already = await db.crmInvoice.count({ where: { jobId, kind: "standard", status: { not: "void" } } });
  if (already) throw new Error("This fixed-price job already has an invoice. Void it first to bill again.");
  if (!job.lines.length) throw new Error("This job has no lines to bill");
  const inv = await insertInvoice(db, actor, {
    customerId: job.customerId, jobId, propertyId: job.propertyId, title: job.title,
    lines: job.lines.map((l) => ({ name: l.name, description: l.description ?? "", qtyHundredths: l.qtyHundredths, unitPriceCents: l.unitPriceCents, taxable: l.taxable })),
  });
  await logCrm(db, actor, ref(inv.id), "created", `Invoice #${inv.number} drafted for job #${job.number}`);
  return inv.id;
}

/** Ask for money up front. Paying it becomes client credit, applied to a later invoice. */
export async function depositInvoice(db: Db, actor: Actor, jobId: string, amountCents: number): Promise<string> {
  if (!Number.isInteger(amountCents) || amountCents < 100) throw new Error("Enter a deposit of at least $1.00");
  const job = await db.crmJob.findUnique({ where: { id: jobId }, select: { number: true, title: true, customerId: true, propertyId: true } });
  if (!job) throw new Error("Job not found");
  const inv = await insertInvoice(db, actor, {
    customerId: job.customerId, jobId, propertyId: job.propertyId, kind: "deposit", title: `Deposit: ${job.title}`,
    message: "This deposit holds your spot. It comes off your final invoice.",
    lines: [{ name: `Deposit for job #${job.number}`, description: job.title, qtyHundredths: 100, unitPriceCents: amountCents, taxable: false }],
  });
  await logCrm(db, actor, ref(inv.id), "created", `Deposit invoice #${inv.number} for ${money(amountCents)} drafted for job #${job.number}`);
  return inv.id;
}

export type Billable = { customerId: string; visits: number; subtotalCents: number; visitIds: string[] };

/** Completed visits that nobody has invoiced, grouped by client. Fixed-price jobs are left out. */
export async function billableByClient(db: Db): Promise<Billable[]> {
  const rows = await db.crmVisit.findMany({
    where: { status: "completed", invoiceId: null, subtotalCents: { gt: 0 }, job: { billing: { not: "fixed" } } },
    select: { id: true, customerId: true, subtotalCents: true },
    orderBy: { completedAt: "asc" },
    take: 2000,
  });
  const by = new Map<string, Billable>();
  for (const v of rows) {
    const b = by.get(v.customerId) ?? { customerId: v.customerId, visits: 0, subtotalCents: 0, visitIds: [] };
    b.visits++;
    b.subtotalCents += v.subtotalCents;
    b.visitIds.push(v.id);
    by.set(v.customerId, b);
  }
  return [...by.values()];
}

/** Batch invoicing: one draft per chosen client, covering all their uninvoiced completed visits. */
export async function batchInvoices(db: Db, actor: Actor, customerIds: string[]): Promise<{ made: number; failed: string[] }> {
  const pick = new Set(customerIds);
  const groups = (await billableByClient(db)).filter((b) => pick.has(b.customerId));
  let made = 0;
  const failed: string[] = [];
  for (const g of groups) {
    try {
      await invoiceFromVisits(db, actor, g.visitIds);
      made++;
    } catch (e) {
      failed.push(e instanceof Error ? e.message : "Could not invoice one client");
    }
  }
  return { made, failed };
}

/* ---------- editing, sending, voiding ---------- */

export async function saveInvoice(db: Db, actor: Actor, id: string, rawInput: unknown, rawLines: unknown): Promise<void> {
  const input = invoiceInputSchema.parse(rawInput);
  const lines = invoiceLinesSchema.parse(rawLines);
  const inv = await db.crmInvoice.findUnique({ where: { id }, select: { status: true, number: true, kind: true } });
  if (!inv) throw new Error("Invoice not found");
  if (inv.status !== "draft") throw new Error("A sent invoice is locked. Void it and issue a new one to change it.");
  if (inv.kind === "deposit" && lines.some((l) => l.taxable)) throw new Error("A deposit is not taxed. Tax is charged on the final invoice.");
  const totals = invoiceTotals(lines);
  if (totals.totalCents < 0) throw new Error("The invoice total cannot be below zero");
  await db.$transaction([
    db.crmInvoiceLine.deleteMany({ where: { invoiceId: id } }),
    db.crmInvoice.update({
      where: { id },
      data: {
        title: input.title, issueDate: input.issueDate, dueDate: input.dueDate, message: input.message || null, terms: input.terms || null, ...totals,
        lines: { create: lines.map((l, i) => ({ sort: i, name: l.name, description: l.description || null, qtyHundredths: l.qtyHundredths, unitPriceCents: l.unitPriceCents, taxable: l.taxable, visitId: l.visitId ?? null })) },
      },
    }),
  ]);
  await logCrm(db, actor, ref(id), "updated", `Invoice #${inv.number} edited: total ${money(totals.totalCents)}`);
}

const invoiceMessageSelect = {
  id: true, number: true, status: true, linkVersion: true, totalCents: true, paidCents: true, dueDate: true, customerId: true,
  customer: { select: { firstName: true, email: true, phone: true, smsConsent: true, contactPref: true } },
} as const;
type InvoiceForMessage = Prisma.CrmInvoiceGetPayload<{ select: typeof invoiceMessageSelect }>;

function invoiceFields(i: InvoiceForMessage, extra: Record<string, string> = {}): Record<string, string> {
  const path = invoicePath(i.id, i.linkVersion);
  return {
    name: i.customer.firstName,
    business: BUSINESS_NAME,
    phone: siteConfig.phoneDisplay,
    invoice_number: String(i.number),
    amount_due: money(Math.max(0, i.totalCents - i.paidCents)),
    balance: money(Math.max(0, i.totalCents - i.paidCents)),
    due_date: i.dueDate ? dayShort(i.dueDate) : "on receipt",
    pay_link: path ? `${siteOrigin()}${path}` : "",
    ...extra,
  };
}

/** A service text may go to this client's number: they have one, and neither they nor the number replied STOP. */
async function textable(db: Db, c: { phone: string | null; smsConsent: string }): Promise<boolean> {
  if (!c.phone?.trim()) return false;
  return canText({ ...c, numberOptedOut: await numberOptedOut(db, c.phone) }, "service").ok;
}

async function queueInvoiceMessage(db: Db, i: InvoiceForMessage, kind: TemplateKind, channel: MsgChannel, key: string, by: string, extra: Record<string, string> = {}): Promise<string | null> {
  const to = channel === "sms" ? i.customer.phone : i.customer.email;
  // Invoices, payment reminders and receipts are service texts: no recorded opt-in needed, never after STOP.
  if (!to || (channel === "sms" && !(await textable(db, i.customer)))) return null;
  const t = await templateFor(db, kind, channel, null);
  if (!t) return null;
  const fields = invoiceFields(i, extra);
  const r = await queueMessage(db, {
    channel, to, kind, entityType: "CrmInvoice", entityId: i.id, customerId: i.customerId, createdByName: by,
    subject: t.subject ? fillTemplate(t.subject, fields) : null, body: fillTemplate(t.body, fields), dedupeKey: key,
  });
  return r.created ? r.id : null;
}

export type SendResult = { queued: number; note: string };

/**
 * Send (or re-send) an invoice. Staff pressed the button, so no automation
 * switch is needed; test mode and the Invoices module switch still decide
 * whether the client or only the owner receives it.
 */
export async function sendInvoice(db: Db, actor: Actor, id: string, how: { email: boolean; sms: boolean }, opts: { senders?: Senders; now?: Date } = {}): Promise<SendResult> {
  const inv = await db.crmInvoice.findUnique({ where: { id }, select: { ...invoiceMessageSelect, issueDate: true, lines: { select: { id: true }, take: 1 } } });
  if (!inv) throw new Error("Invoice not found");
  if (inv.status === "void") throw new Error("A void invoice cannot be sent");
  if (inv.status === "paid") throw new Error("This invoice is already paid");
  if (!inv.lines.length || inv.totalCents <= 0) throw new Error("Add a line with an amount before sending");
  if (!invoicePath(inv.id, inv.linkVersion)) throw new Error("Client links are not set up yet (CRM_LINK_SECRET is missing in Vercel), so the pay link cannot be made.");
  if (!how.email && !how.sms) throw new Error("Pick email, text or both");
  const now = opts.now ?? new Date();
  if (inv.status === "draft") await db.crmInvoice.update({ where: { id }, data: { status: "sent", sentAt: now } });
  const round = await db.crmOutbox.count({ where: { entityType: "CrmInvoice", entityId: id, kind: "invoice_sent" } });
  const ids: string[] = [];
  const skipped: string[] = [];
  for (const channel of ["email", "sms"] as const) {
    if (!how[channel]) continue;
    const queued = await queueInvoiceMessage(db, { ...inv, status: "sent" }, "invoice_sent", channel, `invoice:${id}:sent:${round}:${channel}`, actor.name);
    if (queued) ids.push(queued);
    else skipped.push(channel === "sms" ? "no text sent (no mobile number, or the client replied STOP to texts)" : "no email sent (no email address on file)");
  }
  if (ids.length) await deliverDue(db, { onlyIds: ids, senders: opts.senders, now });
  await logCrm(db, actor, ref(id), inv.status === "draft" ? "sent" : "resent", `Invoice #${inv.number} ${inv.status === "draft" ? "sent" : "sent again"}${ids.length ? "" : " (marked as sent, nothing delivered)"}`);
  return { queued: ids.length, note: skipped.join("; ") };
}

/** Mark a draft as sent without messaging anyone (handed over in person, mailed, and so on). */
export async function markInvoiceSent(db: Db, actor: Actor, id: string): Promise<void> {
  const done = await db.crmInvoice.updateMany({ where: { id, status: "draft", totalCents: { gt: 0 } }, data: { status: "sent", sentAt: new Date() } });
  if (!done.count) throw new Error("Only a draft with an amount on it can be marked as sent");
  await logCrm(db, actor, ref(id), "sent", "Invoice marked as sent (delivered outside the CRM)");
}

export async function voidInvoice(db: Db, actor: Actor, id: string, reason: string): Promise<void> {
  const inv = await db.crmInvoice.findUnique({ where: { id }, select: { number: true, status: true, paidCents: true } });
  if (!inv) throw new Error("Invoice not found");
  if (inv.status === "void") return;
  if (inv.paidCents !== 0) throw new Error("This invoice has payments on it. Refund them first, then void it.");
  await db.$transaction([
    db.crmInvoice.update({ where: { id }, data: { status: "void", voidedAt: new Date(), voidReason: reason.slice(0, 300) || null, linkVersion: { increment: 1 } } }),
    // The work can be invoiced again, and the instalment goes back on the schedule.
    db.crmVisit.updateMany({ where: { invoiceId: id }, data: { invoiceId: null } }),
    db.crmInstallment.updateMany({ where: { invoiceId: id }, data: { invoiceId: null, status: "scheduled" } }),
  ]);
  await cancelQueued(db, "CrmInvoice", id, "The invoice was voided.");
  await logCrm(db, actor, ref(id), "voided", `Invoice #${inv.number} voided${reason ? `: ${reason.slice(0, 120)}` : ""}`);
}

/** Delete a draft that was never sent. Sent invoices are voided instead, so numbers are never reused silently. */
export async function deleteDraft(db: Db, actor: Actor, id: string): Promise<void> {
  const inv = await db.crmInvoice.findUnique({ where: { id }, select: { number: true, status: true, customerId: true } });
  if (!inv) return;
  if (inv.status !== "draft") throw new Error("Only a draft can be deleted. Void a sent invoice instead.");
  await db.$transaction([
    db.crmVisit.updateMany({ where: { invoiceId: id }, data: { invoiceId: null } }),
    db.crmInstallment.updateMany({ where: { invoiceId: id }, data: { invoiceId: null, status: "scheduled" } }),
    db.crmInvoice.delete({ where: { id } }),
  ]);
  await logCrm(db, actor, { entityType: "Customer", entityId: inv.customerId }, "invoice_deleted", `Draft invoice #${inv.number} deleted`);
}

/** The client opened the pay page. Recorded once. */
export async function markInvoiceViewed(db: Db, id: string): Promise<boolean> {
  const r = await db.crmInvoice.updateMany({ where: { id, viewedAt: null, status: { in: INVOICE_OPEN } }, data: { viewedAt: new Date() } });
  if (r.count) await logCrm(db, { name: "Client", kind: "client" }, ref(id), "viewed", "Client opened the invoice");
  return r.count > 0;
}

/* ---------- payments and credit ---------- */

export async function creditBalance(db: Db | Tx, customerId: string): Promise<number> {
  const r = await db.crmCreditEntry.aggregate({ where: { customerId }, _sum: { amountCents: true } });
  return r._sum.amountCents ?? 0;
}

export type PaymentResult = { paymentId: string | null; appliedCents: number; creditCents: number; duplicate: boolean; invoiceNumber: number | null };

type PayArgs = {
  customerId: string;
  invoiceId?: string | null;
  amountCents: number;
  method: string;
  reference?: string | null;
  note?: string | null;
  receivedAt?: Date;
  stripeId?: string | null;
};

/**
 * Record money received. With an invoice, the invoice takes what it is owed
 * and anything over becomes client credit. With no invoice (a deposit handed
 * over before any invoice exists) the whole amount becomes credit.
 */
export async function recordPayment(db: Db, actor: Actor, p: PayArgs, opts: { senders?: Senders; now?: Date } = {}): Promise<PaymentResult> {
  if (!Number.isInteger(p.amountCents) || p.amountCents <= 0) throw new Error("Enter an amount more than zero");
  if (p.stripeId && (await db.crmPayment.findUnique({ where: { stripeId: p.stripeId }, select: { id: true } }))) {
    return { paymentId: null, appliedCents: 0, creditCents: 0, duplicate: true, invoiceNumber: null };
  }
  let out: PaymentResult;
  try {
    out = await db.$transaction(async (tx) => {
      let applied = 0;
      let invoiceNumber: number | null = null;
      let deposit = false;
      if (p.invoiceId) {
        await tx.$queryRaw`SELECT id FROM "CrmInvoice" WHERE id = ${p.invoiceId} FOR UPDATE`;
        const inv = await tx.crmInvoice.findUnique({ where: { id: p.invoiceId }, select: { number: true, status: true, kind: true, totalCents: true, paidCents: true, customerId: true } });
        if (!inv || inv.customerId !== p.customerId) throw new Error("Invoice not found");
        if (inv.status === "void") throw new Error("This invoice is void. Record the money as a payment on the client instead.");
        // Money arriving for a draft means it was handed over in person: it counts as sent.
        const status = inv.status === "draft" ? "sent" : inv.status;
        applied = splitPayment(p.amountCents, inv.totalCents - inv.paidCents).applied;
        const paid = inv.paidCents + applied;
        const next = statusAfterPayment({ status, totalCents: inv.totalCents }, paid);
        await tx.crmInvoice.update({ where: { id: p.invoiceId }, data: { paidCents: paid, status: next, paidAt: next === "paid" ? (p.receivedAt ?? new Date()) : null, ...(inv.status === "draft" ? { sentAt: new Date() } : {}) } });
        invoiceNumber = inv.number;
        deposit = inv.kind === "deposit";
      }
      const pay = await tx.crmPayment.create({
        data: { customerId: p.customerId, invoiceId: p.invoiceId ?? null, amountCents: p.amountCents, appliedCents: applied, method: p.method, reference: p.reference || null, note: p.note || null, receivedAt: p.receivedAt ?? new Date(), stripeId: p.stripeId ?? null, createdByName: actor.name },
        select: { id: true },
      });
      // Credit: anything over what the invoice was owed, plus (for a deposit invoice) the deposit itself.
      const over = p.amountCents - applied;
      const credit = over + (deposit ? applied : 0);
      if (over > 0) await tx.crmCreditEntry.create({ data: { customerId: p.customerId, amountCents: over, reason: invoiceNumber ? `Paid ${money(over)} more than invoice #${invoiceNumber} was owed` : "Payment received with no invoice", invoiceId: p.invoiceId ?? null, paymentId: pay.id, createdByName: actor.name } });
      if (deposit && applied > 0) await tx.crmCreditEntry.create({ data: { customerId: p.customerId, amountCents: applied, reason: `Deposit paid on invoice #${invoiceNumber}`, invoiceId: p.invoiceId ?? null, paymentId: pay.id, createdByName: actor.name } });
      return { paymentId: pay.id, appliedCents: applied, creditCents: credit, duplicate: false, invoiceNumber };
    });
  } catch (e) {
    // The same card payment arriving twice at the same moment: the second one changes nothing.
    if (p.stripeId && isDup(e)) return { paymentId: null, appliedCents: 0, creditCents: 0, duplicate: true, invoiceNumber: null };
    throw e;
  }
  const what = `${money(p.amountCents)} received by ${(METHOD_LABEL[p.method] ?? p.method).toLowerCase()}`;
  if (p.invoiceId) await logCrm(db, actor, ref(p.invoiceId), "payment", `${what} on invoice #${out.invoiceNumber}${out.creditCents && out.creditCents !== out.appliedCents ? `, ${money(p.amountCents - out.appliedCents)} kept as client credit` : ""}`);
  await logCrm(db, actor, { entityType: "Customer", entityId: p.customerId }, "payment", p.invoiceId ? `${what} on invoice #${out.invoiceNumber}` : `${what}, kept as client credit`);
  if (p.invoiceId && out.paymentId) await sendReceipt(db, p.invoiceId, out.paymentId, p.amountCents, opts).catch(() => {});
  return out;
}

/** A receipt, when the owner has switched receipts on. Never throws. */
async function sendReceipt(db: Db, invoiceId: string, paymentId: string, amountCents: number, opts: { senders?: Senders; now?: Date }): Promise<void> {
  if (!(await automationOn(db, "payment_receipt"))) return;
  const inv = await db.crmInvoice.findUnique({ where: { id: invoiceId }, select: invoiceMessageSelect });
  if (!inv) return;
  const channel: MsgChannel = inv.customer.contactPref === "sms" && (await textable(db, inv.customer)) ? "sms" : inv.customer.email ? "email" : "sms";
  const id = await queueInvoiceMessage(db, inv, "payment_receipt", channel, `payment:${paymentId}:receipt`, "Automatic", { amount_paid: money(amountCents) });
  if (id) await deliverDue(db, { onlyIds: [id], senders: opts.senders, now: opts.now });
}

/** Staff logging an e-transfer, cash or cheque. */
export async function logManualPayment(db: Db, actor: Actor, target: { customerId: string; invoiceId?: string | null }, raw: unknown, opts: { senders?: Senders } = {}): Promise<PaymentResult> {
  const input = paymentInputSchema.parse(raw);
  if (input.receivedOn > torontoDay()) throw new Error("The received date cannot be in the future");
  return recordPayment(db, actor, { ...target, amountCents: input.amountCents, method: input.method, reference: input.reference, note: input.note, receivedAt: new Date(`${input.receivedOn}T17:00:00Z`) }, opts);
}

/** Use the client's credit on an invoice: as much as there is, up to what the invoice is owed. */
export async function applyCredit(db: Db, actor: Actor, invoiceId: string): Promise<number> {
  const used = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "CrmInvoice" WHERE id = ${invoiceId} FOR UPDATE`;
    const inv = await tx.crmInvoice.findUnique({ where: { id: invoiceId }, select: { number: true, status: true, kind: true, totalCents: true, paidCents: true, customerId: true } });
    if (!inv) throw new Error("Invoice not found");
    if (!INVOICE_OPEN.includes(inv.status)) throw new Error("Credit can only be used on an invoice that has been sent and is not yet paid");
    if (inv.kind === "deposit") throw new Error("Credit cannot be used to pay a deposit");
    await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${inv.customerId} FOR UPDATE`;
    const amount = Math.min(await creditBalance(tx, inv.customerId), inv.totalCents - inv.paidCents);
    if (amount <= 0) throw new Error("This client has no credit to use");
    const paid = inv.paidCents + amount;
    const next = statusAfterPayment(inv, paid);
    await tx.crmInvoice.update({ where: { id: invoiceId }, data: { paidCents: paid, status: next, paidAt: next === "paid" ? new Date() : null } });
    const pay = await tx.crmPayment.create({ data: { customerId: inv.customerId, invoiceId, amountCents: amount, appliedCents: amount, method: "credit", note: "Client credit used", createdByName: actor.name }, select: { id: true } });
    await tx.crmCreditEntry.create({ data: { customerId: inv.customerId, amountCents: -amount, reason: `Used on invoice #${inv.number}`, invoiceId, paymentId: pay.id, createdByName: actor.name } });
    return { amount, number: inv.number };
  });
  await logCrm(db, actor, ref(invoiceId), "credit_applied", `${money(used.amount)} of client credit used on invoice #${used.number}`);
  return used.amount;
}

/** Owner only: add goodwill credit, or take credit away (a negative amount). */
export async function adjustCredit(db: Db, actor: Actor, customerId: string, amountCents: number, reason: string): Promise<void> {
  if (!Number.isInteger(amountCents) || amountCents === 0) throw new Error("Enter an amount");
  if (!reason.trim()) throw new Error("Say why, so the record makes sense later");
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${customerId} FOR UPDATE`;
    if (amountCents < 0 && (await creditBalance(tx, customerId)) + amountCents < 0) throw new Error("That is more credit than the client has");
    await tx.crmCreditEntry.create({ data: { customerId, amountCents, reason: reason.trim().slice(0, 200), createdByName: actor.name } });
  });
  await logCrm(db, actor, { entityType: "Customer", entityId: customerId }, "credit", `${amountCents > 0 ? "Added" : "Removed"} ${money(Math.abs(amountCents))} of client credit: ${reason.trim().slice(0, 120)}`);
}

/**
 * Record money given back. It is a new negative row pointing at the payment
 * it refunds; the original row is never changed. The invoice's balance opens
 * up again by what had counted against it.
 */
export async function recordRefund(db: Db, actor: Actor, paymentId: string, amountCents: number, why: string, stripeId?: string | null): Promise<{ duplicate: boolean }> {
  if (!Number.isInteger(amountCents) || amountCents <= 0) throw new Error("Enter a refund amount more than zero");
  if (stripeId && (await db.crmPayment.findUnique({ where: { stripeId }, select: { id: true } }))) return { duplicate: true };
  try {
    const done = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "CrmPayment" WHERE id = ${paymentId} FOR UPDATE`;
      const pay = await tx.crmPayment.findUnique({ where: { id: paymentId }, select: { customerId: true, invoiceId: true, amountCents: true, appliedCents: true, method: true } });
      if (!pay || pay.amountCents <= 0) throw new Error("Payment not found");
      if (pay.method === "credit") throw new Error("Used credit is not refunded. Add the credit back on the client instead.");
      const back = await tx.crmPayment.aggregate({ where: { refundOfId: paymentId }, _sum: { amountCents: true, appliedCents: true } });
      const refunded = -(back._sum.amountCents ?? 0);
      if (amountCents > pay.amountCents - refunded) throw new Error(`Only ${money(pay.amountCents - refunded)} of this payment is left to refund`);
      // Give back from the part that sat as credit first, then from the invoice.
      const creditPart = pay.amountCents - pay.appliedCents;
      const creditBack = Math.min(amountCents, Math.max(0, creditPart - (refunded - -(back._sum.appliedCents ?? 0))));
      let unapply = amountCents - creditBack;
      let number: number | null = null;
      if (pay.invoiceId && unapply > 0) {
        await tx.$queryRaw`SELECT id FROM "CrmInvoice" WHERE id = ${pay.invoiceId} FOR UPDATE`;
        const inv = await tx.crmInvoice.findUnique({ where: { id: pay.invoiceId }, select: { number: true, status: true, kind: true, totalCents: true, paidCents: true } });
        if (inv && inv.status !== "void") {
          unapply = Math.min(unapply, inv.paidCents);
          const paid = inv.paidCents - unapply;
          const next = statusAfterPayment(inv, paid);
          await tx.crmInvoice.update({ where: { id: pay.invoiceId }, data: { paidCents: paid, status: next, paidAt: next === "paid" ? undefined : null } });
          number = inv.number;
          // A refunded deposit also comes back out of the client's credit.
          if (inv.kind === "deposit") await tx.crmCreditEntry.create({ data: { customerId: pay.customerId, amountCents: -Math.min(unapply, Math.max(0, await creditBalance(tx, pay.customerId))), reason: `Deposit on invoice #${inv.number} refunded`, invoiceId: pay.invoiceId, createdByName: actor.name } });
        } else unapply = 0;
      } else unapply = 0;
      if (creditBack > 0) await tx.crmCreditEntry.create({ data: { customerId: pay.customerId, amountCents: -Math.min(creditBack, Math.max(0, await creditBalance(tx, pay.customerId))), reason: "Refunded to the client", paymentId, createdByName: actor.name } });
      await tx.crmPayment.create({ data: { customerId: pay.customerId, invoiceId: pay.invoiceId, amountCents: -amountCents, appliedCents: -unapply, method: pay.method, note: why.slice(0, 500) || "Refund", refundOfId: paymentId, stripeId: stripeId ?? null, createdByName: actor.name } });
      return { customerId: pay.customerId, invoiceId: pay.invoiceId, number };
    });
    if (done.invoiceId) await logCrm(db, actor, ref(done.invoiceId), "refund", `${money(amountCents)} refunded${done.number ? ` on invoice #${done.number}` : ""}${why ? `: ${why.slice(0, 120)}` : ""}`);
    await logCrm(db, actor, { entityType: "Customer", entityId: done.customerId }, "refund", `${money(amountCents)} refunded to the client`);
    return { duplicate: false };
  } catch (e) {
    if (stripeId && isDup(e)) return { duplicate: true };
    throw e;
  }
}

/* ---------- payment schedules (instalments) ---------- */

/** Replace the instalments that are still scheduled. Ones already invoiced stay as they are. */
export async function saveInstallments(db: Db, actor: Actor, jobId: string, raw: unknown): Promise<void> {
  const rows = installmentsSchema.parse(raw);
  const job = await db.crmJob.findUnique({ where: { id: jobId }, select: { number: true, customerId: true, billing: true } });
  if (!job) throw new Error("Job not found");
  if (job.billing !== "fixed" && rows.length) throw new Error("A payment schedule is for a fixed-price job. Change the job's billing to fixed price first.");
  const kept = await db.crmInstallment.count({ where: { jobId, status: "invoiced" } });
  await db.$transaction([
    db.crmInstallment.deleteMany({ where: { jobId, status: { not: "invoiced" } } }),
    db.crmInstallment.createMany({ data: rows.map((r, i) => ({ jobId, customerId: job.customerId, sort: kept + i, label: r.label, dueDate: r.dueDate, amountCents: r.amountCents, taxable: r.taxable })) }),
  ]);
  await logCrm(db, actor, { entityType: "CrmJob", entityId: jobId }, "schedule", rows.length ? `Payment schedule set: ${rows.length} instalment${rows.length === 1 ? "" : "s"} totalling ${money(rows.reduce((a, r) => a + r.amountCents, 0))} before tax` : "Payment schedule cleared");
}

/** Turn one instalment into a draft invoice now. */
export async function invoiceInstallment(db: Db, actor: Actor, installmentId: string, today: string = torontoDay()): Promise<string> {
  const claim = await db.crmInstallment.updateMany({ where: { id: installmentId, status: "scheduled" }, data: { status: "invoiced" } });
  if (!claim.count) throw new Error("That instalment has already been invoiced");
  const it = await db.crmInstallment.findUniqueOrThrow({ where: { id: installmentId }, include: { job: { select: { number: true, title: true, propertyId: true } } } });
  try {
    const inv = await insertInvoice(db, actor, {
      customerId: it.customerId, jobId: it.jobId, propertyId: it.job.propertyId, title: `${it.job.title}: ${it.label}`, issueDate: today, dueDate: it.dueDate < today ? today : it.dueDate,
      lines: [{ name: it.label, description: it.job.title, qtyHundredths: 100, unitPriceCents: it.amountCents, taxable: it.taxable }],
    });
    await db.crmInstallment.update({ where: { id: installmentId }, data: { invoiceId: inv.id } });
    await logCrm(db, actor, ref(inv.id), "created", `Invoice #${inv.number} drafted for "${it.label}" on job #${it.job.number}`);
    return inv.id;
  } catch (e) {
    await db.crmInstallment.update({ where: { id: installmentId }, data: { status: "scheduled" } });
    throw e;
  }
}

/** Daily: draft the invoices for instalments coming due. Drafts only; staff review and send them. */
export async function runInstallments(db: Db, now: Date = new Date()): Promise<{ drafted: number }> {
  const today = torontoDay(now);
  const settings = await billingSettings(db);
  const due = await db.crmInstallment.findMany({ where: { status: "scheduled", dueDate: { lte: addDays(today, settings.installmentLeadDays) }, job: { status: "active" } }, select: { id: true }, orderBy: { dueDate: "asc" }, take: 200 });
  let drafted = 0;
  for (const it of due) {
    try {
      await invoiceInstallment(db, SYSTEM_ACTOR, it.id, today);
      drafted++;
    } catch {
      // Claimed by someone else in the meantime: nothing to do.
    }
  }
  if (drafted) await recordNotification({ kind: "system", db, title: `${drafted} instalment invoice${drafted === 1 ? " is" : "s are"} ready to review`, body: "They are drafts. Open Invoices to check and send them.", href: "/admin/crm/invoices?show=draft" });
  return { drafted };
}

/* ---------- overdue reminders ---------- */

export type OverdueRun = { on: boolean; checked: number; queued: number };

/** Daily: remind clients with invoices past due, on the days the owner chose. Each step goes out once. */
export async function runOverdueReminders(db: Db, now: Date = new Date()): Promise<OverdueRun> {
  if (!(await automationOn(db, "invoice_reminder"))) return { on: false, checked: 0, queued: 0 };
  const today = torontoDay(now);
  const settings = await billingSettings(db);
  if (!settings.overdueDays.length) return { on: true, checked: 0, queued: 0 };
  // Invoices brought over from Jobber are never chased automatically: the client was billed there,
  // and an old balance should be looked at by a person before anyone is reminded about it.
  const late = await db.crmInvoice.findMany({ where: { status: { in: INVOICE_OPEN }, dueDate: { lt: today }, jobberInvoiceId: null }, select: invoiceMessageSelect, take: 1000 });
  let queued = 0;
  for (const inv of late) {
    if (!inv.dueDate || balanceCents(inv) <= 0) continue;
    const before = await db.crmOutbox.findMany({ where: { entityType: "CrmInvoice", entityId: inv.id, kind: "invoice_overdue" }, select: { dedupeKey: true } });
    const sent = [...new Set(before.map((b) => Number(b.dedupeKey.split(":")[3])).filter(Number.isFinite))];
    const step = overdueStep(inv.dueDate, today, settings.overdueDays, sent);
    if (!step) continue;
    // One reminder per step: the way they prefer, or the other way if that one is not possible.
    const order: MsgChannel[] = inv.customer.contactPref === "sms" ? ["sms", "email"] : ["email", "sms"];
    let got = 0;
    for (const channel of order) {
      if (got) break;
      if (await queueInvoiceMessage(db, inv, "invoice_overdue", channel, `invoice:${inv.id}:overdue:${step}:${channel}`, "Automatic")) got++;
    }
    queued += got;
  }
  return { on: true, checked: late.length, queued };
}

/* ---------- numbers for the screens ---------- */

export type Receivables = { openCents: number; openCount: number; overdueCents: number; overdueCount: number; draftCount: number };

export async function receivables(db: Db, today: string = torontoDay()): Promise<Receivables> {
  const [open, drafts] = await Promise.all([
    db.crmInvoice.findMany({ where: { status: { in: INVOICE_OPEN } }, select: { totalCents: true, paidCents: true, dueDate: true }, take: 5000 }),
    db.crmInvoice.count({ where: { status: "draft" } }),
  ]);
  const r: Receivables = { openCents: 0, openCount: 0, overdueCents: 0, overdueCount: 0, draftCount: drafts };
  for (const i of open) {
    const owed = Math.max(0, i.totalCents - i.paidCents);
    r.openCents += owed;
    r.openCount++;
    if (i.dueDate && i.dueDate < today && owed > 0) {
      r.overdueCents += owed;
      r.overdueCount++;
    }
  }
  return r;
}
