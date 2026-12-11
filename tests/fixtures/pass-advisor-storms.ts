/**
 * Made-up storms for Scout's end to end tests. Every hour of weather here is
 * invented: none of it is a real forecast, and the dates are simply winter
 * nights in 2027 with no clock change in them.
 *
 * Each storm is the raw hourly weather two sources would hand over for both
 * towns, plus the moment the dispatcher asks for a plan (`now`). The tests run
 * the whole chain on it: hours in, outlook, plan.
 *
 * How to read a storm: `hours(start, [...])` lays hours end to end from
 * `start`, and `repeat(n, {...})` is n hours that are all the same. An hour
 * that says nothing is a quiet winter hour: no snow, -6 C, a light wind.
 */
import { HOUR, MINUTE } from "../../lib/pass-advisor/time";
import type { HourPoint, SourceSeries, TownId } from "../../lib/pass-advisor/types";
import { at } from "./pass-advisor-config";

// ---------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------

/** One forecast hour, in short. Anything left out is quiet. */
export type HourSpec = {
  /** Snow in the hour, cm. */
  cm?: number;
  tempC?: number | null;
  windKph?: number | null;
  gustKph?: number | null;
  rainMm?: number;
  freezingRainMm?: number;
  icePelletsMm?: number;
  precipMm?: number | null;
};

const QUIET_HOUR = {
  cm: 0, tempC: -6 as number | null, windKph: 10 as number | null, gustKph: 20 as number | null,
  rainMm: 0, freezingRainMm: 0, icePelletsMm: 0, precipMm: null as number | null,
};

/** Hours laid end to end from `startAt` (UTC ms, start of an hour). */
export function hours(startAt: number, specs: HourSpec[]): HourPoint[] {
  return specs.map((spec, i) => {
    const h = { ...QUIET_HOUR, ...spec };
    return {
      t: startAt + i * HOUR,
      tempC: h.tempC,
      snowCm: h.cm,
      rainMm: h.rainMm,
      freezingRainMm: h.freezingRainMm,
      icePelletsMm: h.icePelletsMm,
      precipMm: h.precipMm,
      windKph: h.windKph,
      gustKph: h.gustKph,
    };
  });
}

/** `n` hours that are all the same. */
export function repeat(n: number, spec: HourSpec = {}): HourSpec[] {
  return Array.from({ length: n }, () => ({ ...spec }));
}

export const PRIMARY_SOURCE = { source: "made-up-primary", label: "Made-up primary model" };
export const SECOND_SOURCE = { source: "made-up-second", label: "Made-up second opinion" };

/** The two pulls for one town: a primary fetched 20 minutes before `now` and a second opinion fetched 40 minutes before. */
export function twoSources(town: TownId, now: number, primaryHours: HourPoint[], secondHours: HourPoint[] = primaryHours): SourceSeries[] {
  const copy = (hrs: HourPoint[]) => hrs.map((h) => ({ ...h }));
  return [
    { ...PRIMARY_SOURCE, primary: true, town, fetchedAt: now - 20 * MINUTE, modelRunAt: null, hours: copy(primaryHours) },
    { ...SECOND_SOURCE, primary: false, town, fetchedAt: now - 40 * MINUTE, modelRunAt: null, hours: copy(secondHours) },
  ];
}

/** What the storm is meant to be, so a test can check the weather half read it that way. */
export type SnowFacts = {
  /** Start of the first snowing hour. */
  startAt: number;
  /** End of the last snowing hour. */
  endAt: number;
  /** The number the plan should be built on, cm. */
  cm: number;
};

export type Storm = {
  name: string;
  /** The moment the plan is asked for. */
  now: number;
  /** Two sources per town, primary first. */
  series: Record<TownId, SourceSeries[]>;
  /** The event the test is about. */
  snow: SnowFacts;
  /** A second event later on, when the storm has one. */
  second?: SnowFacts;
  /** When the wind is meant to drop, for the drifting storm. */
  windDropsAt?: number;
  /** When the freezing rain is meant to end and the wet ground to freeze, for the ice storm. */
  freezingRainEndAt?: number;
  freezeAt?: number;
};

/** The same weather over both towns (they are 15 km apart), from the same two sources. */
function overBothTowns(now: number, primaryHours: HourPoint[], secondHours: HourPoint[] = primaryHours): Record<TownId, SourceSeries[]> {
  return {
    petawawa: twoSources("petawawa", now, primaryHours, secondHours),
    pembroke: twoSources("pembroke", now, primaryHours, secondHours),
  };
}

// ---------------------------------------------------------------------------
// Storm 1: a dusting
// ---------------------------------------------------------------------------

/** Light, cold snow at half a centimetre an hour from 10 p.m.; the plan is asked for at 6 p.m. */
function dusting(name: string, snowHours: number): Storm {
  const now = at("2027-01-05", "18:00");
  const startAt = at("2027-01-05", "22:00");
  const hrs = hours(at("2027-01-05", "12:00"), [
    ...repeat(10, { tempC: -8 }), // noon to 10 p.m., dry
    ...repeat(snowHours, { cm: 0.5, tempC: -8 }), // the dusting
    ...repeat(44 - snowHours, { tempC: -9 }), // dry and cold afterwards
  ]);
  return { name, now, series: overBothTowns(now, hrs), snow: { startAt, endAt: startAt + snowHours * HOUR, cm: snowHours * 0.5 } };
}

/** 2 cm between 10 p.m. and 2 a.m.: under every trigger. */
export function dusting2cm(): Storm {
  return dusting("2 cm dusting", 4);
}

/** 3.5 cm between 10 p.m. and 5 a.m.: over the Platinum trigger, under the rest. */
export function dusting3point5cm(): Storm {
  return dusting("3.5 cm, Platinum only", 7);
}

// ---------------------------------------------------------------------------
// Storm 2: 6 cm overnight ending 3 a.m.
// ---------------------------------------------------------------------------

/** One centimetre an hour from 9 p.m. to 3 a.m. on the night that starts on `evening`. */
function sixOvernight(name: string, evening: string, now: number): Storm {
  const startAt = at(evening, "21:00");
  const hrs = hours(at(evening, "12:00"), [
    ...repeat(9, { tempC: -5 }), // noon to 9 p.m., dry
    ...repeat(6, { cm: 1, tempC: -5 }), // 9 p.m. to 3 a.m.
    ...repeat(45, { tempC: -6 }), // dry afterwards
  ]);
  return { name, now, series: overBothTowns(now, hrs), snow: { startAt, endAt: startAt + 6 * HOUR, cm: 6 } };
}

/** The plan is asked for at 6 p.m., three hours before the first flake. */
export function overnight6cm(): Storm {
  return sixOvernight("6 cm overnight ending 3 a.m.", "2027-01-12", at("2027-01-12", "18:00"));
}

// ---------------------------------------------------------------------------
// Storm 3: an all day storm, 20 cm and up
// ---------------------------------------------------------------------------

/**
 * 24 cm of wet, heavy snow at 1.5 cm an hour from 6 a.m. to 10 p.m. The plan
 * is asked for at 4 a.m. It never thaws and never rains, so this is a snow
 * problem only.
 */
export function allDay24cm(): Storm {
  const now = at("2027-01-19", "04:00");
  const startAt = at("2027-01-19", "06:00");
  const hrs = hours(at("2027-01-19", "00:00"), [
    ...repeat(6, { tempC: -2 }), // midnight to 6 a.m., dry
    ...repeat(16, { cm: 1.5, tempC: -1.5 }), // 6 a.m. to 10 p.m.
    ...repeat(32, { tempC: -3 }), // dry afterwards
  ]);
  return { name: "24 cm all day storm", now, series: overBothTowns(now, hrs), snow: { startAt, endAt: startAt + 16 * HOUR, cm: 24 } };
}

// ---------------------------------------------------------------------------
// Storm 4: snow changing to freezing rain
// ---------------------------------------------------------------------------

/**
 * 7 cm from 6 p.m. to 1 a.m., the last two hours mixed with freezing rain.
 * Freezing rain alone until 3 a.m., then it creeps above zero with some plain
 * rain. The next afternoon it rains again at +3 C and then drops to -2 C at
 * 5 p.m.: wet ground freezing fast. The plan is asked for at 3 p.m., before
 * any of it.
 */
export function snowToFreezingRain(): Storm {
  const now = at("2027-01-26", "15:00");
  const startAt = at("2027-01-26", "18:00");
  const hrs = hours(at("2027-01-26", "12:00"), [
    ...repeat(6, { tempC: -5 }), // noon to 6 p.m., dry
    ...repeat(5, { cm: 1.2, tempC: -4 }), // 6 p.m. to 11 p.m., snow
    ...repeat(2, { cm: 0.5, freezingRainMm: 1.5, tempC: -1 }), // 11 p.m. to 1 a.m., snow with freezing rain
    ...repeat(2, { freezingRainMm: 2, tempC: -0.5 }), // 1 a.m. to 3 a.m., freezing rain
    ...repeat(3, { rainMm: 1, tempC: 1 }), // 3 a.m. to 6 a.m., plain rain on the new snow
    ...repeat(7, { tempC: 3 }), // 6 a.m. to 1 p.m., mild and dry
    { rainMm: 1, tempC: 3 }, // 1 p.m.
    { rainMm: 1, tempC: 3 }, // 2 p.m.
    { rainMm: 1, tempC: 2 }, // 3 p.m.
    { tempC: 1 }, // 4 p.m.
    { tempC: -2 }, // 5 p.m.: the freeze
    ...repeat(22, { tempC: -5 }), // cold afterwards
  ]);
  return {
    name: "snow changing to freezing rain",
    now,
    series: overBothTowns(now, hrs),
    snow: { startAt, endAt: at("2027-01-27", "01:00"), cm: 7 },
    freezingRainEndAt: at("2027-01-27", "03:00"),
    freezeAt: at("2027-01-27", "17:00"),
  };
}

// ---------------------------------------------------------------------------
// Storm 5: dry snow, then wind
// ---------------------------------------------------------------------------

/**
 * 8 cm of dry powder at -12 C from 7 p.m. to 3 a.m. In the windy version the
 * gusts sit at 50 km/h from 4 a.m. until 5 p.m., when they drop for good. In
 * the calm version the wind never gets up. The plan is asked for at 4 p.m.,
 * before the snow.
 */
function drySnow(name: string, windy: boolean): Storm {
  const now = at("2027-02-02", "16:00");
  const startAt = at("2027-02-02", "19:00");
  const blow: HourSpec = windy ? { windKph: 35, gustKph: 50 } : {};
  const hrs = hours(at("2027-02-02", "12:00"), [
    ...repeat(7, { tempC: -12 }), // noon to 7 p.m., dry
    ...repeat(8, { cm: 1, tempC: -12 }), // 7 p.m. to 3 a.m., snow
    { tempC: -12, gustKph: windy ? 30 : 20 }, // 3 a.m., the wind starts to pick up
    ...repeat(13, { tempC: -12, ...blow }), // 4 a.m. to 5 p.m.
    { tempC: -12, gustKph: windy ? 30 : 20 }, // 5 p.m.: the wind drops
    { tempC: -12, gustKph: windy ? 25 : 20 }, // 6 p.m.
    ...repeat(22, { tempC: -12 }), // calm afterwards
  ]);
  const out: Storm = { name, now, series: overBothTowns(now, hrs), snow: { startAt, endAt: startAt + 8 * HOUR, cm: 8 } };
  if (windy) out.windDropsAt = at("2027-02-03", "17:00");
  return out;
}

export function drySnowThenWind(): Storm {
  return drySnow("8 cm dry snow then 50 km/h wind", true);
}

export function drySnowCalm(): Storm {
  return drySnow("8 cm dry snow, calm", false);
}

// ---------------------------------------------------------------------------
// Storm 6: two events
// ---------------------------------------------------------------------------

/**
 * 6 cm from 9 p.m. to 3 a.m., then `gapHours` dry hours, then another 6 cm
 * over six hours. The plan is asked for at 6 p.m. before the first one.
 */
export function twoEvents(gapHours: number): Storm {
  const now = at("2027-02-09", "18:00");
  const startAt = at("2027-02-09", "21:00");
  const endAt = startAt + 6 * HOUR;
  const secondStart = endAt + gapHours * HOUR;
  const hrs = hours(at("2027-02-09", "12:00"), [
    ...repeat(9, { tempC: -5 }), // noon to 9 p.m., dry
    ...repeat(6, { cm: 1, tempC: -5 }), // first event
    ...repeat(gapHours, { tempC: -6 }), // the break
    ...repeat(6, { cm: 1, tempC: -5 }), // second event
    ...repeat(Math.max(0, 33 - gapHours), { tempC: -6 }), // dry to the end of the 48 hour outlook
  ]);
  return {
    name: `two events ${gapHours} hours apart`,
    now,
    series: overBothTowns(now, hrs),
    snow: { startAt, endAt, cm: 6 },
    second: { startAt: secondStart, endAt: secondStart + 6 * HOUR, cm: 6 },
  };
}

// ---------------------------------------------------------------------------
// Storm 7: a tractor goes down in the middle of the 6 cm night
// ---------------------------------------------------------------------------

/** The 6 cm night again. It is 11:30 p.m.: the snow started at 9 and 2.5 cm is down. */
export function midEventAt1130pm(): Storm {
  return sixOvernight("6 cm overnight, 11:30 p.m. with the snow falling", "2027-02-16", at("2027-02-16", "23:30"));
}

/** The same night at 4 a.m.: the snow ended an hour ago and no pass has been logged as done. */
export function midEventAt4am(): Storm {
  return sixOvernight("6 cm overnight, 4 a.m. after the snow", "2027-02-16", at("2027-02-17", "04:00"));
}

// ---------------------------------------------------------------------------
// Storm 8: the sources disagree
// ---------------------------------------------------------------------------

function nineOrFour(name: string, primaryIsLow: boolean): Storm {
  const now = at("2027-02-23", "17:00");
  const startAt = at("2027-02-23", "20:00");
  const from = at("2027-02-23", "12:00");
  // The low source: 4 cm, half a centimetre an hour from 8 p.m. to 4 a.m.
  const low = hours(from, [...repeat(8, { tempC: -5 }), ...repeat(8, { cm: 0.5, tempC: -5 }), ...repeat(38, { tempC: -6 })]);
  // The high source: 9 cm, one centimetre an hour from 8 p.m. to 5 a.m.
  const high = hours(from, [...repeat(8, { tempC: -5 }), ...repeat(9, { cm: 1, tempC: -5 }), ...repeat(37, { tempC: -6 })]);
  return {
    name,
    now,
    series: primaryIsLow ? overBothTowns(now, low, high) : overBothTowns(now, high, high),
    snow: { startAt, endAt: startAt + 9 * HOUR, cm: 9 },
  };
}

/** The primary says 4 cm, the second opinion says 9 cm. The plan is asked for at 5 p.m. */
export function sourcesDisagree4and9(): Storm {
  return nineOrFour("sources disagree, 4 cm and 9 cm", true);
}

/** The same night with both sources on 9 cm, to compare against. */
export function sourcesAgreeOn9(): Storm {
  return nineOrFour("both sources say 9 cm", false);
}
