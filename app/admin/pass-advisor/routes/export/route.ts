import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isDbReady } from "@/lib/db";
import { routesToCsv } from "@/lib/pass-advisor/routes-csv";
import { getConfig } from "@/lib/pass-advisor/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED = ["ultimate_admin", "admin", "manager"];

/**
 * The route table as a CSV download, in the same columns the import reads, so
 * it can be edited in a spreadsheet and imported back. Routes are counts and
 * times only: there is no customer data in this file.
 */
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!ALLOWED.includes(session.role)) {
    return NextResponse.json({ error: "Only an admin or a manager can download the route table." }, { status: 403 });
  }
  if (!isDbReady()) return NextResponse.json({ error: "The database is not configured." }, { status: 503 });

  try {
    const config = await getConfig();
    const stamp = new Date().toLocaleDateString("en-CA", { timeZone: config.timezone });
    // The mark at the front tells Excel the file is UTF-8, so accents in a route name survive. The import skips it.
    return new NextResponse(`\uFEFF${routesToCsv(config.routes)}`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="snow-routes-${stamp}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json({ error: "The route table could not be read. Try again in a minute." }, { status: 500 });
  }
}
