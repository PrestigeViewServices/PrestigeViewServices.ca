import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getCrewSession } from "@/lib/crew-app";
import { recordNotification } from "@/lib/admin-notifications";
import { crossSite, refuseCrossSite } from "@/lib/gameplan/http";
import { ownStopId } from "@/lib/gameplan/stops";
import { rateLimit, tooMany } from "@/lib/rate-limit";

export const runtime = "nodejs";

const schema = z.object({
  stopId: z.string().max(40).optional(),
  address: z.string().trim().min(3).max(200),
  service: z.string().trim().min(2).max(80),
  note: z.string().trim().max(500).optional(),
});

/** POST /api/crew/leads — crew flags an upsell from the field. */
export async function POST(req: Request) {
  if (crossSite(req)) return refuseCrossSite();
  const session = await getCrewSession();
  if (!session) return NextResponse.json({ error: "signed-out" }, { status: 401 });
  const db = getDb();
  if (!db) return NextResponse.json({ error: "db" }, { status: 503 });
  const limit = await rateLimit("crew-lead", session.memberId, 40, 3600);
  if (!limit.ok) return tooMany("That's a lot of leads in one hour. Call the office.");

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Address and service are required." }, { status: 400 });
  }
  const d = parsed.data;
  const lead = await db.fieldLead.create({
    data: {
      crewId: session.crewId,
      memberId: session.memberId,
      // A lead can only be pinned to one of this crew's own stops.
      stopId: await ownStopId(db, session.crewId, d.stopId),
      address: d.address,
      service: d.service,
      note: d.note || null,
    },
  });
  await recordNotification({
    kind: "field-lead",
    title: `Upsell lead: ${d.service} at ${d.address}`,
    body: `${session.memberName} (${session.crewName})${d.note ? `: ${d.note}` : ""}`,
    href: "/admin/game-plan/leads",
  }).catch(() => null);
  return NextResponse.json({ ok: true, id: lead.id });
}
