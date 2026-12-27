import { Prisma, type PrismaClient } from "@prisma/client";
import { callBridge, dispatchBridgeConfig, type BridgeConfig } from "../dispatch-bridge";
import { logCrm, type Actor } from "./activity";
import { crmOn } from "./enabled";
import { torontoDay } from "./quote-shared";
import { getSetting, moduleSource, setSetting } from "./settings";
import {
  MAX_STATUS_IDS,
  MAX_UPSERT,
  dispatchWindow,
  namesValue,
  removedTaskPayload,
  syncDecision,
  toDispatchPeople,
  upsertBody,
  visitToTaskPayload,
  type DispatchGate,
  type DispatchPerson,
  type StatusRow,
  type TaskVisit,
  type UpsertResult,
} from "./dispatch-tasks-shared";

/**
 * Visits on the PVS Dispatch schedule. Server-only.
 *
 * One task per visit, sent with nobody on it: people are given to it in the
 * Dispatch app's Schedule (Dispatch never lets this side overwrite them), and
 * their names come back read-only in `dispatchPeople`. Saving a job
 * or a visit here calls `syncVisitsToDispatch` AFTER the save: it never
 * throws and never undoes the save. A problem is written on the visit
 * (`dispatchError`) and the daily cron tries again.
 *
 * What comes back from Dispatch is only who is on it and "the crew ticked it
 * done": that sets `dispatchPeople`, `dispatchDoneAt` / `dispatchDoneBy` and
 * nothing else. It never
 * completes the visit, never sends the client a message and never queues
 * anything in the outbox. Staff press Mark complete on the visit for that.
 *
 * The dispatch columns are written with plain SQL on purpose: Prisma would
 * bump `updatedAt`, and `updatedAt` is the version Dispatch uses to ignore
 * repeats. Writing our own bookkeeping must not look like a new edit.
 */

type Db = PrismaClient;
type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
export type BridgeOpts = { cfg?: BridgeConfig | null; fetchImpl?: FetchLike; today?: string; now?: Date; timeoutMs?: number };

export const SETTING_SWITCH = "dispatch.tasks";
export const SETTING_PEOPLE = "dispatch.people";
const PEOPLE_TTL_MS = 5 * 60_000;

/** No connection at all while the CRM is off: every function below then does nothing and marks nothing. */
const resolveCfg = (opts: BridgeOpts) => (!crmOn() ? null : opts.cfg === undefined ? dispatchBridgeConfig() : opts.cfg);

export async function dispatchGate(db: Db, cfg: BridgeConfig | null = resolveCfg({})): Promise<DispatchGate> {
  if (!cfg) return { configured: false, switchOn: false, jobsOnCrm: false };
  const [sw, jobs] = await Promise.all([getSetting<string>(db, SETTING_SWITCH, "off"), moduleSource(db, "jobs")]);
  return { configured: true, switchOn: sw === "on", jobsOnCrm: jobs === "crm" };
}

const VISIT_FOR_TASK = {
  id: true,
  updatedAt: true,
  status: true,
  date: true,
  windowStart: true,
  windowEnd: true,
  durationMin: true,
  title: true,
  instructions: true,
  checklist: true,
  dispatchState: true,
  dispatchSentAt: true,
  dispatchTaskId: true,
  job: { select: { number: true } },
  customer: { select: { firstName: true, lastName: true, companyName: true, kind: true, updatedAt: true } },
  // gateCode is read only so it can be taken out of the free text. It is never sent.
  property: { select: { streetAddress: true, street2: true, city: true, accessNotes: true, petNotes: true, gateCode: true, updatedAt: true } },
  lines: { orderBy: { sort: "asc" }, select: { name: true, description: true } },
  crew: { select: { name: true } },
} satisfies Prisma.CrmVisitSelect;

async function mark(db: Db, id: string, f: { state: string | null; taskId: string | null; error: string | null; at: Date }) {
  await db.$executeRaw`UPDATE "CrmVisit" SET "dispatchState" = ${f.state}, "dispatchTaskId" = ${f.taskId}, "dispatchError" = ${f.error}, "dispatchSyncedAt" = ${f.at} WHERE "id" = ${id}`;
}

const chunks = <T,>(list: T[], n: number) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));
const TASK_ID = /^[0-9a-f-]{36}$/i;

export type SyncSummary = { sent: number; closed: number; failed: number; skipped: number };
const NONE: SyncSummary = { sent: 0, closed: 0, failed: 0, skipped: 0 };

/**
 * Bring these visits in line with Dispatch. Never throws: whatever goes
 * wrong is written on the visits and counted in `failed`.
 */
export async function syncVisitsToDispatch(db: Db, ids: (string | null | undefined)[], opts: BridgeOpts = {}): Promise<SyncSummary> {
  const unique = [...new Set(ids.filter((x): x is string => !!x))].slice(0, 1000);
  try {
    const cfg = resolveCfg(opts);
    if (!cfg || !unique.length) return { ...NONE, skipped: unique.length };
    const gate = await dispatchGate(db, cfg);
    if (!gate.switchOn) return { ...NONE, skipped: unique.length };
    const today = opts.today ?? torontoDay(opts.now);
    const visits = await db.crmVisit.findMany({ where: { id: { in: unique } }, select: VISIT_FOR_TASK });
    const before = new Map(visits.map((v) => [v.id, v]));
    const outgoing: TaskVisit[] = [];
    let skipped = unique.length - visits.length;
    for (const v of visits) {
      const d = syncDecision(v, gate, today);
      if (d.send === "open") outgoing.push(visitToTaskPayload(v, "open", undefined, today));
      else if (d.send === "closed") outgoing.push(visitToTaskPayload(v, "closed", d.reason, today));
      else skipped++;
    }
    const sum: SyncSummary = { ...NONE, skipped };
    for (const batch of chunks(outgoing, MAX_UPSERT)) await sendBatch(db, cfg, batch, before, sum, opts);
    return sum;
  } catch {
    return { ...NONE, failed: unique.length };
  }
}

async function sendBatch(db: Db, cfg: BridgeConfig, batch: TaskVisit[], before: Map<string, { dispatchState: string | null; dispatchTaskId: string | null }>, sum: SyncSummary, opts: BridgeOpts) {
  const at = opts.now ?? new Date();
  const body = upsertBody(batch);
  // The last check found money or contact details: nothing in this batch leaves. It cannot happen with the payload
  // as built (the tests prove it); this is here so a future change fails safe instead of sending a price.
  const res = body
    ? await callBridge<{ results?: unknown }>(cfg, body, { fetchImpl: opts.fetchImpl })
    : ({ ok: false, status: 400, error: "Held back: it would have sent a price or contact details to PVS Dispatch." } as const);
  const results = new Map<string, UpsertResult>();
  if (res.ok && Array.isArray(res.data.results)) for (const r of res.data.results as UpsertResult[]) if (r && typeof r.visit_id === "string") results.set(r.visit_id, r);
  for (const t of batch) {
    const prior = before.get(t.visit_id);
    const r = results.get(t.visit_id);
    const taskId = r?.task_id && TASK_ID.test(r.task_id) ? r.task_id : (prior?.dispatchTaskId ?? null);
    try {
      if (!res.ok || !r || r.result === "error") {
        const why = !res.ok ? res.error : !r ? "PVS Dispatch did not answer for this visit. It will try again." : "PVS Dispatch could not save this visit. It will try again.";
        // A visit never sent stays "never sent" unless this was an attempt to send it.
        await mark(db, t.visit_id, { state: t.state === "open" || prior?.dispatchState ? "error" : null, taskId, error: why, at });
        sum.failed++;
      } else if (t.state === "closed") {
        await mark(db, t.visit_id, { state: "closed", taskId, error: null, at });
        sum.closed++;
      } else {
        await mark(db, t.visit_id, { state: "sent", taskId, error: null, at });
        sum.sent++;
      }
    } catch {
      sum.failed++;
    }
  }
}

export type StatusSummary = { checked: number; done: number; undone: number; removed: number; error: string | null };
/* The status pull writes only dispatchPeople, dispatchDoneAt, dispatchDoneBy and dispatchSyncedAt. */

/**
 * Ask Dispatch whether the crew ticked these visits done (no ids: every
 * visit Dispatch holds open, and visits deleted here are closed there).
 *
 * "Done" is only recorded: `dispatchDoneAt` / `dispatchDoneBy`. The visit's
 * status, the outbox and every client message are left alone.
 */
export async function pullDispatchStatus(db: Db, visitIds?: string[], opts: BridgeOpts = {}): Promise<StatusSummary> {
  const sum: StatusSummary = { checked: 0, done: 0, undone: 0, removed: 0, error: null };
  try {
    const cfg = resolveCfg(opts);
    if (!cfg) return sum;
    const gate = await dispatchGate(db, cfg);
    if (!gate.switchOn) return sum;
    let ids: string[] | undefined;
    if (visitIds) {
      ids = (await db.crmVisit.findMany({ where: { id: { in: visitIds.slice(0, 1000) }, dispatchState: { in: ["sent", "error"] } }, select: { id: true } })).map((v) => v.id).slice(0, MAX_STATUS_IDS);
      if (!ids.length) return sum;
    }
    const res = await callBridge<{ visits?: unknown }>(cfg, ids ? { action: "status", visit_ids: ids } : { action: "status" }, { fetchImpl: opts.fetchImpl, timeoutMs: opts.timeoutMs });
    if (!res.ok) return { ...sum, error: res.error };
    const rows = (Array.isArray(res.data.visits) ? res.data.visits : []) as StatusRow[];
    const known = new Map((await db.crmVisit.findMany({ where: { id: { in: rows.map((r) => String(r?.visit_id ?? "")) } }, select: { id: true, status: true, dispatchDoneAt: true, dispatchPeople: true } })).map((v) => [v.id, v]));
    const now = opts.now ?? new Date();
    const missing: string[] = [];
    for (const r of rows) {
      if (!r || typeof r.visit_id !== "string") continue;
      const v = known.get(r.visit_id);
      if (!v) {
        if (!ids) missing.push(r.visit_id);
        continue;
      }
      sum.checked++;
      // Who the app gave it to. Read only: shown on the visit, the job and the schedule.
      if (r.task !== "gone" && Array.isArray(r.people)) {
        const names = namesValue(r.people);
        if (names !== v.dispatchPeople) await db.$executeRaw`UPDATE "CrmVisit" SET "dispatchPeople" = ${names}, "dispatchSyncedAt" = ${now} WHERE "id" = ${v.id}`;
      }
      if (r.task === "done") {
        if (v.dispatchDoneAt || v.status === "completed" || v.status === "cancelled") continue;
        const at = r.done_at && !Number.isNaN(Date.parse(r.done_at)) ? new Date(r.done_at) : now;
        const by = namesValue(r.done_by) || null;
        await db.$executeRaw`UPDATE "CrmVisit" SET "dispatchDoneAt" = ${at}, "dispatchDoneBy" = ${by}, "dispatchSyncedAt" = ${now} WHERE "id" = ${v.id}`;
        sum.done++;
      } else if ((r.task === "open" || r.task === "started") && v.dispatchDoneAt) {
        // The crew un-ticked it in Dispatch.
        await db.$executeRaw`UPDATE "CrmVisit" SET "dispatchDoneAt" = NULL, "dispatchDoneBy" = NULL, "dispatchSyncedAt" = ${now} WHERE "id" = ${v.id}`;
        sum.undone++;
      }
    }
    if (missing.length) {
      const today = opts.today ?? torontoDay(now);
      sum.removed += await closeRemoved(cfg, missing.slice(0, 500), today, now, opts);
    }
    return sum;
  } catch {
    return { ...sum, error: "PVS Dispatch could not be checked. It will try again." };
  }
}

async function closeRemoved(cfg: BridgeConfig, ids: string[], today: string, now: Date, opts: BridgeOpts): Promise<number> {
  let n = 0;
  for (const batch of chunks(ids, MAX_UPSERT)) {
    const body = upsertBody(batch.map((id) => removedTaskPayload(id, today, now.getTime())));
    if (!body) continue;
    const r = await callBridge(cfg, body, { fetchImpl: opts.fetchImpl });
    if (r.ok) n += batch.length;
  }
  return n;
}

/**
 * Visits just deleted here (a repeating job's schedule changed) that were on
 * Dispatch: close their tasks as removed. Never throws; if Dispatch is down,
 * the daily status check closes them instead.
 */
export async function removeFromDispatch(db: Db, visitIds: string[], opts: BridgeOpts = {}): Promise<number> {
  try {
    const ids = [...new Set(visitIds)].filter(Boolean);
    const cfg = resolveCfg(opts);
    if (!cfg || !ids.length) return 0;
    if (!(await dispatchGate(db, cfg)).switchOn) return 0;
    const now = opts.now ?? new Date();
    return await closeRemoved(cfg, ids.slice(0, 500), opts.today ?? torontoDay(now), now, opts);
  } catch {
    return 0;
  }
}

/** Status for visits shown on a page. Quick, and silent when Dispatch is off or slow. */
export async function refreshDispatchStatusFor(db: Db, visitIds: string[], opts: BridgeOpts = {}): Promise<void> {
  if (!visitIds.length) return;
  await pullDispatchStatus(db, visitIds, { timeoutMs: 4000, ...opts }).catch(() => null);
}

export type PeopleList = { people: DispatchPerson[]; at: string | null; error: string | null; configured: boolean };

/** Dispatch's active people, kept for five minutes. Falls back to the last good list when Dispatch cannot be reached. */
export async function listDispatchPeople(db: Db, opts: BridgeOpts & { force?: boolean } = {}): Promise<PeopleList> {
  const cfg = resolveCfg(opts);
  const cached = await getSetting<{ at?: unknown; people?: unknown } | null>(db, SETTING_PEOPLE, null);
  const at = cached && typeof cached.at === "string" ? cached.at : null;
  const cachedPeople = toDispatchPeople(cached?.people);
  if (!cfg) return { people: [], at: null, error: null, configured: false };
  const now = opts.now ?? new Date();
  if (!opts.force && at && now.getTime() - Date.parse(at) < PEOPLE_TTL_MS) return { people: cachedPeople, at, error: null, configured: true };
  const res = await callBridge<{ people?: unknown }>(cfg, { action: "people" }, { fetchImpl: opts.fetchImpl, timeoutMs: 6000 });
  if (!res.ok) return { people: cachedPeople, at, error: res.error, configured: true };
  const people = toDispatchPeople(res.data.people);
  await setSetting(db, SETTING_PEOPLE, { at: now.toISOString(), people }, "PVS Dispatch").catch(() => {});
  return { people, at: now.toISOString(), error: null, configured: true };
}

/**
 * "Send to Dispatch" while Jobs is still run from Jobber: mark these visits
 * (one, or a whole day) as wanted on Dispatch, then send them.
 */
export async function sendToDispatch(db: Db, actor: Actor, where: { visitId: string } | { date: string }, opts: BridgeOpts = {}): Promise<SyncSummary & { marked: number }> {
  const now = opts.now ?? new Date();
  const filter: Prisma.CrmVisitWhereInput = "visitId" in where ? { id: where.visitId } : { date: where.date, status: { in: ["scheduled", "on_my_way", "in_progress"] } };
  const rows = await db.crmVisit.findMany({ where: filter, select: { id: true, dispatchSentAt: true }, take: 500 });
  const fresh = rows.filter((r) => !r.dispatchSentAt).map((r) => r.id);
  if (fresh.length) await db.crmVisit.updateMany({ where: { id: { in: fresh } }, data: { dispatchSentAt: now } });
  const out = await syncVisitsToDispatch(db, rows.map((r) => r.id), opts);
  const ref = "visitId" in where ? { entityType: "CrmVisit", entityId: where.visitId } : { entityType: "CrmRoute", entityId: `dispatch:${where.date}` };
  await logCrm(db, actor, ref, "sent_to_dispatch", `${rows.length} visit${rows.length === 1 ? "" : "s"} sent to the PVS Dispatch To-do list${out.failed ? ` (${out.failed} could not be sent yet)` : ""}`);
  return { ...out, marked: fresh.length };
}

/**
 * Daily: send visits coming into the two-week window, close the ones that
 * left it, retry the ones that failed, then check what the crews finished.
 */
export async function runDispatchSync(db: Db, opts: BridgeOpts = {}): Promise<{ on: boolean; sync?: SyncSummary; status?: StatusSummary }> {
  const cfg = resolveCfg(opts);
  if (!cfg) return { on: false };
  const gate = await dispatchGate(db, cfg);
  if (!gate.switchOn) return { on: false };
  const today = opts.today ?? torontoDay(opts.now);
  const w = dispatchWindow(today);
  const wanted: Prisma.CrmVisitWhereInput = { date: { gte: w.from, lte: w.to }, status: { in: ["scheduled", "on_my_way", "in_progress"] }, ...(gate.jobsOnCrm ? {} : { dispatchSentAt: { not: null } }) };
  const rows = await db.crmVisit.findMany({ where: { OR: [wanted, { dispatchState: { in: ["sent", "error"] } }] }, select: { id: true }, orderBy: { date: "asc" }, take: 1000 });
  // What the crews finished first, so a done task that is about to leave the window is still recorded here.
  const status = await pullDispatchStatus(db, undefined, { ...opts, cfg, today });
  const sync = await syncVisitsToDispatch(db, rows.map((r) => r.id), { ...opts, cfg, today });
  return { on: true, sync, status };
}

/** After a job is saved: every visit of it that Dispatch could care about. Cheap no-op while Dispatch is off. */
export async function syncJobToDispatch(db: Db, jobId: string, opts: BridgeOpts = {}): Promise<SyncSummary> {
  try {
    const cfg = resolveCfg(opts);
    if (!cfg) return NONE;
    const gate = await dispatchGate(db, cfg);
    if (!gate.switchOn) return NONE;
    const w = dispatchWindow(opts.today ?? torontoDay(opts.now));
    const rows = await db.crmVisit.findMany({ where: { jobId, OR: [{ date: { gte: w.from, lte: w.to } }, { dispatchState: { in: ["sent", "error"] } }] }, select: { id: true }, take: 500 });
    return await syncVisitsToDispatch(db, rows.map((r) => r.id), { ...opts, cfg });
  } catch {
    return { ...NONE, failed: 1 };
  }
}
