import { createHash } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { siteConfig } from "@/lib/site";
import { logCrm } from "./activity";
import { oneLineAddress } from "./format";
import { linksConfigured, siteOrigin, visitPath } from "./links";
import { BUSINESS_NAME, cancelQueued, deliverDue, fillTemplate, inQuietHours, messagingMode, queueMessage, senderReady, SENDER_MISSING, smsText, type Senders } from "./messaging";
import {
  automationKey,
  DEFAULT_RULE,
  DEFAULT_TEMPLATES,
  reminderDue,
  REVIEW_COOLDOWN_DAYS,
  ruleFor,
  type Automation,
  type MsgChannel,
  type ReminderRule,
  type TemplateKind,
  type TemplateText,
} from "./message-shared";
import { torontoDay } from "./quote-shared";
import { addDays, dayLong, windowLabel } from "./schedule-shared";
import { getSetting, moduleSource, setSetting } from "./settings";
import { numberOptedOut } from "./opt-out";
import { canText, TEXT_BLOCKED, type TextPurpose } from "./text-consent";

/**
 * Automatic messages about visits: reminders, on my way, job complete and
 * review requests.
 *
 * Every automation is OFF until an owner switches it on. Everything goes
 * through the outbox, so test mode, the STOP and consent rules, quiet hours
 * and the never-send-twice key all apply here without being repeated.
 * Reminders, on my way and job complete are service texts (no opt-in needed,
 * never after STOP); the review request is promotional and needs consent.
 *
 * The hooks (`onVisit...`) are called from the crew app and the schedule.
 * They never throw: a message problem must not stop a crew closing a stop.
 */

type Db = PrismaClient;

/* ---------- switches and settings ---------- */

export async function automationOn(db: Db, a: Automation): Promise<boolean> {
  return (await getSetting<{ on?: boolean }>(db, automationKey(a), {}))?.on === true;
}

export async function setAutomation(db: Db, a: Automation, on: boolean, by?: string | null): Promise<void> {
  await setSetting(db, automationKey(a), { on }, by);
}

export type ReminderTiming = "daily" | "exact";

/** "daily" suits a runner that fires once each morning; "exact" one that fires every hour. */
export async function reminderTiming(db: Db): Promise<ReminderTiming> {
  return (await getSetting<{ mode?: string }>(db, "reminders.timing", {}))?.mode === "exact" ? "exact" : "daily";
}

export type ReviewSettings = { url: string; delayHours: number };

export async function reviewSettings(db: Db): Promise<ReviewSettings> {
  const v = await getSetting<{ url?: string; delayHours?: number }>(db, "reviews.settings", {});
  const url = typeof v?.url === "string" && /^https:\/\/\S+$/.test(v.url) ? v.url : "";
  const delay = Number.isFinite(v?.delayHours) ? Math.min(168, Math.max(0, Math.round(v!.delayHours!))) : 2;
  return { url, delayHours: delay };
}

export async function loadRules(db: Db): Promise<ReminderRule[]> {
  const rows = await db.crmReminderRule.findMany({ orderBy: { division: "asc" } });
  const rules = rows.map((r) => ({ division: r.division, firstHours: r.firstHours, secondHours: r.secondHours, sms: r.sms, email: r.email }));
  return rules.some((r) => r.division === "") ? rules : [DEFAULT_RULE, ...rules];
}

/** The wording to use: the service type's own, else the general one, else the built-in default. */
export async function templateFor(db: Db, kind: TemplateKind, channel: MsgChannel, division?: string | null): Promise<TemplateText | null> {
  const rows = await db.crmTemplate.findMany({ where: { kind, channel, division: { in: ["", division ?? ""] } } });
  const row = rows.find((r) => r.division === (division ?? "") && r.division !== "") ?? rows.find((r) => r.division === "");
  if (row) return { subject: row.subject, body: row.body };
  return DEFAULT_TEMPLATES[kind][channel] ?? null;
}

/* ---------- what goes in a message ---------- */

const visitSelect = {
  id: true,
  date: true,
  windowStart: true,
  windowEnd: true,
  status: true,
  title: true,
  linkVersion: true,
  customerId: true,
  customer: { select: { firstName: true, email: true, phone: true, smsConsent: true, contactPref: true, emailMarketingOk: true } },
  property: { select: { streetAddress: true, street2: true, city: true } },
  crew: { select: { name: true } },
  job: { select: { number: true, division: true } },
} as const;

type VisitForMessage = {
  id: string;
  date: string | null;
  windowStart: string | null;
  windowEnd: string | null;
  status: string;
  title: string;
  linkVersion: number;
  customerId: string;
  customer: { firstName: string; email: string | null; phone: string | null; smsConsent: string; contactPref: string | null; emailMarketingOk: boolean };
  property: { streetAddress: string; street2: string | null; city: string } | null;
  crew: { name: string } | null;
  job: { number: number; division: string | null };
};

export function visitFields(v: VisitForMessage, extra: Record<string, string> = {}): Record<string, string> {
  const path = linksConfigured() ? visitPath(v.id, v.linkVersion) : null;
  return {
    name: v.customer.firstName,
    service: v.title,
    date: v.date ? dayLong(v.date) : "",
    time_window: windowLabel(v.windowStart, v.windowEnd) || "during the day",
    address: v.property ? oneLineAddress(v.property) : "your property",
    crew: v.crew?.name ?? "our crew",
    business: BUSINESS_NAME,
    phone: siteConfig.phoneDisplay,
    photos_link: path ? `${siteOrigin()}${path}` : "",
    ...extra,
  };
}

/**
 * The ways this client can be reached, honouring how they prefer to hear from us.
 * A number that replied STOP is not a way: they get the email instead, when there is one.
 */
async function channelsFor(db: Db, c: VisitForMessage["customer"], allow: { sms: boolean; email: boolean }, purpose: TextPurpose = "service"): Promise<MsgChannel[]> {
  const sms = allow.sms && !!c.phone?.trim() && canText({ ...c, numberOptedOut: await numberOptedOut(db, c.phone) }, purpose).ok;
  const email = allow.email && !!c.email;
  if (c.contactPref === "sms" && sms) return ["sms"];
  if (c.contactPref === "email" && email) return ["email"];
  return [...(sms ? (["sms"] as const) : []), ...(email ? (["email"] as const) : [])];
}

type VisitMessage = { to: string; subject: string | null; body: string };

/**
 * The exact words one visit message carries: who it goes to, the subject and
 * the body, as they are stored in the outbox and sent. Null when there is no
 * wording for it or nowhere to send it.
 */
async function composeVisitMessage(db: Db, v: VisitForMessage, kind: TemplateKind, channel: MsgChannel, extra?: Record<string, string>): Promise<VisitMessage | null> {
  const t = await templateFor(db, kind, channel, v.job.division);
  if (!t) return null;
  const to = (channel === "sms" ? v.customer.phone : v.customer.email)?.trim();
  if (!to) return null;
  const fields = visitFields(v, extra);
  const body = fillTemplate(t.body, fields);
  return { to, subject: t.subject ? fillTemplate(t.subject, fields).slice(0, 200) : null, body: channel === "sms" ? smsText(body) : body };
}

async function queueVisitMessage(db: Db, v: VisitForMessage, kind: TemplateKind, channel: MsgChannel, key: string, opts: { sendAfter?: Date; extra?: Record<string, string>; by?: string; message?: VisitMessage } = {}): Promise<string | null> {
  const m = opts.message ?? (await composeVisitMessage(db, v, kind, channel, opts.extra));
  if (!m) return null;
  const r = await queueMessage(db, {
    channel,
    to: m.to,
    kind,
    entityType: "CrmVisit",
    entityId: v.id,
    customerId: v.customerId,
    createdByName: opts.by ?? "Automatic",
    subject: m.subject,
    body: m.body,
    dedupeKey: key,
    sendAfter: opts.sendAfter,
  });
  return r.created ? r.id : null;
}

/* ---------- reminders ---------- */

export type ReminderRun = { on: boolean; checked: number; queued: number };

/**
 * Queue the visit reminders that are due. Safe to run as often as you like:
 * the key holds the visit, its date and which reminder it is, so each one is
 * queued once. A visit moved to a new day gets reminders for the new day.
 */
export async function runVisitReminders(db: Db, now: Date = new Date()): Promise<ReminderRun> {
  if (!(await automationOn(db, "visit_reminder"))) return { on: false, checked: 0, queued: 0 };
  const today = torontoDay(now);
  const [rules, timing] = await Promise.all([loadRules(db), reminderTiming(db)]);
  // While Jobs is still on Jobber, the visits brought over from it get no reminder
  // from here: Jobber is still the one telling those clients when to expect the crew.
  const jobberOwnsJobs = (await moduleSource(db, "jobs")) !== "crm";
  const visits = (await db.crmVisit.findMany({
    where: { status: "scheduled", date: { gte: today, lte: addDays(today, 15) }, job: { status: "active" }, ...(jobberOwnsJobs ? { jobberVisitId: null } : {}) },
    select: visitSelect,
    orderBy: { date: "asc" },
    take: 1000,
  })) as VisitForMessage[];
  let queued = 0;
  for (const v of visits) {
    if (!v.date) continue;
    const rule = ruleFor(rules, v.job.division);
    const slot = reminderDue({ date: v.date, windowStart: v.windowStart }, rule, now, today, timing);
    if (!slot) continue;
    const kind: TemplateKind = slot === "first" ? "visit_reminder_first" : "visit_reminder_second";
    for (const channel of await channelsFor(db, v.customer, rule)) {
      const id = await queueVisitMessage(db, v, kind, channel, `visit:${v.id}:${v.date}:reminder:${slot}:${channel}`);
      if (id) queued++;
    }
  }
  return { on: true, checked: visits.length, queued };
}

/* ---------- hooks from the crew app and the schedule ---------- */

async function loadVisit(db: Db, id: string): Promise<VisitForMessage | null> {
  return (await db.crmVisit.findUnique({ where: { id }, select: visitSelect })) as VisitForMessage | null;
}

const quiet = async (run: () => Promise<void>) => {
  try {
    await run();
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("[crm] visit message hook failed", err);
  }
};

/** The crew pressed On my way. Text only, sent straight away (or at 8 a.m. when pressed in quiet hours). */
export async function onVisitOnMyWay(db: Db, visitId: string, senders?: Senders, now: Date = new Date()): Promise<void> {
  await quiet(async () => {
    if (!(await automationOn(db, "on_my_way"))) return;
    const v = await loadVisit(db, visitId);
    if (!v || !(await channelsFor(db, v.customer, { sms: true, email: false })).length) return;
    const id = await queueVisitMessage(db, v, "visit_on_my_way", "sms", `visit:${v.id}:${v.date ?? "none"}:omw`);
    if (id) await deliverDue(db, { onlyIds: [id], senders, now });
  });
}

/** A visit was completed (crew app or office). Sends the completion message and books the review request. */
export async function onVisitCompleted(db: Db, visitId: string, now: Date = new Date(), senders?: Senders): Promise<void> {
  await quiet(async () => {
    const v = await loadVisit(db, visitId);
    if (!v || v.status !== "completed") return;
    const ids: string[] = [];
    if (await automationOn(db, "visit_complete")) {
      for (const channel of await channelsFor(db, v.customer, { sms: true, email: true })) {
        const id = await queueVisitMessage(db, v, "visit_complete", channel, `visit:${v.id}:complete:${channel}`);
        if (id) ids.push(id);
      }
    }
    if (await automationOn(db, "review_request")) {
      const review = await reviewSettings(db);
      const since = new Date(now.getTime() - REVIEW_COOLDOWN_DAYS * 86_400_000);
      const recent = review.url ? await db.crmOutbox.count({ where: { customerId: v.customerId, kind: "visit_review", sendAfter: { gte: since }, status: { not: "skipped" } } }) : 1;
      if (review.url && recent === 0) {
        // One request, by the way they prefer. A review request is a courtesy ask, so the email-marketing opt-out applies.
        // A text one is promotional, so it needs the client's recorded yes to texts.
        const ways = await channelsFor(db, v.customer, { sms: true, email: v.customer.emailMarketingOk }, "marketing");
        const channel = ways[0];
        if (channel) await queueVisitMessage(db, v, "visit_review", channel, `visit:${v.id}:review`, { sendAfter: new Date(now.getTime() + review.delayHours * 3_600_000), extra: { review_link: review.url } });
      }
    }
    if (ids.length) await deliverDue(db, { onlyIds: ids, senders, now });
  });
}

/** A visit moved, was cancelled or reopened: stop anything still waiting for it and forget the client's answer. */
export async function onVisitChanged(db: Db, visitId: string, why: string): Promise<void> {
  await quiet(async () => {
    await cancelQueued(db, "CrmVisit", visitId, why);
    const v = await db.crmVisit.findUnique({ where: { id: visitId }, select: { clientReply: true, customerId: true } });
    if (!v?.clientReply) return;
    await db.crmVisit.update({ where: { id: visitId }, data: { clientReply: null, clientReplyAt: null } });
    if (v.clientReply === "reschedule") await settleRescheduleFlag(db, v.customerId);
  });
}

/** The reschedule request was dealt with: take the flag off the conversation unless another visit still carries one. */
async function settleRescheduleFlag(db: Db, customerId: string): Promise<void> {
  const still = await db.crmVisit.count({ where: { customerId, clientReply: "reschedule", status: "scheduled" } });
  if (!still) await db.crmThread.updateMany({ where: { customerId, flag: "reschedule" }, data: { flag: null } });
}

/** Staff cleared the client's answer by hand (for example after rebooking by phone). */
export async function clearClientReply(db: Db, visitId: string, by: { name: string; kind: "owner" | "office" }): Promise<void> {
  const v = await db.crmVisit.findUnique({ where: { id: visitId }, select: { clientReply: true, customerId: true, job: { select: { number: true } } } });
  if (!v?.clientReply) return;
  await db.crmVisit.update({ where: { id: visitId }, data: { clientReply: null, clientReplyAt: null } });
  if (v.clientReply === "reschedule") await settleRescheduleFlag(db, v.customerId);
  await logCrm(db, by, { entityType: "CrmVisit", entityId: visitId }, "reply_cleared", `Client's reply on the visit for job #${v.job.number} cleared`);
}

/* ---------- booking confirmation (only ever sent when staff press it) ---------- */

/** `opted_out`: the client replied STOP. A booking confirmation is a service text, so no recorded opt-in is needed. */
export type ConfirmChannelState = "ok" | "no_number" | "opted_out" | "no_address" | "not_set_up" | "no_wording";

export type ConfirmChannel = {
  state: ConfirmChannelState;
  /** Why it cannot go, as a sentence for the screen. Null when it can. */
  why: string | null;
  /** Exactly what goes out, and to where. Null when it cannot go. */
  to: string | null;
  subject: string | null;
  body: string | null;
  /** One already went, or is waiting, for this day and time. */
  already: boolean;
  /** Things to know before pressing send, even though it can go. */
  notes: string[];
};

export type ConfirmPreview = {
  /** Why no confirmation can be sent for this visit at all. Null when one can. */
  blocked: string | null;
  /** The day and arrival window being confirmed, in words. */
  when: string;
  /** True when pressing send reaches the client. False in test mode: the client gets nothing. */
  live: boolean;
  /** Why it is not live, in words. Null when it is. */
  modeNote: string | null;
  sms: ConfirmChannel;
  email: ConfirmChannel;
  /** A fingerprint of what is shown. Sending is refused when it no longer matches. */
  stamp: string;
};

export type ConfirmOutcome = {
  /** Went to the client. */
  sent: MsgChannel[];
  /** Test mode: saved here, and a copy to the owner when a test address is set. The client got nothing. */
  test: MsgChannel[];
  /** A text held until 8 a.m. because of quiet hours. */
  held: MsgChannel[];
  /** Why a channel that was asked for did not go, in words for the screen. */
  problems: string[];
};

type Ready = { sms: boolean; email: boolean };
type ConfirmOpts = { now?: Date; ready?: Ready };

const WHY_NOT: Record<Exclude<ConfirmChannelState, "ok" | "not_set_up">, string> = {
  no_number: "There is no mobile number on the client's file.",
  opted_out: TEXT_BLOCKED.opted_out,
  no_address: "There is no email address on the client's file.",
  no_wording: "There is no wording for this message. Add it under Messages.",
};

const confirmKey = (v: VisitForMessage, channel: MsgChannel) => `visit:${v.id}:${v.date}:${v.windowStart ?? ""}-${v.windowEnd ?? ""}:booked:${channel}`;

/** Everything the preview and the send both need, worked out once so they cannot disagree. */
async function inspectConfirmation(db: Db, visitId: string, opts: ConfirmOpts = {}) {
  const row = await db.crmVisit.findUnique({ where: { id: visitId }, select: { ...visitSelect, job: { select: { number: true, division: true, status: true } } } });
  if (!row) return null;
  const v = row as VisitForMessage & { job: { status: string } };
  const now = opts.now ?? new Date();
  const ready = opts.ready ?? { sms: senderReady("sms"), email: senderReady("email") };
  const [mode, source] = await Promise.all([messagingMode(db), moduleSource(db, "jobs")]);
  const live = mode === "live" && source === "crm";
  const modeNote = live
    ? null
    : mode === "live"
      ? "Jobs are still run from Jobber, so messages about visits stay in test: the client will not receive this. It is saved under Messages."
      : "Test mode is on, so the client will not receive this. It is saved under Messages, and a copy goes to the owner's test inbox or phone when one is set.";
  const blocked = v.job.status !== "active"
    ? "This job is closed, so there is nothing to confirm."
    : !v.date
      ? "Give the visit a day first. There is nothing to confirm yet."
      : v.status !== "scheduled"
        ? "This visit is already under way or closed, so there is nothing to confirm."
        : null;

  const earlier: Record<MsgChannel, number> = { sms: 0, email: 0 };
  const channel = async (c: MsgChannel): Promise<ConfirmChannel> => {
    const off = (state: ConfirmChannelState, why: string): ConfirmChannel => ({ state, why, to: null, subject: null, body: null, already: false, notes: [] });
    if (c === "sms") {
      const check = canText({ ...v.customer, numberOptedOut: await numberOptedOut(db, v.customer.phone) }, "service");
      if (!check.ok) return check.reason === "no_number" ? off("no_number", WHY_NOT.no_number) : off("opted_out", check.why);
    }
    if (c === "email" && !v.customer.email) return off("no_address", WHY_NOT.no_address);
    // With no provider a live message could only fail, so it is refused up front and said plainly.
    if (live && !ready[c]) return off("not_set_up", SENDER_MISSING[c]);
    // Nothing can be confirmed for this visit, so there is no message to show.
    if (blocked) return { state: "ok", why: null, to: null, subject: null, body: null, already: false, notes: [] };
    const m = await composeVisitMessage(db, v, "visit_booked", c);
    if (!m) return off("no_wording", WHY_NOT.no_wording);
    const rows = await db.crmOutbox.findMany({ where: { dedupeKey: { startsWith: confirmKey(v, c) } }, select: { status: true } });
    earlier[c] = rows.length;
    const notes: string[] = [];
    if (!ready[c]) notes.push(`${SENDER_MISSING[c]} In test mode the message is only saved under Messages.`);
    if (c === "sms" && inQuietHours(now)) notes.push("No texts go out between 8 p.m. and 8 a.m. Pressed now, this one is held and goes at 8 a.m.");
    return { state: "ok", why: null, ...m, already: rows.some((e) => ["sent", "test", "queued", "sending"].includes(e.status)), notes };
  };
  const sms = await channel("sms");
  const email = await channel("email");
  const stamp = createHash("sha256")
    .update(JSON.stringify([v.id, v.date, v.windowStart, v.windowEnd, v.status, live, sms.state, sms.to, sms.body, email.state, email.to, email.subject, email.body]))
    .digest("hex")
    .slice(0, 32);
  const window = windowLabel(v.windowStart, v.windowEnd);
  const preview: ConfirmPreview = { blocked, when: v.date ? `${dayLong(v.date)}${window ? `, ${window}` : ""}` : "", live, modeNote, sms, email, stamp };
  return { v, preview, earlier };
}

/**
 * What the Booking confirmation box shows before anyone presses send: the
 * exact text and email, where each goes, and anything that stops a channel.
 * Reading it sends nothing and writes nothing.
 */
export async function confirmationPreview(db: Db, visitId: string, opts: ConfirmOpts = {}): Promise<ConfirmPreview | null> {
  return (await inspectConfirmation(db, visitId, opts))?.preview ?? null;
}

/**
 * Tell the client their visit is booked, by text, by email or by both.
 * Nothing here is automatic: it runs only when someone presses the button
 * on a job or a visit, after the page showed them the exact message. `stamp`
 * is the fingerprint of what they were shown; if the visit, the client's
 * details, the wording or test mode changed since, nothing is sent and they
 * are asked to read it again.
 *
 * It still goes through the outbox, so test mode, the STOP rule and quiet hours
 * apply exactly as they do everywhere else. A channel with no provider is
 * refused with the reason instead of being queued to fail.
 *
 * One confirmation per visit day, time and channel. Moving the visit allows a
 * new one; `again` resends the same one on purpose.
 */
export async function sendVisitConfirmation(
  db: Db,
  visitId: string,
  want: { sms: boolean; email: boolean; stamp: string },
  by: { name: string; kind: "owner" | "office" },
  opts: ConfirmOpts & { again?: boolean; senders?: Senders } = {}
): Promise<ConfirmOutcome> {
  if (!want.sms && !want.email) throw new Error("Tick Text, Email or both.");
  const now = opts.now ?? new Date();
  const found = await inspectConfirmation(db, visitId, { now, ready: opts.ready });
  if (!found) throw new Error("Visit not found");
  const { v, preview, earlier } = found;
  if (preview.blocked) throw new Error(preview.blocked);
  if (!want.stamp || want.stamp !== preview.stamp) {
    throw new Error("Nothing was sent. The visit, the client's details or the wording changed after this page was opened. Reload the page, read the message again, then press send.");
  }
  const out: ConfirmOutcome = { sent: [], test: [], held: [], problems: [] };
  const word = (c: MsgChannel) => (c === "sms" ? "Text" : "Email");
  const ids: { id: string; channel: MsgChannel }[] = [];

  for (const channel of ["sms", "email"] as const) {
    if (!want[channel]) continue;
    const p = preview[channel];
    if (p.state !== "ok" || !p.to || p.body == null) { out.problems.push(`No ${word(channel).toLowerCase()} sent. ${p.why ?? ""}`.trim()); continue; }
    if (p.already && !opts.again) { out.problems.push(`${word(channel)} already sent for this day and time. Tick "Send it again" to resend.`); continue; }
    const base = confirmKey(v, channel);
    // Due at `now`, the same moment the delivery below uses, so it goes on this press and is not left waiting for the next run.
    const id = await queueVisitMessage(db, v, "visit_booked", channel, earlier[channel] ? `${base}:${earlier[channel] + 1}` : base, { by: by.name, sendAfter: now, message: { to: p.to, subject: p.subject, body: p.body } });
    if (id) ids.push({ id, channel });
    else out.problems.push(`${word(channel)} could not be queued. Try again.`);
  }

  if (ids.length) {
    await deliverDue(db, { onlyIds: ids.map((i) => i.id), senders: opts.senders, now });
    const rows = await db.crmOutbox.findMany({ where: { id: { in: ids.map((i) => i.id) } }, select: { id: true, status: true, detail: true } });
    for (const { id, channel } of ids) {
      const row = rows.find((r) => r.id === id);
      if (row?.status === "sent") out.sent.push(channel);
      else if (row?.status === "test") out.test.push(channel);
      else if (row?.status === "queued" && channel === "sms") out.held.push(channel);
      else if (row?.status === "failed" || row?.status === "skipped") out.problems.push(`${word(channel)} not sent: ${row.detail ?? "the provider refused it."}`);
      else out.problems.push(`${word(channel)} is still on its way out. Look under Messages in a minute before sending it again.`);
    }
  }

  const went = [...out.sent, ...out.test, ...out.held];
  if (went.length && v.date) {
    await db.crmVisit.update({ where: { id: v.id }, data: { confirmSentAt: now, confirmSentVia: went.join("+") } });
    const how = went.map((c) => (c === "sms" ? "text" : "email")).join(" and ");
    await logCrm(db, by, { entityType: "CrmVisit", entityId: v.id }, "confirmation_sent", `Booking confirmation for ${dayLong(v.date)} (job #${v.job.number}) sent by ${how}${out.test.length ? " in test mode" : ""}`);
  }
  return out;
}
