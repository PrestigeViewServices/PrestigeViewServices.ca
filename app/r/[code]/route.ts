import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { REF_COOKIE, normalizeCode } from "@/lib/referrals";
import { getClubSettingsSafe } from "@/lib/club-settings";

export const runtime = "nodejs";

/**
 * Referral landing: /r/JORDAN-4X2K
 *
 * Validates the code, drops the attribution cookie for the configured window,
 * and lands the friend on /request-service with the welcome banner. The form
 * there is the Aurora iframe, so a quote request alone does not create a
 * Referral; the office attributes it. The cookie still credits the friend
 * if they create an account.
 *
 * An unknown code still lands on the form. A referral link is a lead; it is
 * never a dead end.
 */
export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ code: string }> }
) {
  const { code } = await ctx.params;
  const normalized = normalizeCode(decodeURIComponent(code ?? ""));

  const db = getDb();
  // If the lookup fails (database down), the visitor still lands on the form.
  // The referral credit is lost for this click; the lead is not.
  let referrer: { firstName: string } | null = null;
  if (db && normalized) {
    try {
      referrer = await db.member.findUnique({
        where: { referralCode: normalized },
        select: { firstName: true },
      });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error("[referral] lookup failed", err instanceof Error ? err.name : "error");
    }
  }

  const dest = new URL("/request-service", req.nextUrl.origin);
  if (referrer) {
    dest.searchParams.set("ref", normalized);
    dest.searchParams.set("from", referrer.firstName);
  }
  // Carry a service preselect through the link (/r/CODE?service=snow-removal).
  const service = req.nextUrl.searchParams.get("service");
  if (service) dest.searchParams.set("service", service);

  const res = NextResponse.redirect(dest);

  if (referrer) {
    const settings = await getClubSettingsSafe(db);
    res.cookies.set(REF_COOKIE, normalized, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: Math.max(1, settings.referralWindowDays) * 24 * 60 * 60,
    });
  }
  return res;
}
