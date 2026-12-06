import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getCrewSession } from "@/lib/crew-app";
import { recordNotification } from "@/lib/admin-notifications";
import { isCloudinaryConfigured } from "@/lib/cloudinary";
import { crossSite, refuseCrossSite } from "@/lib/gameplan/http";
import { ImageError } from "@/lib/gameplan/images";
import { storeCrewPhoto } from "@/lib/gameplan/photos";
import { ownStopId } from "@/lib/gameplan/stops";
import { clientIp, rateLimit, tooMany } from "@/lib/rate-limit";

export const runtime = "nodejs";

const MAX_PHOTOS = 4;
const fields = z.object({
  kind: z.enum(["DAMAGE", "EQUIPMENT", "SAFETY", "CUSTOMER", "OTHER"]),
  note: z.string().trim().min(3).max(1000),
  stopId: z.string().max(40).optional(),
});

/**
 * POST /api/crew/issues — multipart: kind, note, stopId?, photos[]
 *
 * A photo that cannot be stored fails the whole report with a reason, so the
 * crew never believes a photo went through when it did not.
 */
export async function POST(req: Request) {
  if (crossSite(req)) return refuseCrossSite();
  const session = await getCrewSession();
  if (!session) return NextResponse.json({ error: "signed-out" }, { status: 401 });
  const db = getDb();
  if (!db) return NextResponse.json({ error: "db" }, { status: 503 });
  const limit = await rateLimit("crew-issue", session.memberId, 30, 3600);
  if (!limit.ok) return tooMany("That's a lot of reports in one hour. Call the office.");

  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const kindRaw = String(form.get("kind") ?? "OTHER").toUpperCase();
  const parsed = fields.safeParse({ kind: kindRaw, note: String(form.get("note") ?? ""), stopId: String(form.get("stopId") ?? "") || undefined });
  if (!parsed.success) {
    const bad = parsed.error.issues[0]?.path[0];
    return NextResponse.json({ error: bad === "kind" ? "Pick a type." : "Write one line about what happened." }, { status: 400 });
  }
  const d = parsed.data;
  // A report can only be pinned to one of this crew's own stops.
  const stopId = await ownStopId(db, session.crewId, d.stopId);

  const files = form.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length > MAX_PHOTOS) return NextResponse.json({ error: `Send ${MAX_PHOTOS} photos at most.` }, { status: 400 });
  if (files.length && !isCloudinaryConfigured()) {
    return NextResponse.json({ error: "Photo storage isn't set up, so the photo can't be saved. Send the report without it and tell the office." }, { status: 503 });
  }

  const issue = await db.fieldIssue.create({
    data: { crewId: session.crewId, memberId: session.memberId, stopId, kind: d.kind, note: d.note, photoUrls: [] },
  });
  if (files.length) {
    const urls: string[] = [];
    try {
      for (const f of files) {
        urls.push(await storeCrewPhoto(db, Buffer.from(await f.arrayBuffer()), "issues", { crewId: session.crewId, memberId: session.memberId, issueId: issue.id }));
      }
    } catch (err) {
      // Nothing half-saved: the report goes too, and the crew is told why.
      await db.fieldIssue.delete({ where: { id: issue.id } }).catch(() => null);
      if (err instanceof ImageError) return NextResponse.json({ error: err.message }, { status: 400 });
      console.error("[crew] issue photo upload failed", err);
      return NextResponse.json({ error: "A photo didn't upload. Check your signal and try again." }, { status: 502 });
    }
    await db.fieldIssue.update({ where: { id: issue.id }, data: { photoUrls: urls } });
  }

  await recordNotification({
    kind: "field-issue",
    title: `${d.kind.charAt(0) + d.kind.slice(1).toLowerCase()} issue from ${session.crewName}`,
    body: `${session.memberName}: ${d.note}`,
    href: "/admin/game-plan/issues",
  }).catch(() => null);
  return NextResponse.json({ ok: true, id: issue.id });
}
