import { Prisma, type PrismaClient } from "@prisma/client";
import { logCrm, type Actor } from "./activity";
import { clientName } from "./client-shared";
import { money } from "./format";
import { onVisitChanged, onVisitCompleted } from "./reminders";
import { getSetting } from "./settings";
import { torontoDay } from "./quote-shared";
import {
  VISIT_CLOSED,
  VISIT_STATUS_LABEL,
  addDays,
  dayShort,
  mergeChecks,
  occurrences,
  personMinutes,
  simpleTotals,
  toChecks,
  type JobInput,
  type VisitInput,
  type WorkLineInput,
} from "./schedule-shared";
import { syncPlan } from "./crew-sync";
import { removeFromDispatch, syncJobToDispatch, syncVisitsToDispatch } from "./dispatch-tasks";
import { resolvePeople } from "./people";
import { assigneeNames, sameAssignees, toAssignees } from "./people-shared";
import { presetFill } from "./presets";

/**
 * Jobs and visits: create, repeat, move, finish, and time on site.
 * Every function logs who did what. Server-only.
 *
 * Wherever a save refreshes a crew's game plan it also brings the same
 * visits in line with the PVS Dispatch To-do list, after the save. That
 * step never throws and never undoes the save (see dispatch-tasks.ts).
 *
 * A job is the agreement (what, where, how often, for how much). A visit is
 * one trip. Recurring jobs keep about ten weeks of visits made ahead; the
 * daily cron tops them up, so a job with no end date never runs dry and never
 * floods the schedule either.
 */

type Db = PrismaClient;
type Tx = Prisma.TransactionClient;
const nn = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);
/** People as a database value: an empty list is stored as nothing. */
const peopleValue = (v: unknown) => {
  const list = toAssignees(v);
  return list.length ? (list as unknown as Prisma.InputJsonValue) : Prisma.DbNull;
};
const jobRef = (id: string) => ({ entityType: "CrmJob", entityId: id });
const visitRef = (id: string) => ({ entityType: "CrmVisit", entityId: id });

/** How far ahead recurring visits are made. */
export const HORIZON_DAYS = 70;
/** New visits land at the end of the crew's day until someone orders the route. */
const END_OF_ROUTE = 999;

const lineData = (lines: WorkLineInput[]) =>
  lines.map((l, i) => ({ sort: i, name: l.name, description: nn(l.description), qtyHundredths: l.qtyHundredths, unitPriceCents: l.unitPriceCents, unitCostCents: l.unitCostCents ?? 0, taxable: l.taxable }));

async function ownProperty(db: Db | Tx, customerId: string, propertyId: string | null | undefined): Promise<string | null> {
  if (!propertyId) return null;
  const p = await db.property.findFirst({ where: { id: propertyId, customerId }, select: { id: true } });
  if (!p) throw new Error("That property belongs to a different client");
  return p.id;
}
async function realCrew(db: Db | Tx, crewId: string | null | undefined): Promise<string | null> {
  if (!crewId) return null;
  const c = await db.crew.findUnique({ where: { id: crewId }, select: { id: true } });
  if (!c) throw new Error("That crew no longer exists");
  return c.id;
}

/* ---------- jobs ---------- */

export async function createJob(db: Db, actor: Actor, input: { customerId: string; title?: string; propertyId?: string | null; presetId?: string | null }): Promise<string> {
  const client = await db.customer.findUnique({
    where: { id: input.customerId },
    select: { id: true, firstName: true, lastName: true, companyName: true, kind: true, properties: { where: { archivedAt: null }, orderBy: { createdAt: "asc" }, take: 2, select: { id: true } } },
  });
  if (!client) throw new Error("Client not found");
  // One property on file: use it. More than one: staff picks.
  const propertyId = (await ownProperty(db, client.id, input.propertyId)) ?? (client.properties.length === 1 ? client.properties[0].id : null);
  const preset = input.presetId ? await presetFill(db, input.presetId) : null;
  if (input.presetId && !preset) throw new Error("That preset is no longer available. Pick another one.");
  const job = await db.crmJob.create({
    data: {
      customerId: client.id,
      propertyId,
      createdByName: actor.name,
      ...(preset ? { ...preset.job, lines: { create: preset.lines } } : {}),
      title: nn(input.title) ?? preset?.job.title ?? "New job",
    },
  });
  await logCrm(db, actor, jobRef(job.id), "created", `Job #${job.number} started for ${clientName(client)}${preset ? ` from the preset "${preset.name}"` : ""}`);
  return job.id;
}

/** Save the job's details and lines, then bring its visits in line with them. */
export async function saveJob(db: Db, actor: Actor, id: string, input: JobInput, lines: WorkLineInput[]): Promise<{ created: number; removed: number }> {
  const before = await db.crmJob.findUnique({ where: { id }, select: { id: true, number: true, customerId: true, status: true, totalCents: true, kind: true, repeat: true, startDate: true, endDate: true, assignees: true } });
  if (!before) throw new Error("Job not found");
  if (before.status === "archived") throw new Error("Restore the job before changing it");
  const propertyId = await ownProperty(db, before.customerId, input.propertyId);
  const crewId = await realCrew(db, input.crewId);
  const people = await resolvePeople(db, input.assignees, before.assignees);
  const t = simpleTotals(lines);
  const recurring = input.kind === "recurring";
  await db.$transaction(async (tx) => {
    await tx.crmJobLine.deleteMany({ where: { jobId: id } });
    await tx.crmJob.update({
      where: { id },
      data: {
        title: input.title,
        division: input.division,
        propertyId,
        kind: input.kind,
        repeat: recurring ? input.repeat : null,
        intervalDays: recurring && input.repeat === "custom" ? input.intervalDays : null,
        startDate: nn(input.startDate),
        endDate: recurring ? nn(input.endDate) : null,
        crewId,
        windowStart: nn(input.windowStart),
        windowEnd: nn(input.windowEnd),
        durationMin: input.durationMin,
        checklist: input.checklist,
        instructions: nn(input.instructions),
        billing: input.billing,
        notes: nn(input.notes),
        assignees: peopleValue(people),
        subtotalCents: t.subtotalCents,
        taxCents: t.taxCents,
        totalCents: t.totalCents,
        lines: { create: lineData(lines) },
      },
    });
  });
  const changed: string[] = [];
  if (before.totalCents !== t.totalCents) changed.push(`total ${money(before.totalCents)} to ${money(t.totalCents)}`);
  if (before.kind !== input.kind || before.repeat !== (recurring ? input.repeat : null)) changed.push(recurring ? `now repeats (${input.repeat})` : "now a one-off");
  if ((before.startDate ?? "") !== input.startDate) changed.push(`start ${input.startDate || "not set"}`);
  if (recurring && (before.endDate ?? "") !== input.endDate) changed.push(`end ${input.endDate || "open"}`);
  if (!sameAssignees(before.assignees, people)) changed.push(people.length ? `people: ${people.map((p) => p.name).join(", ")}` : "nobody named on it");
  await logCrm(db, actor, jobRef(id), "updated", `Job #${before.number} saved${changed.length ? `: ${changed.join(", ")}` : ""}`);
  return syncJobVisits(db, actor, id);
}

type JobForVisits = Prisma.CrmJobGetPayload<{ include: { lines: true } }>;

function visitTemplate(job: JobForVisits) {
  const lines = job.billing === "per_visit" ? job.lines : [];
  const t = simpleTotals(lines);
  return {
    fields: {
      title: job.title,
      instructions: job.instructions,
      durationMin: job.durationMin,
      windowStart: job.windowStart,
      windowEnd: job.windowEnd,
      subtotalCents: t.subtotalCents,
      taxCents: t.taxCents,
      totalCents: t.totalCents,
    },
    lines: lines.map((l, i) => ({ sort: i, name: l.name, description: l.description, qtyHundredths: l.qtyHundredths, unitPriceCents: l.unitPriceCents, unitCostCents: l.unitCostCents, taxable: l.taxable })),
    labels: toChecks(job.checklist).map((c) => c.label),
  };
}

/**
 * Make the job's visits match the job.
 *
 *  One-off: exactly one visit exists (unscheduled until the job has a date).
 *  Recurring: a visit for each occurrence from today to the horizon.
 *
 * Visits that staff moved or edited by hand ("pinned"), that are under way or
 * finished, or that are already on a crew's game plan are never touched.
 * Safe to run any number of times: each occurrence has a key that can only
 * exist once.
 */
/**
 * `dispatch: false` leaves PVS Dispatch to the caller: the daily cron tops up
 * every repeating job first and then sends all of them in one go, instead of
 * calling Dispatch once per job.
 */
export async function syncJobVisits(db: Db, actor: Actor, jobId: string, today: string = torontoDay(), opts: { dispatch?: boolean } = {}): Promise<{ created: number; removed: number }> {
  const toDispatchToo = opts.dispatch !== false;
  const job = await db.crmJob.findUnique({ where: { id: jobId }, include: { lines: { orderBy: { sort: "asc" } } } });
  if (!job || job.status !== "active") return { created: 0, removed: 0 };
  const tpl = visitTemplate(job);
  const base = { jobId, customerId: job.customerId, propertyId: job.propertyId, crewId: job.crewId, assignees: peopleValue(job.assignees), sortOrder: END_OF_ROUTE, ...tpl.fields, checklist: mergeChecks(tpl.labels, null) };
  let created = 0;
  let removed = 0;
  const affected = new Set<string>();

  // Visits whose PLACE the job still controls: not placed by hand, not started, not sent to a crew.
  const placeable = { jobId, pinned: false, status: "scheduled", stop: null, timeEntries: { none: {} }, OR: [{ date: null }, { date: { gte: today } }] } satisfies Prisma.CrmVisitWhereInput;

  if (job.kind === "recurring") {
    const through = job.endDate && job.endDate < addDays(today, HORIZON_DAYS) ? job.endDate : addDays(today, HORIZON_DAYS);
    const wanted = occurrences(job, today, through);
    const wantedKeys = new Set(wanted.map((d) => `${jobId}:${d}`));
    // Off-pattern visits go, unless someone edited one by hand.
    const stale = (await db.crmVisit.findMany({ where: { ...placeable, edited: false }, select: { id: true, occurrenceKey: true, dispatchState: true } })).filter((v) => !v.occurrenceKey || !wantedKeys.has(v.occurrenceKey));
    if (stale.length) {
      await db.crmVisit.deleteMany({ where: { id: { in: stale.map((v) => v.id) } } });
      removed = stale.length;
      // Their tasks leave the Dispatch Schedule too (the daily status check would catch any this misses).
      const onDispatch = stale.filter((v) => v.dispatchState === "sent" || v.dispatchState === "error").map((v) => v.id);
      if (toDispatchToo && onDispatch.length) await removeFromDispatch(db, onDispatch, { today }).catch(() => 0);
    }
    const have = new Set((await db.crmVisit.findMany({ where: { jobId, occurrenceKey: { not: null } }, select: { occurrenceKey: true } })).map((v) => v.occurrenceKey));
    for (const date of wanted) {
      const occurrenceKey = `${jobId}:${date}`;
      if (have.has(occurrenceKey)) continue;
      try {
        await db.crmVisit.create({ data: { ...base, date, occurrenceKey, lines: { create: tpl.lines } } });
        created++;
        if (job.crewId) affected.add(`${job.crewId}|${date}`);
      } catch (err) {
        // Another run made it first. The unique key did its job.
        if ((err as { code?: string }).code !== "P2002") throw err;
      }
    }
    await db.crmJob.update({ where: { id: jobId }, data: { generatedThrough: through } });
  } else {
    const any = await db.crmVisit.count({ where: { jobId } });
    if (any === 0) {
      await db.crmVisit.create({ data: { ...base, date: job.startDate, lines: { create: tpl.lines } } });
      created = 1;
      if (job.crewId && job.startDate) affected.add(`${job.crewId}|${job.startDate}`);
    }
  }

  // Place: visits nobody placed by hand follow the job's crew (and, for a one-off, its date).
  for (const v of await db.crmVisit.findMany({ where: placeable, select: { id: true, date: true, crewId: true, assignees: true } })) {
    const date = job.kind === "one_off" ? job.startDate : v.date;
    if (v.crewId === job.crewId && v.date === date && sameAssignees(v.assignees, job.assignees)) continue;
    await db.crmVisit.update({ where: { id: v.id }, data: { crewId: job.crewId, assignees: peopleValue(job.assignees), date, propertyId: job.propertyId } });
  }

  // Content: upcoming visits nobody edited by hand carry the job's current lines, notes and checklist,
  // including ones already on a crew's plan (the plan is refreshed below).
  const fresh = await db.crmVisit.findMany({
    where: { jobId, edited: false, status: "scheduled", timeEntries: { none: {} }, OR: [{ date: null }, { date: { gte: today } }] },
    select: { id: true, checklist: true, date: true, crewId: true },
  });
  for (const v of fresh) {
    await db.$transaction([
      db.crmVisitLine.deleteMany({ where: { visitId: v.id } }),
      db.crmVisit.update({ where: { id: v.id }, data: { ...tpl.fields, propertyId: job.propertyId, checklist: mergeChecks(tpl.labels, v.checklist), lines: { create: tpl.lines } } }),
    ]);
    if (v.crewId && v.date) affected.add(`${v.crewId}|${v.date}`);
  }

  if (created || removed) {
    const j = await db.crmJob.findUniqueOrThrow({ where: { id: jobId }, select: { number: true } });
    const parts = [created ? `${created} visit${created === 1 ? "" : "s"} added` : "", removed ? `${removed} removed` : ""].filter(Boolean);
    await logCrm(db, actor, jobRef(jobId), "visits", `Job #${j.number}: ${parts.join(", ")}`);
  }
  for (const key of affected) {
    const [crewId, date] = key.split("|");
    await syncPlan(db, crewId, date).catch(() => {});
  }
  if (toDispatchToo) await syncJobToDispatch(db, jobId, { today }).catch(() => null);
  return { created, removed };
}

/** Daily top-up: every active recurring job gets its next visits. */
export async function extendRecurringJobs(db: Db, actor: Actor, today: string = torontoDay()): Promise<{ jobs: number; created: number }> {
  const jobs = await db.crmJob.findMany({ where: { status: "active", kind: "recurring" }, select: { id: true }, take: 2000 });
  let created = 0;
  // Dispatch is brought in line once, right after, by the cron's Dispatch step.
  for (const j of jobs) created += (await syncJobVisits(db, actor, j.id, today, { dispatch: false })).created;
  return { jobs: jobs.length, created };
}

/** Finish a job. Visits still to come are cancelled so they leave the schedule and the crew app. */
export async function closeJob(db: Db, actor: Actor, id: string, now: Date = new Date()): Promise<void> {
  const job = await db.crmJob.findUnique({ where: { id }, select: { number: true, status: true } });
  if (!job) throw new Error("Job not found");
  if (job.status !== "active") return;
  const open = await db.crmVisit.findMany({ where: { jobId: id, status: { in: ["scheduled", "skipped"] } }, select: { id: true, crewId: true, date: true } });
  await db.$transaction([
    db.crmVisit.updateMany({ where: { id: { in: open.map((v) => v.id) } }, data: { status: "cancelled" } }),
    db.crmJob.update({ where: { id }, data: { status: "completed", completedAt: now } }),
  ]);
  await logCrm(db, actor, jobRef(id), "completed", `Job #${job.number} closed${open.length ? `, ${open.length} remaining visit${open.length === 1 ? "" : "s"} cancelled` : ""}`);
  await syncPlansFor(db, open);
  await toDispatch(db, open.map((v) => v.id));
}

export async function reopenJob(db: Db, actor: Actor, id: string): Promise<void> {
  const job = await db.crmJob.findUnique({ where: { id }, select: { number: true, status: true } });
  if (!job) throw new Error("Job not found");
  if (job.status === "active") return;
  await db.crmJob.update({ where: { id }, data: { status: "active", completedAt: null } });
  await logCrm(db, actor, jobRef(id), "reopened", `Job #${job.number} reopened`);
  await syncJobVisits(db, actor, id);
}

export async function setJobArchived(db: Db, actor: Actor, id: string, archived: boolean): Promise<void> {
  if (!archived) return reopenJob(db, actor, id);
  await closeJob(db, actor, id);
  const job = await db.crmJob.update({ where: { id }, data: { status: "archived" }, select: { number: true } });
  await logCrm(db, actor, jobRef(id), "archived", `Job #${job.number} archived`);
}

/** A one-off job with nothing left to do closes itself. Recurring jobs are closed by a person. */
export async function maybeFinishJob(db: Db, actor: Actor, jobId: string, now: Date) {
  const job = await db.crmJob.findUnique({ where: { id: jobId }, select: { number: true, status: true, kind: true } });
  if (!job || job.status !== "active" || job.kind !== "one_off") return;
  const [open, done] = await Promise.all([
    db.crmVisit.count({ where: { jobId, status: { notIn: VISIT_CLOSED } } }),
    db.crmVisit.count({ where: { jobId, status: "completed" } }),
  ]);
  if (open > 0 || done === 0) return;
  await db.crmJob.update({ where: { id: jobId }, data: { status: "completed", completedAt: now } });
  await logCrm(db, actor, jobRef(jobId), "completed", `Job #${job.number} completed: every visit is done`);
}

/* ---------- visits ---------- */

/** The PVS Dispatch step after a save. Never throws. */
async function toDispatch(db: Db, ids: string[]) {
  await syncVisitsToDispatch(db, ids).catch(() => null);
}

async function syncPlansFor(db: Db, spots: { crewId: string | null; date: string | null }[]) {
  const seen = new Set<string>();
  for (const s of spots) {
    if (!s.crewId || !s.date) continue;
    const key = `${s.crewId}|${s.date}`;
    if (seen.has(key)) continue;
    seen.add(key);
    await syncPlan(db, s.crewId, s.date).catch(() => {});
  }
}

/** Renumber one crew's day 0..n in the order given, then any visits not listed, in their old order. */
async function renumber(db: Db | Tx, date: string, crewId: string | null, firstIds: string[] = []) {
  const all = await db.crmVisit.findMany({ where: { date, crewId, status: { not: "cancelled" } }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, sortOrder: true } });
  const known = new Set(all.map((v) => v.id));
  const ordered = [...firstIds.filter((id) => known.has(id)), ...all.map((v) => v.id).filter((id) => !firstIds.includes(id))];
  for (const [i, id] of ordered.entries()) {
    if (all.find((v) => v.id === id)?.sortOrder !== i) await db.crmVisit.update({ where: { id }, data: { sortOrder: i } });
  }
}

/** An extra visit on a job, added by hand. */
export async function addVisit(db: Db, actor: Actor, jobId: string, date: string | null): Promise<string> {
  const job = await db.crmJob.findUnique({ where: { id: jobId }, include: { lines: { orderBy: { sort: "asc" } } } });
  if (!job) throw new Error("Job not found");
  if (job.status !== "active") throw new Error("Reopen the job before adding a visit");
  const tpl = visitTemplate(job);
  const v = await db.crmVisit.create({
    data: { jobId, customerId: job.customerId, propertyId: job.propertyId, crewId: job.crewId, assignees: peopleValue(job.assignees), sortOrder: END_OF_ROUTE, date, pinned: true, ...tpl.fields, checklist: mergeChecks(tpl.labels, null), lines: { create: tpl.lines } },
  });
  await logCrm(db, actor, visitRef(v.id), "created", `Visit added to job #${job.number}${date ? ` for ${dayShort(date)}` : ", not scheduled yet"}`);
  if (date) await syncPlansFor(db, [{ crewId: job.crewId, date }]);
  await toDispatch(db, [v.id]);
  return v.id;
}

/**
 * Put a visit on a day and a crew (either may be empty), optionally just
 * before another visit on that crew's route. This is what dragging on the
 * schedule calls. Moving a skipped visit books it again.
 */
export async function moveVisit(db: Db, actor: Actor, id: string, to: { date: string | null; crewId: string | null; beforeId?: string | null }): Promise<void> {
  const v = await db.crmVisit.findUnique({ where: { id }, select: { id: true, date: true, crewId: true, status: true, title: true, job: { select: { number: true } } } });
  if (!v) throw new Error("Visit not found");
  if (VISIT_CLOSED.includes(v.status)) throw new Error(`A ${VISIT_STATUS_LABEL[v.status].toLowerCase()} visit cannot be moved`);
  if (v.status === "in_progress") throw new Error("The crew has started this visit. It cannot be moved now.");
  const crewId = await realCrew(db, to.crewId);
  const date = to.date;
  const sameSpot = v.date === date && v.crewId === crewId;
  await db.crmVisit.update({
    where: { id },
    data: { date, crewId, pinned: true, sortOrder: END_OF_ROUTE, ...(v.status === "skipped" || v.status === "on_my_way" ? { status: "scheduled", onMyWayAt: null } : {}) },
  });
  if (date) {
    const others = (await db.crmVisit.findMany({ where: { date, crewId, status: { not: "cancelled" }, id: { not: id } }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true } })).map((x) => x.id);
    const at = to.beforeId ? others.indexOf(to.beforeId) : -1;
    const order = at >= 0 ? [...others.slice(0, at), id, ...others.slice(at)] : [...others, id];
    await renumber(db, date, crewId, order);
  }
  if (!sameSpot) {
    const crew = crewId ? (await db.crew.findUnique({ where: { id: crewId }, select: { name: true } }))?.name : null;
    await logCrm(db, actor, visitRef(id), "moved", `Visit for job #${v.job.number} ${date ? `moved to ${dayShort(date)}` : "taken off the schedule"}${crew ? `, ${crew}` : date ? ", no crew yet" : ""}${v.status === "skipped" ? " (rebooked after a skip)" : ""}`);
  }
  // A new day means the client's old answer no longer applies, and any reminder still waiting is for the wrong day.
  if (v.date !== date) await onVisitChanged(db, id, "Not sent: this visit was moved to another day.");
  await syncPlansFor(db, [{ crewId: v.crewId, date: v.date }, { crewId, date }]);
  await toDispatch(db, [id]);
}

/** Set the stop order for one crew's day (route planning). */
export async function reorderDay(db: Db, actor: Actor, date: string, crewId: string, orderedIds: string[], why = "reordered"): Promise<void> {
  await renumber(db, date, crewId, orderedIds);
  const crew = await db.crew.findUnique({ where: { id: crewId }, select: { name: true } });
  await logCrm(db, actor, { entityType: "CrmRoute", entityId: `${crewId}:${date}` }, "reordered", `${crew?.name ?? "Crew"} route for ${dayShort(date)} ${why}`);
  await syncPlansFor(db, [{ crewId, date }]);
  await toDispatch(db, orderedIds);
}

/** Edit one visit. From here on, edits to the job no longer overwrite what this visit is. */
export async function updateVisit(db: Db, actor: Actor, id: string, input: VisitInput, lines: WorkLineInput[] | null): Promise<void> {
  const v = await db.crmVisit.findUnique({ where: { id }, select: { id: true, date: true, crewId: true, status: true, checklist: true, totalCents: true, assignees: true, job: { select: { number: true } } } });
  if (!v) throw new Error("Visit not found");
  if (v.status === "cancelled") throw new Error("This visit was cancelled. Reopen it first.");
  const people = await resolvePeople(db, input.assignees, v.assignees);
  const peopleChanged = !sameAssignees(v.assignees, people);
  const date = nn(input.date);
  const crewId = await realCrew(db, input.crewId);
  const placeChanged = v.date !== date || v.crewId !== crewId;
  if (placeChanged && v.status !== "scheduled" && v.status !== "skipped") throw new Error("Only a visit that has not started can change day or crew");
  const t = lines ? simpleTotals(lines) : null;
  await db.$transaction(async (tx) => {
    if (lines) await tx.crmVisitLine.deleteMany({ where: { visitId: id } });
    await tx.crmVisit.update({
      where: { id },
      data: {
        title: input.title,
        windowStart: nn(input.windowStart),
        windowEnd: nn(input.windowEnd),
        durationMin: input.durationMin,
        instructions: nn(input.instructions),
        officeNote: nn(input.officeNote),
        checklist: mergeChecks(input.checklist, v.checklist),
        edited: true,
        // Naming people on one visit by hand keeps them: the job no longer moves this visit.
        ...(peopleChanged ? { assignees: peopleValue(people), pinned: true } : {}),
        ...(lines && t ? { subtotalCents: t.subtotalCents, taxCents: t.taxCents, totalCents: t.totalCents, lines: { create: lineData(lines) } } : {}),
      },
    });
  });
  await logCrm(db, actor, visitRef(id), "updated", `Visit for job #${v.job.number} edited${t && t.totalCents !== v.totalCents ? `: total ${money(v.totalCents)} to ${money(t.totalCents)}` : ""}${peopleChanged ? `: ${people.length ? `given to ${assigneeNames(people)}` : "nobody named on it"}` : ""}`);
  if (placeChanged) await moveVisit(db, actor, id, { date, crewId });
  else {
    await syncPlansFor(db, [{ crewId, date }]);
    await toDispatch(db, [id]);
  }
}

/** Staff finishing, skipping, cancelling or reopening a visit from the office. */
export async function setVisitStatus(db: Db, actor: Actor, id: string, action: "complete" | "skip" | "cancel" | "reopen", note = "", now: Date = new Date()): Promise<void> {
  const v = await db.crmVisit.findUnique({ where: { id }, select: { id: true, jobId: true, date: true, crewId: true, status: true, startedAt: true, job: { select: { number: true } } } });
  if (!v) throw new Error("Visit not found");
  const n = nn(note);
  if (action === "complete") {
    if (v.status === "completed") return;
    if (v.status === "cancelled") throw new Error("This visit was cancelled. Reopen it first.");
    await db.$transaction([
      db.crmTimeEntry.updateMany({ where: { visitId: id, endedAt: null }, data: { endedAt: now } }),
      db.crmVisit.update({ where: { id }, data: { status: "completed", completedAt: now, completedByName: actor.name, ...(n ? { officeNote: n } : {}) } }),
      db.gamePlanStop.updateMany({ where: { crmVisitId: id, status: "PENDING" }, data: { status: "DONE", doneAt: now } }),
    ]);
    await logCrm(db, actor, visitRef(id), "completed", `Visit for job #${v.job.number} marked complete from the office`);
    await maybeFinishJob(db, actor, v.jobId, now);
    await onVisitCompleted(db, id, now);
  } else if (action === "skip") {
    if (!n) throw new Error("Say why it was skipped");
    if (VISIT_CLOSED.includes(v.status)) throw new Error("This visit is already closed");
    await db.$transaction([
      db.crmTimeEntry.updateMany({ where: { visitId: id, endedAt: null }, data: { endedAt: now } }),
      db.crmVisit.update({ where: { id }, data: { status: "skipped", crewNote: n } }),
      db.gamePlanStop.updateMany({ where: { crmVisitId: id, status: "PENDING" }, data: { status: "SKIPPED", doneAt: now, crewNote: n } }),
    ]);
    await logCrm(db, actor, visitRef(id), "skipped", `Visit for job #${v.job.number} skipped: ${n}`);
    await onVisitChanged(db, id, "Not sent: this visit was skipped.");
  } else if (action === "cancel") {
    if (v.status === "completed") throw new Error("A completed visit cannot be cancelled");
    await db.$transaction([
      db.crmTimeEntry.updateMany({ where: { visitId: id, endedAt: null }, data: { endedAt: now } }),
      db.crmVisit.update({ where: { id }, data: { status: "cancelled", pinned: true, ...(n ? { officeNote: n } : {}) } }),
    ]);
    await logCrm(db, actor, visitRef(id), "cancelled", `Visit for job #${v.job.number} cancelled${n ? `: ${n}` : ""}`);
    await onVisitChanged(db, id, "Not sent: this visit was cancelled.");
    await syncPlansFor(db, [{ crewId: v.crewId, date: v.date }]);
  } else {
    if (v.status === "scheduled") return;
    await db.$transaction([
      db.crmVisit.update({ where: { id }, data: { status: "scheduled", completedAt: null, completedByName: null, startedAt: null, onMyWayAt: null } }),
      db.gamePlanStop.updateMany({ where: { crmVisitId: id }, data: { status: "PENDING", doneAt: null, doneById: null, startedAt: null, onMyWayAt: null } }),
    ]);
    await logCrm(db, actor, visitRef(id), "reopened", `Visit for job #${v.job.number} reopened (was ${VISIT_STATUS_LABEL[v.status]?.toLowerCase() ?? v.status})`);
    const job = await db.crmJob.findUnique({ where: { id: v.jobId }, select: { status: true, kind: true } });
    if (job?.status === "completed" && job.kind === "one_off") await db.crmJob.update({ where: { id: v.jobId }, data: { status: "active", completedAt: null } });
    await syncPlansFor(db, [{ crewId: v.crewId, date: v.date }]);
  }
  // Completed, skipped or cancelled here: the task leaves Dispatch (unless the crew already ticked it). Reopened: it comes back.
  await toDispatch(db, [id]);
}

/* ---------- time on site ---------- */

export async function addTimeEntry(db: Db, actor: Actor, visitId: string, input: { startedAt: Date; endedAt: Date | null; people: number; note?: string }): Promise<void> {
  const v = await db.crmVisit.findUnique({ where: { id: visitId }, select: { job: { select: { number: true } } } });
  if (!v) throw new Error("Visit not found");
  if (input.endedAt && input.endedAt <= input.startedAt) throw new Error("The end time is before the start time");
  if (input.endedAt && input.endedAt.getTime() - input.startedAt.getTime() > 24 * 3_600_000) throw new Error("That is more than a day. Check the times.");
  const people = Math.min(20, Math.max(1, Math.round(input.people || 1)));
  await db.crmTimeEntry.create({ data: { visitId, startedAt: input.startedAt, endedAt: input.endedAt, people, source: "office", byName: actor.name, note: nn(input.note) } });
  const mins = input.endedAt ? personMinutes([{ ...input, people }]) : 0;
  await logCrm(db, actor, visitRef(visitId), "time_added", `Time added to a visit for job #${v.job.number}: ${people} ${people === 1 ? "person" : "people"}${mins ? `, ${mins} person-minutes` : ", still running"}`);
}

export async function deleteTimeEntry(db: Db, actor: Actor, visitId: string, entryId: string): Promise<void> {
  const e = await db.crmTimeEntry.findFirst({ where: { id: entryId, visitId }, include: { visit: { select: { job: { select: { number: true } } } } } });
  if (!e) return;
  await db.crmTimeEntry.delete({ where: { id: entryId } });
  await logCrm(db, actor, visitRef(visitId), "time_removed", `A time entry was removed from a visit for job #${e.visit.job.number} (${e.people} ${e.people === 1 ? "person" : "people"}, entered by ${e.byName ?? "the crew"})`);
}

/* ---------- costing ---------- */

/** Loaded cost of one person for one hour, set by the owner. 0 = not set. */
export async function labourRateCents(db: Db): Promise<number> {
  const v = await getSetting<number>(db, "costing.labourRateCents", 0);
  return typeof v === "number" && v > 0 && v < 100_000 ? Math.round(v) : 0;
}

export type Costing = { revenueCents: number; personMinutes: number; labourCents: number; perHourCents: number | null; visitsDone: number; visitsOpen: number };

/** What a job has earned and what it took, from completed visits and time on site. */
export async function jobCosting(db: Db, jobId: string, now: Date = new Date()): Promise<Costing> {
  const [job, visits, rate] = await Promise.all([
    db.crmJob.findUnique({ where: { id: jobId }, select: { billing: true, subtotalCents: true } }),
    db.crmVisit.findMany({ where: { jobId, status: { not: "cancelled" } }, select: { status: true, subtotalCents: true, timeEntries: { select: { startedAt: true, endedAt: true, people: true } } } }),
    labourRateCents(db),
  ]);
  const done = visits.filter((v) => v.status === "completed");
  const mins = visits.reduce((a, v) => a + personMinutes(v.timeEntries, now), 0);
  // A fixed-price contract earns its price over the whole job; per-visit work earns as each visit is done.
  const revenue = job?.billing === "fixed" ? job.subtotalCents : done.reduce((a, v) => a + v.subtotalCents, 0);
  return {
    revenueCents: revenue,
    personMinutes: mins,
    labourCents: Math.round((mins / 60) * rate),
    perHourCents: mins > 0 ? Math.round(revenue / (mins / 60)) : null,
    visitsDone: done.length,
    visitsOpen: visits.filter((v) => v.status !== "completed").length,
  };
}
