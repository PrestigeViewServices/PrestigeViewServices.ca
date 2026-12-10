import { z } from "zod";
import { torontoLocalToDate } from "./format";
import { addDays, DIVISION_LABEL, DIVISIONS } from "./schedule-shared";

/**
 * Reminders, templates and inbox: the PURE parts. Safe in client components
 * and tests. Nothing in here reads the database or sends anything.
 */

/* ---------- automations ---------- */

/**
 * Each automation is OFF until an owner switches it on in CRM, Messages.
 * Even when on, messaging test mode and the module switches still decide
 * whether a client or only the owner receives it.
 */
export const AUTOMATIONS = ["visit_reminder", "on_my_way", "visit_complete", "review_request", "invoice_reminder", "payment_receipt"] as const;
export type Automation = (typeof AUTOMATIONS)[number];

export const AUTOMATION_LABEL: Record<Automation, string> = {
  visit_reminder: "Visit reminders",
  on_my_way: "On-my-way text",
  visit_complete: "Job complete message",
  review_request: "Review request",
  invoice_reminder: "Overdue invoice reminders",
  payment_receipt: "Payment receipts",
};

export const AUTOMATION_HELP: Record<Automation, string> = {
  visit_reminder: "Reminds the client before a visit, on the schedule set below. They can reply C to confirm or R to ask for a new time.",
  on_my_way: "Texts the client when the crew presses On my way in the crew app.",
  visit_complete: "Tells the client the visit is done, with a private link to the crew's photos.",
  review_request: "Asks for a review a set time after a completed visit. At most one request per client every 90 days.",
  invoice_reminder: "Reminds the client when an invoice is past due, on the days set in Billing settings. Sending the invoice itself is always something you press.",
  payment_receipt: "Sends the client a receipt when a payment is recorded here or a card payment goes through.",
};

export const automationKey = (a: Automation) => `auto.${a}`;

/* ---------- templates ---------- */

export const TEMPLATE_KINDS = [
  "visit_booked",
  "visit_reminder_first",
  "visit_reminder_second",
  "visit_confirmed",
  "visit_reschedule_ack",
  "visit_on_my_way",
  "visit_complete",
  "visit_review",
  "invoice_sent",
  "invoice_overdue",
  "payment_receipt",
] as const;
export type TemplateKind = (typeof TEMPLATE_KINDS)[number];
export type MsgChannel = "sms" | "email";

export const TEMPLATE_LABEL: Record<TemplateKind, string> = {
  visit_booked: "Booking confirmation",
  visit_reminder_first: "First visit reminder",
  visit_reminder_second: "Second visit reminder",
  visit_confirmed: "Reply after the client confirms (C)",
  visit_reschedule_ack: "Reply after the client asks to reschedule (R)",
  visit_on_my_way: "On my way",
  visit_complete: "Job complete",
  visit_review: "Review request",
  invoice_sent: "Invoice sent",
  invoice_overdue: "Invoice overdue",
  payment_receipt: "Payment receipt",
};

/** Which automation switch a template belongs to. Null: no switch, it only ever goes when staff press send. */
export const TEMPLATE_AUTOMATION: Record<TemplateKind, Automation | null> = {
  visit_booked: null,
  visit_reminder_first: "visit_reminder",
  visit_reminder_second: "visit_reminder",
  visit_confirmed: "visit_reminder",
  visit_reschedule_ack: "visit_reminder",
  visit_on_my_way: "on_my_way",
  visit_complete: "visit_complete",
  visit_review: "review_request",
  invoice_sent: "invoice_reminder",
  invoice_overdue: "invoice_reminder",
  payment_receipt: "payment_receipt",
};

/** Templates that only make sense as a text. */
export const SMS_ONLY: TemplateKind[] = ["visit_confirmed", "visit_reschedule_ack", "visit_on_my_way"];

export const MERGE_FIELDS: { key: string; label: string; sample: string }[] = [
  { key: "name", label: "Client's first name", sample: "Avery" },
  { key: "service", label: "Service", sample: "Weekly lawn mowing" },
  { key: "date", label: "Visit date", sample: "Thursday, June 4" },
  { key: "time_window", label: "Arrival window", sample: "8 a.m. to 12 p.m." },
  { key: "address", label: "Property address", sample: "101 Example Maple St, Petawawa" },
  { key: "crew", label: "Crew name", sample: "North crew" },
  { key: "business", label: "Business name", sample: "Prestige View Services" },
  { key: "phone", label: "Office phone", sample: "613-555-0100" },
  { key: "photos_link", label: "Private link to the visit photos", sample: "https://example.com/v/abc" },
  { key: "review_link", label: "Your review link", sample: "https://example.com/review" },
  { key: "invoice_number", label: "Invoice number", sample: "1042" },
  { key: "amount_due", label: "Amount due", sample: "$248.60" },
  { key: "due_date", label: "Due date", sample: "June 18" },
  { key: "pay_link", label: "Private link to pay the invoice", sample: "https://example.com/pay/abc" },
  { key: "amount_paid", label: "Amount paid", sample: "$100.00" },
  { key: "balance", label: "Balance left", sample: "$148.60" },
];

export const SAMPLE_FIELDS: Record<string, string> = Object.fromEntries(MERGE_FIELDS.map((f) => [f.key, f.sample]));

export type TemplateText = { subject: string | null; body: string };

export const DEFAULT_TEMPLATES: Record<TemplateKind, Partial<Record<MsgChannel, TemplateText>>> = {
  visit_booked: {
    sms: { subject: null, body: "Hi {{name}}, your {{service}} with {{business}} is booked for {{date}}, arriving {{time_window}}. Reply C to confirm or R to ask for a new time." },
    email: {
      subject: "Booked: {{service}} on {{date}}",
      body: "Hi {{name}},\n\nYour {{service}} at {{address}} is booked for {{date}}, arriving {{time_window}}.\n\nIf that day does not work, reply to this email or call {{phone}} and we will find a new time.\n\nThank you,\n{{business}}",
    },
  },
  visit_reminder_first: {
    sms: { subject: null, body: "Hi {{name}}, a reminder that your {{service}} is booked for {{date}}, arriving {{time_window}}. Reply C to confirm or R to ask for a new time." },
    email: {
      subject: "Reminder: {{service}} on {{date}}",
      body: "Hi {{name}},\n\nThis is a reminder that your {{service}} at {{address}} is booked for {{date}}, arriving {{time_window}}.\n\nIf that day no longer works, reply to this email or call {{phone}} and we will find a new time.\n\nThank you,\n{{business}}",
    },
  },
  visit_reminder_second: {
    sms: { subject: null, body: "Hi {{name}}, we will see you {{date}} for your {{service}}, arriving {{time_window}}. Reply C to confirm or R to ask for a new time." },
    email: {
      subject: "See you {{date}}: {{service}}",
      body: "Hi {{name}},\n\nWe will be at {{address}} on {{date}}, arriving {{time_window}}, for your {{service}}.\n\nPlease unlock any gates and bring pets inside. If you need a new time, reply to this email or call {{phone}}.\n\nThank you,\n{{business}}",
    },
  },
  visit_confirmed: { sms: { subject: null, body: "Thanks {{name}}, you are confirmed for {{date}}, arriving {{time_window}}." } },
  visit_reschedule_ack: { sms: { subject: null, body: "Thanks {{name}}. We got your request for a new time and will be in touch shortly." } },
  visit_on_my_way: { sms: { subject: null, body: "Hi {{name}}, {{crew}} is on the way to {{address}} for your {{service}}." } },
  visit_complete: {
    sms: { subject: null, body: "Hi {{name}}, your {{service}} at {{address}} is done. Photos: {{photos_link}}" },
    email: {
      subject: "Your {{service}} is done",
      body: "Hi {{name}},\n\nYour {{service}} at {{address}} is finished. You can see the crew's photos here:\n{{photos_link}}\n\nIf anything is not right, reply to this email or call {{phone}} and we will fix it.\n\nThank you,\n{{business}}",
    },
  },
  visit_review: {
    sms: { subject: null, body: "Hi {{name}}, thanks for choosing us for your {{service}}. If you were happy with the work, a quick review helps a local business a lot: {{review_link}}" },
    email: {
      subject: "How did we do?",
      body: "Hi {{name}},\n\nThank you for having us out for your {{service}}. If you were happy with the work, a short review helps a local business a great deal:\n{{review_link}}\n\nIf something was not right, reply to this email first and we will make it right.\n\nThank you,\n{{business}}",
    },
  },
  invoice_sent: {
    sms: { subject: null, body: "Hi {{name}}, invoice #{{invoice_number}} for {{amount_due}} is ready. View and pay: {{pay_link}}" },
    email: {
      subject: "Invoice #{{invoice_number}} from {{business}}",
      body: "Hi {{name}},\n\nInvoice #{{invoice_number}} for {{amount_due}} is ready, due {{due_date}}. You can view and pay it here:\n{{pay_link}}\n\nThank you,\n{{business}}",
    },
  },
  invoice_overdue: {
    sms: { subject: null, body: "Hi {{name}}, a friendly reminder that invoice #{{invoice_number}} for {{amount_due}} was due {{due_date}}. View and pay: {{pay_link}}" },
    email: {
      subject: "Reminder: invoice #{{invoice_number}} is past due",
      body: "Hi {{name}},\n\nA friendly reminder that invoice #{{invoice_number}} for {{amount_due}} was due {{due_date}}. You can view and pay it here:\n{{pay_link}}\n\nIf you have already paid, thank you, and please ignore this note.\n\n{{business}}",
    },
  },
  payment_receipt: {
    sms: { subject: null, body: "Thanks {{name}}, we received {{amount_paid}} for invoice #{{invoice_number}}. Balance left: {{balance}}." },
    email: {
      subject: "Receipt for your payment of {{amount_paid}}",
      body: "Hi {{name}},\n\nThank you. We received your payment of {{amount_paid}} for invoice #{{invoice_number}}.\n\nBalance left on this invoice: {{balance}}.\n\nYou can see the invoice here:\n{{pay_link}}\n\n{{business}}",
    },
  },
};

export const isTemplateKind = (v: unknown): v is TemplateKind => typeof v === "string" && (TEMPLATE_KINDS as readonly string[]).includes(v);

const OTHER_KIND: Record<string, string> = { quote_sent: "Quote", quote_followup: "Quote follow-up", inbox_reply: "Reply from the inbox" };
/** A plain name for any kind of message in the outbox. */
export const messageKindLabel = (kind: string): string => (isTemplateKind(kind) ? TEMPLATE_LABEL[kind] : (OTHER_KIND[kind] ?? "Message"));

/** Merge fields used in a template that we do not know. Shown as a warning in the editor. */
export function unknownFields(text: string): string[] {
  const known = new Set(MERGE_FIELDS.map((f) => f.key));
  const out = new Set<string>();
  for (const m of text.matchAll(/\{\{\s*([a-zA-Z_]+)\s*\}\}/g)) if (!known.has(m[1])) out.add(m[1]);
  return [...out];
}

export const templateInputSchema = z.object({
  kind: z.enum(TEMPLATE_KINDS),
  channel: z.enum(["sms", "email"]),
  division: z.enum(["", ...DIVISIONS]).default(""),
  subject: z.string().trim().max(200).optional().default(""),
  body: z.string().trim().min(1, "Write the message").max(4000, "Keep it under 4,000 characters"),
});

/** A text is billed in 160-character parts (70 if it has accents or emoji). */
export function smsParts(text: string): number {
  // eslint-disable-next-line no-control-regex
  const plain = /^[\x00-\x7F]*$/.test(text);
  const single = plain ? 160 : 70;
  const multi = plain ? 153 : 67;
  return text.length <= single ? 1 : Math.ceil(text.length / multi);
}

/* ---------- reminder rules ---------- */

export type ReminderRule = { division: string; firstHours: number | null; secondHours: number | null; sms: boolean; email: boolean };

export const DEFAULT_RULE: ReminderRule = { division: "", firstHours: 48, secondHours: 24, sms: true, email: true };

export const ruleInputSchema = z.object({
  division: z.enum(["", ...DIVISIONS]).default(""),
  firstHours: z.number().int().min(1, "At least 1 hour").max(336, "At most 14 days").nullable(),
  secondHours: z.number().int().min(1, "At least 1 hour").max(336, "At most 14 days").nullable(),
  sms: z.boolean(),
  email: z.boolean(),
});

/** The rule for a service type: its own row, else the default row, else the built-in default. */
export function ruleFor(rules: ReminderRule[], division: string | null | undefined): ReminderRule {
  return rules.find((r) => r.division === (division ?? "")) ?? rules.find((r) => r.division === "") ?? DEFAULT_RULE;
}

export const ruleLabel = (division: string) => (division ? DIVISION_LABEL[division as keyof typeof DIVISION_LABEL] ?? division : "Every service type");

/** When the crew is expected: the start of the arrival window, or 8 a.m. when none is set. */
export function visitStart(date: string, windowStart: string | null | undefined): Date {
  const t = windowStart && /^\d{2}:\d{2}$/.test(windowStart) ? windowStart : "08:00";
  return torontoLocalToDate(`${date}T${t}`) ?? new Date(`${date}T13:00:00Z`);
}

export type ReminderSlot = "first" | "second";

/**
 * Which reminder, if any, should go out for a visit right now.
 *
 * `today` is the business date at `now`. Two ways of timing:
 *   - "daily" (the runner fires once a day, in the morning): hours are read
 *     as whole days. 48 hours means the run two days before the visit, 24
 *     hours the run the day before. A reminder of under 12 hours goes the
 *     morning of the visit, if the visit has not started.
 *   - "exact" (the runner fires every hour or more often): a reminder is due
 *     from `hours` before the start of the arrival window.
 *
 * Only one reminder is ever due at a time: once the second is due the first
 * is not sent, so a visit booked late never gets two reminders in a row.
 * Nothing is due once the visit has started.
 */
export function reminderDue(
  v: { date: string; windowStart?: string | null },
  rule: { firstHours: number | null; secondHours: number | null },
  now: Date,
  today: string,
  timing: "daily" | "exact"
): ReminderSlot | null {
  const start = visitStart(v.date, v.windowStart);
  if (now.getTime() >= start.getTime()) return null;
  const due = (hours: number | null): boolean => {
    if (!hours) return false;
    if (timing === "exact") return now.getTime() >= start.getTime() - hours * 3_600_000;
    const daysBefore = hours < 12 ? 0 : Math.max(1, Math.round(hours / 24));
    return today >= addDays(v.date, -daysBefore);
  };
  // The later reminder (fewer hours) wins when both are due.
  const slots: { slot: ReminderSlot; hours: number | null }[] = [
    { slot: "first", hours: rule.firstHours },
    { slot: "second", hours: rule.secondHours },
  ];
  const dueNow = slots.filter((s) => due(s.hours)).sort((a, b) => (a.hours ?? 0) - (b.hours ?? 0));
  return dueNow[0]?.slot ?? null;
}

/* ---------- incoming texts ---------- */

export type InboundIntent = "stop" | "start" | "confirm" | "reschedule" | "help" | "message";

const STOP_WORDS = ["stop", "stopall", "unsubscribe", "cancel", "end", "quit", "arret", "arrêt"];
const START_WORDS = ["start", "unstop"];
const CONFIRM_WORDS = ["c", "confirm", "confirmed", "yes", "y", "ok", "okay"];
const RESCHEDULE_WORDS = ["r", "reschedule", "rebook", "change"];

/**
 * What a client's text means. Only a message that is just the keyword counts
 * (so "can you stop by Tuesday" is a normal message, not an opt-out).
 */
export function classifyInbound(body: string): InboundIntent {
  const t = body.trim().toLowerCase().replace(/[.!?,\s]+$/g, "").replace(/^[\s"']+/, "");
  if (STOP_WORDS.includes(t)) return "stop";
  if (START_WORDS.includes(t)) return "start";
  if (t === "help" || t === "info") return "help";
  if (CONFIRM_WORDS.includes(t)) return "confirm";
  if (RESCHEDULE_WORDS.includes(t)) return "reschedule";
  return "message";
}

/* ---------- inbox ---------- */

export const INBOX_TABS = ["open", "unread", "mine", "reschedule", "closed"] as const;
export type InboxTab = (typeof INBOX_TABS)[number];
export const INBOX_TAB_LABEL: Record<InboxTab, string> = { open: "Open", unread: "Unread", mine: "Mine", reschedule: "Reschedule requests", closed: "Closed" };

export const replyInputSchema = z.object({
  threadId: z.string().min(1),
  channel: z.enum(["sms", "email", "note"]),
  subject: z.string().trim().max(200).optional().default(""),
  body: z.string().trim().min(1, "Write a message first").max(4000, "Keep it under 4,000 characters"),
});

export const preview = (text: string, n = 120) => {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
};

export const REVIEW_COOLDOWN_DAYS = 90;
