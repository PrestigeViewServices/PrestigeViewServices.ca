import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import {
  PREVIEW_MAX_AGE_SECONDS,
  UI_V2_BADGE_COOKIE,
  UI_V2_COOKIE,
  createPreviewToken,
  previewSecret,
} from "@/lib/ui-v2";

export const runtime = "nodejs";

/**
 * POST /api/admin/ui-v2-preview   (a plain HTML form on /admin/site/preview)
 *
 *   mode=on    this device sees the new design at the real addresses
 *   mode=off   this device is back on the current design
 *
 * Signed-in staff only. It changes ONE browser's cookies and nothing else:
 * no setting is stored, no other visitor is affected. The answer is a
 * redirect, so the browser loads a fresh page and never shows a mix of the
 * two designs.
 */
export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return seeOther("/admin/site/preview");

  const form = await req.formData().catch(() => null);
  const mode = form?.get("mode");

  if (mode === "on") {
    const secret = previewSecret();
    if (!secret) return seeOther("/admin/site/preview?error=no-key");
    const token = await createPreviewToken(secret);
    const res = seeOther("/");
    const base = {
      sameSite: "lax" as const,
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: PREVIEW_MAX_AGE_SECONDS,
    };
    res.cookies.set(UI_V2_COOKIE, token, { ...base, httpOnly: true });
    // Unsigned and readable by the page: it only makes the Preview badge show.
    res.cookies.set(UI_V2_BADGE_COOKIE, "1", { ...base, httpOnly: false });
    return res;
  }

  const res = seeOther("/admin/site/preview");
  res.cookies.set(UI_V2_COOKIE, "", { path: "/", maxAge: 0 });
  res.cookies.set(UI_V2_BADGE_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}

/** 303 with a relative address: the browser stays on whatever host it used. */
function seeOther(location: string) {
  return new NextResponse(null, { status: 303, headers: { Location: location } });
}
