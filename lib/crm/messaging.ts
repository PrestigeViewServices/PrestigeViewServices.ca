import type { PrismaClient } from "@prisma/client";
import { CRM_TZ } from "./format";
import { crmOn } from "./enabled";
import { getSetting, moduleSource, setSetting, type CrmModule } from "./settings";
import { numberOptedOut } from "./opt-out";
import { canText, NUMBER_OPTED_OUT, textPurpose } from "./text-consent";

/**
 * Client messaging: every email and text to a client is written to the
 * outbox first and delivered from there.
 *
 * SAFETY RULES (all enforced here, in one place):
 *   1. Test mode is the default. In test mode nothing reaches a client: the
 *      message is kept in the outbox, and a copy goes to the owner's own
 *      inbox or phone only if OWNER_NOTIFY_EMAIL / OWNER_NOTIFY_PHONE are set.
 *   2. A message is only really sent when the owner has switched messaging to
 *      live AND the module it belongs to (quotes, jobs, invoices) is run from
 *      the CRM rather than Jobber.
 *   3. `dedupeKey` is unique, so the same message is never queued twice, and a
 *      row is claimed before sending, so it is never delivered twice. A row
 *      left at "sending" (the server died mid-send) is NOT retried by itself.
 *   4. Texts are never sent to a client who replied STOP, nor to any number
 *      that replied STOP, even one not on a client's file. Service texts
 *      (bookings, reminders, quotes, invoices, inbox replies) need no recorded
 *      opt-in; promotional ones need consent "granted" (see text-consent.ts).
 *      Texts are only sent between 8 a.m. and 8 p.m. Toronto time, always
 *      start with the business name and always say how to opt out.
 */

export const BUSINESS_NAME = "Prestige View Services";
export type MessagingMode = "test" | "live";
export type Channel = "email" | "sms";

export async function messagingMode(db: PrismaClient): Promise<MessagingMode> {
  return (await getSetting<string>(db, "messaging.mode", "test")) === "live" ? "live" : "test";
}

export async function setMessagingMode(db: PrismaClient, mode: MessagingMode, by?: string | null): Promise<void> {
  await setSetting(db, "messaging.mode", mode, by);
}

/** Which module a kind of message belongs to. Unknown kinds never go live. */
export function moduleOfKind(kind: string): CrmModule | null {
  if (kind.startsWith("quote_")) return "quotes";
  if (kind.startsWith("request_")) return "requests";
  if (kind.startsWith("visit_") || kind.startsWith("job_")) return "jobs";
  if (kind.startsWith("inbox_")) return "inbox";
  if (kind.startsWith("invoice_") || kind.startsWith("payment_")) return "invoices";
  return null;
}

/* ---------- quiet hours ---------- */

export const QUIET_START_HOUR = 20;
export const QUIET_END_HOUR = 8;

function torontoParts(d: Date): { y: number; m: number; day: number; hour: number; minute: number } {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: CRM_TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return { y: Number(p.year), m: Number(p.month), day: Number(p.day), hour: Number(p.hour), minute: Number(p.minute) };
}

/** True when a text must wait: before 8 a.m. or from 8 p.m. on, Toronto time. */
export function inQuietHours(now: Date): boolean {
  const { hour } = torontoParts(now);
  return hour < QUIET_END_HOUR || hour >= QUIET_START_HOUR;
}

/** `now` when texts are allowed, else the next 8:00 a.m. Toronto time. */
export function nextAllowedSmsTime(now: Date): Date {
  if (!inQuietHours(now)) return now;
  // Step forward in 15 minute hops until we are inside the window. At most a day of hops,
  // and it stays right across daylight-saving changes without any offset arithmetic.
  let t = new Date(Math.ceil(now.getTime() / 900_000) * 900_000);
  for (let i = 0; i < 4 * 30 && inQuietHours(t); i++) t = new Date(t.getTime() + 900_000);
  return t;
}

/* ---------- wording ---------- */

/** The opt-out line every text ends with. Plain GSM-7 characters only. */
export const SMS_OPT_OUT_LINE = "Reply STOP to opt out.";

/**
 * Every text starts with the business name and carries the opt-out line:
 * "Prestige View Services: <body> Reply STOP to opt out."
 * The line is left off only when the body already has the exact phrase
 * "Reply STOP to opt out" (any case). A body that merely mentions STOP still
 * gets it.
 */
export function smsText(body: string): string {
  let t = body.trim().replace(/\s+\n/g, "\n");
  if (!t.toLowerCase().startsWith(BUSINESS_NAME.toLowerCase())) t = `${BUSINESS_NAME}: ${t}`;
  if (!t.toLowerCase().includes("reply stop to opt out")) t = `${t} ${SMS_OPT_OUT_LINE}`;
  return t;
}

/** Fill {{name}} style fields. Unknown fields are left blank rather than printed raw. */
export function fillTemplate(template: string, fields: Record<string, string | null | undefined>): string {
  const out = template.replace(/\{\{\s*([a-zA-Z_]+)\s*\}\}/g, (_, k: string) => (fields[k] ?? "").toString());
  // "...to 12 p.m.. Reply C" -> "...to 12 p.m. Reply C": a field ending in a period, followed by the sentence's own.
  return out.replace(/([ap]\.m\.)\.(?!\.)/g, "$1");
}

/* ---------- queue ---------- */

export type QueueInput = {
  channel: Channel;
  to: string;
  subject?: string | null;
  body: string;
  kind: string;
  dedupeKey: string;
  entityType?: string | null;
  entityId?: string | null;
  customerId?: string | null;
  sendAfter?: Date;
  createdByName?: string | null;
};

/**
 * Add a message to the outbox. Returns `created: false` when that exact
 * message was already queued. While the CRM is off nothing is added at all,
 * so no message can pile up and go out late if it is ever switched back on.
 */
export async function queueMessage(db: PrismaClient, m: QueueInput): Promise<{ id: string; created: boolean }> {
  if (!crmOn()) return { id: "", created: false };
  const existing = await db.crmOutbox.findUnique({ where: { dedupeKey: m.dedupeKey }, select: { id: true } });
  if (existing) return { id: existing.id, created: false };
  try {
    const row = await db.crmOutbox.create({
      data: {
        channel: m.channel,
        toAddress: m.to.trim(),
        subject: m.subject?.slice(0, 200) ?? null,
        body: m.channel === "sms" ? smsText(m.body) : m.body,
        kind: m.kind,
        dedupeKey: m.dedupeKey,
        entityType: m.entityType ?? null,
        entityId: m.entityId ?? null,
        customerId: m.customerId ?? null,
        sendAfter: m.sendAfter ?? new Date(),
        createdByName: m.createdByName ?? null,
      },
      select: { id: true },
    });
    return { id: row.id, created: true };
  } catch (err) {
    // Two requests raced on the same key: the other one won, which is fine.
    const again = await db.crmOutbox.findUnique({ where: { dedupeKey: m.dedupeKey }, select: { id: true } });
    if (again) return { id: again.id, created: false };
    throw err;
  }
}

/* ---------- providers (plain HTTP, no SDKs) ---------- */

export type SendResult = { ok: boolean; id?: string; error?: string; notConfigured?: boolean };
export type Senders = {
  email: (to: string, subject: string, text: string) => Promise<SendResult>;
  sms: (to: string, text: string) => Promise<SendResult>;
};

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Plain text to a simple HTML email: paragraphs, and links made clickable. */
export function textToHtml(text: string): string {
  const body = escapeHtml(text)
    .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#1d4ed8">$1</a>')
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px">${p.replace(/\n/g, "<br>")}</p>`)
    .join("");
  return `<div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;font-size:15px;line-height:1.5;color:#0f172a;max-width:560px">${body}</div>`;
}

export const httpSenders: Senders = {
  async email(to, subject, text) {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) return { ok: false, notConfigured: true, error: "Email is not set up yet (RESEND_API_KEY)" };
    const from = process.env.LEAD_FROM_EMAIL || `${BUSINESS_NAME} <onboarding@resend.dev>`;
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to: [to], subject, text, html: textToHtml(text) }),
      });
      const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
      if (!res.ok) return { ok: false, error: `Email provider said: ${data.message ?? res.status}`.slice(0, 300) };
      return { ok: true, id: data.id };
    } catch (err) {
      return { ok: false, error: `Email could not be sent: ${String(err).slice(0, 200)}` };
    }
  },
  async sms(to, text) {
    const sid = process.env.TWILIO_ACCOUNT_SID;
    const token = process.env.TWILIO_AUTH_TOKEN;
    const from = process.env.TWILIO_FROM_NUMBER;
    if (!sid || !token || !from) return { ok: false, notConfigured: true, error: "Texting is not set up yet (Twilio keys)" };
    try {
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
        method: "POST",
        headers: {
          Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ From: from, To: to, Body: text }),
      });
      const data = (await res.json().catch(() => ({}))) as { sid?: string; message?: string };
      if (!res.ok) return { ok: false, error: `Text provider said: ${data.message ?? res.status}`.slice(0, 300) };
      return { ok: true, id: data.sid };
    } catch (err) {
      return { ok: false, error: `Text could not be sent: ${String(err).slice(0, 200)}` };
    }
  },
};

/**
 * Whether the provider for a channel has its keys on this server. Says only
 * yes or no: no key is ever read out. Email needs RESEND_API_KEY; texts need
 * the three Twilio settings.
 */
export function senderReady(channel: Channel, env: Record<string, string | undefined> = process.env): boolean {
  if (channel === "email") return !!env.RESEND_API_KEY;
  return !!env.TWILIO_ACCOUNT_SID && !!env.TWILIO_AUTH_TOKEN && !!env.TWILIO_FROM_NUMBER;
}

/** What to tell staff when a channel has no provider, in plain words. */
export const SENDER_MISSING: Record<Channel, string> = {
  sms: "Texting is not set up on the website yet: no text-message provider (Twilio) has been connected. Until it is, no text can go out from here.",
  email: "Email sending is not set up on the website yet: the email provider (Resend) has not been connected. Until it is, no email can go out from here.",
};

/** "6135550101" or "613-555-0101" -> "+16135550101". Null when it is not a 10 or 11 digit North American number. */
export function toE164(raw: string): string | null {
  const d = raw.replace(/\D/g, "");
  if (d.length === 10) return `+1${d}`;
  if (d.length === 11 && d.startsWith("1")) return `+${d}`;
  return null;
}

function ownerTestTarget(channel: Channel): string | null {
  if (channel === "email") {
    const first = (process.env.OWNER_NOTIFY_EMAIL ?? "").split(",")[0]?.trim();
    return first || null;
  }
  const phone = (process.env.OWNER_NOTIFY_PHONE ?? "").trim();
  return phone ? toE164(phone) ?? phone : null;
}

/* ---------- delivery ---------- */

export type DeliverSummary = { sent: number; test: number; skipped: number; failed: number; waiting: number };

/**
 * Deliver every queued message that is due. Safe to call as often as you
 * like, from the cron or right after queueing: each row is claimed first.
 * While the CRM is off it sends nothing and leaves every waiting row as it is.
 */
export async function deliverDue(
  db: PrismaClient,
  opts: { now?: Date; limit?: number; senders?: Senders; onlyIds?: string[] } = {}
): Promise<DeliverSummary> {
  const now = opts.now ?? new Date();
  const senders = opts.senders ?? httpSenders;
  const out: DeliverSummary = { sent: 0, test: 0, skipped: 0, failed: 0, waiting: 0 };
  if (!crmOn()) return out;
  const due = await db.crmOutbox.findMany({
    where: { status: "queued", sendAfter: { lte: now }, ...(opts.onlyIds ? { id: { in: opts.onlyIds } } : {}) },
    orderBy: { sendAfter: "asc" },
    take: opts.limit ?? 50,
  });
  if (!due.length) return out;
  const mode = await messagingMode(db);
  const moduleLive = new Map<string, boolean>();

  for (const row of due) {
    const claimed = await db.crmOutbox.updateMany({ where: { id: row.id, status: "queued" }, data: { status: "sending" } });
    if (claimed.count !== 1) continue;
    const finish = (status: string, data: { mode?: string; deliveredTo?: string | null; detail?: string | null; providerId?: string | null }) =>
      db.crmOutbox.update({ where: { id: row.id }, data: { status, sentAt: status === "sent" || status === "test" ? new Date() : null, ...data } });

    // Why a text was allowed (service text or recorded consent), kept on the row.
    let basis = "";
    // The exact number a live text goes to. The STOP check below looks at this very value
    // (and the stored one), so a number written two ways can never slip past it.
    const smsTo = row.channel === "sms" ? toE164(row.toAddress) : null;
    try {
      if (row.channel === "sms") {
        // A number that replied STOP is never texted, linked to a client or not.
        const stopped = (!!smsTo && (await numberOptedOut(db, smsTo))) || (await numberOptedOut(db, row.toAddress));
        if (stopped) {
          await finish("skipped", { detail: `Not sent: ${NUMBER_OPTED_OUT}` });
          out.skipped++;
          continue;
        }
        const client = row.customerId ? await db.customer.findUnique({ where: { id: row.customerId }, select: { smsConsent: true } }) : null;
        if (!client) {
          await finish("skipped", { detail: "Not sent: this text is not linked to a client, so their text choice cannot be checked." });
          out.skipped++;
          continue;
        }
        const check = canText({ phone: row.toAddress, smsConsent: client.smsConsent, numberOptedOut: stopped }, textPurpose(row.kind));
        if (!check.ok) {
          await finish("skipped", { detail: `Not sent: ${check.why}` });
          out.skipped++;
          continue;
        }
        basis = check.note;
        if (inQuietHours(now)) {
          await db.crmOutbox.update({ where: { id: row.id }, data: { status: "queued", sendAfter: nextAllowedSmsTime(now), detail: `Held until 8 a.m. (no texts between 8 p.m. and 8 a.m.) ${basis}` } });
          out.waiting++;
          continue;
        }
      }
      const withBasis = (detail: string | null) => [detail, basis].filter(Boolean).join(" ") || null;

      const mod = moduleOfKind(row.kind);
      let live = false;
      if (mode === "live" && mod) {
        if (!moduleLive.has(mod)) moduleLive.set(mod, (await moduleSource(db, mod)) === "crm");
        live = moduleLive.get(mod)!;
      }

      if (!live) {
        const target = ownerTestTarget(row.channel as Channel);
        const why = mode === "live" ? "This part of the CRM is still run from Jobber, so client messages stay in test." : "Test mode: the client did not receive this.";
        if (!target) {
          await finish("test", { mode: "test", deliveredTo: null, detail: withBasis(`${why} Saved here only.`) });
          out.test++;
          continue;
        }
        const note = `TEST. This would have gone to ${row.toAddress}.`;
        const res = row.channel === "email"
          ? await senders.email(target, `[TEST] ${row.subject ?? BUSINESS_NAME}`, `${note}\n\n${row.body}`)
          : await senders.sms(target, `${note} ${row.body}`);
        await finish("test", {
          mode: "test",
          deliveredTo: res.ok ? target : null,
          providerId: res.id ?? null,
          detail: withBasis(res.ok ? `${why} A copy went to ${target}.` : `${why} Saved here only (${res.error ?? "no copy sent"}).`),
        });
        out.test++;
        continue;
      }

      const to = row.channel === "sms" ? smsTo : row.toAddress;
      if (!to) {
        await finish("failed", { mode: "live", detail: "That phone number is not a valid Canadian or US number." });
        out.failed++;
        continue;
      }
      const res = row.channel === "email" ? await senders.email(to, row.subject ?? BUSINESS_NAME, row.body) : await senders.sms(to, row.body);
      if (res.ok) {
        await finish("sent", { mode: "live", deliveredTo: to, providerId: res.id ?? null, detail: withBasis(null) });
        out.sent++;
      } else {
        await finish("failed", { mode: "live", detail: res.error ?? "The provider refused it." });
        out.failed++;
      }
    } catch (err) {
      // Leave it at "sending": we do not know whether it went, so it is never retried on its own.
      await db.crmOutbox.update({ where: { id: row.id }, data: { detail: `Stopped part-way: ${String(err).slice(0, 200)}. Check before sending again.` } }).catch(() => {});
      out.failed++;
    }
  }
  return out;
}

/**
 * Stop messages that are still waiting for a record (a visit that moved or
 * was cancelled). Messages already sent are untouched.
 */
export async function cancelQueued(db: PrismaClient, entityType: string, entityId: string, why: string): Promise<number> {
  const r = await db.crmOutbox.updateMany({ where: { entityType, entityId, status: "queued" }, data: { status: "skipped", detail: why.slice(0, 300) } });
  return r.count;
}

/** Put a failed, skipped or stuck message back in the queue under a new key. Staff only. */
export async function requeue(db: PrismaClient, id: string): Promise<boolean> {
  const row = await db.crmOutbox.findUnique({ where: { id } });
  if (!row || !["failed", "skipped", "sending"].includes(row.status)) return false;
  await db.crmOutbox.update({ where: { id }, data: { status: "queued", sendAfter: new Date(), detail: "Queued again by staff." } });
  return true;
}
