import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { clearCrewCookie, isCrewAuthConfigured, setCrewDeviceCookie } from "@/lib/crew-app";
import { useEnrollment as claimEnrollment } from "@/lib/gameplan/crew-auth";
import { crossSite, refuseCrossSite } from "@/lib/gameplan/http";
import { clientIp, rateLimit, tooMany } from "@/lib/rate-limit";

export const runtime = "nodejs";

const body = z.object({ token: z.string().min(16).max(100) });

/**
 * POST { token } → uses a one-time sign-in link and sets this phone up for
 * its person. It does not sign anyone in: the PIN is still asked next.
 * It is a POST on purpose, pressed by a person, so a text-message preview
 * that opens the link cannot use it up.
 */
export async function POST(req: Request) {
  if (crossSite(req)) return refuseCrossSite();
  const db = getDb();
  if (!isCrewAuthConfigured() || !db) return NextResponse.json({ error: "Crew sign-in isn't set up yet." }, { status: 500 });
  const limit = await rateLimit("crew-join-ip", clientIp(req), 20, 900);
  if (!limit.ok) return tooMany("Too many tries. Wait 15 minutes.");
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "This link isn't valid. Ask the office for a new one." }, { status: 400 });
  const who = await claimEnrollment(db, parsed.data.token);
  if (!who) return NextResponse.json({ error: "This link was already used or has expired. Ask the office for a new one." }, { status: 410 });
  await clearCrewCookie();
  await setCrewDeviceCookie(who.memberId, who.deviceVersion);
  return NextResponse.json({ ok: true, firstName: who.name.trim().split(/\s+/)[0], hasPin: who.hasPin });
}
