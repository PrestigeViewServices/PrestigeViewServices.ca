import { cache } from "react";
import type { Role } from "./roles";
import { getAdminSession, isAdminAuthConfigured } from "./admin-session";
import type { PrismaClient } from "@prisma/client";
import { adminAccountLookup, type AdminAccountLookup, type AdminAccountRole } from "./admin-credentials";
import { getDb } from "./db";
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

/**
 * Decides whether a signed cookie still lets its holder in, and as what.
 * Returns null for "no longer allowed". Pure, so it can be tested directly.
 *
 * A cookie is good for 30 days and only proves "this email signed in once".
 * It cannot know that the sign-in was removed since. So every request asks
 * the database (adminAccountLookup) and decides here:
 *
 *   stored sign-in found            its own role (owner or office).
 *   database could not be asked     owner, as before. An outage or a missing
 *                                   migration must never lock the owner out.
 *   no stored sign-in has the email:
 *     it is ADMIN_EMAIL             owner. This is the recovery login, which
 *                                   has no row by design.
 *     ADMIN_EMAIL is not set        owner. The recovery login then accepts
 *                                   ANY email with ADMIN_PASSWORD, so a
 *                                   removed sign-in cannot be told apart
 *                                   from the owner. Set ADMIN_EMAIL to close
 *                                   this; the login screen shows whether it
 *                                   is set.
 *     anything else                 null. The sign-in was removed (or its
 *                                   email changed): the old cookie is dead.
 *
 * Before this check, that last case resolved to OWNER: removing an office
 * sign-in quietly promoted its still-valid cookie to full access.
 */
export function staffAccessFor(
  email: string | null,
  found: AdminAccountLookup,
  recoveryEmail: string = process.env.ADMIN_EMAIL ?? ""
): { role: AdminAccountRole; name: string | null } | null {
  if (found.found === "row") return { role: found.role, name: found.name };
  const owner = { role: "owner" as const, name: null };
  // Cookies from before sign-ins were recorded carry no email. They are the owner's.
  const clean = (email ?? "").trim().toLowerCase();
  if (!clean || found.found === "unknown") return owner;
  const recovery = recoveryEmail.trim().toLowerCase();
  if (!recovery || clean === recovery) return owner;
  return null;
}

/** The session a signed-in identity resolves to right now, or null. `email` is what the cookie carries. */
export async function sessionForIdentity(
  email: string | null,
  db: PrismaClient | null = getDb()
): Promise<Session | null> {
  // A session handed over from the PVS Dispatch app belongs to a Dispatch
  // admin, which is the owner level. It has no stored sign-in to look up.
  const fromDispatch = dispatchUsername(email);
  const profile = fromDispatch
    ? { role: "owner" as const, name: `${fromDispatch} (PVS Dispatch)` }
    : staffAccessFor(email, await adminAccountLookup(email, db));
  if (!profile) return null;
  const staffRole = profile.role;
  return {
    userId: "internal-admin",
    role: staffRole === "office" ? "admin" : "ultimate_admin",
    email,
    name: profile.name || email || "Owner",
    staffRole,
  };
}

/** The current STAFF session, or null. Cached per request. */
export const getSession = cache(async (): Promise<Session | null> => {
  if (!isAdminAuthConfigured()) return null;
  const admin = await getAdminSession();
  if (!admin) return null;
  return sessionForIdentity(admin.email);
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
