import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { getCrmActor } from "@/lib/crm/access";
import { logCrm } from "@/lib/crm/activity";
import { crmOn } from "@/lib/crm/enabled";
import { siteOrigin } from "@/lib/crm/links";
import { qboConnect } from "@/lib/crm/qbo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Intuit sends the owner back here after they approve the connection.
 * The request must come from a signed-in owner and carry the one-time
 * "state" value this site set a few minutes earlier, so nobody else can
 * attach their own QuickBooks company to this CRM.
 */
export async function GET(req: NextRequest) {
  const back = (why: string) => {
    const res = NextResponse.redirect(`${siteOrigin()}/admin${crmOn() ? `/crm/billing?qbo=${why}` : ""}`);
    res.cookies.set("crm_qbo_state", "", { path: "/api/crm/qbo", maxAge: 0 });
    return res;
  };
  const actor = await getCrmActor();
  if (actor?.kind !== "owner") return back("owner");
  if (!crmOn()) return back("off");
  const p = req.nextUrl.searchParams;
  const want = req.cookies.get("crm_qbo_state")?.value ?? "";
  const got = p.get("state") ?? "";
  const a = Buffer.from(want);
  const b = Buffer.from(got);
  if (!want || a.length !== b.length || !timingSafeEqual(a, b)) return back("state");
  if (p.get("error")) return back("declined");
  const code = p.get("code") ?? "";
  const realmId = p.get("realmId") ?? "";
  const db = getDb();
  if (!code || !db) return back("failed");
  try {
    await qboConnect(db, actor.name, code, realmId);
    await logCrm(db, actor, { entityType: "CrmSetting", entityId: "qbo" }, "connected", "QuickBooks connected");
    return back("connected");
  } catch {
    return back("failed");
  }
}
