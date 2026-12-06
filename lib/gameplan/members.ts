import type { PrismaClient } from "@prisma/client";
import { hashPassword } from "../customer-auth";
import { logCrm, type Actor } from "../crm/activity";
import { PIN_RE, pinTaken } from "./crew-auth";

/**
 * What the office can do to one person's sign-in: set or reset the PIN,
 * sign them out everywhere, or take their access away. Each one takes
 * effect on the person's very next tap, and each one is written to the
 * activity log with who did it. A PIN is never logged.
 */

type Db = PrismaClient;
const hashPin = (pin: string) => hashPassword(pin);

export type MemberResult = { ok: true } | { ok: false; error: string };
const who = (db: Db, id: string) => db.crewMember.findUnique({ where: { id }, select: { id: true, name: true, pinHash: true } });
const ref = (id: string) => ({ entityType: "CrewMember", entityId: id });

/** Sets a new PIN. Every phone the person is signed in on is signed out, and any lock is cleared. */
export async function setPin(db: Db, by: Actor, memberId: string, pin: string): Promise<MemberResult> {
  if (!PIN_RE.test(pin)) return { ok: false, error: "A PIN is 4 to 6 digits." };
  const m = await who(db, memberId);
  if (!m) return { ok: false, error: "That person is gone. Refresh the page." };
  if (await pinTaken(db, pin, memberId)) return { ok: false, error: "Someone else already has that PIN. Pick another." };
  await db.crewMember.update({
    where: { id: memberId },
    data: { pinHash: await hashPin(pin), pinSetAt: new Date(), failedPinCount: 0, lockedUntil: null, sessionVersion: { increment: 1 } },
  });
  await logCrm(db, by, ref(memberId), m.pinHash ? "pin_reset" : "pin_set", `${m.pinHash ? "Reset" : "Set"} the PIN for ${m.name}`);
  return { ok: true };
}

/** Takes the PIN away and forgets every phone. The person cannot sign in until a new PIN is set. */
export async function revokeAccess(db: Db, by: Actor, memberId: string): Promise<MemberResult> {
  const m = await who(db, memberId);
  if (!m) return { ok: false, error: "That person is gone. Refresh the page." };
  await db.$transaction([
    db.crewMember.update({
      where: { id: memberId },
      data: { pinHash: null, pinSetAt: null, failedPinCount: 0, lockedUntil: null, sessionVersion: { increment: 1 }, deviceVersion: { increment: 1 } },
    }),
    db.crewEnrollment.deleteMany({ where: { memberId, usedAt: null } }),
  ]);
  await logCrm(db, by, ref(memberId), "access_revoked", `Removed crew app access for ${m.name}`);
  return { ok: true };
}

/** Signs the person out on every phone. Their PIN and their phones stay as they are. */
export async function signOutEverywhere(db: Db, by: Actor, memberId: string): Promise<MemberResult> {
  const m = await who(db, memberId);
  if (!m) return { ok: false, error: "That person is gone. Refresh the page." };
  await db.crewMember.update({ where: { id: memberId }, data: { sessionVersion: { increment: 1 } } });
  await logCrm(db, by, ref(memberId), "signed_out", `Signed ${m.name} out on every phone`);
  return { ok: true };
}

/** Clears a "too many wrong PINs" lock early. */
export async function unlock(db: Db, by: Actor, memberId: string): Promise<MemberResult> {
  const m = await who(db, memberId);
  if (!m) return { ok: false, error: "That person is gone. Refresh the page." };
  await db.crewMember.update({ where: { id: memberId }, data: { failedPinCount: 0, lockedUntil: null } });
  await logCrm(db, by, ref(memberId), "unlocked", `Unlocked sign-in for ${m.name}`);
  return { ok: true };
}
