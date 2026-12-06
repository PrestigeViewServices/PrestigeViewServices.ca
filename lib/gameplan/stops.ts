import type { PrismaClient } from "@prisma/client";
import type { Actor } from "../crm/activity";
import { awardOnce, voidStopAwards } from "./points";

/**
 * What a crew member may do to a stop, and what each tap changes.
 *
 * The route handlers are thin: they read the request, store photos, and call
 * these. Everything that decides "is this allowed" or "who gets points"
 * lives here so it can be tested without a browser.
 */

type Db = PrismaClient;

export type CrewWho = { memberId: string; memberName: string; crewId: string };

export type StopForCrew = {
  id: string;
  address: string;
  status: "PENDING" | "DONE" | "SKIPPED";
  photoUrls: string[];
  crewNote: string | null;
  planDate: string;
};

export type StopError = { ok: false; status: 400 | 404; error: string };

const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" });
export const businessDay = (d: Date = new Date()): string => fmt.format(d);

function dayBefore(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

/**
 * A stop can be worked on the day of its plan and the day after (a late
 * finish, or photos added the next morning). Not before, and not last week.
 */
export function stopDateOpen(planDate: string, today: string = businessDay()): boolean {
  return planDate === today || planDate === dayBefore(today);
}

/**
 * The stop, if it is on this crew's own published plan and its day is open.
 * Every other case answers "not found": a crew learns nothing about another
 * crew's stops.
 */
export async function stopForCrew(db: Db, who: CrewWho, stopId: string, today: string = businessDay()): Promise<{ ok: true; stop: StopForCrew } | StopError> {
  const stop = await db.gamePlanStop.findUnique({
    where: { id: stopId },
    select: { id: true, address: true, status: true, photoUrls: true, crewNote: true, plan: { select: { crewId: true, published: true, date: true } } },
  });
  if (!stop || stop.plan.crewId !== who.crewId || !stop.plan.published) return { ok: false, status: 404, error: "Stop not found." };
  if (!stopDateOpen(stop.plan.date, today)) {
    return { ok: false, status: 400, error: stop.plan.date > today ? "That stop is for another day." : "That day is closed. Ask the office to change it." };
  }
  return { ok: true, stop: { id: stop.id, address: stop.address, status: stop.status, photoUrls: stop.photoUrls, crewNote: stop.crewNote, planDate: stop.plan.date } };
}

const crewActor = (who: CrewWho): Actor => ({ name: who.memberName, kind: "crew" });

/**
 * Marks a stop done. `newPhotoUrls` are photos already stored for this tap.
 * Points go to the member whose tap moved the stop to done, once per stop.
 */
export async function completeStop(db: Db, who: CrewWho, stop: StopForCrew, newPhotoUrls: string[], note: string | null): Promise<{ ok: true; awarded: boolean; photos: number } | StopError> {
  if (!newPhotoUrls.length && !stop.photoUrls.length) {
    return { ok: false, status: 400, error: "Add at least one after photo to mark this stop done." };
  }
  // The status change itself is the lock: of two taps that land together,
  // exactly one moves the stop to done.
  const moved = await db.gamePlanStop.updateMany({
    where: { id: stop.id, status: { not: "DONE" } },
    data: { status: "DONE", doneAt: new Date(), doneById: who.memberId },
  });
  if (newPhotoUrls.length || note) {
    await db.gamePlanStop.update({
      where: { id: stop.id },
      data: { ...(newPhotoUrls.length ? { photoUrls: { push: newPhotoUrls } } : {}), ...(note ? { crewNote: note } : {}) },
    });
  }
  let awarded = false;
  if (moved.count === 1) {
    awarded = await awardOnce(db, { autoKey: "stop_photo", key: stop.id, memberId: who.memberId, stopId: stop.id, note: stop.address });
  }
  return { ok: true, awarded, photos: newPhotoUrls.length };
}

export async function skipStop(db: Db, who: CrewWho, stop: StopForCrew, note: string | null): Promise<{ ok: true } | StopError> {
  if (!note) return { ok: false, status: 400, error: "Say why you skipped it (gate locked, customer away...)." };
  const wasDone = stop.status === "DONE";
  await db.gamePlanStop.update({ where: { id: stop.id }, data: { status: "SKIPPED", doneAt: new Date(), doneById: who.memberId, crewNote: note } });
  if (wasDone) await voidStopAwards(db, stop.id, crewActor(who), "Stop changed from done to skipped");
  return { ok: true };
}

/** Reopens a stop. The photo points it earned are taken back until it is finished again. */
export async function reopenStop(db: Db, by: Actor, stopId: string): Promise<{ ok: true; voided: number }> {
  await db.gamePlanStop.update({ where: { id: stopId }, data: { status: "PENDING", doneAt: null, doneById: null } });
  const voided = await voidStopAwards(db, stopId, by, "Stop reopened");
  return { ok: true, voided };
}

export { crewActor };

/** `stopId` if it names a stop on one of this crew's own plans, else null. */
export async function ownStopId(db: Db, crewId: string, stopId: string | null | undefined): Promise<string | null> {
  if (!stopId) return null;
  const stop = await db.gamePlanStop.findUnique({ where: { id: stopId }, select: { plan: { select: { crewId: true } } } });
  return stop && stop.plan.crewId === crewId ? stopId : null;
}
