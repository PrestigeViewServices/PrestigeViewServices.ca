import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { recordNotification } from "@/lib/admin-notifications";
import { clientName } from "./client-shared";
import { crmOn } from "./enabled";
import { siteOrigin } from "./links";
import { getSetting, setSetting } from "./settings";

/**
 * One-way sync of invoices and payments to QuickBooks Online.
 *
 * - Off until an owner connects QuickBooks, picks the item and tax codes,
 *   and switches the sync on. Nothing is ever read back into the CRM.
 * - Only sent invoices and real money go over. Drafts, deposit requests and
 *   "client credit used" rows stay here (the money behind a deposit goes over
 *   as a payment, so cash is never counted twice).
 * - Each record is sent with a fixed request id, so a retry can never make a
 *   second copy in QuickBooks.
 * - The connection token is stored encrypted. Keys come from the environment
 *   (QBO_CLIENT_ID, QBO_CLIENT_SECRET; QBO_ENV=sandbox for a test company).
 */

type Db = PrismaClient;
export type Fetcher = typeof fetch;
type Json = Record<string, unknown>;

const AUTH_URL = "https://appcenter.intuit.com/connect/oauth2";
const TOKEN_URL = "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer";
const REVOKE_URL = "https://developer.api.intuit.com/v2/oauth2/tokens/revoke";
const SCOPE = "com.intuit.quickbooks.accounting";
const MINOR = "75";

const clientId = () => (process.env.QBO_CLIENT_ID ?? "").trim();
const clientSecret = () => (process.env.QBO_CLIENT_SECRET ?? "").trim();
export const qboSandbox = () => (process.env.QBO_ENV ?? "").trim().toLowerCase() === "sandbox";
export const qboConfigured = () => clientId().length > 0 && clientSecret().length > 0;
export const qboRedirectUri = () => `${siteOrigin()}/api/crm/qbo/callback`;
const apiBase = () => (qboSandbox() ? "https://sandbox-quickbooks.api.intuit.com" : "https://quickbooks.api.intuit.com");

/* ---------- keeping the token safe ---------- */

function tokenKey(): Buffer | null {
  const secret = (process.env.CRM_LINK_SECRET ?? process.env.ADMIN_SESSION_SECRET ?? "").trim();
  if (secret.length < 16) return null;
  return createHash("sha256").update(`crm-qbo-token:${secret}`).digest();
}

export function sealToken(plain: string): string {
  const key = tokenKey();
  if (!key) throw new Error("CRM_LINK_SECRET must be set in Vercel before QuickBooks can be connected.");
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1.${iv.toString("base64url")}.${c.getAuthTag().toString("base64url")}.${body.toString("base64url")}`;
}

export function openToken(sealed: string): string | null {
  const key = tokenKey();
  const [v, iv, tag, body] = sealed.split(".");
  if (!key || v !== "v1" || !iv || !tag || !body) return null;
  try {
    const d = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(body, "base64url")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/* ---------- connection and settings ---------- */

type Connection = { realmId: string; refresh: string; connectedAt: string; connectedBy: string; broken?: string };
export type QboSettings = {
  /** The sync runs only when this is true. */
  on: boolean;
  /** QuickBooks product/service every line is booked to, unless the job's service type has its own. */
  itemId: string;
  itemByDivision: Record<string, string>;
  taxableCode: string;
  exemptCode: string;
};
const NO_SETTINGS: QboSettings = { on: false, itemId: "", itemByDivision: {}, taxableCode: "", exemptCode: "" };
const idLike = (v: unknown) => (typeof v === "string" && /^[A-Za-z0-9]{1,20}$/.test(v) ? v : "");

export function cleanQboSettings(v: unknown): QboSettings {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const by: Record<string, string> = {};
  if (o.itemByDivision && typeof o.itemByDivision === "object") for (const [k, val] of Object.entries(o.itemByDivision as Record<string, unknown>)) if (/^[a-z_]{1,30}$/.test(k) && idLike(val)) by[k] = idLike(val);
  return { on: o.on === true, itemId: idLike(o.itemId), itemByDivision: by, taxableCode: idLike(o.taxableCode), exemptCode: idLike(o.exemptCode) };
}

export const qboSettings = async (db: Db) => cleanQboSettings(await getSetting<unknown>(db, "qbo.settings", NO_SETTINGS));
const connection = async (db: Db) => {
  const c = await getSetting<Connection | null>(db, "qbo.connection", null);
  return c && typeof c.realmId === "string" && typeof c.refresh === "string" ? c : null;
};

export type QboStatus = { configured: boolean; sandbox: boolean; connected: boolean; broken: string | null; connectedAt: string | null; connectedBy: string | null; settings: QboSettings; ready: boolean };

export async function qboStatus(db: Db): Promise<QboStatus> {
  const [c, settings] = await Promise.all([connection(db), qboSettings(db)]);
  const ready = !!c && !c.broken && !!settings.itemId && !!settings.taxableCode && !!settings.exemptCode;
  return { configured: qboConfigured(), sandbox: qboSandbox(), connected: !!c, broken: c?.broken ?? null, connectedAt: c?.connectedAt ?? null, connectedBy: c?.connectedBy ?? null, settings, ready };
}

export async function saveQboSettings(db: Db, by: string, next: Omit<QboSettings, "on">): Promise<void> {
  const now = await qboSettings(db);
  await setSetting(db, "qbo.settings", cleanQboSettings({ ...next, on: now.on }), by);
}

export async function setQboSync(db: Db, by: string, on: boolean): Promise<void> {
  const s = await qboStatus(db);
  if (on && !s.ready) throw new Error("Connect QuickBooks and pick the item and both tax codes first");
  await setSetting(db, "qbo.settings", { ...s.settings, on }, by);
}

/* ---------- signing in to QuickBooks ---------- */

export function qboAuthUrl(state: string): string {
  const q = new URLSearchParams({ client_id: clientId(), response_type: "code", scope: SCOPE, redirect_uri: qboRedirectUri(), state });
  return `${AUTH_URL}?${q.toString()}`;
}

async function tokenCall(params: Record<string, string>, fetcher: Fetcher = fetch): Promise<Json> {
  const res = await fetcher(TOKEN_URL, {
    method: "POST",
    headers: { Authorization: `Basic ${Buffer.from(`${clientId()}:${clientSecret()}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(params).toString(),
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json().catch(() => ({}))) as Json;
  if (!res.ok) throw new Error(`QuickBooks sign-in failed: ${String(json.error ?? res.status).slice(0, 80)}`);
  return json;
}

/** Finish connecting: swap the one-time code for a token and store it encrypted. */
export async function qboConnect(db: Db, by: string, code: string, realmId: string, fetcher?: Fetcher): Promise<void> {
  if (!qboConfigured()) throw new Error("QuickBooks keys are not set in Vercel yet");
  if (!/^\d{5,25}$/.test(realmId)) throw new Error("QuickBooks did not say which company to connect");
  const t = await tokenCall({ grant_type: "authorization_code", code, redirect_uri: qboRedirectUri() }, fetcher);
  if (typeof t.refresh_token !== "string") throw new Error("QuickBooks did not return a connection token");
  const c: Connection = { realmId, refresh: sealToken(t.refresh_token), connectedAt: new Date().toISOString(), connectedBy: by };
  await setSetting(db, "qbo.connection", c, by);
}

/** Disconnect: tell Intuit to cancel the token (best effort), forget it here and switch the sync off. */
export async function qboDisconnect(db: Db, by: string, fetcher: Fetcher = fetch): Promise<void> {
  const c = await connection(db);
  const token = c ? openToken(c.refresh) : null;
  if (token && qboConfigured()) {
    await fetcher(REVOKE_URL, {
      method: "POST",
      headers: { Authorization: `Basic ${Buffer.from(`${clientId()}:${clientSecret()}`).toString("base64")}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ token }),
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
  }
  await db.crmSetting.deleteMany({ where: { key: "qbo.connection" } });
  const s = await qboSettings(db);
  await setSetting(db, "qbo.settings", { ...s, on: false }, by);
}

type Session = { realmId: string; access: string; fetcher: Fetcher };

/** A short-lived access token for one run. Intuit rotates the stored token, so the new one is saved each time. */
async function openSession(db: Db, fetcher: Fetcher = fetch): Promise<Session> {
  if (!qboConfigured()) throw new Error("QuickBooks keys are not set in Vercel yet");
  const c = await connection(db);
  if (!c) throw new Error("QuickBooks is not connected");
  const refresh = openToken(c.refresh);
  if (!refresh) throw new Error("The stored QuickBooks connection cannot be read. Connect QuickBooks again.");
  let t: Json;
  try {
    t = await tokenCall({ grant_type: "refresh_token", refresh_token: refresh }, fetcher);
  } catch (e) {
    const why = e instanceof Error ? e.message : "sign-in failed";
    if (/invalid_grant/.test(why)) {
      await setSetting(db, "qbo.connection", { ...c, broken: "QuickBooks ended the connection. Connect again." }, "System");
      await recordNotification({ kind: "system", db, title: "QuickBooks needs to be connected again", body: "The sync has stopped until an owner reconnects it on the Billing page.", href: "/admin/crm/billing" });
    }
    throw e;
  }
  if (typeof t.access_token !== "string") throw new Error("QuickBooks did not return an access token");
  if (typeof t.refresh_token === "string" && t.refresh_token !== refresh) await setSetting(db, "qbo.connection", { ...c, refresh: sealToken(t.refresh_token), broken: undefined }, "System");
  return { realmId: c.realmId, access: t.access_token, fetcher };
}

async function api(s: Session, method: "GET" | "POST", path: string, body?: Json, query: Record<string, string> = {}): Promise<Json> {
  const q = new URLSearchParams({ minorversion: MINOR, ...query }).toString();
  const res = await s.fetcher(`${apiBase()}/v3/company/${s.realmId}${path}?${q}`, {
    method,
    headers: { Authorization: `Bearer ${s.access}`, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(25_000),
  });
  const json = (await res.json().catch(() => ({}))) as Json;
  if (!res.ok) {
    const fault = (json.Fault ?? json.fault ?? {}) as { Error?: { Message?: string; Detail?: string }[] };
    const first = fault.Error?.[0];
    throw new Error(`QuickBooks said no: ${String(first?.Detail ?? first?.Message ?? `error ${res.status}`).slice(0, 220)}`);
  }
  return json;
}

const quote = (v: string) => v.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
async function query(s: Session, sql: string): Promise<Json> {
  const r = await api(s, "GET", "/query", undefined, { query: sql });
  return (r.QueryResponse ?? {}) as Json;
}

export type QboOption = { id: string; name: string };
export type QboLists = { items: QboOption[]; taxCodes: QboOption[]; company: string };

/** The products/services and tax codes in the connected company, for the owner to pick from. */
export async function qboLists(db: Db, fetcher?: Fetcher): Promise<QboLists> {
  const s = await openSession(db, fetcher);
  const [items, codes, info] = await Promise.all([
    query(s, "select Id, Name from Item where Active = true maxresults 300"),
    query(s, "select Id, Name from TaxCode where Active = true maxresults 100"),
    api(s, "GET", `/companyinfo/${s.realmId}`).catch(() => ({}) as Json),
  ]);
  const opt = (rows: unknown): QboOption[] => (Array.isArray(rows) ? rows.map((r) => ({ id: String((r as Json).Id ?? ""), name: String((r as Json).Name ?? "") })).filter((o) => idLike(o.id)) : []);
  return { items: opt(items.Item), taxCodes: opt(codes.TaxCode), company: String(((info.CompanyInfo ?? {}) as Json).CompanyName ?? "") };
}

/* ---------- the sync ---------- */

export type SyncResult = { on: boolean; customers: number; invoices: number; payments: number; voided: number; errors: number; note?: string };

const dollars = (cents: number) => Math.round(cents) / 100;
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

async function ensureQboCustomer(db: Db, s: Session, customerId: string): Promise<string> {
  const c = await db.customer.findUniqueOrThrow({ where: { id: customerId }, select: { qboCustomerId: true, firstName: true, lastName: true, companyName: true, email: true, phone: true } });
  if (c.qboCustomerId) return c.qboCustomerId;
  const name = clientName(c).replace(/[:\t\n]/g, " ").trim().slice(0, 90) || "Client";
  let id = "";
  const found = await query(s, `select Id from Customer where DisplayName = '${quote(name)}'`);
  const hit = Array.isArray(found.Customer) ? String((found.Customer[0] as Json).Id ?? "") : "";
  // The same name in QuickBooks is taken as the same client, unless another client here already uses it.
  if (hit && !(await db.customer.count({ where: { qboCustomerId: hit } }))) id = hit;
  if (!id) {
    const made = await api(
      s,
      "POST",
      "/customer",
      {
        DisplayName: hit ? `${name} (${customerId.slice(-5)})` : name,
        ...(c.companyName ? { CompanyName: c.companyName.slice(0, 90) } : { GivenName: c.firstName.slice(0, 90), ...(c.lastName ? { FamilyName: c.lastName.slice(0, 90) } : {}) }),
        ...(c.email ? { PrimaryEmailAddr: { Address: c.email } } : {}),
        ...(c.phone ? { PrimaryPhone: { FreeFormNumber: c.phone } } : {}),
      },
      { requestid: `crm-cus-${customerId}` }
    );
    id = String(((made.Customer ?? {}) as Json).Id ?? "");
  }
  if (!idLike(id)) throw new Error("QuickBooks did not return a customer");
  await db.customer.update({ where: { id: customerId }, data: { qboCustomerId: id } });
  return id;
}

/**
 * Send what is new to QuickBooks. Safe to run as often as you like: records
 * already there are skipped, and a record that fails keeps its reason and is
 * tried again next time.
 */
export async function syncQbo(db: Db, opts: { limit?: number; fetcher?: Fetcher; force?: boolean } = {}): Promise<SyncResult> {
  const out: SyncResult = { on: false, customers: 0, invoices: 0, payments: 0, voided: 0, errors: 0 };
  if (!crmOn()) return { ...out, note: "The CRM is switched off" };
  const status = await qboStatus(db);
  if (!status.settings.on && !opts.force) return out;
  if (!status.ready) return { ...out, note: "QuickBooks is not connected or the item and tax codes are not chosen" };
  out.on = true;
  const limit = opts.limit ?? 40;
  const cfg = status.settings;
  const s = await openSession(db, opts.fetcher);

  // 1. Sent invoices that are not in QuickBooks yet (deposit requests are not revenue and stay here).
  const invoices = await db.crmInvoice.findMany({
    // Invoices brought over from Jobber stay out: they were billed (and booked) from Jobber.
    where: { kind: "standard", status: { in: ["sent", "partial", "paid"] }, qboInvoiceId: null, jobberInvoiceId: null },
    orderBy: { number: "asc" },
    take: limit,
    select: { id: true, number: true, customerId: true, issueDate: true, dueDate: true, totalCents: true, customer: { select: { qboCustomerId: true } }, job: { select: { division: true } }, lines: { orderBy: { sort: "asc" } } },
  });
  for (const inv of invoices) {
    try {
      if (!inv.customer.qboCustomerId) out.customers++;
      const customer = await ensureQboCustomer(db, s, inv.customerId);
      const item = (inv.job?.division && cfg.itemByDivision[inv.job.division]) || cfg.itemId;
      const made = await api(
        s,
        "POST",
        "/invoice",
        {
          CustomerRef: { value: customer },
          DocNumber: String(inv.number),
          ...(inv.issueDate ? { TxnDate: inv.issueDate } : {}),
          ...(inv.dueDate ? { DueDate: inv.dueDate } : {}),
          GlobalTaxCalculation: "TaxExcluded",
          PrivateNote: `PVS CRM invoice ${inv.id}`,
          Line: inv.lines.map((l) => ({
            DetailType: "SalesItemLineDetail",
            Amount: dollars((l.qtyHundredths * l.unitPriceCents) / 100),
            Description: [l.name, l.description].filter(Boolean).join(": ").slice(0, 3900),
            SalesItemLineDetail: { ItemRef: { value: item }, Qty: l.qtyHundredths / 100, UnitPrice: dollars(l.unitPriceCents), TaxCodeRef: { value: l.taxable ? cfg.taxableCode : cfg.exemptCode } },
          })),
        },
        { requestid: `crm-inv-${inv.id}` }
      );
      const q = (made.Invoice ?? {}) as Json;
      const id = String(q.Id ?? "");
      if (!idLike(id)) throw new Error("QuickBooks did not return an invoice");
      const theirs = Math.round(Number(q.TotalAmt ?? 0) * 100);
      const differs = Math.abs(theirs - inv.totalCents) > 1;
      await db.crmInvoice.update({ where: { id: inv.id }, data: { qboInvoiceId: id, qboSyncedAt: new Date(), qboError: differs ? `QuickBooks worked out a different total (${dollars(theirs).toFixed(2)}). Check the tax codes chosen on the Billing page.` : null } });
      out.invoices++;
      if (differs) out.errors++;
    } catch (e) {
      out.errors++;
      await db.crmInvoice.update({ where: { id: inv.id }, data: { qboError: errText(e) } });
    }
  }

  // 2. Invoices voided here after they went to QuickBooks.
  const voided = await db.crmInvoice.findMany({ where: { status: "void", qboInvoiceId: { not: null }, qboSyncedAt: { not: null }, voidedAt: { not: null } }, take: limit, select: { id: true, qboInvoiceId: true, qboSyncedAt: true, voidedAt: true } });
  for (const inv of voided) {
    if (!inv.qboInvoiceId || !inv.voidedAt || !inv.qboSyncedAt || inv.qboSyncedAt > inv.voidedAt) continue;
    try {
      const cur = ((await api(s, "GET", `/invoice/${inv.qboInvoiceId}`)).Invoice ?? {}) as Json;
      await api(s, "POST", "/invoice", { Id: inv.qboInvoiceId, SyncToken: String(cur.SyncToken ?? "0") }, { operation: "void" });
      await db.crmInvoice.update({ where: { id: inv.id }, data: { qboSyncedAt: new Date(), qboError: null } });
      out.voided++;
    } catch (e) {
      out.errors++;
      await db.crmInvoice.update({ where: { id: inv.id }, data: { qboError: errText(e) } });
    }
  }

  // 3. Money received. "Client credit used" rows are not new money and stay here; refunds are recorded in QuickBooks by hand.
  const payments = await db.crmPayment.findMany({
    // Money on invoices brought over from Jobber is not new money for QuickBooks: it was received through Jobber.
    where: { amountCents: { gt: 0 }, method: { not: "credit" }, qboPaymentId: null, OR: [{ invoiceId: null }, { invoice: { jobberInvoiceId: null } }] },
    orderBy: { receivedAt: "asc" },
    take: limit,
    select: { id: true, customerId: true, amountCents: true, appliedCents: true, method: true, reference: true, receivedAt: true, invoice: { select: { number: true, kind: true, status: true, qboInvoiceId: true } } },
  });
  for (const p of payments) {
    try {
      const inv = p.invoice;
      // Wait for the invoice to go over first, so the payment can be attached to it.
      if (inv && inv.kind === "standard" && inv.status !== "void" && !inv.qboInvoiceId) continue;
      const customer = await ensureQboCustomer(db, s, p.customerId);
      const link = inv && inv.kind === "standard" && inv.qboInvoiceId && p.appliedCents > 0 ? [{ Amount: dollars(p.appliedCents), LinkedTxn: [{ TxnId: inv.qboInvoiceId, TxnType: "Invoice" }] }] : [];
      const made = await api(
        s,
        "POST",
        "/payment",
        {
          CustomerRef: { value: customer },
          TotalAmt: dollars(p.amountCents),
          TxnDate: p.receivedAt.toISOString().slice(0, 10),
          ...(p.reference ? { PaymentRefNum: p.reference.slice(0, 21) } : {}),
          PrivateNote: `PVS CRM payment ${p.id} (${p.method})${inv ? `, invoice #${inv.number}` : ""}${inv?.kind === "deposit" ? ", deposit" : ""}`,
          ...(link.length ? { Line: link } : {}),
        },
        { requestid: `crm-pay-${p.id}` }
      );
      const id = String(((made.Payment ?? {}) as Json).Id ?? "");
      if (!idLike(id)) throw new Error("QuickBooks did not return a payment");
      await db.crmPayment.update({ where: { id: p.id }, data: { qboPaymentId: id, qboSyncedAt: new Date(), qboError: null } });
      out.payments++;
    } catch (e) {
      out.errors++;
      await db.crmPayment.update({ where: { id: p.id }, data: { qboError: errText(e) } });
    }
  }
  await setSetting(db, "qbo.lastRun", { at: new Date().toISOString(), ...out }, "System");
  return out;
}

/** What is still waiting to go over, for the Billing page. */
export async function qboBacklog(db: Db): Promise<{ invoices: number; payments: number; errors: number; refunds: number; lastRun: (SyncResult & { at: string }) | null }> {
  const [invoices, payments, e1, e2, refunds, lastRun] = await Promise.all([
    db.crmInvoice.count({ where: { kind: "standard", status: { in: ["sent", "partial", "paid"] }, qboInvoiceId: null } }),
    db.crmPayment.count({ where: { amountCents: { gt: 0 }, method: { not: "credit" }, qboPaymentId: null } }),
    db.crmInvoice.count({ where: { qboError: { not: null } } }),
    db.crmPayment.count({ where: { qboError: { not: null } } }),
    db.crmPayment.count({ where: { amountCents: { lt: 0 } } }),
    getSetting<(SyncResult & { at: string }) | null>(db, "qbo.lastRun", null),
  ]);
  return { invoices, payments, errors: e1 + e2, refunds, lastRun };
}
