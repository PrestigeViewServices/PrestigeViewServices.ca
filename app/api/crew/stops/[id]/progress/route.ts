import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getCrewSession } from "@/lib/crew-app";
import { crewProgress } from "@/lib/crm/crew-sync";

export const runtime = "nodejs";

/**
 * POST /api/crew/stops/:id/progress — JSON { action, index?, done? }
 *   "omw"    the crew is on the way to this stop
 *   "start"  work has started (starts the clock for job costing)
 *   "check"  tick or untick checklist item `index`
 *
 * Only for stops that came from the office schedule, and only for the
 * signed-in crew's own published plan. "Done" and "Skip" stay on the
 * existing /done endpoint, which needs the after photo.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getCrewSession();
  if (!session) return NextResponse.json({ error: "signed-out" }, { status: 401 });
  const db = getDb();
  if (!db) return NextResponse.json({ error: "db" }, { status: 503 });
  const { id } = await ctx.params;
  let body: { action?: unknown; index?: unknown; done?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const action = body.action;
  if (action !== "omw" && action !== "start" && action !== "check") return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const out = await crewProgress(
    db,
    { memberId: session.memberId, name: session.memberName, crewId: session.crewId },
    id,
    action,
    { index: typeof body.index === "number" ? body.index : undefined, done: body.done === true }
  );
  if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.error === "Stop not found." ? 404 : 400 });
  return NextResponse.json({ ok: true });
}
