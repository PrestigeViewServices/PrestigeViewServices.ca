"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { requireCrm } from "@/lib/crm/access";
import { logCrm } from "@/lib/crm/activity";
import { cleanBilling, installmentsSchema, invoiceInputSchema, invoiceLinesSchema, parseDayList, parseMoney, PAYMENT_METHODS } from "@/lib/crm/invoice-shared";
import {
  adjustCredit, applyCredit, batchInvoices, createInvoice, deleteDraft, depositInvoice, invoiceFromJob, invoiceFromVisits, invoiceInstallment,
  logManualPayment, markInvoiceSent, recordRefund, saveInstallments, saveInvoice, sendInvoice, voidInvoice,
} from "@/lib/crm/invoices";
import { qboDisconnect, saveQboSettings, setQboSync, syncQbo } from "@/lib/crm/qbo";
import { torontoDay } from "@/lib/crm/quote-shared";
import { setSetting } from "@/lib/crm/settings";
import { chargeSavedCard, removeCard } from "@/lib/crm/stripe";
import type { FormState } from "./actions";

/**
 * Server actions for invoices, payments, client credit, payment schedules,
 * and the billing settings. Same rules as the other CRM actions: check the
 * role first, return the outcome instead of throwing, and let the library
 * functions write the activity log. Anything that changes the books after
 * the fact (refunds, credit adjustments, settings, QuickBooks) is owner only.
 */

function db() {
  const d = getDb();
  if (!d) throw new Error("The database is not configured");
  return d;
}
const s = (fd: FormData, key: string) => String(fd.get(key) ?? "").trim();
const on = (fd: FormData, key: string) => fd.get(key) === "on" || fd.get(key) === "true";

function fail(err: unknown): FormState {
  return { ok: false, message: err instanceof Error ? err.message : "Something went wrong. Try again." };
}
function touch(extra: string[] = []) {
  for (const p of ["/admin/crm", "/admin/crm/invoices", "/admin/crm/invoices/batch", "/admin/crm/payments", ...extra]) revalidatePath(p);
}
function readPayload(fd: FormData): Record<string, unknown> | null {
  try {
    const v = JSON.parse(s(fd, "payload"));
    return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
function firstIssue(issues: { path: PropertyKey[]; message: string }[], lineWord = "Line"): string {
  const first = issues[0];
  const line = first?.path[0] === "lines" && typeof first.path[1] === "number" ? `${lineWord} ${first.path[1] + 1}: ` : "";
  return `${line}${first?.message ?? "Check the form and try again."}`;
}

// ---- Creating invoices -----------------------------------------------------------

export async function createInvoiceAction(_prev: FormState, fd: FormData): Promise<FormState> {
  let id: string | null = null;
  try {
    const actor = await requireCrm();
    const customerId = s(fd, "customerId");
    if (!customerId) return { ok: false, message: "Choose a client first" };
    id = await createInvoice(db(), actor, customerId);
    touch([`/admin/crm/clients/${customerId}`]);
  } catch (err) {
    return fail(err);
  }
  redirect(`/admin/crm/invoices/${id}`);
}

export async function invoiceJobAction(_prev: FormState, fd: FormData): Promise<FormState> {
  let id: string | null = null;
  try {
    const actor = await requireCrm();
    const jobId = s(fd, "jobId");
    id = await invoiceFromJob(db(), actor, jobId);
    touch([`/admin/crm/jobs/${jobId}`]);
  } catch (err) {
    return fail(err);
  }
  redirect(`/admin/crm/invoices/${id}`);
}

export async function invoiceVisitsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  let id: string | null = null;
  try {
    const actor = await requireCrm();
    id = await invoiceFromVisits(db(), actor, fd.getAll("visitId").map(String).filter(Boolean));
    touch();
  } catch (err) {
    return fail(err);
  }
  redirect(`/admin/crm/invoices/${id}`);
}

export async function depositInvoiceAction(_prev: FormState, fd: FormData): Promise<FormState> {
  let id: string | null = null;
  try {
    const actor = await requireCrm();
    const jobId = s(fd, "jobId");
    const amount = parseMoney(s(fd, "amount"));
    if (!amount) return { ok: false, message: "Enter the deposit amount, like 150 or 150.00" };
    id = await depositInvoice(db(), actor, jobId, amount);
    touch([`/admin/crm/jobs/${jobId}`]);
  } catch (err) {
    return fail(err);
  }
  redirect(`/admin/crm/invoices/${id}`);
}

export async function batchInvoiceAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const ids = fd.getAll("customerId").map(String).filter(Boolean);
    if (!ids.length) return { ok: false, message: "Tick at least one client" };
    const r = await batchInvoices(db(), actor, ids);
    touch();
    if (!r.made) return { ok: false, message: r.failed[0] ?? "Nothing was invoiced. Refresh and try again." };
    return { ok: true, message: `${r.made} draft invoice${r.made === 1 ? "" : "s"} made. Review and send them from Invoices.${r.failed.length ? ` ${r.failed.length} could not be made: ${r.failed[0]}` : ""}` };
  } catch (err) {
    return fail(err);
  }
}

// ---- Editing, sending, voiding -----------------------------------------------------

export async function saveInvoiceAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const raw = readPayload(fd);
    if (!raw) return { ok: false, message: "The invoice could not be read. Reload the page and try again." };
    const invoice = invoiceInputSchema.safeParse(raw.invoice);
    if (!invoice.success) return { ok: false, message: firstIssue(invoice.error.issues) };
    const lines = invoiceLinesSchema.safeParse(raw.lines);
    if (!lines.success) return { ok: false, message: firstIssue(lines.error.issues.map((i) => ({ ...i, path: ["lines", ...i.path] }))) };
    const id = s(fd, "id");
    await saveInvoice(db(), actor, id, invoice.data, lines.data);
    touch([`/admin/crm/invoices/${id}`]);
    return { ok: true, message: "Saved" };
  } catch (err) {
    return fail(err);
  }
}

export async function sendInvoiceAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const id = s(fd, "id");
    const r = await sendInvoice(db(), actor, id, { email: on(fd, "email"), sms: on(fd, "sms") });
    touch([`/admin/crm/invoices/${id}`, "/admin/crm/outbox"]);
    if (!r.queued) return { ok: false, message: `Marked as sent, but nothing went out: ${r.note}.` };
    return { ok: true, message: `Sent${r.note ? ` (${r.note})` : ""}. See Messages for whether it reached the client or stayed a test.` };
  } catch (err) {
    return fail(err);
  }
}

export async function markSentAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const id = s(fd, "id");
    await markInvoiceSent(db(), actor, id);
    touch([`/admin/crm/invoices/${id}`]);
    return { ok: true, message: "Marked as sent. No message went out." };
  } catch (err) {
    return fail(err);
  }
}

export async function voidInvoiceAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const id = s(fd, "id");
    await voidInvoice(db(), actor, id, s(fd, "reason"));
    touch([`/admin/crm/invoices/${id}`]);
    return { ok: true, message: "Invoice voided. The pay link no longer works." };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteDraftAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    await deleteDraft(db(), actor, s(fd, "id"));
    touch();
  } catch (err) {
    return fail(err);
  }
  redirect("/admin/crm/invoices?show=draft");
}

// ---- Payments and credit ------------------------------------------------------------

export async function recordPaymentAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const customerId = s(fd, "customerId");
    const invoiceId = s(fd, "invoiceId") || null;
    const amountCents = parseMoney(s(fd, "amount"));
    if (!amountCents) return { ok: false, message: "Enter the amount received, like 67.80" };
    const method = s(fd, "method");
    if (!(PAYMENT_METHODS as readonly string[]).includes(method) || method === "card") return { ok: false, message: "Pick how it was paid. Card payments are recorded automatically by Stripe." };
    const r = await logManualPayment(db(), actor, { customerId, invoiceId }, { amountCents, method, reference: s(fd, "reference"), note: s(fd, "note"), receivedOn: s(fd, "receivedOn") || torontoDay() });
    touch([`/admin/crm/clients/${customerId}`, ...(invoiceId ? [`/admin/crm/invoices/${invoiceId}`] : [])]);
    const extra = amountCents - r.appliedCents;
    return { ok: true, message: invoiceId ? `Payment recorded.${extra > 0 ? ` $${(extra / 100).toFixed(2)} more than was owed is kept as client credit.` : ""}` : "Recorded and kept as client credit." };
  } catch (err) {
    return fail(err);
  }
}

export async function applyCreditAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const id = s(fd, "id");
    const used = await applyCredit(db(), actor, id);
    touch([`/admin/crm/invoices/${id}`]);
    return { ok: true, message: `$${(used / 100).toFixed(2)} of credit used on this invoice` };
  } catch (err) {
    return fail(err);
  }
}

/** Owner only: money going back out. */
export async function refundAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm("owner");
    const amount = parseMoney(s(fd, "amount"));
    if (!amount) return { ok: false, message: "Enter the refund amount" };
    const why = s(fd, "why");
    if (!why) return { ok: false, message: "Say why, so the record makes sense later" };
    await recordRefund(db(), actor, s(fd, "paymentId"), amount, why);
    const invoiceId = s(fd, "invoiceId");
    touch(invoiceId ? [`/admin/crm/invoices/${invoiceId}`] : []);
    return { ok: true, message: "Refund recorded. This only records it: send the money back yourself (a card refund is made in Stripe and records itself)." };
  } catch (err) {
    return fail(err);
  }
}

/** Owner only: goodwill credit, or taking credit away. */
export async function adjustCreditAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm("owner");
    const customerId = s(fd, "customerId");
    const amount = parseMoney(s(fd, "amount"));
    if (!amount) return { ok: false, message: "Enter an amount" };
    await adjustCredit(db(), actor, customerId, s(fd, "direction") === "remove" ? -amount : amount, s(fd, "reason"));
    touch([`/admin/crm/clients/${customerId}`]);
    return { ok: true, message: "Credit updated" };
  } catch (err) {
    return fail(err);
  }
}

export async function chargeCardAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const id = s(fd, "id");
    const r = await chargeSavedCard(db(), actor, id, s(fd, "paymentMethodId"));
    touch([`/admin/crm/invoices/${id}`]);
    return { ok: true, message: `Card charged $${(r.paidCents / 100).toFixed(2)}` };
  } catch (err) {
    return fail(err);
  }
}

export async function removeCardAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const customerId = s(fd, "customerId");
    await removeCard(db(), actor, customerId, s(fd, "paymentMethodId"));
    touch([`/admin/crm/clients/${customerId}`]);
    return { ok: true, message: "Card removed" };
  } catch (err) {
    return fail(err);
  }
}

// ---- Payment schedules ----------------------------------------------------------------

export async function saveInstallmentsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const raw = readPayload(fd);
    if (!raw) return { ok: false, message: "The schedule could not be read. Reload the page and try again." };
    const rows = installmentsSchema.safeParse(raw.lines);
    if (!rows.success) return { ok: false, message: firstIssue(rows.error.issues.map((i) => ({ ...i, path: ["lines", ...i.path] })), "Instalment") };
    const jobId = s(fd, "jobId");
    await saveInstallments(db(), actor, jobId, rows.data);
    touch([`/admin/crm/jobs/${jobId}`]);
    return { ok: true, message: rows.data.length ? "Payment schedule saved. Draft invoices appear a few days before each due date." : "Payment schedule cleared" };
  } catch (err) {
    return fail(err);
  }
}

export async function invoiceInstallmentAction(_prev: FormState, fd: FormData): Promise<FormState> {
  let id: string | null = null;
  try {
    const actor = await requireCrm();
    id = await invoiceInstallment(db(), actor, s(fd, "installmentId"));
    touch([`/admin/crm/jobs/${s(fd, "jobId")}`]);
  } catch (err) {
    return fail(err);
  }
  redirect(`/admin/crm/invoices/${id}`);
}

// ---- Client hub ---------------------------------------------------------------------------

/** Make every hub link sent so far stop working (a new one is shown straight away). */
export async function cancelHubLinksAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const customerId = s(fd, "customerId");
    await db().customer.update({ where: { id: customerId }, data: { hubLinkVersion: { increment: 1 } } });
    await logCrm(db(), actor, { entityType: "Customer", entityId: customerId }, "hub_links_cancelled", "Client hub links cancelled; a new link was made");
    touch([`/admin/crm/clients/${customerId}`]);
    return { ok: true, message: "Old hub links no longer work. Copy the new one below." };
  } catch (err) {
    return fail(err);
  }
}

// ---- Billing settings (owner) ---------------------------------------------------------------

export async function saveBillingAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm("owner");
    const next = cleanBilling({
      residentialDays: Number(s(fd, "residentialDays")),
      commercialDays: Number(s(fd, "commercialDays")),
      overdueDays: parseDayList(s(fd, "overdueDays")),
      installmentLeadDays: Number(s(fd, "installmentLeadDays")),
      startNumber: Number(s(fd, "startNumber")),
      payInstructions: s(fd, "payInstructions"),
      terms: s(fd, "terms"),
    });
    await setSetting(db(), "billing.settings", next, actor.name);
    await logCrm(db(), actor, { entityType: "CrmSetting", entityId: "billing" }, "updated", "Billing settings changed");
    revalidatePath("/admin/crm/billing");
    return { ok: true, message: "Saved. New invoices use these settings." };
  } catch (err) {
    return fail(err);
  }
}

export async function saveQboSettingsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm("owner");
    const itemByDivision: Record<string, string> = {};
    for (const [k, v] of fd.entries()) if (k.startsWith("item_") && String(v)) itemByDivision[k.slice(5)] = String(v);
    await saveQboSettings(db(), actor.name, { itemId: s(fd, "itemId"), itemByDivision, taxableCode: s(fd, "taxableCode"), exemptCode: s(fd, "exemptCode") });
    await logCrm(db(), actor, { entityType: "CrmSetting", entityId: "qbo" }, "updated", "QuickBooks item and tax code choices changed");
    revalidatePath("/admin/crm/billing");
    return { ok: true, message: "Saved" };
  } catch (err) {
    return fail(err);
  }
}

export async function setQboSyncAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm("owner");
    const turnOn = s(fd, "to") === "on";
    if (turnOn && s(fd, "confirm").toUpperCase() !== "ON") return { ok: false, message: "Type ON to confirm. From then on, sent invoices and payments are copied to QuickBooks." };
    await setQboSync(db(), actor.name, turnOn);
    await logCrm(db(), actor, { entityType: "CrmSetting", entityId: "qbo" }, turnOn ? "sync_on" : "sync_off", `QuickBooks sync switched ${turnOn ? "ON" : "off"}`);
    revalidatePath("/admin/crm/billing");
    return { ok: true, message: turnOn ? "QuickBooks sync is ON. It runs each morning, or press Sync now." : "QuickBooks sync is off. Nothing more will be sent." };
  } catch (err) {
    return fail(err);
  }
}

export async function qboSyncNowAction(_prev: FormState, _fd: FormData): Promise<FormState> {
  try {
    await requireCrm("owner");
    const r = await syncQbo(db(), { limit: 25 });
    revalidatePath("/admin/crm/billing");
    if (!r.on) return { ok: false, message: r.note ?? "The sync is switched off. Switch it on first." };
    return { ok: r.errors === 0, message: `Sent ${r.invoices} invoice${r.invoices === 1 ? "" : "s"} and ${r.payments} payment${r.payments === 1 ? "" : "s"}${r.voided ? `, voided ${r.voided}` : ""}.${r.errors ? ` ${r.errors} could not be sent: open the invoice to see why.` : ""}` };
  } catch (err) {
    return fail(err);
  }
}

export async function qboDisconnectAction(_prev: FormState, _fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm("owner");
    await qboDisconnect(db(), actor.name);
    await logCrm(db(), actor, { entityType: "CrmSetting", entityId: "qbo" }, "disconnected", "QuickBooks disconnected and the sync switched off");
    revalidatePath("/admin/crm/billing");
    return { ok: true, message: "QuickBooks disconnected. What was already sent stays in QuickBooks." };
  } catch (err) {
    return fail(err);
  }
}
