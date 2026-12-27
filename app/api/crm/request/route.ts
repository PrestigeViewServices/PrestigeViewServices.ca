import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { notifyOwner } from "@/lib/notify";
import { clientIp, rateLimit, tooMany } from "@/lib/rate-limit";
import { crmOn } from "@/lib/crm/enabled";
import { siteOrigin } from "@/lib/crm/links";
import { publicRequestSchema } from "@/lib/crm/quote-shared";
import { intakePublicRequest } from "@/lib/crm/requests";
import { unsavedLeadNotice, type PublicRequestInput } from "@/lib/crm/unsaved-lead";
import { REF_COOKIE, normalizeCode } from "@/lib/referrals";
import { saveRequestAsLead } from "@/lib/website-lead";

export const runtime = "nodejs";

/**
 * The website's own request form. Creates (or finds) the client, adds the
 * property and files a CRM request, then alerts the owner. Spam defences:
 * a rate limit per address and a honeypot field no person can see.
 *
 * With the CRM switched off the site shows the Aurora form instead, but a
 * page left open, or a saved copy, can still post here. That request goes
 * to the Leads Inbox, and the owner is alerted the same way.
 */
export async function POST(req: NextRequest) {
  const limited = await rateLimit("crm-request", clientIp(req), 5, 600);
  if (!limited.ok) return tooMany("Too many requests from this connection. Please call us instead.");

  const parsed = publicRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return NextResponse.json({ error: first?.message ?? "Please check the form and try again.", field: String(first?.path[0] ?? "") }, { status: 400 });
  }
  // A filled honeypot is a robot. Answer as if it worked so it learns nothing.
  if (parsed.data.website) return NextResponse.json({ ok: true });

  // A friend who arrived on a referral link (/r/CODE) carries the code in a
  // cookie. Keep it with the request, so the office sees who sent them and the
  // credit promised on the page is not left to the customer's memory.
  const ref = normalizeCode(req.cookies.get(REF_COOKIE)?.value);
  const input: PublicRequestInput = ref
    ? { ...parsed.data, details: [parsed.data.details, `Came in on a referral link. Referral code: ${ref}`].filter(Boolean).join("\n\n").slice(0, 3000) }
    : parsed.data;

  const db = getDb();
  if (!db) return await unsaved(input, "the database is not set up");

  try {
    const made = crmOn() ? await intakePublicRequest(db, input) : null;
    const lead = made ? null : await saveRequestAsLead(db, input);
    const label = made ? `New request #${made.number}` : "New website request";
    const name = [input.firstName, input.lastName].filter(Boolean).join(" ");
    const where = [input.streetAddress, input.city].filter(Boolean).join(", ");
    await notifyOwner({
      kind: "lead",
      subject: `${label}: ${name}${!made ? "" : made.isNewClient ? " (new)" : " (existing client)"}`,
      text: [
        `${name} asked for: ${input.services.join(", ") || "not specified"}`,
        where ? `Where: ${where}` : null,
        input.phone ? `Phone: ${input.phone}${input.smsOk ? " (texts OK)" : ""}` : null,
        input.email ? `Email: ${input.email}` : null,
        input.details ? `\n${input.details}` : null,
        `\nOpen it:\n${lead ? lead.link : `${siteOrigin()}/admin/crm/requests/${made?.requestId}`}`,
      ].filter(Boolean).join("\n"),
      sms: `PVS: ${made ? `new request #${made.number}` : "new website request"} from ${name}${input.services.length ? ` (${input.services.slice(0, 2).join(", ")})` : ""}.`,
      replyTo: input.email || undefined,
    }).catch(() => {});
    return NextResponse.json({ ok: true });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("[crm] website request failed", err instanceof Error ? err.name : "error");
    return await unsaved(input, err instanceof Error ? err.name : "an error");
  }
}

/**
 * The request could not be saved (the database is down or not set up). It is
 * still a lead: send the whole of it to the owner by email and text. Only when
 * one of those was delivered is the visitor told it went through; otherwise
 * they are asked to call, because then nobody has their request.
 */
async function unsaved(input: PublicRequestInput, why: string) {
  const sent = await notifyOwner(unsavedLeadNotice(input, why));
  if (sent.email.sent || sent.sms.sent) return NextResponse.json({ ok: true });
  // eslint-disable-next-line no-console
  console.error("[crm] website request lost: not saved, and no owner alert could be sent");
  return NextResponse.json({ error: "That did not go through. Please call us and we will take your request by phone." }, { status: 503 });
}
