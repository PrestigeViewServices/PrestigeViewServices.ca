import { NextResponse } from "next/server";
import { clearCrewCookie, clearCrewDeviceCookie } from "@/lib/crew-app";
import { crossSite, refuseCrossSite } from "@/lib/gameplan/http";

export const runtime = "nodejs";

/** DELETE → "Not you?" Forgets whose phone this is and signs out. */
export async function DELETE(req: Request) {
  if (crossSite(req)) return refuseCrossSite();
  await clearCrewCookie();
  await clearCrewDeviceCookie();
  return NextResponse.json({ ok: true });
}
