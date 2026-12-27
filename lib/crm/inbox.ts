import type { PrismaClient } from "@prisma/client";
import { recordNotification } from "@/lib/admin-notifications";
import { logCrm, type Actor } from "./activity";
import { clientName } from "./client-shared";
import { crmOn } from "./enabled";
import { deliverDue, queueMessage, type Senders } from "./messaging";
import { classifyInbound, preview, replyInputSchema, type InboundIntent } from "./message-shared";
import { normalizePhone, phoneDigits } from "./phone";
import { torontoDay } from "./quote-shared";
import { templateFor, visitFields } from "./reminders";
import { fillTemplate } from "./messaging";
import { dayShort } from "./schedule-shared";
import { applyNumberOptOut, numberOptedOut, recordNumberChoice } from "./opt-out";
import { canText } from "./text-consent";

/**
 * The inbox: one conversation per client, holding incoming texts, staff
 * replies (text or email) and internal notes.
 *
 * Staff replies go through the same outbox as everything else, so test mode,
 * consent and quiet hours apply. Incoming texts are matched to a client by
 * phone number. STOP and START change the client's consent on the spot, and
 * are also kept by number (opt-out.ts), so a STOP from an unknown number
 * still counts once that number is linked or added to a client.
 */

type Db = PrismaClient;

const visitMessageSelect = {
  id: true, date: true, windowStart: true, windowEnd: true, status: true, title: true, linkVersion: true, customerId: true,
  customer: { select: { firstName: true, email: true, phone: true, smsConsent: true, contactPref: true, emailMarketingOk: true } },
  property: { select: { streetAddress: true, street2: true, city: true } },
  crew: { select: { name: true } },
  job: { select: { number: true, division: true } },
} as const;

/* ---------- threads ---------- */

export async function threadForCustomer(db: Db, customerId: string): Promise<string> {
  const have = await db.crmThread.findUnique({ where: { customerId }, select: { id: true } });
  if (have) return have.id;
  try {
    return (await db.crmThread.create({ data: { customerId }, select: { id: true } })).id;
  } catch {
    // Two requests raced; the other one made it.
    const again = await db.crmThread.findUnique({ where: { customerId }, select: { id: true } });
    if (again) return again.id;
    throw new Error("Could not open the conversation");
  }
}

async function threadForPhone(db: Db, phone: string): Promise<string> {
  const have = await db.crmThread.findFirst({ where: { phone, customerId: null }, select: { id: true } });
  return have?.id ?? (await db.crmThread.create({ data: { phone }, select: { id: true } })).id;
}

/** Clients who have this phone number on file. */
export async function customersByPhone(db: Db, e164: string): Promise<string[]> {
  const ids = new Set<string>();
  for (const m of await db.crmContactMethod.findMany({ where: { kind: "phone", normalized: e164 }, select: { customerId: true }, take: 20 })) ids.add(m.customerId);
  const last4 = phoneDigits(e164).slice(-4);
  for (const c of await db.customer.findMany({ where: { phone: { contains: last4 } }, select: { id: true, phone: true }, take: 50 })) {
    if (normalizePhone(c.phone) === e164) ids.add(c.id);
  }
  return [...ids];
}

/** When several clients share a number, the one with the soonest visit ahead is the one being reminded. */
async function pickCustomer(db: Db, ids: string[], today: string): Promise<string | null> {
  if (!ids.length) return null;
  if (ids.length === 1) return ids[0];
  const next = await db.crmVisit.findFirst({ where: { customerId: { in: ids }, status: "scheduled", date: { gte: today } }, orderBy: { date: "asc" }, select: { customerId: true } });
  if (next) return next.customerId;
  const recent = await db.customer.findFirst({ where: { id: { in: ids } }, orderBy: { updatedAt: "desc" }, select: { id: true } });
  return recent?.id ?? ids[0];
}

async function touchThread(db: Db, id: string, data: { direction: "in" | "out" | "note"; text: string; unread?: boolean; flag?: string | null; reopen?: boolean }): Promise<void> {
  await db.crmThread.update({
    where: { id },
    data: {
      lastAt: new Date(),
      lastPreview: preview(data.text),
      lastDirection: data.direction,
      ...(data.unread !== undefined ? { unread: data.unread } : {}),
      ...(data.flag !== undefined ? { flag: data.flag } : {}),
      ...(data.reopen ? { status: "open" } : {}),
    },
  });
}

/* ---------- incoming texts ---------- */

export type InboundResult = { duplicate: boolean; intent: InboundIntent; threadId: string | null; customerId: string | null; visitId: string | null };

/** The visit a "C" or "R" is about: the next one ahead that this client was reminded of. */
async function remindedVisit(db: Db, customerId: string, today: string) {
  const ahead = await db.crmVisit.findMany({ where: { customerId, status: "scheduled", date: { gte: today } }, orderBy: { date: "asc" }, take: 20, select: visitMessageSelect });
  if (!ahead.length) return null;
  const reminded = await db.crmOutbox.findMany({
    where: { entityType: "CrmVisit", entityId: { in: ahead.map((v) => v.id) }, OR: [{ kind: { startsWith: "visit_reminder" } }, { kind: "visit_booked" }], status: { in: ["sent", "test"] } },
    select: { entityId: true },
  });
  const ids = new Set(reminded.map((r) => r.entityId));
  return ahead.find((v) => ids.has(v.id)) ?? null;
}

/**
 * With the CRM switched off its inbox is hidden, so a text from a client goes
 * on the owner's Notifications page instead, with who and what number. The
 * owner is told; nothing goes back to the client.
 */
async function tellOwnerOfText(db: Db, phone: string, customerId: string | null, body: string): Promise<void> {
  const c = customerId ? await db.customer.findUnique({ where: { id: customerId }, select: { firstName: true, lastName: true, companyName: true } }) : null;
  await recordNotification({ kind: "system", db, title: `Text from ${c ? `${clientName(c)}, ${phone}` : phone}`, body: `${body}\n\nNo answer was sent. Call or text them from your own phone.`, href: "/admin/notifications" });
}

/**
 * Take in one text from a client. Safe to call twice with the same message:
 * the provider's id is unique, so a repeat changes nothing.
 */
export async function handleInboundSms(
  db: Db,
  msg: { from: string; body: string; sid: string; media?: number },
  opts: { now?: Date; senders?: Senders } = {}
): Promise<InboundResult> {
  const now = opts.now ?? new Date();
  const today = torontoDay(now);
  const intent = classifyInbound(msg.body);
  const none: InboundResult = { duplicate: true, intent, threadId: null, customerId: null, visitId: null };
  if (await db.crmMessage.findUnique({ where: { providerId: msg.sid }, select: { id: true } })) return none;

  const e164 = normalizePhone(msg.from) ?? msg.from.trim().slice(0, 32);
  const matches = await customersByPhone(db, e164);
  const customerId = await pickCustomer(db, matches, today);
  const threadId = customerId ? await threadForCustomer(db, customerId) : await threadForPhone(db, e164);
  const text = msg.body.trim().slice(0, 4000) || (msg.media ? "(picture message)" : "(empty message)");
  const body = msg.media && msg.body.trim() ? `${text}\n(${msg.media} picture${msg.media === 1 ? "" : "s"} attached, not shown here)` : text;

  try {
    await db.crmMessage.create({ data: { threadId, direction: "in", channel: "sms", body, address: e164, providerId: msg.sid } });
  } catch {
    return none; // the same message arrived twice at once
  }

  const client: Actor = { name: "Client", kind: "client" };
  const note = (text: string) => db.crmMessage.create({ data: { threadId, direction: "note", channel: "note", body: text, authorName: "System" } });
  let visitId: string | null = null;

  if (intent === "stop" || intent === "start") {
    const granted = intent === "start";
    // Kept by number too, so a STOP from a number that is on no client's file is not lost.
    await recordNumberChoice(db, e164, !granted, granted ? "Replied START by text" : "Replied STOP by text", now);
    for (const id of matches) {
      await db.customer.update({ where: { id }, data: { smsConsent: granted ? "granted" : "revoked", smsConsentAt: now, smsConsentSource: granted ? "Replied START by text" : "Replied STOP by text" } });
      await logCrm(db, client, { entityType: "Customer", entityId: id }, granted ? "sms_opt_in" : "sms_opt_out", granted ? "Client replied START: texts are allowed again" : "Client replied STOP: no more texts will be sent");
    }
    await note(granted ? "Client replied START. Texts are allowed again." : "Client replied STOP. No more texts will be sent to this client until they reply START.");
    await touchThread(db, threadId, { direction: "in", text: body, unread: !customerId, reopen: true });
    return { duplicate: false, intent, threadId, customerId, visitId };
  }

  const target = (intent === "confirm" || intent === "reschedule") && customerId ? await remindedVisit(db, customerId, today) : null;
  if (target) {
    visitId = target.id;
    const confirm = intent === "confirm";
    await db.crmVisit.update({ where: { id: target.id }, data: { clientReply: confirm ? "confirmed" : "reschedule", clientReplyAt: now } });
    await db.crmMessage.updateMany({ where: { providerId: msg.sid }, data: { visitId: target.id } });
    const when = target.date ? dayShort(target.date) : "their visit";
    await logCrm(db, client, { entityType: "CrmVisit", entityId: target.id }, confirm ? "client_confirmed" : "client_reschedule", confirm ? `Client confirmed the visit on ${when} by text` : `Client asked by text to reschedule the visit on ${when}`);
    await note(confirm ? `Confirmed the visit on ${when} (job #${target.job.number}).` : `Asked to reschedule the visit on ${when} (job #${target.job.number}). Call or text them with a new time, then move the visit.`);
    await touchThread(db, threadId, { direction: "in", text: body, unread: !confirm, reopen: true, ...(confirm ? {} : { flag: "reschedule" }) });
    if (!crmOn()) await tellOwnerOfText(db, e164, customerId, body);
    else if (!confirm) {
      await recordNotification({ kind: "system", db, title: `${target.customer.firstName} asked to reschedule ${when}`, body: `${target.title}. Reply in the CRM inbox, then move the visit.`, href: `/admin/crm/inbox/${threadId}` });
    }
    // A short thank-you, through the outbox like every other message.
    const kind = confirm ? "visit_confirmed" : "visit_reschedule_ack";
    const t = await templateFor(db, kind, "sms", target.job.division);
    if (t && target.customer.phone) {
      const r = await queueMessage(db, {
        channel: "sms", to: target.customer.phone, kind, entityType: "CrmVisit", entityId: target.id, customerId, createdByName: "Automatic",
        body: fillTemplate(t.body, visitFields(target)), dedupeKey: `visit:${target.id}:${target.date}:ack:${intent}`,
      });
      if (r.created) await deliverDue(db, { onlyIds: [r.id], senders: opts.senders, now });
    }
    return { duplicate: false, intent, threadId, customerId, visitId };
  }

  await touchThread(db, threadId, { direction: "in", text: body, unread: true, reopen: true });
  if (!crmOn()) await tellOwnerOfText(db, e164, customerId, body);
  return { duplicate: false, intent: "message", threadId, customerId, visitId };
}

/* ---------- staff actions ---------- */

export type ReplyResult = { messageId: string; note: string };

/** Send a text or email from the inbox, or add an internal note. */
export async function sendReply(db: Db, actor: Actor, raw: unknown, opts: { senders?: Senders; now?: Date } = {}): Promise<ReplyResult> {
  const input = replyInputSchema.parse(raw);
  const thread = await db.crmThread.findUnique({ where: { id: input.threadId }, include: { customer: { select: { id: true, firstName: true, lastName: true, companyName: true, email: true, phone: true, smsConsent: true } } } });
  if (!thread) throw new Error("Conversation not found");

  if (input.channel === "note") {
    const m = await db.crmMessage.create({ data: { threadId: thread.id, direction: "note", channel: "note", body: input.body, authorName: actor.name } });
    await touchThread(db, thread.id, { direction: "note", text: input.body });
    return { messageId: m.id, note: "Note added. Clients never see notes." };
  }

  const c = thread.customer;
  if (input.channel === "sms") {
    const to = c?.phone ?? thread.phone;
    if (!to) throw new Error("There is no phone number on file for this client");
    // A reply to a client is a service text: no recorded opt-in needed, but never after STOP.
    if (c) {
      const check = canText({ ...c, numberOptedOut: await numberOptedOut(db, c.phone) }, "service");
      if (!check.ok) throw new Error(check.why);
    }
    if (!c) throw new Error("This number is not linked to a client yet. Add them as a client before replying.");
  } else if (!c?.email) throw new Error("There is no email on file for this client");

  const to = input.channel === "sms" ? (c!.phone as string) : (c!.email as string);
  const m = await db.crmMessage.create({ data: { threadId: thread.id, direction: "out", channel: input.channel, subject: input.channel === "email" ? input.subject || null : null, body: input.body, address: to, authorName: actor.name } });
  const q = await queueMessage(db, {
    channel: input.channel, to, kind: "inbox_reply", entityType: "CrmThread", entityId: thread.id, customerId: c!.id, createdByName: actor.name,
    subject: input.channel === "email" ? input.subject || "A message from Prestige View Services" : null, body: input.body, dedupeKey: `inbox:${m.id}`,
  });
  await db.crmMessage.update({ where: { id: m.id }, data: { outboxId: q.id } });
  await touchThread(db, thread.id, { direction: "out", text: input.body, unread: false, reopen: true });
  await logCrm(db, actor, { entityType: "Customer", entityId: c!.id }, "message_sent", `${input.channel === "sms" ? "Text" : "Email"} sent from the inbox to ${clientName(c!)}`);
  await deliverDue(db, { onlyIds: [q.id], senders: opts.senders, now: opts.now });
  const row = await db.crmOutbox.findUnique({ where: { id: q.id }, select: { status: true, detail: true } });
  const note =
    row?.status === "sent" ? "Sent."
    : row?.status === "test" ? `Test mode: the client did not receive this. ${row.detail ?? ""}`.trim()
    : row?.status === "queued" ? (row.detail ?? "Queued. It will go out shortly.")
    : `Not sent. ${row?.detail ?? ""}`.trim();
  return { messageId: m.id, note };
}

/** Staff type in an email or call that came in somewhere else, so the conversation stays complete. */
export async function logIncoming(db: Db, actor: Actor, threadId: string, body: string, channel: "email" | "sms"): Promise<void> {
  const text = body.trim().slice(0, 4000);
  if (!text) throw new Error("Paste or type what the client said");
  const thread = await db.crmThread.findUnique({ where: { id: threadId }, select: { id: true } });
  if (!thread) throw new Error("Conversation not found");
  await db.crmMessage.create({ data: { threadId, direction: "in", channel, body: text, authorName: `Logged by ${actor.name}` } });
  await touchThread(db, threadId, { direction: "in", text, reopen: true });
}

export async function updateThread(db: Db, actor: Actor, id: string, change: { assignedTo?: string | null; status?: "open" | "closed"; unread?: boolean; clearFlag?: boolean }): Promise<void> {
  const t = await db.crmThread.findUnique({ where: { id }, select: { id: true, customerId: true, assignedTo: true } });
  if (!t) throw new Error("Conversation not found");
  await db.crmThread.update({
    where: { id },
    data: {
      ...(change.assignedTo !== undefined ? { assignedTo: change.assignedTo?.trim().slice(0, 120) || null } : {}),
      ...(change.status ? { status: change.status, ...(change.status === "closed" ? { unread: false } : {}) } : {}),
      ...(change.unread !== undefined ? { unread: change.unread } : {}),
      ...(change.clearFlag ? { flag: null } : {}),
    },
  });
  if (change.assignedTo !== undefined && (change.assignedTo || null) !== t.assignedTo && t.customerId) {
    await logCrm(db, actor, { entityType: "Customer", entityId: t.customerId }, "inbox_assigned", change.assignedTo ? `Conversation assigned to ${change.assignedTo}` : "Conversation unassigned");
  }
}

/** Link a conversation from an unknown number to a client. If that client already has one, the messages move over. */
export async function linkThread(db: Db, actor: Actor, threadId: string, customerId: string): Promise<string> {
  const t = await db.crmThread.findUnique({ where: { id: threadId }, select: { id: true, customerId: true, phone: true } });
  if (!t) throw new Error("Conversation not found");
  if (t.customerId) throw new Error("This conversation already belongs to a client");
  const c = await db.customer.findUnique({ where: { id: customerId }, select: { id: true, firstName: true, lastName: true, companyName: true } });
  if (!c) throw new Error("Client not found");
  const existing = await db.crmThread.findUnique({ where: { customerId }, select: { id: true } });
  let target = threadId;
  if (existing) {
    await db.crmMessage.updateMany({ where: { threadId }, data: { threadId: existing.id } });
    await db.crmThread.delete({ where: { id: threadId } });
    await db.crmThread.update({ where: { id: existing.id }, data: { unread: true, status: "open", lastAt: new Date() } });
    target = existing.id;
  } else {
    await db.crmThread.update({ where: { id: threadId }, data: { customerId, phone: null } });
  }
  await logCrm(db, actor, { entityType: "Customer", entityId: customerId }, "inbox_linked", `Texts from ${t.phone ?? "an unknown number"} linked to ${clientName(c)}`);
  // A STOP that came in before the number was linked still counts: texts to this client stop.
  await applyNumberOptOut(db, customerId, [t.phone]);
  return target;
}

export type InboxCounts = { open: number; unread: number; reschedule: number };

export async function inboxCounts(db: Db): Promise<InboxCounts> {
  try {
    const [open, unread, reschedule] = await Promise.all([
      db.crmThread.count({ where: { status: "open" } }),
      db.crmThread.count({ where: { status: "open", unread: true } }),
      db.crmThread.count({ where: { status: "open", flag: "reschedule" } }),
    ]);
    return { open, unread, reschedule };
  } catch {
    return { open: 0, unread: 0, reschedule: 0 };
  }
}
