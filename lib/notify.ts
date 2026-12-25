import { siteConfig } from "@/lib/site";

/**
 * Owner notifications: one call fans out to the owner's email AND phone
 * whenever the website captures something (lead, application, support
 * ticket, winter reservation).
 *
 * Channels:
 *  - Email: Resend HTTP API (never throws, self-disables without a key).
 *    Self-disables when RESEND_API_KEY is unset.
 *  - SMS, first configured provider wins:
 *      1. Twilio  (TWILIO_ACCOUNT_SID + TWILIO_AUTH_TOKEN + TWILIO_FROM_NUMBER)
 *      2. Carrier email-to-text gateway via Resend (OWNER_SMS_GATEWAY, e.g.
 *         "6135550100@msg.telus.com" for Telus / "@txt.bell.ca" for Bell /
 *         "@pcs.rogers.com" for Rogers)
 *    Silently reports "not configured" otherwise, never blocks intake.
 *
 * Env (all optional):
 *  - OWNER_NOTIFY_EMAIL  (no default: when unset, the owner email is skipped; accepts a
 *                         comma-separated list to copy several inboxes)
 *  - OWNER_NOTIFY_PHONE  (E.164 for Twilio, e.g. +16135550100; no default:
 *                         when unset, the owner text by Twilio is skipped)
 *  - OWNER_SMS_GATEWAY   (carrier gateway address, enables SMS without Twilio)
 *
 * ⚠️ Email is OFF until RESEND_API_KEY is set. Without it every call here is
 * a no-op that only logs — see notificationsConfigured() below, which the
 * admin Command Center surfaces so this can never fail silently again.
 */

/** Owner inboxes. Comma-separated env value lets several addresses subscribe. */
function ownerEmails(): string[] {
  const raw =
    process.env.OWNER_NOTIFY_EMAIL || "";
  return raw
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean);
}

/** The owner's mobile for alerts by Twilio. Read only from the environment; there is no built-in default. */
function ownerPhone(): string | null {
  return process.env.OWNER_NOTIFY_PHONE?.trim() || null;
}

/**
 * Which notification channels are actually live. The admin dashboard renders
 * this so a missing API key is visible instead of silently swallowing every
 * intake alert.
 */
export function notificationsConfigured(): {
  email: boolean;
  sms: boolean;
  recipients: string[];
  /** True while LEAD_FROM_EMAIL is unset, so we fall back to Resend's
   * shared onboarding@resend.dev sender. That sandbox address only
   * delivers to the Resend account owner's own address — every other
   * recipient is rejected. A valid API key is NOT enough on its own. */
  usingDefaultSender: boolean;
} {
  return {
    email: Boolean(process.env.RESEND_API_KEY) && ownerEmails().length > 0,
    usingDefaultSender: !process.env.LEAD_FROM_EMAIL,
    sms: Boolean(
      (process.env.TWILIO_ACCOUNT_SID &&
        process.env.TWILIO_AUTH_TOKEN &&
        process.env.TWILIO_FROM_NUMBER &&
        ownerPhone()) ||
        (process.env.OWNER_SMS_GATEWAY && process.env.RESEND_API_KEY)
    ),
    recipients: ownerEmails(),
  };
}

export type OwnerNotification = {
  kind:
    | "lead"
    | "application"
    | "support"
    | "winter"
    | "member"
    | "giveaway"
    | "other";
  subject: string;
  /** Full body for the email. */
  text: string;
  /** Short body for the text message; falls back to subject. */
  sms?: string;
  replyTo?: string;
};

type ChannelResult = { sent: boolean; reason?: string };

async function sendOwnerEmail(n: OwnerNotification): Promise<ChannelResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { sent: false, reason: "RESEND_API_KEY not set" };
  if (ownerEmails().length === 0) {
    console.warn("[notify] OWNER_NOTIFY_EMAIL is not set; owner email skipped");
    return { sent: false, reason: "OWNER_NOTIFY_EMAIL not set" };
  }

  const from =
    process.env.LEAD_FROM_EMAIL || "PVS Website <onboarding@resend.dev>";
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: ownerEmails(),
        reply_to: n.replyTo ?? siteConfig.email,
        subject: n.subject,
        text: n.text,
      }),
    });
    if (!res.ok) {
      return { sent: false, reason: `Resend ${res.status}: ${await res.text()}` };
    }
    return { sent: true };
  } catch (err) {
    return { sent: false, reason: `Resend error: ${String(err)}` };
  }
}

async function sendOwnerSms(n: OwnerNotification): Promise<ChannelResult> {
  const body = (n.sms ?? n.subject).slice(0, 320);

  // Preferred: Twilio.
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const fromNumber = process.env.TWILIO_FROM_NUMBER;
  const ownerTo = ownerPhone();
  if (sid && token && fromNumber && !ownerTo) {
    // No number to text: skip it, say so in the logs (never a number), and try the gateway below.
    // eslint-disable-next-line no-console
    console.warn("[notify] Owner text by Twilio skipped: OWNER_NOTIFY_PHONE is not set.");
  }
  if (sid && token && fromNumber && ownerTo) {
    try {
      const res = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`,
        {
          method: "POST",
          headers: {
            Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: new URLSearchParams({
            To: ownerTo,
            From: fromNumber,
            Body: body,
          }).toString(),
        }
      );
      if (!res.ok) {
        return { sent: false, reason: `Twilio ${res.status}: ${await res.text()}` };
      }
      return { sent: true };
    } catch (err) {
      return { sent: false, reason: `Twilio error: ${String(err)}` };
    }
  }

  // Fallback: carrier email-to-text gateway through Resend.
  const gateway = process.env.OWNER_SMS_GATEWAY;
  const apiKey = process.env.RESEND_API_KEY;
  if (gateway && apiKey) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from:
            process.env.LEAD_FROM_EMAIL ||
            "PVS Website <onboarding@resend.dev>",
          to: [gateway],
          subject: "",
          text: body,
        }),
      });
      if (!res.ok) {
        return { sent: false, reason: `Gateway ${res.status}: ${await res.text()}` };
      }
      return { sent: true };
    } catch (err) {
      return { sent: false, reason: `Gateway error: ${String(err)}` };
    }
  }

  return {
    sent: false,
    reason:
      sid && token && fromNumber && !ownerTo
        ? "OWNER_NOTIFY_PHONE not set, so no owner text was sent"
        : "No SMS provider configured (set TWILIO_* or OWNER_SMS_GATEWAY)",
  };
}

/**
 * Fire-and-log both channels. Never throws, callers should never let a
 * notification failure block form intake.
 */
export async function notifyOwner(
  n: OwnerNotification
): Promise<{ email: ChannelResult; sms: ChannelResult }> {
  // Every owner alert also lands in the in-app feed (/admin/notifications),
  // which works even while the email/SMS providers are unconfigured. It is
  // written alongside the channels, never ahead of them: the feed lives in
  // the database, and an alert about the database being down must not wait
  // for that same database to time out before the email and text go.
  const feed = (async () => {
    try {
      const { recordNotification } = await import("./admin-notifications");
      const kind = n.kind === "other" ? "system" : n.kind;
      await recordNotification({ kind, title: n.subject, body: n.text });
    } catch {
      // The feed must never block the channels (or the intake behind them).
    }
  })();

  const [email, sms] = await Promise.all([sendOwnerEmail(n), sendOwnerSms(n)]);
  await feed;
  // eslint-disable-next-line no-console
  console.log("[PVS notify]", {
    kind: n.kind,
    subject: n.subject,
    email,
    sms,
  });

  // A configured channel that still failed is a delivery problem the owner
  // must SEE, not a console line on a serverless box nobody reads. Surface
  // it in the in-app feed with the provider's actual error. Unconfigured
  // channels are excluded — the dashboard banner already covers those.
  const cfg = notificationsConfigured();
  const failures: string[] = [];
  if (cfg.email && !email.sent) failures.push(`Email: ${email.reason}`);
  if (cfg.sms && !sms.sent) failures.push(`Text: ${sms.reason}`);
  if (failures.length > 0) {
    try {
      const { recordNotification } = await import("./admin-notifications");
      await recordNotification({
        kind: "system",
        title: `Alert delivery failed for "${n.subject}"`,
        body:
          failures.join("\n") +
          "\nThe submission itself is saved in the dashboard. Check the provider keys in Vercel (RESEND_API_KEY, LEAD_FROM_EMAIL, TWILIO_* / OWNER_SMS_GATEWAY).",
      });
    } catch {
      // Never let bookkeeping break the intake path.
    }
  }

  return { email, sms };
}
