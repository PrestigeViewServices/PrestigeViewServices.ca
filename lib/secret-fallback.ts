/**
 * One loud line in the server log when a sign-in cookie is being signed with
 * the admin password because its own signing variable is not set.
 *
 * WHY IT MATTERS. The staff, customer and crew cookies are each signed with a
 * key. With ADMIN_SESSION_SECRET unset, that key is ADMIN_PASSWORD itself. So
 * the password is doing two jobs, and changing it signs everyone out at once
 * (staff, crews in the field, and customers too unless CUSTOMER_SESSION_SECRET
 * is set). It also means a leaked password is a leaked signing key.
 *
 * WHY THIS ONLY WARNS. Removing the fallback would sign everyone out the
 * moment it deployed, and with no ADMIN_SESSION_SECRET set it would leave
 * nothing to sign the owner's cookie with: a lockout. Setting the variable is
 * a decision for the owner, at a quiet time. Until then sign-in works exactly
 * as before; this only makes the situation visible.
 *
 * The line names the missing VARIABLE. It never prints a value. It is written
 * once per cookie kind per server process, not once per request.
 */

export type SignedCookieKind = "staff" | "customer" | "crew";

const MISSING: Record<SignedCookieKind, string> = {
  staff: "ADMIN_SESSION_SECRET",
  crew: "ADMIN_SESSION_SECRET",
  customer: "CUSTOMER_SESSION_SECRET (or ADMIN_SESSION_SECRET)",
};

const told = new Set<SignedCookieKind>();

export function noteSigningKeyFallback(
  kind: SignedCookieKind,
  log: (line: string) => void = (line) => console.warn(line)
): void {
  if (told.has(kind)) return;
  told.add(kind);
  try {
    log(
      `[security] ${MISSING[kind]} is not set, so ${kind} sign-in cookies are signed with ADMIN_PASSWORD. ` +
        `Sign-in still works. Set the variable to a long random value at a quiet time ` +
        `(everyone signs in again once); until then, changing ADMIN_PASSWORD signs everyone out.`
    );
  } catch {
    // A logger that throws must never break sign-in.
  }
}
