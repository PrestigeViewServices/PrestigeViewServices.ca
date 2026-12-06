import type { PhoneVisibility, Prisma, PrismaClient } from "@prisma/client";
import { logCrm, type Actor } from "../crm/activity";

/**
 * Saving and deleting a day's plan from the office.
 *
 * The plan editor sends the whole stop list each time. A stop missing from
 * that list used to be deleted outright, even after a crew had finished it
 * and photographed it. Now a stop with any history is kept, and the editor
 * is told which ones were kept. The whole save is one transaction, so a
 * failure half-way leaves the plan as it was.
 */

type Db = PrismaClient;

export type PlanStopData = {
  id?: string;
  time: string;
  upsell: string;
  address: string;
  service: string;
  note: string;
  customerName: string;
  customerPhone: string;
  phoneVisibility: PhoneVisibility;
};

export type PlanData = {
  crewId: string;
  date: string;
  headline: string;
  truck: string;
  trailer: boolean;
  startTime: string;
  weather: string;
  mission: string;
  brief: string;
  headsUp: string;
  contact: string;
  tomorrowDrop: string;
  leadId: string;
  gear: string[];
  endOfDay: string[];
  published: boolean;
  stops: PlanStopData[];
};

type CheckItem = { label: string; done: boolean; byId: string | null };
function toItems(v: unknown): CheckItem[] {
  if (!Array.isArray(v)) return [];
  const out: CheckItem[] = [];
  for (const x of v) {
    if (x && typeof x === "object" && typeof (x as CheckItem).label === "string") {
      out.push({ label: (x as CheckItem).label, done: !!(x as CheckItem).done, byId: (x as CheckItem).byId ?? null });
    }
  }
  return out;
}

/** What makes a stop part of the record: the crew touched it, or something points at it. */
const STOP_HISTORY = {
  id: true,
  address: true,
  status: true,
  photoUrls: true,
  onMyWayAt: true,
  startedAt: true,
  _count: { select: { points: true, issues: true, fieldLeads: true } },
} satisfies Prisma.GamePlanStopSelect;
type StopHistory = Prisma.GamePlanStopGetPayload<{ select: typeof STOP_HISTORY }>;

export function stopHasHistory(s: StopHistory): boolean {
  return s.status !== "PENDING" || s.photoUrls.length > 0 || !!s.onMyWayAt || !!s.startedAt || s._count.points + s._count.issues + s._count.fieldLeads > 0;
}

export type SavePlanResult = { ok: true; planId: string; kept: string[] } | { ok: false; error: string };

export async function savePlan(db: Db, by: Actor, d: PlanData): Promise<SavePlanResult> {
  const crew = await db.crew.findUnique({ where: { id: d.crewId }, select: { id: true, name: true } });
  if (!crew) return { ok: false, error: "That crew no longer exists. Refresh the page." };
  if (d.leadId) {
    const lead = await db.crewMember.findFirst({ where: { id: d.leadId, crewId: d.crewId }, select: { id: true } });
    if (!lead) return { ok: false, error: "The lead for the day must be on this crew." };
  }

  const out = await db.$transaction(async (tx) => {
    const existing = await tx.gamePlan.findUnique({
      where: { crewId_date: { crewId: d.crewId, date: d.date } },
      select: { id: true, gear: true, endOfDay: true, published: true, stops: { select: STOP_HISTORY } },
    });
    // Keep ticks the crew already made on items whose label did not change.
    const merge = (labels: string[], prev: unknown) => {
      const old = toItems(prev);
      return labels.filter(Boolean).map((label) => old.find((o) => o.label === label) ?? { label, done: false, byId: null });
    };
    const common = {
      headline: d.headline || null,
      truck: d.truck || null,
      trailer: d.trailer,
      startTime: d.startTime || null,
      weather: d.weather || null,
      mission: d.mission || null,
      brief: d.brief || null,
      headsUp: d.headsUp || null,
      contact: d.contact || null,
      tomorrowDrop: d.tomorrowDrop || null,
      leadId: d.leadId || null,
      gear: merge(d.gear, existing?.gear),
      endOfDay: merge(d.endOfDay, existing?.endOfDay),
      published: d.published,
    };
    const plan = existing
      ? await tx.gamePlan.update({ where: { id: existing.id }, data: common, select: { id: true } })
      : await tx.gamePlan.create({ data: { crewId: d.crewId, date: d.date, ...common }, select: { id: true } });

    const mine = new Map((existing?.stops ?? []).map((s) => [s.id, s]));
    const listed = new Set<string>();
    let order = 0;
    for (const s of d.stops) {
      const fields = {
        sortOrder: order++,
        time: s.time || null,
        upsell: s.upsell || null,
        address: s.address,
        service: s.service || null,
        note: s.note || null,
        customerName: s.customerName || null,
        customerPhone: s.customerPhone || null,
        phoneVisibility: s.phoneVisibility,
      };
      // An id only counts if it is one of this plan's own stops. Anything
      // else (a stale page, a stop from another day) is added as a new stop.
      if (s.id && mine.has(s.id)) {
        listed.add(s.id);
        await tx.gamePlanStop.update({ where: { id: s.id }, data: fields });
      } else {
        await tx.gamePlanStop.create({ data: { planId: plan.id, ...fields } });
      }
    }

    const unlisted = [...mine.values()].filter((s) => !listed.has(s.id));
    const keep = unlisted.filter(stopHasHistory);
    const drop = unlisted.filter((s) => !stopHasHistory(s));
    if (drop.length) await tx.gamePlanStop.deleteMany({ where: { id: { in: drop.map((s) => s.id) }, planId: plan.id } });
    // Kept stops go to the end of the list, in the order they were in.
    for (const s of keep) await tx.gamePlanStop.update({ where: { id: s.id }, data: { sortOrder: order++ } });

    return { planId: plan.id, kept: keep.map((s) => s.address), removed: drop.length, created: !existing, wasPublished: existing?.published ?? false };
  });

  const what = out.created ? "Created" : "Saved";
  const pub = d.published ? (out.wasPublished ? "" : ", posted to the crew") : out.wasPublished ? ", pulled back to draft" : " as a draft";
  await logCrm(db, by, { entityType: "GamePlan", entityId: out.planId }, out.created ? "created" : "updated", `${what} ${crew.name}'s plan for ${d.date}${pub}: ${d.stops.length} stops${out.removed ? `, ${out.removed} removed` : ""}`, {
    stops: d.stops.length,
    removed: out.removed,
    kept: out.kept.length,
    published: d.published,
  });
  return { ok: true, planId: out.planId, kept: out.kept };
}

export type DeletePlanResult = { ok: true } | { ok: false; error: string };

/**
 * Deletes a plan only when nothing on it has happened yet. A plan with
 * finished work is part of the record: the office hides it instead.
 */
export async function deletePlan(db: Db, by: Actor, planId: string): Promise<DeletePlanResult> {
  const plan = await db.gamePlan.findUnique({ where: { id: planId }, select: { id: true, date: true, crew: { select: { name: true } }, stops: { select: STOP_HISTORY } } });
  if (!plan) return { ok: true };
  const worked = plan.stops.filter(stopHasHistory).length;
  if (worked) {
    return { ok: false, error: `${worked} stop${worked === 1 ? " has" : "s have"} work recorded (done, skipped, photos or points), so this plan can't be deleted. Save it as a draft to hide it from the crew.` };
  }
  await db.gamePlan.delete({ where: { id: planId } });
  await logCrm(db, by, { entityType: "GamePlan", entityId: planId }, "deleted", `Deleted ${plan.crew.name}'s plan for ${plan.date} (${plan.stops.length} untouched stops)`);
  return { ok: true };
}
