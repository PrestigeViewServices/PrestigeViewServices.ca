import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db";
import { crmApiOff, getCrmActor } from "@/lib/crm/access";
import { cancelJobberImport, jobberImportStatus, startJobberImport, stepJobberImport } from "@/lib/crm/jobber-import";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

/**
 * Drives the Jobber import from the Settings page. The page calls "start"
 * once, then "step" over and over until the status says done. Each step
 * works for about 20 seconds, so no single request runs long.
 */
export async function POST(req: NextRequest) {
  const actor = await getCrmActor();
  if (!actor) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const off = crmApiOff();
  if (off) return off;
  if (actor.kind !== "owner") return NextResponse.json({ error: "Only an owner sign-in can run the import." }, { status: 403 });
  const db = getDb();
  if (!db) return NextResponse.json({ error: "The database is not configured." }, { status: 503 });

  const body = (await req.json().catch(() => ({}))) as { action?: string };
  try {
    if (body.action === "start") {
      await startJobberImport(db, actor.name);
      return NextResponse.json(await stepJobberImport(db, { budgetMs: 15_000 }));
    }
    if (body.action === "step") {
      const status = await stepJobberImport(db, { budgetMs: 20_000 });
      if (status.state?.status !== "running") {
        revalidatePath("/admin/crm", "layout");
      }
      return NextResponse.json(status);
    }
    if (body.action === "cancel") {
      await cancelJobberImport(db);
      return NextResponse.json(await jobberImportStatus(db));
    }
    return NextResponse.json(await jobberImportStatus(db));
  } catch (err) {
    return NextResponse.json({ error: String(err instanceof Error ? err.message : err).slice(0, 200) }, { status: 500 });
  }
}
