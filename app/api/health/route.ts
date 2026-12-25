import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 10;

/**
 * Is the site able to reach its database? For the outage monitor (the My PVS
 * app's uptime-check), which looks for `"database":"ok"`. Answers 503 when the
 * database is down or not set up, so a monitor that only reads the status
 * still sees it. Says nothing else: no version, no host, no error text.
 */
export async function GET() {
  const started = Date.now();
  const db = getDb();
  let database: "ok" | "down" | "not_configured" = "not_configured";
  if (db) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        db.$queryRaw`SELECT 1`,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("timeout")), 6000);
        }),
      ]);
      database = "ok";
    } catch {
      database = "down";
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  const ok = database === "ok";
  return NextResponse.json(
    { ok, database, ms: Date.now() - started },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } }
  );
}
