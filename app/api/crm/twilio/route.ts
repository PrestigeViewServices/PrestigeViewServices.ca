import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { handleInboundSms } from "@/lib/crm/inbox";
import { siteOrigin } from "@/lib/crm/links";
import { classifyInbound } from "@/lib/crm/message-shared";
import { validTwilioRequest } from "@/lib/crm/twilio";
import { rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Incoming texts from Twilio (set as the number's "A message comes in"
 * webhook, HTTP POST).
 *
 * Every request must carry a valid Twilio signature made with
 * TWILIO_AUTH_TOKEN over the exact webhook address. Without the token set,
 * or with a bad signature, the request is refused and nothing is stored.
 *
 * The reply is always an empty TwiML document: any answer to the client goes
 * out through the outbox, so test mode, consent and quiet hours apply.
 */
const EMPTY = '<?xml version="1.0" encoding="UTF-8"?><Response></Response>';
const twiml = (status = 200) => new NextResponse(EMPTY, { status, headers: { "Content-Type": "text/xml; charset=utf-8", "Cache-Control": "no-store" } });

export async function POST(req: NextRequest) {
  const raw = await req.text();
  const params: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(raw)) params[k] = v;

  // The address Twilio was told to call. It must match exactly or the signature will not.
  const url = (process.env.TWILIO_WEBHOOK_URL ?? "").trim() || `${siteOrigin()}/api/crm/twilio`;
  if (!validTwilioRequest(process.env.TWILIO_AUTH_TOKEN, url, params, req.headers.get("x-twilio-signature"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const from = params.From ?? "";
  const sid = params.MessageSid ?? params.SmsSid ?? "";
  if (!from || !sid) return twiml();

  // A flood from one number is dropped quietly (Twilio is told all is well so it does not retry).
  // STOP and START are never dropped: an opt-out must always be honoured.
  const intent = classifyInbound(params.Body ?? "");
  if (intent !== "stop" && intent !== "start") {
    const limited = await rateLimit("crm-sms", from, 60, 3600);
    if (!limited.ok) return twiml();
  }

  const db = getDb();
  if (!db) return twiml(503);
  try {
    await handleInboundSms(db, { from, body: params.Body ?? "", sid, media: Number(params.NumMedia ?? 0) || 0 });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("[crm] inbound text failed", String(err).slice(0, 200));
    return twiml(500); // Twilio retries; the message id keeps a retry from doubling anything.
  }
  return twiml();
}
