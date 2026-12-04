/**
 * The PVS Dispatch app can show the admin pages inside itself, so the owner
 * works from one app instead of switching to the website.
 *
 * Three things make that possible, and each is limited to the one address
 * the Dispatch app is served from (DISPATCH_APP_ORIGIN):
 *
 *  1. Framing. next.config.js lets that address, and nobody else, put /admin
 *     pages in a frame. Every other page of the site still refuses frames.
 *  2. Embedded mode. Inside the frame the admin drops its own side menu (the
 *     Dispatch menu takes its place) and tells the app which page is open.
 *  3. One sign-in. POST /api/admin/sso accepts a Dispatch session, checks it
 *     with Dispatch's own sign-in server, and only for the Dispatch "admin"
 *     access level starts a dashboard session (lib/dispatch-sso.ts).
 *
 * This file holds the small shared pieces and has no server-only imports,
 * so client components can use it too.
 */

/** Where the Dispatch app lives. Must match next.config.js, which reads the same variable. */
export const DISPATCH_APP_ORIGIN = (
  process.env.NEXT_PUBLIC_DISPATCH_APP_ORIGIN || "https://app.prestigeviewservices.ca"
).replace(/\/+$/, "");

/**
 * A session started from Dispatch records who it was as "dispatch:<username>"
 * where a normal sign-in records an email. The colon keeps it from ever
 * matching a stored sign-in email.
 */
const PREFIX = "dispatch:";
const USERNAME = /^[a-z0-9._-]{1,40}$/;

export function dispatchIdentity(username: string): string {
  const u = username.trim().toLowerCase();
  return `${PREFIX}${USERNAME.test(u) ? u : "admin"}`;
}

/** The Dispatch username behind a session, or null for a normal sign-in. */
export function dispatchUsername(sessionEmail: string | null | undefined): string | null {
  if (!sessionEmail || !sessionEmail.startsWith(PREFIX)) return null;
  const u = sessionEmail.slice(PREFIX.length);
  return USERNAME.test(u) ? u : null;
}

/**
 * Where to land after the hand-over from Dispatch. Only ever a path under
 * /admin on this site: anything else (another site, another section, a path
 * that climbs out with "..") falls back to the dashboard home.
 */
export function safeAdminPath(raw: unknown): string {
  const s = typeof raw === "string" ? raw : "";
  if (!s || s.length > 300) return "/admin";
  if (!/^\/admin(?:[/?]|$)/.test(s)) return "/admin";
  if (s.includes("//") || s.includes("\\") || s.includes("..") || s.includes("#")) return "/admin";
  // eslint-disable-next-line no-control-regex
  if (/[\u0000- \u007f]/.test(s)) return "/admin";
  return s;
}
