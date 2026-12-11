import type { Config, RouteConfig, RouteSet, SnowType, Tier, TownId, UnitConfig, WalkwayRoute } from "./types";

/**
 * The settings Scout starts with. Every one of them is editable in
 * /admin/pass-advisor/settings and saved in the database: this file is only
 * the starting point for a fresh install, and the shape tests are written
 * against. Nothing in the engine reads a number from anywhere but the Config
 * it is handed.
 *
 * A `null` is a value the owner still has to fill in. Timing values that are
 * null get a stand-in from STAND_INS so a plan can still be made, and the plan
 * lists each stand-in under "assumptions". Money values that are null are
 * never guessed: the cost line is left out and marked missing.
 */

/** Stand-ins used only while a timing setting is blank. Each use is reported in Plan.assumptions. */
export const STAND_INS = {
  /** Minutes per driveway, travel between driveways included. Operators report roughly 1 to 8. */
  minPerDriveway: 3,
  /** Deepest snow one pass should take, cm. No maker publishes a limit, so this is a cautious company guess until measured. */
  blowerMaxDepthCm: { dry: 30, average: 25, wet: 15 } as Record<SnowType, number>,
  /** Hours on shift before the plan calls it too long. */
  maxShiftHours: 12,
  /** Minutes per walkway stop. */
  walkwayMinPerStop: 8,
  /** Extra minutes one on-call driveway adds to a route. */
  onCallMinPerStop: 6,
} as const;

const blankDepth = (): Record<SnowType, number | null> => ({ dry: null, average: null, wet: null });
const unit = (id: string, model: string, town: TownId): UnitConfig => ({
  id, model, town, blowerMaxDepthCm: blankDepth(), maxShiftHours: null, operatorCostCentsPerHour: null, fuelCostCentsPerHour: null,
});

/** The slots of the breakdown route set, in the order they are listed: Petawawa on two tractors, Pembroke on one. */
export const BREAKDOWN_SLOTS = ["PET-A", "PET-B", "PEM-1"];
/** The town each breakdown slot covers. */
export const BREAKDOWN_SLOT_TOWN: Record<string, TownId> = { "PET-A": "petawawa", "PET-B": "petawawa", "PEM-1": "pembroke" };

const SET_LABEL: Record<RouteSet, string> = { platinum: "Platinum only", gold_platinum: "Gold + Platinum", silver_bronze: "Silver + Bronze" };
const noStops = (): Record<Tier, number> => ({ platinum: 0, gold: 0, silver: 0, bronze: 0 });

function route(slot: string, town: TownId, set: RouteSet, breakdown: boolean): RouteConfig {
  const label = town === "pembroke" && set === "gold_platinum" ? "Gold" : SET_LABEL[set];
  return {
    id: `${slot}-${set}`.toLowerCase(), name: `${slot} ${label}`, slot, town, set, breakdown,
    stops: noStops(), km: 0, minPerDriveway: null, totalMinutes: null,
  };
}

/**
 * The route table before anyone has filled it in: the right routes for the
 * fleet, with no stops. Stop counts and distances come from the owner (typed
 * in, or a CSV import), never from this file.
 */
export function blankRoutes(): RouteConfig[] {
  const out: RouteConfig[] = [];
  for (const slot of ["TR1", "TR2", "TR3"]) {
    for (const set of ["platinum", "gold_platinum", "silver_bronze"] as RouteSet[]) out.push(route(slot, "petawawa", set, false));
  }
  // Pembroke has no Platinum: Gold is the top tier there.
  for (const set of ["gold_platinum", "silver_bronze"] as RouteSet[]) out.push(route("TR5M", "pembroke", set, false));
  // Breakdown set: Petawawa on two tractors, Pembroke on one.
  for (const slot of ["PET-A", "PET-B"]) {
    for (const set of ["platinum", "gold_platinum", "silver_bronze"] as RouteSet[]) out.push(route(slot, "petawawa", set, true));
  }
  for (const set of ["gold_platinum", "silver_bronze"] as RouteSet[]) out.push(route("PEM-1", "pembroke", set, true));
  return out;
}

export function blankWalkways(): WalkwayRoute[] {
  return [
    { id: "walk-petawawa", name: "Petawawa walkways", town: "petawawa", stops: 0, minPerStop: null, totalMinutes: null },
    { id: "walk-pembroke", name: "Pembroke walkways", town: "pembroke", stops: 0, minPerStop: null, totalMinutes: null },
  ];
}

export const DEFAULT_CONFIG: Config = {
  timezone: "America/Toronto",
  // The public business address, the same one the website shows (lib/site.ts).
  yard: { address: "45 Water Tower Road, Petawawa" },
  towns: {
    petawawa: { name: "Petawawa", lat: 45.8968, lon: -77.2829, travelFromYardMin: 0 },
    // TR5M leaves from the Petawawa yard: the drive to Pembroke is part of its night. Stand-in until timed.
    pembroke: { name: "Pembroke", lat: 45.8263, lon: -77.1108, travelFromYardMin: 25 },
  },
  tiers: {
    platinum: { triggerCm: 3, towns: ["petawawa"], passes: 2, nightPass: true, priority: 1, confirmed: false },
    gold: { triggerCm: 5, towns: ["petawawa", "pembroke"], passes: 2, nightPass: true, priority: 2, confirmed: true },
    silver: { triggerCm: 5, towns: ["petawawa", "pembroke"], passes: 1, nightPass: false, priority: 3, confirmed: true },
    bronze: { triggerCm: 5, towns: ["petawawa", "pembroke"], passes: 1, nightPass: false, priority: 4, confirmed: true },
  },
  rules: {
    clearBy: "07:00",
    nightWindow: { start: "02:00", end: "07:00" },
    bufferMin: 30,
    reportBeforeRollMin: 30,
    quietHours: { start: "23:00", end: "07:00" },
    mergeGapHours: 3,
    minEventCm: 0.5,
    heavyCm: 15,
    longEventHours: 12,
    imminentHours: 12,
    horizonHours: 48,
    followUpHours: 48,
    restHours: 8,
    hardShiftCapHours: 13,
    secondCrewGapHours: 24,
    snowType: { dryAtOrBelowC: -7, wetAtOrAboveC: -2, drySlr: 14, wetSlr: 9 },
    liquidToSnow: {
      bands: [{ atOrAboveC: -1, ratio: 7 }, { atOrAboveC: -4, ratio: 10 }, { atOrAboveC: -10, ratio: 13 }],
      coldestRatio: 16,
      rainFreezesAtOrBelowC: 0,
    },
    drift: { gustKph: 40, likelyGustKph: 50, types: ["dry"], minCm: 5 },
    ice: { freezingRainMm: 0.2, minHourlyMm: 0.1, rainOnSnowMm: 2, refreezeWithinHours: 12, saltWorksDownToC: -10 },
    ridge: { cityPlowHoursAfterEnd: { petawawa: 8, pembroke: 8 }, lateAfterHours: 16 },
    confidence: { disagreeCm: 3, disagreeShare: 0.3, singleSourceBand: 0.35 },
    pull: { normalMin: 180, nearEventMin: 60, nearEventHours: 12 },
    materialStartShiftMin: 30,
    shadowEvents: 3,
    routeSpeedKph: 25,
    saltSeasonStart: "08-01",
  },
  units: [
    unit("TR1", "John Deere 4066R, rear inverted blower", "petawawa"),
    unit("TR2", "John Deere 4066R, rear inverted blower", "petawawa"),
    unit("TR3", "John Deere 4066R, rear inverted blower", "petawawa"),
    unit("TR5M", "John Deere 5100M, rear inverted blower", "pembroke"),
  ],
  routes: blankRoutes(),
  walkways: { routes: blankWalkways(), startAfterRollMin: 30, triggerCm: 5, maxShiftHours: null, costCentsPerHour: null, crewSize: null },
  money: {
    onCall: {
      preEventLowCents: 3000,
      preEventHighCents: 5000,
      duringFromCents: 5000,
      sizeFactor: { one_car: null, two_car: null, three_plus: null, long_rural: null },
      openHoursBefore: 24,
      minPerStop: null,
    },
    salt: { priceCentsPerApplication: null, costCentsPerApplication: null },
  },
};

/** All driveways on a route. */
export function routeStops(r: RouteConfig): number {
  return r.stops.platinum + r.stops.gold + r.stops.silver + r.stops.bronze;
}

/**
 * Minutes to run a route, yard to yard. The owner's own total wins. Without
 * it: driveways x minutes each, plus the road distance at the route speed,
 * plus the drive from the yard and back for a town that is not the yard's.
 * `extraStops` adds on-call driveways.
 */
export function routeMinutes(r: RouteConfig, config: Config, extraStops = 0): number {
  const onCallMin = extraStops * (config.money.onCall.minPerStop ?? STAND_INS.onCallMinPerStop);
  if (r.totalMinutes != null) return Math.round(r.totalMinutes + onCallMin);
  const per = r.minPerDriveway ?? STAND_INS.minPerDriveway;
  const road = config.rules.routeSpeedKph > 0 ? (r.km / config.rules.routeSpeedKph) * 60 : 0;
  const travel = 2 * (config.towns[r.town]?.travelFromYardMin ?? 0);
  return Math.round(routeStops(r) * per + road + travel + onCallMin);
}

export function walkwayMinutes(w: WalkwayRoute): number {
  if (w.totalMinutes != null) return Math.round(w.totalMinutes);
  return Math.round(w.stops * (w.minPerStop ?? STAND_INS.walkwayMinPerStop));
}

/** Deepest snow one pass should take for this unit and snow type, cm. */
export function depthLimitCm(u: UnitConfig, type: SnowType): number {
  return u.blowerMaxDepthCm[type] ?? STAND_INS.blowerMaxDepthCm[type];
}

/** Hours on shift before the plan calls it too long, never past the hard cap. */
export function shiftLimitHours(u: { maxShiftHours: number | null }, config: Config): number {
  return Math.min(u.maxShiftHours ?? STAND_INS.maxShiftHours, config.rules.hardShiftCapHours);
}

/**
 * Every stand-in and every unconfirmed number the plan leans on, in plain
 * words, so nobody mistakes a placeholder for a measured value. Money gaps are
 * listed too: they are not guessed, only named.
 */
export function listAssumptions(config: Config): string[] {
  const out: string[] = [];
  for (const tier of Object.keys(config.tiers) as Tier[]) {
    const t = config.tiers[tier];
    if (!t.confirmed) out.push(`${cap(tier)} trigger of ${t.triggerCm} cm is not confirmed yet.`);
  }
  const live = config.routes.filter((r) => !r.breakdown);
  if (live.every((r) => routeStops(r) === 0 && r.totalMinutes == null)) {
    out.push("No routes have stops or times yet: every route counts as 0 minutes until the route table is filled in.");
  } else {
    const noPace = config.routes.filter((r) => routeStops(r) > 0 && r.totalMinutes == null && r.minPerDriveway == null);
    if (noPace.length > 0) out.push(`${noPace.length} route${noPace.length === 1 ? "" : "s"} have no minutes per driveway: using ${STAND_INS.minPerDriveway} minutes each.`);
  }
  const breakdown = config.routes.filter((r) => r.breakdown);
  if (breakdown.length > 0 && breakdown.every((r) => routeStops(r) === 0 && r.totalMinutes == null)) {
    out.push("The breakdown route set is empty: a breakdown replan cannot be timed until it is filled in.");
  }
  for (const u of config.units) {
    const blank = (["dry", "average", "wet"] as SnowType[]).filter((s) => u.blowerMaxDepthCm[s] == null);
    if (blank.length > 0) {
      out.push(`${u.id} has no blower depth limit for ${blank.join(", ")} snow: using ${blank.map((s) => `${STAND_INS.blowerMaxDepthCm[s]} cm`).join(", ")}.`);
    }
    if (u.maxShiftHours == null) out.push(`${u.id} has no shift limit: using ${STAND_INS.maxShiftHours} hours.`);
    if (u.operatorCostCentsPerHour == null) out.push(`${u.id} has no operator cost per hour: left out of the event cost.`);
    if (u.fuelCostCentsPerHour == null) out.push(`${u.id} has no fuel cost per hour: left out of the event cost.`);
  }
  for (const w of config.walkways.routes) {
    if (w.stops > 0 && w.totalMinutes == null && w.minPerStop == null) out.push(`${w.name} has no minutes per stop: using ${STAND_INS.walkwayMinPerStop} minutes each.`);
  }
  if (config.walkways.costCentsPerHour == null) out.push("The shovelling crew has no cost per hour: left out of the event cost.");
  if (config.money.onCall.minPerStop == null) out.push(`On-call stops have no minutes each: using ${STAND_INS.onCallMinPerStop} minutes.`);
  if (Object.values(config.money.onCall.sizeFactor).some((v) => v == null)) out.push("On-call driveway size factors are blank: on-call prices use the base price for every size.");
  if (config.money.salt.priceCentsPerApplication == null) out.push("Salt has no price per application: salt revenue is left out.");
  if (config.money.salt.costCentsPerApplication == null) out.push("Salt has no cost per application: salt cost is left out.");
  return out;
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** A deep copy, so callers can edit a config without touching the defaults. */
export function cloneConfig(c: Config): Config {
  return JSON.parse(JSON.stringify(c)) as Config;
}
