import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { notifyOwner } from "@/lib/notify";
import { clientIp, rateLimit, tooMany } from "@/lib/rate-limit";
import { clientName } from "@/lib/crm/client-shared";
import { crmOn } from "@/lib/crm/enabled";
import { checkHubToken, parseSlug, siteOrigin } from "@/lib/crm/links";
import { SERVICE_OPTIONS } from "@/lib/crm/quote-shared";
import { createRequest } from "@/lib/crm/requests";
import { saveClientLead } from "@/lib/website-lead";

export const runtime = "nodejs";

const GONE = "This link is no longer valid. Please call us and we will send a new one.";

/**
 * "Request more work" on the client hub. The link's signature says who is
 * asking, so the client types nothing about themselves. Files a request and
 * alerts the owner. With the CRM switched off it goes to the Leads Inbox.
 */
export async function POST(req: NextRequest) {
  const limited = await rateLimit("crm-hub-request", clientIp(req), 5, 600);
  if (!limited.ok) return tooMany("Too many requests from this connection. Please call us instead.");
  const db = getDb();
  if (!db) return NextResponse.json({ error: "Something is not working on our side. Please call us." }, { status: 503 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const parsed = parseSlug(typeof body?.slug === "string" ? body.slug : "");
  if (!body || !parsed) return NextResponse.json({ error: GONE }, { status: 404 });
  const client = await db.customer.findUnique({ where: { id: parsed.id }, select: { id: true, hubLinkVersion: true, archivedAt: true, firstName: true, lastName: true, companyName: true, kind: true, properties: { select: { id: true } } } });
  if (!client || client.archivedAt || !checkHubToken(client.id, client.hubLinkVersion, parsed.token)) return NextResponse.json({ error: GONE }, { status: 404 });

  const services = (Array.isArray(body.services) ? body.services : []).filter((v): v is string => typeof v === "string" && (SERVICE_OPTIONS as readonly string[]).includes(v)).slice(0, 12);
  const details = typeof body.details === "string" ? body.details.trim().slice(0, 2000) : "";
  if (!services.length && !details) return NextResponse.json({ error: "Tick a service or tell us what you need." }, { status: 400 });
  const propertyId = typeof body.propertyId === "string" && client.properties.some((p) => p.id === body.propertyId) ? body.propertyId : "";
  try {
    const who = clientName(client);
    const wants = `${services.join(", ") || "see details"}${details ? `\n\n${details}` : ""}`;
    let link: string;
    if (crmOn()) {
      const id = await createRequest(db, { name: who, kind: "client" }, client.id, { title: services.length ? services.slice(0, 2).join(", ") : "Request from the client hub", details, services, source: "client_hub", propertyId, assignedEmail: "", assessmentAt: "" });
      link = `${siteOrigin()}/admin/crm/requests/${id}`;
    } else {
      link = (await saveClientLead(db, client.id, { message: `Existing client, asked for more work from their private page.\n\nAsked for: ${wants}`, services, propertyId })).link;
    }
    await notifyOwner({
      kind: "lead",
      subject: `Existing client asked for more work: ${who}`,
      text: `${who} asked from their client hub for: ${wants}\n\nOpen it:\n${link}`,
      sms: `PVS: ${who} (existing client) asked for more work${services.length ? `: ${services.slice(0, 2).join(", ")}` : ""}.`,
    }).catch(() => {});
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "That did not go through. Please call us and we will take it by phone." }, { status: 500 });
  }
}
