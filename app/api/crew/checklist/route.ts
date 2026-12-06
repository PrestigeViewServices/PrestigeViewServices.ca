import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getCrewSession } from "@/lib/crew-app";
import { tickPlanItem } from "@/lib/gameplan/checklist";
import { crossSite, refuseCrossSite } from "@/lib/gameplan/http";

export const runtime = "nodejs";

const body = z.object({
  planId: z.string().min(1).max(40),
  kind: z.enum(["gear", "endOfDay"]),
  index: z.number().int().min(0).max(100),
  done: z.boolean().default(false),
});

/** POST { planId, kind: "gear" | "endOfDay", index, done } — tick a checklist box. */
export async function POST(req: Request) {
  if (crossSite(req)) return refuseCrossSite();
  const session = await getCrewSession();
  if (!session) return NextResponse.json({ error: "signed-out" }, { status: 401 });
  const db = getDb();
  if (!db) return NextResponse.json({ error: "db" }, { status: 503 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const r = await tickPlanItem(db, { crewId: session.crewId, memberId: session.memberId }, parsed.data);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ok: true });
}
