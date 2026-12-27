import { NextResponse, type NextRequest } from "next/server";
import {
  UI_V2_COOKIE,
  V2_NOT_FOUND_PATH,
  isUiV2SwitchOn,
  isV2Path,
  previewSecret,
  resolveUiV2,
} from "@/lib/ui-v2";

/**
 * ui_v2 only. Serves the new design at the SAME address for a preview device
 * (signed cookie) or for everyone once PVS_UI_V2 is on, and hides /v2 from
 * everybody else. All the rules are in lib/ui-v2.ts (decideUiV2), which is
 * unit tested; this file only reads the request and applies the answer.
 *
 * It runs in the Edge runtime, in front of every public page, so it must stay
 * tiny: no database, no fetch, nothing that can be slow or fail. An ordinary
 * visitor (no cookie, switch off, not a /v2 address) leaves on the first
 * `return` below without any work being done.
 */
export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const cookie = req.cookies.get(UI_V2_COOKIE)?.value;
  const switchOn = isUiV2SwitchOn();
  const direct = isV2Path(pathname);

  if (!cookie && !switchOn && !direct) return NextResponse.next();

  try {
    const decision = await resolveUiV2({
      pathname,
      cookie,
      secret: previewSecret(),
      switchOn,
    });

    if (decision.action === "rewrite") {
      const url = req.nextUrl.clone();
      url.pathname = decision.to;
      const res = NextResponse.rewrite(url);
      // A preview is for one device. Nothing between here and the browser
      // may keep it and hand it to the next visitor of the same address.
      if (decision.reason === "preview") noStore(res);
      return res;
    }

    if (decision.action === "not-found") return notFound(req);

    // A preview device opening /v2/... directly (the kit gallery).
    if (direct) {
      const res = NextResponse.next();
      noStore(res);
      return res;
    }
  } catch {
    // Fail closed to the current design. A /v2 address stays hidden.
    if (direct) return notFound(req);
  }
  return NextResponse.next();
}

function noStore(res: NextResponse) {
  res.headers.set("Cache-Control", "private, no-store, max-age=0");
  res.headers.set("X-Robots-Tag", "noindex, nofollow");
}

/** The site's own 404 page, with a 404 status. */
function notFound(req: NextRequest) {
  const url = req.nextUrl.clone();
  url.pathname = V2_NOT_FOUND_PATH;
  return NextResponse.rewrite(url, { status: 404 });
}

export const config = {
  /**
   * Public pages only. Never: Next's own files, the API, the dashboard, the
   * customer account, the crew app, the customer portal, the secret-link
   * pages (/q /v /pay /hub), or any file (a dot in the last part of the
   * address: /robots.txt, /sitemap.xml, images, icons). lib/ui-v2.ts refuses
   * the same list again, so a mistake here cannot rewrite one of them.
   */
  matcher: [
    "/((?!_next/|api(?:/|$)|admin(?:/|$)|account(?:/|$)|crew(?:/|$)|portal(?:/|$)|q/|v/|pay/|hub/|.*\\.[^/]*$).*)",
  ],
};
