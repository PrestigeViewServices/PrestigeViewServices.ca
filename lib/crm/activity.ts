import type { PrismaClient } from "@prisma/client";

/**
 * CRM activity log: who changed what, when, in one plain-English line.
 *
 * Rows go in the existing ActivityLog table. `actorId` (a foreign key to the
 * old User table) stays null; the CRM records the actor by name and kind.
 */

export type ActorKind = "owner" | "office" | "crew" | "client" | "system";
export type Actor = { name: string; kind: ActorKind };

export const SYSTEM_ACTOR: Actor = { name: "System", kind: "system" };
export const JOBBER_ACTOR: Actor = { name: "Jobber import", kind: "system" };

export type EntityRef = { entityType: string; entityId: string };

/** Append one entry. Never throws into the caller's critical path. */
export async function logCrm(
  db: PrismaClient,
  actor: Actor,
  ref: EntityRef,
  action: string,
  summary: string,
  meta?: Record<string, unknown>
): Promise<void> {
  try {
    await db.activityLog.create({
      data: {
        entityType: ref.entityType,
        entityId: ref.entityId,
        action,
        summary: summary.slice(0, 500),
        actorName: actor.name.slice(0, 120),
        actorKind: actor.kind,
        meta: meta as object | undefined,
      },
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("[crm] activity log failed", err);
  }
}

/** Newest-first log for one record plus related records (e.g. a client and its properties). */
export async function activityFor(
  db: PrismaClient,
  refs: EntityRef[],
  take = 50
) {
  if (!refs.length) return [];
  return db.activityLog.findMany({
    where: {
      OR: refs.map((r) => ({ entityType: r.entityType, entityId: r.entityId })),
    },
    orderBy: { createdAt: "desc" },
    take,
    select: {
      id: true,
      entityType: true,
      entityId: true,
      action: true,
      summary: true,
      actorName: true,
      actorKind: true,
      createdAt: true,
    },
  });
}

function show(v: unknown): string {
  if (v === null || v === undefined || v === "") return "blank";
  if (Array.isArray(v)) return v.length ? v.join(", ") : "none";
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v);
  return s.length > 60 ? `${s.slice(0, 57)}...` : s;
}

function same(a: unknown, b: unknown): boolean {
  const blank = (v: unknown) => v === null || v === undefined || v === "";
  if (blank(a) && blank(b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && [...a].sort().join("\u0000") === [...b].sort().join("\u0000");
  }
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  return a === b;
}

/**
 * PURE. Compares the labelled fields of two versions of a record and returns
 * one line per change: "Phone: 613-555-0101 to 613-555-0199". Fields marked
 * secret say only that they changed (gate codes do not belong in a log).
 */
export function describeChanges<T extends Record<string, unknown>>(
  before: T,
  after: Partial<T>,
  labels: Partial<Record<keyof T, string>>,
  secret: (keyof T)[] = []
): string[] {
  const out: string[] = [];
  for (const key of Object.keys(labels) as (keyof T)[]) {
    if (!(key in after)) continue;
    const a = before[key];
    const b = after[key];
    if (same(a, b)) continue;
    const label = labels[key] as string;
    out.push(
      secret.includes(key) ? `${label} changed` : `${label}: ${show(a)} to ${show(b)}`
    );
  }
  return out;
}
