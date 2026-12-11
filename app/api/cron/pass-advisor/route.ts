import { NextResponse, type NextRequest } from "next/server";
import { cronAuthorized } from "@/lib/cron-auth";
import { runScout } from "@/lib/pass-advisor/server/run";
import { TOWNS } from "@/lib/pass-advisor/types";

export const runtime = "nodejs";
export const maxDuration = 300;
export const dynamic = "force-dynamic";

/**
 * Scout's scheduled check (see vercel.json): once in every clock hour.
 *
 * Each call pulls the weather feeds that are due (hourly near an event,
 * every few hours otherwise, as the settings say), works the plan out again,
 * and alerts the dispatcher when the plan changed in a way that matters. It
 * never publishes anything to the crews and never messages a customer.
 *
 * The reply is a short status only: no plan details ever leave this route.
 * Vercel calls this with `Authorization: Bearer ${CRON_SECRET}`.
 */
export async function GET(req: NextRequest) {
  if (!cronAuthorized(req.headers.get("authorization"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await runScout({ trigger: "cron" });
  if (!result.ok) return NextResponse.json({ ok: false }, { status: 500 });

  const statuses: Record<string, string> = {};
  for (const town of TOWNS) statuses[town] = result.run.plan.towns[town]?.status ?? "STAND_DOWN";
  return NextResponse.json({ ok: true, pulled: result.pulled, statuses, material: result.run.change.material === true });
}
