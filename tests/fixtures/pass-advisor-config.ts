/**
 * A made-up Scout setup for tests. Every stop count, minute and price here is
 * invented: none of it is real route or customer data.
 *
 * Route minutes at a glance (yard to yard):
 *   Normal night, Petawawa        Platinum   Gold + Platinum   Silver + Bronze
 *     TR1                            60           180               150
 *     TR2                            50           200               160
 *     TR3                            45           210               170
 *   Normal night, Pembroke (TR5M): Gold 218, Silver + Bronze 226. Both are
 *     worked out from stops, km and the 25 minute drive from the yard and back.
 *   Breakdown set: PET-A 80 / 280 / 240, PET-B 75 / 270 / 230, PEM-1 218 / 226.
 */
import { DEFAULT_CONFIG, cloneConfig } from "../../lib/pass-advisor/defaults";
import { HOUR, atLocal, localParts, localYmd } from "../../lib/pass-advisor/time";
import type {
  Config, OnCallBooking, PlanInput, RouteConfig, RouteSet, SnowEvent, Tier, TownId, TownOutlook,
} from "../../lib/pass-advisor/types";

export const TZ = "America/Toronto";

/** A local wall-clock time in the test time zone, as UTC ms: at("2027-01-12", "21:00"). */
export function at(ymd: string, clock: string): number {
  return atLocal(ymd, clock, TZ);
}

type RouteFill = { stops: Partial<Record<Tier, number>>; totalMinutes?: number; km?: number; minPerDriveway?: number };

const ROUTE_FILL: Record<string, Partial<Record<RouteSet, RouteFill>>> = {
  TR1: {
    platinum: { stops: { platinum: 12 }, totalMinutes: 60 },
    gold_platinum: { stops: { platinum: 12, gold: 30 }, totalMinutes: 180 },
    silver_bronze: { stops: { silver: 25, bronze: 20 }, totalMinutes: 150 },
  },
  TR2: {
    platinum: { stops: { platinum: 10 }, totalMinutes: 50 },
    gold_platinum: { stops: { platinum: 10, gold: 34 }, totalMinutes: 200 },
    silver_bronze: { stops: { silver: 28, bronze: 18 }, totalMinutes: 160 },
  },
  TR3: {
    platinum: { stops: { platinum: 8 }, totalMinutes: 45 },
    gold_platinum: { stops: { platinum: 8, gold: 36 }, totalMinutes: 210 },
    silver_bronze: { stops: { silver: 30, bronze: 22 }, totalMinutes: 170 },
  },
  // Pembroke has no total: 30 stops x 4 min + 20 km at 25 km/h (48 min) + 2 x 25 min from the yard = 218.
  TR5M: {
    gold_platinum: { stops: { gold: 30 }, km: 20, minPerDriveway: 4 },
    silver_bronze: { stops: { silver: 20, bronze: 15 }, km: 15, minPerDriveway: 4 },
  },
  "PET-A": {
    platinum: { stops: { platinum: 15 }, totalMinutes: 80 },
    gold_platinum: { stops: { platinum: 15, gold: 50 }, totalMinutes: 280 },
    silver_bronze: { stops: { silver: 42, bronze: 30 }, totalMinutes: 240 },
  },
  "PET-B": {
    platinum: { stops: { platinum: 15 }, totalMinutes: 75 },
    gold_platinum: { stops: { platinum: 15, gold: 50 }, totalMinutes: 270 },
    silver_bronze: { stops: { silver: 41, bronze: 30 }, totalMinutes: 230 },
  },
  "PEM-1": {
    gold_platinum: { stops: { gold: 30 }, km: 20, minPerDriveway: 4 },
    silver_bronze: { stops: { silver: 20, bronze: 15 }, km: 15, minPerDriveway: 4 },
  },
};

function fillRoute(r: RouteConfig): RouteConfig {
  const fill = ROUTE_FILL[r.slot]?.[r.set];
  if (!fill) return r;
  return {
    ...r,
    stops: { platinum: 0, gold: 0, silver: 0, bronze: 0, ...fill.stops },
    km: fill.km ?? 0,
    minPerDriveway: fill.minPerDriveway ?? null,
    totalMinutes: fill.totalMinutes ?? null,
  };
}

/** The test setup: every route timed, every price filled in. Tests blank out what they need to. */
export function makeConfig(): Config {
  const c = cloneConfig(DEFAULT_CONFIG);
  c.timezone = TZ;
  c.yard.address = "1 Example Yard Road, Testville";
  c.routes = c.routes.map(fillRoute);
  for (const u of c.units) {
    u.maxShiftHours = 12;
    u.operatorCostCentsPerHour = 3000;
    u.fuelCostCentsPerHour = 1500;
  }
  c.walkways.routes = [
    { id: "walk-petawawa", name: "Petawawa walkways", town: "petawawa", stops: 20, minPerStop: null, totalMinutes: 160 },
    { id: "walk-pembroke", name: "Pembroke walkways", town: "pembroke", stops: 10, minPerStop: 9, totalMinutes: null },
  ];
  c.walkways.maxShiftHours = 10;
  c.walkways.costCentsPerHour = 2500;
  c.walkways.crewSize = 2;
  c.money.onCall.sizeFactor = { one_car: 1, two_car: 1.2, three_plus: 1.5, long_rural: 2 };
  c.money.onCall.minPerStop = 6;
  c.money.salt = { priceCentsPerApplication: 2500, costCentsPerApplication: 600 };
  return c;
}

export type EventSpec = {
  town?: TownId;
  /** Start of the first snowing hour. */
  startAt: number;
  /** Snow in each hour from startAt, cm. */
  hourlyCm: number[];
  /** Used to work out how much has fallen already. Leave out for an event that has not started. */
  now?: number;
  planCm?: number;
  totalCm?: SnowEvent["totalCm"];
  snowType?: SnowEvent["snowType"];
  wind?: Partial<SnowEvent["wind"]>;
  ice?: Partial<SnowEvent["ice"]>;
  temp?: Partial<SnowEvent["temp"]>;
  followUp?: Partial<SnowEvent["followUp"]>;
  disagree?: boolean;
  sources?: SnowEvent["sources"];
  confidence?: SnowEvent["confidence"];
};

const round1 = (n: number) => Math.round(n * 10) / 10;

/** A hand-built snow event: give it a start and the snow hour by hour, override the rest. */
export function makeEvent(spec: EventSpec): SnowEvent {
  const town = spec.town ?? "petawawa";
  const hourly = spec.hourlyCm.map((cm, i) => ({ t: spec.startAt + i * HOUR, cm }));
  const endAt = spec.startAt + hourly.length * HOUR;
  const sum = round1(spec.hourlyCm.reduce((a, b) => a + b, 0));
  const now = spec.now ?? spec.startAt - HOUR;
  let fallen = 0;
  for (const h of hourly) fallen += h.cm * Math.min(1, Math.max(0, (now - h.t) / HOUR));
  const planCm = spec.planCm ?? sum;
  const peak = Math.max(0, ...spec.hourlyCm);
  const start = localParts(spec.startAt, TZ);
  return {
    id: `${town}:${localYmd(spec.startAt, TZ)}T${String(start.hour).padStart(2, "0")}`,
    town,
    startAt: spec.startAt,
    endAt,
    durationHours: hourly.length,
    ongoing: now >= spec.startAt && now < endAt,
    totalCm: spec.totalCm ?? { low: round1(sum * 0.9), likely: sum, high: round1(sum * 1.1) },
    planCm,
    planBasis: "Test event: the likely total.",
    fallenCm: round1(fallen),
    toGoCm: round1(Math.max(0, planCm - fallen)),
    peakRateCmH: peak,
    peakAt: peak > 0 ? spec.startAt + spec.hourlyCm.indexOf(peak) * HOUR : null,
    snowType: spec.snowType ?? "average",
    slr: null,
    meanTempC: -6,
    wind: { maxWindKph: 15, maxGustKph: 25, drift: "none", windDropsAt: null, ...spec.wind },
    ice: {
      freezingRainMm: 0, icePelletsMm: 0, freezingRainStartAt: null, freezingRainEndAt: null,
      rainOnSnowMm: 0, changeover: false, ...spec.ice,
    },
    temp: { trend: "steady", minC: -8, maxC: -3, flashFreezeAt: null, refreezeAt: null, ...spec.temp },
    followUp: { likely: false, chancePct: 0, startAt: null, gapHours: null, cm: null, ...spec.followUp },
    sources: spec.sources ?? [
      { source: "test-a", label: "Test source A", primary: true, totalCm: sum },
      { source: "test-b", label: "Test source B", primary: false, totalCm: sum },
    ],
    disagree: spec.disagree ?? false,
    spreadCm: 0,
    confidence: spec.confidence ?? { score: 80, level: "high", reasons: ["Both test sources agree."] },
    measured: null,
    hourly,
  };
}

/** A town outlook around some events. With no events it still has two sources, both showing nothing. */
export function makeOutlook(town: TownId, events: SnowEvent[] = [], over: Partial<TownOutlook> = {}): TownOutlook {
  return {
    town,
    events,
    alerts: [],
    sourcesUsed: [
      { source: "test-a", label: "Test source A", primary: true, fetchedAt: 0, ageMinutes: 20 },
      { source: "test-b", label: "Test source B", primary: false, fetchedAt: 0, ageMinutes: 45 },
    ],
    missingSecondOpinion: false,
    windows: [],
    standaloneIce: null,
    ...over,
  };
}

export type InputSpec = {
  now: number;
  config?: Config;
  petawawa?: SnowEvent[] | TownOutlook;
  pembroke?: SnowEvent[] | TownOutlook;
  down?: string[];
  donePassIds?: string[];
  onCall?: OnCallBooking[];
  saltCustomers?: Record<TownId, number>;
};

/** Everything buildPlan needs, with quiet defaults: no units down, nothing done, no on-call, no salt customers. */
export function makeInput(spec: InputSpec): PlanInput {
  const outlook = (town: TownId, v: SnowEvent[] | TownOutlook | undefined): TownOutlook =>
    v == null ? makeOutlook(town) : Array.isArray(v) ? makeOutlook(town, v) : v;
  return {
    now: spec.now,
    config: spec.config ?? makeConfig(),
    outlooks: { petawawa: outlook("petawawa", spec.petawawa), pembroke: outlook("pembroke", spec.pembroke) },
    down: spec.down ?? [],
    donePassIds: spec.donePassIds ?? [],
    onCall: spec.onCall ?? [],
    saltCustomers: spec.saltCustomers ?? { petawawa: 0, pembroke: 0 },
  };
}
