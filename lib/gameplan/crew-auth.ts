import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";
import type { PrismaClient } from "@prisma/client";
import { verifyPassword } from "../customer-auth";
import { logCrm, SYSTEM_ACTOR, type Actor } from "../crm/activity";
import { rateLimit } from "../rate-limit";

/**
 * Crew sign-in: tokens, lockout and phone set-up. No cookies in here; the
 * route handlers read and write those. Everything takes the database as an
 * argument so it runs in tests.
 *
 * How a crew member signs in
 * --------------------------
 *   A phone that has been set up for one person (it carries a signed "device"
 *   cookie naming them) asks only for the PIN, and the PIN is checked against
 *   that one person. Five wrong PINs in a row lock that person for 15
 *   minutes; the office can clear the lock by resetting the PIN.
 *
 *   A phone nobody has set up can still sign in by PIN alone, unless the
 *   owner has switched on "new phones need a sign-in link". That path cannot
 *   know whose PIN is being guessed, so it is throttled hard instead: a few
 *   tries per address and a cap across all unknown phones.
 *
 *   A session lasts one shift. Resetting or removing a PIN, or pressing
 *   "Sign out everywhere", ends every session for that person at once.
 */

type Db = PrismaClient;

export const SESSION_MS = 14 * 60 * 60 * 1000;
export const DEVICE_MS = 365 * 24 * 60 * 60 * 1000;
export const MAX_WRONG_PINS = 5;
export const LOCK_MS = 15 * 60 * 1000;
export const ENROLL_MS = 7 * 24 * 60 * 60 * 1000;
export const PIN_RE = /^\d{4,6}$/;
export const SETTING_REQUIRE_LINK = "crewRequireLink";

// ---- Signed tokens ---------------------------------------------------------

function sign(secret: string, message: string): string {
  return createHmac("sha256", secret).update(message).digest("hex");
}

function sameSig(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export type SessionClaim = { memberId: string; sessionVersion: number; exp: number };

/** `v2.<memberId>.<sessionVersion>.<exp>.<sig>` */
export function createSessionToken(secret: string, memberId: string, sessionVersion: number, now: number = Date.now()): string {
  const payload = `v2.${memberId}.${sessionVersion}.${now + SESSION_MS}`;
  return `${payload}.${sign(secret, `pvs-crew.${payload}`)}`;
}

export function verifySessionToken(secret: string, token: string, now: number = Date.now()): SessionClaim | null {
  if (!secret) return null;
  const parts = token.split(".");
  if (parts.length !== 5 || parts[0] !== "v2") return null;
  const [, memberId, verStr, expStr, sig] = parts;
  const sessionVersion = Number(verStr);
  const exp = Number(expStr);
  if (!memberId || !Number.isInteger(sessionVersion) || !Number.isFinite(exp) || exp < now) return null;
  if (!sameSig(sig, sign(secret, `pvs-crew.v2.${memberId}.${verStr}.${expStr}`))) return null;
  return { memberId, sessionVersion, exp };
}

export type DeviceClaim = { memberId: string; deviceVersion: number };

/** `d1.<memberId>.<deviceVersion>.<sig>`: says whose phone this is. It signs nobody in. */
export function createDeviceToken(secret: string, memberId: string, deviceVersion: number): string {
  const payload = `d1.${memberId}.${deviceVersion}`;
  return `${payload}.${sign(secret, `pvs-crew-device.${payload}`)}`;
}

export function verifyDeviceToken(secret: string, token: string): DeviceClaim | null {
  if (!secret) return null;
  const parts = token.split(".");
  if (parts.length !== 4 || parts[0] !== "d1") return null;
  const [, memberId, verStr, sig] = parts;
  const deviceVersion = Number(verStr);
  if (!memberId || !Number.isInteger(deviceVersion)) return null;
  if (!sameSig(sig, sign(secret, `pvs-crew-device.d1.${memberId}.${verStr}`))) return null;
  return { memberId, deviceVersion };
}

// ---- Sessions against the database -----------------------------------------

export type SignedInMember = {
  memberId: string;
  memberName: string;
  crewId: string;
  crewName: string;
  rank: string;
  lastSeenAt: Date | null;
  exp: number;
};

/** The member a session token belongs to, if it is still good. */
export async function memberForSession(db: Db, claim: SessionClaim): Promise<SignedInMember | null> {
  const m = await db.crewMember.findFirst({
    where: { id: claim.memberId, active: true },
    select: { id: true, name: true, rank: true, lastSeenAt: true, sessionVersion: true, pinHash: true, crew: { select: { id: true, name: true, active: true } } },
  });
  if (!m || !m.crew.active) return null;
  // A reset, a removed PIN or "sign out everywhere" ends the session at once.
  if (m.sessionVersion !== claim.sessionVersion || !m.pinHash) return null;
  return { memberId: m.id, memberName: m.name, crewId: m.crew.id, crewName: m.crew.name, rank: m.rank, lastSeenAt: m.lastSeenAt, exp: claim.exp };
}

/** Ends every signed-in session for one person. */
export async function endSessions(db: Db, memberId: string): Promise<void> {
  await db.crewMember.update({ where: { id: memberId }, data: { sessionVersion: { increment: 1 } } });
}

/** Ends every session and forgets every phone set up for one person. */
export async function forgetDevices(db: Db, memberId: string): Promise<void> {
  await db.crewMember.update({ where: { id: memberId }, data: { sessionVersion: { increment: 1 }, deviceVersion: { increment: 1 } } });
}

// ---- PIN sign-in ------------------------------------------------------------

export type LoginOk = {
  ok: true;
  member: { id: string; name: string; crewId: string; crewName: string; sessionVersion: number; deviceVersion: number };
};
export type LoginFail = {
  ok: false;
  /** What the phone should show. Never says whether a PIN exists. */
  error: string;
  status: 400 | 401 | 403 | 423 | 429 | 503;
  code: "bad_pin" | "locked" | "throttled" | "link_required" | "bad_request" | "unavailable";
  /** The device cookie no longer names a usable member: clear it. */
  forgetDevice?: boolean;
};

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "";

async function settingOn(db: Db, key: string): Promise<boolean> {
  const row = await db.crewSetting.findUnique({ where: { key } });
  return row?.value === "1";
}

const WINDOW_S = 900;
const bucketId = (scope: string, key: string) => `${scope}:${key}:${Math.floor(Date.now() / (WINDOW_S * 1000))}`.slice(0, 200);

/** Wrong tries counted so far in this 15-minute window. Null when the database cannot say. */
async function failsSoFar(db: Db, scope: string, key: string): Promise<number | null> {
  try {
    const row = await db.rateLimitBucket.findUnique({ where: { id: bucketId(scope, key) } });
    return row?.count ?? 0;
  } catch {
    return null;
  }
}

async function addFail(db: Db, scope: string, key: string): Promise<number> {
  const r = await rateLimit(scope, key, Number.MAX_SAFE_INTEGER, WINDOW_S, db);
  return r.count;
}

/** Wrong PINs from phones nobody has set up, across everyone, per 15 minutes. */
export const UNKNOWN_PHONE_FAIL_CAP = 20;
/** Wrong tries per address per 15 minutes from a phone nobody has set up. */
export const UNKNOWN_PHONE_IP_TRIES = 6;

export async function signInWithPin(
  db: Db,
  input: { pin: string; device: DeviceClaim | null; ip: string; now?: Date }
): Promise<LoginOk | LoginFail> {
  const now = input.now ?? new Date();
  const pin = input.pin.replace(/\D/g, "").slice(0, 6);
  if (!PIN_RE.test(pin)) return { ok: false, status: 400, code: "bad_request", error: "Enter your PIN." };

  // ---- A phone set up for one person: check that one person's PIN ----
  if (input.device) {
    const m = await db.crewMember.findFirst({
      where: { id: input.device.memberId, active: true, crew: { active: true } },
      select: { id: true, name: true, pinHash: true, deviceVersion: true, sessionVersion: true, lockedUntil: true, crew: { select: { id: true, name: true } } },
    });
    if (m && m.deviceVersion === input.device.deviceVersion && m.pinHash) {
      if (m.lockedUntil && m.lockedUntil > now) {
        const mins = Math.max(1, Math.ceil((m.lockedUntil.getTime() - now.getTime()) / 60000));
        return { ok: false, status: 423, code: "locked", error: `Too many wrong PINs. Try again in ${mins} minute${mins === 1 ? "" : "s"}, or ask the office to reset it.` };
      }
      if (await verifyPassword(pin, m.pinHash)) {
        await db.crewMember.update({ where: { id: m.id }, data: { failedPinCount: 0, lockedUntil: null } });
        return { ok: true, member: { id: m.id, name: m.name, crewId: m.crew.id, crewName: m.crew.name, sessionVersion: m.sessionVersion, deviceVersion: m.deviceVersion } };
      }
      const bumped = await db.crewMember.update({ where: { id: m.id }, data: { failedPinCount: { increment: 1 } }, select: { failedPinCount: true } });
      if (bumped.failedPinCount >= MAX_WRONG_PINS) {
        await db.crewMember.update({ where: { id: m.id }, data: { failedPinCount: 0, lockedUntil: new Date(now.getTime() + LOCK_MS) } });
        await logCrm(db, SYSTEM_ACTOR, { entityType: "CrewMember", entityId: m.id }, "locked", `${m.name}: sign-in locked for 15 minutes after ${MAX_WRONG_PINS} wrong PINs`);
        return { ok: false, status: 423, code: "locked", error: "Too many wrong PINs. Try again in 15 minutes, or ask the office to reset it." };
      }
      const left = MAX_WRONG_PINS - bumped.failedPinCount;
      return { ok: false, status: 401, code: "bad_pin", error: `Wrong PIN for ${firstName(m.name)}. ${left} ${left === 1 ? "try" : "tries"} left.` };
    }
    // The phone's set-up is no longer good (person removed, phones forgotten,
    // PIN taken away). Fall through as a phone nobody has set up.
  }
  const forgetDevice = !!input.device;

  // ---- A phone nobody has set up ----
  if (await settingOn(db, SETTING_REQUIRE_LINK)) {
    return { ok: false, status: 403, code: "link_required", forgetDevice, error: "This phone isn't set up yet. Ask the office for your sign-in link." };
  }
  // Only wrong tries count, so a crew setting up ten phones on the shop
  // wifi is never slowed down. If the count cannot be read, refuse.
  const [ipFails, allFails] = await Promise.all([failsSoFar(db, "crew-login-ip-fail", input.ip), failsSoFar(db, "crew-login-unknown-fail", "all")]);
  if (ipFails === null || allFails === null) {
    return { ok: false, status: 503, code: "unavailable", forgetDevice, error: "Sign-in is busy. Try again in a minute." };
  }
  if (ipFails >= UNKNOWN_PHONE_IP_TRIES) {
    return { ok: false, status: 429, code: "throttled", forgetDevice, error: "Too many tries. Wait 15 minutes, or ask the office for your sign-in link." };
  }
  if (allFails >= UNKNOWN_PHONE_FAIL_CAP) {
    return { ok: false, status: 429, code: "throttled", forgetDevice, error: "Sign-in on new phones is paused for a few minutes. Ask the office for your sign-in link." };
  }

  const members = await db.crewMember.findMany({
    where: { active: true, pinHash: { not: null }, crew: { active: true } },
    orderBy: { name: "asc" },
    select: { id: true, name: true, pinHash: true, deviceVersion: true, sessionVersion: true, lockedUntil: true, crew: { select: { id: true, name: true } } },
  });
  for (const m of members) {
    if (!m.pinHash || !(await verifyPassword(pin, m.pinHash))) continue;
    if (m.lockedUntil && m.lockedUntil > now) {
      return { ok: false, status: 423, code: "locked", forgetDevice, error: "That sign-in is locked for a few minutes. Ask the office to reset it." };
    }
    return { ok: true, member: { id: m.id, name: m.name, crewId: m.crew.id, crewName: m.crew.name, sessionVersion: m.sessionVersion, deviceVersion: m.deviceVersion } };
  }
  await addFail(db, "crew-login-ip-fail", input.ip);
  const fails = await addFail(db, "crew-login-unknown-fail", "all");
  if (fails === UNKNOWN_PHONE_FAIL_CAP) {
    await logCrm(db, SYSTEM_ACTOR, { entityType: "CrewSignIn", entityId: "unknown-phones" }, "paused", `${UNKNOWN_PHONE_FAIL_CAP} wrong PINs from phones that are not set up, inside 15 minutes. PIN-only sign-in is paused until the window ends.`);
  }
  return { ok: false, status: 401, code: "bad_pin", forgetDevice, error: "That PIN doesn't match anyone. Ask your supervisor." };
}

/** True if another active member already uses this PIN. */
export async function pinTaken(db: Db, pin: string, exceptMemberId?: string): Promise<boolean> {
  const members = await db.crewMember.findMany({
    where: { active: true, pinHash: { not: null }, crew: { active: true }, ...(exceptMemberId ? { id: { not: exceptMemberId } } : {}) },
    select: { pinHash: true },
  });
  for (const m of members) {
    if (m.pinHash && (await verifyPassword(pin, m.pinHash))) return true;
  }
  return false;
}

// ---- Setting a phone up ------------------------------------------------------

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Makes a one-time sign-in link token for a member. The token is returned once and never stored. */
export async function createEnrollment(db: Db, by: Actor, memberId: string, now: Date = new Date()): Promise<{ token: string; expiresAt: Date } | null> {
  const member = await db.crewMember.findFirst({ where: { id: memberId, active: true }, select: { id: true, name: true } });
  if (!member) return null;
  const token = randomBytes(24).toString("base64url");
  const expiresAt = new Date(now.getTime() + ENROLL_MS);
  // One live link per person: a new one replaces the old.
  await db.crewEnrollment.deleteMany({ where: { memberId, usedAt: null } });
  await db.crewEnrollment.create({ data: { memberId, tokenHash: hashToken(token), expiresAt, createdByName: by.name.slice(0, 120) } });
  await logCrm(db, by, { entityType: "CrewMember", entityId: memberId }, "link_created", `Made a sign-in link for ${member.name}`);
  return { token, expiresAt };
}

/** Who a link is for, without using it up. Null when it is unknown, used or expired. */
export async function peekEnrollment(db: Db, token: string, now: Date = new Date()): Promise<{ firstName: string } | null> {
  if (token.length < 16 || token.length > 100) return null;
  const row = await db.crewEnrollment.findUnique({ where: { tokenHash: hashToken(token) }, select: { usedAt: true, expiresAt: true, member: { select: { name: true, active: true } } } });
  if (!row || row.usedAt || row.expiresAt < now || !row.member.active) return null;
  return { firstName: firstName(row.member.name) };
}

/** Uses a link up. Works once. Returns the member the phone now belongs to. */
export async function useEnrollment(db: Db, token: string, now: Date = new Date()): Promise<{ memberId: string; name: string; deviceVersion: number; hasPin: boolean } | null> {
  if (token.length < 16 || token.length > 100) return null;
  const tokenHash = hashToken(token);
  const claimed = await db.crewEnrollment.updateMany({ where: { tokenHash, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } });
  if (claimed.count !== 1) return null;
  const row = await db.crewEnrollment.findUnique({ where: { tokenHash }, select: { member: { select: { id: true, name: true, active: true, deviceVersion: true, pinHash: true } } } });
  if (!row || !row.member.active) return null;
  await logCrm(db, { name: row.member.name, kind: "crew" }, { entityType: "CrewMember", entityId: row.member.id }, "phone_set_up", `${row.member.name} set up a phone with their sign-in link`);
  return { memberId: row.member.id, name: row.member.name, deviceVersion: row.member.deviceVersion, hasPin: !!row.member.pinHash };
}
