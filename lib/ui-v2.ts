/**
 * ui_v2: the new design, built beside the current one.
 *
 * HOW IT WORKS. Every new page lives under /v2 (app/(v2)/v2/...). A visitor
 * never sees a /v2 address. A real address is REWRITTEN to its /v2 twin (the
 * address bar does not change) in two cases only, by two separate mechanisms:
 *
 *   1. PREVIEW, in middleware.ts. The browser holds a signed `pvs_ui_v2`
 *      cookie, set from /admin/site/preview by a signed-in staff member.
 *      That device sees every twin, finished or not. middleware.ts only RUNS
 *      for a request that carries that cookie (or asks for /v2 directly): an
 *      ordinary visitor's request never reaches it.
 *   2. SWITCHED ON FOR EVERYONE, at build time. When the environment variable
 *      PVS_UI_V2 is "on", next.config.js adds one rewrite per twin marked
 *      `ready: true` (v2SwitchRewrites below). A twin still marked
 *      `ready: false` keeps serving the current page, so turning the switch
 *      on can never put a half-built page in front of a customer. No code
 *      runs per request for this either: it is a routing table.
 *
 * With neither, every address serves exactly what it serves today, and a
 * direct visit to /v2/... answers 404.
 *
 * This file is PURE and has no imports: middleware loads it (Edge runtime:
 * Web Crypto only, no database, no next/headers) and so does next.config.js
 * (plain Node). Keep it that way, and keep it to syntax Node can strip
 * (no enums, no namespaces).
 * Why there is no database switch: docs/decisions/web-foundation.md.
 */

/** HttpOnly, signed. Its presence alone means nothing; the signature is checked. */
export const UI_V2_COOKIE = "pvs_ui_v2";
/** Readable by the page, unsigned. Only tells the Preview badge to show. Grants nothing. */
export const UI_V2_BADGE_COOKIE = "pvs_ui_v2_badge";
/** Where the new pages live. */
export const V2_PREFIX = "/v2";
/** A preview lasts 30 days on a device, then the button is pressed again. */
export const PREVIEW_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
/**
 * A response header set ONLY by middleware.ts, saying what it decided:
 * "preview", "pass" or "not-found". Its absence on a response proves the
 * middleware did not run for that request.
 */
export const UI_V2_HEADER = "x-pvs-ui-v2";
/** An address no route answers: rewriting to it serves the site's own 404 page. */
export const V2_NOT_FOUND_PATH = "/_pvs-ui-v2-not-found";

export type V2Twin = {
  /** The page that replaces it. Always under /v2. */
  to: `/v2${string}`;
  /**
   * false: preview devices only. true: also served to everyone once
   * PVS_UI_V2 is on. Set true only when the page is finished: same title,
   * description and structured data as the page it replaces, and a quote or
   * contact form on it really creates the lead.
   */
  ready: boolean;
};

/**
 * THE list of pages that have a new version. Add one line per page you build.
 * A page not listed here always serves the current design.
 *
 * Keys are real public addresses. A key ending in "/*" covers every address
 * below it ("/services/*" covers /services/window-cleaning) and its `to` must
 * end in "/*" too; the new route then has to answer ALL of those addresses.
 * tests/ui-v2.test.ts checks that every `to` has a page file.
 */
export const V2_TWINS: Record<string, V2Twin> = {
  "/": { to: "/v2", ready: false },
  "/quote": { to: "/v2/quote", ready: false },
  "/services": { to: "/v2/services", ready: false },
  // One line per service, not "/services/*", so each can be switched on alone.
  // The service-in-a-town pages below them have their own lines further down.
  // tests/v2-site.test.ts checks this list against lib/content/services.ts.
  "/services/lawn-mowing": { to: "/v2/services/lawn-mowing", ready: false },
  "/services/landscaping-services": { to: "/v2/services/landscaping-services", ready: false },
  "/services/hedge-trimming": { to: "/v2/services/hedge-trimming", ready: false },
  "/services/spring-cleanup": { to: "/v2/services/spring-cleanup", ready: false },
  "/services/fall-cleanup": { to: "/v2/services/fall-cleanup", ready: false },
  "/services/aeration": { to: "/v2/services/aeration", ready: false },
  "/services/dethatching": { to: "/v2/services/dethatching", ready: false },
  "/services/overseeding": { to: "/v2/services/overseeding", ready: false },
  "/services/property-maintenance": { to: "/v2/services/property-maintenance", ready: false },
  "/services/window-cleaning": { to: "/v2/services/window-cleaning", ready: false },
  "/services/gutter-cleaning": { to: "/v2/services/gutter-cleaning", ready: false },
  "/services/pressure-washing": { to: "/v2/services/pressure-washing", ready: false },
  "/services/house-washing": { to: "/v2/services/house-washing", ready: false },
  "/services/property-touch-ups": { to: "/v2/services/property-touch-ups", ready: false },
  "/services/junk-removal": { to: "/v2/services/junk-removal", ready: false },
  "/services/property-cleanouts": { to: "/v2/services/property-cleanouts", ready: false },
  "/services/snow-removal": { to: "/v2/services/snow-removal", ready: false },
  "/services/seasonal-snow-contract": { to: "/v2/services/seasonal-snow-contract", ready: false },
  "/services/walkway-clearing": { to: "/v2/services/walkway-clearing", ready: false },
  "/contact": { to: "/v2/contact", ready: false },
  "/service-areas": { to: "/v2/service-areas", ready: false },
  "/service-areas/*": { to: "/v2/service-areas/*", ready: false },
  "/faq": { to: "/v2/faq", ready: false },
  "/about": { to: "/v2/about", ready: false },
  "/winter-packages": { to: "/v2/winter-packages", ready: false },
  "/our-work": { to: "/v2/our-work", ready: false },
  "/our-work/*": { to: "/v2/our-work/*", ready: false },
  // A service in a town ("/services/window-cleaning/petawawa"): one "/*" line per
  // service. A single "/services/*" would also cover the 19 service pages above,
  // so switching the town pages on would switch those on too.
  "/services/lawn-mowing/*": { to: "/v2/services/lawn-mowing/*", ready: false },
  "/services/landscaping-services/*": { to: "/v2/services/landscaping-services/*", ready: false },
  "/services/hedge-trimming/*": { to: "/v2/services/hedge-trimming/*", ready: false },
  "/services/spring-cleanup/*": { to: "/v2/services/spring-cleanup/*", ready: false },
  "/services/fall-cleanup/*": { to: "/v2/services/fall-cleanup/*", ready: false },
  "/services/aeration/*": { to: "/v2/services/aeration/*", ready: false },
  "/services/dethatching/*": { to: "/v2/services/dethatching/*", ready: false },
  "/services/overseeding/*": { to: "/v2/services/overseeding/*", ready: false },
  "/services/property-maintenance/*": { to: "/v2/services/property-maintenance/*", ready: false },
  "/services/window-cleaning/*": { to: "/v2/services/window-cleaning/*", ready: false },
  "/services/gutter-cleaning/*": { to: "/v2/services/gutter-cleaning/*", ready: false },
  "/services/pressure-washing/*": { to: "/v2/services/pressure-washing/*", ready: false },
  "/services/house-washing/*": { to: "/v2/services/house-washing/*", ready: false },
  "/services/property-touch-ups/*": { to: "/v2/services/property-touch-ups/*", ready: false },
  "/services/junk-removal/*": { to: "/v2/services/junk-removal/*", ready: false },
  "/services/property-cleanouts/*": { to: "/v2/services/property-cleanouts/*", ready: false },
  "/services/snow-removal/*": { to: "/v2/services/snow-removal/*", ready: false },
  "/services/seasonal-snow-contract/*": { to: "/v2/services/seasonal-snow-contract/*", ready: false },
  "/services/walkway-clearing/*": { to: "/v2/services/walkway-clearing/*", ready: false },
};

/** "/quote/" and "/quote" are the same page; "/" stays "/". */
function normalize(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith("/")) return pathname.replace(/\/+$/, "") || "/";
  return pathname || "/";
}

/** True for /v2 and everything under it (but not /v2x or the private /v/ links). */
export function isV2Path(pathname: string): boolean {
  const p = normalize(pathname);
  return p === V2_PREFIX || p.startsWith(`${V2_PREFIX}/`);
}

/**
 * The real address a /v2 address stands for: /v2/quote is /quote, /v2 is /.
 * Other addresses come back unchanged. Use it wherever a new page reads the
 * current address (active menu item, canonical link): a page is built at its
 * /v2 address and shown at its real one, and both must give the same answer.
 */
export function canonicalPath(pathname: string): string {
  const p = normalize(pathname);
  if (!isV2Path(p)) return p;
  return p.slice(V2_PREFIX.length) || "/";
}

/** Folders that are never part of the public marketing site. */
const NEVER_TWINNED = [
  "/admin",
  "/api",
  "/account",
  "/crew",
  "/portal",
  "/_next",
  // Secret-link pages: a client's quote, visit summary, payment, hub.
  "/q",
  "/v",
  "/pay",
  "/hub",
];

/**
 * True for an address the new design is allowed to take over. Staff, crew and
 * customer areas, the API, secret-link pages and files are never touched,
 * whatever V2_TWINS says.
 */
export function isMarketingPath(pathname: string): boolean {
  const p = normalize(pathname);
  if (!p.startsWith("/")) return false;
  if (isV2Path(p)) return false;
  for (const prefix of NEVER_TWINNED) {
    if (p === prefix || p.startsWith(`${prefix}/`)) return false;
  }
  // A file: /robots.txt, /sitemap.xml, /images/logo.png, /icon.png.
  const last = p.slice(p.lastIndexOf("/") + 1);
  if (last.includes(".")) return false;
  return true;
}

/** The twin for a real address, or null when the page has no new version. */
export function v2TwinFor(
  pathname: string,
  twins: Record<string, V2Twin> = V2_TWINS
): V2Twin | null {
  const p = normalize(pathname);
  if (!isMarketingPath(p)) return null;
  const exact = Object.prototype.hasOwnProperty.call(twins, p) ? twins[p] : undefined;
  if (exact) return exact;
  for (const [key, twin] of Object.entries(twins)) {
    if (!key.endsWith("/*") || !twin.to.endsWith("/*")) continue;
    const prefix = key.slice(0, -1); // "/services/"
    if (p.length > prefix.length && p.startsWith(prefix)) {
      const to = `${twin.to.slice(0, -1)}${p.slice(prefix.length)}` as `/v2${string}`;
      return { to, ready: twin.ready };
    }
  }
  return null;
}

/** The site-wide switch. Only the exact word "on" turns it on. */
export function isUiV2SwitchOn(value: string | undefined = process.env.PVS_UI_V2): boolean {
  return (value ?? "").trim().toLowerCase() === "on";
}

export type UiV2Decision =
  /** Serve what the address serves today. */
  | { action: "pass" }
  /** Serve the new page at the same address (a preview device). */
  | { action: "rewrite"; to: string }
  /** A /v2 address opened without a preview: it does not exist. */
  | { action: "not-found" };

/**
 * What middleware does with one request. Pure, and tests/ui-v2.test.ts walks
 * every case. The site-wide switch is not here: it is a build-time routing
 * table (v2SwitchRewrites), so it needs no code per request.
 */
export function decideUiV2(input: {
  pathname: string;
  /** The preview cookie was present AND its signature and expiry are good. */
  previewValid: boolean;
  twins?: Record<string, V2Twin>;
}): UiV2Decision {
  const { pathname, previewValid } = input;

  // /v2 addresses are private. Only a preview device may open one directly
  // (that is how the kit gallery at /v2/kit is reached). With the switch on,
  // everyone gets the new pages at their REAL addresses, never at /v2.
  if (isV2Path(pathname)) {
    return previewValid ? { action: "pass" } : { action: "not-found" };
  }
  if (!previewValid) return { action: "pass" };

  const twin = v2TwinFor(pathname, input.twins ?? V2_TWINS);
  return twin ? { action: "rewrite", to: twin.to } : { action: "pass" };
}

// ---- Switched on for everyone -------------------------------------------------

/** One entry of Next's `rewrites()` list. */
export type V2Rewrite = { source: string; destination: string };

/**
 * The routing table for "on for everyone": one rewrite per FINISHED twin,
 * and nothing at all unless PVS_UI_V2 is "on". next.config.js returns this
 * under `beforeFiles`, so it is fixed when the site is built (the switch needs
 * a deploy) and costs nothing per request.
 *
 *   "/quote"      -> { source: "/quote", destination: "/v2/quote" }
 *   "/services/*" -> { source: "/services/:path+", destination: "/v2/services/:path+" }
 *
 * A twin that is not ready, does not point under /v2, or names an address
 * the new design may never take (dashboard, API, files...) is left out.
 */
export function v2SwitchRewrites(
  value: string | undefined = process.env.PVS_UI_V2,
  twins: Record<string, V2Twin> = V2_TWINS
): V2Rewrite[] {
  if (!isUiV2SwitchOn(value)) return [];
  const out: V2Rewrite[] = [];
  for (const [key, twin] of Object.entries(twins)) {
    if (!twin || twin.ready !== true) continue;
    const wild = key.endsWith("/*");
    if (wild !== twin.to.endsWith("/*")) continue;
    const from = wild ? key.slice(0, -2) : normalize(key);
    const to = wild ? twin.to.slice(0, -2) : normalize(twin.to);
    // Plain addresses only: nothing Next would read as a pattern.
    if (!/^\/[A-Za-z0-9/_-]*$/.test(from) || !/^\/[A-Za-z0-9/_-]*$/.test(to)) continue;
    if (!isV2Path(to)) continue;
    if (wild) {
      if (from === "" || !isMarketingPath(`${from}/x`)) continue;
      out.push({ source: `${from}/:path+`, destination: `${to}/:path+` });
    } else {
      if (!isMarketingPath(from)) continue;
      out.push({ source: from, destination: to });
    }
  }
  return out;
}

// ---- Preview cookie ---------------------------------------------------------

/**
 * The key that signs the preview cookie: the same one that signs the staff
 * cookie (ADMIN_SESSION_SECRET, else ADMIN_PASSWORD; see lib/admin-session.ts
 * and lib/secret-fallback.ts). Read here again, not imported, because
 * lib/admin-session.ts reaches the database and middleware cannot load that.
 * The signed text starts with a different word ("pvs-ui-v2."), so a preview
 * cookie can never pass as a staff cookie or the other way round.
 */
export function previewSecret(
  env: Record<string, string | undefined> = process.env
): string {
  return (env.ADMIN_SESSION_SECRET ?? "").trim() || (env.ADMIN_PASSWORD ?? "").trim();
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Constant-time comparison, so a wrong signature leaks nothing by timing. */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** A signed preview token, `<expiry ms>.<signature>`. Throws when no key is set. */
export async function createPreviewToken(
  secret: string,
  now: number = Date.now(),
  ttlMs: number = PREVIEW_MAX_AGE_SECONDS * 1000
): Promise<string> {
  if (!secret) throw new Error("No signing key: set ADMIN_SESSION_SECRET (or ADMIN_PASSWORD).");
  const exp = Math.floor(now + ttlMs);
  return `${exp}.${await hmacHex(secret, `pvs-ui-v2.${exp}`)}`;
}

/** True only for an unexpired token signed with this key. Never throws. */
export async function verifyPreviewToken(
  token: string | undefined | null,
  secret: string,
  now: number = Date.now()
): Promise<boolean> {
  try {
    if (!token || !secret) return false;
    const parts = token.split(".");
    if (parts.length !== 2) return false;
    const [expStr, sig] = parts;
    if (!/^\d{1,16}$/.test(expStr) || !/^[0-9a-f]{64}$/.test(sig)) return false;
    if (Number(expStr) < now) return false;
    return timingSafeEqual(sig, await hmacHex(secret, `pvs-ui-v2.${expStr}`));
  } catch {
    return false;
  }
}

/**
 * The whole middleware decision for one request, cookie check included.
 * Any failure (no key, bad cookie, a crypto error) ends in the current
 * design: a preview problem must never take the public site down.
 */
export async function resolveUiV2(input: {
  pathname: string;
  cookie: string | undefined | null;
  secret: string;
  now?: number;
  twins?: Record<string, V2Twin>;
}): Promise<UiV2Decision> {
  const previewValid = input.cookie
    ? await verifyPreviewToken(input.cookie, input.secret, input.now)
    : false;
  return decideUiV2({ pathname: input.pathname, previewValid, twins: input.twins });
}

/**
 * `robots` for the new pages' layout. While the switch is off they are a
 * private preview and must stay out of search engines. Once it is on they ARE
 * the site and must be indexed, so nothing is set and the root layout's
 * "index, follow" applies. Read at build time (the switch needs a deploy).
 */
export function v2Robots(
  switchOn: boolean = isUiV2SwitchOn()
): { index: boolean; follow: boolean } | undefined {
  return switchOn ? undefined : { index: false, follow: false };
}

/**
 * The metadata of the new pages' layout. Off: `robots` noindex. On: NO
 * `robots` key at all, so the root layout's "index, follow" is inherited
 * (a key set to undefined would erase it instead).
 */
export function v2LayoutMetadata(
  switchOn: boolean = isUiV2SwitchOn()
): { robots?: { index: boolean; follow: boolean } } {
  const robots = v2Robots(switchOn);
  return robots ? { robots } : {};
}
