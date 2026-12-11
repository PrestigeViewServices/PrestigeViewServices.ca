/**
 * Scout (the snow event advisor): every shape the rules engine reads and writes.
 *
 * RULES FIRST, AI SECOND. Everything in this folder that is not under
 * `server/` is plain TypeScript with no imports from outside the folder: no
 * database, no network, no clock. Same inputs, same answer, every run. The AI
 * layer (server/ai.ts) only puts a finished Plan into plain words.
 *
 * Conventions:
 *  - Times are UTC milliseconds (number). Local wall-clock work goes through
 *    time.ts, in the company time zone.
 *  - Snow is centimetres, liquid is millimetres, wind is km/h, money is
 *    integer CAD cents.
 *  - A value the owner has not filled in yet is `null`. The engine then uses
 *    the stand-in from defaults.ts and says so in `Plan.assumptions`.
 */

export type TownId = "petawawa" | "pembroke";
export type Tier = "platinum" | "gold" | "silver" | "bronze";
export type SnowType = "dry" | "average" | "wet";
export type Status = "GO" | "STANDBY" | "STAND_DOWN";
/** happening: snow is falling now. imminent: starts inside the next 12 hours. watch: 12 to 48 hours out. clear: nothing to plan. */
export type Phase = "happening" | "imminent" | "watch" | "clear";
export type Level = "high" | "medium" | "low";

export const TOWNS: TownId[] = ["petawawa", "pembroke"];
export const TIERS: Tier[] = ["platinum", "gold", "silver", "bronze"];

// ---------------------------------------------------------------------------
// Weather in
// ---------------------------------------------------------------------------

/** One forecast hour from one source, already converted to our units. */
export type HourPoint = {
  /** Start of the hour, UTC ms. */
  t: number;
  tempC: number | null;
  /** Snow that falls in this hour, cm. */
  snowCm: number;
  /** Plain rain in this hour, mm. */
  rainMm: number;
  /** Freezing rain in this hour, mm of liquid. */
  freezingRainMm: number;
  /** Ice pellets in this hour, mm of liquid. */
  icePelletsMm: number;
  /** All precipitation as liquid, mm. Null when the source does not give it. */
  precipMm: number | null;
  windKph: number | null;
  gustKph: number | null;
};

/** One pull of one source for one town. */
export type SourceSeries = {
  /** Stable key, e.g. "eccc-hrdps" or "ecmwf". */
  source: string;
  /** Name shown to people, e.g. "Environment Canada HRDPS". */
  label: string;
  /** true for the Environment Canada family, false for the independent second opinion. */
  primary: boolean;
  town: TownId;
  fetchedAt: number;
  /** When the model run started, if the source says. */
  modelRunAt: number | null;
  hours: HourPoint[];
};

/** A public alert in force or issued for a town. */
export type WeatherAlert = {
  town: TownId;
  /** e.g. "snowfall", "winter_storm", "freezing_rain", "snow_squall", "flash_freeze", "blowing_snow", "other". */
  kind: string;
  /** e.g. "warning", "advisory", "watch", "statement", or the colour ECCC gives. */
  severity: string;
  headline: string;
  onsetAt: number | null;
  expiresAt: number | null;
};

/** A snow depth the dispatcher measured at the yard. Measured always beats forecast. */
export type Measurement = {
  town: TownId;
  at: number;
  /**
   * The TOTAL new snow since the event began, cm: the full depth on a spot nobody has cleared. Never the depth
   * since the last pass. A later measurement in the same event that reads lower does not bring the total down.
   */
  cm: number;
  note?: string;
};

/** The public forecast in words, as Environment Canada writes it. Shown as is, never used for arithmetic. */
export type OfficialForecast = {
  town: TownId;
  issuedAt: number | null;
  /** "Tonight", "Friday" and so on, with the forecaster's sentence. */
  periods: { name: string; text: string }[];
  /** Hour by hour conditions in words ("Snow", "Freezing rain"), used to tell freezing rain and ice pellets from plain rain. */
  hourly: { t: number; condition: string; tempC: number | null }[];
};

/** The latest reading from the nearest weather station. */
export type Observation = {
  station: string;
  at: number;
  tempC: number | null;
  windKph: number | null;
  gustKph: number | null;
  /** Total snow on the ground at the station, cm. */
  snowDepthCm: number | null;
};

/** One request to one weather source: what came back, and how it went. Every pull is logged. */
export type PullResult = {
  /** "open-meteo", "eccc-citypage", "eccc-alerts", "eccc-swob". */
  feed: string;
  town: TownId | "all";
  ok: boolean;
  status: number | null;
  ms: number;
  fetchedAt: number;
  error: string | null;
  series: SourceSeries[];
  alerts: WeatherAlert[];
  official: OfficialForecast | null;
  observation: Observation | null;
};

// ---------------------------------------------------------------------------
// The event outlook the weather half hands to the pass engine
// ---------------------------------------------------------------------------

export type Range = { low: number; likely: number; high: number };

export type SnowEvent = {
  /** Stable for the same storm across runs: town + the local day and hour it starts, e.g. "petawawa:2027-01-12T21". */
  id: string;
  town: TownId;
  startAt: number;
  /** End of the last snowing hour. */
  endAt: number;
  durationHours: number;
  /** now is inside the event. */
  ongoing: boolean;
  /** Whole-event total. */
  totalCm: Range;
  /** The one number the plan is built on. Likely, or the higher source when the sources disagree, or measured plus what is still to come. */
  planCm: number;
  /** One line: why planCm is what it is. */
  planBasis: string;
  /** Fallen by `now` on the plan basis. */
  fallenCm: number;
  /** Still to fall after `now` on the plan basis. */
  toGoCm: number;
  peakRateCmH: number;
  peakAt: number | null;
  snowType: SnowType;
  /** Snow to liquid ratio (cm of snow per cm of water), when it can be worked out. */
  slr: number | null;
  /** Snowfall-weighted mean temperature through the event. */
  meanTempC: number | null;
  wind: {
    maxWindKph: number | null;
    maxGustKph: number | null;
    drift: "none" | "possible" | "likely";
    /** First hour after the peak when gusts fall back under the drift threshold. */
    windDropsAt: number | null;
  };
  ice: {
    freezingRainMm: number;
    icePelletsMm: number;
    freezingRainStartAt: number | null;
    freezingRainEndAt: number | null;
    /** Rain falling on new snow during or within 12 hours after the event, mm. */
    rainOnSnowMm: number;
    /** Snow changes over to rain or freezing rain inside the event. */
    changeover: boolean;
  };
  temp: {
    /** Over the 48 hours from now. */
    trend: "falling" | "steady" | "rising";
    minC: number | null;
    maxC: number | null;
    /** A fast drop through freezing with wet ground: first hour at or below 0 after rain or melt. */
    flashFreezeAt: number | null;
    /** First hour back at or below freezing after a thaw or rain, looked for until `ice.refreezeWithinHours` after the event ends. */
    refreezeAt: number | null;
  };
  followUp: {
    /** A second event that reaches a trigger, starting within 48 hours of this one ending. */
    likely: boolean;
    /** 0 to 100, from how many sources show it and how big it is. */
    chancePct: number;
    startAt: number | null;
    gapHours: number | null;
    cm: number | null;
  };
  /** Each source's own total for this event. */
  sources: { source: string; label: string; primary: boolean; totalCm: number }[];
  disagree: boolean;
  spreadCm: number;
  confidence: { score: number; level: Level; reasons: string[] };
  measured: { cm: number; at: number } | null;
  /** Hour by hour snowfall on the plan basis, to 2 decimals. Storm pacing reads this. In the hour of a yard measurement the value mixes measured and forecast snow. */
  hourly: { t: number; cm: number }[];
};

/** Everything the weather half knows about one town for the next 48 hours. */
export type TownOutlook = {
  town: TownId;
  /** Events in time order. Trace snow under the minimum is not an event. */
  events: SnowEvent[];
  alerts: WeatherAlert[];
  /** Which sources were used, how old each is, and whether one was missing. */
  sourcesUsed: { source: string; label: string; primary: boolean; fetchedAt: number; ageMinutes: number }[];
  missingSecondOpinion: boolean;
  /** Next 24 and 24 to 48 hours at a glance (for the dispatch sheet). */
  windows: { label: "next24" | "next48"; snowCm: Range; rainMm: number; freezingRainMm: number; minC: number | null; maxC: number | null; maxGustKph: number | null }[];
  /** Freezing rain that is not tied to a snow event, with the refreeze that follows it when there is one. */
  standaloneIce: { freezingRainMm: number; startAt: number | null; refreezeAt: number | null } | null;
};

// ---------------------------------------------------------------------------
// Config: every rule the owner can edit. Nothing here is hard coded in the engine.
// ---------------------------------------------------------------------------

export type TierRule = {
  /** Depth that triggers service, cm. */
  triggerCm: number;
  /** Towns where this tier is sold. */
  towns: TownId[];
  /** Normal passes per event. */
  passes: number;
  /** Gets the overnight pass so the driveway is clear by the morning deadline. */
  nightPass: boolean;
  /** 1 is served first. */
  priority: number;
  /** false while the owner still has to confirm the number (shown as CONFIRM in the app). */
  confirmed: boolean;
};

export type UnitConfig = {
  /** "TR1", "TR2", "TR3", "TR5M". */
  id: string;
  model: string;
  /** Home town on a normal night. */
  town: TownId;
  /** Deepest snow one pass should take, by snow type, cm. Null until the owner fills it in. */
  blowerMaxDepthCm: Record<SnowType, number | null>;
  maxShiftHours: number | null;
  operatorCostCentsPerHour: number | null;
  fuelCostCentsPerHour: number | null;
};

export type RouteSet = "platinum" | "gold_platinum" | "silver_bronze";

export type RouteConfig = {
  id: string;
  /** e.g. "TR1 Gold + Platinum". */
  name: string;
  /**
   * Who drives it. On a normal night a unit id ("TR1"). In the breakdown set a
   * slot: "PET-A", "PET-B" (Petawawa on two tractors) or "PEM-1" (Pembroke on one).
   */
  slot: string;
  town: TownId;
  set: RouteSet;
  breakdown: boolean;
  /** Driveways on the route, by tier. */
  stops: Record<Tier, number>;
  km: number;
  /** Null until measured or filled in. */
  minPerDriveway: number | null;
  /** Whole route, yard to yard. When set it wins over the estimate. */
  totalMinutes: number | null;
};

export type WalkwayRoute = {
  id: string;
  name: string;
  town: TownId;
  stops: number;
  minPerStop: number | null;
  totalMinutes: number | null;
};

export type Config = {
  timezone: string;
  yard: { address: string };
  towns: Record<TownId, { name: string; lat: number; lon: number; travelFromYardMin: number }>;
  tiers: Record<Tier, TierRule>;
  rules: {
    /** Gold and Platinum clear by this local time, "07:00". */
    clearBy: string;
    /** Overnight first passes run inside this local window. */
    nightWindow: { start: string; end: string };
    /** Slack between planned finish and the deadline, minutes. */
    bufferMin: number;
    /** Operators report to the yard this many minutes before wheels roll. */
    reportBeforeRollMin: number;
    /** No customer messages inside this local window. */
    quietHours: { start: string; end: string };
    /** Snow hours with this many dry hours or fewer between them are one event. */
    mergeGapHours: number;
    /** Less than this in total is not an event at all, cm. */
    minEventCm: number;
    /** At or above this the event is heavy: passes as often as the fleet can manage, then a full cleanup. */
    heavyCm: number;
    /** At or above this many hours the event is long and gets paced passes. */
    longEventHours: number;
    /** Start getting ready when an event is this close, hours. */
    imminentHours: number;
    /** How far ahead Scout looks, hours. */
    horizonHours: number;
    /** A second event inside this many hours of the first one ending is a follow-up. */
    followUpHours: number;
    /** Hours of rest an operator needs between shifts. */
    restHours: number;
    /** Nobody is planned past this many hours in one day, whatever the unit setting says. */
    hardShiftCapHours: number;
    /** A follow-up event starting within this many hours of the first one ending calls for a second crew. Further out it is a rest call. */
    secondCrewGapHours: number;
    snowType: {
      /** Mean temperature at or below this is dry powder. */
      dryAtOrBelowC: number;
      /** Mean temperature at or above this is wet and heavy. */
      wetAtOrAboveC: number;
      /** Snow to liquid ratio at or above this is dry, at or below wetSlr is wet, when the ratio is known. */
      drySlr: number;
      wetSlr: number;
    };
    /**
     * Turning water into snow depth. Some sources give snowfall at one fixed
     * ratio whatever the temperature, which reads low on a cold night, so the
     * weather adapters take the water amount and apply this table instead.
     */
    liquidToSnow: {
      /** Warmest band first: at or above this temperature, 1 mm of water is `ratio` mm of snow. */
      bands: { atOrAboveC: number; ratio: number }[];
      /** Colder than every band. */
      coldestRatio: number;
      /** Rain at or below this air temperature is counted as freezing rain. */
      rainFreezesAtOrBelowC: number;
    };
    drift: {
      /** Gusts at or above this move dry snow. */
      gustKph: number;
      /** Gusts at or above this make drifting likely rather than possible. */
      likelyGustKph: number;
      /** Only snow of these types drifts. */
      types: SnowType[];
      minCm: number;
    };
    ice: {
      /** Freezing rain at or above this calls for salt, mm. */
      freezingRainMm: number;
      /**
       * The least rain in one hour, at or below the freezing-rain temperature, that counts as freezing rain, mm.
       * Less than this in an hour is a trace of drizzle and is left out, so traces cannot add up to a salt call.
       */
      minHourlyMm: number;
      /** Rain on new snow at or above this means slush, mm. */
      rainOnSnowMm: number;
      /** A refreeze within this many hours of a pass calls for salt. */
      refreezeWithinHours: number;
      /** Rock salt stops working well below this temperature: the plan then says to use treated salt or grit. */
      saltWorksDownToC: number;
    };
    ridge: {
      /** The town usually finishes residential streets this many hours after the snow ends. */
      cityPlowHoursAfterEnd: Record<TownId, number>;
      /** Past this many hours the city is late and a ridge return pass is flagged. */
      lateAfterHours: number;
    };
    confidence: {
      /** Sources this far apart disagree, cm. */
      disagreeCm: number;
      /** ...and at least this share of the larger total, 0 to 1. */
      disagreeShare: number;
      /** Width of the low to high band around likely when only one source is in, share of likely. */
      singleSourceBand: number;
    };
    /** How often to pull the weather: every `normalMin` minutes, and every `nearEventMin` once an event is within `nearEventHours`. */
    pull: { normalMin: number; nearEventMin: number; nearEventHours: number };
    /** A new forecast that moves the first start time by at least this many minutes is a material change. */
    materialStartShiftMin: number;
    /** The first this many events run in shadow mode: plan and compare only, no approve. */
    shadowEvents: number;
    /** Average road speed between driveways when a route has no total minutes, km/h. */
    routeSpeedKph: number;
    /**
     * The day the winter season starts, as "MM-DD" in the company time zone. A salt add-on reservation made on or
     * after the most recent such day counts for this winter's salt list. Older ones are last winter's.
     */
    saltSeasonStart: string;
  };
  units: UnitConfig[];
  routes: RouteConfig[];
  walkways: {
    routes: WalkwayRoute[];
    /** Shovellers start this many minutes after the tractors roll, so walkways are done after the driveway is open. */
    startAfterRollMin: number;
    triggerCm: number;
    maxShiftHours: number | null;
    costCentsPerHour: number | null;
    crewSize: number | null;
  };
  money: {
    onCall: {
      /** Booked before the event: price band, cents. */
      preEventLowCents: number;
      preEventHighCents: number;
      /** Booked while crews are out: from this price, cents. */
      duringFromCents: number;
      /** Multiplier by driveway size. Null until filled in. */
      sizeFactor: Record<"one_car" | "two_car" | "three_plus" | "long_rural", number | null>;
      /** Open pre-event booking this many hours before the start. */
      openHoursBefore: number;
      /** Extra minutes one on-call stop adds to a route. */
      minPerStop: number | null;
    };
    salt: {
      /** What a salt add-on customer pays per application, cents. */
      priceCentsPerApplication: number | null;
      /** What one application costs us in material, cents. */
      costCentsPerApplication: number | null;
    };
  };
};

// ---------------------------------------------------------------------------
// What the dispatcher tells the engine about right now
// ---------------------------------------------------------------------------

export type OnCallBooking = { town: TownId; size: "one_car" | "two_car" | "three_plus" | "long_rural"; when: "pre" | "during" };

export type PlanInput = {
  now: number;
  config: Config;
  outlooks: Record<TownId, TownOutlook>;
  /** Units that are down. Any entry switches the plan to the breakdown route set. */
  down: string[];
  /** Passes already finished in the current event, by PlannedPass.id. They are kept as done, not planned again. */
  donePassIds: string[];
  /**
   * The roll time each pass was first planned for, by PlannedPass.id, in epoch milliseconds, kept by the storm record.
   * A pass whose pinned roll time is at or before `now` counts as started: it keeps that roll time and is not moved to
   * "now" or marked late just because time went by. A done pass keeps its pinned roll time too. Left out or empty:
   * every pass is planned from `now` as before.
   */
  pinnedRolls?: Record<string, number>;
  /** On-call stops already booked. */
  onCall: OnCallBooking[];
  /** How many customers have the salt add-on, by town. The names stay in the database; the engine only needs the count. */
  saltCustomers: Record<TownId, number>;
};

// ---------------------------------------------------------------------------
// The plan
// ---------------------------------------------------------------------------

export type Flag = {
  level: "info" | "warn" | "critical";
  /** Stable code for tests and for "what changed", e.g. "LATE_FOR_7AM", "HIGH_CROSSES_TRIGGER", "SOURCES_DISAGREE", "DRIFT", "FATIGUE". */
  code: string;
  /** What to know, one line. */
  text: string;
  /** Why, one line of reasoning with the numbers. */
  why: string;
  town?: TownId;
};

export type PassKind =
  | "platinum_only" // light event, Platinum only
  | "night" // Pass 1: Gold + Platinum, clear before the morning deadline
  | "priority" // Pass 1 on a daytime event: Gold + Platinum as soon as the trigger depth is reached
  | "storm" // paced pass during a heavy or long event
  | "main" // Pass 2: Silver + Bronze, then Gold + Platinum again, after the snow ends
  | "cleanup" // full cleanup after a heavy event
  | "ridge_return" // back for the city plow ridge
  | "drift_touchup" // after the wind drops
  | "slush_clear"; // clear slush before the freeze

export type RouteRun = {
  routeId: string;
  name: string;
  set: RouteSet;
  startAt: number;
  finishAt: number;
  minutes: number;
  stops: number;
};

export type UnitRun = {
  /** The tractor doing the work. */
  unit: string;
  /** The route slot it is covering (same as unit on a normal night). */
  slot: string;
  town: TownId;
  rollAt: number;
  finishAt: number;
  minutes: number;
  /** Routes in the order to run them. */
  routes: RouteRun[];
};

export type PlannedPass = {
  /** Stable: eventId + ":" + kind + ":" + sequence, e.g. "petawawa:2027-01-12T21:night:1". */
  id: string;
  town: TownId;
  eventId: string;
  seq: number;
  kind: PassKind;
  /** "Pass 1: Gold + Platinum night pass". */
  label: string;
  /** Why this pass exists, one line with the numbers. */
  reason: string;
  tiers: Tier[];
  /** Operators at the yard. */
  reportAt: number;
  /** Wheels rolling (first unit). */
  rollAt: number;
  /** Last unit finished. */
  finishAt: number;
  /** The promise this pass serves, if any (the morning deadline). */
  deadlineAt: number | null;
  /** Finishes after its deadline. */
  late: boolean;
  lateByMin: number;
  /** Snow on the ground when it rolls, on the plan basis, cm. */
  depthAtRollCm: number;
  snowStillFalling: boolean;
  done: boolean;
  units: UnitRun[];
};

export type TierCall = {
  tier: Tier;
  serviced: boolean;
  passes: number;
  triggerCm: number;
  /** One line: likely cm against the trigger. */
  reason: string;
  /** The high estimate crosses the trigger but the plan number does not. */
  highCrossesOnly: boolean;
};

export type SaltCall = {
  recommended: boolean;
  /** "freezing_rain" | "rain_on_snow" | "refreeze" | "flash_freeze". */
  causes: string[];
  /** Best time to apply. */
  applyAt: number | null;
  customers: number;
  reason: string;
  /** Slush has to be cleared before this time. */
  slushClearBy: number | null;
};

export type WalkwayRun = {
  routeId: string;
  name: string;
  town: TownId;
  serviced: boolean;
  reportAt: number | null;
  startAt: number | null;
  finishAt: number | null;
  minutes: number | null;
  stops: number;
  reason: string;
};

export type TownPlan = {
  town: TownId;
  status: Status;
  phase: Phase;
  /** One line a dispatcher can read at 3 a.m. */
  headline: string;
  statusReason: string;
  /** The event being planned (the first one that matters), or null when standing down. */
  event: SnowEvent | null;
  /** Later events inside the horizon, for awareness. */
  laterEvents: SnowEvent[];
  tiers: TierCall[];
  passes: PlannedPass[];
  salt: SaltCall;
  ridge: { cityPlowExpectedAt: number | null; returnPass: boolean; note: string };
  walkways: WalkwayRun[];
  /** How many on-call stops this town's routes can absorb without making Gold or Platinum late. */
  onCallCapacity: number;
  flags: Flag[];
  confidence: { score: number; level: Level; reasons: string[] };
};

export type ShiftPlan = {
  /** A unit id, or "shovel:<routeId>" for a shovelling crew. */
  who: string;
  town: TownId;
  reportAt: number;
  endAt: number;
  /** Working hours across the planned passes, breaks between passes left out. */
  hours: number;
  limitHours: number;
  overLimit: boolean;
};

export type CrewPlan = {
  shifts: ShiftPlan[];
  /** A second crew or a rest call is needed, and why. */
  secondCrew: { needed: boolean; reason: string };
};

export type Money = {
  /** False when a cost input is still blank: the numbers below then leave that part out and `missing` says which. */
  complete: boolean;
  missing: string[];
  operatorHours: number;
  operatorCostCents: number;
  fuelCostCents: number;
  walkwayCostCents: number;
  saltCostCents: number;
  totalCostCents: number;
  contractDriveways: number;
  costPerContractDrivewayCents: number;
  onCall: {
    openBookingAt: number | null;
    capacity: number;
    booked: number;
    /** Booked stops only, low and high. */
    bookedRevenueCents: { low: number; high: number };
    /** If every free slot sells, low and high. */
    potentialRevenueCents: { low: number; high: number };
    advice: string;
  };
  saltRevenueCents: number;
  /** On-call booked (low) plus salt revenue, less total cost. */
  netCents: number;
  paysForItself: boolean;
  verdict: string;
};

/** The few facts that decide whether a new plan is a material change from the last one. */
export type PlanSignature = {
  towns: Record<TownId, {
    status: Status;
    /** Every planned pass, done or not. */
    passCount: number;
    firstRollAt: number | null;
    planCm: number;
    /** Every planned pass with its start and whether it is done. Older saved signatures do not have it. */
    passes?: { id: string; rollAt: number; done: boolean }[];
  }>;
  breakdown: boolean;
  /**
   * When the plan was made, epoch milliseconds. It lets the comparison tell a pass that had already started (its roll
   * time had gone by when the next plan was made) from one that really moved. Older saved signatures do not have it.
   */
  madeAt?: number;
};

export type Plan = {
  generatedAt: number;
  /** Units down. Empty on a normal night. */
  down: string[];
  breakdown: boolean;
  towns: Record<TownId, TownPlan>;
  crew: CrewPlan;
  money: Money;
  /** Every stand-in value the engine had to use because a setting is still blank or unconfirmed. */
  assumptions: string[];
  signature: PlanSignature;
};

/** What changed between two runs, and whether the dispatcher should be alerted. */
export type PlanChange = {
  material: boolean;
  lines: string[];
};

// ---------------------------------------------------------------------------
// After the event
// ---------------------------------------------------------------------------

/** What the dispatcher logs about what was really done. */
export type ActualLog = {
  measuredCm: Record<TownId, number | null>;
  passes: { town: TownId; kind: PassKind | "other"; rollAt: number; finishAt: number; units: string[]; note?: string }[];
  /** Real minutes per route this event, by route id. */
  routeMinutes: Record<string, number>;
  /** When the last Gold or Platinum driveway was cleared, by town. */
  goldPlatinumClearAt: Record<TownId, number | null>;
  missedStops: number;
  complaints: number;
  damage: number;
  saltApplications: number;
  onCallRevenueCents: number;
  saltRevenueCents: number;
  notes?: string;
};

/** Plan against reality for one event. */
export type EventReview = {
  eventId: string;
  forecastCm: Record<TownId, number | null>;
  measuredCm: Record<TownId, number | null>;
  /** Forecast minus measured, cm. */
  forecastErrorCm: Record<TownId, number | null>;
  goldPlatinumBy7: Record<TownId, boolean | null>;
  differences: string[];
  costCents: number;
  revenueCents: number;
};

export type Scorecard = {
  events: number;
  /** Share of events with Gold and Platinum clear by the deadline, 0 to 100. Null with no data. */
  clearBy7Pct: number | null;
  /** Mean absolute forecast error, cm. */
  forecastMaeCm: number | null;
  avgCostCents: number | null;
  avgRevenueCents: number | null;
  missedStops: number;
  complaints: number;
  damage: number;
};
