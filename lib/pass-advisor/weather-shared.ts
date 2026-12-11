import type {
  Config, HourPoint, Level, Measurement, Range, SnowEvent, SnowType, SourceSeries, TownId, TownOutlook, WeatherAlert,
} from "./types";
import { HOUR, MINUTE, fmtTime, localParts, localYmd } from "./time";

/**
 * The weather half of Scout: turns raw forecast hours into the event outlook
 * the pass engine plans from. Pure: no clock, no network, no database. The
 * same hours in give the same outlook out, every run.
 *
 * How it reads the weather, in plain words:
 *  - It uses one Environment Canada pull and one second opinion, no more.
 *  - Snow inside an hour is taken to fall evenly through that hour.
 *  - A source that has no hours at all inside a stretch of time is left out
 *    of that stretch: no data is not a forecast of no snow.
 *  - Every threshold comes from `config.rules`. The few fixed numbers the
 *    written rules give that are not in Config yet sit in WEATHER_FIXED below.
 */

type Rules = Config["rules"];

/**
 * Numbers the written rules fix that are not in Config yet. They are here in
 * one place, named, so they can move into Config without a hunt.
 */
export const WEATHER_FIXED = {
  /** Hours before now that still count. */
  lookbackHours: 24,
  /** While a storm is open the look-back reaches to its start, but never further back than this many hours. */
  maxLookbackHours: 96,
  /** Wind, ice and temperature are read from the event start to this many hours after it ends. */
  afterEventHours: 12,
  /** Gusts must stay under the drift threshold this many hours in a row for the wind to have dropped. */
  windCalmHours: 3,
  /** Rain or freezing rain at or above this in one hour inside an event is a changeover, mm. */
  changeoverMm: 0.2,
  /** The temperature trend looks this many hours ahead and compares this many hours at each end. */
  trendHours: 48,
  trendEdgeHours: 6,
  /** A change of this many degrees or more is a rising or falling trend. */
  trendStepC: 3,
  /** Flash freeze: looked for up to this many hours after the event ends. */
  flashFreezeSearchHours: 24,
  /** Flash freeze: it was at least `flashFreezeFromC` this many hours earlier. */
  flashFreezeDropHours: 3,
  flashFreezeFromC: 2,
  /** Flash freeze: rain fell within this many hours before. */
  flashFreezeRainHours: 6,
  /** A yard measurement counts for an event from this many hours before it starts to this many after it ends. */
  measurementBeforeHours: 1,
  measurementAfterHours: 6,
  confidence: {
    start: 85, min: 5, max: 95,
    disagree: 45,
    noSecondOpinion: 15,
    farOutHours: 24, farOut: 10,
    veryFarOutHours: 36, veryFarOut: 10,
    mixedPrecip: 10,
    staleHours: 6, stale: 10,
    measured: 10,
    highAt: 70, mediumAt: 45,
  },
  followUpChance: { bothSources: 80, onlySource: 60, oneOfTwo: 50, highOnly: 30, likelyAt: 50 },
} as const;

// ---------------------------------------------------------------------------
// Small number helpers
// ---------------------------------------------------------------------------

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
/** An amount of snow or water: never negative, never NaN. */
const amount = (v: unknown): number => (isNum(v) && v > 0 ? v : 0);
const numOrNull = (v: unknown): number | null => (isNum(v) ? v : null);
const sum = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);
const mean = (xs: number[]): number => (xs.length === 0 ? 0 : sum(xs) / xs.length);
/** Shave off floating point dust (0.1 + 0.2) before a threshold test. */
const trim = (n: number): number => Math.round(n * 1000) / 1000;
const floorHour = (t: number): number => Math.floor(t / HOUR) * HOUR;
const pad2 = (n: number): string => String(n).padStart(2, "0");
const posOrZero = (v: unknown): number => (isNum(v) && v > 0 ? v : 0);

/** Round to one decimal, the way every reported amount is shown. */
export function round1(n: number): number {
  const r = Math.round(trim(n) * 10) / 10;
  return r === 0 ? 0 : r;
}
function round2(n: number): number {
  const r = Math.round(trim(n) * 100) / 100;
  return r === 0 ? 0 : r;
}
const cmText = (n: number): string => `${n.toFixed(1)} cm`;

// ---------------------------------------------------------------------------
// Sources
// ---------------------------------------------------------------------------

/**
 * Tidy one source's hours: snap each to the start of its hour, drop anything
 * outside [fromT, toT), sort, and keep one point per hour (when an hour is
 * given twice the later entry in the list wins). Bad numbers become 0 for
 * amounts and null for readings, so nothing downstream has to check again.
 */
export function cleanHours(hours: HourPoint[] | null | undefined, fromT = -Infinity, toT = Infinity): HourPoint[] {
  if (!Array.isArray(hours)) return [];
  const byT = new Map<number, HourPoint>();
  for (const h of hours) {
    if (!h || !isNum(h.t)) continue;
    const t = floorHour(h.t);
    if (!(t >= fromT && t < toT)) continue;
    byT.set(t, {
      t,
      tempC: numOrNull(h.tempC),
      snowCm: amount(h.snowCm),
      rainMm: amount(h.rainMm),
      freezingRainMm: amount(h.freezingRainMm),
      icePelletsMm: amount(h.icePelletsMm),
      precipMm: isNum(h.precipMm) && h.precipMm >= 0 ? h.precipMm : null,
      windKph: numOrNull(h.windKph),
      gustKph: numOrNull(h.gustKph),
    });
  }
  return [...byT.values()].sort((a, b) => a.t - b.t);
}

export type ChosenSource = { series: SourceSeries; hours: HourPoint[] };

/**
 * Pick the pulls to use for a town: the first primary that has usable hours
 * in [fromT, toT), then the first second opinion that does. The caller lists
 * them in order of preference. The primary, when there is one, comes first.
 */
export function chooseSources(series: SourceSeries[] | null | undefined, town: TownId, fromT: number, toT: number): ChosenSource[] {
  const out: ChosenSource[] = [];
  const list = Array.isArray(series) ? series : [];
  for (const wantPrimary of [true, false]) {
    for (const s of list) {
      if (!s || s.town !== town || Boolean(s.primary) !== wantPrimary) continue;
      const hours = cleanHours(s.hours, fromT, toT);
      if (hours.length === 0) continue;
      out.push({ series: s, hours });
      break;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Blending
// ---------------------------------------------------------------------------

/** One hour with every chosen source folded together. */
export type BlendedHour = {
  t: number;
  /** The largest snowfall any source gives for the hour, cm. */
  snowCm: number;
  /** Each source's own snowfall for the hour, in the order the sources were given. Null when that source has no such hour. */
  snowBySource: (number | null)[];
  /** Mean of the sources' temperatures. */
  tempC: number | null;
  minTempC: number | null;
  maxTempC: number | null;
  /** Rain, freezing rain and ice pellets: the larger across sources, mm. */
  rainMm: number;
  freezingRainMm: number;
  icePelletsMm: number;
  /** Wind and gust: the largest across sources. */
  windKph: number | null;
  gustKph: number | null;
};

const maxOrNull = (xs: number[]): number | null => (xs.length === 0 ? null : Math.max(...xs));
const minOrNull = (xs: number[]): number | null => (xs.length === 0 ? null : Math.min(...xs));
const known = (xs: (number | null)[]): number[] => xs.filter((x): x is number => x != null);

/** Fold the sources' hours into one list, one entry per hour that any source has, in time order. */
export function blendHours(sources: HourPoint[][]): BlendedHour[] {
  const maps = (Array.isArray(sources) ? sources : []).map((hours) => new Map(cleanHours(hours).map((h) => [h.t, h] as const)));
  const times = [...new Set(maps.flatMap((m) => [...m.keys()]))].sort((a, b) => a - b);
  return times.map((t) => {
    const here = maps.map((m) => m.get(t) ?? null);
    const have = here.filter((h): h is HourPoint => h != null);
    const temps = known(have.map((h) => h.tempC));
    return {
      t,
      snowCm: Math.max(0, ...have.map((h) => h.snowCm)),
      snowBySource: here.map((h) => (h ? h.snowCm : null)),
      tempC: temps.length === 0 ? null : mean(temps),
      minTempC: minOrNull(temps),
      maxTempC: maxOrNull(temps),
      rainMm: Math.max(0, ...have.map((h) => h.rainMm)),
      freezingRainMm: Math.max(0, ...have.map((h) => h.freezingRainMm)),
      icePelletsMm: Math.max(0, ...have.map((h) => h.icePelletsMm)),
      windKph: maxOrNull(known(have.map((h) => h.windKph))),
      gustKph: maxOrNull(known(have.map((h) => h.gustKph))),
    };
  });
}

/**
 * Turn each source's total into the low, likely and high numbers.
 * Two sources: low is the smaller, high the larger, likely the mean.
 * One source: likely is its total, with a band either side.
 * `higher` is the place in `totals` of the larger one (0 when there is only one, -1 when there are none).
 */
export function blendTotals(totals: number[], rules: Rules["confidence"]): { totalCm: Range; spreadCm: number; disagree: boolean; higher: number } {
  const t = (Array.isArray(totals) ? totals : []).slice(0, 2).map((x) => amount(x));
  if (t.length === 0) return { totalCm: { low: 0, likely: 0, high: 0 }, spreadCm: 0, disagree: false, higher: -1 };
  if (t.length === 1) {
    const band = posOrZero(rules.singleSourceBand);
    const totalCm = { low: round1(Math.max(0, t[0] * (1 - band))), likely: round1(t[0]), high: round1(t[0] * (1 + band)) };
    return { totalCm, spreadCm: round1(totalCm.high - totalCm.low), disagree: false, higher: 0 };
  }
  const higher = t[1] > t[0] ? 1 : 0;
  const large = t[higher];
  const small = t[1 - higher];
  const gap = trim(large - small);
  const disagree = large > 0 && gap >= posOrZero(rules.disagreeCm) && trim(gap / large) >= posOrZero(rules.disagreeShare);
  const totalCm = { low: round1(small), likely: round1((small + large) / 2), high: round1(large) };
  return { totalCm, spreadCm: round1(totalCm.high - totalCm.low), disagree, higher };
}

// ---------------------------------------------------------------------------
// Event windows
// ---------------------------------------------------------------------------

export type EventWindow = {
  /** Start of the first snowing hour. */
  startAt: number;
  /** End of the last snowing hour. */
  endAt: number;
  /** Snow inside the window, taking the larger source each hour, cm. */
  unionCm: number;
};

/**
 * Find the snow events in a list of hours. A run of snowing hours is one
 * event, and two runs with `mergeGapHours` or fewer dry hours between them are
 * the same event (the dry hours belong to it). Anything under `minEventCm` in
 * total is a trace, not an event, and an event that ended more than 24 hours
 * before `now` is history.
 */
export function detectEvents(
  hours: { t: number; snowCm: number }[],
  now: number,
  rules: Pick<Rules, "mergeGapHours" | "minEventCm">,
): EventWindow[] {
  const byT = new Map<number, number>();
  for (const h of Array.isArray(hours) ? hours : []) {
    if (!h || !isNum(h.t) || !(amount(h.snowCm) > 0)) continue;
    const t = floorHour(h.t);
    byT.set(t, Math.max(byT.get(t) ?? 0, h.snowCm));
  }
  const snowing = [...byT.entries()].sort((a, b) => a[0] - b[0]);
  const maxGap = posOrZero(rules.mergeGapHours);
  const runs: { startAt: number; lastT: number; cm: number }[] = [];
  for (const [t, cm] of snowing) {
    const cur = runs[runs.length - 1];
    if (cur && (t - cur.lastT) / HOUR - 1 <= maxGap) {
      cur.lastT = t;
      cur.cm += cm;
    } else {
      runs.push({ startAt: t, lastT: t, cm });
    }
  }
  const oldest = now - WEATHER_FIXED.lookbackHours * HOUR;
  return runs
    .map((r) => ({ startAt: r.startAt, endAt: r.lastT + HOUR, unionCm: trim(r.cm) }))
    .filter((e) => e.unionCm >= posOrZero(rules.minEventCm) && e.endAt >= oldest);
}

// ---------------------------------------------------------------------------
// Snow type
// ---------------------------------------------------------------------------

const WETNESS: Record<SnowType, number> = { dry: 0, average: 1, wet: 2 };

/**
 * Dry, average or wet, from the mean temperature and the snow to liquid
 * ratio. When both are known and they point different ways, the wetter one
 * wins: heavier snow is the safer assumption for the blowers. When neither is
 * known the answer is average.
 */
export function snowTypeFrom(meanTempC: number | null, slr: number | null, rules: Rules["snowType"]): SnowType {
  const byTemp: SnowType | null = !isNum(meanTempC) ? null
    : meanTempC <= rules.dryAtOrBelowC ? "dry"
    : meanTempC >= rules.wetAtOrAboveC ? "wet"
    : "average";
  const byRatio: SnowType | null = !isNum(slr) ? null
    : slr >= rules.drySlr ? "dry"
    : slr <= rules.wetSlr ? "wet"
    : "average";
  if (byTemp && byRatio) return WETNESS[byTemp] >= WETNESS[byRatio] ? byTemp : byRatio;
  return byTemp ?? byRatio ?? "average";
}

/**
 * Snowfall-weighted mean temperature and snow to liquid ratio over the
 * snowing hours of a window. The ratio only uses hours where the source gives
 * the water amount and nothing but snow fell, so rain, freezing rain and ice
 * pellets cannot make dry snow look wet.
 */
export function snowCharacter(blended: BlendedHour[], sources: HourPoint[][], startAt: number, endAt: number): { meanTempC: number | null; slr: number | null } {
  let weight = 0;
  let weighted = 0;
  for (const b of blended) {
    if (b.t < startAt || b.t >= endAt || !(b.snowCm > 0) || b.tempC == null) continue;
    weight += b.snowCm;
    weighted += b.snowCm * b.tempC;
  }
  let snowCm = 0;
  let liquidMm = 0;
  for (const hours of sources) {
    for (const h of hours) {
      if (h.t < startAt || h.t >= endAt || !(h.snowCm > 0)) continue;
      if (h.precipMm == null || !(h.precipMm > 0)) continue;
      if (h.rainMm > 0 || h.freezingRainMm > 0 || h.icePelletsMm > 0) continue;
      snowCm += h.snowCm;
      liquidMm += h.precipMm;
    }
  }
  return {
    meanTempC: weight > 0 ? round1(weighted / weight) : null,
    // Both in cm: 10 mm of water is 1 cm.
    slr: liquidMm > 0 ? round1(snowCm / (liquidMm / 10)) : null,
  };
}

// ---------------------------------------------------------------------------
// Pieces of one event
// ---------------------------------------------------------------------------

/** Snow fallen before an instant, taking each hour's snow to fall evenly through the hour. */
export function snowBefore(hourly: { t: number; cm: number }[], at: number): number {
  let total = 0;
  for (const h of hourly) {
    const share = Math.min(1, Math.max(0, (at - h.t) / HOUR));
    total += h.cm * share;
  }
  return total;
}

/**
 * The first hour, after the hour of the strongest gust, from which gusts stay
 * under the threshold for `calmHours` hours in a row, or right to the end of
 * the data. Null when the wind never drops inside the data. An hour with no
 * gust reading does not count as calm.
 */
export function windDropsAfter(blended: BlendedHour[], peakT: number, thresholdKph: number, calmHours: number = WEATHER_FIXED.windCalmHours): number | null {
  const after = blended.filter((b) => b.t > peakT);
  const calm = (b: BlendedHour) => b.gustKph != null && b.gustKph < thresholdKph;
  for (let i = 0; i < after.length; i++) {
    if (!calm(after[i])) continue;
    let j = i;
    while (j - i + 1 < calmHours && j + 1 < after.length && after[j + 1].t === after[j].t + HOUR && calm(after[j + 1])) j++;
    if (j - i + 1 >= calmHours || j === after.length - 1) return after[i].t;
  }
  return null;
}

/**
 * The first hour at or below 0 C, from `fromT` to `toT`, that comes after a
 * thaw (an hour above 0 C) or after rain. The hour just before `fromT` counts
 * as the thaw or rain too, so wet ground freezing as the event begins is caught.
 */
export function firstRefreeze(blended: BlendedHour[], fromT: number, toT: number): number | null {
  let wet = false;
  for (const b of blended) {
    if (b.t < fromT - HOUR) continue;
    if (b.t > toT) break;
    if (b.t >= fromT && wet && b.tempC != null && b.tempC <= 0) return b.t;
    if ((b.tempC != null && b.tempC > 0) || b.rainMm > 0) wet = true;
  }
  return null;
}

/**
 * The first hour at or below 0 C, from `fromT` to `toT`, where it was +2 C or
 * warmer three hours earlier and rain fell in the six hours before: a fast
 * drop through freezing onto wet ground.
 */
export function firstFlashFreeze(blended: BlendedHour[], fromT: number, toT: number): number | null {
  const byT = new Map(blended.map((b) => [b.t, b] as const));
  for (const b of blended) {
    if (b.t < fromT) continue;
    if (b.t > toT) break;
    if (b.tempC == null || b.tempC > 0) continue;
    const earlier = byT.get(b.t - WEATHER_FIXED.flashFreezeDropHours * HOUR);
    if (!earlier || earlier.tempC == null || earlier.tempC < WEATHER_FIXED.flashFreezeFromC) continue;
    let rained = false;
    for (let k = 1; k <= WEATHER_FIXED.flashFreezeRainHours; k++) {
      if ((byT.get(b.t - k * HOUR)?.rainMm ?? 0) > 0) rained = true;
    }
    if (rained) return b.t;
  }
  return null;
}

/** Colder, warmer or about the same over the 48 hours from now: the first 6 hours of data against the last 6. */
export function tempTrend(blended: BlendedHour[], now: number): "falling" | "steady" | "rising" {
  const from = floorHour(now);
  const temps = known(blended.filter((b) => b.t >= from && b.t < from + WEATHER_FIXED.trendHours * HOUR).map((b) => b.tempC));
  const edge = Math.min(WEATHER_FIXED.trendEdgeHours, Math.floor(temps.length / 2));
  if (edge === 0) return "steady";
  const change = trim(mean(temps.slice(-edge)) - mean(temps.slice(0, edge)));
  if (change <= -WEATHER_FIXED.trendStepC) return "falling";
  if (change >= WEATHER_FIXED.trendStepC) return "rising";
  return "steady";
}

/** The lowest trigger depth of any tier sold in a town, cm. Null when nothing is sold there. */
export function lowestTriggerCm(config: Config, town: TownId): number | null {
  const triggers = Object.values(config.tiers ?? {})
    .filter((t) => t && Array.isArray(t.towns) && t.towns.includes(town) && isNum(t.triggerCm))
    .map((t) => t.triggerCm);
  return triggers.length === 0 ? null : Math.min(...triggers);
}

/**
 * How sure the follow-up is, 0 to 100, from how many sources show an event
 * that reaches the trigger: both of two, the only one, one of two, or only
 * the high end of the range.
 */
export function followUpChance(next: Pick<SnowEvent, "sources" | "totalCm">, triggerCm: number): number {
  const reach = next.sources.filter((s) => s.totalCm >= triggerCm).length;
  const table = WEATHER_FIXED.followUpChance;
  if (next.sources.length >= 2 && reach >= 2) return table.bothSources;
  if (next.sources.length === 1 && reach === 1) return table.onlySource;
  if (reach >= 1) return table.oneOfTwo;
  return next.totalCm.high >= triggerCm ? table.highOnly : 0;
}

/** "petawawa:2027-01-12T21": the town and the local day and hour the snow starts. */
export function eventId(town: TownId, startAt: number, tz: string): string {
  return `${town}:${localYmd(startAt, tz)}T${pad2(localParts(startAt, tz).hour)}`;
}

/** The yard measurement that counts for an event: this town's latest one taken near the event and not after `now`. */
export function measurementFor(measurements: Measurement[] | null | undefined, town: TownId, win: { startAt: number; endAt: number }, now: number): Measurement | null {
  let best: Measurement | null = null;
  for (const m of Array.isArray(measurements) ? measurements : []) {
    if (!m || m.town !== town || !isNum(m.at) || !isNum(m.cm) || m.at > now) continue;
    if (m.at < win.startAt - WEATHER_FIXED.measurementBeforeHours * HOUR) continue;
    if (m.at > win.endAt + WEATHER_FIXED.measurementAfterHours * HOUR) continue;
    if (!best || m.at >= best.at) best = m;
  }
  return best;
}

/** The measurement an event is planned from, and a later one that was set aside because it read lower. */
export type MeasuredTotal = {
  /** The measurement that counts. */
  used: Measurement;
  /** The newest measurement, when it reads lower than `used` and was left out. Null when nothing was left out. */
  ignored: Measurement | null;
};

/**
 * The measured total that counts for an event. A yard measurement is the
 * total since the snow began, and a total cannot go down. So when the newest
 * measurement reads lower than an earlier one in the same event (most often
 * someone typed the depth since the last pass), the earlier, higher one still
 * counts and the newest is handed back as `ignored` so the plan can say so.
 * Null when no measurement counts for the event.
 */
export function measuredTotalFor(measurements: Measurement[] | null | undefined, town: TownId, win: { startAt: number; endAt: number }, now: number): MeasuredTotal | null {
  const newest = measurementFor(measurements, town, win, now);
  if (!newest) return null;
  let used = newest;
  for (const m of Array.isArray(measurements) ? measurements : []) {
    if (!m || m.town !== town || !isNum(m.at) || !isNum(m.cm) || m.at >= newest.at) continue;
    if (m.at < win.startAt - WEATHER_FIXED.measurementBeforeHours * HOUR) continue;
    // The highest earlier total wins, and of two equal ones the later.
    if (amount(m.cm) > amount(used.cm) || (used !== newest && amount(m.cm) === amount(used.cm) && m.at > used.at)) used = m;
  }
  return { used, ignored: used === newest ? null : newest };
}

type Hourly = { t: number; cm: number };

/**
 * Measured beats forecast. The snow forecast before the measurement is scaled
 * so it adds up to what was measured, and the hours after it stay as forecast.
 * When nothing was forecast before the measurement, the measured snow goes in
 * the measurement's own hour (or the nearest hour of the event).
 */
export function applyMeasurement(base: Hourly[], at: number, measuredCm: number): { hourly: Hourly[]; forecastBefore: number; forecastAfter: number } {
  const measured = amount(measuredCm);
  const forecastBefore = snowBefore(base, at);
  const forecastAfter = Math.max(0, sum(base.map((h) => h.cm)) - forecastBefore);
  const scale = forecastBefore > 0 ? measured / forecastBefore : 0;
  const hourly = base.map((h) => {
    const before = h.cm * Math.min(1, Math.max(0, (at - h.t) / HOUR));
    return { t: h.t, cm: before * scale + (h.cm - before) };
  });
  if (!(forecastBefore > 0) && hourly.length > 0 && measured > 0) {
    const slot = Math.min(hourly.length - 1, Math.max(0, Math.floor((at - hourly[0].t) / HOUR)));
    hourly[slot].cm += measured;
  }
  return { hourly, forecastBefore, forecastAfter };
}

// ---------------------------------------------------------------------------
// One event
// ---------------------------------------------------------------------------

function buildEvent(a: {
  now: number; town: TownId; config: Config; win: EventWindow;
  chosen: ChosenSource[]; blended: BlendedHour[]; trend: "falling" | "steady" | "rising";
  measurements: Measurement[]; newestFetchedAt: number | null;
}): SnowEvent {
  const { now, town, config, win, chosen, blended } = a;
  const rules = config.rules;
  const { startAt, endAt } = win;
  const byT = new Map(blended.map((b) => [b.t, b] as const));
  const inWin = blended.filter((b) => b.t >= startAt && b.t < endAt);

  // Each source's own total. A source with no hours at all inside the event is left out.
  const counted = chosen.map((_, i) => i).filter((i) => inWin.some((b) => b.snowBySource[i] != null));
  const rawTotals = counted.map((i) => trim(sum(inWin.map((b) => b.snowBySource[i] ?? 0))));
  const blend = blendTotals(rawTotals, rules.confidence);
  const sources = counted.map((i, k) => ({
    source: chosen[i].series.source, label: chosen[i].series.label, primary: Boolean(chosen[i].series.primary), totalCm: round1(rawTotals[k]),
  }));

  // Plan basis, hour by hour: the mean of the sources, or the higher source's own hours when they disagree.
  const base: Hourly[] = [];
  for (let t = startAt; t < endAt; t += HOUR) {
    const b = byT.get(t);
    let cm = 0;
    if (b && counted.length > 0) {
      cm = blend.disagree
        ? b.snowBySource[counted[blend.higher]] ?? 0
        : sum(counted.map((i) => b.snowBySource[i] ?? 0)) / counted.length;
    }
    base.push({ t, cm });
  }
  const forecastCm = sum(base.map((h) => h.cm));

  // Measured beats forecast.
  const total = measuredTotalFor(a.measurements, town, win, now);
  const m = total ? total.used : null;
  let hourlyRaw = base;
  let planRaw = forecastCm;
  let fallenRaw = snowBefore(base, now);
  let measured: SnowEvent["measured"] = null;
  if (m) {
    const applied = applyMeasurement(base, m.at, m.cm);
    const measuredCm = amount(m.cm);
    hourlyRaw = applied.hourly;
    planRaw = measuredCm + applied.forecastAfter;
    fallenRaw = measuredCm + Math.max(0, snowBefore(base, now) - applied.forecastBefore);
    measured = { cm: round1(measuredCm), at: m.at };
  }
  const planCm = round1(planRaw);
  const fallenCm = round1(Math.min(planRaw, Math.max(0, fallenRaw)));
  const toGoCm = round1(Math.max(0, planCm - fallenCm));

  let planBasis: string;
  if (measured) {
    const stillCm = round1(Math.max(0, planCm - measured.cm));
    const where = `Measured ${cmText(measured.cm)} at the yard at ${fmtTime(measured.at, config.timezone)}`;
    planBasis = stillCm > 0
      ? `${where}, plus ${cmText(stillCm)} still forecast${blend.disagree ? " on the higher of two sources that disagree" : ""}: ${cmText(planCm)}.`
      : `${where}, with no more snow forecast: ${cmText(planCm)}.`;
    if (total && total.ignored) {
      const typed = total.ignored;
      planBasis += ` The ${cmText(round1(amount(typed.cm)))} typed at ${fmtTime(typed.at, config.timezone)} is not used: it is less than that earlier measurement, and the total since the snow began cannot go down. Measure the full depth on a spot nobody has cleared.`;
    }
  } else if (blend.disagree) {
    planBasis = `Sources disagree (${cmText(blend.totalCm.low)} and ${cmText(blend.totalCm.high)}): planning for the higher, ${cmText(planCm)}.`;
  } else if (sources.length >= 2) {
    planBasis = `Two sources agree (${cmText(blend.totalCm.low)} and ${cmText(blend.totalCm.high)}): planning for the middle, ${cmText(planCm)}.`;
  } else {
    planBasis = `One source only (${sources[0]?.label ?? "no label"}): planning for ${cmText(planCm)}, could be ${blend.totalCm.low.toFixed(1)} to ${cmText(blend.totalCm.high)}.`;
  }

  // Peak rate on the plan basis.
  let peakAt: number | null = null;
  let peakRaw = 0;
  for (const h of hourlyRaw) {
    if (h.cm > peakRaw) {
      peakRaw = h.cm;
      peakAt = h.t;
    }
  }

  // Snow type.
  const character = snowCharacter(blended, counted.map((i) => chosen[i].hours), startAt, endAt);
  const snowType = snowTypeFrom(character.meanTempC, character.slr, rules.snowType);

  // Wind, ice and temperature, from the start to 12 hours after the end.
  const spanEnd = endAt + WEATHER_FIXED.afterEventHours * HOUR;
  const span = blended.filter((b) => b.t >= startAt && b.t < spanEnd);

  const maxWindKph = maxOrNull(known(span.map((b) => b.windKph)));
  const maxGustKph = maxOrNull(known(span.map((b) => b.gustKph)));
  let drift: SnowEvent["wind"]["drift"] = "none";
  if (maxGustKph != null && rules.drift.types.includes(snowType) && planCm >= rules.drift.minCm && maxGustKph >= rules.drift.gustKph) {
    drift = maxGustKph >= rules.drift.likelyGustKph ? "likely" : "possible";
  }
  let windDropsAt: number | null = null;
  if (drift !== "none") {
    const peak = span.find((b) => b.gustKph === maxGustKph);
    if (peak) windDropsAt = windDropsAfter(blended, peak.t, rules.drift.gustKph);
  }

  const icy = span.filter((b) => b.freezingRainMm > 0);
  const freezingRainMm = trim(sum(span.map((b) => b.freezingRainMm)));
  const afterFirstSnow = span.filter((b) => b.t > startAt);
  const changeover = afterFirstSnow.some((b) => b.t < endAt && (b.rainMm >= WEATHER_FIXED.changeoverMm || b.freezingRainMm >= WEATHER_FIXED.changeoverMm));

  const refreezeAt = firstRefreeze(blended, startAt, endAt + posOrZero(rules.ice.refreezeWithinHours) * HOUR);
  const flashFreezeAt = firstFlashFreeze(blended, startAt, endAt + WEATHER_FIXED.flashFreezeSearchHours * HOUR);
  const minC = minOrNull(known(span.map((b) => b.minTempC)));
  const maxC = maxOrNull(known(span.map((b) => b.maxTempC)));

  // Confidence, one plain reason for each step.
  const c = WEATHER_FIXED.confidence;
  let score: number = c.start;
  const reasons: string[] = [];
  if (blend.disagree) {
    score -= c.disagree;
    reasons.push(`The two sources disagree (${cmText(blend.totalCm.low)} and ${cmText(blend.totalCm.high)}): minus ${c.disagree}.`);
  }
  if (sources.length < 2) {
    score -= c.noSecondOpinion;
    reasons.push(`Only one source covers this event, so there is no second opinion: minus ${c.noSecondOpinion}.`);
  }
  const hoursOut = (startAt - now) / HOUR;
  if (hoursOut > c.farOutHours) {
    score -= c.farOut;
    reasons.push(`It starts ${Math.round(hoursOut)} hours out, more than ${c.farOutHours}: minus ${c.farOut}.`);
  }
  if (hoursOut > c.veryFarOutHours) {
    score -= c.veryFarOut;
    reasons.push(`That is also more than ${c.veryFarOutHours} hours out: minus a further ${c.veryFarOut}.`);
  }
  const hasFreezingRain = freezingRainMm > 0 && freezingRainMm >= posOrZero(rules.ice.freezingRainMm);
  if (changeover || hasFreezingRain) {
    score -= c.mixedPrecip;
    reasons.push(`${changeover ? "The snow changes over to rain or freezing rain" : "Freezing rain is in the mix"}: minus ${c.mixedPrecip}.`);
  }
  if (a.newestFetchedAt != null && now - a.newestFetchedAt > c.staleHours * HOUR) {
    score -= c.stale;
    reasons.push(`The newest forecast pull is ${Math.round((now - a.newestFetchedAt) / HOUR)} hours old, more than ${c.staleHours}: minus ${c.stale}.`);
  }
  if (measured) {
    score += c.measured;
    reasons.push(`Snow was measured at the yard: plus ${c.measured}.`);
  }
  if (reasons.length === 0) reasons.push("Two sources agree, the event is close and the forecast is fresh.");
  score = Math.min(c.max, Math.max(c.min, score));
  const level: Level = score >= c.highAt ? "high" : score >= c.mediumAt ? "medium" : "low";

  return {
    id: eventId(town, startAt, config.timezone),
    town,
    startAt,
    endAt,
    durationHours: (endAt - startAt) / HOUR,
    ongoing: startAt <= now && now < endAt,
    totalCm: blend.totalCm,
    planCm,
    planBasis,
    fallenCm,
    toGoCm,
    peakRateCmH: round1(peakRaw),
    peakAt,
    snowType,
    slr: character.slr,
    meanTempC: character.meanTempC,
    wind: { maxWindKph, maxGustKph, drift, windDropsAt },
    ice: {
      freezingRainMm: round1(freezingRainMm),
      icePelletsMm: round1(sum(span.map((b) => b.icePelletsMm))),
      freezingRainStartAt: icy.length > 0 ? icy[0].t : null,
      freezingRainEndAt: icy.length > 0 ? icy[icy.length - 1].t + HOUR : null,
      rainOnSnowMm: round1(sum(afterFirstSnow.map((b) => b.rainMm))),
      changeover,
    },
    temp: {
      trend: a.trend,
      minC: minC == null ? null : round1(minC),
      maxC: maxC == null ? null : round1(maxC),
      flashFreezeAt,
      refreezeAt,
    },
    // Filled in by buildOutlook once every event is known.
    followUp: { likely: false, chancePct: 0, startAt: null, gapHours: null, cm: null },
    sources,
    disagree: blend.disagree,
    spreadCm: blend.spreadCm,
    confidence: { score, level, reasons },
    measured,
    hourly: hourlyRaw.map((h) => ({ t: h.t, cm: round2(h.cm) })),
  };
}

/**
 * The follow-up for one event: the next event in the list that starts within
 * `followUpHours` of this one ending and whose high number reaches the lowest
 * trigger sold in the town.
 */
export function followUpFor(events: SnowEvent[], index: number, config: Config, town: TownId): SnowEvent["followUp"] {
  const none: SnowEvent["followUp"] = { likely: false, chancePct: 0, startAt: null, gapHours: null, cm: null };
  const trigger = lowestTriggerCm(config, town);
  const self = events[index];
  if (trigger == null || !self) return none;
  const within = posOrZero(config.rules.followUpHours) * HOUR;
  for (let j = index + 1; j < events.length; j++) {
    const next = events[j];
    if (next.startAt - self.endAt > within) break;
    if (next.totalCm.high < trigger) continue;
    const chancePct = followUpChance(next, trigger);
    return {
      likely: chancePct >= WEATHER_FIXED.followUpChance.likelyAt,
      chancePct,
      startAt: next.startAt,
      gapHours: round1((next.startAt - self.endAt) / HOUR),
      cm: next.planCm,
    };
  }
  return none;
}

// ---------------------------------------------------------------------------
// The outlook
// ---------------------------------------------------------------------------

type Glance = TownOutlook["windows"][number];

/** One at-a-glance window for the dispatch sheet: [fromT, toT). */
export function glanceWindow(label: Glance["label"], fromT: number, toT: number, blended: BlendedHour[], sourceCount: number, rules: Rules): Glance {
  const inWin = blended.filter((b) => b.t >= fromT && b.t < toT);
  const totals: number[] = [];
  for (let i = 0; i < sourceCount; i++) {
    if (inWin.some((b) => b.snowBySource[i] != null)) totals.push(trim(sum(inWin.map((b) => b.snowBySource[i] ?? 0))));
  }
  const minC = minOrNull(known(inWin.map((b) => b.minTempC)));
  const maxC = maxOrNull(known(inWin.map((b) => b.maxTempC)));
  return {
    label,
    snowCm: blendTotals(totals, rules.confidence).totalCm,
    rainMm: round1(sum(inWin.map((b) => b.rainMm))),
    freezingRainMm: round1(sum(inWin.map((b) => b.freezingRainMm))),
    minC: minC == null ? null : round1(minC),
    maxC: maxC == null ? null : round1(maxC),
    maxGustKph: maxOrNull(known(inWin.map((b) => b.gustKph))),
  };
}

/**
 * Freezing rain ahead that is not part of any snow event (an event owns the
 * hours from its start to 12 hours after its end). Null when there is less
 * than the amount that calls for salt.
 */
export function findStandaloneIce(blended: BlendedHour[], events: { startAt: number; endAt: number }[], now: number, rules: Rules): TownOutlook["standaloneIce"] {
  const from = floorHour(now);
  const owned = (t: number) => events.some((e) => t >= e.startAt && t < e.endAt + WEATHER_FIXED.afterEventHours * HOUR);
  const loose = blended.filter((b) => b.t >= from && b.freezingRainMm > 0 && !owned(b.t));
  const total = trim(sum(loose.map((b) => b.freezingRainMm)));
  if (loose.length === 0 || total < posOrZero(rules.ice.freezingRainMm)) return null;
  const startAt = loose[0].t;
  const lastEnd = loose[loose.length - 1].t + HOUR;
  return {
    freezingRainMm: round1(total),
    startAt,
    refreezeAt: firstRefreeze(blended, startAt, lastEnd + posOrZero(rules.ice.refreezeWithinHours) * HOUR),
  };
}

/**
 * The first hour the outlook reads. Normally 24 hours before now. While a
 * storm is open the caller passes the storm's start as `earliestAt`, and the
 * look-back then reaches to that start when it is further back, so a long
 * storm keeps its first hours and its event keeps the same id for as long as
 * the storm is worked. It never reaches further back than 96 hours, so a storm
 * left open by mistake cannot make the look-back grow without end.
 */
export function lookBackFrom(now: number, earliestAt?: number | null): number {
  const nowHour = floorHour(now);
  const normal = nowHour - WEATHER_FIXED.lookbackHours * HOUR;
  if (!isNum(earliestAt)) return normal;
  const furthest = nowHour - WEATHER_FIXED.maxLookbackHours * HOUR;
  return Math.max(furthest, Math.min(normal, floorHour(earliestAt)));
}

/**
 * Everything the weather half knows about one town: the snow events in time
 * order, the sources behind them, the next 24 and 24 to 48 hours at a glance,
 * and any ice that is not tied to an event. Thin or odd data never throws: no
 * usable hours simply means no events.
 */
export function buildOutlook(a: {
  now: number; town: TownId; config: Config;
  /** Any number of pulls for this town, in order of preference. May include hours before `now`. */
  series: SourceSeries[];
  alerts: WeatherAlert[];
  /** Any town: only this town's are used. */
  measurements: Measurement[];
  /** The start of the storm being worked, when one is open: the look-back then reaches to it (see lookBackFrom). */
  earliestAt?: number | null;
}): TownOutlook {
  const { now, town, config } = a;
  const rules = config.rules;
  const nowHour = floorHour(now);
  const fromT = lookBackFrom(now, a.earliestAt);
  const toT = nowHour + posOrZero(rules.horizonHours) * HOUR;

  const chosen = chooseSources(a.series, town, fromT, toT);
  const blended = blendHours(chosen.map((c) => c.hours));
  const fetched = chosen.map((c) => c.series.fetchedAt).filter(isNum);
  const newestFetchedAt = fetched.length > 0 ? Math.max(...fetched) : null;
  const trend = tempTrend(blended, now);
  const measurements = Array.isArray(a.measurements) ? a.measurements : [];

  const events = detectEvents(blended, now, rules).map((win) =>
    buildEvent({ now, town, config, win, chosen, blended, trend, measurements, newestFetchedAt }));
  events.forEach((e, i) => {
    e.followUp = followUpFor(events, i, config, town);
  });

  const alerts = (Array.isArray(a.alerts) ? a.alerts : [])
    .filter((x) => x && x.town === town && !(isNum(x.expiresAt) && x.expiresAt < now));

  return {
    town,
    events,
    alerts,
    sourcesUsed: chosen.map((c) => ({
      source: c.series.source,
      label: c.series.label,
      primary: Boolean(c.series.primary),
      fetchedAt: c.series.fetchedAt,
      ageMinutes: isNum(c.series.fetchedAt) ? Math.round((now - c.series.fetchedAt) / MINUTE) : 0,
    })),
    missingSecondOpinion: !chosen.some((c) => !c.series.primary),
    windows: [
      glanceWindow("next24", nowHour, nowHour + 24 * HOUR, blended, chosen.length, rules),
      glanceWindow("next48", nowHour + 24 * HOUR, nowHour + 48 * HOUR, blended, chosen.length, rules),
    ],
    standaloneIce: findStandaloneIce(blended, events, now, rules),
  };
}
