import type { Config, Observation, OfficialForecast, PullResult, SourceSeries, TownId, WeatherAlert } from "../types";
import {
  OPEN_METEO_HOST,
  OPEN_METEO_PAID_HOST,
  openMeteoUrl,
  parseAlerts,
  parseCityPage,
  parseObservation,
  parseOpenMeteo,
} from "../weather-parse";

/**
 * The weather pulls: the only file in Scout that goes out to the network.
 *
 * Each pull makes one request (the station pull may make two), hands the
 * reply to the pure parsers in ../weather-parse.ts, and reports how it went
 * as a PullResult. A pull never throws: any failure comes back as
 * `ok: false` with a short reason. Nothing is saved here, the caller logs
 * each PullResult.
 *
 * Server side only: keep this file out of client components.
 *
 * Outbound requests carry a generic User-Agent on purpose, with no personal
 * or company details in it.
 */

/** Give up on a request after this long. */
const TIMEOUT_MS = 8000;
const DEFAULT_USER_AGENT = "snow-advisor/1.0";

const ECCC_COLLECTIONS = "https://api.weather.gc.ca/collections";

/** Environment Canada's city page for each town. */
const CITY_PAGE_ID: Record<TownId, string> = { petawawa: "on-112", pembroke: "on-131" };

/** A box around both towns (west, south, east, north) for the alerts feed. */
const ALERTS_BBOX = "-77.45,45.70,-76.95,46.05";

/**
 * Weather stations to ask for a reading, best first. The first one that
 * answers with a reading is used.
 *  - 6106367: the automatic station Environment Canada calls "PEMBROKE". It
 *    sits between the two towns, reports every minute around the clock, and
 *    measures snow depth.
 *  - 6106398: Petawawa airport (CYWA). Staffed hours only, so nothing
 *    overnight, and no snow depth. Kept as the back-up.
 */
const STATION_IDS = ["6106367", "6106398"];

type Reply = { ok: boolean; status: number | null; json: unknown; error: string | null };

function userAgent(): string {
  const set = (process.env.SCOUT_USER_AGENT ?? "").trim();
  return set || DEFAULT_USER_AGENT;
}

/** Make an error line safe to log: strip anything in `hide` (an API key) and any "apikey=..." and keep it short. */
function safe(message: string, hide: string[]): string {
  let out = message;
  for (const h of hide) if (h) out = out.split(h).join("[hidden]");
  out = out.replace(/apikey=[^&\s"']*/gi, "apikey=[hidden]").replace(/\s+/g, " ").trim();
  return out.length > 200 ? `${out.slice(0, 197)}...` : out;
}

/** The short reason a service gives in the body of a refused request, if any. */
function reasonIn(json: unknown): string {
  if (typeof json !== "object" || json === null) return "";
  const body = json as Record<string, unknown>;
  for (const k of ["reason", "description", "message", "error"]) {
    const v = body[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

/**
 * One GET that expects JSON back. Never throws.
 *
 * `noCacheHeaders` decides how the request opts out of being cached:
 *  - true (Open-Meteo): `cache: "no-store"`. On Node this also sends
 *    `Cache-Control: no-cache` and `Pragma: no-cache`.
 *  - false (Environment Canada): they ask clients not to send
 *    `Cache-Control: no-cache`, so the request leaves the cache mode alone and
 *    opts out of the Next.js data cache with `next: { revalidate: 0 }`, which
 *    adds no header.
 */
async function getJson(url: string, noCacheHeaders: boolean, hide: string[] = []): Promise<Reply> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const timedOut: Reply = { ok: false, status: null, json: null, error: `timed out after ${TIMEOUT_MS / 1000} seconds` };
  try {
    const init: RequestInit & { next?: { revalidate?: number | false } } = {
      headers: { "User-Agent": userAgent(), Accept: "application/json" },
      signal: controller.signal,
    };
    if (noCacheHeaders) init.cache = "no-store";
    else init.next = { revalidate: 0 };

    const res = await fetch(url, init);
    let json: unknown = null;
    let readable = true;
    try {
      json = await res.json();
    } catch {
      if (controller.signal.aborted) return timedOut;
      readable = false;
    }
    if (!res.ok) {
      const reason = reasonIn(json);
      return { ok: false, status: res.status, json: null, error: safe(reason ? `HTTP ${res.status}: ${reason}` : `HTTP ${res.status}`, hide) };
    }
    if (!readable) return { ok: false, status: res.status, json: null, error: "the reply was not JSON" };
    return { ok: true, status: res.status, json, error: null };
  } catch (err) {
    if (controller.signal.aborted) return timedOut;
    const e = err as { name?: unknown; cause?: { code?: unknown } } | null;
    const code = typeof e?.cause?.code === "string" ? e.cause.code : typeof e?.name === "string" ? e.name : "unknown";
    return { ok: false, status: null, json: null, error: safe(`network error: ${code}`, hide) };
  } finally {
    clearTimeout(timer);
  }
}

type Found = { series?: SourceSeries[]; alerts?: WeatherAlert[]; official?: OfficialForecast | null; observation?: Observation | null };

/** Put a PullResult together. `problem` turns a reply that arrived but held nothing usable into a failed pull. */
function result(feed: string, town: TownId | "all", now: number, started: number, reply: Reply, found: Found, problem: string | null): PullResult {
  const ok = reply.ok && problem == null;
  return {
    feed,
    town,
    ok,
    status: reply.status,
    ms: Math.round(performance.now() - started),
    fetchedAt: now,
    error: ok ? null : (reply.error ?? problem),
    series: found.series ?? [],
    alerts: found.alerts ?? [],
    official: found.official ?? null,
    observation: found.observation ?? null,
  };
}

/**
 * The three forecast models for one town, from Open-Meteo. With
 * OPEN_METEO_API_KEY set the paid host is used and the key is added to the
 * request. The key never appears in the result: errors are scrubbed.
 */
export async function pullOpenMeteo(town: TownId, config: Config, now: number): Promise<PullResult> {
  const started = performance.now();
  const feed = "open-meteo";
  const place = config.towns[town];
  if (!place) {
    return result(feed, town, now, started, { ok: false, status: null, json: null, error: "no coordinates for this town in the settings" }, {}, null);
  }
  const key = (process.env.OPEN_METEO_API_KEY ?? "").trim();
  const address = openMeteoUrl(place, key ? OPEN_METEO_PAID_HOST : OPEN_METEO_HOST);
  const reply = await getJson(key ? `${address}&apikey=${encodeURIComponent(key)}` : address, true, key ? [key, encodeURIComponent(key)] : []);
  if (!reply.ok) return result(feed, town, now, started, reply, {}, null);
  const series = parseOpenMeteo(reply.json, town, now, config);
  return result(feed, town, now, started, reply, { series }, series.length === 0 ? "the reply had no forecast hours Scout could read" : null);
}

/** Environment Canada's public forecast in words, hourly conditions and warnings for one town. */
export async function pullCityPage(town: TownId, now: number): Promise<PullResult> {
  const started = performance.now();
  const feed = "eccc-citypage";
  const reply = await getJson(`${ECCC_COLLECTIONS}/citypageweather-realtime/items/${CITY_PAGE_ID[town]}?f=json&lang=en`, false);
  if (!reply.ok) return result(feed, town, now, started, reply, {}, null);
  const { official, alerts } = parseCityPage(reply.json, town, now);
  return result(feed, town, now, started, reply, { official, alerts }, official == null ? "the reply had no forecast Scout could read" : null);
}

/**
 * Environment Canada alerts for the area around both towns. Pass the config
 * so each alert can be matched to a town by its outline on the map: without
 * it, an alert whose area name mentions neither town is given to both.
 */
export async function pullAlerts(now: number, config?: Config): Promise<PullResult> {
  const started = performance.now();
  const feed = "eccc-alerts";
  const reply = await getJson(`${ECCC_COLLECTIONS}/weather-alerts/items?f=json&bbox=${ALERTS_BBOX}`, false);
  if (!reply.ok) return result(feed, "all", now, started, reply, {}, null);
  const body = reply.json as { features?: unknown } | null;
  const isList = typeof body === "object" && body !== null && Array.isArray(body.features);
  const alerts = parseAlerts(reply.json, now, config?.towns);
  return result(feed, "all", now, started, reply, { alerts }, isList ? null : "the reply was not a list of alerts");
}

/** The latest reading from the nearest weather station that has one. */
export async function pullObservation(now: number): Promise<PullResult> {
  const started = performance.now();
  const feed = "eccc-swob";
  let last: Reply = { ok: false, status: null, json: null, error: "no weather station is set up" };
  for (const id of STATION_IDS) {
    last = await getJson(`${ECCC_COLLECTIONS}/swob-realtime/items?f=json&limit=1&sortby=-date_tm-value&msc_id-value=${id}`, false);
    if (!last.ok) continue;
    const observation = parseObservation(last.json);
    if (observation) return result(feed, "all", now, started, last, { observation }, null);
  }
  return result(feed, "all", now, started, last, {}, "no weather station gave a reading");
}
