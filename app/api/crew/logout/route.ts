import { NextResponse } from "next/server";
import { clearCrewCookie } from "@/lib/crew-app";
import { crossSite, refuseCrossSite } from "@/lib/gameplan/http";

export const runtime = "nodejs";

/** Signs this phone out. The phone stays set up for its person, so signing back in is just the PIN. */
export async function POST(req: Request) {
  if (crossSite(req)) return refuseCrossSite();
  await clearCrewCookie();
  return NextResponse.json({ ok: true });
}
