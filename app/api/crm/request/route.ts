import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { notifyOwner } from "@/lib/notify";
import { clientIp, rateLimit, tooMany } from "@/lib/rate-limit";
import { siteOrigin } from "@/lib/crm/links";
import { publicRequestSchema } from "@/lib/crm/quote-shared";
import { intakePublicRequest } from "@/lib/crm/requests";

export const runtime = "nodejs";

/**
 * The website's own request form. Creates (or finds) the client, adds the
 * property and files a CRM request, then alerts the owner. Spam defences:
 * a rate limit per address and a honeypot field no person can see.
 */
export async function POST(req: NextRequest) {
  const limited = await rateLimit("crm-request", clientIp(req), 5, 600);
  if (!limited.ok) return tooMany("Too many requests from this connection. Please call us instead.");

  const parsed = publicRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return NextResponse.json({ error: first?.message ?? "Please check the form and try again.", field: String(first?.path[0] ?? "") }, { status: 400 });
  }
  const input = parsed.data;
  // A filled honeypot is a robot. Answer as if it worked so it learns nothing.
  if (input.website) return NextResponse.json({ ok: true });

  const db = getDb();
  if (!db) return NextResponse.json({ error: "Our form is not working right now. Please call us and we will take your request by phone." }, { status: 503 });

  try {
    const made = await intakePublicRequest(db, input);
    const name = [input.firstName, input.lastName].filter(Boolean).join(" ");
    const where = [input.streetAddress, input.city].filter(Boolean).join(", ");
    await notifyOwner({
      kind: "lead",
      subject: `New request #${made.number}: ${name}${made.isNewClient ? " (new)" : " (existing client)"}`,
      text: [
        `${name} asked for: ${input.services.join(", ") || "not specified"}`,
        where ? `Where: ${where}` : null,
        input.phone ? `Phone: ${input.phone}${input.smsOk ? " (texts OK)" : ""}` : null,
        input.email ? `Email: ${input.email}` : null,
        input.details ? `\n${input.details}` : null,
        `\nOpen it:\n${siteOrigin()}/admin/crm/requests/${made.requestId}`,
      ].filter(Boolean).join("\n"),
      sms: `PVS: new request #${made.number} from ${name}${input.services.length ? ` (${input.services.slice(0, 2).join(", ")})` : ""}.`,
      replyTo: input.email || undefined,
    }).catch(() => {});
    return NextResponse.json({ ok: true });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("[crm] website request failed", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "That did not go through. Please try again, or call us and we will take it by phone." }, { status: 500 });
  }
}
