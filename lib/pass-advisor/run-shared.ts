import type {
  Config, Flag, HourPoint, Observation, OfficialForecast, Plan, PlanChange, PlanSignature, PullResult, SnowEvent, SourceSeries,
  Tier, TownId, TownOutlook, WeatherAlert,
} from "./types";
import { TIERS, TOWNS } from "./types";
import { shadowState } from "./learning";
import { HOUR, MINUTE, addDays, atLocal, fmtDay, fmtDayTime, localParts, localYmd } from "./time";
import { WEATHER_FIXED, lookBackFrom } from "./weather-shared";

/**
 * The decisions the Scout run loop makes, as plain functions: which weather
 * feeds are due, which storm a forecast belongs to, whether a plan is worth
 * storing, whether the dispatcher should be alerted, whether the AI should be
 * asked for words. Pure: no database, no network, no clock. The run loop
 * (server/run.ts) and the store (server/store.ts) do the reading and writing
 * and call these with the facts.
 */

/**
 * Fixed housekeeping numbers of the run loop. These are not service rules (the
 * service rules all live in Config): they say how the loop looks after itself.
 */
export const RUN_FIXED = {
  /** A storm's window is widened by this many hours each side when it is matched to the forecast. */
  stormMatchHours: 6,
  /** No feed is asked twice inside this many minutes, not even by the Refresh button. */
  minPullGapMin: 5,
  /** An unchanged plan is not stored again inside this many minutes. */
  sameRunMin: 60,
  /** Earlier pulls, warnings and the public forecast are used for this many hours. */
  lookBackHours: 24,
  /** A yard measurement counts for this many hours. */
  measurementHours: 48,
  /** Housekeeping runs once a day, on the first scheduled check at or after this local hour. */
  housekeepingHour: 4,
  /** Weather pulls and unremarkable plan runs are deleted after this many days. */
  keepDays: 30,
  /** The dispatcher gets at most one "the plan changed" alert inside this many minutes. A status change or a new critical flag is never held back. */
  alertGapMin: 60,
  /** A measurement time typed up to this many minutes ahead of the clock is taken as right now. */
  measurementAheadMin: 10,
  /** A measurement time typed later than now is taken as last night's only when that was within this many hours. */
  measurementYesterdayHours: 12,
} as const;

// ---------------------------------------------------------------------------
// Weather feeds: which ones are due
// ---------------------------------------------------------------------------

export type FeedKey = { feed: string; town: TownId | "all" };

/** Every feed Scout pulls: the model forecast and the city page for each town, then the alerts and the station reading. */
export const FEEDS: FeedKey[] = [
  ...TOWNS.map((town): FeedKey => ({ feed: "open-meteo", town })),
  ...TOWNS.map((town): FeedKey => ({ feed: "eccc-citypage", town })),
  { feed: "eccc-alerts", town: "all" },
  { feed: "eccc-swob", town: "all" },
];

/** When a feed last worked and when it was last tried, UTC ms. Null when never. */
export type FeedLast = FeedKey & { lastOkAt: number | null; lastTryAt: number | null };

/**
 * The feeds to pull right now.
 *
 * A feed is due when its last good pull is at least `dueMinutes` old (or it
 * has never worked). The hosting plan runs the schedule once in every clock
 * hour, at no fixed minute, so age is also counted in clock hours: a pull made
 * at 1:55 is one hour old at 2:03. Without that, an hourly pull would slip to
 * every second hour whenever the schedule ran a little early.
 *
 * `force` (the Refresh button) pulls every feed. Either way no feed is asked
 * again within a few minutes of the last try, whether that try worked or not.
 */
export function duePulls(a: { now: number; last: FeedLast[]; dueMinutes: number; force: boolean }): FeedKey[] {
  const out: FeedKey[] = [];
  for (const key of FEEDS) {
    const last = a.last.find((l) => l.feed === key.feed && l.town === key.town);
    const lastTryAt = last?.lastTryAt ?? null;
    const lastOkAt = last?.lastOkAt ?? null;
    if (lastTryAt != null && a.now - lastTryAt < RUN_FIXED.minPullGapMin * MINUTE) continue;
    if (a.force || lastOkAt == null) {
      out.push(key);
      continue;
    }
    const ageMin = (a.now - lastOkAt) / MINUTE;
    const clockHoursApart = Math.floor(a.now / HOUR) - Math.floor(lastOkAt / HOUR);
    if (ageMin >= a.dueMinutes || clockHoursApart * 60 >= a.dueMinutes) out.push(key);
  }
  return out;
}

/**
 * When the next event that matters starts, from the last plan: the earliest
 * planned event in a town that is not standing down and whose snow has not
 * ended yet. Null when there is none (the weather is then pulled at the normal
 * pace).
 */
export function nextEventStartAt(plan: Plan | null, now: number): number | null {
  if (!plan) return null;
  let best: number | null = null;
  for (const town of TOWNS) {
    const tp = plan.towns[town];
    if (!tp || tp.status === "STAND_DOWN" || !tp.event) continue;
    if (tp.event.endAt <= now) continue;
    if (best == null || tp.event.startAt < best) best = tp.event.startAt;
  }
  return best;
}

/** How one feed is doing, for the "sources" strip. Structurally the FeedHealth in server/records.ts. */
export type FeedState = { feed: string; town: TownId | "all"; ok: boolean; fetchedAt: number; ageMinutes: number; error: string | null };

/** The newest pull of each feed, in the fixed feed order. Feeds never pulled are left out. */
export function feedHealth(
  newest: { feed: string; town: string; ok: boolean; fetchedAt: number; error: string | null }[],
  now: number
): FeedState[] {
  const out: FeedState[] = [];
  for (const key of FEEDS) {
    let best: (typeof newest)[number] | null = null;
    for (const p of newest) {
      if (p.feed !== key.feed || p.town !== key.town) continue;
      if (!best || p.fetchedAt > best.fetchedAt) best = p;
    }
    if (!best) continue;
    out.push({
      feed: key.feed, town: key.town, ok: best.ok, fetchedAt: best.fetchedAt,
      ageMinutes: Math.max(0, Math.round((now - best.fetchedAt) / MINUTE)), error: best.error,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Weather in: from stored pulls to what the outlook reads
// ---------------------------------------------------------------------------

/** The part of a stored pull the run loop reads. */
export type StoredPull = Pick<PullResult, "feed" | "town" | "ok" | "fetchedAt" | "series" | "alerts" | "official" | "observation">;

/** Reads the JSON kept with a pull back into its typed parts. Anything missing comes back empty, never undefined. */
export function pullPayload(data: unknown): Pick<PullResult, "series" | "alerts" | "official" | "observation"> {
  const d = (data && typeof data === "object" ? data : {}) as Partial<PullResult>;
  return {
    series: Array.isArray(d.series) ? d.series : [],
    alerts: Array.isArray(d.alerts) ? d.alerts : [],
    official: d.official && typeof d.official === "object" ? d.official : null,
    observation: d.observation && typeof d.observation === "object" ? d.observation : null,
  };
}

/** One warning per town, kind and headline: the alerts feed and the city page often carry the same one. */
export function dedupeAlerts(alerts: WeatherAlert[]): WeatherAlert[] {
  const seen = new Set<string>();
  const out: WeatherAlert[] = [];
  for (const a of alerts) {
    const key = `${a.town}|${String(a.kind).trim().toLowerCase()}|${String(a.headline).trim().toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(a);
  }
  return out;
}

export type WeatherIn = {
  /** Per town, in the order of preference the newest pull gave them. Empty when the model forecast has never worked. */
  series: Record<TownId, SourceSeries[]>;
  alerts: Record<TownId, WeatherAlert[]>;
  official: Record<TownId, OfficialForecast | null>;
  observation: Observation | null;
};

/**
 * Turns the stored pulls into what the outlook reads.
 *
 * Model forecast: the newest good "open-meteo" pull for the town, however old
 * (the outlook shows its age and lowers confidence). Each of its series is
 * stitched with the same source's earlier pulls from the 24 hours before it,
 * so snow that has already fallen is not forgotten, and the primary series is
 * corrected with the forecaster's hourly words from the city page.
 *
 * Warnings, the public forecast and the station reading are only used when
 * they were pulled in the last 24 hours: an old warning on a dispatch sheet is
 * worse than none, and the sources strip shows a feed that has stopped.
 *
 * While a storm is open the caller passes its start as `earliestAt`. Hours
 * between that start and the oldest hour the stitching kept are then filled in
 * from the older pulls the caller read for the purpose (the newest pull that
 * has the hour wins), so a storm more than a day old keeps its first hours.
 *
 * `stitch` and `applyOfficial` are stitchSeries and applyOfficialConditions
 * from weather-parse.ts, passed in by the caller.
 */
export function assembleWeather(a: {
  now: number;
  pulls: StoredPull[];
  stitch: (latest: SourceSeries, earlier: SourceSeries[]) => SourceSeries;
  applyOfficial: (series: SourceSeries, official: OfficialForecast | null) => SourceSeries;
  earliestAt?: number | null;
}): WeatherIn {
  const look = RUN_FIXED.lookBackHours * HOUR;
  const good = a.pulls.filter((p) => p.ok && p.fetchedAt <= a.now).sort((x, y) => y.fetchedAt - x.fetchedAt);
  const fresh = good.filter((p) => a.now - p.fetchedAt <= look);

  const series = {} as Record<TownId, SourceSeries[]>;
  const alerts = {} as Record<TownId, WeatherAlert[]>;
  const official = {} as Record<TownId, OfficialForecast | null>;

  const alertPull = fresh.find((p) => p.feed === "eccc-alerts");
  const feedAlerts = alertPull ? alertPull.alerts : [];

  for (const town of TOWNS) {
    const cityPage = fresh.find((p) => p.feed === "eccc-citypage" && p.town === town) ?? null;
    official[town] = cityPage?.official ?? null;
    alerts[town] = dedupeAlerts([...feedAlerts, ...(cityPage?.alerts ?? [])].filter((x) => x.town === town));

    const models = good.filter((p) => p.feed === "open-meteo" && p.town === town);
    const latest = models[0];
    if (!latest) {
      series[town] = [];
      continue;
    }
    const earlier = models.slice(1).filter((p) => latest.fetchedAt - p.fetchedAt <= look).flatMap((p) => p.series);
    const older = a.earliestAt == null ? [] : models.slice(1).flatMap((p) => p.series);
    const fromT = lookBackFrom(a.now, a.earliestAt);
    series[town] = latest.series
      .filter((s) => s.town === town)
      .map((s) => {
        const day = a.stitch(s, earlier.filter((e) => e.source === s.source && e.town === town));
        const stitched = reachBack(day, older.filter((e) => e.source === s.source && e.town === town), fromT);
        return s.primary ? a.applyOfficial(stitched, official[town]) : stitched;
      });
  }

  const station = fresh.find((p) => p.feed === "eccc-swob" && p.observation != null);
  return { series, alerts, official, observation: station?.observation ?? null };
}

/**
 * Fills in the hours between `fromT` and a series' first hour from older pulls
 * of the same source, listed newest first: the newest pull that has an hour
 * wins. Hours the series already has are never touched, and a series with no
 * hours at all is left alone.
 */
export function reachBack(series: SourceSeries, older: SourceSeries[], fromT: number): SourceSeries {
  if (series.hours.length === 0 || older.length === 0) return series;
  const first = series.hours.reduce((min, h) => Math.min(min, h.t), Infinity);
  if (!(first > fromT)) return series;
  const have = new Set<number>();
  const extra: HourPoint[] = [];
  for (const s of older) {
    for (const h of s.hours) {
      if (!(h.t >= fromT && h.t < first) || have.has(h.t)) continue;
      have.add(h.t);
      extra.push({ ...h });
    }
  }
  if (extra.length === 0) return series;
  return { ...series, hours: [...extra, ...series.hours].sort((x, y) => x.t - y.t) };
}

/**
 * Which older model pulls to read so the outlook has hours back to `fromT`.
 * Every pull carries a day of history, so one pull for each day further back
 * is enough: starting from the oldest hour already covered, the newest pull
 * made no later than an hour after it is taken, which covers the day before,
 * and so on until `fromT` is reached or the pulls run out. `times` is when
 * each older good pull was made, in any order. Returns the times to read,
 * newest first.
 */
export function backfillPullTimes(a: { times: number[]; coveredFrom: number; fromT: number }): number[] {
  const history = RUN_FIXED.lookBackHours * HOUR;
  const times = [...new Set(a.times.filter((t) => Number.isFinite(t)))].sort((x, y) => y - x);
  const out: number[] = [];
  let covered = a.coveredFrom;
  while (covered > a.fromT) {
    const reach = covered;
    const pick = times.find((t) => t <= reach + HOUR);
    if (pick == null || pick - history >= covered) break;
    out.push(pick);
    covered = pick - history;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Storms: which one a forecast belongs to
// ---------------------------------------------------------------------------

export type StormWindow = { id: string; startAt: number; endAt: number };
export type ClosedStormWindow = StormWindow & { closedAt: number };

/** The smallest trigger depth of any package sold in a town, cm. Null when nothing is sold there. */
export function lowestTrigger(config: Config, town: TownId): number | null {
  let low: number | null = null;
  for (const tier of TIERS) {
    const rule = config.tiers[tier];
    if (!rule || !rule.towns.includes(town)) continue;
    if (low == null || rule.triggerCm < low) low = rule.triggerCm;
  }
  return low;
}

/** True when the event reaches a trigger sold in its town, on the plan number or on the high estimate. */
export function reachesTrigger(event: SnowEvent, config: Config): boolean {
  const low = lowestTrigger(config, event.town);
  if (low == null) return false;
  return event.planCm >= low || event.totalCm.high >= low;
}

const overlaps = (aStart: number, aEnd: number, bStart: number, bEnd: number) => aStart <= bEnd && bStart <= aEnd;

/**
 * Takes out of an outlook the events whose storm has been closed: an event
 * that overlaps a closed storm and had already ended when that storm was
 * closed is finished business. Without this a closed storm would be planned
 * again, and opened again, for as long as its snow stays in the look-back.
 * Snow that is still falling past the moment of closing stays in.
 */
export function dropClosedEvents(outlook: TownOutlook, closed: ClosedStormWindow[]): TownOutlook {
  if (closed.length === 0) return outlook;
  const events = outlook.events.filter(
    (e) => !closed.some((c) => overlaps(e.startAt, e.endAt, c.startAt, c.endAt) && e.endAt <= c.closedAt)
  );
  return events.length === outlook.events.length ? outlook : { ...outlook, events };
}

/**
 * The event each town would plan for: its first event, in time order, that
 * reaches a trigger on the plan number or the high estimate. Sorted by start.
 */
export function plannedEvents(outlooks: Record<TownId, TownOutlook>, config: Config): SnowEvent[] {
  const out: SnowEvent[] = [];
  for (const town of TOWNS) {
    const events = [...(outlooks[town]?.events ?? [])].sort((x, y) => x.startAt - y.startAt);
    const first = events.find((e) => reachesTrigger(e, config));
    if (first) out.push(first);
  }
  return out.sort((x, y) => x.startAt - y.startAt || x.town.localeCompare(y.town));
}

/** "Storm of Tue Jan 12": named for the local day the snow starts. */
export function stormLabel(startAt: number, tz: string): string {
  return `Storm of ${fmtDay(startAt, tz)}`;
}

export type StormMatch =
  /** Nothing to plan and no storm open. */
  | { kind: "none" }
  /** A storm is open but the forecast no longer shows its snow: keep working it as it stands. */
  | { kind: "keep"; stormId: string }
  /** An open storm matches the forecast: its window follows the events. */
  | { kind: "existing"; stormId: string; startAt: number; endAt: number }
  /** No open storm matches: open a new one. */
  | { kind: "create"; startAt: number; endAt: number; label: string };

/**
 * Finds the storm a run belongs to.
 *
 * The earliest planned event decides. An open storm whose window, widened by
 * six hours each side, overlaps a planned event is that event's storm; its
 * window then becomes the span of every planned event it overlaps. With no
 * such storm a new one is opened around the earliest planned event and any
 * other town's event that overlaps it. With nothing to plan, the open storm
 * that started last is kept.
 */
export function matchStorm(a: { events: SnowEvent[]; open: StormWindow[]; tz: string }): StormMatch {
  const widen = RUN_FIXED.stormMatchHours * HOUR;
  const events = [...a.events].sort((x, y) => x.startAt - y.startAt);
  const open = [...a.open].sort((x, y) => x.startAt - y.startAt || x.id.localeCompare(y.id));
  if (events.length === 0) {
    const last = open[open.length - 1];
    return last ? { kind: "keep", stormId: last.id } : { kind: "none" };
  }
  const near = (e: SnowEvent, startAt: number, endAt: number) => overlaps(e.startAt, e.endAt, startAt - widen, endAt + widen);
  const span = (group: SnowEvent[]) => ({
    startAt: Math.min(...group.map((e) => e.startAt)),
    endAt: Math.max(...group.map((e) => e.endAt)),
  });
  for (const event of events) {
    const storm = open.find((s) => near(event, s.startAt, s.endAt));
    if (!storm) continue;
    return { kind: "existing", stormId: storm.id, ...span(events.filter((e) => near(e, storm.startAt, storm.endAt))) };
  }
  const anchor = events[0];
  const group = events.filter((e) => near(e, anchor.startAt, anchor.endAt));
  return { kind: "create", ...span(group), label: stormLabel(anchor.startAt, a.tz) };
}

/**
 * The start of the open storm the outlook has to reach back to, or null when
 * the normal 24 hours are enough. Only a storm that has started and whose snow
 * can still be inside the outlook counts (it ended no more than the look-back
 * plus the six hour match margin ago), so a storm left open and forgotten does
 * not hold the look-back wide. Without this a storm's first hours slide out of
 * the look-back 24 hours after the first flake: its event then gets a new
 * start, a new id and new pass ids every hour, and the done marks stop
 * matching.
 */
export function stormLookBackStart(open: StormWindow[], now: number): number | null {
  const reach = (RUN_FIXED.lookBackHours + RUN_FIXED.stormMatchHours) * HOUR;
  const live = open.filter((s) => s.startAt <= now && s.endAt >= now - reach);
  return live.length > 0 ? Math.min(...live.map((s) => s.startAt)) : null;
}

/**
 * Whether a storm is in shadow mode right now: fewer storms have been closed
 * than the settings ask for. It is worked out when it is asked (at every check
 * and at approval), not fixed when the storm was opened, so a storm opened
 * before the last shadow storm was closed does not stay in shadow for good.
 */
export function stormIsShadow(closedStorms: number, config: Config): boolean {
  return shadowState(closedStorms, config).shadow;
}

/**
 * The one storm whose dispatch the crew app may show: the open storm that was
 * opened last, and only when it is published. An older open storm never shows,
 * published or not, so crews cannot be left reading the sheet of a storm the
 * forecast has moved on from. Null when there is nothing to show.
 */
export function crewSheetStormId(open: { id: string; createdAt: number; publishedAt: number | null }[]): string | null {
  let newest: (typeof open)[number] | null = null;
  for (const s of open) {
    if (!newest || s.createdAt > newest.createdAt || (s.createdAt === newest.createdAt && s.id > newest.id)) newest = s;
  }
  return newest && newest.publishedAt != null ? newest.id : null;
}

// ---------------------------------------------------------------------------
// After the plan: store it, alert, ask the AI
// ---------------------------------------------------------------------------

type PassMarks = PlanSignature["towns"][TownId]["passes"];

/**
 * True when two pass lists say the same thing: the same pass ids, each with
 * the same start and the same done mark. The order they are listed in does not
 * matter. Two signatures saved before passes were listed (neither has a list)
 * are the same here. One with a list and one without are different.
 */
function samePasses(a: PassMarks, b: PassMarks): boolean {
  const hasA = Array.isArray(a);
  const hasB = Array.isArray(b);
  if (!hasA || !hasB) return !hasA && !hasB;
  if (a.length !== b.length) return false;
  const mark = (p: { id: string; rollAt: number; done: boolean }) => `${p.id}|${p.rollAt}|${p.done ? "done" : "to do"}`;
  const x = a.map(mark).sort();
  const y = b.map(mark).sort();
  return x.every((line, i) => line === y[i]);
}

/**
 * True when two signatures say the same thing: every town's status, pass
 * count, first roll and plan depth, and the pass list (each pass's start and
 * done mark), so ticking a pass done is a different signature and is stored
 * as a new run.
 */
export function sameSignature(a: PlanSignature | null | undefined, b: PlanSignature | null | undefined): boolean {
  if (!a || !b) return false;
  if (Boolean(a.breakdown) !== Boolean(b.breakdown)) return false;
  for (const town of TOWNS) {
    const x = a.towns?.[town];
    const y = b.towns?.[town];
    if (!x || !y) return false;
    if (x.status !== y.status || x.passCount !== y.passCount || x.firstRollAt !== y.firstRollAt || x.planCm !== y.planCm) return false;
    if (!samePasses(x.passes, y.passes)) return false;
  }
  return true;
}

/** True when any town is GO or STANDBY. */
export function anyTownActive(signature: PlanSignature | null | undefined): boolean {
  if (!signature) return false;
  return TOWNS.some((town) => {
    const status = signature.towns?.[town]?.status;
    return status === "GO" || status === "STANDBY";
  });
}

/**
 * Whether a run is worth a new row. A look at the page or a scheduled check
 * that pulled nothing new and reached the same plan for the same storm, within
 * the hour, is not: the run before it is handed back instead.
 */
export function shouldStoreRun(a: {
  trigger: string;
  pulled: boolean;
  now: number;
  signature: PlanSignature;
  stormId: string | null;
  previous: { createdAt: number; signature: PlanSignature | null; stormId: string | null } | null;
}): boolean {
  if (!a.previous) return true;
  if (a.pulled) return true;
  if (a.trigger !== "view" && a.trigger !== "cron") return true;
  if (a.stormId !== a.previous.stormId) return true;
  if (!sameSignature(a.signature, a.previous.signature)) return true;
  return a.now - a.previous.createdAt >= RUN_FIXED.sameRunMin * MINUTE;
}

/** True when any town's status (GO, STANDBY, STAND DOWN) is not what it was in the plan before. False with no plan before. */
export function statusChanged(previous: PlanSignature | null | undefined, next: PlanSignature | null | undefined): boolean {
  if (!previous || !next) return false;
  return TOWNS.some((town) => {
    const was = previous.towns?.[town]?.status;
    const is = next.towns?.[town]?.status;
    return was != null && is != null && was !== is;
  });
}

/**
 * The critical flags in the new plan that the plan before did not have, by
 * town and code. With no plan before there is nothing to compare with, so
 * nothing counts as new.
 */
export function newCriticalFlags(previous: Plan | null | undefined, next: Plan): Flag[] {
  if (!previous) return [];
  const out: Flag[] = [];
  for (const town of TOWNS) {
    const had = new Set((previous.towns?.[town]?.flags ?? []).filter((f) => f.level === "critical").map((f) => f.code));
    const seen = new Set<string>();
    for (const f of next.towns?.[town]?.flags ?? []) {
      if (f.level !== "critical" || had.has(f.code) || seen.has(f.code)) continue;
      seen.add(f.code);
      out.push(f);
    }
  }
  return out;
}

/**
 * Whether to alert the dispatcher. This is an alert to the dispatcher, not a
 * customer message, so quiet hours do not apply.
 *
 *  - Only a check Scout made on its own can alert: the scheduled check
 *    ("cron") or a look at the page ("view"). A plan made because the
 *    dispatcher pressed Refresh, marked a unit down, typed a measurement or
 *    ticked a pass ("manual", "breakdown", "measured", "state") never alerts:
 *    they did that themselves and are looking at the result.
 *  - A town changing status and a new critical flag always alert.
 *  - Any other material change alerts only while a town is GO or STANDBY now
 *    or was in the plan before (`active`), and at most once in 60 minutes.
 */
export function shouldAlert(a: {
  trigger: string;
  material: boolean;
  statusChanged: boolean;
  newCritical?: boolean;
  /** A town is GO or STANDBY now, or was in the plan before. Left out, it is taken as true. */
  active?: boolean;
  /** When the last alert went out, UTC ms. Null when never, or when that could not be read. */
  lastAlertAt: number | null;
  now: number;
}): boolean {
  if (a.trigger !== "cron" && a.trigger !== "view") return false;
  if (a.statusChanged || a.newCritical === true) return true;
  if (a.material !== true || a.active === false) return false;
  if (a.lastAlertAt == null || !Number.isFinite(a.lastAlertAt)) return true;
  return a.now - a.lastAlertAt >= RUN_FIXED.alertGapMin * MINUTE;
}

/**
 * The lines of an alert: what changed, then each new critical flag with its
 * town's name in front (unless the flag already names the town). When a new
 * critical flag is the only news, the "no change" line is left out.
 */
export function alertLines(change: PlanChange, critical: Flag[], config: Config): string[] {
  const lines = (change.lines ?? []).filter((l) => critical.length === 0 || l !== NO_CHANGE_LINE);
  for (const f of critical) {
    const name = f.town ? config.towns[f.town]?.name ?? "" : "";
    const line = name && !f.text.includes(name) ? `${name}: ${f.text}` : f.text;
    if (!lines.includes(line)) lines.push(line);
  }
  return lines;
}

/** The line the plan comparison writes when nothing changed. */
const NO_CHANGE_LINE = "No change from the last plan.";

/** The settings rows where Scout keeps its own marks between checks. */
export const MARK_KEYS = {
  /** When the dispatcher was last alerted: `{ at }`. */
  lastAlert: "lastAlertAt",
  /** The local day housekeeping last ran: `{ day }`. */
  housekeeping: "lastHousekeepingDay",
} as const;

/** A time kept in a settings row as `{ at }`, read back. Null when the row is missing or is not a time. */
export function markTime(raw: unknown): number | null {
  const at = (raw && typeof raw === "object" ? (raw as { at?: unknown }).at : null) as unknown;
  return typeof at === "number" && Number.isFinite(at) ? at : null;
}

/** A local day kept in a settings row as `{ day: "YYYY-MM-DD" }`, read back. Null when the row is missing or is not a day. */
export function markDay(raw: unknown): string | null {
  const day = (raw && typeof raw === "object" ? (raw as { day?: unknown }).day : null) as unknown;
  return typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}

// ---------------------------------------------------------------------------
// Stale weather
// ---------------------------------------------------------------------------

/**
 * A critical flag for each town whose newest forecast in use is more than six
 * hours old (the same line that takes points off the confidence). With every
 * feed down the last good forecast is used however old it is, and the plan
 * would otherwise look as fresh as any other.
 */
export function staleForecastFlags(outlooks: Record<TownId, TownOutlook>, config: Config, now: number): Flag[] {
  const limit = WEATHER_FIXED.confidence.staleHours;
  const out: Flag[] = [];
  for (const town of TOWNS) {
    const times = (outlooks[town]?.sourcesUsed ?? []).map((s) => s.fetchedAt).filter((t) => typeof t === "number" && Number.isFinite(t));
    if (times.length === 0) continue;
    const newest = Math.max(...times);
    if (!(now - newest > limit * HOUR)) continue;
    const hours = Math.round((now - newest) / HOUR);
    const name = config.towns[town]?.name ?? town;
    out.push({
      level: "critical", code: "STALE_FORECAST", town,
      text: `Forecast is ${hours} hours old: the weather feeds are not answering. Check Environment Canada before acting.`,
      why: `The newest forecast Scout could read for ${name} was pulled ${fmtDayTime(newest, config.timezone)}, more than ${limit} hours ago. This plan is built on that old forecast.`,
    });
  }
  return out;
}

/** The plan with the stale forecast flags put first in each town's list. The same plan back when no forecast is stale. */
export function withStaleForecastFlags(plan: Plan, outlooks: Record<TownId, TownOutlook>, config: Config, now: number): Plan {
  const stale = staleForecastFlags(outlooks, config, now);
  if (stale.length === 0) return plan;
  const towns = { ...plan.towns };
  for (const town of TOWNS) {
    const mine = stale.filter((f) => f.town === town);
    if (mine.length === 0 || !towns[town]) continue;
    towns[town] = { ...towns[town], flags: [...mine, ...towns[town].flags.filter((f) => f.code !== "STALE_FORECAST")] };
  }
  return { ...plan, towns };
}

/** A customer message draft. Structurally the entries of PlanWords.customer in server/records.ts. */
export type Draft = { town: TownId; tier: Tier; text: string; holdUntil: number | null };
/** The words that go with a plan. Structurally the PlanWords in server/records.ts. */
export type Words = { source: "rules" | "ai"; model: string | null; explanation: string; customer: Draft[] };

const draftKey = (d: { town: TownId; tier: Tier }) => `${d.town}:${d.tier}`;

/**
 * Words the AI wrote for the run before, kept for this run when they still
 * hold: the same storm, no material change, the same set of customer drafts,
 * and every number in them still in the new plan (`stillTrue` is the number
 * check from text.ts). Hold times always come from the rules drafts, because
 * quiet hours move with the clock. Null when the old words cannot be kept.
 */
export function carriedAiWords(a: {
  previous: Words | null;
  sameStorm: boolean;
  material: boolean;
  rulesDrafts: Draft[];
  stillTrue: (text: string) => boolean;
}): Words | null {
  const prev = a.previous;
  if (!prev || prev.source !== "ai" || !a.sameStorm || a.material) return null;
  if (!prev.explanation || !a.stillTrue(prev.explanation)) return null;
  if (prev.customer.length !== a.rulesDrafts.length) return null;
  const customer: Draft[] = [];
  for (const rule of a.rulesDrafts) {
    const old = prev.customer.find((c) => draftKey(c) === draftKey(rule));
    if (!old || !old.text || !a.stillTrue(old.text)) return null;
    customer.push({ town: rule.town, tier: rule.tier, text: old.text, holdUntil: rule.holdUntil });
  }
  return { source: "ai", model: prev.model, explanation: prev.explanation, customer };
}

/**
 * Whether to ask the AI for words. Never when every town is standing down
 * (the rules text is enough). Otherwise when the plan changed materially, or
 * when this storm has no AI words that still hold.
 */
export function shouldTryAi(a: { signature: PlanSignature; material: boolean; haveAiWords: boolean }): boolean {
  if (!anyTownActive(a.signature)) return false;
  return a.material || !a.haveAiWords;
}

/**
 * Puts the AI's words on top of the rules words. A customer text from the AI
 * replaces the rules draft for the same town and package and keeps that
 * draft's hold time; a package the AI skipped keeps its rules draft; a text
 * for a package the rules did not draft is dropped.
 */
export function mergeAiWords(
  rules: Words,
  ai: { explanation: string; customer: { town: TownId; tier: Tier; text: string }[]; model: string }
): Words {
  const customer = rules.customer.map((rule) => {
    const written = ai.customer.find((c) => draftKey(c) === draftKey(rule));
    return written && written.text.trim() ? { ...rule, text: written.text } : rule;
  });
  return { source: "ai", model: ai.model, explanation: ai.explanation.trim() ? ai.explanation : rules.explanation, customer };
}

/**
 * Housekeeping runs once a local day: on the first scheduled check at or after
 * the early-morning hour on a day it has not run yet. `lastDay` is the local
 * day ("YYYY-MM-DD") it last ran, or null. It does not depend on one
 * particular check being stored, so a missed or skipped four o'clock check
 * only moves it to the next one.
 */
export function housekeepingDue(a: { trigger: string; now: number; tz: string; lastDay: string | null }): boolean {
  if (a.trigger !== "cron") return false;
  if (localParts(a.now, a.tz).hour < RUN_FIXED.housekeepingHour) return false;
  return a.lastDay !== localYmd(a.now, a.tz);
}

// ---------------------------------------------------------------------------
// The time of a yard measurement
// ---------------------------------------------------------------------------

/**
 * When a measurement was taken, from the time typed on the form ("2:30",
 * "14:30"; empty means right now).
 *
 *  - A time at or before now is today's.
 *  - A time up to 10 minutes ahead of the clock is taken as right now (the
 *    two clocks need not agree to the minute).
 *  - A later time is last night's only when that was within the last 12 hours:
 *    11:50 p.m. typed just after midnight. Anything else is refused in plain
 *    words, because dating it a day back without saying so could put the
 *    depth into the wrong storm.
 */
export function measurementTime(now: number, clock: string, tz: string): { ok: true; at: number } | { ok: false; message: string } {
  const text = (clock ?? "").trim();
  if (text === "") return { ok: true, at: now };
  const m = /^(\d{1,2}):(\d{2})$/.exec(text);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return { ok: false, message: "Enter the time like 2:30, or leave it empty for now." };
  const today = localYmd(now, tz);
  const hhmm = `${m[1].padStart(2, "0")}:${m[2]}`;
  const at = atLocal(today, hhmm, tz);
  if (at <= now) return { ok: true, at };
  if (at - now <= RUN_FIXED.measurementAheadMin * MINUTE) return { ok: true, at: now };
  const yesterday = atLocal(addDays(today, -1), hhmm, tz);
  if (now - yesterday <= RUN_FIXED.measurementYesterdayHours * HOUR) return { ok: true, at: yesterday };
  return { ok: false, message: "That time is later than now. Enter the time the depth was measured, or leave it empty to use right now." };
}

// ---------------------------------------------------------------------------
// Salt add-on customers
// ---------------------------------------------------------------------------

/** Days in each month, January first. February is 28: the season start has to be a day that exists every year. */
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/**
 * A month and day typed as "MM-DD" ("08-01", or "8-1") as numbers. Null when
 * it is not a real day, or is February 29, which most years do not have.
 */
export function parseMonthDay(raw: string): { month: number; day: number } | null {
  const m = /^(\d{1,2})-(\d{1,2})$/.exec(typeof raw === "string" ? raw.trim() : "");
  if (!m) return null;
  const month = Number(m[1]);
  const day = Number(m[2]);
  if (month < 1 || month > 12 || day < 1 || day > MONTH_DAYS[month - 1]) return null;
  return { month, day };
}

/** A month and day as "MM-DD", the way the setting is stored. */
export function monthDayText(md: { month: number; day: number }): string {
  return `${String(md.month).padStart(2, "0")}-${String(md.day).padStart(2, "0")}`;
}

/**
 * When this winter's season started: the most recent local midnight that began
 * the season start day ("MM-DD" from the settings) at or before `now`, in the
 * company time zone. In January that is last year's day; on the day itself the
 * new season has begun. A reservation made at or after this moment counts for
 * this winter's salt list. Null when the day cannot be read.
 */
export function seasonStartAt(now: number, mmdd: string, tz: string): number | null {
  const md = parseMonthDay(mmdd);
  if (!md) return null;
  const year = localParts(now, tz).year;
  const start = (y: number) => atLocal(`${y}-${monthDayText(md)}`, "00:00", tz);
  const thisYear = start(year);
  return thisYear <= now ? thisYear : start(year - 1);
}

/** The town a reservation's city text means, or null when it is neither. Same test the admin dashboard uses. */
export function saltTown(city: string | null | undefined): TownId | null {
  const c = (city ?? "").toLowerCase();
  if (c.includes("pembroke")) return "pembroke";
  if (c.includes("petawawa")) return "petawawa";
  return null;
}

/**
 * The salt add-on stops by town: street addresses only, no names and no
 * phones, each address once, in a steady order. Rows in neither town are left
 * out.
 */
export function groupSalt(rows: { streetAddress: string | null; city: string | null }[]): Record<TownId, string[]> {
  const out = {} as Record<TownId, string[]>;
  for (const town of TOWNS) out[town] = [];
  for (const row of rows) {
    const town = saltTown(row.city);
    const address = (row.streetAddress ?? "").replace(/\s+/g, " ").trim();
    if (!town || !address) continue;
    if (!out[town].some((x) => x.toLowerCase() === address.toLowerCase())) out[town].push(address);
  }
  for (const town of TOWNS) out[town].sort((x, y) => x.localeCompare(y, "en", { numeric: true, sensitivity: "base" }));
  return out;
}

// ---------------------------------------------------------------------------
// Storm state, dispatch versions, learning
// ---------------------------------------------------------------------------

/** What the dispatcher has told Scout about the storm. Structurally the StormState in server/records.ts. */
export type StormStateShape = {
  down: string[];
  donePassIds: string[];
  onCall: { town: TownId; size: "one_car" | "two_car" | "three_plus" | "long_rural"; when: "pre" | "during" }[];
  /** The roll time each started or done pass was first planned for, by pass id, epoch ms. Kept by the run loop, not typed by anyone. */
  pinnedRolls: Record<string, number>;
};

const SIZES = ["one_car", "two_car", "three_plus", "long_rural"];
const uniqueStrings = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim()))] : [];

/** A storm state read back from the database, with anything missing or malformed made empty. */
export function cleanStormState(raw: unknown): StormStateShape {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const onCall: StormStateShape["onCall"] = [];
  if (Array.isArray(r.onCall)) {
    for (const item of r.onCall) {
      const o = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      const town = TOWNS.find((t) => t === o.town);
      if (!town || typeof o.size !== "string" || !SIZES.includes(o.size)) continue;
      onCall.push({ town, size: o.size as StormStateShape["onCall"][number]["size"], when: o.when === "during" ? "during" : "pre" });
    }
  }
  return { down: uniqueStrings(r.down), donePassIds: uniqueStrings(r.donePassIds), onCall, pinnedRolls: cleanPins(r.pinnedRolls) };
}

/** Pinned roll times read back: a plain object of pass id to a real time. Anything else is dropped. */
function cleanPins(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [id, t] of Object.entries(raw as Record<string, unknown>)) {
    if (id.trim() !== "" && typeof t === "number" && Number.isFinite(t)) out[id] = t;
  }
  return out;
}

/** The state after a change: only the parts named in the patch are replaced. */
export function patchStormState(current: StormStateShape, patch: Partial<StormStateShape>): StormStateShape {
  return cleanStormState({
    down: patch.down ?? current.down,
    donePassIds: patch.donePassIds ?? current.donePassIds,
    onCall: patch.onCall ?? current.onCall,
    pinnedRolls: patch.pinnedRolls ?? current.pinnedRolls,
  });
}

/**
 * Adds a pin for every pass in a plan that has started (its planned roll time
 * is at or before `now`) or is marked done and has no pin yet: the roll time
 * that plan gives it. A pin that is already there is never changed, and no pin
 * is taken away.
 *
 * The run loop calls this with the plan before, just ahead of planning again,
 * so a pass whose roll time went by since that plan keeps the time it was
 * first planned for instead of being moved to "now".
 */
export function pinStartedRolls(pinned: Record<string, number>, plan: Plan | null | undefined, now: number): Record<string, number> {
  const out: Record<string, number> = { ...pinned };
  if (!plan) return out;
  for (const town of TOWNS) {
    for (const p of plan.towns?.[town]?.passes ?? []) {
      if (!p || typeof p.id !== "string" || p.id in out) continue;
      if (typeof p.rollAt !== "number" || !Number.isFinite(p.rollAt)) continue;
      if (p.done === true || p.rollAt <= now) out[p.id] = p.rollAt;
    }
  }
  return out;
}

/**
 * The pins to keep after a new plan: the ones before, plus a pin for every
 * pass in the new plan that has started or is done and had none (see
 * pinStartedRolls). A pin whose pass is no longer in the plan is dropped,
 * unless the dispatcher marked that pass done: a done pass keeps its time even
 * when the forecast stops showing it.
 */
export function nextPinnedRolls(pinned: Record<string, number>, plan: Plan, now: number, donePassIds: string[] = []): Record<string, number> {
  const inPlan = new Set<string>();
  for (const town of TOWNS) for (const p of plan.towns?.[town]?.passes ?? []) inPlan.add(p.id);
  const done = new Set(donePassIds);
  const out: Record<string, number> = {};
  for (const [id, t] of Object.entries(pinStartedRolls(pinned, plan, now))) {
    if (inPlan.has(id) || done.has(id)) out[id] = t;
  }
  return out;
}

/** True when two sets of pins hold the same pass ids with the same times. */
export function samePins(a: Record<string, number>, b: Record<string, number>): boolean {
  const x = Object.keys(a);
  return x.length === Object.keys(b).length && x.every((id) => a[id] === b[id]);
}

/** One plain line saying what a state change did, for the activity log. Empty when nothing changed. */
export function describeStateChange(before: StormStateShape, after: StormStateShape): string {
  const parts: string[] = [];
  const list = (v: string[]) => (v.length ? v.join(", ") : "none");
  if (list([...before.down].sort()) !== list([...after.down].sort())) parts.push(`Units down: ${list(before.down)} to ${list(after.down)}`);
  if (list([...before.donePassIds].sort()) !== list([...after.donePassIds].sort())) {
    parts.push(`Passes marked done: ${before.donePassIds.length} to ${after.donePassIds.length}`);
  }
  if (JSON.stringify(before.onCall) !== JSON.stringify(after.onCall)) parts.push(`On-call stops booked: ${before.onCall.length} to ${after.onCall.length}`);
  return parts.join(". ");
}

/** The version number the next approved dispatch gets: one more than the last, starting at 1. */
export function nextDispatchVersion(previous: { version?: unknown } | null | undefined): number {
  const v = previous && typeof previous.version === "number" && Number.isFinite(previous.version) ? Math.floor(previous.version) : 0;
  return Math.max(0, v) + 1;
}

/** How many passes a plan has, both towns, done or not. */
export function planPassCount(plan: Plan): number {
  return TOWNS.reduce((n, town) => n + (plan.towns?.[town]?.passes?.length ?? 0), 0);
}

/**
 * A route's real times from closed storms, oldest first and newest last (the
 * order the learning rule wants). Storms with no real time for the route are
 * skipped.
 */
export function routeHistory(routeId: string, storms: { closedAt: number; routeMinutes: Record<string, number> | null | undefined }[]): number[] {
  return [...storms]
    .sort((x, y) => x.closedAt - y.closedAt)
    .map((s) => s.routeMinutes?.[routeId])
    .filter((m): m is number => typeof m === "number" && Number.isFinite(m) && m > 0);
}

// ---------------------------------------------------------------------------
// Settings: one line saying what changed
// ---------------------------------------------------------------------------

function flatten(value: unknown, path: string, out: Map<string, string>): void {
  if (Array.isArray(value) || value === null || typeof value !== "object") {
    out.set(path, JSON.stringify(value ?? null));
    return;
  }
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    flatten((value as Record<string, unknown>)[key], path ? `${path}.${key}` : key, out);
  }
}

const show = (json: string | undefined): string => {
  if (json === undefined || json === "null") return "blank";
  const s = json.startsWith('"') ? json.slice(1, -1) : json;
  return s.length > 40 ? `${s.slice(0, 37)}...` : s;
};

function tableChange(name: string, before: unknown, after: unknown): string | null {
  const a = Array.isArray(before) ? before : [];
  const b = Array.isArray(after) ? after : [];
  if (JSON.stringify(a) === JSON.stringify(b)) return null;
  const idOf = (x: unknown) => String((x as { id?: unknown } | null)?.id ?? "");
  const byId = new Map(a.map((x) => [idOf(x), JSON.stringify(x)]));
  let changed = 0;
  let added = 0;
  for (const x of b) {
    const old = byId.get(idOf(x));
    if (old === undefined) added++;
    else if (old !== JSON.stringify(x)) changed++;
  }
  const ids = new Set(b.map(idOf));
  const removed = a.filter((x) => !ids.has(idOf(x))).length;
  const bits = [changed ? `${changed} changed` : "", added ? `${added} added` : "", removed ? `${removed} removed` : ""].filter(Boolean);
  return `${name}: ${bits.length ? bits.join(", ") : "order changed"}`;
}

/**
 * One line for the activity log saying which settings changed, with old and
 * new values for single settings and a count for the unit, route and walkway
 * tables. "No settings changed." when the two are the same.
 */
export function describeConfigChange(before: Config, after: Config, maxItems = 6): string {
  const strip = (c: Config) => ({ ...c, units: undefined, routes: undefined, walkways: { ...c.walkways, routes: undefined } });
  const a = new Map<string, string>();
  const b = new Map<string, string>();
  flatten(JSON.parse(JSON.stringify(strip(before))), "", a);
  flatten(JSON.parse(JSON.stringify(strip(after))), "", b);
  const items: string[] = [];
  for (const key of [...new Set([...a.keys(), ...b.keys()])].sort()) {
    if (a.get(key) !== b.get(key)) items.push(`${key}: ${show(a.get(key))} to ${show(b.get(key))}`);
  }
  for (const [name, x, y] of [
    ["Units", before.units, after.units],
    ["Routes", before.routes, after.routes],
    ["Walkway routes", before.walkways?.routes, after.walkways?.routes],
  ] as [string, unknown, unknown][]) {
    const line = tableChange(name, x, y);
    if (line) items.push(line);
  }
  if (items.length === 0) return "No settings changed.";
  const shown = items.slice(0, maxItems);
  const more = items.length - shown.length;
  return `Settings changed: ${shown.join("; ")}${more > 0 ? `; and ${more} more` : ""}.`;
}
