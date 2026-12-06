import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { clearCrewDeviceCookie, getCrewDevice, isCrewAuthConfigured, setCrewCookie, setCrewDeviceCookie, touchMember } from "@/lib/crew-app";
import { signInWithPin } from "@/lib/gameplan/crew-auth";
import { crossSite, refuseCrossSite } from "@/lib/gameplan/http";
import { clientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";

const body = z.object({ pin: z.string().max(12) });

/**
 * POST { pin } → signs the crew member in.
 *
 * On a phone already set up for one person the PIN is checked against that
 * person only, and wrong PINs lock that person. On any other phone the rules
 * for unknown phones apply (see lib/gameplan/crew-auth.ts). A successful
 * sign-in also sets the phone up for that person.
 */
export async function POST(req: Request) {
  if (crossSite(req)) return refuseCrossSite();
  const db = getDb();
  if (!isCrewAuthConfigured() || !db) {
    return NextResponse.json({ error: "Crew sign-in isn't set up on this deployment yet." }, { status: 500 });
  }
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter your PIN." }, { status: 400 });

  const result = await signInWithPin(db, { pin: parsed.data.pin, device: await getCrewDevice(), ip: clientIp(req) });
  if (!result.ok) {
    if (result.forgetDevice) await clearCrewDeviceCookie();
    return NextResponse.json({ error: result.error, code: result.code }, { status: result.status });
  }
  const m = result.member;
  await setCrewCookie(m.id, m.sessionVersion);
  await setCrewDeviceCookie(m.id, m.deviceVersion);
  await touchMember(m.id, null);
  return NextResponse.json({ ok: true, name: m.name, crew: m.crewName });
}
