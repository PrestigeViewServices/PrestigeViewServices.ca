import { Prisma, type PrismaClient } from "@prisma/client";
import { getDb } from "@/lib/db";
import { notifyOwner } from "@/lib/notify";
import { recordNotification } from "@/lib/admin-notifications";
import { aiAttemptGate } from "../ai-shared";
import type { AiAttemptCounter } from "../ai-shared";
import { SCOUT_NAME, SCOUT_PATH } from "../brand";
import { comparePlans } from "../diff";
import { buildPlan } from "../engine";
import {
  MARK_KEYS, RUN_FIXED, alertLines, anyTownActive, assembleWeather, backfillPullTimes, carriedAiWords, dropClosedEvents, duePulls,
  housekeepingDue, markDay, markTime, matchStorm, mergeAiWords, newCriticalFlags, nextEventStartAt, nextPinnedRolls, pinStartedRolls,
  plannedEvents, pullPayload, samePins, shouldAlert, shouldStoreRun, shouldTryAi, statusChanged, stormLookBackStart,
  withStaleForecastFlags,
} from "../run-shared";
import type { ClosedStormWindow, FeedKey, StormWindow, StoredPull, Words } from "../run-shared";
import { checkAiText, customerDrafts, explainPlan } from "../text";
import { HOUR, MINUTE, localYmd } from "../time";
import { TOWNS } from "../types";
import type { Config, Plan, PlanChange, PlanSignature, PullResult, TownId, TownOutlook } from "../types";
import { applyOfficialConditions, pullDueMinutes, stitchSeries } from "../weather-parse";
import { WEATHER_FIXED, buildOutlook, lookBackFrom } from "../weather-shared";
import { aiWords } from "./ai";
import type { PlanWords, RunRecord, RunTrigger, StormState } from "./records";
import {
  getConfig, newestPulls, openStorm, readMark, recentMeasurements, saltCounts, saveRun, setStormPins, setStormWindow, syncStormShadow,
  toJson, toRunRecord, toStormRecord, writeMark,
} from "./store";
import { pullAlerts, pullCityPage, pullObservation, pullOpenMeteo } from "./weather-fetch";

/**
 * One Scout check, start to finish:
 *
 *  1. Work out which weather feeds are due and pull them (each pull is stored,
 *     good or bad).
 *  2. Read the stored pulls back and build each town's outlook, with the
 *     yard measurements from the last 48 hours.
 *  3. Find the storm this forecast belongs to, or open one.
 *  4. Run the rules engine. It makes every number and every decision.
 *  5. Compare with the run before and write the words (rules first; the AI
 *     only when it is on, and only to explain).
 *  6. Store the run, alert the dispatcher on a material change, and tidy old
 *     rows once a day.
 *
 * Nothing here publishes anything to the crews and nothing here messages a
 * customer: a person approves the plan first.
 *
 * Never throws: a failure comes back as `{ ok: false, error }` in plain words.
 */
export async function runScout(opts: {
  trigger: RunTrigger;
  by?: string;
  forcePull?: boolean;
  now?: number;
}): Promise<{ ok: true; run: RunRecord; pulled: boolean } | { ok: false; error: string }> {
  const db = getDb();
  if (!db) return { ok: false, error: "The database is not set up yet." };
  try {
    return await runOnce(db, { trigger: opts.trigger, by: opts.by, forcePull: opts.forcePull === true, now: opts.now ?? Date.now() });
  } catch (err) {
    // The log line carries the error only: no plan, no customer data.
    console.error(`${SCOUT_NAME} run failed:`, err instanceof Error ? err.message.slice(0, 500) : "unknown error");
    return { ok: false, error: `${SCOUT_NAME} could not finish its check. Nothing was changed. Try again in a minute.` };
  }
}

async function runOnce(
  db: PrismaClient,
  a: { trigger: RunTrigger; by: string | undefined; forcePull: boolean; now: number }
): Promise<{ ok: true; run: RunRecord; pulled: boolean }> {
  const { now, trigger } = a;
  const config = await getConfig();
  const previousRow = await db.snowPlanRun.findFirst({ orderBy: { createdAt: "desc" } });
  const previous = previousRow ? toRunRecord(previousRow) : null;
  const previousSignature = previousRow ? ((previousRow.signature as unknown as PlanSignature | null) ?? previous?.plan.signature ?? null) : null;

  // 1. Pull the feeds that are due.
  const pulled = await pullDue(db, config, now, previous ? previous.plan : null, a.forcePull);

  // 2. The outlooks, from what is stored. While a storm is open the look-back reaches to its start, so its
  // event keeps one start (and its passes their ids) however long the storm runs.
  const open = await openStormWindows(db);
  const earliestAt = stormLookBackStart(open, now);
  const weather = assembleWeather({
    now, pulls: await storedPulls(db, now, earliestAt), stitch: stitchSeries, applyOfficial: applyOfficialConditions, earliestAt,
  });
  const measurements = await recentMeasurements(db, now);
  const closed = await closedStormWindows(db, now, earliestAt);
  const outlooks = {} as Record<TownId, TownOutlook>;
  for (const town of TOWNS) {
    const outlook = buildOutlook({ now, town, config, series: weather.series[town], alerts: weather.alerts[town], measurements, earliestAt });
    outlooks[town] = dropClosedEvents(outlook, closed);
  }

  // 3. The storm.
  const storm = await stormFor(db, config, outlooks, open, a.by);
  const state: StormState = storm ? storm.state : { down: [], donePassIds: [], onCall: [], pinnedRolls: {} };
  const stormId = storm ? storm.id : null;
  if (stormId) await syncStormShadow(stormId);

  // 4. The plan. Rules only. A pass whose roll time went by since the plan before keeps that time.
  const sameStorm = previous != null && stormId != null && previous.stormId === stormId;
  const pinned = sameStorm ? pinStartedRolls(state.pinnedRolls, previous.plan, now) : state.pinnedRolls;
  const planned: Plan = buildPlan({
    now, config, outlooks,
    down: state.down, donePassIds: state.donePassIds, onCall: state.onCall, pinnedRolls: pinned,
    saltCustomers: await saltCounts(now, config),
  });
  const plan = withStaleForecastFlags(planned, outlooks, config, now);
  if (stormId) {
    const pins = nextPinnedRolls(pinned, plan, now, state.donePassIds);
    if (!samePins(pins, state.pinnedRolls)) await setStormPins(stormId, pins);
  }

  // 5. What changed, and whether this run is worth keeping. A new critical flag is always kept.
  const change: PlanChange = comparePlans(previousSignature, plan.signature, config, now);
  const critical = newCriticalFlags(previous ? previous.plan : null, plan);
  const store = critical.length > 0 || shouldStoreRun({
    trigger, pulled, now, signature: plan.signature, stormId,
    previous: previous ? { createdAt: previous.createdAt, signature: previousSignature, stormId: previous.stormId } : null,
  });
  if (!store && previous) {
    await tidyOnceADay(db, trigger, now, config.timezone, previous.id);
    return { ok: true, run: previous, pulled };
  }

  const words = await wordsFor({ plan, config, outlooks, now, change, previous, stormId });

  // 6. Store, alert, tidy.
  const run = await saveRun(db, {
    createdAt: now, trigger, stormId, plan, outlooks, change, words,
    official: weather.official, observation: weather.observation,
  });
  const alert = shouldAlert({
    trigger, now,
    material: change.material === true,
    statusChanged: statusChanged(previousSignature, plan.signature),
    newCritical: critical.length > 0,
    active: anyTownActive(plan.signature) || anyTownActive(previousSignature),
    lastAlertAt: markTime(await readMark(MARK_KEYS.lastAlert)),
  });
  if (alert) {
    await alertDispatcher(db, alertLines(change, critical, config), now);
    await writeMark(MARK_KEYS.lastAlert, { at: now });
  }
  await tidyOnceADay(db, trigger, now, config.timezone, run.id);
  return { ok: true, run, pulled };
}

// ---------------------------------------------------------------------------
// 1. Pulls
// ---------------------------------------------------------------------------

function fetchFeed(key: FeedKey, config: Config, now: number): Promise<PullResult> | null {
  if (key.feed === "open-meteo" && key.town !== "all") return pullOpenMeteo(key.town, config, now);
  if (key.feed === "eccc-citypage" && key.town !== "all") return pullCityPage(key.town, now);
  if (key.feed === "eccc-alerts") return pullAlerts(now, config);
  if (key.feed === "eccc-swob") return pullObservation(now);
  return null;
}

/** Pulls every feed that is due and stores one row per pull, good or bad. True when at least one feed was pulled. */
async function pullDue(db: PrismaClient, config: Config, now: number, lastPlan: Plan | null, force: boolean): Promise<boolean> {
  const { last } = await newestPulls(db);
  const dueMinutes = pullDueMinutes(now, nextEventStartAt(lastPlan, now), config);
  const due = duePulls({ now, last, dueMinutes, force });
  const jobs = due.flatMap((key) => {
    const job = fetchFeed(key, config, now);
    return job ? [{ key, job }] : [];
  });
  if (jobs.length === 0) return false;
  // The fetchers never throw: a feed that is down comes back as a result with ok false.
  const results = await Promise.all(jobs.map((j) => j.job));
  await Promise.all(
    results.map((r, i) =>
      db.snowWeatherPull.create({
        data: {
          feed: jobs[i].key.feed,
          town: jobs[i].key.town,
          ok: r.ok === true,
          status: typeof r.status === "number" ? Math.round(r.status) : null,
          ms: Math.max(0, Math.round(Number(r.ms) || 0)),
          fetchedAt: new Date(now),
          error: r.error ? String(r.error).slice(0, 500) : null,
          data: toJson({ series: r.series, alerts: r.alerts, official: r.official, observation: r.observation }),
        },
      })
    )
  );
  return true;
}

type PullRow = { feed: string; town: string; ok: boolean; fetchedAt: Date; data: unknown };

function toStoredPull(row: PullRow): StoredPull {
  return { feed: row.feed, town: row.town as StoredPull["town"], ok: row.ok, fetchedAt: row.fetchedAt.getTime(), ...pullPayload(row.data) };
}

/**
 * The good pulls the outlook reads: everything from the look-back window,
 * and for a town whose model forecast has not worked in that window, its last
 * good one however old, with the pulls from the look-back before it.
 */
async function storedPulls(db: PrismaClient, now: number, earliestAt: number | null): Promise<StoredPull[]> {
  const look = RUN_FIXED.lookBackHours * HOUR;
  const select = { feed: true, town: true, ok: true, fetchedAt: true, data: true } as const;
  const rows: PullRow[] = await db.snowWeatherPull.findMany({
    where: { ok: true, fetchedAt: { gte: new Date(now - look), lte: new Date(now) } },
    orderBy: { fetchedAt: "desc" },
    select,
  });
  for (const town of TOWNS) {
    if (rows.some((r) => r.feed === "open-meteo" && r.town === town)) continue;
    const latest = await db.snowWeatherPull.findFirst({
      where: { feed: "open-meteo", town, ok: true, fetchedAt: { lte: new Date(now) } },
      orderBy: { fetchedAt: "desc" },
      select: { fetchedAt: true },
    });
    if (!latest) continue;
    const older: PullRow[] = await db.snowWeatherPull.findMany({
      where: { feed: "open-meteo", town, ok: true, fetchedAt: { gte: new Date(latest.fetchedAt.getTime() - look), lte: latest.fetchedAt } },
      orderBy: { fetchedAt: "desc" },
      select,
    });
    rows.push(...older);
  }
  if (earliestAt != null) rows.push(...(await backfillPulls(db, rows, now, earliestAt)));
  return rows.map(toStoredPull);
}

/**
 * While a storm is open: the older model pulls that hold the hours between
 * the storm's start and the day the pulls above cover, one pull for each day
 * further back. Each pull carries a day of history, so that is enough.
 */
async function backfillPulls(db: PrismaClient, rows: PullRow[], now: number, earliestAt: number): Promise<PullRow[]> {
  const look = RUN_FIXED.lookBackHours * HOUR;
  const fromT = lookBackFrom(now, earliestAt);
  const out: PullRow[] = [];
  for (const town of TOWNS) {
    const have = rows.filter((r) => r.feed === "open-meteo" && r.town === town).map((r) => r.fetchedAt.getTime());
    if (have.length === 0) continue;
    const coveredFrom = Math.max(...have) - look;
    if (coveredFrom <= fromT) continue;
    const oldestRead = new Date(Math.min(...have));
    const older = await db.snowWeatherPull.findMany({
      where: { feed: "open-meteo", town, ok: true, fetchedAt: { gte: new Date(fromT - look), lt: oldestRead } },
      orderBy: { fetchedAt: "desc" },
      select: { fetchedAt: true },
    });
    const times = backfillPullTimes({ times: [...have, ...older.map((r) => r.fetchedAt.getTime())], coveredFrom, fromT });
    const wanted = times.filter((t) => !have.includes(t)).map((t) => new Date(t));
    if (wanted.length === 0) continue;
    const found: PullRow[] = await db.snowWeatherPull.findMany({
      where: { feed: "open-meteo", town, ok: true, fetchedAt: { in: wanted } },
      orderBy: { fetchedAt: "desc" },
      select: { feed: true, town: true, ok: true, fetchedAt: true, data: true },
    });
    out.push(...found);
  }
  return out;
}

// ---------------------------------------------------------------------------
// 3. Storms
// ---------------------------------------------------------------------------

/** Closed storms recent enough that their snow can still be inside the outlook's look-back, however far back that reaches. */
async function closedStormWindows(db: PrismaClient, now: number, earliestAt: number | null): Promise<ClosedStormWindow[]> {
  const lookBack = Math.max(WEATHER_FIXED.lookbackHours * HOUR, now - lookBackFrom(now, earliestAt));
  const reach = lookBack + RUN_FIXED.stormMatchHours * HOUR;
  const rows = await db.snowStorm.findMany({
    where: { status: "closed", endAt: { gte: new Date(now - reach) } },
    select: { id: true, startAt: true, endAt: true, closedAt: true },
  });
  return rows.flatMap((r) =>
    r.closedAt ? [{ id: r.id, startAt: r.startAt.getTime(), endAt: r.endAt.getTime(), closedAt: r.closedAt.getTime() }] : []
  );
}

/** Every open storm's window. Read once a check: the look-back and the storm match both use it. */
async function openStormWindows(db: PrismaClient): Promise<StormWindow[]> {
  const rows = await db.snowStorm.findMany({ where: { status: "open" }, select: { id: true, startAt: true, endAt: true } });
  return rows.map((r) => ({ id: r.id, startAt: r.startAt.getTime(), endAt: r.endAt.getTime() }));
}

/** The open storm this forecast belongs to: an existing one (its window follows the forecast), a new one, or none. */
async function stormFor(
  db: PrismaClient, config: Config, outlooks: Record<TownId, TownOutlook>, open: StormWindow[], by: string | undefined
) {
  const match = matchStorm({ events: plannedEvents(outlooks, config), open, tz: config.timezone });
  if (match.kind === "none") return null;

  let stormId: string;
  if (match.kind === "create") {
    const made = await openStorm({ label: match.label, startAt: match.startAt, endAt: match.endAt }, by);
    if (!made) return null;
    stormId = made.id;
    // Two checks at the same moment can each open the same storm: the first one made stays, the other is taken back.
    const widen = RUN_FIXED.stormMatchHours * HOUR;
    const twins = await db.snowStorm.findMany({
      where: { status: "open", startAt: { lte: new Date(match.endAt + widen) }, endAt: { gte: new Date(match.startAt - widen) } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true },
    });
    if (twins.length > 1 && twins[0].id !== made.id) {
      await db.snowStorm.deleteMany({ where: { id: made.id, publishedAt: null } });
      stormId = twins[0].id;
    }
  } else {
    stormId = match.stormId;
    if (match.kind === "existing") {
      const current = open.find((s) => s.id === match.stormId);
      if (!current || current.startAt !== match.startAt || current.endAt !== match.endAt) {
        await setStormWindow(match.stormId, match.startAt, match.endAt);
      }
    }
  }
  const row = await db.snowStorm.findUnique({ where: { id: stormId } });
  return row ? toStormRecord(row) : null;
}

// ---------------------------------------------------------------------------
// 5. Words
// ---------------------------------------------------------------------------

/**
 * The words that go with the plan. The rules always write them. AI words from
 * the run before are kept while they still hold; otherwise the AI is asked
 * when it should be, and its words are used only when it answers. The AI
 * never changes the plan, and with the AI off or down the rules words stand.
 */
async function wordsFor(a: {
  plan: Plan; config: Config; outlooks: Record<TownId, TownOutlook>; now: number;
  change: PlanChange; previous: RunRecord | null; stormId: string | null;
}): Promise<PlanWords> {
  const { plan, config, outlooks, now } = a;
  const rules: Words = { source: "rules", model: null, explanation: explainPlan(plan, config), customer: customerDrafts(plan, config, now) };
  const carried = carriedAiWords({
    previous: a.previous ? (a.previous.words as Words | null) : null,
    sameStorm: a.previous != null && a.previous.stormId === a.stormId,
    material: a.change.material === true,
    rulesDrafts: rules.customer,
    stillTrue: (text) => checkAiText(text, plan, config, outlooks).ok,
  });
  if (carried) return carried;
  if (!shouldTryAi({ signature: plan.signature, material: a.change.material === true, haveAiWords: false })) return rules;
  if (!(await aiTryAllowed(now, config.timezone))) return rules;
  try {
    const ai = await aiWords({ plan, config, outlooks, now });
    return ai ? mergeAiWords(rules, ai) : rules;
  } catch {
    return rules;
  }
}

/** The settings row that counts how many times the model was asked today. */
const AI_ATTEMPTS_KEY = "aiAttempts";

/**
 * The daily cap on asking the model. Counts this try and says whether it may
 * go ahead. With the AI off nothing is counted. A counter that cannot be read
 * or written never stops a run: the try is allowed.
 */
async function aiTryAllowed(now: number, tz: string): Promise<boolean> {
  if (!(process.env.ANTHROPIC_API_KEY ?? "").trim()) return true;
  try {
    const db = getDb();
    if (!db) return true;
    const row = await db.snowSetting.findUnique({ where: { key: AI_ATTEMPTS_KEY } });
    const gate = aiAttemptGate((row?.value ?? null) as unknown as AiAttemptCounter | null, localYmd(now, tz));
    if (!gate.allowed) return false;
    const value = toJson(gate.next);
    await db.snowSetting.upsert({
      where: { key: AI_ATTEMPTS_KEY },
      create: { key: AI_ATTEMPTS_KEY, value, updatedBy: SCOUT_NAME },
      update: { value, updatedBy: SCOUT_NAME },
    });
    return true;
  } catch {
    return true;
  }
}

// ---------------------------------------------------------------------------
// 6. Alert and housekeeping
// ---------------------------------------------------------------------------

const ALERT_TITLE = `${SCOUT_NAME}: the snow plan changed`;

/**
 * Tells the dispatcher the plan changed: email and text through the owner
 * alert, and one line in the admin feed that opens Scout. The owner alert
 * writes its own feed line pointing at the dashboard, so that line is pointed
 * at Scout instead of adding a second one. Best effort: an alert that cannot
 * be sent never fails the run.
 */
async function alertDispatcher(db: PrismaClient, lines: string[], now: number): Promise<void> {
  const body = lines.join("\n");
  const started = new Date(Math.min(now, Date.now()) - MINUTE);
  try {
    await notifyOwner({ kind: "other", subject: ALERT_TITLE, text: body });
  } catch {
    // notifyOwner does not throw; this is only a seat belt.
  }
  try {
    const fixed = await db.adminNotification.updateMany({
      where: { kind: "system", title: ALERT_TITLE, href: "/admin", createdAt: { gte: started } },
      data: { href: SCOUT_PATH },
    });
    if (fixed.count === 0) await recordNotification({ kind: "system", title: ALERT_TITLE, body, href: SCOUT_PATH, db });
  } catch {
    // The feed line is a convenience; the run is already stored.
  }
}

/**
 * Runs the housekeeping on the first scheduled check of the local day at or
 * after four in the morning, whether or not that check stored a new plan, and
 * notes the day so it runs once. A note that cannot be read or written never
 * stops a check.
 */
async function tidyOnceADay(db: PrismaClient, trigger: RunTrigger, now: number, tz: string, newestRunId: string): Promise<void> {
  if (trigger !== "cron") return;
  const lastDay = markDay(await readMark(MARK_KEYS.housekeeping));
  if (!housekeepingDue({ trigger, now, tz, lastDay })) return;
  await housekeeping(db, now, newestRunId);
  await writeMark(MARK_KEYS.housekeeping, { day: localYmd(now, tz) });
}

/**
 * Once a day: weather pulls older than 30 days go, and so do old plan runs
 * that changed nothing. A run that changed the plan, a run an approved
 * dispatch was made from, and the newest run are always kept.
 */
async function housekeeping(db: PrismaClient, now: number, newestRunId: string): Promise<void> {
  try {
    const cutoff = new Date(now - RUN_FIXED.keepDays * 24 * HOUR);
    await db.snowWeatherPull.deleteMany({ where: { fetchedAt: { lt: cutoff } } });
    const approved = await db.snowStorm.findMany({ where: { dispatch: { not: Prisma.DbNull } }, select: { dispatch: true } });
    const keep = new Set<string>([newestRunId]);
    for (const s of approved) {
      const runId = (s.dispatch as unknown as { runId?: unknown } | null)?.runId;
      if (typeof runId === "string" && runId) keep.add(runId);
    }
    await db.snowPlanRun.deleteMany({ where: { material: false, createdAt: { lt: cutoff }, id: { notIn: [...keep] } } });
  } catch (err) {
    console.error(`${SCOUT_NAME} housekeeping failed:`, err instanceof Error ? err.message.slice(0, 500) : "unknown error");
  }
}
