import { getSession } from "@/lib/auth";
import type { Actor } from "./activity";

/**
 * Who may do what in the CRM.
 *
 *   owner   everything, including settings, module switches, imports, exports
 *           of the whole client list, archiving and (later) reports.
 *   office  the day-to-day: clients, properties, notes, files, and in later
 *           phases requests, quotes, jobs, the schedule, the inbox, invoices.
 *
 * Crew leads and crew never reach /admin; they use /crew with their PIN and
 * see only their own crew's day (lib/crew-app.ts).
 */

export type CrmLevel = "office" | "owner";
export type CrmActor = Actor & { kind: "owner" | "office"; email: string | null };

export async function getCrmActor(): Promise<CrmActor | null> {
  const session = await getSession();
  if (!session) return null;
  return { name: session.name, kind: session.staffRole, email: session.email };
}

/** Throws unless a staff member with at least `level` is signed in. */
export async function requireCrm(level: CrmLevel = "office"): Promise<CrmActor> {
  const actor = await getCrmActor();
  if (!actor) throw new Error("Not authenticated");
  if (level === "owner" && actor.kind !== "owner") {
    throw new Error("Only an owner sign-in can do this");
  }
  return actor;
}

export function isOwner(actor: CrmActor | null): boolean {
  return actor?.kind === "owner";
}
