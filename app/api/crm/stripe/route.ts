import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { handleStripeEvent, verifyStripeSignature, type StripeEvent } from "@/lib/crm/stripe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Messages from Stripe (payment succeeded, refund made).
 *
 * Every request must carry a valid signature made with STRIPE_WEBHOOK_SECRET
 * over the exact body. Without the secret set, or with a bad signature, the
 * request is refused and nothing is recorded. Recording is idempotent, so
 * Stripe retrying a message never counts money twice.
 */
export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (raw.length > 1_000_000) return NextResponse.json({ error: "Too large" }, { status: 413 });
  if (!verifyStripeSignature(raw, req.headers.get("stripe-signature"), process.env.STRIPE_WEBHOOK_SECRET)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  let event: StripeEvent;
  try {
    event = JSON.parse(raw) as StripeEvent;
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  const db = getDb();
  if (!db) return NextResponse.json({ error: "Not ready" }, { status: 503 });
  try {
    const r = await handleStripeEvent(db, event);
    return NextResponse.json({ received: true, note: r.note }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("[crm] stripe event failed", String(err).slice(0, 200));
    return NextResponse.json({ error: "Try again" }, { status: 500 }); // Stripe retries.
  }
}
