import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient, ReservationStatus, SnowPlanRun, SnowStorm } from "@prisma/client";
import { getDb } from "@/lib/db";
import { logCrm, type Actor } from "@/lib/crm/activity";
import { SCOUT_NAME } from "../brand";
import { mergeConfig, validateConfig } from "../config-validate";
import { DEFAULT_CONFIG, cloneConfig } from "../defaults";
import { learnedMinPerDriveway, reviewEvent, scorecard, shadowState } from "../learning";
import {
  FEEDS, RUN_FIXED, cleanStormState, crewSheetStormId, describeConfigChange, describeStateChange, feedHealth, groupSalt,
  nextDispatchVersion, patchStormState, planPassCount, routeHistory, seasonStartAt, stormIsShadow,
} from "../run-shared";
import type { FeedLast } from "../run-shared";
import { dispatchSections, dispatchText, textWithoutSaltList, withoutSaltAddresses } from "../text";
import { HOUR } from "../time";
import { TOWNS } from "../types";
import type { ActualLog, Config, EventReview, Measurement, Observation, OfficialForecast, Plan, PlanChange, PlanSignature, TownId, TownOutlook } from "../types";
import type {
  AckRecord, DispatchSnapshot, FeedHealth, PlanWords, RunRecord, RunTrigger, ScoutView, SeasonView, StormRecord, StormState,
} from "./records";

/**
 * Scout's reads and writes. Everything Scout keeps lives in its own Snow*
 * tables; the only other table it reads is WinterReservation (the salt
 * add-on list, read only), and the only other tables it writes are the
 * activity log and the admin notification feed.
 *
 * With no database every function returns quickly with nothing (null, an
 * empty list, the default settings) so the page can say "not set up" instead
 * of crashing. A storm that no longer exists, or a closed one, is refused in
 * plain words.
 */

const CONFIG_KEY = "config";
const NO_DATABASE = "The database is not set up yet.";

/**
 * The reservation statuses that mean a live customer. The rest of the admin
 * counts CONFIRMED and COMPLETED as confirmed customers; NEW and CONTACTED
 * are still pending, DECLINED is out.
 */
const LIVE_RESERVATION_STATUSES: ReservationStatus[] = ["CONFIRMED", "COMPLETED"];

/** The most storms the season page reads at once. */
const SEASON_STORMS = 100;

// ---------------------------------------------------------------------------
// Small helpers shared with the run loop
// ---------------------------------------------------------------------------

/** Who did it, for the activity log. No name means Scout itself (the scheduled check). */
export function actorOf(by: string | null | undefined): Actor {
  const name = (by ?? "").trim();
  return name ? { name, kind: "office" } : { name: SCOUT_NAME, kind: "system" };
}

/** A typed value as plain JSON for a JSON column: no undefined, no class instances. */
export function toJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value ?? null)) as Prisma.InputJsonValue;
}

const stormRef = (id: string) => ({ entityType: "snow_storm", entityId: id });

export function toRunRecord(row: SnowPlanRun): RunRecord {
  return {
    id: row.id,
    createdAt: row.createdAt.getTime(),
    trigger: row.trigger as RunTrigger,
    stormId: row.stormId,
    plan: row.plan as unknown as Plan,
    outlooks: row.outlooks as unknown as Record<TownId, TownOutlook>,
    change: row.change as unknown as PlanChange,
    words: row.words as unknown as PlanWords,
    official: row.official as unknown as Record<TownId, OfficialForecast | null>,
    observation: (row.observation as unknown as Observation | null) ?? null,
  };
}

export function toStormRecord(row: SnowStorm): StormRecord {
  return {
    id: row.id,
    label: row.label,
    startAt: row.startAt.getTime(),
    endAt: row.endAt.getTime(),
    status: row.status === "closed" ? "closed" : "open",
    shadow: row.shadow,
    state: cleanStormState(row.state),
    dispatch: (row.dispatch as unknown as DispatchSnapshot | null) ?? null,
    publishedAt: row.publishedAt ? row.publishedAt.getTime() : null,
    actual: (row.actual as unknown as ActualLog | null) ?? null,
    review: (row.review as unknown as EventReview | null) ?? null,
    costCents: row.costCents,
    closedAt: row.closedAt ? row.closedAt.getTime() : null,
    createdAt: row.createdAt.getTime(),
  };
}

/** The saved settings, or null when none have been saved yet. A database error is passed on, never papered over with defaults. */
async function savedConfig(db: PrismaClient): Promise<Config | null> {
  const row = await db.snowSetting.findUnique({ where: { key: CONFIG_KEY } });
  return row ? mergeConfig(row.value) : null;
}

async function writeConfig(db: PrismaClient, config: Config, by: string | null): Promise<void> {
  const value = toJson(config);
  await db.snowSetting.upsert({
    where: { key: CONFIG_KEY },
    create: { key: CONFIG_KEY, value, updatedBy: by },
    update: { value, updatedBy: by },
  });
}

async function closedStormCount(db: PrismaClient): Promise<number> {
  return db.snowStorm.count({ where: { status: "closed" } });
}

/**
 * A small value Scout keeps for itself between checks (when it last alerted,
 * the day it last tidied up), read from its own settings table. Null when
 * there is none, no database, or the read fails: a mark that cannot be read
 * never stops a check.
 */
export async function readMark(key: string): Promise<unknown> {
  try {
    const db = getDb();
    if (!db) return null;
    const row = await db.snowSetting.findUnique({ where: { key } });
    return row ? row.value : null;
  } catch {
    return null;
  }
}

/** Writes one of Scout's own marks. Best effort: a mark that cannot be written never stops a check. */
export async function writeMark(key: string, value: unknown): Promise<void> {
  try {
    const db = getDb();
    if (!db) return;
    const json = toJson(value);
    await db.snowSetting.upsert({ where: { key }, create: { key, value: json, updatedBy: SCOUT_NAME }, update: { value: json, updatedBy: SCOUT_NAME } });
  } catch {
    // Nothing to do: the next check tries again.
  }
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

/** The settings Scout runs on: the saved ones laid over the defaults, or the defaults when nothing is saved or there is no database. */
export async function getConfig(): Promise<Config> {
  const db = getDb();
  if (!db) return cloneConfig(DEFAULT_CONFIG);
  return (await savedConfig(db)) ?? cloneConfig(DEFAULT_CONFIG);
}

/** Checks the settings, saves them when they are sound, and logs what changed. Nothing is saved when there is a problem. */
export async function saveConfig(config: Config, by: string): Promise<{ ok: boolean; problems: string[] }> {
  const problems = validateConfig(config);
  if (problems.length > 0) return { ok: false, problems };
  const db = getDb();
  if (!db) return { ok: false, problems: [NO_DATABASE] };
  const before = await savedConfig(db);
  await writeConfig(db, config, by || null);
  const summary = before ? describeConfigChange(before, mergeConfig(toJson(config))) : "Settings saved for the first time.";
  if (summary !== "No settings changed.") {
    await logCrm(db, actorOf(by), { entityType: "snow_setting", entityId: CONFIG_KEY }, "settings_saved", summary);
  }
  return { ok: true, problems: [] };
}

// ---------------------------------------------------------------------------
// Weather pulls
// ---------------------------------------------------------------------------

/** For every feed: its newest pull, and when it last worked and was last tried. */
export async function newestPulls(db: PrismaClient): Promise<{ last: FeedLast[]; newest: { feed: string; town: string; ok: boolean; fetchedAt: number; error: string | null }[] }> {
  const rows = await Promise.all(
    FEEDS.map(async (key) => {
      const where = { feed: key.feed, town: key.town };
      const newest = await db.snowWeatherPull.findFirst({
        where, orderBy: { fetchedAt: "desc" }, select: { ok: true, fetchedAt: true, error: true },
      });
      if (!newest) return { key, newest: null, lastOkAt: null };
      if (newest.ok) return { key, newest, lastOkAt: newest.fetchedAt.getTime() };
      const good = await db.snowWeatherPull.findFirst({
        where: { ...where, ok: true }, orderBy: { fetchedAt: "desc" }, select: { fetchedAt: true },
      });
      return { key, newest, lastOkAt: good ? good.fetchedAt.getTime() : null };
    })
  );
  return {
    last: rows.map((r) => ({ ...r.key, lastOkAt: r.lastOkAt, lastTryAt: r.newest ? r.newest.fetchedAt.getTime() : null })),
    newest: rows.flatMap((r) =>
      r.newest ? [{ feed: r.key.feed, town: r.key.town, ok: r.newest.ok, fetchedAt: r.newest.fetchedAt.getTime(), error: r.newest.error }] : []
    ),
  };
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

type MeasurementRow = { id: string; town: string; cm: number; measuredAt: Date; note: string | null; by: string | null };

function toMeasurement(row: MeasurementRow): (Measurement & { id: string; by: string | null }) | null {
  const town = TOWNS.find((t) => t === row.town);
  if (!town) return null;
  const m: Measurement & { id: string; by: string | null } = { id: row.id, town, at: row.measuredAt.getTime(), cm: row.cm, by: row.by };
  if (row.note) m.note = row.note;
  return m;
}

/** Yard measurements from the last 48 hours, newest first. */
export async function recentMeasurements(db: PrismaClient, now: number): Promise<(Measurement & { id: string; by: string | null })[]> {
  const rows = await db.snowMeasurement.findMany({
    where: { measuredAt: { gte: new Date(now - RUN_FIXED.measurementHours * HOUR) } },
    orderBy: { measuredAt: "desc" },
    select: { id: true, town: true, cm: true, measuredAt: true, note: true, by: true },
  });
  return rows.flatMap((r) => {
    const m = toMeasurement(r);
    return m ? [m] : [];
  });
}

/** Everything the Scout page needs in one read. Null when there is no database. */
export async function loadView(now: number): Promise<ScoutView | null> {
  const db = getDb();
  if (!db) return null;
  const config = await getConfig();
  const [runRow, closed, measurements, crewTotal, pulls] = await Promise.all([
    db.snowPlanRun.findFirst({ orderBy: { createdAt: "desc" } }),
    closedStormCount(db),
    recentMeasurements(db, now),
    // The same people who can sign in to the crew app.
    db.crewMember.count({ where: { active: true, pinHash: { not: null }, crew: { active: true } } }),
    newestPulls(db),
  ]);
  const run = runRow ? toRunRecord(runRow) : null;
  const previous = runRow
    ? await db.snowPlanRun.findFirst({
        where: { createdAt: { lt: runRow.createdAt } }, orderBy: { createdAt: "desc" }, select: { id: true, createdAt: true },
      })
    : null;

  // The storm being worked: the newest run's storm while it is open, else the open storm that started last.
  let stormRow = run?.stormId ? await db.snowStorm.findFirst({ where: { id: run.stormId, status: "open" } }) : null;
  if (!stormRow) stormRow = await db.snowStorm.findFirst({ where: { status: "open" }, orderBy: { startAt: "desc" } });
  const storm = stormRow ? toStormRecord(stormRow) : null;
  const acks = storm && storm.dispatch && storm.publishedAt != null ? await listAcks(storm.id, storm.dispatch.version) : [];
  const feeds: FeedHealth[] = feedHealth(pulls.newest, now);

  return {
    config,
    configProblems: validateConfig(config),
    run,
    previous: previous ? { id: previous.id, createdAt: previous.createdAt.getTime() } : null,
    storm,
    shadow: shadowState(closed, config),
    measurements,
    acks,
    crewTotal,
    feeds,
    aiOn: Boolean(process.env.ANTHROPIC_API_KEY),
  };
}

// ---------------------------------------------------------------------------
// Measurements
// ---------------------------------------------------------------------------

/** Records a snow depth measured at the yard. */
export async function addMeasurement(m: { town: TownId; cm: number; at: number; note?: string }, by: string): Promise<void> {
  const db = getDb();
  if (!db) return;
  if (!TOWNS.includes(m.town)) throw new Error("Pick the town the measurement is for.");
  if (typeof m.cm !== "number" || !Number.isFinite(m.cm) || m.cm < 0) throw new Error("Enter the depth in centimetres, 0 or more.");
  if (typeof m.at !== "number" || !Number.isFinite(m.at)) throw new Error("Enter when the depth was measured.");
  const note = (m.note ?? "").trim().slice(0, 500);
  const row = await db.snowMeasurement.create({
    data: { town: m.town, cm: m.cm, measuredAt: new Date(m.at), note: note || null, by: (by ?? "").trim() || null },
  });
  await logCrm(db, actorOf(by), { entityType: "snow_measurement", entityId: row.id }, "measurement_added", `Measured ${m.cm} cm at the yard for ${m.town === "pembroke" ? "Pembroke" : "Petawawa"}.`);
}

/** Removes a measurement entered by mistake. */
export async function deleteMeasurement(id: string, by: string): Promise<void> {
  const db = getDb();
  if (!db) return;
  const row = await db.snowMeasurement.findUnique({ where: { id } });
  if (!row) return;
  await db.snowMeasurement.deleteMany({ where: { id } });
  await logCrm(db, actorOf(by), { entityType: "snow_measurement", entityId: id }, "measurement_deleted", `Removed the ${row.cm} cm yard measurement for ${row.town === "pembroke" ? "Pembroke" : "Petawawa"}.`);
}

// ---------------------------------------------------------------------------
// Plan runs
// ---------------------------------------------------------------------------

/** Stores one plan run. Used by the run loop. */
export async function saveRun(
  db: PrismaClient,
  run: Omit<RunRecord, "id" | "createdAt"> & { createdAt: number }
): Promise<RunRecord> {
  const signature: PlanSignature = run.plan.signature;
  const row = await db.snowPlanRun.create({
    data: {
      createdAt: new Date(run.createdAt),
      trigger: run.trigger,
      stormId: run.stormId,
      plan: toJson(run.plan),
      outlooks: toJson(run.outlooks),
      change: toJson(run.change),
      words: toJson(run.words),
      official: toJson(run.official),
      ...(run.observation ? { observation: toJson(run.observation) } : {}),
      signature: toJson(signature),
      material: run.change.material === true,
    },
  });
  return toRunRecord(row);
}

// ---------------------------------------------------------------------------
// Storms
// ---------------------------------------------------------------------------

export async function getStorm(id: string): Promise<StormRecord | null> {
  const db = getDb();
  if (!db || !id) return null;
  const row = await db.snowStorm.findUnique({ where: { id } });
  return row ? toStormRecord(row) : null;
}

/** Storms, newest first. */
export async function listStorms(limit: number): Promise<StormRecord[]> {
  const db = getDb();
  if (!db) return [];
  const take = Math.max(1, Math.min(SEASON_STORMS, Math.floor(Number(limit)) || 1));
  const rows = await db.snowStorm.findMany({ orderBy: { startAt: "desc" }, take });
  return rows.map(toStormRecord);
}

/**
 * Opens a storm. It starts in shadow mode while fewer storms have been closed
 * than the settings ask for. Used by the run loop when the forecast shows an
 * event no open storm covers.
 */
export async function openStorm(a: { label: string; startAt: number; endAt: number }, by?: string): Promise<StormRecord | null> {
  const db = getDb();
  if (!db) return null;
  const config = await getConfig();
  const shadow = stormIsShadow(await closedStormCount(db), config);
  const row = await db.snowStorm.create({
    data: {
      label: a.label.slice(0, 120),
      startAt: new Date(a.startAt),
      endAt: new Date(Math.max(a.startAt, a.endAt)),
      shadow,
      state: toJson(cleanStormState(null)),
    },
  });
  await logCrm(db, actorOf(by), stormRef(row.id), "storm_opened", `Opened ${row.label}${shadow ? " in shadow mode: plan and compare only" : ""}.`);
  // A new storm takes every older open storm out of the crew app, so crews are never left reading the sheet of the storm before.
  const stale = await db.snowStorm.findMany({ where: { status: "open", publishedAt: { not: null }, id: { not: row.id } }, select: { id: true, label: true } });
  for (const s of stale) {
    await db.snowStorm.updateMany({ where: { id: s.id, status: "open" }, data: { publishedAt: null } });
    await logCrm(db, actorOf(by), stormRef(s.id), "dispatch_unpublished", `Took the dispatch for ${s.label} out of the crew app: ${row.label} was opened after it.`);
  }
  return toStormRecord(row);
}

/**
 * Keeps a storm's shadow flag in step with the settings: it is worked out
 * from how many storms are closed now, not fixed when the storm was opened.
 * A storm that turns out to be in shadow mode is also taken out of the crew
 * app, so a shadow storm is never published. Returns the flag as it now
 * stands. Closed storms are left as they were.
 */
async function syncShadow(db: PrismaClient, row: SnowStorm, config: Config): Promise<boolean> {
  if (row.status === "closed") return row.shadow;
  const shadow = stormIsShadow(await closedStormCount(db), config);
  if (shadow === row.shadow && !(shadow && row.publishedAt)) return shadow;
  await db.snowStorm.updateMany({ where: { id: row.id, status: "open" }, data: shadow ? { shadow, publishedAt: null } : { shadow } });
  const n = config.rules.shadowEvents;
  const summary = shadow
    ? `${row.label} is in shadow mode: fewer than ${n} ${n === 1 ? "storm has" : "storms have"} been closed, so it is plan and compare only${row.publishedAt ? " and its dispatch was taken out of the crew app" : ""}.`
    : `${row.label} is out of shadow mode: ${n} ${n === 1 ? "storm has" : "storms have"} been closed, so its plan can be approved.`;
  await logCrm(db, actorOf(null), stormRef(row.id), "storm_shadow_changed", summary);
  return shadow;
}

/** The run loop's call: brings an open storm's shadow flag up to date. Best effort, and null when it could not be done. */
export async function syncStormShadow(stormId: string): Promise<boolean | null> {
  try {
    const db = getDb();
    if (!db) return null;
    const row = await db.snowStorm.findUnique({ where: { id: stormId } });
    if (!row) return null;
    return await syncShadow(db, row, await getConfig());
  } catch {
    return null;
  }
}

/**
 * Stores the roll times of the passes that have started or are done, so the
 * next plan keeps them. Written by the run loop only: nothing the dispatcher
 * typed is touched, nothing is logged, and a failure never stops a check.
 */
export async function setStormPins(stormId: string, pinnedRolls: Record<string, number>): Promise<void> {
  try {
    const db = getDb();
    if (!db) return;
    const row = await db.snowStorm.findUnique({ where: { id: stormId } });
    if (!row || row.status === "closed") return;
    const state = patchStormState(cleanStormState(row.state), { pinnedRolls });
    await db.snowStorm.updateMany({ where: { id: stormId, status: "open" }, data: { state: toJson(state) } });
  } catch {
    // The next check works the pins out again.
  }
}

/** Moves an open storm's window to follow the forecast. */
export async function setStormWindow(stormId: string, startAt: number, endAt: number): Promise<void> {
  const db = getDb();
  if (!db) return;
  await db.snowStorm.updateMany({
    where: { id: stormId, status: "open" },
    data: { startAt: new Date(startAt), endAt: new Date(Math.max(startAt, endAt)) },
  });
}

async function openStormRow(db: PrismaClient, stormId: string): Promise<SnowStorm> {
  const row = await db.snowStorm.findUnique({ where: { id: stormId } });
  if (!row) throw new Error("That storm no longer exists.");
  if (row.status === "closed") throw new Error("That storm is closed, so it can no longer be changed.");
  return row;
}

/** Records what the dispatcher told Scout: units down, passes done, on-call stops. Only the parts named are replaced. */
export async function setStormState(stormId: string, patch: Partial<StormState>, by: string): Promise<void> {
  const db = getDb();
  if (!db) return;
  const row = await openStormRow(db, stormId);
  const before = cleanStormState(row.state);
  const after = patchStormState(before, patch);
  const summary = describeStateChange(before, after);
  if (!summary) return;
  await db.snowStorm.update({ where: { id: stormId }, data: { state: toJson(after) } });
  await logCrm(db, actorOf(by), stormRef(stormId), "storm_state_changed", `${row.label}: ${summary}.`);
}

/**
 * The same as setStormState, for a change worked out from the state as it is
 * right now: the storm row is locked (SELECT ... FOR UPDATE) inside one
 * transaction, `edit` is applied to what is stored, and the result is saved
 * before the lock is let go. Two people tapping at once therefore never undo
 * each other's change. Says whether anything changed, and the state after;
 * `gone` when the storm no longer exists or is closed. Used by the My PVS app
 * route; the website's own buttons still use setStormState.
 */
export async function editStormState(
  stormId: string,
  edit: (current: StormState) => Partial<StormState>,
  by: string
): Promise<{ gone: true } | { gone: false; changed: boolean; state: StormState }> {
  const db = getDb();
  if (!db) return { gone: true };
  const out = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "SnowStorm" WHERE "id" = ${stormId} FOR UPDATE`;
    const row = await tx.snowStorm.findUnique({ where: { id: stormId } });
    if (!row || row.status !== "open") return { gone: true as const };
    const before = cleanStormState(row.state);
    const after = patchStormState(before, edit(before));
    const summary = describeStateChange(before, after);
    if (!summary) return { gone: false as const, changed: false, state: before, label: row.label, summary };
    await tx.snowStorm.update({ where: { id: stormId }, data: { state: toJson(after) } });
    return { gone: false as const, changed: true, state: after, label: row.label, summary };
  });
  if (out.gone) return { gone: true };
  if (out.changed) await logCrm(db, actorOf(by), stormRef(stormId), "storm_state_changed", `${out.label}: ${out.summary}.`);
  return { gone: false, changed: out.changed, state: out.state };
}

// ---------------------------------------------------------------------------
// One fresh plan at a time, for the My PVS app
// ---------------------------------------------------------------------------

/** Where the lease lives in Scout's own settings table. */
const RUN_LEASE_KEY = "app-run-lease";

/**
 * Takes the lease on "making a fresh plan for the app", or null when someone
 * holds it. A lease, not a Postgres advisory lock: the production database is
 * reached through a pooler, where a session lock can be taken on one
 * connection and given back on another, and a transaction lock would hold a
 * pooled connection open for the whole run while the run needs others. The
 * claim is one atomic statement (insert, or take over only when the last
 * lease has run out), and a lease that is never given back (a crash) runs
 * out on its own after `ms`.
 */
export async function claimRunLease(ms: number, now: number = Date.now()): Promise<string | null> {
  const db = getDb();
  if (!db) return null;
  const token = randomUUID();
  const value = JSON.stringify({ token, until: now + ms });
  const rows = await db.$queryRaw<{ key: string }[]>`
    INSERT INTO "SnowSetting" ("key", "value", "updatedAt", "updatedBy")
    VALUES (${RUN_LEASE_KEY}, ${value}::jsonb, NOW(), ${SCOUT_NAME})
    ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value", "updatedAt" = NOW()
    WHERE COALESCE(("SnowSetting"."value"->>'until')::bigint, 0) < ${String(now)}::bigint
    RETURNING "key"`;
  return rows.length === 1 ? token : null;
}

/** Gives the lease back, only if it is still ours. */
export async function releaseRunLease(token: string): Promise<void> {
  const db = getDb();
  if (!db) return;
  await db.$executeRaw`DELETE FROM "SnowSetting" WHERE "key" = ${RUN_LEASE_KEY} AND "value"->>'token' = ${token}`;
}

/**
 * Approves the newest plan for a storm: freezes it as the Snow Event Dispatch
 * and publishes it. This is the only thing that makes anything show in the
 * crew app. Refused in shadow mode, for a plan that is no longer the newest,
 * and for a plan with no passes.
 */
export async function approveStorm(stormId: string, runId: string, by: string, now: number): Promise<{ ok: boolean; error?: string }> {
  const db = getDb();
  if (!db) return { ok: false, error: NO_DATABASE };
  const row = await db.snowStorm.findUnique({ where: { id: stormId } });
  if (!row) return { ok: false, error: "That storm no longer exists." };
  if (row.status === "closed") return { ok: false, error: "That storm is closed." };
  const config = await getConfig();
  // Shadow mode is worked out now, from how many storms are closed, not from what was true when the storm was opened.
  if (await syncShadow(db, row, config)) {
    const n = config.rules.shadowEvents;
    return { ok: false, error: `Shadow mode: the first ${n} ${n === 1 ? "event is" : "events are"} plan and compare only.` };
  }
  const newest = await db.snowPlanRun.findFirst({ where: { stormId }, orderBy: { createdAt: "desc" } });
  if (!newest || newest.id !== runId) {
    return { ok: false, error: "That plan is out of date: a newer plan exists for this storm. Look over the newest plan, then approve it." };
  }
  const run = toRunRecord(newest);
  if (planPassCount(run.plan) === 0) return { ok: false, error: "This plan has no passes, so there is nothing to dispatch." };

  const opts = { outlooks: run.outlooks, saltList: await saltList(now, config), shadow: false };
  const snapshot: DispatchSnapshot = {
    version: nextDispatchVersion(row.dispatch as unknown as { version?: unknown } | null),
    approvedAt: now,
    approvedBy: (by ?? "").trim() || SCOUT_NAME,
    runId: run.id,
    plan: run.plan,
    sections: dispatchSections(run.plan, config, opts),
    // The text is the copy for the group chat. It is built without the salt list, so a street address never goes into a chat.
    text: dispatchText(run.plan, config, { outlooks: run.outlooks, shadow: false }),
  };
  await db.snowStorm.update({ where: { id: stormId }, data: { dispatch: toJson(snapshot), publishedAt: new Date(now) } });
  await logCrm(db, actorOf(by), stormRef(stormId), "dispatch_approved", `Approved the plan for ${row.label}: dispatch version ${snapshot.version} is now showing to the crews.`, { runId: run.id, version: snapshot.version });
  return { ok: true };
}

/** Takes the dispatch out of the crew app. The frozen plan is kept, so the next approval carries on the version count. */
export async function unpublishStorm(stormId: string, by: string): Promise<void> {
  const db = getDb();
  if (!db) return;
  const row = await db.snowStorm.findUnique({ where: { id: stormId } });
  if (!row) throw new Error("That storm no longer exists.");
  if (!row.publishedAt) return;
  await db.snowStorm.update({ where: { id: stormId }, data: { publishedAt: null } });
  await logCrm(db, actorOf(by), stormRef(stormId), "dispatch_unpublished", `Took the dispatch for ${row.label} out of the crew app.`);
}

/** Records what was really done in the storm. */
export async function logActual(stormId: string, actual: ActualLog, by: string): Promise<void> {
  const db = getDb();
  if (!db) return;
  const row = await openStormRow(db, stormId);
  await db.snowStorm.update({ where: { id: stormId }, data: { actual: toJson(actual) } });
  await logCrm(db, actorOf(by), stormRef(stormId), "actual_logged", `Logged what was really done in ${row.label}: ${actual.passes?.length ?? 0} ${(actual.passes?.length ?? 0) === 1 ? "pass" : "passes"}.`);
}

/**
 * Closes a storm: compares the last plan with what was really done, stores
 * the review, takes the dispatch out of the crew app, and drops the salt
 * add-on addresses from the frozen dispatch it keeps. Then the learning
 * loop: each route with a real time this storm gets its minutes per driveway
 * worked out again from its real times in this and earlier closed storms, and
 * the settings are updated when there is enough to go on and the result
 * passes the settings checks. Nothing else in the settings is touched.
 */
export async function closeStorm(stormId: string, by: string, now: number): Promise<{ ok: boolean; error?: string }> {
  const db = getDb();
  if (!db) return { ok: false, error: NO_DATABASE };
  const row = await db.snowStorm.findUnique({ where: { id: stormId } });
  if (!row) return { ok: false, error: "That storm no longer exists." };
  if (row.status === "closed") return { ok: false, error: "That storm is already closed." };
  const storm = toStormRecord(row);
  if (!storm.actual) return { ok: false, error: "Log what was really done before closing the storm." };

  const lastRun = await db.snowPlanRun.findFirst({ where: { stormId }, orderBy: { createdAt: "desc" }, select: { plan: true } });
  const plan = lastRun ? (lastRun.plan as unknown as Plan) : storm.dispatch ? storm.dispatch.plan : null;
  if (!plan) return { ok: false, error: "No plan was saved for this storm, so there is nothing to compare what was done with." };

  const saved = await savedConfig(db);
  const config = saved ?? cloneConfig(DEFAULT_CONFIG);
  const costCents = Math.round(plan.money?.totalCostCents ?? 0);
  const review = reviewEvent({ eventId: storm.id, plan, actual: storm.actual, config, costCents });
  // The salt add-on addresses are only needed while the storm is worked: the frozen dispatch is kept without them.
  const kept: DispatchSnapshot | null = storm.dispatch
    ? { ...storm.dispatch, sections: withoutSaltAddresses(storm.dispatch.sections), text: textWithoutSaltList(storm.dispatch.text) }
    : null;
  await db.snowStorm.update({
    where: { id: stormId },
    data: {
      status: "closed", closedAt: new Date(now), review: toJson(review), costCents, publishedAt: null,
      ...(kept ? { dispatch: toJson(kept) } : {}),
    },
  });
  await logCrm(db, actorOf(by), stormRef(stormId), "storm_closed", `Closed ${row.label}${row.shadow ? " (shadow mode)" : ""}.`);

  // The learning loop.
  const timed = Object.keys(storm.actual.routeMinutes ?? {}).filter((id) => {
    const m = storm.actual?.routeMinutes?.[id];
    return typeof m === "number" && Number.isFinite(m) && m > 0;
  });
  if (timed.length === 0) return { ok: true };
  const closedRows = await db.snowStorm.findMany({
    where: { status: "closed" }, orderBy: { closedAt: "asc" }, select: { closedAt: true, actual: true },
  });
  const history = closedRows.map((r) => ({
    closedAt: r.closedAt ? r.closedAt.getTime() : 0,
    routeMinutes: (r.actual as unknown as ActualLog | null)?.routeMinutes ?? null,
  }));
  const learned: { name: string; from: number | null; to: number; basis: string }[] = [];
  for (const routeId of timed) {
    const route = config.routes.find((r) => r.id === routeId);
    if (!route) continue;
    const result = learnedMinPerDriveway(route, routeHistory(routeId, history), config);
    if (result.value == null || result.value === route.minPerDriveway) continue;
    learned.push({ name: route.name, from: route.minPerDriveway, to: result.value, basis: result.basis });
    route.minPerDriveway = result.value;
  }
  if (learned.length === 0) return { ok: true };
  // Settings that would not pass the checks are never written. The storm is closed either way.
  const learnedProblems = validateConfig(config);
  if (learnedProblems.length > 0) {
    console.error(`${SCOUT_NAME} did not save the learned route times: the settings would have ${learnedProblems.length} ${learnedProblems.length === 1 ? "problem" : "problems"}.`);
    return { ok: true };
  }
  await writeConfig(db, config, SCOUT_NAME);
  for (const l of learned) {
    await logCrm(
      db, actorOf(null), stormRef(stormId), "route_pace_learned",
      `${l.name}: minutes per driveway ${l.from == null ? "blank" : l.from} to ${l.to}. ${l.basis}`
    );
  }
  return { ok: true };
}

/** The season so far: the scorecard over closed storms, and the storms themselves, newest first. */
export async function seasonView(): Promise<SeasonView | null> {
  const db = getDb();
  if (!db) return null;
  const storms = (await db.snowStorm.findMany({ orderBy: { startAt: "desc" }, take: SEASON_STORMS })).map(toStormRecord);
  const reviews: EventReview[] = [];
  const actuals: ActualLog[] = [];
  for (const s of storms) {
    if (s.status !== "closed" || !s.review || !s.actual) continue;
    reviews.push(s.review);
    actuals.push(s.actual);
  }
  return { scorecard: scorecard(reviews, actuals), storms };
}

// ---------------------------------------------------------------------------
// The crew sheet
// ---------------------------------------------------------------------------

/**
 * The dispatch showing in the crew app right now: the open storm opened last,
 * and only when it is published. An older open storm never shows, so crews
 * cannot be left reading the sheet of a storm the forecast has moved on from.
 */
export async function publishedDispatch(): Promise<{ storm: StormRecord; snapshot: DispatchSnapshot } | null> {
  const db = getDb();
  if (!db) return null;
  const open = await db.snowStorm.findMany({ where: { status: "open" }, select: { id: true, createdAt: true, publishedAt: true } });
  const id = crewSheetStormId(open.map((s) => ({ id: s.id, createdAt: s.createdAt.getTime(), publishedAt: s.publishedAt ? s.publishedAt.getTime() : null })));
  if (!id) return null;
  const row = await db.snowStorm.findUnique({ where: { id } });
  if (!row || row.status !== "open" || !row.publishedAt) return null;
  const storm = toStormRecord(row);
  return storm.dispatch ? { storm, snapshot: storm.dispatch } : null;
}

/** A crew member's "I read it" for one version of the dispatch. Once per person and version: a second tap changes nothing. */
export async function ackDispatch(stormId: string, version: number, member: { id: string; name: string; crewName: string }): Promise<void> {
  const db = getDb();
  if (!db) return;
  if (!stormId || !member?.id || !Number.isInteger(version) || version < 1) return;
  const key = { stormId, version, crewMemberId: member.id };
  const already = await db.snowDispatchAck.findUnique({ where: { stormId_version_crewMemberId: key } });
  if (already) return;
  try {
    await db.snowDispatchAck.create({
      data: { ...key, memberName: member.name.slice(0, 120), crewName: member.crewName.slice(0, 120) },
    });
  } catch (err) {
    // Two taps at the same moment: the first one counted. Anything else is a real failure and is passed on.
    if ((err as { code?: unknown } | null)?.code === "P2002") return;
    throw err;
  }
  await logCrm(db, { name: member.name, kind: "crew" }, stormRef(stormId), "dispatch_read", `${member.name} (${member.crewName}) read dispatch version ${version}.`);
}

/** Who has read one version of a storm's dispatch, first to last. */
export async function listAcks(stormId: string, version: number): Promise<AckRecord[]> {
  const db = getDb();
  if (!db) return [];
  const rows = await db.snowDispatchAck.findMany({ where: { stormId, version }, orderBy: { ackAt: "asc" } });
  return rows.map((r) => ({ memberId: r.crewMemberId, memberName: r.memberName, crewName: r.crewName, at: r.ackAt.getTime() }));
}

// ---------------------------------------------------------------------------
// Salt add-on customers (read only)
// ---------------------------------------------------------------------------

/**
 * The salt add-on stops by town, street addresses only. This is the one place
 * Scout reads customer data. It is read only, and it goes no further than the
 * signed-in admin page and the published crew sheet: never to the AI, never
 * into a log line.
 *
 * Only this winter's reservations count. The reservation table has no season
 * column, so the season is told from when the reservation was made: on or
 * after the most recent "Winter season starts" day in the settings, in the
 * company time zone. Last winter's confirmed and completed reservations are
 * left off. `now` says which winter is meant (the time of the run or of the
 * approval); left out, it is the present moment.
 */
export async function saltList(now: number = Date.now(), config?: Config): Promise<Record<TownId, string[]>> {
  const db = getDb();
  if (!db) return groupSalt([]);
  const settings = config ?? (await getConfig());
  // Saved settings always carry a readable day (mergeConfig sees to that). The starting value is the backstop.
  const since =
    seasonStartAt(now, settings.rules.saltSeasonStart, settings.timezone) ??
    seasonStartAt(now, DEFAULT_CONFIG.rules.saltSeasonStart, settings.timezone);
  const rows = await db.winterReservation.findMany({
    where: {
      saltingAddOn: true,
      status: { in: LIVE_RESERVATION_STATUSES },
      ...(since != null ? { createdAt: { gte: new Date(since) } } : {}),
    },
    select: { streetAddress: true, city: true },
  });
  return groupSalt(rows);
}

/** How many salt add-on stops each town has this winter. The engine only needs the count. */
export async function saltCounts(now: number = Date.now(), config?: Config): Promise<Record<TownId, number>> {
  const list = await saltList(now, config);
  const out = {} as Record<TownId, number>;
  for (const town of TOWNS) out[town] = list[town].length;
  return out;
}
