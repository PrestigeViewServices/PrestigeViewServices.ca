import { Prisma, type PrismaClient } from "@prisma/client";
import { logCrm, SYSTEM_ACTOR, type Actor } from "../crm/activity";

/**
 * The crew points ledger.
 *
 * Three rules hold everywhere points are written:
 *   1. One automatic award per thing. A stop pays its photo points once, no
 *      matter how many times it is reopened, re-finished or double-tapped.
 *      The database enforces it (PointEntry.dedupeKey is unique).
 *   2. Nothing is erased. A mistake is voided: the line stays in the ledger,
 *      struck out, with who voided it and why.
 *   3. Every line says who put it there.
 *
 * Only approved, un-voided entries count toward anyone's total.
 */

type Db = PrismaClient;

/** The filter for "entries that count". Use it in every sum. */
export const COUNTED = { status: "approved", voidedAt: null } as const;

export const MAX_MANUAL_POINTS = 500;

const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

function isUniqueClash(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

/**
 * Pays an automatic rule once per `key`. Returns true when points were added,
 * false when the rule is off or this thing was already paid.
 */
export async function awardOnce(
  db: Db,
  input: { autoKey: string; key: string; memberId: string; stopId?: string | null; note?: string | null; date?: string }
): Promise<boolean> {
  const rule = await db.pointRule.findUnique({ where: { autoKey: input.autoKey } });
  if (!rule || !rule.active || rule.points === 0) return false;
  // Entries made before the ledger had dedupe keys: one live award for this
  // rule on this stop is enough.
  if (input.stopId) {
    const old = await db.pointEntry.count({ where: { stopId: input.stopId, ruleId: rule.id, voidedAt: null } });
    if (old > 0) return false;
  }
  try {
    await db.pointEntry.create({
      data: {
        memberId: input.memberId,
        points: rule.points,
        reason: rule.label,
        note: input.note ?? null,
        date: input.date ?? today(),
        ruleId: rule.id,
        stopId: input.stopId ?? null,
        dedupeKey: `${input.autoKey}:${input.key}`,
        awardedByKind: "system",
        awardedByName: "Automatic",
        status: "approved",
        approvedByName: "Automatic",
        approvedAt: new Date(),
      },
    });
    return true;
  } catch (err) {
    // Two taps landed together: the other one already paid it.
    if (isUniqueClash(err)) return false;
    throw err;
  }
}

/**
 * Takes back the automatic points a stop earned, when the stop is reopened.
 * The lines stay in the ledger, voided. Returns how many were voided.
 */
export async function voidStopAwards(db: Db, stopId: string, by: Actor, reason: string): Promise<number> {
  const live = await db.pointEntry.findMany({
    where: { stopId, voidedAt: null, rule: { autoKey: "stop_photo" } },
    select: { id: true, points: true, member: { select: { name: true } } },
  });
  if (!live.length) return 0;
  const now = new Date();
  let n = 0;
  for (const e of live) {
    const done = await db.pointEntry.updateMany({
      where: { id: e.id, voidedAt: null },
      data: { voidedAt: now, voidedByName: by.name.slice(0, 120), voidReason: reason.slice(0, 200), dedupeKey: null },
    });
    if (!done.count) continue;
    n += 1;
    await logCrm(db, by, { entityType: "PointEntry", entityId: e.id }, "voided", `Took back ${e.points} points from ${e.member.name}: ${reason}`);
  }
  return n;
}

export type ManualAward = {
  memberId: string;
  points: number;
  reason: string;
  note?: string | null;
  date?: string;
  ruleId?: string | null;
};

export type PointsResult = { ok: true; id: string } | { ok: false; error: string };

/** A staff member adds or deducts points by hand. Recorded with their name. */
export async function awardManual(db: Db, by: Actor, input: ManualAward): Promise<PointsResult> {
  if (!Number.isInteger(input.points) || input.points === 0) return { ok: false, error: "Points can't be 0." };
  if (Math.abs(input.points) > MAX_MANUAL_POINTS) return { ok: false, error: `One entry can be ${MAX_MANUAL_POINTS} points at most.` };
  const reason = input.reason.trim();
  if (!reason) return { ok: false, error: "Give a reason." };
  const member = await db.crewMember.findUnique({ where: { id: input.memberId }, select: { id: true, name: true, active: true } });
  if (!member || !member.active) return { ok: false, error: "That employee isn't active." };
  if (input.ruleId) {
    const rule = await db.pointRule.findUnique({ where: { id: input.ruleId }, select: { id: true } });
    if (!rule) return { ok: false, error: "That reason no longer exists. Refresh the page." };
  }
  const entry = await db.pointEntry.create({
    data: {
      memberId: member.id,
      points: input.points,
      reason: reason.slice(0, 120),
      note: input.note?.trim().slice(0, 300) || null,
      date: input.date ?? today(),
      ruleId: input.ruleId ?? null,
      awardedByKind: by.kind,
      awardedByName: by.name.slice(0, 120),
      status: "approved",
      approvedByName: by.name.slice(0, 120),
      approvedAt: new Date(),
    },
  });
  await logCrm(db, by, { entityType: "PointEntry", entityId: entry.id }, input.points > 0 ? "awarded" : "deducted", `${input.points > 0 ? "+" : ""}${input.points} to ${member.name}: ${reason}`);
  return { ok: true, id: entry.id };
}

/** Strikes a ledger line out. It stops counting but is never deleted. */
export async function voidPointEntry(db: Db, by: Actor, id: string, reason: string): Promise<PointsResult> {
  const why = reason.trim();
  if (why.length < 3) return { ok: false, error: "Say why this entry is being removed." };
  const entry = await db.pointEntry.findUnique({ where: { id }, select: { id: true, points: true, voidedAt: true, reason: true, member: { select: { name: true } } } });
  if (!entry) return { ok: false, error: "That entry is gone. Refresh the page." };
  if (entry.voidedAt) return { ok: true, id };
  const done = await db.pointEntry.updateMany({
    where: { id, voidedAt: null },
    data: { voidedAt: new Date(), voidedByName: by.name.slice(0, 120), voidReason: why.slice(0, 200), dedupeKey: null },
  });
  if (done.count) {
    await logCrm(db, by, { entityType: "PointEntry", entityId: id }, "voided", `Removed ${entry.points > 0 ? "+" : ""}${entry.points} (${entry.reason}) from ${entry.member.name}: ${why}`);
  }
  return { ok: true, id };
}

/**
 * Automatic awards that paid more than once for the same stop before the
 * ledger enforced it. Shown to the owner; nothing is changed here.
 */
export async function duplicateAwards(db: Db): Promise<{ stopId: string; ruleId: string; count: number; points: number }[]> {
  const groups = await db.pointEntry.groupBy({
    by: ["stopId", "ruleId"],
    where: { stopId: { not: null }, ruleId: { not: null }, voidedAt: null, status: "approved" },
    _count: { _all: true },
    _sum: { points: true },
    having: { stopId: { _count: { gt: 1 } } },
  });
  return groups
    .filter((g): g is typeof g & { stopId: string; ruleId: string } => !!g.stopId && !!g.ruleId)
    .map((g) => ({ stopId: g.stopId, ruleId: g.ruleId, count: g._count._all, points: g._sum.points ?? 0 }));
}

export { SYSTEM_ACTOR };
