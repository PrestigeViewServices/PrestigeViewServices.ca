/**
 * Who may get a text, in one place. PURE: safe in client components and tests.
 *
 * Two kinds of text:
 *   - SERVICE: about work the client already asked for (a booking, a visit
 *     reminder, on my way, job done, a quote they asked for, an invoice, a
 *     receipt, a payment reminder, or a staff reply to a client who wrote to
 *     us). These go to any client with a mobile number unless they replied
 *     STOP. Every text already starts with the business name and ends with
 *     "Reply STOP to opt out." (see `smsText` in messaging.ts).
 *   - MARKETING: promotional asks (review requests, quote follow-ups, any
 *     campaign). These need the client's recorded "yes" (consent "granted").
 *
 * A kind not listed below counts as marketing, so a new kind of message never
 * goes to a client without consent until someone decides it is a service text.
 *
 * This follows our reading of Canada's anti-spam law (CASL): messages that
 * confirm or update a transaction the client already agreed to need no
 * consent but must name the sender and offer an opt-out. It is an estimate,
 * not legal advice; the owner should confirm it with a lawyer.
 */

export type TextPurpose = "service" | "marketing";

/** Outbox kinds that are service texts. Everything else is marketing. */
export const SERVICE_TEXT_KINDS = [
  "visit_booked",
  "visit_reminder_first",
  "visit_reminder_second",
  "visit_confirmed",
  "visit_reschedule_ack",
  "visit_on_my_way",
  "visit_complete",
  "quote_sent",
  "invoice_sent",
  "invoice_overdue",
  "payment_receipt",
  "inbox_reply",
] as const;

/** Listed for clarity; any kind not in SERVICE_TEXT_KINDS is treated the same way. */
export const MARKETING_TEXT_KINDS = ["visit_review", "quote_followup"] as const;

export function textPurpose(kind: string): TextPurpose {
  return (SERVICE_TEXT_KINDS as readonly string[]).includes(kind) ? "service" : "marketing";
}

export type TextBlock = "no_number" | "opted_out" | "no_consent";

export type TextCheck =
  | { ok: true; basis: "consent" | "service"; note: string }
  | { ok: false; reason: TextBlock; why: string };

export const TEXT_BLOCKED: Record<TextBlock, string> = {
  no_number: "There is no mobile number on the client's file.",
  opted_out: "This client replied STOP, so texts cannot be sent. Email or call instead.",
  no_consent: "This is a promotional text, and this client has not agreed to promotional texts. Record their consent on the client page first.",
};

/** What the outbox row records as the reason a text was allowed. */
export const TEXT_BASIS: Record<"consent" | "service", string> = {
  consent: "Client agreed to texts.",
  service: "Service text, no opt-in on file.",
};

/** Why a text is refused when the NUMBER replied STOP (it may not be on any client's file). */
export const NUMBER_OPTED_OUT = "This phone number replied STOP, so texts cannot be sent to it. Email or call instead.";

/**
 * May this client be texted for this purpose?
 * Service: needs a number and no STOP. Marketing: needs a number and a recorded yes.
 * `numberOptedOut`: the number itself replied STOP (see opt-out.ts). That
 * always refuses, whatever the client's own setting says.
 */
export function canText(
  c: { phone?: string | null; smsConsent?: string | null; numberOptedOut?: boolean } | null | undefined,
  purpose: TextPurpose
): TextCheck {
  if (!c?.phone?.trim()) return { ok: false, reason: "no_number", why: TEXT_BLOCKED.no_number };
  if (c.numberOptedOut) return { ok: false, reason: "opted_out", why: NUMBER_OPTED_OUT };
  if (c.smsConsent === "revoked") return { ok: false, reason: "opted_out", why: TEXT_BLOCKED.opted_out };
  if (c.smsConsent === "granted") return { ok: true, basis: "consent", note: TEXT_BASIS.consent };
  if (purpose === "service") return { ok: true, basis: "service", note: TEXT_BASIS.service };
  return { ok: false, reason: "no_consent", why: TEXT_BLOCKED.no_consent };
}
