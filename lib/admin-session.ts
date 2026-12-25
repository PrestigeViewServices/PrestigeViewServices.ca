import { cookies } from "next/headers";
import { noteSigningKeyFallback } from "./secret-fallback";
import { findAdminCredentialByEmail } from "./admin-credentials";
import { verifyPassword } from "./customer-auth";

/**
 * Internal admin authentication — no external auth service.
 *
 * There are two ways in, and both are ours:
 *
 *  1. A dashboard sign-in stored in Postgres (AdminCredential). Any number
 *     of these can exist; each has its own email and scrypt password hash,
 *     and they are created/changed from /admin/account or `npm run admin`.
 *
 *  2. The RECOVERY login: ADMIN_EMAIL + ADMIN_PASSWORD from the environment.
 *     This works ALWAYS — even when database rows exist, and even when
 *     Postgres is unreachable. It is the way back in after a forgotten
 *     password or a database outage, which is exactly the failure this
 *     dashboard cannot afford. Rotate ADMIN_PASSWORD in Vercel to revoke it.
 *
 * A signed, expiring token in an httpOnly cookie keeps the session alive;
 * the signature is an HMAC-SHA256 over the expiry timestamp using
 * ADMIN_SESSION_SECRET (falls back to ADMIN_PASSWORD so one env var is
 * enough to get started).
 *
 * Uses Web Crypto only, no Node-specific imports, so the helpers stay
 * portable across runtimes.
 *
 * NO CROSS-GRANT. Signing into the customer portal (/account) must NEVER
 * hand out an admin session, however well the emails match. The two use
 * different secrets, and /account sign-up is self-serve with no email
 * verification — so anyone who typed an admin's address into the sign-up
 * form would have walked straight into the dashboard.
 *
 * The admin cookie is set in exactly two places:
 *   POST /api/admin/login   email and password, as above.
 *   POST /api/admin/sso     the hand-over from the PVS Dispatch app, added at
 *                           the owner's request so the dashboard opens inside
 *                           that app. It is the one deliberate exception, and
 *                           it is not a match on emails: the Dispatch session
 *                           is checked with Dispatch's own sign-in server and
 *                           only its "admin" access level gets in. Dispatch
 *                           has no self-serve sign-up. See lib/dispatch-sso.ts.
 * Do not add a third.
 */

export const ADMIN_COOKIE = "pvs_admin";

/** 30 days — long enough that the owner isn't re-typing the password weekly. */
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;

/** Env values arrive from dashboards and CLIs that love to append stray
 * newlines — always read them trimmed so auth never fails on whitespace. */
function envTrimmed(name: string): string {
  return (process.env[name] ?? "").trim();
}

/**
 * Whether the admin login is usable at all. Stays synchronous because
 * verifyAdminToken() runs on every admin request and must not hit the DB.
 * ADMIN_SESSION_SECRET counts on its own so the owner can eventually drop
 * ADMIN_PASSWORD once database sign-ins are set.
 */
export function isAdminAuthConfigured(): boolean {
  return Boolean(
    envTrimmed("ADMIN_PASSWORD") || envTrimmed("ADMIN_SESSION_SECRET")
  );
}

/**
 * What the deployment actually has configured, for the signed-out login
 * screen. Booleans and a MASKED email only — never a value, never a hash.
 *
 * This exists because "wrong email or password" is indistinguishable from
 * "the environment variable never got set", and the owner has no server
 * logs on a phone at the side of a road. It reveals nothing an attacker can
 * use: that admin auth is configured at all is already visible from the
 * login form existing.
 */
export type AdminAuthDiagnostics = {
  hasPassword: boolean;
  hasEmail: boolean;
  hasSessionSecret: boolean;
  /** e.g. "g***@o***.com" — enough to recognise, not enough to target. */
  maskedEmail: string | null;
};

export function adminAuthDiagnostics(): AdminAuthDiagnostics {
  const email = envTrimmed("ADMIN_EMAIL");
  return {
    hasPassword: Boolean(envTrimmed("ADMIN_PASSWORD")),
    hasEmail: Boolean(email),
    hasSessionSecret: Boolean(envTrimmed("ADMIN_SESSION_SECRET")),
    maskedEmail: email ? maskEmail(email) : null,
  };
}

/** "owner@example.com" -> "o***@e***.com" */
function maskEmail(email: string): string {
  const at = email.indexOf("@");
  if (at < 1) return "***";
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  const dot = domain.lastIndexOf(".");
  const host = dot > 0 ? domain.slice(0, dot) : domain;
  const tld = dot > 0 ? domain.slice(dot) : "";
  return `${local[0]}***@${host[0] ?? "*"}***${tld}`;
}

/** True when the env recovery login is usable (both halves present). */
export function isRecoveryLoginConfigured(): boolean {
  return Boolean(envTrimmed("ADMIN_PASSWORD"));
}

/**
 * The owner's login email (ADMIN_EMAIL). Used by the RECOVERY path only;
 * database sign-ins carry their own emails.
 */
export async function checkAdminEmail(candidate: string): Promise<boolean> {
  const expected = envTrimmed("ADMIN_EMAIL");
  if (!expected) return true; // email not enforced until configured
  return candidate.trim().toLowerCase() === expected.toLowerCase();
}

/**
 * The key that signs the staff cookie: ADMIN_SESSION_SECRET, and when that is
 * not set, ADMIN_PASSWORD. The fallback is kept on purpose (see
 * lib/secret-fallback.ts); using it is said once in the server log.
 */
function sessionSecret(): string {
  const own = envTrimmed("ADMIN_SESSION_SECRET");
  if (own) return own;
  const password = envTrimmed("ADMIN_PASSWORD");
  if (password) noteSigningKeyFallback("staff");
  return password;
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

/** Constant-time string comparison to avoid leaking prefix matches. */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/** Why a login attempt failed, so the UI can say something useful. */
export type AdminLoginResult =
  | { ok: true; via: "database" | "recovery"; email: string }
  | { ok: false; reason: "bad-credentials" | "not-configured" };

/**
 * The full login check.
 *
 * Order matters, and it is deliberately forgiving:
 *   1. If a stored sign-in owns this email, its own hash decides.
 *   2. Otherwise (or if that password was wrong), the env recovery login
 *      gets a turn: ADMIN_EMAIL + ADMIN_PASSWORD.
 *
 * Step 2 running even when step 1 exists is what makes a lockout
 * impossible: a database row can never shut the owner out of his own site.
 */
export async function checkAdminLogin(
  email: string,
  password: string
): Promise<AdminLoginResult> {
  if (!isAdminAuthConfigured()) return { ok: false, reason: "not-configured" };

  const clean = email.trim().toLowerCase();

  const row = await findAdminCredentialByEmail(clean);
  if (row) {
    const ok = await verifyPassword(password, row.passwordHash).catch(
      () => false
    );
    if (ok) return { ok: true, via: "database", email: row.email };
  }

  // Recovery login — always available, database or no database.
  const [emailOk, passwordOk] = await Promise.all([
    checkAdminEmail(clean),
    checkEnvPassword(password),
  ]);
  if (emailOk && passwordOk) {
    return { ok: true, via: "recovery", email: clean };
  }

  return { ok: false, reason: "bad-credentials" };
}

/** Compares against ADMIN_PASSWORD without leaking length via timing. */
async function checkEnvPassword(candidate: string): Promise<boolean> {
  const expected = envTrimmed("ADMIN_PASSWORD");
  if (!expected) return false;
  // Hash both sides first so comparison length never depends on the secret.
  const [a, b] = await Promise.all([
    hmacHex("pvs-pw-check", candidate),
    hmacHex("pvs-pw-check", expected),
  ]);
  return timingSafeEqual(a, b);
}

function toHex(text: string): string {
  return Array.from(new TextEncoder().encode(text))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function fromHex(hex: string): string | null {
  if (!/^(?:[0-9a-f]{2})+$/.test(hex)) return null;
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/**
 * Creates a signed session token valid for SESSION_MS.
 *
 * Two shapes, both accepted by readAdminToken():
 *   `<exp>.<sig>`              the original, anonymous token
 *   `<exp>.<emailHex>.<sig>`   carries WHICH sign-in this is, so the CRM
 *                              activity log can say who changed what and
 *                              office sign-ins can be limited.
 * The email is signed with the rest, so it cannot be swapped for another.
 */
export async function createAdminToken(
  who?: string,
  ttlMs: number = SESSION_MS
): Promise<string> {
  const exp = Date.now() + Math.min(Math.max(ttlMs, 60_000), SESSION_MS);
  const email = (who ?? "").trim().toLowerCase();
  if (email) {
    const id = toHex(email);
    const sig = await hmacHex(sessionSecret(), `pvs-admin.${exp}.${id}`);
    return `${exp}.${id}.${sig}`;
  }
  const sig = await hmacHex(sessionSecret(), `pvs-admin.${exp}`);
  return `${exp}.${sig}`;
}

/**
 * Verifies a token's signature and expiry. Returns null when invalid,
 * otherwise the sign-in email it carries (null for an original-style token,
 * which is treated as the owner).
 */
export async function readAdminToken(
  token: string
): Promise<{ email: string | null } | null> {
  if (!isAdminAuthConfigured()) return null;
  const parts = token.split(".");
  if (parts.length !== 2 && parts.length !== 3) return null;
  const expStr = parts[0];
  const sig = parts[parts.length - 1];
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Date.now()) return null;
  if (parts.length === 2) {
    const expected = await hmacHex(sessionSecret(), `pvs-admin.${expStr}`);
    return timingSafeEqual(sig, expected) ? { email: null } : null;
  }
  const id = parts[1];
  const expected = await hmacHex(sessionSecret(), `pvs-admin.${expStr}.${id}`);
  if (!timingSafeEqual(sig, expected)) return null;
  const email = fromHex(id);
  return email ? { email } : null;
}

/** Verifies a token's signature and expiry. */
export async function verifyAdminToken(token: string): Promise<boolean> {
  return (await readAdminToken(token)) !== null;
}

/**
 * True when the current request carries a validly SIGNED, unexpired cookie.
 * That is all it knows: it does not know whether the sign-in behind the
 * cookie was removed since. To decide whether someone may come in, use
 * getSession() in lib/auth.ts, never this.
 */
export async function hasAdminSession(): Promise<boolean> {
  const store = await cookies();
  const token = store.get(ADMIN_COOKIE)?.value;
  if (!token) return false;
  return verifyAdminToken(token);
}

/**
 * The signed-in dashboard session, or null. `email` is null for sessions
 * created before sign-ins were recorded in the token.
 */
export async function getAdminSession(): Promise<{ email: string | null } | null> {
  const store = await cookies();
  const token = store.get(ADMIN_COOKIE)?.value;
  if (!token) return null;
  return readAdminToken(token);
}

export const ADMIN_SESSION_MAX_AGE_SECONDS = SESSION_MS / 1000;

/**
 * Writes the admin session cookie. Called by the login route and by the
 * Dispatch hand-over, which passes a shorter life (`ttlMs`) so access given
 * through another app's sign-in is re-checked often.
 */
export async function setAdminSessionCookie(
  who?: string,
  ttlMs: number = SESSION_MS
): Promise<void> {
  const life = Math.min(Math.max(ttlMs, 60_000), SESSION_MS);
  const token = await createAdminToken(who, life);
  const store = await cookies();
  store.set(ADMIN_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Math.floor(life / 1000),
  });
}
