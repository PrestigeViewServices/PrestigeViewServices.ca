import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { cronJobberImport } from "@/lib/crm/jobber-import";

export const runtime = "nodejs";
export const maxDuration = 300;
export const dynamic = "force-dynamic";

/**
 * Daily CRM housekeeping (see vercel.json). Phase 1: refresh the copy of
 * Jobber's data, but only after the owner has run the first import by hand.
 * Vercel calls this with `Authorization: Bearer ${CRON_SECRET}`.
 */
export async function GET(req: NextRequest) {
  const secret = (process.env.CRON_SECRET ?? "").trim();
  const auth = req.headers.get("authorization") ?? "";
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const db = getDb();
  if (!db) return NextResponse.json({ ok: false, reason: "DB not configured" });
  try {
    const status = await cronJobberImport(db, 240_000);
    return NextResponse.json({ ok: true, jobber: { label: status.label, percent: status.percent, counts: status.state?.counts ?? null } });
  } catch (err) {
    return NextResponse.json({ ok: false, reason: String(err).slice(0, 200) }, { status: 500 });
  }
}
