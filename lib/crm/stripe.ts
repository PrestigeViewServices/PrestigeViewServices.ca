import { createHmac, timingSafeEqual } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { recordNotification } from "@/lib/admin-notifications";
import type { Actor } from "./activity";
import { logCrm } from "./activity";
import { clientName } from "./client-shared";
import { crmOn } from "./enabled";
import { money } from "./format";
import { INVOICE_OPEN } from "./invoice-shared";
import { recordPayment, recordRefund } from "./invoices";
import { invoicePath, siteOrigin } from "./links";
import type { Senders } from "./messaging";

/**
 * Card payments through Stripe.
 *
 * Card numbers never touch this site: the client pays on Stripe's own page,
 * and a saved card lives at Stripe (we keep only the Stripe customer id and
 * ask Stripe for "Visa ending 4242" when a screen needs it).
 *
 * Money is counted in exactly one place: when Stripe tells us, through a
 * signed message to /api/crm/stripe, that a payment succeeded. The same
 * message arriving twice changes nothing.
 *
 * Keys come from the environment (STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET).
 */

type Db = PrismaClient;
const API = "https://api.stripe.com/v1";
export const STRIPE_ACTOR: Actor = { name: "Stripe", kind: "system" };

const secretKey = () => (process.env.STRIPE_SECRET_KEY ?? "").trim();
export const stripeConfigured = () => secretKey().length > 0;
export const stripeWebhookConfigured = () => (process.env.STRIPE_WEBHOOK_SECRET ?? "").trim().length > 0;
/** True when the key is a test key, so screens can say "test payments only". */
export const stripeTestMode = () => secretKey().startsWith("sk_test_") || secretKey().startsWith("rk_test_");

export type Fetcher = typeof fetch;
type Json = Record<string, unknown>;

/** One call to Stripe. Errors come back as plain words safe to show to staff. */
export async function stripeCall(method: "GET" | "POST", path: string, params: Record<string, string> = {}, opts: { idempotencyKey?: string; fetcher?: Fetcher } = {}): Promise<Json> {
  const key = secretKey();
  if (!key) throw new Error("Card payments are not set up yet (STRIPE_SECRET_KEY is missing in Vercel).");
  const body = new URLSearchParams(params).toString();
  const url = method === "GET" && body ? `${API}${path}?${body}` : `${API}${path}`;
  let res: Response;
  try {
    res = await (opts.fetcher ?? fetch)(url, {
      method,
      headers: { Authorization: `Bearer ${key}`, ...(method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}), ...(opts.idempotencyKey ? { "Idempotency-Key": opts.idempotencyKey } : {}) },
      body: method === "POST" ? body : undefined,
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new Error("Stripe could not be reached. Try again in a minute.");
  }
  const json = (await res.json().catch(() => ({}))) as Json;
  if (!res.ok) {
    const e = (json.error ?? {}) as { message?: string; code?: string };
    throw new Error(`Stripe said no: ${String(e.message ?? `error ${res.status}`).slice(0, 200)}`);
  }
  return json;
}

/* ---------- webhook signature ---------- */

/**
 * Check the "Stripe-Signature" header: t=<seconds>,v1=<hex>[,v1=<hex>].
 * The signature is HMAC-SHA256 of "<t>.<raw body>" with the webhook secret,
 * and the timestamp must be within five minutes so an old message cannot be replayed.
 */
export function verifyStripeSignature(rawBody: string, header: string | null, secret: string | undefined, nowSeconds: number = Math.floor(Date.now() / 1000), toleranceSeconds = 300): boolean {
  if (!secret || !header) return false;
  let t = "";
  const sigs: string[] = [];
  for (const part of header.split(",")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k === "t") t = v;
    else if (k === "v1") sigs.push(v);
  }
  if (!/^\d{1,12}$/.test(t) || !sigs.length) return false;
  if (Math.abs(nowSeconds - Number(t)) > toleranceSeconds) return false;
  const want = Buffer.from(createHmac("sha256", secret).update(`${t}.${rawBody}`, "utf8").digest("hex"));
  return sigs.some((s) => {
    const got = Buffer.from(s);
    return got.length === want.length && timingSafeEqual(got, want);
  });
}

/* ---------- customers and cards ---------- */

/** The Stripe customer for a client, made on first use. Only name and email are shared with Stripe. */
export async function ensureStripeCustomer(db: Db, customerId: string, fetcher?: Fetcher): Promise<string> {
  const c = await db.customer.findUnique({ where: { id: customerId }, select: { stripeCustomerId: true, firstName: true, lastName: true, companyName: true, email: true } });
  if (!c) throw new Error("Client not found");
  if (c.stripeCustomerId) return c.stripeCustomerId;
  const params: Record<string, string> = { name: clientName(c).slice(0, 120), "metadata[crmCustomerId]": customerId };
  if (c.email) params.email = c.email;
  const made = await stripeCall("POST", "/customers", params, { idempotencyKey: `crm-customer-${customerId}`, fetcher });
  const id = String(made.id ?? "");
  if (!id.startsWith("cus_")) throw new Error("Stripe did not return a customer");
  // If two requests raced, keep whichever landed first.
  await db.customer.updateMany({ where: { id: customerId, stripeCustomerId: null }, data: { stripeCustomerId: id } });
  return (await db.customer.findUnique({ where: { id: customerId }, select: { stripeCustomerId: true } }))?.stripeCustomerId ?? id;
}

export type SavedCard = { id: string; brand: string; last4: string; exp: string };

/** Cards the client chose to keep on file. Asked from Stripe each time; never stored here. */
export async function listCards(db: Db, customerId: string, fetcher?: Fetcher): Promise<SavedCard[]> {
  if (!stripeConfigured()) return [];
  const c = await db.customer.findUnique({ where: { id: customerId }, select: { stripeCustomerId: true } });
  if (!c?.stripeCustomerId) return [];
  const r = await stripeCall("GET", `/customers/${encodeURIComponent(c.stripeCustomerId)}/payment_methods`, { type: "card", limit: "10" }, { fetcher });
  const data = Array.isArray(r.data) ? (r.data as Json[]) : [];
  return data.map((pm) => {
    const card = (pm.card ?? {}) as { brand?: string; last4?: string; exp_month?: number; exp_year?: number };
    return { id: String(pm.id), brand: String(card.brand ?? "card"), last4: String(card.last4 ?? "????"), exp: `${String(card.exp_month ?? "").padStart(2, "0")}/${String(card.exp_year ?? "").slice(-2)}` };
  });
}

/** Take a saved card off file. */
export async function removeCard(db: Db, actor: Actor, customerId: string, paymentMethodId: string, fetcher?: Fetcher): Promise<void> {
  const cards = await listCards(db, customerId, fetcher);
  const card = cards.find((c) => c.id === paymentMethodId);
  if (!card) throw new Error("That card is not on this client's file");
  await stripeCall("POST", `/payment_methods/${encodeURIComponent(paymentMethodId)}/detach`, {}, { fetcher });
  await logCrm(db, actor, { entityType: "Customer", entityId: customerId }, "card_removed", `Saved card removed (${card.brand} ending ${card.last4})`);
}

/* ---------- paying an invoice ---------- */

const openInvoice = async (db: Db, invoiceId: string) => {
  const inv = await db.crmInvoice.findUnique({ where: { id: invoiceId }, select: { id: true, number: true, status: true, title: true, totalCents: true, paidCents: true, linkVersion: true, customerId: true } });
  if (!inv) throw new Error("Invoice not found");
  if (!INVOICE_OPEN.includes(inv.status)) throw new Error(inv.status === "paid" ? "This invoice is already paid" : "This invoice cannot be paid online");
  const owed = inv.totalCents - inv.paidCents;
  // Stripe's minimum charge in Canadian dollars is 50 cents.
  if (owed < 50) throw new Error("The balance is too small to pay by card");
  return { ...inv, owed };
};

/** Start a payment on Stripe's page for the full balance. Returns the address to send the client to. */
export async function createCheckout(db: Db, invoiceId: string, opts: { saveCard?: boolean; fetcher?: Fetcher } = {}): Promise<string> {
  const inv = await openInvoice(db, invoiceId);
  const path = invoicePath(inv.id, inv.linkVersion);
  if (!path) throw new Error("Client links are not set up yet");
  const back = `${siteOrigin()}${path}`;
  const customer = await ensureStripeCustomer(db, inv.customerId, opts.fetcher);
  const params: Record<string, string> = {
    mode: "payment",
    customer,
    client_reference_id: inv.id,
    success_url: `${back}?paid=1`,
    cancel_url: back,
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "cad",
    "line_items[0][price_data][unit_amount]": String(inv.owed),
    "line_items[0][price_data][product_data][name]": `Invoice #${inv.number}`,
    "metadata[invoiceId]": inv.id,
    "payment_intent_data[metadata][invoiceId]": inv.id,
    "payment_intent_data[description]": `Invoice #${inv.number}`,
  };
  if (opts.saveCard) params["payment_intent_data[setup_future_usage]"] = "off_session";
  // The key changes when the balance changes, so a stale half-paid session is never reused.
  const session = await stripeCall("POST", "/checkout/sessions", params, { idempotencyKey: `crm-checkout-${inv.id}-${inv.paidCents}-${opts.saveCard ? 1 : 0}-${Math.floor(Date.now() / 600_000)}`, fetcher: opts.fetcher });
  const url = String(session.url ?? "");
  if (!url.startsWith("https://")) throw new Error("Stripe did not return a payment page");
  return url;
}

/**
 * Staff charging a card the client keeps on file, for the full balance.
 * The money is recorded straight away when Stripe confirms; the signed
 * message that follows carries the same payment id, so it is not counted twice.
 */
export async function chargeSavedCard(db: Db, actor: Actor, invoiceId: string, paymentMethodId: string, opts: { fetcher?: Fetcher; senders?: Senders } = {}): Promise<{ paidCents: number }> {
  const inv = await openInvoice(db, invoiceId);
  const cards = await listCards(db, inv.customerId, opts.fetcher);
  const card = cards.find((c) => c.id === paymentMethodId);
  if (!card) throw new Error("That card is not on this client's file");
  const customer = await ensureStripeCustomer(db, inv.customerId, opts.fetcher);
  const pi = await stripeCall(
    "POST",
    "/payment_intents",
    { amount: String(inv.owed), currency: "cad", customer, payment_method: paymentMethodId, off_session: "true", confirm: "true", description: `Invoice #${inv.number}`, "metadata[invoiceId]": inv.id },
    { idempotencyKey: `crm-charge-${inv.id}-${inv.paidCents}-${paymentMethodId}`, fetcher: opts.fetcher }
  );
  if (pi.status !== "succeeded") throw new Error("The card was not charged. The bank may need the client to approve it: send them the invoice link to pay instead.");
  const amount = Number(pi.amount_received ?? pi.amount ?? 0);
  await recordPayment(db, actor, { customerId: inv.customerId, invoiceId: inv.id, amountCents: amount, method: "card", reference: `${card.brand} ending ${card.last4}`, stripeId: String(pi.id) }, { senders: opts.senders });
  return { paidCents: amount };
}

/* ---------- messages from Stripe ---------- */

export type StripeEvent = { id?: string; type?: string; data?: { object?: Json } };
export type EventResult = { handled: boolean; note: string };

async function paymentArrived(db: Db, intentId: string, invoiceId: string, amount: number, currency: string, how: string, senders?: Senders): Promise<EventResult> {
  if (!intentId || !invoiceId) return { handled: false, note: "not one of our invoices" };
  if (currency !== "cad" || !Number.isInteger(amount) || amount <= 0) {
    await recordNotification({ kind: "system", db, title: "A card payment needs a look", body: `Stripe reported a payment that could not be matched cleanly (${currency.toUpperCase()} ${amount}). Check it in Stripe.`, href: crmOn() ? "/admin/crm/payments" : "/admin/notifications" });
    return { handled: false, note: "unexpected currency or amount" };
  }
  const inv = await db.crmInvoice.findUnique({ where: { id: invoiceId }, select: { id: true, number: true, status: true, customerId: true } });
  if (!inv) return { handled: false, note: "invoice not found" };
  // Paid against an invoice voided in the meantime: keep the money as client credit so it is not lost.
  const target = inv.status === "void" ? null : inv.id;
  const r = await recordPayment(db, STRIPE_ACTOR, { customerId: inv.customerId, invoiceId: target, amountCents: amount, method: "card", reference: how, stripeId: intentId, note: target ? null : `Paid for void invoice #${inv.number}` }, { senders });
  if (r.duplicate) return { handled: true, note: "already recorded" };
  // With the CRM off the invoice page is hidden, so the note itself says who paid.
  const payer = crmOn() ? null : await db.customer.findUnique({ where: { id: inv.customerId }, select: { firstName: true, lastName: true, companyName: true } });
  await recordNotification({ kind: "system", db, title: `Invoice #${inv.number}: ${money(amount)} paid by card${payer ? `, ${clientName(payer)}` : ""}`, body: target ? "Recorded automatically." : "The invoice was void, so the money was kept as client credit. Refund it in Stripe if it should go back.", href: crmOn() ? `/admin/crm/invoices/${inv.id}` : "/admin/notifications" });
  return { handled: true, note: "recorded" };
}

/** Act on one verified message from Stripe. Safe to run any number of times for the same message. */
export async function handleStripeEvent(db: Db, event: StripeEvent, opts: { senders?: Senders } = {}): Promise<EventResult> {
  const o = (event.data?.object ?? {}) as Json;
  const meta = (o.metadata ?? {}) as Record<string, string>;
  switch (event.type) {
    case "payment_intent.succeeded":
      return paymentArrived(db, String(o.id ?? ""), String(meta.invoiceId ?? ""), Number(o.amount_received ?? 0), String(o.currency ?? ""), "Paid online", opts.senders);
    case "checkout.session.completed": {
      if (o.payment_status !== "paid") return { handled: false, note: "not paid yet" };
      const intent = typeof o.payment_intent === "string" ? o.payment_intent : "";
      return paymentArrived(db, intent, String(meta.invoiceId ?? o.client_reference_id ?? ""), Number(o.amount_total ?? 0), String(o.currency ?? ""), "Paid online", opts.senders);
    }
    case "charge.refunded": {
      const intent = typeof o.payment_intent === "string" ? o.payment_intent : "";
      const total = Number(o.amount_refunded ?? 0);
      if (!intent || !Number.isInteger(total) || total <= 0) return { handled: false, note: "nothing to refund" };
      const pay = await db.crmPayment.findUnique({ where: { stripeId: intent }, select: { id: true } });
      if (!pay) return { handled: false, note: "payment not found" };
      const before = await db.crmPayment.aggregate({ where: { refundOfId: pay.id }, _sum: { amountCents: true } });
      const delta = total - -(before._sum.amountCents ?? 0);
      if (delta <= 0) return { handled: true, note: "already recorded" };
      const r = await recordRefund(db, STRIPE_ACTOR, pay.id, delta, "Refunded in Stripe", `${String(o.id ?? intent)}:refunded:${total}`);
      return { handled: true, note: r.duplicate ? "already recorded" : "refund recorded" };
    }
    default:
      return { handled: false, note: "ignored" };
  }
}
