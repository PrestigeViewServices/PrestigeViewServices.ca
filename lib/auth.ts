import { cache } from "react";
import type { Role } from "./roles";
import { getAdminSession, isAdminAuthConfigured } from "./admin-session";
import { adminAccountProfile } from "./admin-credentials";
import { dispatchUsername } from "./dispatch-embed";

/**
 * Server-side auth helpers — fully IN-HOUSE, no external auth service.
 *
 * Two session systems exist, both ours:
 *  - Admin/staff: a dashboard sign-in + signed cookie (lib/admin-session.ts).
 *    An OWNER sign-in resolves to `ultimate_admin`, which passes every role
 *    gate. An OFFICE sign-in resolves to `admin`: the day-to-day dashboard
 *    without sign-in management, CRM settings or reports.
 *  - Customers: Prestige Club member cookie (lib/customer-auth.ts), used
 *    exclusively by /account — customer pages call getMember(), never this.
 */

export type Session = {
  userId: string;
  role: Role;
  /** The sign-in email, when the session records it (older sessions do not). */
  email: string | null;
  /** Name for the activity log: the sign-in's display name, else its email. */
  name: string;
  staffRole: "owner" | "office";
};

/** The current STAFF session, or null. Cached per request. */
export const getSession = cache(async (): Promise<Session | null> => {
  if (!isAdminAuthConfigured()) return null;
  const admin = await getAdminSession();
  if (!admin) return null;
  // A session handed over from the PVS Dispatch app belongs to a Dispatch
  // admin, which is the owner level. It has no stored sign-in to look up.
  const fromDispatch = dispatchUsername(admin.email);
  const profile = fromDispatch
    ? { role: "owner" as const, name: `${fromDispatch} (PVS Dispatch)` }
    : await adminAccountProfile(admin.email);
  const staffRole = profile.role;
  return {
    userId: "internal-admin",
    role: staffRole === "office" ? "admin" : "ultimate_admin",
    email: admin.email,
    name: profile.name || admin.email || "Owner",
    staffRole,
  };
});

/** Throws if the user isn't authenticated or doesn't hold one of the allowed roles. */
export async function requireRole(allowed: Role | Role[]): Promise<Session> {
  const session = await getSession();
  if (!session) throw new Error("Not authenticated");
  const allowList = Array.isArray(allowed) ? allowed : [allowed];
  if (!allowList.includes(session.role)) {
    throw new Error(
      `Forbidden: role ${session.role} not in [${allowList.join(", ")}]`
    );
  }
  return session;
}
