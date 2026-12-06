import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getCrewSession } from "@/lib/crew-app";
import { isCloudinaryConfigured } from "@/lib/cloudinary";
import { mirrorStop } from "@/lib/crm/crew-sync";
import { crossSite, refuseCrossSite } from "@/lib/gameplan/http";
import { ImageError } from "@/lib/gameplan/images";
import { storeCrewPhoto } from "@/lib/gameplan/photos";
import { completeStop, crewActor, reopenStop, skipStop, stopForCrew } from "@/lib/gameplan/stops";

export const runtime = "nodejs";

const MAX_PHOTOS = 6;
const fields = z.object({
  action: z.enum(["done", "skip", "reopen"]).default("done"),
  note: z.string().max(2000).default(""),
});

/**
 * POST /api/crew/stops/:id/done — multipart:
 *   photos   one or more images (the "after" shot is required)
 *   note     optional crew note
 *   action   "done" (default) | "skip" | "reopen"
 *
 * The rules (whose stop, which day, who gets points, once) live in
 * lib/gameplan/stops.ts. This handler reads the request and stores photos.
 */

/**
 * When the stop came from the CRM schedule, copy what just happened onto the
 * visit (status, photos, note, time on site). A stop typed in by hand has no
 * visit and this does nothing. It never fails the crew's tap.
 */
async function mirror(db: NonNullable<ReturnType<typeof getDb>>, stopId: string, name: string) {
  try {
    await mirrorStop(db, stopId, { name, kind: "crew" });
  } catch (err) {
    console.error("[crew] could not copy the stop to its CRM visit", err);
  }
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (crossSite(req)) return refuseCrossSite();
  const session = await getCrewSession();
  if (!session) return NextResponse.json({ error: "signed-out" }, { status: 401 });
  const db = getDb();
  if (!db) return NextResponse.json({ error: "db" }, { status: 503 });
  const { id } = await ctx.params;
  const who = { memberId: session.memberId, memberName: session.memberName, crewId: session.crewId };

  const found = await stopForCrew(db, who, id);
  if (!found.ok) return NextResponse.json({ error: found.error }, { status: found.status });
  const stop = found.stop;

  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const parsed = fields.safeParse({ action: form.get("action") ?? undefined, note: form.get("note") ?? undefined });
  if (!parsed.success) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const note = parsed.data.note.trim().slice(0, 500) || null;

  if (parsed.data.action === "reopen") {
    await reopenStop(db, crewActor(who), stop.id);
    await mirror(db, id, session.memberName);
    return NextResponse.json({ ok: true });
  }

  if (parsed.data.action === "skip") {
    const r = await skipStop(db, who, stop, note);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    await mirror(db, id, session.memberName);
    return NextResponse.json({ ok: true });
  }

  const files = form.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length > MAX_PHOTOS) return NextResponse.json({ error: `Send ${MAX_PHOTOS} photos at most.` }, { status: 400 });
  if (!files.length && !stop.photoUrls.length) {
    return NextResponse.json({ error: "Add at least one after photo to mark this stop done." }, { status: 400 });
  }
  if (files.length && !isCloudinaryConfigured()) {
    return NextResponse.json({ error: "Photo storage isn't set up. Tell the office." }, { status: 503 });
  }

  const urls: string[] = [];
  try {
    for (const f of files) {
      urls.push(await storeCrewPhoto(db, Buffer.from(await f.arrayBuffer()), `stops/${stop.id}`, { crewId: who.crewId, memberId: who.memberId, stopId: stop.id }));
    }
  } catch (err) {
    if (err instanceof ImageError) return NextResponse.json({ error: err.message }, { status: 400 });
    console.error("[crew] photo upload failed", err);
    return NextResponse.json({ error: "A photo didn't upload. Check your signal and try again." }, { status: 502 });
  }

  const done = await completeStop(db, who, stop, urls, note);
  if (!done.ok) return NextResponse.json({ error: done.error }, { status: done.status });
  await mirror(db, id, session.memberName);
  return NextResponse.json({ ok: true, photos: done.photos, points: done.awarded });
}
