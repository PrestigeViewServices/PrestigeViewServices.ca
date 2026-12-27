import { NextResponse, type NextRequest } from "next/server";
import {
  UI_V2_COOKIE,
  UI_V2_HEADER,
  V2_NOT_FOUND_PATH,
  isV2Path,
  previewSecret,
  resolveUiV2,
} from "@/lib/ui-v2";

/**
 * ui_v2 PREVIEW only. Serves the new design at the same address to a device
 * that holds a valid signed preview cookie, and answers 404 for /v2 to
 * everybody else. All the rules are in lib/ui-v2.ts (decideUiV2), which is
 * unit tested; this file only reads the request and applies the answer.
 *
 * IT DOES NOT RUN FOR ORDINARY VISITORS. The matcher at the bottom lets a
 * request in only when it carries the preview cookie, or asks for a /v2
 * address. A customer on /, /quote or any other page never reaches this code,
 * so nothing here can slow down or break the public site. "On for everyone"
 * is not here either: it is a build-time routing table (v2SwitchRewrites,
 * wired in next.config.js).
 *
 * Every response from here carries the x-pvs-ui-v2 header. A response
 * without it did not come through this file.
 */
export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const direct = isV2Path(pathname);

  try {
    const decision = await resolveUiV2({
      pathname,
      cookie: req.cookies.get(UI_V2_COOKIE)?.value,
      secret: previewSecret(),
    });

    if (decision.action === "rewrite") {
      const url = req.nextUrl.clone();
      url.pathname = decision.to;
      return preview(NextResponse.rewrite(url));
    }

    if (decision.action === "not-found") return notFound(req);

    // A preview device opening /v2/... directly (the kit gallery).
    if (direct) return preview(NextResponse.next());
  } catch {
    // Fail closed to the current design. A /v2 address stays hidden.
    if (direct) return notFound(req);
  }
  return mark(NextResponse.next(), "pass");
}

function mark(res: NextResponse, what: "preview" | "pass" | "not-found") {
  res.headers.set(UI_V2_HEADER, what);
  return res;
}

/**
 * A preview is for one device. Nothing between here and the browser may keep
 * it and hand it to the next visitor of the same address.
 */
function preview(res: NextResponse) {
  res.headers.set("Cache-Control", "private, no-store, max-age=0");
  res.headers.set("X-Robots-Tag", "noindex, nofollow");
  return mark(res, "preview");
}

/** The site's own 404 page, with a 404 status. */
function notFound(req: NextRequest) {
  const url = req.nextUrl.clone();
  url.pathname = V2_NOT_FOUND_PATH;
  return mark(NextResponse.rewrite(url, { status: 404 }), "not-found");
}

export const config = {
  /**
   * Two doors, and no other way in (Next reads this list when the site is
   * built, so it must stay plain literals):
   *
   *  1. /v2 and everything under it, for every visitor: without a valid
   *     preview cookie the answer is 404.
   *  2. Public pages, ONLY when the request carries the preview cookie
   *     (`has`). The name must be the one in lib/ui-v2.ts (UI_V2_COOKIE);
   *     tests/ui-v2.test.ts checks it. Even then, never: Next's own files,
   *     the API, the dashboard, the customer account, the crew app, the
   *     customer portal, the secret-link pages (/q /v /pay /hub), or any file
   *     (a dot in the last part of the address). lib/ui-v2.ts refuses the
   *     same list again, so a mistake here cannot rewrite one of them.
   */
  matcher: [
    "/v2/:path*",
    {
      source:
        "/((?!_next/|api(?:/|$)|admin(?:/|$)|account(?:/|$)|crew(?:/|$)|portal(?:/|$)|q/|v/|pay/|hub/|.*\\.[^/]*$).*)",
      has: [{ type: "cookie", key: "pvs_ui_v2" }],
    },
  ],
};
