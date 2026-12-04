import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { notifyOwner } from "@/lib/notify";
import { clientIp, rateLimit, tooMany } from "@/lib/rate-limit";
import { clientName } from "@/lib/crm/client-shared";
import { money } from "@/lib/crm/format";
import { checkQuoteToken, parseSlug, siteOrigin } from "@/lib/crm/links";
import { PACKAGE_KEYS, type PackageKey } from "@/lib/crm/quote-math";
import { approveByClient, requestChangesByClient } from "@/lib/crm/quotes";

export const runtime = "nodejs";

const GONE = "This link is no longer valid. Please call us and we will send a new one.";

/**
 * What a client can do from their quote link: approve (with a signature) or
 * ask for changes. The link's signature is checked on every call, and the
 * library refuses anything the quote's status does not allow.
 */
export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  const limited = await rateLimit("crm-quote-act", ip, 20, 600);
  if (!limited.ok) return tooMany();
  const db = getDb();
  if (!db) return NextResponse.json({ error: "Something is not working on our side. Please call us." }, { status: 503 });

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const parsed = parseSlug(typeof body?.slug === "string" ? body.slug : "");
  if (!body || !parsed) return NextResponse.json({ error: GONE }, { status: 404 });
  const quote = await db.crmQuote.findUnique({
    where: { id: parsed.id },
    select: { id: true, number: true, title: true, linkVersion: true, customer: { select: { firstName: true, lastName: true, companyName: true, kind: true } } },
  });
  if (!quote || !checkQuoteToken(quote.id, quote.linkVersion, parsed.token)) return NextResponse.json({ error: GONE }, { status: 404 });
  const who = clientName(quote.customer);
  const staffLink = `${siteOrigin()}/admin/crm/quotes/${quote.id}`;

  try {
    if (body.action === "approve") {
      const pick = PACKAGE_KEYS.includes(body.selectedPackage as PackageKey) ? (body.selectedPackage as PackageKey) : null;
      const optionalIds = Array.isArray(body.optionalIds) ? body.optionalIds.filter((v): v is string => typeof v === "string").slice(0, 100) : [];
      const done = await approveByClient(db, quote.id, {
        name: typeof body.name === "string" ? body.name : "",
        signature: typeof body.signature === "string" ? body.signature : "",
        ip,
        selectedPackage: pick,
        optionalIds,
      });
      await notifyOwner({
        kind: "lead",
        subject: `Quote #${done.number} APPROVED: ${who}, ${money(done.totalCents)}`,
        text: `${who} approved and signed quote #${done.number} (${quote.title}) for ${money(done.totalCents)} including HST.${done.depositCents ? ` Deposit due: ${money(done.depositCents)}.` : ""}\n\nConvert it to a job:\n${staffLink}`,
        sms: `PVS: ${who} approved quote #${done.number} for ${money(done.totalCents)}.`,
      }).catch(() => {});
      return NextResponse.json({ ok: true });
    }
    if (body.action === "changes") {
      const text = typeof body.text === "string" ? body.text : "";
      const done = await requestChangesByClient(db, quote.id, text);
      await notifyOwner({
        kind: "lead",
        subject: `Quote #${done.number}: ${who} asked for changes`,
        text: `${who} asked for changes to quote #${done.number} (${quote.title}):\n\n${text.trim().slice(0, 2000)}\n\nEdit and send it again:\n${staffLink}`,
        sms: `PVS: ${who} asked for changes to quote #${done.number}.`,
      }).catch(() => {});
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "That did not work. Please reload the page and try again." }, { status: 400 });
  } catch (err) {
    // The quote library throws plain Errors written for the client to read. Anything else stays private.
    if (err instanceof Error && err.constructor === Error) return NextResponse.json({ error: err.message }, { status: 400 });
    // eslint-disable-next-line no-console
    console.error("[crm] quote action failed", err);
    return NextResponse.json({ error: "Something went wrong on our side. Please try again, or call us." }, { status: 500 });
  }
}
