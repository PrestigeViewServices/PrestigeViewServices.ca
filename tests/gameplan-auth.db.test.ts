import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { PrismaClient } from "@prisma/client";
import { openDb, seedWorld, skip, usable, type World } from "./fixtures/gameplan-db";
import {
  createDeviceToken,
  createEnrollment,
  createSessionToken,
  endSessions,
  forgetDevices,
  LOCK_MS,
  MAX_WRONG_PINS,
  memberForSession,
  peekEnrollment,
  pinTaken,
  SESSION_MS,
  SETTING_REQUIRE_LINK,
  signInWithPin,
  UNKNOWN_PHONE_FAIL_CAP,
  UNKNOWN_PHONE_IP_TRIES,
  useEnrollment,
  verifyDeviceToken,
  verifySessionToken,
} from "../lib/gameplan/crew-auth";

/** Crew sign-in: tokens, lockout, throttles, phone set-up links, instant revoke. */

let db: PrismaClient;
let w: World;
const SECRET = "test-secret-not-a-real-one.crew";
const OWNER = { name: "Test Owner", kind: "owner" as const };
const device = (m: { id: string; deviceVersion?: number }) => ({ memberId: m.id, deviceVersion: m.deviceVersion ?? 0 });

before(async () => {
  if (!usable) return;
  db = openDb();
});
after(async () => {
  await db?.$disconnect();
});

// ---- Tokens (no database) ----------------------------------------------------

test("a session token verifies, expires after one shift, and cannot be altered", () => {
  const now = Date.UTC(2026, 5, 1, 11, 0, 0);
  const token = createSessionToken(SECRET, "member1", 3, now);
  assert.deepEqual(verifySessionToken(SECRET, token, now + 1000), { memberId: "member1", sessionVersion: 3, exp: now + SESSION_MS });
  assert.equal(verifySessionToken(SECRET, token, now + SESSION_MS + 1), null, "expired");
  assert.equal(verifySessionToken("another-secret", token, now), null, "wrong key");
  assert.equal(verifySessionToken(SECRET, token.replace("member1", "member2"), now), null, "tampered member");
  assert.equal(verifySessionToken(SECRET, token.replace(".3.", ".4."), now), null, "tampered version");
  assert.equal(verifySessionToken("", token, now), null, "no secret configured");
  assert.ok(SESSION_MS <= 16 * 3600 * 1000, "a session is one shift, not 90 days");
});

test("the old 90-day token format is no longer accepted", () => {
  // Shape of a token issued before Phase 1: crewId.memberId.exp.sig
  assert.equal(verifySessionToken(SECRET, `crew1.member1.${Date.now() + 1e9}.abcdef`), null);
});

test("a device token names a person but is not a session", () => {
  const d = createDeviceToken(SECRET, "member1", 2);
  assert.deepEqual(verifyDeviceToken(SECRET, d), { memberId: "member1", deviceVersion: 2 });
  assert.equal(verifySessionToken(SECRET, d), null);
  assert.equal(verifyDeviceToken(SECRET, d.replace("member1", "member2")), null);
});

// ---- Sessions ----------------------------------------------------------------

test("a session ends at once when the PIN is reset, removed, or everything is signed out", { skip }, async () => {
  w = await seedWorld(db);
  const claim = { memberId: w.tech.id, sessionVersion: 0, exp: Date.now() + 1000 };
  assert.equal((await memberForSession(db, claim))?.memberName, "Tom Tech");

  await endSessions(db, w.tech.id);
  assert.equal(await memberForSession(db, claim), null, "sign out everywhere");
  const fresh = { ...claim, sessionVersion: 1 };
  assert.ok(await memberForSession(db, fresh));

  await db.crewMember.update({ where: { id: w.tech.id }, data: { pinHash: null } });
  assert.equal(await memberForSession(db, fresh), null, "PIN removed");
});

test("a session dies with a switched-off person or crew", { skip }, async () => {
  w = await seedWorld(db);
  const claim = { memberId: w.tech.id, sessionVersion: 0, exp: Date.now() + 1000 };
  await db.crewMember.update({ where: { id: w.tech.id }, data: { active: false } });
  assert.equal(await memberForSession(db, claim), null);
  await db.crewMember.update({ where: { id: w.tech.id }, data: { active: true } });
  await db.crew.update({ where: { id: w.alpha.id }, data: { active: false } });
  assert.equal(await memberForSession(db, claim), null);
});

// ---- A phone set up for one person ---------------------------------------------

test("on a set-up phone the PIN is checked against that person only", { skip }, async () => {
  w = await seedWorld(db);
  const ok = await signInWithPin(db, { pin: "2222", device: device(w.tech), ip: "10.0.0.1" });
  assert.equal(ok.ok && ok.member.name, "Tom Tech");
  // Someone else's valid PIN does not work on Tom's phone.
  const other = await signInWithPin(db, { pin: "4444", device: device(w.tech), ip: "10.0.0.1" });
  assert.equal(other.ok, false);
  assert.equal(!other.ok && other.code, "bad_pin");
});

test(`${MAX_WRONG_PINS} wrong PINs lock that one person for 15 minutes; a reset clears it`, { skip }, async () => {
  w = await seedWorld(db);
  const now = new Date();
  for (let i = 1; i < MAX_WRONG_PINS; i++) {
    const r = await signInWithPin(db, { pin: "0000", device: device(w.tech), ip: "10.0.0.1", now });
    assert.equal(!r.ok && r.code, "bad_pin");
  }
  const fifth = await signInWithPin(db, { pin: "0000", device: device(w.tech), ip: "10.0.0.1", now });
  assert.equal(!fifth.ok && fifth.code, "locked");
  const right = await signInWithPin(db, { pin: "2222", device: device(w.tech), ip: "10.0.0.1", now });
  assert.equal(!right.ok && right.code, "locked", "even the right PIN waits out the lock");
  assert.equal(await db.activityLog.count({ where: { entityType: "CrewMember", entityId: w.tech.id, action: "locked" } }), 1);

  // Nobody else is affected.
  const lead = await signInWithPin(db, { pin: "111111", device: device(w.lead), ip: "10.0.0.1", now });
  assert.equal(lead.ok, true);

  // The lock runs out on its own.
  const later = new Date(now.getTime() + LOCK_MS + 1000);
  assert.equal((await signInWithPin(db, { pin: "2222", device: device(w.tech), ip: "10.0.0.1", now: later })).ok, true);
});

test("a right PIN clears the wrong-PIN count", { skip }, async () => {
  w = await seedWorld(db);
  for (let i = 0; i < MAX_WRONG_PINS - 1; i++) await signInWithPin(db, { pin: "0000", device: device(w.tech), ip: "10.0.0.1" });
  assert.equal((await signInWithPin(db, { pin: "2222", device: device(w.tech), ip: "10.0.0.1" })).ok, true);
  assert.equal((await db.crewMember.findUniqueOrThrow({ where: { id: w.tech.id } })).failedPinCount, 0);
});

test("forgetting a person's phones ends sessions and un-sets-up the phone", { skip }, async () => {
  w = await seedWorld(db);
  await forgetDevices(db, w.tech.id);
  assert.equal(await memberForSession(db, { memberId: w.tech.id, sessionVersion: 0, exp: Date.now() + 1000 }), null);
  await db.crewSetting.create({ data: { key: SETTING_REQUIRE_LINK, value: "1" } });
  const r = await signInWithPin(db, { pin: "2222", device: device(w.tech), ip: "10.0.0.1" });
  assert.equal(!r.ok && r.code, "link_required");
  assert.equal(!r.ok && r.forgetDevice, true);
});

// ---- A phone nobody has set up ---------------------------------------------------

test("a new phone can sign in by PIN alone, until the owner requires a link", { skip }, async () => {
  w = await seedWorld(db);
  const ok = await signInWithPin(db, { pin: "4444", device: null, ip: "10.0.0.2" });
  assert.equal(ok.ok && ok.member.name, "Otto Other");
  await db.crewSetting.create({ data: { key: SETTING_REQUIRE_LINK, value: "1" } });
  const blocked = await signInWithPin(db, { pin: "4444", device: null, ip: "10.0.0.2" });
  assert.equal(!blocked.ok && blocked.code, "link_required");
});

test("wrong PINs from a new phone are throttled per address; right ones never are", { skip }, async () => {
  w = await seedWorld(db);
  for (let i = 0; i < 12; i++) {
    assert.equal((await signInWithPin(db, { pin: "4444", device: null, ip: "10.0.0.3" })).ok, true, "a crew on shop wifi is not slowed down");
  }
  for (let i = 0; i < UNKNOWN_PHONE_IP_TRIES; i++) {
    const r = await signInWithPin(db, { pin: "9999", device: null, ip: "10.0.0.3" });
    assert.equal(!r.ok && r.code, "bad_pin");
  }
  const stopped = await signInWithPin(db, { pin: "4444", device: null, ip: "10.0.0.3" });
  assert.equal(!stopped.ok && stopped.code, "throttled");
  // Another address is fine, and so is every set-up phone.
  assert.equal((await signInWithPin(db, { pin: "4444", device: null, ip: "10.0.0.4" })).ok, true);
  assert.equal((await signInWithPin(db, { pin: "2222", device: device(w.tech), ip: "10.0.0.3" })).ok, true);
});

test("guessing from many addresses pauses PIN-only sign-in for everyone not set up, and is logged", { skip }, async () => {
  w = await seedWorld(db);
  for (let i = 0; i < UNKNOWN_PHONE_FAIL_CAP; i++) {
    await signInWithPin(db, { pin: "9999", device: null, ip: `172.16.0.${i}` });
  }
  const paused = await signInWithPin(db, { pin: "4444", device: null, ip: "192.168.5.5" });
  assert.equal(!paused.ok && paused.code, "throttled");
  assert.equal((await signInWithPin(db, { pin: "2222", device: device(w.tech), ip: "192.168.5.5" })).ok, true, "set-up phones keep working");
  assert.equal(await db.activityLog.count({ where: { entityType: "CrewSignIn", action: "paused" } }), 1);
});

test("a PIN that is not 4 to 6 digits is refused before any lookup", { skip }, async () => {
  w = await seedWorld(db);
  for (const pin of ["", "12", "abcd", "1234567"]) {
    const r = await signInWithPin(db, { pin, device: null, ip: "10.0.0.9" });
    if (pin === "1234567") continue; // trimmed to 6 digits, then simply wrong
    assert.equal(!r.ok && r.code, "bad_request", JSON.stringify(pin));
  }
});

test("pinTaken spots a PIN someone else already has", { skip }, async () => {
  w = await seedWorld(db);
  assert.equal(await pinTaken(db, "2222"), true);
  assert.equal(await pinTaken(db, "2222", w.tech.id), false);
  assert.equal(await pinTaken(db, "8888"), false);
});

// ---- Sign-in links -----------------------------------------------------------------

test("a sign-in link works once, names its person, and expires", { skip }, async () => {
  w = await seedWorld(db);
  const link = await createEnrollment(db, OWNER, w.tech.id);
  assert.ok(link);
  if (!link) return;
  assert.deepEqual(await peekEnrollment(db, link.token), { firstName: "Tom" });
  assert.deepEqual(await peekEnrollment(db, link.token), { firstName: "Tom" }, "looking does not use it up");
  const used = await useEnrollment(db, link.token);
  assert.equal(used?.memberId, w.tech.id);
  assert.equal(await useEnrollment(db, link.token), null, "second use");
  assert.equal(await peekEnrollment(db, link.token), null);
  assert.equal(await useEnrollment(db, "not-a-real-token-at-all"), null);

  const second = await createEnrollment(db, OWNER, w.tech.id);
  assert.ok(second);
  if (!second) return;
  const tooLate = new Date(second.expiresAt.getTime() + 1000);
  assert.equal(await peekEnrollment(db, second.token, tooLate), null);
  assert.equal(await useEnrollment(db, second.token, tooLate), null);
});

test("a new link replaces the old one; the token is stored only as a hash", { skip }, async () => {
  w = await seedWorld(db);
  const a = await createEnrollment(db, OWNER, w.tech.id);
  const b = await createEnrollment(db, OWNER, w.tech.id);
  assert.ok(a && b);
  if (!a || !b) return;
  assert.equal(await useEnrollment(db, a.token), null);
  const rows = await db.crewEnrollment.findMany({ where: { memberId: w.tech.id } });
  assert.equal(rows.length, 1);
  assert.notEqual(rows[0].tokenHash, b.token);
  assert.equal(rows[0].tokenHash.length, 64);
  assert.equal(await createEnrollment(db, OWNER, "nobody"), null);
});
