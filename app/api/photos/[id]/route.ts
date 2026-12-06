import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { getCrewSession } from "@/lib/crew-app";
import { privateImageUrl } from "@/lib/cloudinary";
import { mayViewPhoto, signedPhotoOk } from "@/lib/gameplan/photos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/photos/:id[?size=thumb] — hands out one private crew photo.
 *
 * Allowed for a signed-in staff member, a member of the crew the photo
 * belongs to, or a short-lived signed link (?exp=&sig=). Everyone else gets
 * "not found", whether or not the photo exists.
 *
 * The photo's storage address never reaches the browser: the server fetches
 * the bytes with a link that lives two minutes and passes them through.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const notFound = () => new NextResponse("Not found", { status: 404 });
  const { id } = await ctx.params;
  if (!/^[a-z0-9]{10,40}$/.test(id)) return notFound();
  const db = getDb();
  if (!db) return notFound();
  const url = new URL(req.url);

  const linkSecret = (process.env.ADMIN_SESSION_SECRET ?? "").trim();
  let allowed = signedPhotoOk(linkSecret ? `${linkSecret}.photo` : "", id, url.searchParams.get("exp"), url.searchParams.get("sig"));
  const photo = await db.crewPhoto.findUnique({ where: { id }, select: { publicId: true, thumbPublicId: true, crewId: true, deletedAt: true } });
  if (!allowed) {
    const staff = !!(await getSession());
    const crew = staff ? null : await getCrewSession();
    allowed = !!photo && mayViewPhoto(photo, { staff, crewId: crew?.crewId ?? null });
  }
  if (!allowed || !photo || photo.deletedAt) return notFound();

  const wantThumb = url.searchParams.get("size") === "thumb" && !!photo.thumbPublicId;
  const upstream = await fetch(privateImageUrl(wantThumb && photo.thumbPublicId ? photo.thumbPublicId : photo.publicId), { cache: "no-store" }).catch(() => null);
  if (!upstream || !upstream.ok || !upstream.body) return new NextResponse("Photo unavailable", { status: 502 });
  return new NextResponse(upstream.body, {
    status: 200,
    headers: {
      "Content-Type": "image/jpeg",
      // The viewer's own browser may keep it for an hour. No shared cache may keep it at all.
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
    },
  });
}
