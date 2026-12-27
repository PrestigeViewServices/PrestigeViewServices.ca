import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { getCrmActor } from "@/lib/crm/access";
import { crmOn } from "@/lib/crm/enabled";
import { qboAuthUrl, qboConfigured } from "@/lib/crm/qbo";
import { siteOrigin } from "@/lib/crm/links";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Owner only: start connecting QuickBooks. Sends the owner to Intuit's sign-in page. */
export async function GET() {
  const actor = await getCrmActor();
  if (actor?.kind !== "owner") return NextResponse.redirect(`${siteOrigin()}/admin${crmOn() ? "/crm/billing?qbo=owner" : ""}`);
  if (!crmOn()) return NextResponse.redirect(`${siteOrigin()}/admin`);
  if (!qboConfigured()) return NextResponse.redirect(`${siteOrigin()}/admin/crm/billing?qbo=keys`);
  const state = randomBytes(24).toString("base64url");
  const res = NextResponse.redirect(qboAuthUrl(state));
  res.cookies.set("crm_qbo_state", state, { httpOnly: true, secure: siteOrigin().startsWith("https://"), sameSite: "lax", path: "/api/crm/qbo", maxAge: 600 });
  return res;
}
