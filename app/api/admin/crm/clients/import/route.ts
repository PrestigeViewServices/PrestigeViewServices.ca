import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db";
import { crmApiOff, getCrmActor } from "@/lib/crm/access";
import { importClientsCsv } from "@/lib/crm/client-csv";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * CSV client import. `dry=1` reads the file and reports what WOULD happen
 * without saving anything; the page shows that first and asks to confirm.
 */
export async function POST(req: NextRequest) {
  const actor = await getCrmActor();
  if (!actor) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const off = crmApiOff();
  if (off) return off;
  if (actor.kind !== "owner") return NextResponse.json({ error: "Only an owner sign-in can import clients." }, { status: 403 });
  const db = getDb();
  if (!db) return NextResponse.json({ error: "The database is not configured." }, { status: 503 });

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose a CSV file first." }, { status: 400 });
  if (file.size > 3_500_000) return NextResponse.json({ error: "That file is over 3.5 MB. Split it into smaller files." }, { status: 400 });
  const text = await file.text();
  if (text.includes("\u0000")) return NextResponse.json({ error: "That is not a CSV file. In Excel, use Save As and pick CSV." }, { status: 400 });

  const dryRun = req.nextUrl.searchParams.get("dry") === "1";
  try {
    const result = await importClientsCsv(db, actor, text, dryRun);
    if (!dryRun) {
      revalidatePath("/admin/crm");
      revalidatePath("/admin/crm/clients");
    }
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json({ error: `The import stopped: ${String(err instanceof Error ? err.message : err).slice(0, 200)}` }, { status: 500 });
  }
}
