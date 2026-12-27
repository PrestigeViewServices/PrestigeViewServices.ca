import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { crmApiOff, getCrmActor } from "@/lib/crm/access";
import { logCrm } from "@/lib/crm/activity";
import { exportClientsCsv } from "@/lib/crm/client-csv";
import { parseClientFilters } from "@/lib/crm/client-shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** CSV of the client list as currently filtered. Owner only: it is the whole book of business. */
export async function GET(req: NextRequest) {
  const actor = await getCrmActor();
  if (!actor) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const off = crmApiOff();
  if (off) return off;
  if (actor.kind !== "owner") return NextResponse.json({ error: "Only an owner sign-in can export the client list." }, { status: 403 });
  const db = getDb();
  if (!db) return NextResponse.json({ error: "The database is not configured." }, { status: 503 });

  const filters = parseClientFilters(req.nextUrl.searchParams);
  const { csv, clients } = await exportClientsCsv(db, filters);
  await logCrm(db, actor, { entityType: "CrmExport", entityId: "clients" }, "exported", `Exported ${clients} clients to CSV`);
  const stamp = new Date().toLocaleDateString("en-CA", { timeZone: "America/Toronto" });
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="pvs-clients-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
