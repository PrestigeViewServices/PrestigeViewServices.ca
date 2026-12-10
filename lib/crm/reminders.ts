import type { PrismaClient } from "@prisma/client";
import { siteConfig } from "@/lib/site";
import { logCrm } from "./activity";
import { oneLineAddress } from "./format";
import { linksConfigured, siteOrigin, visitPath } from "./links";
import { BUSINESS_NAME, cancelQueued, deliverDue, fillTemplate, queueMessage, type Senders } from "./messaging";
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

/**
 * Automatic messages about visits: reminders, on my way, job complete and
 * review requests.
 *
 * Every automation is OFF until an owner switches it on. Everything goes
 * through the outbox, so test mode, consent, quiet hours and the
 * never-send-twice key all apply here without being repeated.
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

/** The ways this client can be reached, honouring how they prefer to hear from us. */
function channelsFor(c: VisitForMessage["customer"], allow: { sms: boolean; email: boolean }): MsgChannel[] {
  const sms = allow.sms && !!c.phone && c.smsConsent === "granted";
  const email = allow.email && !!c.email;
  if (c.contactPref === "sms" && sms) return ["sms"];
  if (c.contactPref === "email" && email) return ["email"];
  return [...(sms ? (["sms"] as const) : []), ...(email ? (["email"] as const) : [])];
}

async function queueVisitMessage(db: Db, v: VisitForMessage, kind: TemplateKind, channel: MsgChannel, key: string, opts: { sendAfter?: Date; extra?: Record<string, string>; by?: string } = {}): Promise<string | null> {
  const t = await templateFor(db, kind, channel, v.job.division);
  if (!t) return null;
  const to = channel === "sms" ? v.customer.phone : v.customer.email;
  if (!to) return null;
  const fields = visitFields(v, opts.extra);
  const r = await queueMessage(db, {
    channel,
    to,
    kind,
    entityType: "CrmVisit",
    entityId: v.id,
    customerId: v.customerId,
    createdByName: opts.by ?? "Automatic",
    subject: t.subject ? fillTemplate(t.subject, fields) : null,
    body: fillTemplate(t.body, fields),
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
    for (const channel of channelsFor(v.customer, rule)) {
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

/** The crew pressed On my way. Text only, sent straight away. */
export async function onVisitOnMyWay(db: Db, visitId: string, senders?: Senders): Promise<void> {
  await quiet(async () => {
    if (!(await automationOn(db, "on_my_way"))) return;
    const v = await loadVisit(db, visitId);
    if (!v || !channelsFor(v.customer, { sms: true, email: false }).length) return;
    const id = await queueVisitMessage(db, v, "visit_on_my_way", "sms", `visit:${v.id}:${v.date ?? "none"}:omw`);
    if (id) await deliverDue(db, { onlyIds: [id], senders });
  });
}

/** A visit was completed (crew app or office). Sends the completion message and books the review request. */
export async function onVisitCompleted(db: Db, visitId: string, now: Date = new Date(), senders?: Senders): Promise<void> {
  await quiet(async () => {
    const v = await loadVisit(db, visitId);
    if (!v || v.status !== "completed") return;
    const ids: string[] = [];
    if (await automationOn(db, "visit_complete")) {
      for (const channel of channelsFor(v.customer, { sms: true, email: true })) {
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
        const ways = channelsFor(v.customer, { sms: true, email: v.customer.emailMarketingOk });
        const channel = ways[0];
        if (channel) await queueVisitMessage(db, v, "visit_review", channel, `visit:${v.id}:review`, { sendAfter: new Date(now.getTime() + review.delayHours * 3_600_000), extra: { review_link: review.url } });
      }
    }
    if (ids.length) await deliverDue(db, { onlyIds: ids, senders });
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
