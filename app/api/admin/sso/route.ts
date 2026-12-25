import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  ADMIN_COOKIE,
  getAdminSession,
  isAdminAuthConfigured,
  setAdminSessionCookie,
} from "@/lib/admin-session";
import {
  DISPATCH_APP_ORIGIN,
  dispatchIdentity,
  dispatchUsername,
  safeAdminPath,
} from "@/lib/dispatch-embed";
import { dispatchSsoConfig, verifyDispatchAdmin } from "@/lib/dispatch-sso";
import { getSession } from "@/lib/auth";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

/**
 * A session handed over from Dispatch lasts 12 hours, not the 30 days of a
 * password sign-in. The app hands over again whenever it opens the
 * dashboard, so the owner never notices, and a Dispatch login that loses its
 * admin level loses the dashboard the same day.
 */
const SSO_MS = 12 * 60 * 60 * 1000;

/**
 * POST (a form, sent by the Dispatch app into the frame it shows the
 * dashboard in).
 *
 *   token  the Dispatch session to check
 *   next   the /admin page to open
 *
 * It always answers by sending the frame on to `next`. When the hand-over is
 * refused for any reason the visitor simply gets the normal sign-in screen
 * there, so a refusal says nothing about why.
 *
 *   action=end  sent when the owner signs out of Dispatch: ends a session
 *               that was started here. A password sign-in is left alone.
 */
export async function POST(req: Request) {
  // Only the Dispatch app's own address may call this. A browser always
  // states where a cross-site form came from.
  if (req.headers.get("origin") !== DISPATCH_APP_ORIGIN) {
    return NextResponse.json({ error: "Not allowed from here." }, { status: 403 });
  }

  const form = await req.formData().catch(() => null);
  const field = (name: string) => {
    const v = form?.get(name);
    return typeof v === "string" ? v : "";
  };

  if (field("action") === "end") {
    const current = await getAdminSession();
    if (current && dispatchUsername(current.email)) {
      const store = await cookies();
      store.set(ADMIN_COOKIE, "", { path: "/", maxAge: 0 });
    }
    return new NextResponse(null, { status: 204 });
  }

  const next = safeAdminPath(field("next"));
  // A path on this site only, so the answer can never send anyone elsewhere.
  const go = () => new NextResponse(null, { status: 303, headers: { Location: next } });

  if (!isAdminAuthConfigured()) return go();
  // Already signed in (by password, or by an earlier hand-over): nothing to do.
  // getSession, not "is there a signed cookie": a cookie whose sign-in was
  // removed is not a session, and must not block this hand-over.
  if (await getSession()) return go();

  const cfg = dispatchSsoConfig();
  if (!cfg) return go();

  const token = field("token");
  if (token.length < 20 || token.length > 8192) return go();

  const perIp = await rateLimit("admin-sso-ip", clientIp(req), 30, 900);
  if (!perIp.ok) return go();

  const who = await verifyDispatchAdmin(token, cfg);
  if (!who.ok) return go();

  await setAdminSessionCookie(dispatchIdentity(who.username), SSO_MS);
  return go();
}
