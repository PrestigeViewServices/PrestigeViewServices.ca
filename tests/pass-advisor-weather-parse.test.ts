import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEFAULT_CONFIG, cloneConfig } from "../lib/pass-advisor/defaults";
import { HOUR, MINUTE } from "../lib/pass-advisor/time";
import type { HourPoint, OfficialForecast, SourceSeries, TownId } from "../lib/pass-advisor/types";
import {
  alertKind,
  applyOfficialConditions,
  liquidToSnowRatio,
  openMeteoUrl,
  parseAlerts,
  parseCityPage,
  parseObservation,
  parseOpenMeteo,
  pullDueMinutes,
  stitchSeries,
} from "../lib/pass-advisor/weather-parse";
import { buildOutlook } from "../lib/pass-advisor/weather-shared";
import { buildPlan } from "../lib/pass-advisor/engine";

/**
 * The weather parsers, with no network.
 *
 * Fixtures under tests/fixtures/pass-advisor-weather are real replies saved on
 * 2026-12-11 and trimmed to keep them small (weather only, nothing personal):
 *  - open-meteo-petawawa.json: Open-Meteo, three models, 30 of the 84 hours.
 *  - eccc-citypage-petawawa.json: Environment Canada city page, 5 of 12 periods, 8 of 24 hours.
 *  - eccc-citypage-warning.json: the city page of a town in another province that was under a winter storm warning.
 *  - eccc-alerts-elsewhere.json: five real alerts from other provinces (alert text removed).
 *  - eccc-alerts-none.json: the real, empty reply for the box around our towns.
 *  - eccc-swob-automatic.json and eccc-swob-staffed.json: the newest record from each of the two nearby stations.
 * eccc-alerts-handwritten.json is made up, in the real field naming, because no alert was in force here that day.
 */

const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`./fixtures/pass-advisor-weather/${name}`, import.meta.url), "utf8"));
const at = (iso: string) => Date.parse(iso);
const cfg = DEFAULT_CONFIG;
const FETCHED = at("2026-12-11T01:05:00Z");

// ---------------------------------------------------------------------------
// Open-Meteo
// ---------------------------------------------------------------------------

test("the Open-Meteo request asks for all three models, a day of history and 60 hours ahead, in UTC seconds", () => {
  const url = openMeteoUrl({ lat: 45.8968, lon: -77.2829 });
  assert.ok(url.startsWith("https://api.open-meteo.com/v1/forecast?latitude=45.8968&longitude=-77.2829&"));
  assert.ok(url.includes("models=gem_seamless,ecmwf_ifs025,gfs_seamless"));
  assert.ok(url.includes("past_hours=24") && url.includes("forecast_hours=60"));
  assert.ok(url.includes("timeformat=unixtime") && url.includes("timezone=UTC"));
  assert.ok(url.includes("snowfall_water_equivalent") && url.includes("wind_gusts_10m"));
});

test("the Open-Meteo address never carries a key, on either host", () => {
  assert.ok(!/apikey/i.test(openMeteoUrl({ lat: 1, lon: 2 })));
  const paid = openMeteoUrl({ lat: 1, lon: 2 }, "customer-api.open-meteo.com");
  assert.ok(paid.startsWith("https://customer-api.open-meteo.com/v1/forecast?"));
  assert.ok(!/apikey/i.test(paid));
});

test("a real Open-Meteo reply becomes three series: Environment Canada first, then ECMWF, then GFS", () => {
  const series = parseOpenMeteo(fixture("open-meteo-petawawa.json"), "petawawa", FETCHED, cfg);
  assert.deepEqual(series.map((s) => s.source), ["eccc-hrdps", "ecmwf", "gfs"]);
  assert.deepEqual(series.map((s) => s.label), ["Environment Canada HRDPS model (via Open-Meteo)", "ECMWF (European model)", "GFS (US model)"]);
});

test("only the Environment Canada series is marked primary", () => {
  const series = parseOpenMeteo(fixture("open-meteo-petawawa.json"), "petawawa", FETCHED, cfg);
  assert.deepEqual(series.map((s) => s.primary), [true, false, false]);
});

test("each series carries the town, the pull time and no model run time", () => {
  for (const s of parseOpenMeteo(fixture("open-meteo-petawawa.json"), "pembroke", FETCHED, cfg)) {
    assert.equal(s.town, "pembroke");
    assert.equal(s.fetchedAt, FETCHED);
    assert.equal(s.modelRunAt, null);
  }
});

test("the hours of a real reply come out in time order, one hour apart, with no repeats", () => {
  for (const s of parseOpenMeteo(fixture("open-meteo-petawawa.json"), "petawawa", FETCHED, cfg)) {
    assert.equal(s.hours.length, 30);
    assert.equal(s.hours[0].t, at("2026-12-10T20:00:00Z"));
    for (let i = 1; i < s.hours.length; i++) assert.equal(s.hours[i].t - s.hours[i - 1].t, HOUR);
  }
});

test("the real reply states the units the parser relies on", () => {
  const units = (fixture("open-meteo-petawawa.json") as { hourly_units: Record<string, string> }).hourly_units;
  assert.equal(units.time, "unixtime");
  for (const model of ["gem_seamless", "ecmwf_ifs025", "gfs_seamless"]) {
    assert.equal(units[`snowfall_${model}`], "cm");
    assert.equal(units[`snowfall_water_equivalent_${model}`], "mm");
    assert.equal(units[`precipitation_${model}`], "mm");
    assert.equal(units[`rain_${model}`], "mm");
    assert.equal(units[`showers_${model}`], "mm");
    assert.equal(units[`wind_speed_10m_${model}`], "km/h");
    assert.equal(units[`wind_gusts_10m_${model}`], "km/h");
    assert.equal(units[`temperature_2m_${model}`], "°C");
  }
});

test("a real hour of wet snow just above freezing is worked out from its water at the warm ratio", () => {
  const gem = parseOpenMeteo(fixture("open-meteo-petawawa.json"), "petawawa", FETCHED, cfg)[0];
  const h = gem.hours.find((x) => x.t === at("2026-12-11T21:00:00Z"));
  // 0.1 mm of snow water at +1.4 C, ratio 7: 0.07 cm.
  assert.deepEqual(h, { t: at("2026-12-11T21:00:00Z"), tempC: 1.4, snowCm: 0.07, rainMm: 0, freezingRainMm: 0, icePelletsMm: 0, precipMm: 0.1, windKph: 13, gustKph: 26.3 });
});

test("a real hour of drizzle just below freezing is counted as freezing rain", () => {
  const gem = parseOpenMeteo(fixture("open-meteo-petawawa.json"), "petawawa", FETCHED, cfg)[0];
  const h = gem.hours.find((x) => x.t === at("2026-12-11T12:00:00Z"));
  assert.equal(h?.tempC, -0.7);
  assert.equal(h?.freezingRainMm, 0.1);
  assert.equal(h?.rainMm, 0);
});

test("a real hour of drizzle above freezing stays plain rain", () => {
  const ecmwf = parseOpenMeteo(fixture("open-meteo-petawawa.json"), "petawawa", FETCHED, cfg)[1];
  const h = ecmwf.hours.find((x) => x.t === at("2026-12-10T22:00:00Z"));
  assert.equal(h?.tempC, 1.8);
  assert.equal(h?.rainMm, 0.07);
  assert.equal(h?.freezingRainMm, 0);
});

/** A made-up one-model reply. Each entry is one hour of the Environment Canada model. */
type FakeHour = {
  time?: unknown; temp?: number | null; precip?: number | null; rain?: number | null; showers?: number | null;
  snowfall?: number | null; water?: number | null; code?: number | null; wind?: number | null; gust?: number | null;
};
const T0 = at("2027-01-12T06:00:00Z");
function fakeReply(hours: FakeHour[], model = "gem_seamless"): unknown {
  const col = (pick: (h: FakeHour) => unknown) => hours.map((h) => pick(h) ?? null);
  return {
    hourly: {
      time: hours.map((h, i) => (h.time !== undefined ? h.time : (T0 + i * HOUR) / 1000)),
      [`temperature_2m_${model}`]: col((h) => h.temp),
      [`precipitation_${model}`]: col((h) => h.precip),
      [`rain_${model}`]: col((h) => h.rain),
      [`showers_${model}`]: col((h) => h.showers),
      [`snowfall_${model}`]: col((h) => h.snowfall),
      [`snowfall_water_equivalent_${model}`]: col((h) => h.water),
      [`weather_code_${model}`]: col((h) => h.code),
      [`wind_speed_10m_${model}`]: col((h) => h.wind),
      [`wind_gusts_10m_${model}`]: col((h) => h.gust),
    },
  };
}
const oneHour = (h: FakeHour, config = cfg): HourPoint => parseOpenMeteo(fakeReply([h]), "petawawa", T0, config)[0].hours[0];

test("the same 1 mm of water makes more snow at -12 C than at -1 C", () => {
  const mild = oneHour({ temp: -1, water: 1, precip: 1, rain: 0, snowfall: 0.7 });
  const cold = oneHour({ temp: -12, water: 1, precip: 1, rain: 0, snowfall: 0.7 });
  assert.equal(mild.snowCm, 0.7);
  assert.equal(cold.snowCm, 1.6);
});

test("each band of the liquid to snow table is used at its own temperatures", () => {
  assert.equal(oneHour({ temp: 2, water: 1 }).snowCm, 0.7);
  assert.equal(oneHour({ temp: -1.1, water: 1 }).snowCm, 1);
  assert.equal(oneHour({ temp: -4, water: 1 }).snowCm, 1);
  assert.equal(oneHour({ temp: -4.1, water: 1 }).snowCm, 1.3);
  assert.equal(oneHour({ temp: -10, water: 1 }).snowCm, 1.3);
  assert.equal(oneHour({ temp: -10.1, water: 1 }).snowCm, 1.6);
});

test("the snow ratio comes from the settings, not from the code", () => {
  const config = cloneConfig(cfg);
  config.rules.liquidToSnow = { bands: [{ atOrAboveC: -5, ratio: 8 }], coldestRatio: 20, rainFreezesAtOrBelowC: 0 };
  assert.equal(oneHour({ temp: -3, water: 2 }, config).snowCm, 1.6);
  assert.equal(oneHour({ temp: -8, water: 2 }, config).snowCm, 4);
});

test("the bands still work when the settings list them out of order", () => {
  const config = cloneConfig(cfg);
  config.rules.liquidToSnow.bands = [{ atOrAboveC: -10, ratio: 13 }, { atOrAboveC: -1, ratio: 7 }, { atOrAboveC: -4, ratio: 10 }];
  assert.equal(liquidToSnowRatio(0, config), 7);
  assert.equal(liquidToSnowRatio(-3, config), 10);
  assert.equal(liquidToSnowRatio(-20, config), 16);
});

test("snow depth is rounded to two decimals", () => {
  assert.equal(oneHour({ temp: -6, water: 0.33 }).snowCm, 0.43);
});

test("without a snow water figure, the water is precipitation less rain", () => {
  const h = oneHour({ temp: -5, precip: 2, rain: 0.5, snowfall: 1.05 });
  assert.equal(h.snowCm, 1.95);
});

test("showers are taken off the precipitation too before it is called snow", () => {
  const h = oneHour({ temp: 3, precip: 2, rain: 0.5, showers: 1.5, snowfall: 0 });
  assert.equal(h.snowCm, 0);
  assert.equal(h.rainMm, 2);
});

test("rain greater than the precipitation never makes negative snow", () => {
  assert.equal(oneHour({ temp: -5, precip: 0.4, rain: 0.5 }).snowCm, 0);
});

test("with no water figure at all, Open-Meteo's own snowfall is used as it is", () => {
  assert.equal(oneHour({ temp: -12, snowfall: 0.9 }).snowCm, 0.9);
});

test("with no temperature, Open-Meteo's own snowfall is used as it is", () => {
  assert.equal(oneHour({ temp: null, water: 1, snowfall: 0.7, precip: 1, rain: 0 }).snowCm, 0.7);
});

test("with water but no temperature and no snowfall figure, the lowest ratio in the table is used", () => {
  assert.equal(oneHour({ temp: null, water: 1 }).snowCm, 0.7);
});

test("rain at or below freezing is counted as freezing rain", () => {
  const h = oneHour({ temp: 0, precip: 1.2, rain: 1.2, water: 0 });
  assert.equal(h.freezingRainMm, 1.2);
  assert.equal(h.rainMm, 0);
});

test("rain just above freezing stays plain rain", () => {
  const h = oneHour({ temp: 0.1, precip: 1.2, rain: 1.2, water: 0, code: 61 });
  assert.equal(h.rainMm, 1.2);
  assert.equal(h.freezingRainMm, 0);
});

test("the temperature at which rain freezes comes from the settings", () => {
  const config = cloneConfig(cfg);
  config.rules.liquidToSnow.rainFreezesAtOrBelowC = -1;
  assert.equal(oneHour({ temp: -0.5, rain: 1, precip: 1, water: 0 }, config).rainMm, 1);
  assert.equal(oneHour({ temp: -1, rain: 1, precip: 1, water: 0 }, config).freezingRainMm, 1);
});

test("a trace of drizzle below the hourly minimum is not freezing rain, and is not moved to plain rain either", () => {
  const h = oneHour({ temp: -2, precip: 0.05, rain: 0.05, water: 0 });
  assert.equal(h.freezingRainMm, 0);
  assert.equal(h.rainMm, 0);
  assert.equal(h.precipMm, 0.05);
});

test("an hour with the hourly minimum or more counts as freezing rain", () => {
  assert.equal(cfg.rules.ice.minHourlyMm, 0.1);
  assert.equal(oneHour({ temp: -2, precip: 0.1, rain: 0.1, water: 0 }).freezingRainMm, 0.1);
  assert.equal(oneHour({ temp: -2, precip: 0.3, rain: 0.3, water: 0 }).freezingRainMm, 0.3);
  assert.equal(oneHour({ temp: -2, precip: 0.09, rain: 0.09, water: 0 }).freezingRainMm, 0);
});

test("the hourly minimum for freezing rain comes from the settings", () => {
  const strict = cloneConfig(cfg);
  strict.rules.ice.minHourlyMm = 0.5;
  assert.equal(oneHour({ temp: -2, precip: 0.3, rain: 0.3, water: 0 }, strict).freezingRainMm, 0);
  assert.equal(oneHour({ temp: -2, precip: 0.5, rain: 0.5, water: 0 }, strict).freezingRainMm, 0.5);
  const everyTrace = cloneConfig(cfg);
  everyTrace.rules.ice.minHourlyMm = 0;
  assert.equal(oneHour({ temp: -2, precip: 0.03, rain: 0.03, water: 0 }, everyTrace).freezingRainMm, 0.03);
});

test("a trace under a freezing drizzle weather code is left out the same way", () => {
  const h = oneHour({ temp: 0.8, precip: 0.05, rain: 0.05, water: 0, code: 56 });
  assert.equal(h.freezingRainMm, 0);
  assert.equal(h.rainMm, 0);
});

test("a trace of drizzle above freezing is still plain rain", () => {
  const h = oneHour({ temp: 2, precip: 0.05, rain: 0.05, water: 0, code: 51 });
  assert.equal(h.rainMm, 0.05);
  assert.equal(h.freezingRainMm, 0);
});

test("the snow in an hour with a trace of freezing drizzle is still counted", () => {
  const h = oneHour({ temp: -4, precip: 1.05, rain: 0.05, water: 1 });
  assert.ok(h.snowCm > 0);
  assert.equal(h.freezingRainMm, 0);
  assert.equal(h.rainMm, 0);
});

/** The outlook and the plan for Petawawa from a made-up night: every hour cold, with this much drizzle. Salt customers are on the list. */
function drizzleNight(mmEachHour: number, hours: number) {
  const config = cloneConfig(cfg);
  const now = T0 - HOUR;
  const series = parseOpenMeteo(fakeReply(Array.from({ length: hours }, () => ({ temp: -2, precip: mmEachHour, rain: mmEachHour, water: 0, wind: 5, gust: 10 }))), "petawawa", now, config);
  const outlook = buildOutlook({ now, town: "petawawa", config, series, alerts: [], measurements: [] });
  const quiet = buildOutlook({ now, town: "pembroke", config, series: [], alerts: [], measurements: [] });
  const plan = buildPlan({ now, config, outlooks: { petawawa: outlook, pembroke: quiet }, down: [], donePassIds: [], onCall: [], saltCustomers: { petawawa: 10, pembroke: 0 } });
  return { outlook, salt: plan.towns.petawawa.salt };
}

test("a whole night of drizzle below the hourly minimum never adds up to an ice call", () => {
  // 0.03 to 0.07 mm an hour for 12 hours is 0.36 to 0.84 mm in all, well over the 0.2 mm salt threshold if it were counted.
  for (const mm of [0.03, 0.05, 0.07]) {
    const night = drizzleNight(mm, 12);
    assert.equal(night.outlook.standaloneIce, null, `${mm} mm an hour`);
    assert.equal(night.outlook.windows[0].freezingRainMm, 0, `${mm} mm an hour`);
    assert.equal(night.outlook.events.length, 0, `${mm} mm an hour`);
    assert.equal(night.salt.recommended, false, `${mm} mm an hour`);
  }
});

test("hours at the hourly minimum do add up to an ice call", () => {
  const night = drizzleNight(0.1, 4);
  assert.equal(night.outlook.standaloneIce?.freezingRainMm, 0.4);
  assert.equal(night.salt.recommended, true);
  assert.ok(night.salt.causes.includes("freezing_rain"));
});

test("with the hourly minimum set to 0 the same drizzle is counted again", () => {
  const config = cloneConfig(cfg);
  config.rules.ice.minHourlyMm = 0;
  const now = T0 - HOUR;
  const series = parseOpenMeteo(fakeReply(Array.from({ length: 12 }, () => ({ temp: -2, precip: 0.05, rain: 0.05, water: 0 }))), "petawawa", now, config);
  const outlook = buildOutlook({ now, town: "petawawa", config, series, alerts: [], measurements: [] });
  assert.equal(outlook.standaloneIce?.freezingRainMm, 0.6);
});

test("a freezing drizzle or freezing rain weather code makes the liquid freezing rain even above 0 C", () => {
  for (const code of [56, 57, 66, 67]) {
    const h = oneHour({ temp: 0.8, precip: 1, rain: 1, water: 0, code });
    assert.equal(h.freezingRainMm, 1, `code ${code}`);
    assert.equal(h.rainMm, 0, `code ${code}`);
  }
});

test("with a freezing code, the snow in a mixed hour stays snow and only the liquid is freezing rain", () => {
  const h = oneHour({ temp: -2, precip: 3, rain: 1, water: 2, code: 67 });
  assert.equal(h.snowCm, 2);
  assert.equal(h.freezingRainMm, 1);
});

test("with a freezing code and no rain figure, the precipitation that is not snow water is freezing rain", () => {
  const h = oneHour({ temp: 0.5, precip: 1.5, water: 0.5, code: 66 });
  assert.equal(h.freezingRainMm, 1);
});

test("Open-Meteo never gives ice pellets", () => {
  assert.equal(oneHour({ temp: -1, precip: 2, rain: 2, water: 0, code: 66 }).icePelletsMm, 0);
});

test("wind and gusts are passed through in km/h and precipitation as total liquid", () => {
  const h = oneHour({ temp: -3, precip: 1.26, rain: 0, water: 1.26, wind: 22.4, gust: 48.6 });
  assert.equal(h.windKph, 22.4);
  assert.equal(h.gustKph, 48.6);
  assert.equal(h.precipMm, 1.26);
});

test("a value the model did not give comes back null, not zero", () => {
  const h = oneHour({ temp: -3, water: 1 });
  assert.equal(h.precipMm, null);
  assert.equal(h.windKph, null);
  assert.equal(h.gustKph, null);
});

test("an hour whose time cannot be read is dropped", () => {
  const series = parseOpenMeteo(fakeReply([{ temp: -1 }, { time: "not a time", temp: -2 }, { time: null, temp: -3 }, { temp: -4 }]), "petawawa", T0, cfg);
  assert.deepEqual(series[0].hours.map((h) => h.tempC), [-1, -4]);
});

test("hours that arrive out of order are sorted, and a repeated hour is kept once", () => {
  const s = (ms: number) => ms / 1000;
  const reply = fakeReply([{ time: s(T0 + 2 * HOUR), temp: -3 }, { time: s(T0), temp: -1 }, { time: s(T0 + HOUR), temp: -2 }, { time: s(T0), temp: -9 }]);
  const hours = parseOpenMeteo(reply, "petawawa", T0, cfg)[0].hours;
  assert.deepEqual(hours.map((h) => h.t), [T0, T0 + HOUR, T0 + 2 * HOUR]);
});

test("times written as ISO text with no zone are read as UTC", () => {
  const hours = parseOpenMeteo(fakeReply([{ time: "2027-01-12T06:00", temp: -1 }]), "petawawa", T0, cfg)[0].hours;
  assert.equal(hours[0].t, T0);
});

test("hours past the end of a model run, where every value is null, are left out", () => {
  const hours = parseOpenMeteo(fakeReply([{ temp: -1, precip: 0 }, {}, {}]), "petawawa", T0, cfg)[0].hours;
  assert.equal(hours.length, 1);
});

test("a model with no data at all is left out, so a missing second opinion can be told from a dry one", () => {
  const reply = fakeReply([{ temp: -1, precip: 0 }]) as { hourly: Record<string, unknown> };
  reply.hourly.temperature_2m_ecmwf_ifs025 = [null];
  reply.hourly.temperature_2m_gfs_seamless = [-2];
  assert.deepEqual(parseOpenMeteo(reply, "petawawa", T0, cfg).map((s) => s.source), ["eccc-hrdps", "gfs"]);
});

test("junk in place of an Open-Meteo reply gives no series and does not throw", () => {
  for (const junk of [null, undefined, {}, "a string", 42, [], { hourly: null }, { hourly: "x" }, { hourly: { time: "x" } }, { hourly: { time: [1, 2], temperature_2m_gem_seamless: "x" } }]) {
    assert.deepEqual(parseOpenMeteo(junk, "petawawa", T0, cfg), []);
  }
});

test("wrong types inside the columns are treated as missing values", () => {
  const reply = { hourly: { time: [T0 / 1000], temperature_2m_gem_seamless: [{ a: 1 }], precipitation_gem_seamless: ["2.5"], rain_gem_seamless: [true], snowfall_water_equivalent_gem_seamless: [[]] } };
  const h = parseOpenMeteo(reply, "petawawa", T0, cfg)[0].hours[0];
  assert.equal(h.tempC, null);
  assert.equal(h.precipMm, 2.5);
  assert.equal(h.snowCm, 0);
});

// ---------------------------------------------------------------------------
// Environment Canada city page
// ---------------------------------------------------------------------------

const PAGE_NOW = at("2026-12-11T01:05:00Z");

test("a real city page gives the first four forecast periods by name", () => {
  const { official } = parseCityPage(fixture("eccc-citypage-petawawa.json"), "petawawa", PAGE_NOW);
  assert.deepEqual(official?.periods.map((p) => p.name), ["Tonight", "Friday", "Friday night", "Saturday"]);
});

test("each period carries the forecaster's sentence in English", () => {
  const { official } = parseCityPage(fixture("eccc-citypage-petawawa.json"), "petawawa", PAGE_NOW);
  assert.ok(official?.periods[0].text.startsWith("Cloudy. 30 percent chance of flurries late this evening and overnight."));
  assert.equal(official?.periods[3].text, "Sunny. High plus 1.");
});

test("a real city page gives hourly conditions with their time and temperature", () => {
  const { official } = parseCityPage(fixture("eccc-citypage-petawawa.json"), "petawawa", PAGE_NOW);
  assert.equal(official?.hourly.length, 8);
  assert.deepEqual(official?.hourly[0], { t: at("2026-12-11T01:00:00Z"), condition: "Cloudy", tempC: 3 });
  assert.deepEqual(official?.hourly[1], { t: at("2026-12-11T02:00:00Z"), condition: "Chance of flurries", tempC: 2 });
});

test("the forecast issue time is read from the forecast group", () => {
  const { official } = parseCityPage(fixture("eccc-citypage-petawawa.json"), "pembroke", PAGE_NOW);
  assert.equal(official?.issuedAt, at("2026-12-10T20:30:00Z"));
  assert.equal(official?.town, "pembroke");
});

test("a real city page with no warnings gives no alerts", () => {
  assert.deepEqual(parseCityPage(fixture("eccc-citypage-petawawa.json"), "petawawa", PAGE_NOW).alerts, []);
});

test("a real warning on a city page becomes an alert with its kind, level, words and expiry", () => {
  const { alerts } = parseCityPage(fixture("eccc-citypage-warning.json"), "petawawa", PAGE_NOW);
  assert.deepEqual(alerts, [{
    town: "petawawa", kind: "winter_storm", severity: "warning, orange", headline: "ORANGE WARNING - WINTER STORM",
    onsetAt: null, expiresAt: at("2026-12-11T11:22:01Z"),
  }]);
});

test("a city page warning whose expiry has passed is left out", () => {
  const { alerts } = parseCityPage(fixture("eccc-citypage-warning.json"), "petawawa", at("2026-12-11T11:22:01Z"));
  assert.deepEqual(alerts, []);
});

test("a real hourly condition in words is passed through as written", () => {
  const { official } = parseCityPage(fixture("eccc-citypage-warning.json"), "petawawa", PAGE_NOW);
  assert.deepEqual(official?.hourly.map((h) => h.condition), ["Cloudy", "Cloudy", "Snow at times heavy", "Snow at times heavy", "Snow at times heavy"]);
});

/** A made-up city page in the real shape, with plain strings where the real one has { en, fr }. */
const plainPage = {
  type: "Feature",
  properties: {
    lastUpdated: "2027-01-12T20:05:00Z",
    forecastGroup: {
      forecasts: [
        { period: { textForecastName: "Tonight" }, textSummary: "Snow. Amount 10 cm." },
        { period: "Wednesday", textSummary: { en: "Flurries.", fr: "Averses de neige." } },
      ],
    },
    hourlyForecastGroup: {
      hourlyForecasts: [
        { timestamp: "2027-01-12T23:00:00Z", condition: "Freezing rain", temperature: { value: -1 } },
        { timestamp: "2027-01-12T22:00:00Z", condition: { en: "Snow", fr: "Neige" }, temperature: { value: { en: -3, fr: -3 } } },
        { timestamp: "rubbish", condition: "Snow", temperature: -2 },
        { timestamp: "2027-01-12T22:00:00Z", condition: "Light snow", temperature: "-4" },
      ],
    },
    warnings: [
      { type: "warning", description: "SNOWFALL WARNING IN EFFECT", expiryTime: "2027-01-13T12:00:00Z" },
      { type: { en: "ended", fr: "terminé" }, description: { en: "FREEZING RAIN WARNING ENDED" }, expiryTime: { en: "2027-01-13T12:00:00Z" } },
    ],
  },
};
const PLAIN_NOW = at("2027-01-12T21:00:00Z");

test("plain strings are accepted wherever the real page gives an English and French pair", () => {
  const { official } = parseCityPage(plainPage, "petawawa", PLAIN_NOW);
  assert.deepEqual(official?.periods, [{ name: "Tonight", text: "Snow. Amount 10 cm." }, { name: "Wednesday", text: "Flurries." }]);
});

test("hourly conditions are sorted, an unreadable time is dropped and a repeated hour is kept once", () => {
  const { official } = parseCityPage(plainPage, "petawawa", PLAIN_NOW);
  assert.deepEqual(official?.hourly, [
    { t: at("2027-01-12T22:00:00Z"), condition: "Light snow", tempC: -4 },
    { t: at("2027-01-12T23:00:00Z"), condition: "Freezing rain", tempC: -1 },
  ]);
});

test("with no forecast timestamp, the page's last update time is the issue time", () => {
  assert.equal(parseCityPage(plainPage, "petawawa", PLAIN_NOW).official?.issuedAt, at("2027-01-12T20:05:00Z"));
});

test("a warning marked ended is left out, and one with no colour still gets its type", () => {
  const { alerts } = parseCityPage(plainPage, "petawawa", PLAIN_NOW);
  assert.deepEqual(alerts, [{ town: "petawawa", kind: "snowfall", severity: "warning", headline: "SNOWFALL WARNING IN EFFECT", onsetAt: null, expiresAt: at("2027-01-13T12:00:00Z") }]);
});

test("junk in place of a city page gives nothing and does not throw", () => {
  for (const junk of [null, undefined, {}, "a string", 7, [], { properties: null }, { properties: "x" }, { properties: { forecastGroup: 5, hourlyForecastGroup: [], warnings: "none" } }]) {
    assert.deepEqual(parseCityPage(junk, "petawawa", PLAIN_NOW), { official: null, alerts: [] });
  }
});

test("wrong types inside a city page are skipped without throwing", () => {
  const page = { properties: { forecastGroup: { forecasts: [null, 3, "x", { period: 5 }, { textSummary: ["a"] }] }, hourlyForecastGroup: { hourlyForecasts: [null, "x", { timestamp: {} }] }, warnings: [null, 4, {}, { type: [] }] } };
  assert.deepEqual(parseCityPage(page, "petawawa", PLAIN_NOW), { official: { town: "petawawa", issuedAt: null, periods: [{ name: "5", text: "" }], hourly: [] }, alerts: [] });
});

// ---------------------------------------------------------------------------
// Environment Canada alerts feed
// ---------------------------------------------------------------------------

const REAL_NOW = at("2026-12-11T01:05:00Z");
const HAND_NOW = at("2027-01-12T20:00:00Z");
const key = (a: { town: TownId; kind: string }) => `${a.town}:${a.kind}`;

test("a real snowfall warning is read by its real field names", () => {
  const alerts = parseAlerts(fixture("eccc-alerts-elsewhere.json"), REAL_NOW);
  const snow = alerts.find((a) => a.kind === "snowfall");
  assert.deepEqual(snow, {
    town: "petawawa", kind: "snowfall", severity: "warning, yellow", headline: "Snowfall warning",
    onsetAt: at("2026-12-11T00:00:00.000Z"), expiresAt: at("2026-12-13T00:00:00.000Z"),
  });
});

test("a real alert with the status ended is left out even though its message has not expired", () => {
  const alerts = parseAlerts(fixture("eccc-alerts-elsewhere.json"), REAL_NOW, undefined);
  // Five real alerts, one of them ended: four are left, each given to both towns.
  assert.equal(alerts.length, 8);
  assert.deepEqual(alerts.filter((a) => a.town === "petawawa").map((a) => a.headline), ["Winter storm warning", "Winter storm watch", "Special weather statement", "Snowfall warning"]);
});

test("a real alert with the status changed_from is still in force", () => {
  const storm = parseAlerts(fixture("eccc-alerts-elsewhere.json"), REAL_NOW).find((a) => a.headline === "Winter storm warning");
  assert.equal(storm?.severity, "warning, orange");
  assert.equal(storm?.kind, "winter_storm");
});

test("an alert runs to the end of the event, not to the earlier time its message lapses", () => {
  const storm = parseAlerts(fixture("eccc-alerts-elsewhere.json"), REAL_NOW).find((a) => a.headline === "Winter storm warning");
  // The real message lapses at 11:22 on Dec 11, before the storm even starts at 19:00.
  assert.equal(storm?.onsetAt, at("2026-12-11T19:00:00.000Z"));
  assert.equal(storm?.expiresAt, at("2026-12-12T23:00:00.000Z"));
});

test("a statement has no colour, so its severity is the type alone", () => {
  const statement = parseAlerts(fixture("eccc-alerts-elsewhere.json"), REAL_NOW).find((a) => a.headline === "Special weather statement");
  assert.equal(statement?.severity, "statement");
  assert.equal(statement?.kind, "other");
});

test("the real, empty reply for the box around the towns gives no alerts", () => {
  assert.deepEqual(parseAlerts(fixture("eccc-alerts-none.json"), REAL_NOW), []);
});

test("an alert whose area names both towns goes to both", () => {
  const alerts = parseAlerts(fixture("eccc-alerts-handwritten.json"), HAND_NOW, cfg.towns);
  assert.deepEqual(alerts.filter((a) => a.kind === "snowfall").map((a) => a.town), ["petawawa", "pembroke"]);
});

test("an alert whose area names only one town goes to that town, even when its outline covers both", () => {
  const alerts = parseAlerts(fixture("eccc-alerts-handwritten.json"), HAND_NOW, cfg.towns);
  assert.deepEqual(alerts.filter((a) => a.kind === "freezing_rain").map((a) => a.town), ["pembroke"]);
});

test("an alert whose area names neither town goes to the town inside its outline", () => {
  const alerts = parseAlerts(fixture("eccc-alerts-handwritten.json"), HAND_NOW, cfg.towns);
  assert.deepEqual(alerts.filter((a) => a.kind === "blowing_snow").map((a) => a.town), ["petawawa"]);
});

test("an alert for a neighbouring area, with neither town inside its outline, is dropped", () => {
  const alerts = parseAlerts(fixture("eccc-alerts-handwritten.json"), HAND_NOW, cfg.towns);
  assert.deepEqual(alerts.map(key), ["petawawa:snowfall", "pembroke:snowfall", "pembroke:freezing_rain", "petawawa:blowing_snow"]);
});

test("without town coordinates, an alert whose area names neither town goes to both", () => {
  const alerts = parseAlerts(fixture("eccc-alerts-handwritten.json"), HAND_NOW);
  assert.deepEqual(alerts.filter((a) => a.kind === "snow_squall").map((a) => a.town), ["petawawa", "pembroke"]);
});

test("an alert whose message has expired is left out", () => {
  const alerts = parseAlerts(fixture("eccc-alerts-handwritten.json"), HAND_NOW);
  assert.ok(!alerts.some((a) => a.headline === "Special weather statement"));
  assert.ok(!alerts.some((a) => a.kind === "extreme_cold"));
});

test("the same alert listed twice is kept once per town", () => {
  const sample = fixture("eccc-alerts-handwritten.json") as { features: unknown[] };
  const doubled = { type: "FeatureCollection", features: [sample.features[0], sample.features[0]] };
  assert.deepEqual(parseAlerts(doubled, HAND_NOW).map(key), ["petawawa:snowfall", "pembroke:snowfall"]);
});

test("a hole in an alert's outline is outside the alert", () => {
  const outer = [[-78, 45], [-76, 45], [-76, 47], [-78, 47], [-78, 45]];
  const holeAroundPetawawa = [[-77.4, 45.85], [-77.2, 45.85], [-77.2, 45.95], [-77.4, 45.95], [-77.4, 45.85]];
  const feature = (geometry: unknown) => ({ type: "Feature", geometry, properties: { alert_name_en: "snowfall warning", alert_type: "warning", feature_name_en: "Somewhere" } });
  const withHole = parseAlerts({ features: [feature({ type: "Polygon", coordinates: [outer, holeAroundPetawawa] })] }, HAND_NOW, cfg.towns);
  assert.deepEqual(withHole.map((a) => a.town), ["pembroke"]);
  const multi = parseAlerts({ features: [feature({ type: "MultiPolygon", coordinates: [[holeAroundPetawawa]] })] }, HAND_NOW, cfg.towns);
  assert.deepEqual(multi.map((a) => a.town), ["petawawa"]);
});

test("junk in place of an alerts reply gives no alerts and does not throw", () => {
  for (const junk of [null, undefined, {}, "a string", 3, [], [null, 1, "x"], { features: null }, { features: "x" }, { features: [null, {}, { properties: 5 }, { properties: { alert_name_en: 9 } }] }]) {
    assert.deepEqual(parseAlerts(junk, HAND_NOW, cfg.towns), []);
  }
});

test("an alert with times that cannot be read keeps null times rather than being dropped", () => {
  const alerts = parseAlerts({ features: [{ properties: { alert_name_en: "blizzard warning", alert_type: "warning", feature_name_en: "Petawawa", validity_datetime: "soon", event_end_datetime: null, expiration_datetime: {} } }] }, HAND_NOW);
  assert.deepEqual(alerts, [{ town: "petawawa", kind: "blizzard", severity: "warning", headline: "Blizzard warning", onsetAt: null, expiresAt: null }]);
});

test("alert names are sorted into the kinds the plan understands", () => {
  const table: [string, string][] = [
    ["snowfall warning", "snowfall"],
    ["ORANGE WARNING - WINTER STORM", "winter_storm"],
    ["winter storm watch", "winter_storm"],
    ["freezing rain warning", "freezing_rain"],
    ["freezing drizzle advisory", "freezing_rain"],
    ["snow squall warning", "snow_squall"],
    ["Snowsquall watch", "snow_squall"],
    ["flash freeze warning", "flash_freeze"],
    ["blowing snow advisory", "blowing_snow"],
    ["blizzard warning", "blizzard"],
    ["extreme cold warning", "extreme_cold"],
    ["special weather statement", "other"],
    ["wind warning", "other"],
    ["fog advisory", "other"],
    ["", "other"],
  ];
  for (const [name, kind] of table) assert.equal(alertKind(name), kind, name);
});

test("an alert that is not text is kind other, without throwing", () => {
  assert.equal(alertKind(undefined as unknown as string), "other");
});

// ---------------------------------------------------------------------------
// Environment Canada station reading
// ---------------------------------------------------------------------------

test("a real record from the automatic station gives temperature, wind, gust and snow depth", () => {
  assert.deepEqual(parseObservation(fixture("eccc-swob-automatic.json")), {
    station: "PEMBROKE", at: at("2026-12-11T00:56:00.000Z"), tempC: 0, windKph: 2.5, gustKph: 3.4, snowDepthCm: 0,
  });
});

test("a real record from the staffed station gives what it has and null for the rest", () => {
  assert.deepEqual(parseObservation(fixture("eccc-swob-staffed.json")), {
    station: "Petawawa", at: at("2026-12-10T21:30:00.000Z"), tempC: 0.4, windKph: 7.6, gustKph: null, snowDepthCm: null,
  });
});

/** A made-up station record in the real flat naming. */
const record = (props: Record<string, unknown>, time = "2027-01-12T08:00:00.000Z") => ({
  type: "Feature", id: "made-up-record", properties: { "stn_nam-value": "MADE UP STATION", "date_tm-value": time, ...props },
});

test("a unit or quality companion is never mistaken for the reading itself", () => {
  const o = parseObservation(record({ "air_temp-uom": "°C", "air_temp-qa": 100, "snw_dpth-qa": 100, "avg_wnd_spd_10m_pst10mts-data_flag-value": 1, snw_dpth: 12 }));
  assert.deepEqual(o, { station: "MADE UP STATION", at: at("2027-01-12T08:00:00Z"), tempC: null, windKph: null, gustKph: null, snowDepthCm: 12 });
});

test("a reading with a failed quality score is skipped", () => {
  const o = parseObservation(record({ air_temp: -40, "air_temp-qa": 0, snw_dpth: 9, "snw_dpth-qa": -10, avg_wnd_spd_10m_pst10mts: 14, "avg_wnd_spd_10m_pst10mts-qa": 100 }));
  assert.equal(o?.tempC, null);
  assert.equal(o?.snowDepthCm, null);
  assert.equal(o?.windKph, 14);
});

test("a reading marked missing comes back null", () => {
  const o = parseObservation(record({ air_temp: "MSNG", snw_dpth: "3" }));
  assert.equal(o?.tempC, null);
  assert.equal(o?.snowDepthCm, 3);
});

test("the plain air temperature is used, not the hour's high, low or average", () => {
  const o = parseObservation(record({ max_air_temp_pst1hr: 2, min_air_temp_pst1hr: -9, avg_air_temp_pst1hr: -5, air_temp_1: -6.5, air_temp: -6 }));
  assert.equal(o?.tempC, -6);
});

test("the ten minute wind at 10 metres is preferred, and the wind at the rain gauge is never used", () => {
  const o = parseObservation(record({ avg_wnd_spd_pcpn_gag_pst10mts: 99, avg_wnd_spd_10m_pst1hr: 20, avg_wnd_spd_10m_pst2mts: 25, avg_wnd_spd_10m_pst10mts: 22 }));
  assert.equal(o?.windKph, 22);
});

test("a station's own gust figure wins over the highest wind of the last ten minutes", () => {
  const o = parseObservation(record({ max_wnd_spd_10m_pst10mts: 41, max_wnd_gst_spd_10m_pst10mts: 47, wnd_gst_char: 2 }));
  assert.equal(o?.gustKph, 47);
});

test("wind given in metres per second is converted to km/h", () => {
  const o = parseObservation(record({ avg_wnd_spd_10m_pst10mts: 5, "avg_wnd_spd_10m_pst10mts-uom": "m/s" }));
  assert.equal(o?.windKph, 18);
});

test("a snow depth a little below zero on bare ground is read as zero", () => {
  assert.equal(parseObservation(record({ snw_dpth: -1 }))?.snowDepthCm, 0);
});

test("the newest of several station records is the one used", () => {
  const list = { type: "FeatureCollection", features: [record({ air_temp: -3 }, "2027-01-12T07:00:00.000Z"), record({ air_temp: -5 }, "2027-01-12T09:00:00.000Z"), record({ air_temp: -4 }, "2027-01-12T08:00:00.000Z")] };
  assert.equal(parseObservation(list)?.tempC, -5);
});

test("a station record with no readable time, or no readings at all, gives nothing", () => {
  assert.equal(parseObservation(record({ air_temp: -3 }, "whenever")), null);
  assert.equal(parseObservation(record({ rel_hum: 90 })), null);
});

test("junk in place of a station reply gives nothing and does not throw", () => {
  for (const junk of [null, undefined, {}, "a string", 5, [], [null, 2], { features: null }, { features: [] }, { features: ["x", { properties: [] }] }]) {
    assert.equal(parseObservation(junk), null);
  }
});

// ---------------------------------------------------------------------------
// The forecaster's words applied to the model hours
// ---------------------------------------------------------------------------

const hour = (t: number, over: Partial<HourPoint> = {}): HourPoint => ({
  t, tempC: -1, snowCm: 0, rainMm: 0, freezingRainMm: 0, icePelletsMm: 0, precipMm: 0, windKph: 10, gustKph: 20, ...over,
});
const series = (hours: HourPoint[], over: Partial<SourceSeries> = {}): SourceSeries => ({
  source: "eccc-hrdps", label: "Made-up primary", primary: true, town: "petawawa", fetchedAt: T0, modelRunAt: null, hours, ...over,
});
const said = (conditions: [number, string][], town: TownId = "petawawa"): OfficialForecast => ({
  town, issuedAt: T0, periods: [], hourly: conditions.map(([t, condition]) => ({ t, condition, tempC: 1 })),
});

test("an hour the forecaster calls freezing rain has its rain moved into freezing rain", () => {
  const out = applyOfficialConditions(series([hour(T0, { tempC: 1, rainMm: 2.4 })]), said([[T0, "Freezing rain"]]));
  assert.equal(out.hours[0].freezingRainMm, 2.4);
  assert.equal(out.hours[0].rainMm, 0);
});

test("freezing drizzle counts as freezing rain too, whatever else the words say", () => {
  const out = applyOfficialConditions(series([hour(T0, { tempC: 1, rainMm: 0.3 })]), said([[T0, "Chance of freezing drizzle or flurries"]]));
  assert.equal(out.hours[0].freezingRainMm, 0.3);
});

test("an hour the forecaster calls ice pellets has its rain moved into ice pellets", () => {
  const out = applyOfficialConditions(series([hour(T0, { tempC: 1, rainMm: 1.5 })]), said([[T0, "Ice pellets"]]));
  assert.equal(out.hours[0].icePelletsMm, 1.5);
  assert.equal(out.hours[0].rainMm, 0);
});

test("rain counted as freezing only because it was cold becomes ice pellets when the forecaster says ice pellets", () => {
  const out = applyOfficialConditions(series([hour(T0, { tempC: -2, freezingRainMm: 1.2 })]), said([[T0, "Snow mixed with ice pellets"]]));
  assert.equal(out.hours[0].icePelletsMm, 1.2);
  assert.equal(out.hours[0].freezingRainMm, 0);
});

test("when the words name both freezing rain and ice pellets, freezing rain wins", () => {
  const out = applyOfficialConditions(series([hour(T0, { tempC: 1, rainMm: 1 })]), said([[T0, "Freezing rain or ice pellets"]]));
  assert.equal(out.hours[0].freezingRainMm, 1);
  assert.equal(out.hours[0].icePelletsMm, 0);
});

test("only the hours the forecaster named are changed, and snow is never touched", () => {
  const input = series([hour(T0, { tempC: 1, rainMm: 1, snowCm: 0.5 }), hour(T0 + HOUR, { tempC: 1, rainMm: 2 }), hour(T0 + 2 * HOUR, { tempC: 1, rainMm: 3 })]);
  const out = applyOfficialConditions(input, said([[T0, "Freezing rain"], [T0 + HOUR, "Rain"], [T0 + 3 * HOUR, "Freezing rain"]]));
  assert.deepEqual(out.hours.map((h) => [h.rainMm, h.freezingRainMm, h.snowCm]), [[0, 1, 0.5], [2, 0, 0], [3, 0, 0]]);
});

test("the second opinion series is never changed by the forecaster's words", () => {
  const input = series([hour(T0, { tempC: 1, rainMm: 2 })], { source: "ecmwf", primary: false });
  assert.deepEqual(applyOfficialConditions(input, said([[T0, "Freezing rain"]])), input);
});

test("the other town's forecast, or no forecast at all, changes nothing", () => {
  const input = series([hour(T0, { tempC: 1, rainMm: 2 })]);
  assert.deepEqual(applyOfficialConditions(input, said([[T0, "Freezing rain"]], "pembroke")), input);
  assert.deepEqual(applyOfficialConditions(input, null), input);
});

test("applying the forecaster's words returns a new series and leaves the input alone", () => {
  const input = series([hour(T0, { tempC: 1, rainMm: 2 })]);
  const out = applyOfficialConditions(input, said([[T0, "Freezing rain"]]));
  assert.notEqual(out, input);
  assert.notEqual(out.hours, input.hours);
  assert.equal(input.hours[0].rainMm, 2);
  assert.notEqual(applyOfficialConditions(input, null), input);
});

// ---------------------------------------------------------------------------
// Stitching a new pull onto earlier ones
// ---------------------------------------------------------------------------

const NOW = at("2027-01-13T06:00:00Z");
const pull = (fetchedAt: number, firstHour: number, count: number, snowCm: number, over: Partial<SourceSeries> = {}): SourceSeries =>
  series(Array.from({ length: count }, (_, i) => hour(firstHour + i * HOUR, { snowCm })), { fetchedAt, ...over });

test("hours before the newest pull begins are kept from an earlier pull", () => {
  const latest = pull(NOW, NOW, 3, 1);
  const earlier = pull(NOW - 3 * HOUR, NOW - 3 * HOUR, 6, 2);
  const out = stitchSeries(latest, [earlier]);
  assert.deepEqual(out.hours.map((h) => [h.t - NOW, h.snowCm]), [[-3 * HOUR, 2], [-2 * HOUR, 2], [-1 * HOUR, 2], [0, 1], [HOUR, 1], [2 * HOUR, 1]]);
});

test("the newest pull's own hours always win over an earlier pull's", () => {
  const latest = pull(NOW, NOW - HOUR, 3, 1);
  const earlier = pull(NOW - 3 * HOUR, NOW - HOUR, 8, 9);
  const out = stitchSeries(latest, [earlier]);
  assert.deepEqual(out.hours.map((h) => h.snowCm), [1, 1, 1]);
});

test("among earlier pulls, the newest one that has an hour supplies it", () => {
  const latest = pull(NOW, NOW, 1, 1);
  const older = pull(NOW - 6 * HOUR, NOW - 6 * HOUR, 6, 5);
  const newer = pull(NOW - 2 * HOUR, NOW - 2 * HOUR, 2, 3);
  const out = stitchSeries(latest, [older, newer]);
  assert.deepEqual(out.hours.map((h) => h.snowCm), [5, 5, 5, 5, 3, 3, 1]);
});

test("nothing older than 24 hours before the newest pull is kept", () => {
  const latest = pull(NOW, NOW, 1, 1);
  const old = pull(NOW - 30 * HOUR, NOW - 30 * HOUR, 30, 2);
  const out = stitchSeries(latest, [old]);
  assert.equal(out.hours[0].t, NOW - 24 * HOUR);
  assert.equal(out.hours.length, 25);
});

test("pulls of another source or another town are never stitched in", () => {
  const latest = pull(NOW, NOW, 1, 1);
  const otherSource = pull(NOW - 2 * HOUR, NOW - 2 * HOUR, 2, 7, { source: "ecmwf" });
  const otherTown = pull(NOW - 2 * HOUR, NOW - 2 * HOUR, 2, 7, { town: "pembroke" });
  assert.deepEqual(stitchSeries(latest, [otherSource, otherTown]).hours, latest.hours);
});

test("a pull made after the newest one is not treated as earlier", () => {
  const latest = pull(NOW, NOW, 1, 1);
  const later = pull(NOW + HOUR, NOW - 2 * HOUR, 2, 7);
  assert.deepEqual(stitchSeries(latest, [later]).hours, latest.hours);
});

test("when the newest pull came back empty, only hours already in the past are kept, never an old forecast", () => {
  const latest = series([], { fetchedAt: NOW });
  const earlier = pull(NOW - 2 * HOUR, NOW - 2 * HOUR, 6, 2);
  assert.deepEqual(stitchSeries(latest, [earlier]).hours.map((h) => h.t - NOW), [-2 * HOUR, -1 * HOUR]);
});

test("stitching keeps the newest pull's details and leaves every input untouched", () => {
  const latest = pull(NOW, NOW, 2, 1);
  const earlier = pull(NOW - 2 * HOUR, NOW - 2 * HOUR, 2, 2);
  const before = JSON.stringify([latest, earlier]);
  const out = stitchSeries(latest, [earlier]);
  assert.equal(out.fetchedAt, NOW);
  assert.equal(out.source, "eccc-hrdps");
  assert.equal(JSON.stringify([latest, earlier]), before);
  assert.notEqual(out.hours[2], latest.hours[0]);
});

// ---------------------------------------------------------------------------
// How often to pull
// ---------------------------------------------------------------------------

test("with no event in sight the weather is pulled at the normal interval", () => {
  assert.equal(pullDueMinutes(NOW, null, cfg), 180);
});

test("an event starting within the near-event hours is pulled at the short interval", () => {
  assert.equal(pullDueMinutes(NOW, NOW + 12 * HOUR, cfg), 60);
  assert.equal(pullDueMinutes(NOW, NOW + 3 * HOUR, cfg), 60);
});

test("an event already under way is pulled at the short interval", () => {
  assert.equal(pullDueMinutes(NOW, NOW - 5 * HOUR, cfg), 60);
});

test("an event further off than the near-event hours is pulled at the normal interval", () => {
  assert.equal(pullDueMinutes(NOW, NOW + 12 * HOUR + MINUTE, cfg), 180);
});

test("the pull intervals come from the settings", () => {
  const config = cloneConfig(cfg);
  config.rules.pull = { normalMin: 240, nearEventMin: 20, nearEventHours: 6 };
  assert.equal(pullDueMinutes(NOW, null, config), 240);
  assert.equal(pullDueMinutes(NOW, NOW + 6 * HOUR, config), 20);
  assert.equal(pullDueMinutes(NOW, NOW + 7 * HOUR, config), 240);
});

// ---------------------------------------------------------------------------
// Guards on a broken alerts reply: how many alerts, and how long their words
// ---------------------------------------------------------------------------

/** A made-up alert for one named town. */
const madeUpAlert = (name: string, area = "Petawawa", type = "warning") => ({ type: "Feature", geometry: null, properties: { alert_name_en: name, alert_type: type, feature_name_en: area } });

test("at most 20 alerts are kept from one alerts reply", () => {
  const features = Array.from({ length: 60 }, (_, i) => madeUpAlert(`made-up snowfall warning number ${i + 1}`));
  const alerts = parseAlerts({ features }, HAND_NOW, cfg.towns);
  assert.equal(alerts.length, 20);
  assert.deepEqual(alerts.map((a) => a.headline), Array.from({ length: 20 }, (_, i) => `Made-up snowfall warning number ${i + 1}`));
});

test("20 alerts or fewer are all kept", () => {
  const features = Array.from({ length: 20 }, (_, i) => madeUpAlert(`made-up snowfall warning number ${i + 1}`));
  assert.equal(parseAlerts({ features }, HAND_NOW, cfg.towns).length, 20);
});

test("repeats do not use up the 20 alert limit", () => {
  const repeats = Array.from({ length: 30 }, () => madeUpAlert("snowfall warning"));
  const alerts = parseAlerts({ features: [...repeats, madeUpAlert("freezing rain warning")] }, HAND_NOW, cfg.towns);
  assert.deepEqual(alerts.map(key), ["petawawa:snowfall", "petawawa:freezing_rain"]);
});

test("an alert headline is cut to 200 characters", () => {
  const long = `snowfall warning ${"x".repeat(5000)}`;
  const [alert] = parseAlerts({ features: [madeUpAlert(long)] }, HAND_NOW, cfg.towns);
  assert.equal(alert.headline.length, 200);
  assert.ok(alert.headline.startsWith("Snowfall warning xxx"));
  assert.equal(alert.kind, "snowfall");
});

test("an alert's severity words are cut to 200 characters too", () => {
  const [alert] = parseAlerts({ features: [madeUpAlert("snowfall warning", "Petawawa", "y".repeat(5000))] }, HAND_NOW, cfg.towns);
  assert.ok(alert.severity.length <= 200, String(alert.severity.length));
});

test("a headline of 200 characters or fewer is left as it is", () => {
  const exact = `snowfall warning ${"x".repeat(183)}`;
  assert.equal(exact.length, 200);
  const [alert] = parseAlerts({ features: [madeUpAlert(exact)] }, HAND_NOW, cfg.towns);
  assert.equal(alert.headline, `S${exact.slice(1)}`);
});

test("a city page with a flood of warnings keeps 20, each cut to 200 characters", () => {
  const warnings = Array.from({ length: 45 }, (_, i) => ({ type: "warning", description: `MADE-UP SNOWFALL WARNING ${i + 1} ${"z".repeat(400)}` }));
  const { alerts } = parseCityPage({ type: "Feature", properties: { warnings } }, "petawawa", PLAIN_NOW);
  assert.equal(alerts.length, 20);
  for (const a of alerts) assert.equal(a.headline.length, 200);
  assert.ok(alerts[0].headline.startsWith("MADE-UP SNOWFALL WARNING 1 zzz"));
});
