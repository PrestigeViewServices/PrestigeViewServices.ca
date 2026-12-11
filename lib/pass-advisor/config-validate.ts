import type { Config, RouteConfig, RouteSet, SnowType, TownId, UnitConfig, WalkwayRoute } from "./types";
import { TIERS, TOWNS } from "./types";
import { BREAKDOWN_SLOTS, DEFAULT_CONFIG, cloneConfig } from "./defaults";
import { monthDayText, parseMonthDay } from "./run-shared";
import { hhmm } from "./time";

/**
 * Two guards around the settings the owner edits.
 *
 * `mergeConfig` makes whatever was saved in the database safe to hand to the
 * rules engine: the right shape, every key present, nothing unknown.
 * `validateConfig` then says, in the owner's own words, which values make no
 * sense. Neither one changes a sensible value.
 */

const SNOW_TYPES: SnowType[] = ["dry", "average", "wet"];
const ROUTE_SETS: RouteSet[] = ["platinum", "gold_platinum", "silver_bronze"];
const SIZES = ["one_car", "two_car", "three_plus", "long_rural"] as const;

type Bag = Record<string, unknown>;
const isBag = (v: unknown): v is Bag => typeof v === "object" && v !== null && !Array.isArray(v);
const bag = (v: unknown): Bag => (isBag(v) ? v : {});
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const num = (v: unknown, fallback: number): number => (isNum(v) ? v : fallback);
const str = (v: unknown, fallback: string): string => (typeof v === "string" ? v : fallback);
const filled = (v: unknown, fallback: string): string => (typeof v === "string" && v.trim() !== "" ? v : fallback);
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === "boolean" ? v : fallback);
/** A month and day kept as "MM-DD". Anything that is not a real day gives the fallback, so the salt list always has a season to go by. */
const monthDay = (v: unknown, fallback: string): string => {
  const md = typeof v === "string" ? parseMonthDay(v) : null;
  return md ? monthDayText(md) : fallback;
};
/** A number the owner may leave blank. */
const blankable = (v: unknown, fallback: number | null): number | null => (v === null ? null : isNum(v) ? v : fallback);
const isTown = (v: unknown): v is TownId => typeof v === "string" && (TOWNS as string[]).includes(v);
const isSet = (v: unknown): v is RouteSet => typeof v === "string" && (ROUTE_SETS as string[]).includes(v);
const isSnowType = (v: unknown): v is SnowType => typeof v === "string" && (SNOW_TYPES as string[]).includes(v);

/** Every key of `defaults` (all numbers), taken from `saved` when it is a number there. */
function numbers<T extends Record<string, number>>(saved: unknown, defaults: T): T {
  const s = bag(saved);
  const out: Record<string, number> = {};
  for (const key of Object.keys(defaults)) out[key] = num(s[key], defaults[key]);
  return out as T;
}

/** A saved list is taken whole when every entry is well formed. One bad entry and the fallback list is used instead. */
function list<T>(saved: unknown, fallback: T[], one: (raw: unknown) => T | null): T[] {
  if (!Array.isArray(saved)) return fallback;
  const out: T[] = [];
  for (const raw of saved) {
    const item = one(raw);
    if (item === null) return fallback;
    out.push(item);
  }
  return out;
}

function oneUnit(raw: unknown): UnitConfig | null {
  if (!isBag(raw) || typeof raw.id !== "string" || !isTown(raw.town)) return null;
  const depth = bag(raw.blowerMaxDepthCm);
  return {
    id: raw.id,
    model: str(raw.model, ""),
    town: raw.town,
    blowerMaxDepthCm: { dry: blankable(depth.dry, null), average: blankable(depth.average, null), wet: blankable(depth.wet, null) },
    maxShiftHours: blankable(raw.maxShiftHours, null),
    operatorCostCentsPerHour: blankable(raw.operatorCostCentsPerHour, null),
    fuelCostCentsPerHour: blankable(raw.fuelCostCentsPerHour, null),
  };
}

function oneRoute(raw: unknown): RouteConfig | null {
  if (!isBag(raw) || typeof raw.id !== "string" || typeof raw.slot !== "string" || !isTown(raw.town) || !isSet(raw.set)) return null;
  const stops = bag(raw.stops);
  return {
    id: raw.id,
    name: filled(raw.name, raw.slot),
    slot: raw.slot,
    town: raw.town,
    set: raw.set,
    breakdown: bool(raw.breakdown, false),
    stops: { platinum: num(stops.platinum, 0), gold: num(stops.gold, 0), silver: num(stops.silver, 0), bronze: num(stops.bronze, 0) },
    km: num(raw.km, 0),
    minPerDriveway: blankable(raw.minPerDriveway, null),
    totalMinutes: blankable(raw.totalMinutes, null),
  };
}

function oneWalkway(raw: unknown): WalkwayRoute | null {
  if (!isBag(raw) || typeof raw.id !== "string" || !isTown(raw.town)) return null;
  return {
    id: raw.id,
    name: filled(raw.name, raw.id),
    town: raw.town,
    stops: num(raw.stops, 0),
    minPerStop: blankable(raw.minPerStop, null),
    totalMinutes: blankable(raw.totalMinutes, null),
  };
}

/**
 * The saved settings laid over the defaults. Unknown keys are dropped, missing
 * or wrong-typed keys are filled from the defaults, and the lists (units,
 * routes, walkway routes, drift snow types, snow ratio bands, towns a tier is
 * sold in) are taken whole from the saved copy when they are well formed.
 * Anything that is not an object (null, a string, a list) gives the defaults.
 * The result never shares memory with DEFAULT_CONFIG.
 */
export function mergeConfig(saved: unknown): Config {
  const d = cloneConfig(DEFAULT_CONFIG);
  if (!isBag(saved)) return d;

  const towns = bag(saved.towns);
  const tiers = bag(saved.tiers);
  const rules = bag(saved.rules);
  const walkways = bag(saved.walkways);
  const money = bag(saved.money);
  const onCall = bag(money.onCall);
  const salt = bag(money.salt);
  const sizeFactor = bag(onCall.sizeFactor);
  const window = (v: unknown, def: { start: string; end: string }) => ({ start: filled(bag(v).start, def.start), end: filled(bag(v).end, def.end) });

  const out: Config = {
    timezone: filled(saved.timezone, d.timezone),
    yard: { address: str(bag(saved.yard).address, d.yard.address) },
    towns: { ...d.towns },
    tiers: { ...d.tiers },
    rules: {
      clearBy: filled(rules.clearBy, d.rules.clearBy),
      nightWindow: window(rules.nightWindow, d.rules.nightWindow),
      bufferMin: num(rules.bufferMin, d.rules.bufferMin),
      reportBeforeRollMin: num(rules.reportBeforeRollMin, d.rules.reportBeforeRollMin),
      quietHours: window(rules.quietHours, d.rules.quietHours),
      mergeGapHours: num(rules.mergeGapHours, d.rules.mergeGapHours),
      minEventCm: num(rules.minEventCm, d.rules.minEventCm),
      heavyCm: num(rules.heavyCm, d.rules.heavyCm),
      longEventHours: num(rules.longEventHours, d.rules.longEventHours),
      imminentHours: num(rules.imminentHours, d.rules.imminentHours),
      horizonHours: num(rules.horizonHours, d.rules.horizonHours),
      followUpHours: num(rules.followUpHours, d.rules.followUpHours),
      restHours: num(rules.restHours, d.rules.restHours),
      hardShiftCapHours: num(rules.hardShiftCapHours, d.rules.hardShiftCapHours),
      secondCrewGapHours: num(rules.secondCrewGapHours, d.rules.secondCrewGapHours),
      snowType: numbers(rules.snowType, d.rules.snowType),
      liquidToSnow: {
        bands: list(bag(rules.liquidToSnow).bands, d.rules.liquidToSnow.bands, (raw) =>
          isBag(raw) && isNum(raw.atOrAboveC) && isNum(raw.ratio) ? { atOrAboveC: raw.atOrAboveC, ratio: raw.ratio } : null,
        ),
        coldestRatio: num(bag(rules.liquidToSnow).coldestRatio, d.rules.liquidToSnow.coldestRatio),
        rainFreezesAtOrBelowC: num(bag(rules.liquidToSnow).rainFreezesAtOrBelowC, d.rules.liquidToSnow.rainFreezesAtOrBelowC),
      },
      drift: {
        gustKph: num(bag(rules.drift).gustKph, d.rules.drift.gustKph),
        likelyGustKph: num(bag(rules.drift).likelyGustKph, d.rules.drift.likelyGustKph),
        types: list(bag(rules.drift).types, d.rules.drift.types, (raw) => (isSnowType(raw) ? raw : null)),
        minCm: num(bag(rules.drift).minCm, d.rules.drift.minCm),
      },
      ice: numbers(rules.ice, d.rules.ice),
      ridge: {
        cityPlowHoursAfterEnd: numbers(bag(rules.ridge).cityPlowHoursAfterEnd, d.rules.ridge.cityPlowHoursAfterEnd),
        lateAfterHours: num(bag(rules.ridge).lateAfterHours, d.rules.ridge.lateAfterHours),
      },
      confidence: numbers(rules.confidence, d.rules.confidence),
      pull: numbers(rules.pull, d.rules.pull),
      materialStartShiftMin: num(rules.materialStartShiftMin, d.rules.materialStartShiftMin),
      shadowEvents: num(rules.shadowEvents, d.rules.shadowEvents),
      routeSpeedKph: num(rules.routeSpeedKph, d.rules.routeSpeedKph),
      saltSeasonStart: monthDay(rules.saltSeasonStart, d.rules.saltSeasonStart),
    },
    units: list(saved.units, d.units, oneUnit),
    routes: list(saved.routes, d.routes, oneRoute),
    walkways: {
      routes: list(walkways.routes, d.walkways.routes, oneWalkway),
      startAfterRollMin: num(walkways.startAfterRollMin, d.walkways.startAfterRollMin),
      triggerCm: num(walkways.triggerCm, d.walkways.triggerCm),
      maxShiftHours: blankable(walkways.maxShiftHours, d.walkways.maxShiftHours),
      costCentsPerHour: blankable(walkways.costCentsPerHour, d.walkways.costCentsPerHour),
      crewSize: blankable(walkways.crewSize, d.walkways.crewSize),
    },
    money: {
      onCall: {
        preEventLowCents: num(onCall.preEventLowCents, d.money.onCall.preEventLowCents),
        preEventHighCents: num(onCall.preEventHighCents, d.money.onCall.preEventHighCents),
        duringFromCents: num(onCall.duringFromCents, d.money.onCall.duringFromCents),
        sizeFactor: { ...d.money.onCall.sizeFactor },
        openHoursBefore: num(onCall.openHoursBefore, d.money.onCall.openHoursBefore),
        minPerStop: blankable(onCall.minPerStop, d.money.onCall.minPerStop),
      },
      salt: {
        priceCentsPerApplication: blankable(salt.priceCentsPerApplication, d.money.salt.priceCentsPerApplication),
        costCentsPerApplication: blankable(salt.costCentsPerApplication, d.money.salt.costCentsPerApplication),
      },
    },
  };

  for (const town of TOWNS) {
    const s = bag(towns[town]);
    const def = d.towns[town];
    out.towns[town] = {
      name: filled(s.name, def.name),
      lat: num(s.lat, def.lat),
      lon: num(s.lon, def.lon),
      travelFromYardMin: num(s.travelFromYardMin, def.travelFromYardMin),
    };
  }
  for (const tier of TIERS) {
    const s = bag(tiers[tier]);
    const def = d.tiers[tier];
    out.tiers[tier] = {
      triggerCm: num(s.triggerCm, def.triggerCm),
      towns: [...new Set(list(s.towns, def.towns, (raw) => (isTown(raw) ? raw : null)))],
      passes: num(s.passes, def.passes),
      nightPass: bool(s.nightPass, def.nightPass),
      priority: num(s.priority, def.priority),
      confirmed: bool(s.confirmed, def.confirmed),
    };
  }
  for (const size of SIZES) out.money.onCall.sizeFactor[size] = blankable(sizeFactor[size], d.money.onCall.sizeFactor[size]);
  return out;
}

// ---------------------------------------------------------------------------
// validateConfig
// ---------------------------------------------------------------------------

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const isClock = (s: unknown): boolean => {
  if (typeof s !== "string") return false;
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  return m !== null && Number(m[1]) <= 23 && Number(m[2]) <= 59;
};

/** "MM-DD" for a day that exists in every year: "08-01" yes, "02-30" and "02-29" no. */
const isMonthDay = (s: unknown): boolean => {
  const md = typeof s === "string" ? parseMonthDay(s) : null;
  return md !== null && monthDayText(md) === s;
};

function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * Upper limits on the settings. No real route table comes near them: they are
 * here so a slip of the keyboard or a wrong file cannot save a table too big
 * to plan with or to show.
 */
const LIMITS = {
  routes: 200,
  units: 50,
  walkwayRoutes: 50,
  /** Names, ids and other typed text. */
  textChars: 80,
  addressChars: 200,
  /** Stops of one package on one route, and stops on one walkway route. */
  stops: 5000,
  km: 2000,
  minutes: 10000,
  /** An hourly cost: $10,000, kept in cents. */
  hourlyCents: 1_000_000,
};

/**
 * Everything wrong with a set of settings, in plain English, one line each.
 * An empty list means the settings are fine to save. Messages name the setting
 * the way the owner would: "Gold trigger must be more than 0 cm."
 */
export function validateConfig(config: Config): string[] {
  const problems: string[] = [];
  const say = (line: string) => { if (!problems.includes(line)) problems.push(line); };

  /** A number inside [low, high]. `over0` makes the low end "more than 0" instead of "0 or more". Returns true when fine. */
  const range = (v: unknown, name: string, unit: string, o: { min?: number; max?: number; over0?: boolean; whole?: boolean }): boolean => {
    const u = unit === "" ? "" : ` ${unit}`;
    if (!isNum(v)) { say(`${name} must be a number.`); return false; }
    if (o.whole && !Number.isInteger(v)) { say(`${name} must be a whole number.`); return false; }
    if (o.over0 && v <= 0) { say(`${name} must be more than 0${u}.`); return false; }
    if (o.min != null && v < o.min) { say(`${name} must be ${o.min}${u} or more.`); return false; }
    if (o.max != null && v > o.max) { say(`${name} must be ${o.max}${u} or less.`); return false; }
    return true;
  };
  /** A setting the owner may leave blank: blank is fine, otherwise it must be more than 0 (or, for money, not negative), and no more than `max` when one is given. */
  const blankOr = (v: unknown, name: string, unit: string, kind: "positive" | "money", max?: number): boolean => {
    if (v === null) return true;
    if (!isNum(v)) { say(`${name} must be a number, or left blank.`); return false; }
    if (kind === "money" && v < 0) { say(`${name} cannot be negative.`); return false; }
    if (kind === "positive" && v <= 0) { say(`${name} must be more than 0${unit === "" ? "" : ` ${unit}`}, or left blank.`); return false; }
    if (max != null && v > max) { say(`${name} must be ${max}${unit === "" ? "" : ` ${unit}`} or less, or left blank.`); return false; }
    return true;
  };
  /** An hourly cost: blank, or from $0 up to the limit. Kept in cents, named in dollars. */
  const hourly = (v: unknown, name: string): void => {
    if (blankOr(v, name, "", "money") && isNum(v) && v > LIMITS.hourlyCents) {
      say(`${name} must be $${(LIMITS.hourlyCents / 100).toLocaleString("en-CA")} or less.`);
    }
  };
  /** Typed text no longer than the limit. Text that is not there at all is another check's job. Returns true when fine. */
  const short = (v: unknown, name: string, max: number = LIMITS.textChars): boolean => {
    if (typeof v !== "string" || v.length <= max) return true;
    say(`${name} must be ${max} characters or fewer.`);
    return false;
  };
  /** Typed text cut down for a message, so one overlong value cannot fill the screen. */
  const brief = (s: string): string => (s.length > LIMITS.textChars ? `${s.slice(0, LIMITS.textChars)}...` : s);
  const clock = (v: unknown, name: string): boolean => {
    if (isClock(v)) return true;
    say(`${name} must be a clock time like 07:00.`);
    return false;
  };

  const rules = config.rules;

  // Time zone and towns
  if (typeof config.timezone !== "string" || !isTimeZone(config.timezone)) say(`The time zone "${brief(String(config.timezone))}" is not a time zone this server knows.`);
  short(config.yard?.address, "The yard address", LIMITS.addressChars);
  for (const town of TOWNS) {
    const t = config.towns[town];
    const name = t && typeof t.name === "string" && t.name.trim() !== "" && t.name.length <= LIMITS.textChars ? t.name : cap(town);
    if (!t) { say(`${name} is missing from the towns.`); continue; }
    if (typeof t.name !== "string" || t.name.trim() === "") say(`${cap(town)} needs a name.`);
    short(t.name, `The ${cap(town)} town name`);
    range(t.lat, `${name} latitude`, "", { min: -90, max: 90 });
    range(t.lon, `${name} longitude`, "", { min: -180, max: 180 });
    range(t.travelFromYardMin, `${name} travel time from the yard`, "minutes", { min: 0, max: 240 });
  }

  // Packages
  let largestTrigger = 0;
  for (const tier of TIERS) {
    const t = config.tiers[tier];
    const name = cap(tier);
    if (!t) { say(`${name} is missing from the packages.`); continue; }
    if (range(t.triggerCm, `${name} trigger`, "cm", { over0: true, max: 50 })) largestTrigger = Math.max(largestTrigger, t.triggerCm);
    if (!Array.isArray(t.towns) || t.towns.length === 0) say(`${name} must be sold in at least one town.`);
    else if (!t.towns.every(isTown)) say(`${name} is sold in a town Scout does not know.`);
    if (!isNum(t.passes) || !Number.isInteger(t.passes) || t.passes < 1 || t.passes > 6) say(`${name} passes per event must be a whole number from 1 to 6.`);
    range(t.priority, `${name} priority`, "", { min: 1, whole: true });
  }

  // Clock times and windows
  const clearOk = clock(rules.clearBy, "The clear-by time");
  const nightStartOk = clock(rules.nightWindow?.start, "The night window start");
  clock(rules.nightWindow?.end, "The night window end");
  clock(rules.quietHours?.start, "The quiet hours start");
  clock(rules.quietHours?.end, "The quiet hours end");
  if (clearOk && nightStartOk && hhmm(rules.nightWindow.start) >= hhmm(rules.clearBy)) {
    say(`The night window must start before the clear-by time (${rules.nightWindow.start} is not before ${rules.clearBy}).`);
  }

  // Buffers and event rules
  range(rules.bufferMin, "The buffer before the deadline", "minutes", { min: 0, max: 240 });
  range(rules.reportBeforeRollMin, "The report-to-yard lead time", "minutes", { min: 0, max: 240 });
  range(rules.mergeGapHours, "The gap that joins snow into one event", "hours", { min: 0 });
  range(rules.minEventCm, "The smallest snowfall that counts as an event", "cm", { min: 0 });
  if (range(rules.heavyCm, "The heavy event depth", "cm", { over0: true }) && largestTrigger > 0 && rules.heavyCm <= largestTrigger) {
    say(`The heavy event depth (${rules.heavyCm} cm) must be more than the largest trigger (${largestTrigger} cm).`);
  }
  range(rules.longEventHours, "The long event length", "hours", { over0: true });
  const imminentOk = range(rules.imminentHours, "The get-ready lead time", "hours", { over0: true });
  const horizonOk = range(rules.horizonHours, "How far ahead Scout looks", "hours", { over0: true });
  if (imminentOk && horizonOk && rules.imminentHours > rules.horizonHours) say("The get-ready lead time cannot be longer than how far ahead Scout looks.");
  range(rules.followUpHours, "The follow-up event window", "hours", { min: 0 });
  range(rules.restHours, "The rest between shifts", "hours", { min: 0 });
  const capOk = range(rules.hardShiftCapHours, "The hard shift cap", "hours", { over0: true, max: 24 });
  range(rules.secondCrewGapHours, "The second crew gap", "hours", { min: 0 });

  // Snow type and snow ratio
  const st = rules.snowType;
  const dryOk = range(st?.dryAtOrBelowC, "The dry snow temperature", "", {});
  const wetOk = range(st?.wetAtOrAboveC, "The wet snow temperature", "", {});
  if (dryOk && wetOk && st.dryAtOrBelowC >= st.wetAtOrAboveC) say(`The dry snow temperature (${st.dryAtOrBelowC} C) must be below the wet snow temperature (${st.wetAtOrAboveC} C).`);
  const drySlrOk = range(st?.drySlr, "The dry snow ratio", "", { over0: true });
  const wetSlrOk = range(st?.wetSlr, "The wet snow ratio", "", { over0: true });
  if (drySlrOk && wetSlrOk && st.drySlr <= st.wetSlr) say(`The dry snow ratio (${st.drySlr}) must be more than the wet snow ratio (${st.wetSlr}).`);

  const lts = rules.liquidToSnow;
  const bands = Array.isArray(lts?.bands) ? lts.bands : [];
  if (!Array.isArray(lts?.bands)) say("The snow ratio table is missing.");
  bands.forEach((b, i) => {
    range(b?.atOrAboveC, `Snow ratio band ${i + 1} temperature`, "", {});
    range(b?.ratio, `Snow ratio band ${i + 1} ratio`, "", { min: 1, max: 40 });
    if (i > 0 && isNum(b?.atOrAboveC) && isNum(bands[i - 1]?.atOrAboveC) && b.atOrAboveC >= bands[i - 1].atOrAboveC) {
      say(`Snow ratio bands must go from warmest to coldest: band ${i + 1} (${b.atOrAboveC} C) is not colder than band ${i} (${bands[i - 1].atOrAboveC} C).`);
    }
  });
  range(lts?.coldestRatio, "The coldest snow ratio", "", { min: 1, max: 40 });
  range(lts?.rainFreezesAtOrBelowC, "The temperature where rain counts as freezing rain", "", {});

  // Drifting, ice, ridge, confidence
  const drift = rules.drift;
  const gustOk = range(drift?.gustKph, "The drifting gust speed", "km/h", { over0: true });
  const likelyOk = range(drift?.likelyGustKph, "The likely drifting gust speed", "km/h", { over0: true });
  if (gustOk && likelyOk && drift.gustKph > drift.likelyGustKph) say(`The drifting gust speed (${drift.gustKph} km/h) cannot be more than the likely drifting gust speed (${drift.likelyGustKph} km/h).`);
  if (!Array.isArray(drift?.types) || !drift.types.every(isSnowType)) say("The snow types that drift must be dry, average or wet.");
  range(drift?.minCm, "The smallest snowfall that drifts", "cm", { min: 0 });

  range(rules.ice?.freezingRainMm, "The freezing rain amount that calls for salt", "mm", { min: 0 });
  range(rules.ice?.minHourlyMm, "The smallest hourly amount that counts as freezing rain", "mm", { min: 0, max: 5 });
  range(rules.ice?.rainOnSnowMm, "The rain on snow amount that means slush", "mm", { min: 0 });
  range(rules.ice?.refreezeWithinHours, "The refreeze window", "hours", { min: 0 });
  range(rules.ice?.saltWorksDownToC, "The temperature salt works down to", "", {});

  for (const town of TOWNS) {
    range(rules.ridge?.cityPlowHoursAfterEnd?.[town], `${config.towns[town]?.name ?? cap(town)} city plow time after the snow ends`, "hours", { min: 0 });
  }
  range(rules.ridge?.lateAfterHours, "The time after which the city plow is late", "hours", { min: 0 });

  range(rules.confidence?.disagreeCm, "The gap at which forecast sources disagree", "cm", { min: 0 });
  range(rules.confidence?.disagreeShare, "The share at which forecast sources disagree", "", { min: 0, max: 1 });
  range(rules.confidence?.singleSourceBand, "The single source band", "", { min: 0, max: 1 });

  // Weather pulls, shadow mode, road speed
  const normalOk = range(rules.pull?.normalMin, "The normal weather pull", "minutes", { min: 15, max: 720 });
  const nearOk = range(rules.pull?.nearEventMin, "The near-event weather pull", "minutes", { min: 15, max: 720 });
  if (normalOk && nearOk && rules.pull.nearEventMin > rules.pull.normalMin) say("The near-event weather pull cannot be slower than the normal weather pull.");
  range(rules.pull?.nearEventHours, "The near-event window for weather pulls", "hours", { min: 0 });
  range(rules.materialStartShiftMin, "The start time change that counts as a material change", "minutes", { min: 0, max: LIMITS.minutes });
  range(rules.shadowEvents, "The number of shadow mode events", "", { min: 0, max: 20, whole: true });
  range(rules.routeSpeedKph, "The route road speed", "km/h", { over0: true });
  if (!isMonthDay(rules.saltSeasonStart)) say("The winter season start must be a month and day like 08-01 (August 1), on a day every year has.");

  // Units
  const allUnits = Array.isArray(config.units) ? config.units : [];
  if (allUnits.length === 0) say("There are no units. Add at least one tractor.");
  if (allUnits.length > LIMITS.units) say(`There are ${allUnits.length} units. Scout can keep ${LIMITS.units} at most.`);
  // Past the limit the rest are not looked at: the count above is the problem to fix.
  const units = allUnits.slice(0, LIMITS.units);
  const unitIds = new Set<string>();
  units.forEach((u, i) => {
    const id = typeof u?.id === "string" ? u.id.trim() : "";
    if (id === "") { say(`Unit ${i + 1} has no name.`); return; }
    if (!short(id, `Unit ${i + 1} name`)) return;
    short(u.model, `${id} model`);
    if (unitIds.has(id)) say(`The unit name ${id} is used more than once.`);
    unitIds.add(id);
    if (!isTown(u.town)) say(`${id} needs a home town.`);
    for (const type of SNOW_TYPES) blankOr(u.blowerMaxDepthCm?.[type], `${id} blower depth limit for ${type} snow`, "cm", "positive");
    if (blankOr(u.maxShiftHours, `${id} shift limit`, "hours", "positive") && u.maxShiftHours != null && capOk && u.maxShiftHours > rules.hardShiftCapHours) {
      say(`${id} shift limit (${u.maxShiftHours} hours) cannot be more than the hard shift cap (${rules.hardShiftCapHours} hours).`);
    }
    hourly(u.operatorCostCentsPerHour, `${id} operator cost per hour`);
    hourly(u.fuelCostCentsPerHour, `${id} fuel cost per hour`);
  });

  // Routes
  const routeIds = new Set<string>();
  const allRoutes = Array.isArray(config.routes) ? config.routes : [];
  if (allRoutes.length > LIMITS.routes) say(`There are ${allRoutes.length} routes. Scout can keep ${LIMITS.routes} at most.`);
  allRoutes.slice(0, LIMITS.routes).forEach((r, i) => {
    const nameOk = short(r?.name, `Route ${i + 1} name`);
    const name = nameOk && typeof r?.name === "string" && r.name.trim() !== "" ? r.name : `Route ${i + 1}`;
    if (typeof r?.id !== "string" || r.id.trim() === "") say(`${name} has no id.`);
    else if (!short(r.id, `${name} id`)) { /* said above */ }
    else if (routeIds.has(r.id)) say(`The route id ${r.id} is used more than once.`);
    else routeIds.add(r.id);
    if (!isTown(r?.town)) say(`${name} needs a town.`);
    if (!isSet(r?.set)) say(`${name} needs a route set: Platinum only, Gold + Platinum or Silver + Bronze.`);
    const slot = typeof r?.slot === "string" ? r.slot : "";
    short(slot, `${name} unit`);
    if (r?.breakdown) {
      if (!BREAKDOWN_SLOTS.includes(slot)) say(`${name} is a breakdown route, so its unit must be PET-A, PET-B or PEM-1.`);
    } else if (!unitIds.has(slot)) {
      say(`${name} is assigned to ${slot === "" ? "no unit" : brief(slot)}, which is not one of the units.`);
    }
    for (const tier of TIERS) {
      const n = r?.stops?.[tier];
      if (!isNum(n) || !Number.isInteger(n) || n < 0) say(`${name} ${cap(tier)} stops must be a whole number, 0 or more.`);
      else if (n > LIMITS.stops) say(`${name} ${cap(tier)} stops must be ${LIMITS.stops} or less.`);
    }
    range(r?.km, `${name} distance`, "km", { min: 0, max: LIMITS.km });
    blankOr(r?.minPerDriveway, `${name} minutes per driveway`, "", "positive", LIMITS.minutes);
    blankOr(r?.totalMinutes, `${name} total route minutes`, "", "positive", LIMITS.minutes);
  });

  // Walkways
  const walk = config.walkways;
  const walkIds = new Set<string>();
  const allWalkways = Array.isArray(walk?.routes) ? walk.routes : [];
  if (allWalkways.length > LIMITS.walkwayRoutes) say(`There are ${allWalkways.length} walkway routes. Scout can keep ${LIMITS.walkwayRoutes} at most.`);
  allWalkways.slice(0, LIMITS.walkwayRoutes).forEach((w, i) => {
    const nameOk = short(w?.name, `Walkway route ${i + 1} name`);
    const name = nameOk && typeof w?.name === "string" && w.name.trim() !== "" ? w.name : `Walkway route ${i + 1}`;
    if (typeof w?.id !== "string" || w.id.trim() === "") say(`${name} has no id.`);
    else if (!short(w.id, `${name} id`)) { /* said above */ }
    else if (walkIds.has(w.id)) say(`The walkway route id ${w.id} is used more than once.`);
    else walkIds.add(w.id);
    if (!isTown(w?.town)) say(`${name} needs a town.`);
    if (!isNum(w?.stops) || !Number.isInteger(w.stops) || w.stops < 0) say(`${name} stops must be a whole number, 0 or more.`);
    else if (w.stops > LIMITS.stops) say(`${name} stops must be ${LIMITS.stops} or less.`);
    blankOr(w?.minPerStop, `${name} minutes per stop`, "", "positive", LIMITS.minutes);
    blankOr(w?.totalMinutes, `${name} total minutes`, "", "positive", LIMITS.minutes);
  });
  range(walk?.startAfterRollMin, "The shovelling crew start after the tractors roll", "minutes", { min: 0, max: 240 });
  range(walk?.triggerCm, "The walkway trigger", "cm", { over0: true, max: 50 });
  if (blankOr(walk?.maxShiftHours, "The shovelling crew shift limit", "hours", "positive") && walk.maxShiftHours != null && capOk && walk.maxShiftHours > rules.hardShiftCapHours) {
    say(`The shovelling crew shift limit (${walk.maxShiftHours} hours) cannot be more than the hard shift cap (${rules.hardShiftCapHours} hours).`);
  }
  hourly(walk?.costCentsPerHour, "The shovelling crew cost per hour");
  blankOr(walk?.crewSize, "The shovelling crew size", "", "positive");

  // Money
  const onCall = config.money?.onCall;
  const money = (v: unknown, name: string): boolean => {
    if (!isNum(v)) { say(`${name} must be a number.`); return false; }
    if (v < 0) { say(`${name} cannot be negative.`); return false; }
    return true;
  };
  const lowOk = money(onCall?.preEventLowCents, "The low pre-event on-call price");
  const highOk = money(onCall?.preEventHighCents, "The high pre-event on-call price");
  if (lowOk && highOk && onCall.preEventLowCents > onCall.preEventHighCents) say("The low pre-event on-call price cannot be more than the high one.");
  money(onCall?.duringFromCents, "The on-call price while crews are out");
  for (const size of SIZES) blankOr(onCall?.sizeFactor?.[size], `The on-call size factor for ${size.replace(/_/g, " ")}`, "", "positive");
  range(onCall?.openHoursBefore, "How early on-call booking opens", "hours", { min: 0 });
  blankOr(onCall?.minPerStop, "The minutes one on-call stop adds", "", "positive", LIMITS.minutes);
  blankOr(config.money?.salt?.priceCentsPerApplication, "The salt price per application", "", "money");
  blankOr(config.money?.salt?.costCentsPerApplication, "The salt cost per application", "", "money");

  return problems;
}
