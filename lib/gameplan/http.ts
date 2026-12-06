import { NextResponse } from "next/server";

/**
 * Cross-site request check for the crew API.
 *
 * A browser states where a request that changes something came from. A write
 * to the crew API must come from this site's own pages; a form or script on
 * any other site is refused even though the crew cookie would ride along.
 * The cookie is SameSite=Lax as well, so this is the second lock, not the only one.
 */
export function crossSite(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (origin) {
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "";
    try {
      return new URL(origin).host !== host;
    } catch {
      return true;
    }
  }
  // No Origin header: trust the browser's own verdict when it gives one.
  const site = req.headers.get("sec-fetch-site");
  if (site) return site !== "same-origin" && site !== "none";
  // Neither header: not a browser page (a script or test client), so there is
  // no logged-in visitor being tricked.
  return false;
}

export function refuseCrossSite(): NextResponse {
  return NextResponse.json({ error: "Not allowed from here." }, { status: 403 });
}

export const json = (body: unknown, status = 200) => NextResponse.json(body, { status });
