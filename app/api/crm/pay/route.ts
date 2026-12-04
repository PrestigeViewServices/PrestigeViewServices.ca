import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { clientIp, rateLimit, tooMany } from "@/lib/rate-limit";
import { checkInvoiceToken, parseSlug } from "@/lib/crm/links";
import { createCheckout, stripeConfigured } from "@/lib/crm/stripe";

export const runtime = "nodejs";

const GONE = "This link is no longer valid. Please call us and we will send a new one.";

/**
 * "Pay by card" on a client's invoice link. Checks the link's signature,
 * then asks Stripe for a payment page for the balance and hands back its
 * address. No card details ever pass through this site.
 */
export async function POST(req: NextRequest) {
  const limited = await rateLimit("crm-pay", clientIp(req), 15, 600);
  if (!limited.ok) return tooMany();
  const db = getDb();
  if (!db || !stripeConfigured()) return NextResponse.json({ error: "Card payment is not available right now. Please call us or pay another way." }, { status: 503 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const parsed = parseSlug(typeof body?.slug === "string" ? body.slug : "");
  if (!body || !parsed) return NextResponse.json({ error: GONE }, { status: 404 });
  const inv = await db.crmInvoice.findUnique({ where: { id: parsed.id }, select: { id: true, linkVersion: true } });
  if (!inv || !checkInvoiceToken(inv.id, inv.linkVersion, parsed.token)) return NextResponse.json({ error: GONE }, { status: 404 });
  try {
    const url = await createCheckout(db, inv.id, { saveCard: body.saveCard === true });
    return NextResponse.json({ url });
  } catch (err) {
    // Library errors are written in plain words and safe to show (already paid, too small, Stripe unreachable).
    return NextResponse.json({ error: err instanceof Error ? err.message : "That did not work. Please try again or call us." }, { status: 400 });
  }
}
