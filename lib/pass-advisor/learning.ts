import type { ActualLog, Config, EventReview, Plan, RouteConfig, Scorecard, TownId } from "./types";
import { TOWNS } from "./types";
import { routeStops } from "./defaults";
import { MINUTE, fmtDay, fmtTime } from "./time";

/**
 * After the event: what Scout planned against what the crews really did.
 * Pure arithmetic on the saved plan and the dispatcher's log. Nothing here
 * changes a setting by itself: it only reports, and suggests.
 */

const round1 = (n: number) => Math.round(n * 10) / 10;
const cm = (n: number) => `${round1(n)} cm`;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const townName = (town: TownId, config: Config) => config.towns[town]?.name ?? town;
/** "Wed 2:35 a.m." */
const dayTime = (t: number, tz: string) => `${fmtDay(t, tz).split(" ")[0]} ${fmtTime(t, tz)}`;

/** The morning promise for a town in this plan: the earliest deadline among its passes, or null when no pass had one. */
function deadlineOf(plan: Plan, town: TownId): number | null {
  const deadlines = (plan.towns[town]?.passes ?? []).map((p) => p.deadlineAt).filter((d): d is number => d != null);
  return deadlines.length === 0 ? null : Math.min(...deadlines);
}

/**
 * Planned against done, in plain lines. Only real differences are listed: an
 * empty list means the log matches the plan on every point that was logged.
 * Per town: how many passes, when the first one rolled, which units went out,
 * and measured snow against the plan number.
 */
export function shadowDifferences(plan: Plan, actual: ActualLog, config: Config): string[] {
  const tz = config.timezone;
  const out: string[] = [];
  for (const town of TOWNS) {
    const name = townName(town, config);
    const tp = plan.towns[town];
    const planned = tp?.passes ?? [];
    const done = (actual.passes ?? []).filter((p) => p.town === town);

    if (planned.length !== done.length) {
      out.push(`${name}: Scout planned ${plural(planned.length, "pass", "passes")}, the crew ran ${done.length}.`);
    }

    if (planned.length > 0 && done.length > 0) {
      const plannedRoll = Math.min(...planned.map((p) => p.rollAt));
      const realRoll = Math.min(...done.map((p) => p.rollAt));
      const minutes = Math.round((realRoll - plannedRoll) / MINUTE);
      if (minutes !== 0) {
        out.push(`${name}: first roll was planned for ${dayTime(plannedRoll, tz)} and happened at ${dayTime(realRoll, tz)}, ${plural(Math.abs(minutes), "minute", "minutes")} ${minutes > 0 ? "later" : "earlier"}.`);
      }
    }

    const plannedUnits = [...new Set(planned.flatMap((p) => p.units.map((u) => u.unit)))].sort();
    const realUnits = [...new Set(done.flatMap((p) => p.units ?? []))].sort();
    if ((planned.length > 0 || done.length > 0) && plannedUnits.join("|") !== realUnits.join("|")) {
      out.push(`${name}: Scout planned ${plannedUnits.length === 0 ? "no units" : plannedUnits.join(", ")}, the crew used ${realUnits.length === 0 ? "no units" : realUnits.join(", ")}.`);
    }

    const measured = actual.measuredCm?.[town] ?? null;
    const event = tp?.event ?? null;
    if (measured != null && event) {
      const diff = round1(measured - event.planCm);
      if (diff !== 0) out.push(`${name}: Scout planned for ${cm(event.planCm)}, ${cm(measured)} was measured (${cm(Math.abs(diff))} ${diff > 0 ? "more" : "less"}).`);
    } else if (measured != null && measured > 0) {
      out.push(`${name}: Scout planned for no snow event, ${cm(measured)} was measured.`);
    }
  }
  return out;
}

/** Plan against reality for one closed event. `costCents` is the event cost worked out by the caller from the real hours. */
export function reviewEvent(a: { eventId: string; plan: Plan; actual: ActualLog; config: Config; costCents: number }): EventReview {
  const { plan, actual } = a;
  const forecastCm = {} as Record<TownId, number | null>;
  const measuredCm = {} as Record<TownId, number | null>;
  const forecastErrorCm = {} as Record<TownId, number | null>;
  const goldPlatinumBy7 = {} as Record<TownId, boolean | null>;
  for (const town of TOWNS) {
    const forecast = plan.towns[town]?.event?.planCm ?? null;
    const measured = actual.measuredCm?.[town] ?? null;
    forecastCm[town] = forecast;
    measuredCm[town] = measured;
    forecastErrorCm[town] = forecast != null && measured != null ? round1(forecast - measured) : null;
    const deadline = deadlineOf(plan, town);
    const clearAt = actual.goldPlatinumClearAt?.[town] ?? null;
    goldPlatinumBy7[town] = deadline != null && clearAt != null ? clearAt <= deadline : null;
  }
  return {
    eventId: a.eventId,
    forecastCm,
    measuredCm,
    forecastErrorCm,
    goldPlatinumBy7,
    differences: shadowDifferences(plan, actual, a.config),
    costCents: a.costCents,
    revenueCents: (actual.onCallRevenueCents ?? 0) + (actual.saltRevenueCents ?? 0),
  };
}

/**
 * The season so far. Each town with a morning deadline in an event counts once
 * toward the clear-by percentage; each town with both a forecast and a
 * measurement counts once toward the forecast error. No data gives null, not 0.
 */
export function scorecard(reviews: EventReview[], actuals: ActualLog[]): Scorecard {
  let deadlines = 0;
  let onTime = 0;
  const errors: number[] = [];
  for (const r of reviews) {
    for (const town of TOWNS) {
      const made = r.goldPlatinumBy7?.[town] ?? null;
      if (made != null) { deadlines++; if (made) onTime++; }
      const err = r.forecastErrorCm?.[town] ?? null;
      if (err != null) errors.push(Math.abs(err));
    }
  }
  const mean = (list: number[]) => list.reduce((sum, n) => sum + n, 0) / list.length;
  const sum = (pick: (a: ActualLog) => number) => actuals.reduce((total, a) => total + (pick(a) || 0), 0);
  return {
    events: reviews.length,
    clearBy7Pct: deadlines === 0 ? null : Math.round((onTime / deadlines) * 100),
    forecastMaeCm: errors.length === 0 ? null : round1(mean(errors)),
    avgCostCents: reviews.length === 0 ? null : Math.round(mean(reviews.map((r) => r.costCents))),
    avgRevenueCents: reviews.length === 0 ? null : Math.round(mean(reviews.map((r) => r.revenueCents))),
    missedStops: sum((a) => a.missedStops),
    complaints: sum((a) => a.complaints),
    damage: sum((a) => a.damage),
  };
}

function median(list: number[]): number {
  const sorted = [...list].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** The slowest and fastest pace Scout will suggest, minutes per driveway. Outside this a logged time is more likely a typo than a route. */
const PACE_FLOOR = 0.5;
const PACE_CEILING = 30;
/** How many of the most recent real times count, and how many are needed before Scout suggests anything. */
const HISTORY_USED = 5;
const HISTORY_NEEDED = 2;

/**
 * Minutes per driveway learned from real route times (newest last). Takes the
 * median of the last five, takes off the road and yard travel the same way
 * `routeMinutes` adds them, and divides by the stops. This function only works
 * the number out; closing an event saves it to that route's settings.
 */
export function learnedMinPerDriveway(route: RouteConfig, minutesHistory: number[], config: Config): { value: number | null; basis: string } {
  const real = (minutesHistory ?? []).filter((m) => typeof m === "number" && Number.isFinite(m) && m > 0).slice(-HISTORY_USED);
  const stops = routeStops(route);
  if (stops < 1) return { value: null, basis: "This route has no driveways yet, so there is nothing to divide the time by." };
  if (real.length < HISTORY_NEEDED) {
    return { value: null, basis: `Needs at least ${HISTORY_NEEDED} real route times: ${real.length === 0 ? "none logged yet" : `only ${real.length} logged so far`}.` };
  }
  const mid = median(real);
  const road = config.rules.routeSpeedKph > 0 ? (route.km / config.rules.routeSpeedKph) * 60 : 0;
  const travel = 2 * (config.towns[route.town]?.travelFromYardMin ?? 0);
  const offRoute = road + travel;
  const raw = (mid - offRoute) / stops;
  const value = round1(Math.min(PACE_CEILING, Math.max(PACE_FLOOR, raw)));
  let basis = `Median of the last ${real.length} events: ${Math.round(mid)} minutes for ${plural(stops, "driveway", "driveways")}.`;
  if (offRoute > 0) basis += ` ${Math.round(offRoute)} of those minutes are road and yard travel.`;
  if (raw < PACE_FLOOR) basis += ` That works out under ${PACE_FLOOR} minutes a driveway, so it is held at ${PACE_FLOOR}. Check the logged times.`;
  if (raw > PACE_CEILING) basis += ` That works out over ${PACE_CEILING} minutes a driveway, so it is held at ${PACE_CEILING}. Check the logged times.`;
  return { value, basis };
}

/** The first `shadowEvents` closed events are shadow mode: Scout plans and compares, nobody approves from it. */
export function shadowState(closedEvents: number, config: Config): { shadow: boolean; remaining: number } {
  const closed = Number.isFinite(closedEvents) ? Math.max(0, Math.floor(closedEvents)) : 0;
  const remaining = Math.max(0, config.rules.shadowEvents - closed);
  return { shadow: remaining > 0, remaining };
}
