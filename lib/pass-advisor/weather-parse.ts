import type { Config, HourPoint, Observation, OfficialForecast, SourceSeries, TownId, WeatherAlert } from "./types";
import { TOWNS } from "./types";
import { HOUR, MINUTE } from "./time";

/**
 * Turning what the weather services send into Scout's own shapes.
 *
 * Pure: no network, no clock, no database. The fetching is done in
 * server/weather-fetch.ts, which hands the raw reply to the parsers here.
 *
 * Every parser follows the same rules: it never throws, it puts up with
 * missing arrays and nulls, it drops an hour whose time cannot be read, and it
 * returns hours sorted by time with no repeats. Junk in gives an empty result
 * out, never an error.
 *
 * Every shape here was checked against a live reply from the service (the
 * samples are saved under tests/fixtures/pass-advisor-weather). The parsers
 * still look for a field under more than one name, and by pattern, so a small
 * change in a reply does not break a pull.
 */

// ---------------------------------------------------------------------------
// Small readers shared by every parser
// ---------------------------------------------------------------------------

type Dict = Record<string, unknown>;

function isObj(v: unknown): v is Dict {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function obj(v: unknown): Dict | null {
  return isObj(v) ? v : null;
}
function arr(v: unknown): unknown[] | null {
  return Array.isArray(v) ? v : null;
}
const round2 = (n: number) => Math.round(n * 100) / 100;
const notBelowZero = (n: number) => (n > 0 ? n : 0);

/** Keys tried, in order, when a value turns out to be a wrapper object such as `{ en, fr }` or `{ value, units }`. */
const WRAPPER_KEYS = ["en", "value", "text", "#text"];

/** Words from a string, a number, or a bilingual / wrapped object. Empty string when there is nothing to read. */
function text(v: unknown, depth = 0): string {
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (isObj(v) && depth < 4) {
    for (const k of WRAPPER_KEYS) {
      const s = text(v[k], depth + 1);
      if (s) return s;
    }
  }
  return "";
}

/** A number from a number, a numeric string, or a wrapped object. Null for anything else ("MSNG", "", true). */
function num(v: unknown, depth = 0): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string") {
    const s = v.trim();
    return /^[-+]?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : null;
  }
  if (isObj(v) && depth < 4) {
    for (const k of WRAPPER_KEYS) {
      const n = num(v[k], depth + 1);
      if (n != null) return n;
    }
  }
  return null;
}

/**
 * An instant as UTC milliseconds, from any of the forms the weather services
 * use: Unix seconds, milliseconds, an ISO date and time (taken as UTC when it
 * names no zone), a compact "YYYYMMDDHHMM[SS]" UTC stamp, or one of those
 * inside a wrapper object. Null when it cannot be read.
 */
function timeMs(v: unknown, depth = 0): number | null {
  if (typeof v === "number") {
    if (!Number.isFinite(v) || v <= 0) return null;
    return Math.round(v < 1e11 ? v * 1000 : v);
  }
  if (typeof v === "string") {
    const s = v.trim();
    if (/^\d{9,10}$/.test(s)) return Number(s) * 1000;
    if (/^\d{13}$/.test(s)) return Number(s);
    const c = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?$/.exec(s);
    if (c) {
      const t = Date.UTC(Number(c[1]), Number(c[2]) - 1, Number(c[3]), Number(c[4]), Number(c[5]), Number(c[6] ?? 0));
      return Number.isFinite(t) ? t : null;
    }
    if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return null;
    const noZone = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s);
    const t = Date.parse(noZone ? `${s.replace(" ", "T")}Z` : s);
    return Number.isFinite(t) ? t : null;
  }
  if (isObj(v) && depth < 3) {
    for (const k of ["en", "value", "timeStamp", "timestamp", "#text"]) {
      const t = timeMs(v[k], depth + 1);
      if (t != null) return t;
    }
  }
  return null;
}

/** The first value under any of these exact keys that `read` can make sense of. */
function firstOf<T>(o: Dict, keys: string[], read: (v: unknown) => T | null): T | null {
  for (const k of keys) {
    if (k in o) {
      const got = read(o[k]);
      if (got != null) return got;
    }
  }
  return null;
}

/** The same, but for any key that matches a pattern. French twins ("..._fr") are skipped. */
function firstMatching<T>(o: Dict, pattern: RegExp, read: (v: unknown) => T | null): T | null {
  for (const k of Object.keys(o)) {
    if (/_fr$/i.test(k) || !pattern.test(k)) continue;
    const got = read(o[k]);
    if (got != null) return got;
  }
  return null;
}

const words = (v: unknown): string | null => text(v) || null;

/**
 * Look through an object, nearest levels first, for an array stored under one
 * of these key names (any letter case). Bounded so a huge or odd payload
 * cannot make it run away.
 */
function findArray(root: unknown, names: string[]): unknown[] | null {
  const want = names.map((n) => n.toLowerCase());
  let level: unknown[] = [root];
  let seen = 0;
  for (let depth = 0; depth < 6 && level.length > 0; depth++) {
    const next: unknown[] = [];
    for (const node of level) {
      if (!isObj(node)) continue;
      for (const k of Object.keys(node)) {
        if (++seen > 5000) return null;
        const v = node[k];
        if (Array.isArray(v) && want.includes(k.toLowerCase())) return v;
        if (isObj(v)) next.push(v);
        else if (Array.isArray(v)) for (const item of v) if (isObj(item)) next.push(item);
      }
    }
    level = next;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Open-Meteo: three models in one reply
// ---------------------------------------------------------------------------

export const OPEN_METEO_HOST = "api.open-meteo.com";
/** The host for the paid plan. Used by the fetcher only when a key is set. */
export const OPEN_METEO_PAID_HOST = "customer-api.open-meteo.com";

/**
 * The models asked for, in the order the series come back. The Environment
 * Canada chain is the primary source. ECMWF comes before GFS so it is the
 * second opinion whenever it has data, and GFS is the back-up.
 */
export const OPEN_METEO_MODELS: { model: string; source: string; label: string; primary: boolean }[] = [
  { model: "gem_seamless", source: "eccc-hrdps", label: "Environment Canada HRDPS model (via Open-Meteo)", primary: true },
  { model: "ecmwf_ifs025", source: "ecmwf", label: "ECMWF (European model)", primary: false },
  { model: "gfs_seamless", source: "gfs", label: "GFS (US model)", primary: false },
];

/** Hourly values asked for. Snowfall comes back in cm, the liquid amounts in mm, wind in km/h, temperature in C. */
const OPEN_METEO_HOURLY = [
  "temperature_2m", "precipitation", "rain", "showers", "snowfall", "snowfall_water_equivalent",
  "weather_code", "wind_speed_10m", "wind_gusts_10m",
];

/** Hours of history and of forecast in one pull. The history is what lets "fallen so far" be counted. */
const OPEN_METEO_PAST_HOURS = 24;
const OPEN_METEO_FORECAST_HOURS = 60;

/** Weather codes that mean freezing drizzle (56, 57) or freezing rain (66, 67). */
const FREEZING_CODES = [56, 57, 66, 67];

/**
 * The Open-Meteo request for one town. Times come back as Unix seconds in
 * UTC. There is never a key in this address: the fetcher adds one itself when
 * the paid plan is in use, so this string is always safe to log.
 */
export function openMeteoUrl(town: { lat: number; lon: number }, host: string = OPEN_METEO_HOST): string {
  const q = [
    `latitude=${town.lat}`,
    `longitude=${town.lon}`,
    "timeformat=unixtime",
    "timezone=UTC",
    `past_hours=${OPEN_METEO_PAST_HOURS}`,
    `forecast_hours=${OPEN_METEO_FORECAST_HOURS}`,
    `models=${OPEN_METEO_MODELS.map((m) => m.model).join(",")}`,
    `hourly=${OPEN_METEO_HOURLY.join(",")}`,
  ];
  return `https://${host}/v1/forecast?${q.join("&")}`;
}

/**
 * How many mm of snow 1 mm of water makes at this temperature: the first
 * band (warmest first) whose temperature the hour meets, else the coldest
 * ratio. Null when the temperature is not known.
 */
export function liquidToSnowRatio(tempC: number | null, config: Config): number | null {
  if (tempC == null) return null;
  const table = config.rules.liquidToSnow;
  const bands = [...table.bands].sort((a, b) => b.atOrAboveC - a.atOrAboveC);
  for (const b of bands) if (tempC >= b.atOrAboveC) return b.ratio;
  return table.coldestRatio;
}

/** The raw numbers Open-Meteo gives for one hour of one model. Null means the model did not give that value. */
type RawHour = {
  tempC: number | null;
  precipMm: number | null;
  rainMm: number | null;
  showersMm: number | null;
  /** Open-Meteo's own snowfall, cm, worked out at one fixed ratio whatever the temperature. */
  snowfallCm: number | null;
  /** The water in the snow, mm. */
  snowWaterMm: number | null;
  code: number | null;
  windKph: number | null;
  gustKph: number | null;
};

/**
 * One hour in our units.
 *
 * Snow: Open-Meteo's snowfall uses one fixed ratio (7 mm of snow per mm of
 * water) at every temperature, which reads low on a cold night. So the depth
 * is worked out here from the water: the snow water when the model gives it,
 * else all precipitation less rain and showers. The water is then multiplied
 * by the ratio for the hour's temperature from the settings. With no water
 * figure, or no temperature, Open-Meteo's own snowfall is used as it is.
 *
 * Liquid: rain and showers. It counts as freezing rain when the air is at or
 * below the freezing-rain temperature in the settings, or when the weather
 * code says freezing drizzle or freezing rain, and the hour has at least the
 * smallest hourly amount in the settings (`rules.ice.minHourlyMm`). A freezing
 * hour with less than that is a trace of drizzle: it is left out altogether.
 * Open-Meteo has no ice pellet figure, so that stays 0 here.
 */
function openMeteoHour(t: number, raw: RawHour, config: Config): HourPoint {
  const table = config.rules.liquidToSnow;

  let waterMm: number | null = null;
  if (raw.snowWaterMm != null) waterMm = notBelowZero(raw.snowWaterMm);
  else if (raw.precipMm != null && raw.rainMm != null) waterMm = notBelowZero(raw.precipMm - raw.rainMm - (raw.showersMm ?? 0));

  const ratio = liquidToSnowRatio(raw.tempC, config);
  let snowCm: number;
  if (waterMm != null && ratio != null) {
    snowCm = (waterMm * ratio) / 10;
  } else if (raw.snowfallCm != null) {
    snowCm = notBelowZero(raw.snowfallCm);
  } else if (waterMm != null) {
    // Water but no temperature and no snowfall figure: use the lowest ratio in the table rather than guess high.
    const lowest = Math.min(table.coldestRatio, ...table.bands.map((b) => b.ratio));
    snowCm = (waterMm * lowest) / 10;
  } else {
    snowCm = 0;
  }

  let liquidMm = 0;
  if (raw.rainMm != null || raw.showersMm != null) {
    liquidMm = notBelowZero(raw.rainMm ?? 0) + notBelowZero(raw.showersMm ?? 0);
  } else if (raw.precipMm != null) {
    // No rain figure at all: whatever is not snow water is liquid.
    if (waterMm != null) liquidMm = notBelowZero(raw.precipMm - waterMm);
    else if (!(raw.snowfallCm != null && raw.snowfallCm > 0)) liquidMm = notBelowZero(raw.precipMm);
  }

  const freezing =
    (raw.code != null && FREEZING_CODES.includes(raw.code)) || (raw.tempC != null && raw.tempC <= table.rainFreezesAtOrBelowC);

  // Models often give a few hundredths of a millimetre of drizzle an hour on a
  // cold, cloudy night. Hour after hour that adds up to the salt-call amount on
  // nights that need no salt. So a freezing hour only counts when it has at
  // least the smallest hourly amount from the settings.
  //
  // A trace under that is dropped, not moved to plain rain. Plain rain means
  // liquid water on the ground: it makes slush on new snow and sets up the
  // refreeze and flash freeze calls, which also end in salt. Calling the trace
  // rain would only swap one false salt call for another. The hour's total
  // precipitation (precipMm) still includes it, as the source gave it.
  const least = config.rules.ice.minHourlyMm;
  const minHourlyMm = typeof least === "number" && Number.isFinite(least) && least > 0 ? least : 0;
  const liquid = round2(liquidMm);
  const trace = freezing && liquid < minHourlyMm;

  return {
    t,
    tempC: raw.tempC,
    snowCm: round2(snowCm),
    rainMm: freezing ? 0 : liquid,
    freezingRainMm: freezing && !trace ? liquid : 0,
    icePelletsMm: 0,
    precipMm: raw.precipMm == null ? null : round2(notBelowZero(raw.precipMm)),
    windKph: raw.windKph == null ? null : notBelowZero(raw.windKph),
    gustKph: raw.gustKph == null ? null : notBelowZero(raw.gustKph),
  };
}

/**
 * One Open-Meteo reply into one series per model, Environment Canada first.
 * A model with no usable hours is left out, so the caller can tell a missing
 * second opinion from a dry one. Open-Meteo does not say when a model run
 * started, so `modelRunAt` is null.
 */
export function parseOpenMeteo(json: unknown, town: TownId, fetchedAt: number, config: Config): SourceSeries[] {
  const hourly = obj(obj(json)?.hourly);
  const times = arr(hourly?.time);
  if (!hourly || !times) return [];

  const out: SourceSeries[] = [];
  for (const m of OPEN_METEO_MODELS) {
    const column = (name: string) => arr(hourly[`${name}_${m.model}`]);
    const cols = {
      temp: column("temperature_2m"),
      precip: column("precipitation"),
      rain: column("rain"),
      showers: column("showers"),
      snowfall: column("snowfall"),
      snowWater: column("snowfall_water_equivalent"),
      code: column("weather_code"),
      wind: column("wind_speed_10m"),
      gust: column("wind_gusts_10m"),
    };
    const at = (col: unknown[] | null, i: number) => (col ? num(col[i]) : null);

    const byTime = new Map<number, HourPoint>();
    for (let i = 0; i < times.length; i++) {
      const t = timeMs(times[i]);
      if (t == null) continue;
      const raw: RawHour = {
        tempC: at(cols.temp, i),
        precipMm: at(cols.precip, i),
        rainMm: at(cols.rain, i),
        showersMm: at(cols.showers, i),
        snowfallCm: at(cols.snowfall, i),
        snowWaterMm: at(cols.snowWater, i),
        code: at(cols.code, i),
        windKph: at(cols.wind, i),
        gustKph: at(cols.gust, i),
      };
      // Past the end of a model's run every value is null: that is not an hour of data.
      const empty = Object.keys(raw).every((k) => k === "code" || raw[k as keyof RawHour] == null);
      if (empty) continue;
      byTime.set(t, openMeteoHour(t, raw, config));
    }
    if (byTime.size === 0) continue;
    out.push({
      source: m.source,
      label: m.label,
      primary: m.primary,
      town,
      fetchedAt,
      modelRunAt: null,
      hours: [...byTime.values()].sort((a, b) => a.t - b.t),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Alerts: shared by the city page and the alerts feed
// ---------------------------------------------------------------------------

/**
 * The kind of alert, from its name. The order matters: "blizzard" and "snow
 * squall" are checked before plain "snow", and "winter storm" before "storm".
 */
export function alertKind(name: string): string {
  const s = (typeof name === "string" ? name : "").toLowerCase().replace(/[\s_-]+/g, " ");
  if (s.includes("blizzard")) return "blizzard";
  if (s.includes("snow squall") || s.includes("snowsquall")) return "snow_squall";
  if (s.includes("freezing rain") || s.includes("freezing drizzle") || s.includes("ice storm")) return "freezing_rain";
  if (s.includes("flash freeze")) return "flash_freeze";
  if (s.includes("blowing snow")) return "blowing_snow";
  if (s.includes("winter storm")) return "winter_storm";
  if (s.includes("snow")) return "snowfall";
  if (s.includes("extreme cold") || s.includes("arctic outflow") || /\bcold\b/.test(s)) return "extreme_cold";
  return "other";
}

/** "warning", "watch", "advisory" or "statement" when the words name one, else "". */
function alertTypeFromWords(s: string): string {
  const low = s.toLowerCase();
  for (const type of ["warning", "watch", "advisory", "statement"]) if (low.includes(type)) return type;
  return "";
}

/** "warning, orange": the alert type, plus the colour when there is one. */
function alertSeverity(type: string, colour: string, headline: string): string {
  const kind = alertTypeFromWords(type) || type.toLowerCase() || alertTypeFromWords(headline);
  const parts = [kind, colour.toLowerCase()].filter((p) => p !== "");
  return parts.length > 0 ? parts.join(", ") : "unknown";
}

/**
 * True for an alert that is over: marked ended or cancelled, or its message
 * has passed its expiry. Environment Canada keeps an ended alert in the feed,
 * with the status "ended", until the message expires.
 */
function alertIsOver(status: string, headline: string, messageExpiresAt: number | null, now: number): boolean {
  if (/\b(ended|cancelled|canceled)\b/i.test(`${status} ${headline}`)) return true;
  return messageExpiresAt != null && messageExpiresAt <= now;
}

type Point = { lat: number; lon: number };

/** Is the point inside one ring of [lon, lat] corners? Ray casting. */
function inRing(p: Point, ring: unknown): boolean {
  const corners = (arr(ring) ?? []).map((c) => arr(c)).filter((c): c is unknown[] => c != null && num(c[0]) != null && num(c[1]) != null);
  let inside = false;
  for (let i = 0, j = corners.length - 1; i < corners.length; j = i++) {
    const [xi, yi] = [num(corners[i][0]) as number, num(corners[i][1]) as number];
    const [xj, yj] = [num(corners[j][0]) as number, num(corners[j][1]) as number];
    if (yi > p.lat !== yj > p.lat && p.lon < ((xj - xi) * (p.lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Is the point inside the alert's area on the map? True or false for a
 * GeoJSON Polygon or MultiPolygon (holes respected), null when the alert has
 * no area that can be read.
 */
function inArea(p: Point, geometry: unknown): boolean | null {
  const g = obj(geometry);
  const coords = arr(g?.coordinates);
  if (!g || !coords) return null;
  const polygons = g.type === "Polygon" ? [coords] : g.type === "MultiPolygon" ? coords : null;
  if (!polygons) return null;
  return polygons.some((poly) => {
    const rings = arr(poly) ?? [];
    return rings.length > 0 && inRing(p, rings[0]) && !rings.slice(1).some((hole) => inRing(p, hole));
  });
}

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Guards on what one pull may hand on: the most alerts kept, and the longest
 * an alert's words may be. Two towns never have this many alerts at once, and
 * a real headline is a few words. These only bite on a broken reply.
 */
const MAX_ALERTS = 20;
const MAX_ALERT_TEXT = 200;
const cutAlertText = (s: string) => (s.length > MAX_ALERT_TEXT ? s.slice(0, MAX_ALERT_TEXT) : s);

/**
 * Drop repeats (the same alert listed twice for one town), keeping the first.
 * Each alert's words are cut to 200 characters and at most 20 alerts are kept.
 */
function uniqueAlerts(alerts: WeatherAlert[]): WeatherAlert[] {
  const seen = new Set<string>();
  const out: WeatherAlert[] = [];
  for (const raw of alerts) {
    if (out.length >= MAX_ALERTS) break;
    const a: WeatherAlert = { ...raw, headline: cutAlertText(raw.headline), severity: cutAlertText(raw.severity) };
    const key = `${a.town}|${a.kind}|${a.severity}|${a.headline}|${a.expiresAt}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(a);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Environment Canada city page: the forecast in words, hourly conditions, warnings
// ---------------------------------------------------------------------------

/** How many text periods of the public forecast are kept ("Tonight", "Friday" and so on). */
const OFFICIAL_PERIODS = 4;

/** The warning entries, whether they come as a list (the real shape), as `{ event: [...] }`, or as one object. */
function warningEntries(w: unknown): Dict[] {
  const list = arr(w);
  if (list) return list.filter(isObj);
  const o = obj(w);
  if (!o) return [];
  const inner = o.event ?? o.events ?? o.warnings;
  if (Array.isArray(inner)) return inner.filter(isObj);
  if (isObj(inner)) return [inner];
  return text(o.description) || text(o.type) ? [o] : [];
}

/**
 * One town's Environment Canada city page into the forecast in words and the
 * warnings in force.
 *
 * The page is a GeoJSON feature. Its `properties` hold `forecastGroup`
 * (`timestamp`, `forecasts[]` with `period.textForecastName` and
 * `textSummary`), `hourlyForecastGroup.hourlyForecasts[]` (`timestamp`,
 * `condition`, `temperature.value`), `warnings[]` (`type`, `alertColourLevel`,
 * `description`, `expiryTime`, `eventIssue`) and `lastUpdated`. Most values
 * are given as `{ en, fr }`: the English one is read.
 *
 * `official` is null when neither a text period nor an hourly condition could
 * be read. Warnings that have ended or expired by `now` are left out. The
 * page says when a warning was issued and when its message expires, not when
 * the weather starts, so `onsetAt` is null here: the alerts feed has the real
 * start and end.
 */
export function parseCityPage(json: unknown, town: TownId, now: number): { official: OfficialForecast | null; alerts: WeatherAlert[] } {
  const root = obj(json);
  if (!root) return { official: null, alerts: [] };
  const props = obj(root.properties) ?? root;

  // The forecast in words.
  const group = obj(props.forecastGroup);
  const forecasts = findArray(group ?? props, ["forecasts", "forecast"]) ?? [];
  const periods: { name: string; text: string }[] = [];
  for (const f of forecasts) {
    if (periods.length >= OFFICIAL_PERIODS) break;
    const o = obj(f);
    if (!o) continue;
    const period = obj(o.period);
    const name = text(period?.textForecastName) || text(o.period) || text(o.name) || text(o.textForecastName);
    const said = text(o.textSummary) || text(obj(o.abbreviatedForecast)?.textSummary) || text(o.text) || text(o.summary);
    if (name || said) periods.push({ name, text: said });
  }

  // Hour by hour conditions.
  const hourlyGroup = obj(props.hourlyForecastGroup);
  const hourlyList = findArray(hourlyGroup ?? props, ["hourlyForecasts", "hourlyForecast"]) ?? [];
  const byTime = new Map<number, { t: number; condition: string; tempC: number | null }>();
  for (const h of hourlyList) {
    const o = obj(h);
    if (!o) continue;
    const t = firstOf(o, ["timestamp", "dateTimeUTC", "dateTime", "datetime", "time"], timeMs) ?? firstMatching(o, /time/i, timeMs);
    if (t == null) continue;
    byTime.set(t, {
      t,
      condition: text(o.condition) || text(o.conditions) || text(o.textSummary),
      tempC: num(o.temperature) ?? num(o.temp),
    });
  }
  const hourly = [...byTime.values()].sort((a, b) => a.t - b.t);

  const issuedAt =
    (group ? firstOf(group, ["timestamp", "timeStamp", "issued"], timeMs) : null) ?? firstOf(props, ["lastUpdated", "last_updated"], timeMs);

  const official: OfficialForecast | null = periods.length > 0 || hourly.length > 0 ? { town, issuedAt, periods, hourly } : null;

  // Warnings in force.
  const alerts: WeatherAlert[] = [];
  for (const w of warningEntries(props.warnings)) {
    const headline = text(w.description) || text(w.headline) || text(w.name) || text(w.alertBannerText);
    const type = text(w.type);
    if (!headline && !type) continue;
    const colour = firstOf(w, ["alertColourLevel"], words) ?? firstMatching(w, /colou?r/i, words) ?? "";
    const expiresAt = firstOf(w, ["expiryTime", "expires", "expiry"], timeMs) ?? firstMatching(w, /expir/i, timeMs);
    const onsetAt = firstMatching(w, /onset|effective|validity/i, timeMs);
    if (alertIsOver(`${type} ${text(w.status)}`, headline, expiresAt, now)) continue;
    alerts.push({
      town,
      kind: alertKind(headline || type),
      severity: alertSeverity(type, colour, headline),
      headline: headline || type,
      onsetAt,
      expiresAt,
    });
  }

  return { official, alerts: uniqueAlerts(alerts) };
}

// ---------------------------------------------------------------------------
// Environment Canada alerts feed (one request covers both towns)
// ---------------------------------------------------------------------------

/**
 * The alerts feed into alerts for our towns.
 *
 * Each feature is one alert for one forecast area, with the area's outline as
 * its geometry. Its properties are `alert_name_en` ("snowfall warning"),
 * `alert_type` (warning, watch, advisory, statement), `risk_colour_en`
 * (yellow, orange, red, or nothing for a statement), `status_en` (issued,
 * continued, changed_from, ended), `feature_name_en` (the area),
 * `validity_datetime` (when the weather starts), `event_end_datetime` (when
 * it ends), `publication_datetime` and `expiration_datetime` (when the
 * message itself lapses, usually 16 hours after it was published, which can
 * be before the weather even starts).
 *
 * So `onsetAt` is the validity time and `expiresAt` is the end of the event
 * (the message expiry only when no event end is given). An alert is left out
 * when its status is "ended" or its message has expired by `now`.
 *
 * Which town gets it: the request is boxed around both towns, and the box
 * also touches neighbouring forecast areas. An alert goes to the towns its
 * area name mentions. When the name mentions neither and `towns` (their
 * coordinates) is given, it goes to the towns that sit inside the alert's
 * outline, and is dropped when neither does. Without coordinates or an
 * outline it goes to both.
 */
export function parseAlerts(json: unknown, now: number, towns?: Partial<Record<TownId, { lat: number; lon: number }>>): WeatherAlert[] {
  const root = obj(json);
  const features = arr(json) ?? arr(root?.features) ?? (root && (isObj(root.properties) || "alert_name_en" in root) ? [root] : []);

  const out: WeatherAlert[] = [];
  for (const f of features) {
    const feature = obj(f);
    if (!feature) continue;
    const p = obj(feature.properties) ?? feature;

    const name =
      firstOf(p, ["alert_name_en", "alert_short_name_en", "alert_name", "headline_en", "headline", "name_en", "name"], words) ??
      firstMatching(p, /alert.*name/i, words) ??
      "";
    // A name with no letter in it (empty, or a bare number) is not an alert name.
    if (!/\p{L}/u.test(name)) continue;
    const type =
      firstOf(p, ["alert_type", "alert_type_en", "type_en", "type"], words) ??
      firstMatching(p, /(^|_)type(_en)?$/i, (v) => alertTypeFromWords(text(v)) || null) ??
      "";
    const colour = firstOf(p, ["risk_colour_en", "risk_colour", "alert_colour_en", "colour_en", "colour"], words) ?? firstMatching(p, /colou?r/i, words) ?? "";
    const status = firstOf(p, ["status_en", "status"], words) ?? "";
    const area = firstOf(p, ["feature_name_en", "feature_name", "area_en", "area"], words) ?? firstMatching(p, /feature.*name|area.*name/i, words) ?? "";
    const messageExpiresAt = firstOf(p, ["expiration_datetime", "expiry_datetime", "expires"], timeMs) ?? firstMatching(p, /expir/i, timeMs);
    const eventEndAt = firstOf(p, ["event_end_datetime"], timeMs) ?? firstMatching(p, /event.*end/i, timeMs);
    const onsetAt = firstOf(p, ["validity_datetime", "onset_datetime", "effective_datetime"], timeMs) ?? firstMatching(p, /onset|effective/i, timeMs);
    if (alertIsOver(status, name, messageExpiresAt, now)) continue;

    let forTowns: TownId[] = TOWNS.filter((town) => area.toLowerCase().includes(town));
    if (forTowns.length === 0) {
      const checked = TOWNS.map((town) => {
        const at = towns?.[town];
        return { town, inside: at ? inArea(at, feature.geometry) : null };
      });
      // An outline was there to check: keep only the towns inside it. Nothing to check: both towns.
      forTowns = checked.some((c) => c.inside != null) ? checked.filter((c) => c.inside === true).map((c) => c.town) : TOWNS;
    }
    for (const town of forTowns) {
      out.push({
        town,
        kind: alertKind(name),
        severity: alertSeverity(type, colour, name),
        headline: capitalise(name),
        onsetAt,
        expiresAt: eventEndAt ?? messageExpiresAt,
      });
    }
  }
  return uniqueAlerts(out);
}

// ---------------------------------------------------------------------------
// Environment Canada station reading
// ---------------------------------------------------------------------------

/** A property name without the "-value" ending the station's identity fields carry ("date_tm-value"). */
const baseKey = (k: string) => k.replace(/-value$/i, "");

/**
 * The reading whose field name contains `part`. Companion fields are skipped:
 * a real reading has no hyphen in its name, while its unit ("-uom"), quality
 * score ("-qa") and data flag ("-data_flag-value") all do. A reading whose
 * quality score is 0 or less (an error, missing or withheld) is skipped too,
 * and so is any name that matches `skip`. An exact name wins, then the first
 * name in `prefer` that is found, then the shortest name (the plainest
 * reading: "air_temp" before "air_temp_1").
 */
function reading(p: Dict, part: string, skip: RegExp | null, prefer: string[] = []): { key: string; value: number } | null {
  const found: { key: string; base: string; value: number }[] = [];
  for (const k of Object.keys(p)) {
    const base = baseKey(k).toLowerCase();
    if (base.includes("-") || !base.includes(part) || (skip && skip.test(base))) continue;
    const value = num(p[k]);
    if (value == null) continue;
    const quality = num(p[`${baseKey(k)}-qa`]);
    if (quality != null && quality <= 0) continue;
    found.push({ key: k, base, value });
  }
  if (found.length === 0) return null;
  const rank = (base: string) => {
    if (base === part) return -1;
    const i = prefer.findIndex((want) => base.includes(want));
    return i >= 0 ? i : prefer.length;
  };
  found.sort((a, b) => rank(a.base) - rank(b.base) || a.base.length - b.base.length || (a.base < b.base ? -1 : 1));
  return found[0];
}

/** The unit written beside a reading ("km/h", "m/s", "cm"), lower case, or "". */
function unitOf(p: Dict, key: string): string {
  return text(p[`${baseKey(key)}-uom`]).toLowerCase();
}

/** A wind reading in km/h, whatever unit the station used. */
function windKph(p: Dict, r: { key: string; value: number } | null): number | null {
  if (!r) return null;
  const unit = unitOf(p, r.key);
  if (unit === "m/s") return round2(r.value * 3.6);
  if (unit === "kn" || unit === "kt" || unit === "kts" || unit === "knots") return round2(r.value * 1.852);
  return notBelowZero(r.value);
}

/** One station record into a reading, or null when it has no time or no values. */
function observationFrom(feature: Dict): Observation | null {
  const p = obj(feature.properties) ?? feature;
  const at =
    firstOf(p, ["date_tm-value", "date_tm", "obs_date_tm", "observation_datetime", "datetime"], timeMs) ?? firstMatching(p, /^(obs_)?date_tm|datetime|timestamp/i, timeMs);
  if (at == null) return null;

  const temp = reading(p, "air_temp", /max|min|avg|ago|pst|dwpt|dew/);
  // The wind at 10 metres, averaged over 10 minutes when the station gives it. Not the wind at the rain gauge.
  const wind = reading(p, "wnd_spd", /max|gst|pk|dir|gag|_tm/, [
    "avg_wnd_spd_10m_pst10mts", "avg_wnd_spd_10m_pst2mts", "avg_wnd_spd_10m_pst1mt", "avg_wnd_spd_10m_pst1hr",
  ]);
  // The station's own gust figure, else the highest wind of the last 10 minutes.
  const gust = reading(p, "gst", /dir|char|_tm/, ["wnd_gst_spd_10m_pst10mts", "wnd_gst_spd"]) ?? reading(p, "max_wnd_spd_10m_pst10mts", null);
  const depth = reading(p, "snw_dpth", /max|min|ago|chg|qlty/);

  let snowDepthCm = depth ? depth.value : null;
  if (depth && snowDepthCm != null) {
    const unit = unitOf(p, depth.key);
    if (unit === "m") snowDepthCm = round2(depth.value * 100);
    else if (unit === "mm") snowDepthCm = round2(depth.value / 10);
    // A depth sensor on bare ground can read a centimetre below zero.
    snowDepthCm = notBelowZero(snowDepthCm);
  }
  const obs: Observation = {
    station:
      firstOf(p, ["stn_nam-value", "stn_nam", "station_name", "icao_stn_id-value", "tc_id-value"], words) ??
      firstMatching(p, /stn_nam|station/i, words) ??
      (text(feature.id) || "unknown"),
    at,
    tempC: temp ? temp.value : null,
    windKph: windKph(p, wind),
    gustKph: windKph(p, gust),
    snowDepthCm,
  };
  const nothing = obs.tempC == null && obs.windKph == null && obs.gustKph == null && obs.snowDepthCm == null;
  return nothing ? null : obs;
}

/**
 * The latest reading from a weather station. Takes a list of records (the
 * newest one is used), one record, or a bare set of properties.
 *
 * A record's properties are flat: a reading under its own name ("air_temp",
 * "snw_dpth", "avg_wnd_spd_10m_pst10mts"), its unit under "<name>-uom" and
 * its quality score under "<name>-qa". The time is "date_tm-value" and the
 * station name "stn_nam-value". Which readings a station gives varies: an
 * automatic station reports snow depth and wind every minute, a staffed one
 * may give only temperature and wind. Whatever is missing comes back null.
 */
export function parseObservation(json: unknown): Observation | null {
  const root = obj(json);
  const features = arr(json) ?? arr(root?.features) ?? (root ? [root] : []);
  let best: Observation | null = null;
  for (const f of features) {
    const feature = obj(f);
    if (!feature) continue;
    const o = observationFrom(feature);
    if (o && (best == null || o.at > best.at)) best = o;
  }
  return best;
}

// ---------------------------------------------------------------------------
// Putting sources together
// ---------------------------------------------------------------------------

/**
 * Use the forecaster's own hourly words to sort out what kind of liquid is
 * falling, which the model data cannot tell apart. For an hour the forecaster
 * calls "freezing rain" or "freezing drizzle", that hour's rain becomes
 * freezing rain. For an hour called "ice pellets" (and not freezing rain),
 * that hour's rain, and any rain already counted as freezing only because of
 * the temperature, becomes ice pellets. Only the primary (Environment Canada)
 * series is changed, and only for the same town. Always returns a new object.
 */
export function applyOfficialConditions(series: SourceSeries, official: OfficialForecast | null): SourceSeries {
  const copy: SourceSeries = { ...series, hours: series.hours.map((h) => ({ ...h })) };
  if (!series.primary || !official || official.town !== series.town) return copy;

  const said = new Map<number, string>();
  for (const h of official.hourly) said.set(Math.floor(h.t / HOUR), h.condition.toLowerCase());

  for (const h of copy.hours) {
    const condition = said.get(Math.floor(h.t / HOUR));
    if (!condition) continue;
    if (condition.includes("freezing rain") || condition.includes("freezing drizzle")) {
      h.freezingRainMm = round2(h.freezingRainMm + h.rainMm);
      h.rainMm = 0;
    } else if (condition.includes("ice pellet")) {
      h.icePelletsMm = round2(h.icePelletsMm + h.rainMm + h.freezingRainMm);
      h.rainMm = 0;
      h.freezingRainMm = 0;
    }
  }
  return copy;
}

/** How far back before the newest pull older hours are kept, hours. Matches the history asked for in each pull. */
const STITCH_BACK_HOURS = 24;

/**
 * Keep the story of the last day when a new pull arrives. The newest pull's
 * hours are kept as they are. Hours before its first hour are filled in from
 * earlier pulls of the same source and town (the newest earlier pull wins),
 * going back at most 24 hours before the newest pull was made. This is how
 * "fallen so far" survives a new pull. When the newest pull has no hours at
 * all, only hours before the moment it was made are filled in, so an old
 * forecast is never passed off as a fresh one.
 */
export function stitchSeries(latest: SourceSeries, earlier: SourceSeries[]): SourceSeries {
  const hours = latest.hours.map((h) => ({ ...h }));
  const before = hours.length > 0 ? hours.reduce((min, h) => Math.min(min, h.t), Infinity) : latest.fetchedAt;
  const oldest = latest.fetchedAt - STITCH_BACK_HOURS * HOUR;

  const have = new Set(hours.map((h) => h.t));
  const older = earlier
    .filter((s) => s.source === latest.source && s.town === latest.town && s.fetchedAt <= latest.fetchedAt)
    .sort((a, b) => b.fetchedAt - a.fetchedAt);
  for (const s of older) {
    for (const h of s.hours) {
      if (h.t >= before || h.t < oldest || have.has(h.t)) continue;
      have.add(h.t);
      hours.push({ ...h });
    }
  }
  hours.sort((a, b) => a.t - b.t);
  return { ...latest, hours };
}

/**
 * Minutes to wait between weather pulls: the short interval when an event is
 * under way or starts within the "near event" hours in the settings, else the
 * normal interval.
 */
export function pullDueMinutes(now: number, nextEventStartAt: number | null, config: Config): number {
  const pull = config.rules.pull;
  if (nextEventStartAt == null) return pull.normalMin;
  const minutesAway = (nextEventStartAt - now) / MINUTE;
  return minutesAway <= pull.nearEventHours * 60 ? pull.nearEventMin : pull.normalMin;
}
