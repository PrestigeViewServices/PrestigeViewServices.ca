import type { PrismaClient } from "@prisma/client";
import { logCrm, type Actor } from "./activity";
import { oneLineAddress } from "./format";
import { clock, dayShort, mergeChecks, toChecks, type CheckItem } from "./schedule-shared";
import { maybeFinishJob } from "./jobs";
import { syncVisitsToDispatch } from "./dispatch-tasks";
import { onVisitChanged, onVisitCompleted, onVisitOnMyWay } from "./reminders";

/**
 * The hand-off between the CRM schedule and the crew app.
 *
 * Crews do not get a new app. A visit becomes a stop on the crew's existing
 * game plan (GamePlan / GamePlanStop), so /crew, PIN sign-in, photos, issues,
 * field leads and points all keep working exactly as before. The stop points
 * back at its visit, and what the crew taps flows back onto the visit.
 *
 * Nothing reaches a crew until staff press "Send to crew app" for that crew
 * and day. From then on the plan follows the schedule: move, edit or cancel a
 * visit and its stop follows, as long as the crew has not finished it.
 *
 * Crews never see prices: a stop carries the service, the address and the
 * notes, not the lines or the totals.
 */

type Db = PrismaClient;

// Same defaults the game plan editor uses (lib/crew-app.ts PLAN_DEFAULTS), read through the
// database handle we were given so this file has no cookie or request dependencies.
const FALLBACK = {
  gear: ["Mowers + trimmers", "Blower", "Fuel + 2-stroke mix", "Trip ticket signed out"],
  endOfDay: ["Truck fueled + cleaned", "Trip ticket signed in", "Issues reported in the app"],
  mission: "Every stop done right, zero callbacks, truck back by 5.",
};
async function planStarter(db: Db) {
  const rows = await db.crewSetting.findMany({ where: { key: { in: ["gearDefault", "endOfDayDefault", "missionDefault", "contactDefault", "tomorrowDrop"] } } });
  const get = (k: string) => rows.find((r) => r.key === k)?.value;
  const list = (v: string | undefined, fallback: string[]) => (v !== undefined ? v.split("\n").map((l) => l.trim()).filter(Boolean) : fallback).map((label) => ({ label, done: false, byId: null }));
  return {
    gear: list(get("gearDefault"), FALLBACK.gear),
    endOfDay: list(get("endOfDayDefault"), FALLBACK.endOfDay),
    mission: get("missionDefault") ?? FALLBACK.mission,
    contact: get("contactDefault") || null,
    tomorrowDrop: get("tomorrowDrop") || null,
  };
}

const stopTime = (a: string | null, b: string | null) => (a && b ? `${clock(a)}-${clock(b)}` : a ? clock(a) : b ? `by ${clock(b)}` : null);

/**
 * Make one crew's game plan for one day match the schedule.
 *
 * Without `create`, this only refreshes a plan that already holds CRM stops
 * (a day that was sent before); it never puts work in front of a crew on its
 * own. Stops typed by hand in the game plan editor are left alone and kept
 * after the CRM stops.
 */
export async function syncPlan(db: Db, crewId: string, date: string, opts: { create?: boolean; publish?: boolean } = {}): Promise<{ planId: string | null; stops: number; createdPlan: boolean }> {
  let plan = await db.gamePlan.findUnique({ where: { crewId_date: { crewId, date } }, include: { stops: { orderBy: { sortOrder: "asc" } } } });
  if (!plan && !opts.create) return { planId: null, stops: 0, createdPlan: false };
  if (plan && !opts.create && !plan.stops.some((s) => s.crmVisitId)) return { planId: plan.id, stops: 0, createdPlan: false };

  const visits = await db.crmVisit.findMany({
    where: { crewId, date, status: { not: "cancelled" } },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    include: {
      customer: { select: { firstName: true, lastName: true, companyName: true, kind: true, phone: true } },
      property: { select: { streetAddress: true, street2: true, city: true, gateCode: true, petNotes: true, accessNotes: true } },
      stop: { select: { id: true, planId: true, status: true, checklist: true } },
    },
  });

  let createdPlan = false;
  if (!plan) {
    if (!visits.length) return { planId: null, stops: 0, createdPlan: false };
    const [starter, crew] = await Promise.all([planStarter(db), db.crew.findUnique({ where: { id: crewId }, select: { truck: true } })]);
    plan = await db.gamePlan.create({
      data: { crewId, date, truck: crew?.truck ?? null, ...starter, published: opts.publish ?? true, headline: `${visits.length} stop${visits.length === 1 ? "" : "s"}` },
      include: { stops: true },
    });
    createdPlan = true;
  } else if (opts.publish && !plan.published) {
    await db.gamePlan.update({ where: { id: plan.id }, data: { published: true } });
  }

  const wanted = new Set(visits.map((v) => v.id));
  // CRM stops on this plan whose visit moved away or was cancelled: gone, unless the crew already finished them.
  const orphans = plan.stops.filter((s) => s.crmVisitId && !wanted.has(s.crmVisitId) && s.status === "PENDING");
  if (orphans.length) await db.gamePlanStop.deleteMany({ where: { id: { in: orphans.map((s) => s.id) } } });

  let i = 0;
  for (const v of visits) {
    const name = v.customer.kind === "commercial" && v.customer.companyName ? v.customer.companyName : `${v.customer.firstName} ${v.customer.lastName}`.trim();
    const p = v.property;
    const note = [v.instructions, p?.accessNotes, p?.gateCode ? `Gate code: ${p.gateCode}` : "", p?.petNotes ? `Pets: ${p.petNotes}` : ""].filter(Boolean).join(" · ").slice(0, 480) || null;
    const fields = {
      planId: plan.id,
      sortOrder: i++,
      time: stopTime(v.windowStart, v.windowEnd),
      address: p ? oneLineAddress(p) : "No address on file. Call the office.",
      service: v.title,
      note,
      customerName: name || null,
      customerPhone: v.customer.phone,
    };
    const labels = toChecks(v.checklist).map((c) => c.label);
    if (v.stop) {
      // A stop the crew already closed stays where it is, on the day they did it.
      if (v.stop.planId !== plan.id && v.stop.status !== "PENDING") continue;
      await db.gamePlanStop.update({ where: { id: v.stop.id }, data: { ...fields, checklist: mergeChecks(labels, v.stop.checklist) } });
    } else {
      await db.gamePlanStop.create({ data: { ...fields, crmVisitId: v.id, checklist: mergeChecks(labels, v.checklist) } });
    }
  }
  // Hand-typed stops keep their order, after the scheduled ones.
  for (const s of plan.stops.filter((s) => !s.crmVisitId)) {
    if (s.sortOrder !== i) await db.gamePlanStop.update({ where: { id: s.id }, data: { sortOrder: i } });
    i++;
  }
  return { planId: plan.id, stops: visits.length, createdPlan };
}

/** "Send to crew app": put a day's visits on the game plan for one crew, or for every crew working that day. */
export async function pushDay(db: Db, actor: Actor, date: string, crewId: string | null, publish = true): Promise<{ crews: number; stops: number; skippedNoCrew: number }> {
  const crewIds = crewId
    ? [crewId]
    : (await db.crmVisit.findMany({ where: { date, crewId: { not: null }, status: { not: "cancelled" } }, distinct: ["crewId"], select: { crewId: true } })).map((v) => v.crewId as string);
  let stops = 0;
  let crews = 0;
  for (const id of crewIds) {
    const r = await syncPlan(db, id, date, { create: true, publish });
    if (!r.planId) continue;
    crews++;
    stops += r.stops;
    const crew = await db.crew.findUnique({ where: { id }, select: { name: true } });
    await logCrm(db, actor, { entityType: "CrmRoute", entityId: `${id}:${date}` }, "sent_to_crew", `${r.stops} visit${r.stops === 1 ? "" : "s"} for ${dayShort(date)} sent to ${crew?.name ?? "the crew"}'s game plan${publish ? "" : " as a draft"}`);
  }
  const skippedNoCrew = await db.crmVisit.count({ where: { date, crewId: null, status: { not: "cancelled" } } });
  return { crews, stops, skippedNoCrew };
}

export type CrewWho = { memberId: string; name: string; crewId: string };
const crewActor = (who: CrewWho): Actor => ({ name: who.name, kind: "crew" });

async function stopForCrew(db: Db, stopId: string, crewId: string) {
  const stop = await db.gamePlanStop.findUnique({ where: { id: stopId }, include: { plan: { select: { crewId: true, published: true, date: true } } } });
  if (!stop || stop.plan.crewId !== crewId || !stop.plan.published) return null;
  return stop;
}

/**
 * The crew tapped "On my way", "Start" or a checklist box. Each is safe to
 * tap twice. Start opens the clock for job costing, counting everyone active
 * on the crew; the office can correct the head count afterwards.
 */
export async function crewProgress(db: Db, who: CrewWho, stopId: string, action: "omw" | "start" | "check", payload: { index?: number; done?: boolean } = {}, now: Date = new Date()): Promise<{ ok: true } | { ok: false; error: string }> {
  const stop = await stopForCrew(db, stopId, who.crewId);
  if (!stop) return { ok: false, error: "Stop not found." };

  if (action === "check") {
    const items = toChecks(stop.checklist);
    const i = payload.index ?? -1;
    if (i < 0 || i >= items.length) return { ok: false, error: "That checklist item is gone. Pull to refresh." };
    items[i] = { ...items[i], done: !!payload.done, by: payload.done ? who.name : null };
    await db.gamePlanStop.update({ where: { id: stopId }, data: { checklist: items } });
    if (stop.crmVisitId) await db.crmVisit.update({ where: { id: stop.crmVisitId }, data: { checklist: items } }).catch(() => {});
    return { ok: true };
  }

  if (stop.status !== "PENDING") return { ok: false, error: "This stop is already closed." };
  if (action === "omw") {
    if (stop.onMyWayAt) return { ok: true };
    await db.gamePlanStop.update({ where: { id: stopId }, data: { onMyWayAt: now } });
    if (stop.crmVisitId) {
      const done = await db.crmVisit.updateMany({ where: { id: stop.crmVisitId, status: "scheduled" }, data: { status: "on_my_way", onMyWayAt: now } });
      if (done.count) {
        await logCrm(db, crewActor(who), { entityType: "CrmVisit", entityId: stop.crmVisitId }, "on_my_way", `${who.name} is on the way to ${stop.address}`);
        await onVisitOnMyWay(db, stop.crmVisitId);
      }
    }
    return { ok: true };
  }

  if (stop.startedAt) return { ok: true };
  await db.gamePlanStop.update({ where: { id: stopId }, data: { startedAt: now, onMyWayAt: stop.onMyWayAt ?? now } });
  if (stop.crmVisitId) {
    const started = await db.crmVisit.updateMany({ where: { id: stop.crmVisitId, status: { in: ["scheduled", "on_my_way"] } }, data: { status: "in_progress", startedAt: now } });
    if (started.count) {
      const open = await db.crmTimeEntry.count({ where: { visitId: stop.crmVisitId, endedAt: null } });
      if (!open) {
        const people = Math.max(1, await db.crewMember.count({ where: { crewId: who.crewId, active: true } }));
        await db.crmTimeEntry.create({ data: { visitId: stop.crmVisitId, startedAt: now, people, source: "crew", byName: who.name } });
      }
      await logCrm(db, crewActor(who), { entityType: "CrmVisit", entityId: stop.crmVisitId }, "started", `${who.name} started work at ${stop.address}`);
    }
  }
  return { ok: true };
}

/**
 * After the crew app (or the game plan admin page) marks a stop done, skipped
 * or pending again, carry that onto the visit: status, who and when, photos,
 * the crew's note, the checklist, and the clock. Stops with no visit behind
 * them are ignored. Safe to call any number of times.
 */
export async function mirrorStop(db: Db, stopId: string, who: Actor, now: Date = new Date()): Promise<void> {
  const stop = await db.gamePlanStop.findUnique({ where: { id: stopId }, include: { doneBy: { select: { id: true, name: true } }, crmVisit: { select: { id: true, jobId: true, status: true, job: { select: { number: true } } } } } });
  const v = stop?.crmVisit;
  if (!stop || !v || v.status === "cancelled") return;
  const ref = { entityType: "CrmVisit", entityId: v.id };
  const checklist = toChecks(stop.checklist);

  if (stop.status === "DONE") {
    const at = stop.doneAt ?? now;
    await db.$transaction([
      db.crmTimeEntry.updateMany({ where: { visitId: v.id, endedAt: null }, data: { endedAt: at } }),
      db.crmVisit.update({
        where: { id: v.id },
        data: { status: "completed", completedAt: at, completedByName: stop.doneBy?.name ?? who.name, photoUrls: stop.photoUrls, crewNote: stop.crewNote, ...(checklist.length ? { checklist } : {}) },
      }),
    ]);
    if (v.status !== "completed") {
      await logCrm(db, who, ref, "completed", `Visit for job #${v.job.number} completed by ${stop.doneBy?.name ?? who.name}${stop.photoUrls.length ? ` with ${stop.photoUrls.length} photo${stop.photoUrls.length === 1 ? "" : "s"}` : ""}`);
      if (stop.doneBy) await awardChecklist(db, stop.id, stop.doneBy.id, checklist, stop.address);
      await maybeFinishJob(db, who, v.jobId, at);
      await onVisitCompleted(db, v.id, now);
    }
  } else if (stop.status === "SKIPPED") {
    await db.$transaction([
      db.crmTimeEntry.updateMany({ where: { visitId: v.id, endedAt: null }, data: { endedAt: stop.doneAt ?? now } }),
      db.crmVisit.update({ where: { id: v.id }, data: { status: "skipped", crewNote: stop.crewNote, completedAt: null } }),
    ]);
    if (v.status !== "skipped") await onVisitChanged(db, v.id, "Not sent: the crew skipped this visit.");
    if (v.status !== "skipped") await logCrm(db, who, ref, "skipped", `Visit for job #${v.job.number} skipped by ${stop.doneBy?.name ?? who.name}: ${stop.crewNote ?? "no reason given"}`);
  } else if (v.status === "completed" || v.status === "skipped") {
    await db.crmVisit.update({ where: { id: v.id }, data: { status: stop.startedAt ? "in_progress" : stop.onMyWayAt ? "on_my_way" : "scheduled", completedAt: null, completedByName: null } });
    await logCrm(db, who, ref, "reopened", `Visit for job #${v.job.number} reopened by ${who.name}`);
    const job = await db.crmJob.findUnique({ where: { id: v.jobId }, select: { status: true, kind: true } });
    if (job?.status === "completed" && job.kind === "one_off") await db.crmJob.update({ where: { id: v.jobId }, data: { status: "active", completedAt: null } });
  }
  // Finished, skipped or reopened from the crew app: the PVS Dispatch task follows. Never throws.
  await syncVisitsToDispatch(db, [v.id]).catch(() => null);
}

/** Optional points for a fully ticked checklist. Does nothing unless the owner switched the rule on. Once per stop. */
async function awardChecklist(db: Db, stopId: string, memberId: string, checklist: CheckItem[], address: string) {
  if (!checklist.length || checklist.some((c) => !c.done)) return;
  const rule = await db.pointRule.findUnique({ where: { autoKey: "crm_checklist" } });
  if (!rule || !rule.active || rule.points === 0) return;
  if (await db.pointEntry.count({ where: { stopId, ruleId: rule.id } })) return;
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  await db.pointEntry.create({ data: { memberId, points: rule.points, reason: rule.label, note: address, date, ruleId: rule.id, stopId } });
}
