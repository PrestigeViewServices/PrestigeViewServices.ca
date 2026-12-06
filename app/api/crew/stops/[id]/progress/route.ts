import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getCrewSession } from "@/lib/crew-app";
import { crewProgress } from "@/lib/crm/crew-sync";
import { crossSite, refuseCrossSite } from "@/lib/gameplan/http";
import { stopForCrew } from "@/lib/gameplan/stops";

export const runtime = "nodejs";

const body = z.object({
  action: z.enum(["omw", "start", "check"]),
  index: z.number().int().min(0).max(200).optional(),
  done: z.boolean().optional(),
});

/**
 * POST /api/crew/stops/:id/progress — JSON { action, index?, done? }
 *   "omw"    the crew is on the way to this stop
 *   "start"  work has started (starts the clock for job costing)
 *   "check"  tick or untick checklist item `index`
 *
 * Only for stops that came from the office schedule, and only for the
 * signed-in crew's own published plan on its own day. "Done" and "Skip" stay
 * on the /done endpoint, which needs the after photo.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (crossSite(req)) return refuseCrossSite();
  const session = await getCrewSession();
  if (!session) return NextResponse.json({ error: "signed-out" }, { status: 401 });
  const db = getDb();
  if (!db) return NextResponse.json({ error: "db" }, { status: 503 });
  const { id } = await ctx.params;
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request." }, { status: 400 });

  // "On my way" texts a customer, so the day rule matters here most of all.
  const found = await stopForCrew(db, { memberId: session.memberId, memberName: session.memberName, crewId: session.crewId }, id);
  if (!found.ok) return NextResponse.json({ error: found.error }, { status: found.status });

  const out = await crewProgress(
    db,
    { memberId: session.memberId, name: session.memberName, crewId: session.crewId },
    id,
    parsed.data.action,
    { index: parsed.data.index, done: parsed.data.done === true }
  );
  if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.error === "Stop not found." ? 404 : 400 });
  return NextResponse.json({ ok: true });
}
