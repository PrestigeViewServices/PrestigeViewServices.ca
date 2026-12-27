import { NextResponse } from "next/server";
import { UI_V2_BADGE_COOKIE, UI_V2_COOKIE } from "@/lib/ui-v2";

export const runtime = "nodejs";

/**
 * POST /api/ui-v2/exit   (the "Exit" button on the Preview badge)
 *
 * Leaves the preview on this device: removes the two preview cookies and
 * goes back to the home page, which is then the current design again.
 *
 * No sign-in is asked for on purpose. All it can do is remove a preview from
 * the browser that sends it, which is always safe. POST only, so a link
 * preloader or a crawler following links can never trigger it.
 */
export async function POST() {
  const res = new NextResponse(null, { status: 303, headers: { Location: "/" } });
  res.cookies.set(UI_V2_COOKIE, "", { path: "/", maxAge: 0 });
  res.cookies.set(UI_V2_BADGE_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}
