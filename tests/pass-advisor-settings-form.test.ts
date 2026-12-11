/**
 * The Settings and Routes forms: what the page posts is read back into the
 * right place with the right type. Every number, name and price in this file
 * is made up.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CONFIG, STAND_INS, cloneConfig } from "../lib/pass-advisor/defaults";
import { validateConfig } from "../lib/pass-advisor/config-validate";
import { ROUTES_CSV_HEADER, parseRoutesCsv, routesToCsv } from "../lib/pass-advisor/routes-csv";
import type { Config, RouteConfig, UnitConfig } from "../lib/pass-advisor/types";
import {
  BREAKDOWN_SLOTS, ROUTES_CSV_EXAMPLE_ROW, SECTION_IDS, SETTINGS_SECTIONS,
  applyRouteForm, applyWalkwayForm, cleanNumber, isSectionId, mergeImportedRoutes, parseSection, problemMessage,
  removeRoute, removeWalkway, resetSection, routeFieldMap, routeTiming, sectionFieldMap, sectionFields, sectionToDo,
  slotChoices, walkwayFieldMap, walkwayTiming,
} from "../lib/pass-advisor/settings-form";
import type { Fields, SectionId } from "../lib/pass-advisor/settings-form";

const RENAME: Record<string, string> = { TR1: "T1", TR2: "T2", TR3: "T3", TR5M: "T5" };

const otherUnit = (id: string, n: number, town: UnitConfig["town"]): UnitConfig => ({
  id, model: `Made-up tractor ${n}`, town,
  blowerMaxDepthCm: { dry: 26 + n, average: 20 + n, wet: 10 + n },
  maxShiftHours: 9 + n / 2, operatorCostCentsPerHour: 3275 + n, fuelCostCentsPerHour: 1850 + 25 * n,
});

/**
 * A second, completely different setup: every setting outside the route table
 * differs from the starting settings, and every blank is filled in. Written
 * out in full so the compiler insists on every Config field being here.
 */
const OTHER: Config = {
  timezone: "America/Winnipeg",
  yard: { address: "1 Made Up Road, Nowhere" },
  towns: {
    petawawa: { name: "Northtown", lat: 46.1, lon: -77.5, travelFromYardMin: 5 },
    pembroke: { name: "Southtown", lat: 45.7, lon: -77.2, travelFromYardMin: 35 },
  },
  tiers: {
    platinum: { triggerCm: 2, towns: ["petawawa", "pembroke"], passes: 3, nightPass: false, priority: 2, confirmed: true },
    gold: { triggerCm: 4, towns: ["pembroke"], passes: 3, nightPass: false, priority: 1, confirmed: false },
    silver: { triggerCm: 6, towns: ["petawawa"], passes: 2, nightPass: true, priority: 4, confirmed: false },
    bronze: { triggerCm: 7, towns: ["pembroke"], passes: 2, nightPass: true, priority: 3, confirmed: false },
  },
  rules: {
    clearBy: "06:30",
    nightWindow: { start: "01:30", end: "06:15" },
    bufferMin: 45,
    reportBeforeRollMin: 20,
    quietHours: { start: "22:30", end: "06:45" },
    mergeGapHours: 4,
    minEventCm: 1,
    heavyCm: 20,
    longEventHours: 10,
    imminentHours: 9,
    horizonHours: 36,
    followUpHours: 30,
    restHours: 9,
    hardShiftCapHours: 14,
    secondCrewGapHours: 18,
    snowType: { dryAtOrBelowC: -9, wetAtOrAboveC: -1.5, drySlr: 15, wetSlr: 8 },
    liquidToSnow: {
      bands: [{ atOrAboveC: 0, ratio: 6 }, { atOrAboveC: -3, ratio: 9 }, { atOrAboveC: -8, ratio: 12 }, { atOrAboveC: -15, ratio: 14 }],
      coldestRatio: 18,
      rainFreezesAtOrBelowC: -0.5,
    },
    drift: { gustKph: 35, likelyGustKph: 55, types: ["average", "wet"], minCm: 4 },
    ice: { freezingRainMm: 0.5, minHourlyMm: 0.25, rainOnSnowMm: 3, refreezeWithinHours: 10, saltWorksDownToC: -12 },
    ridge: { cityPlowHoursAfterEnd: { petawawa: 6, pembroke: 10 }, lateAfterHours: 20 },
    confidence: { disagreeCm: 4, disagreeShare: 0.45, singleSourceBand: 0.2 },
    pull: { normalMin: 240, nearEventMin: 30, nearEventHours: 18 },
    materialStartShiftMin: 45,
    shadowEvents: 5,
    routeSpeedKph: 30,
    saltSeasonStart: "09-15",
  },
  units: [otherUnit("T1", 1, "pembroke"), otherUnit("T2", 2, "pembroke"), otherUnit("T3", 3, "pembroke"), otherUnit("T5", 4, "petawawa")],
  // The same routes, following the renamed units.
  routes: cloneConfig(DEFAULT_CONFIG).routes.map((r) => (r.breakdown ? r : { ...r, slot: RENAME[r.slot] })),
  walkways: { routes: cloneConfig(DEFAULT_CONFIG).walkways.routes, startAfterRollMin: 45, triggerCm: 4, maxShiftHours: 10, costCentsPerHour: 2250, crewSize: 3 },
  money: {
    onCall: {
      preEventLowCents: 3500,
      preEventHighCents: 6000,
      duringFromCents: 7550,
      sizeFactor: { one_car: 1, two_car: 1.25, three_plus: 1.5, long_rural: 2 },
      openHoursBefore: 36,
      minPerStop: 7,
    },
    salt: { priceCentsPerApplication: 1999, costCentsPerApplication: 450 },
  },
};

/** Every single value in a config, by its path. A list of plain values (towns, snow types) counts as one value. */
function leaves(value: unknown, path: string, out: Map<string, string>): Map<string, string> {
  if (Array.isArray(value) && value.every((v) => typeof v !== "object" || v === null)) out.set(path, JSON.stringify(value));
  else if (Array.isArray(value)) value.forEach((v, i) => leaves(v, `${path}[${i}]`, out));
  else if (typeof value === "object" && value !== null) {
    for (const [k, v] of Object.entries(value)) leaves(v, path === "" ? k : `${path}.${k}`, out);
  } else out.set(path, JSON.stringify(value));
  return out;
}
const isRoutePath = (path: string) => path.startsWith("routes") || path.startsWith("walkways.routes");

/** What the form would post for a section showing `shown`, when the page was drawn for the saved config `saved` (the hidden unit markers come from what was saved). */
function posted(section: SectionId, shown: Config, saved: Config): Fields {
  const fields = sectionFieldMap(section, shown);
  if (section === "fleet") saved.units.forEach((u, i) => { fields[`unit.${i}.was`] = u.id; });
  return fields;
}

/** Fill in every section's form from `shown` and save them one after another on top of `start`. */
function saveEverySection(start: Config, shown: Config): Config {
  let config = cloneConfig(start);
  for (const section of SECTION_IDS) {
    const result = parseSection(section, config, posted(section, shown, config));
    assert.deepEqual(result.problems, [], `section ${section}`);
    config = result.config;
  }
  return config;
}

const one = (section: SectionId, change: Fields, basis: Config = DEFAULT_CONFIG) =>
  parseSection(section, basis, { ...sectionFieldMap(section, basis), ...change });

// ---------------------------------------------------------------------------
// Round trips
// ---------------------------------------------------------------------------

for (const section of SECTION_IDS) {
  test(`Saving the ${section} section without touching it leaves the starting settings exactly as they were`, () => {
    const before = cloneConfig(DEFAULT_CONFIG);
    const result = parseSection(section, before, sectionFieldMap(section, DEFAULT_CONFIG));
    assert.deepEqual(result.problems, []);
    assert.deepEqual(result.config, DEFAULT_CONFIG);
    assert.deepEqual(before, DEFAULT_CONFIG, "the config handed in is never edited in place");
  });

  test(`Saving the ${section} section without touching it leaves a fully filled in setup exactly as it was`, () => {
    const result = parseSection(section, OTHER, sectionFieldMap(section, OTHER));
    assert.deepEqual(result.problems, []);
    assert.deepEqual(result.config, OTHER);
  });
}

test("The second test setup differs from the starting settings in every value outside the route table", () => {
  const start = leaves(DEFAULT_CONFIG, "", new Map());
  const other = leaves(OTHER, "", new Map());
  const same = [...start.keys()].filter((path) => !isRoutePath(path) && other.get(path) === start.get(path));
  assert.deepEqual(same, []);
});

test("Every setting outside the route table has an input: filling in every form turns the starting settings into a completely different setup", () => {
  assert.deepEqual(saveEverySection(DEFAULT_CONFIG, OTHER), OTHER);
});

test("Clearing every form back to the starting values brings back every starting setting, blanks included", () => {
  assert.deepEqual(saveEverySection(OTHER, DEFAULT_CONFIG), DEFAULT_CONFIG);
});

test("The starting settings and the second test setup both pass the settings check after a save", () => {
  assert.deepEqual(validateConfig(saveEverySection(DEFAULT_CONFIG, DEFAULT_CONFIG)), []);
  assert.deepEqual(validateConfig(saveEverySection(DEFAULT_CONFIG, OTHER)), []);
});

test("Saving one section never changes a value that belongs to another section, even when the form carries a stray field", () => {
  const result = one("tiers", { "rules.heavyCm": "99", "money.onCall.preEventLow": "1", "tier.gold.triggerCm": "6" });
  assert.deepEqual(result.problems, []);
  const expected = cloneConfig(DEFAULT_CONFIG);
  expected.tiers.gold.triggerCm = 6;
  assert.deepEqual(result.config, expected);
});

// ---------------------------------------------------------------------------
// Types: blanks, dollars, clocks, ticks, junk
// ---------------------------------------------------------------------------

test("A blank optional number is stored as not filled in", () => {
  const fleet = one("fleet", { "unit.0.depth.wet": "", "unit.0.maxShiftHours": "  ", "unit.0.operatorCost": "" }, OTHER);
  assert.deepEqual(fleet.problems, []);
  assert.equal(fleet.config.units[0].blowerMaxDepthCm.wet, null);
  assert.equal(fleet.config.units[0].maxShiftHours, null);
  assert.equal(fleet.config.units[0].operatorCostCentsPerHour, null);
  assert.equal(fleet.config.units[0].fuelCostCentsPerHour, OTHER.units[0].fuelCostCentsPerHour);

  const walkways = one("walkways", { "walkways.crewSize": "", "walkways.costPerHour": "", "walkways.maxShiftHours": "" }, OTHER);
  assert.deepEqual(walkways.problems, []);
  assert.deepEqual(
    [walkways.config.walkways.crewSize, walkways.config.walkways.costCentsPerHour, walkways.config.walkways.maxShiftHours],
    [null, null, null],
  );

  const money = one("money", { "money.onCall.sizeFactor.two_car": "", "money.onCall.minPerStop": "", "money.salt.price": "", "money.salt.cost": "" }, OTHER);
  assert.deepEqual(money.problems, []);
  assert.equal(money.config.money.onCall.sizeFactor.two_car, null);
  assert.equal(money.config.money.onCall.minPerStop, null);
  assert.deepEqual(money.config.money.salt, { priceCentsPerApplication: null, costCentsPerApplication: null });
});

test("A number that is required cannot be left blank, and the message says which one", () => {
  const result = one("events", { "rules.heavyCm": "" });
  assert.deepEqual(result.problems, ["Heavy event depth cannot be left blank."]);
  assert.deepEqual(result.config, DEFAULT_CONFIG);
});

test("Dollars typed in a money box are stored as cents", () => {
  const money = one("money", {
    "money.onCall.preEventLow": "45.50", "money.onCall.preEventHigh": "$1,250", "money.onCall.duringFrom": "60",
    "money.salt.price": "19.99", "money.salt.cost": " 4.5 ",
  });
  assert.deepEqual(money.problems, []);
  assert.equal(money.config.money.onCall.preEventLowCents, 4550);
  assert.equal(money.config.money.onCall.preEventHighCents, 125000);
  assert.equal(money.config.money.onCall.duringFromCents, 6000);
  assert.equal(money.config.money.salt.priceCentsPerApplication, 1999);
  assert.equal(money.config.money.salt.costCentsPerApplication, 450);

  const fleet = one("fleet", { "unit.1.operatorCost": "32.75", "unit.1.fuelCost": "18" });
  assert.deepEqual(fleet.problems, []);
  assert.equal(fleet.config.units[1].operatorCostCentsPerHour, 3275);
  assert.equal(fleet.config.units[1].fuelCostCentsPerHour, 1800);
});

test("Cents are shown as plain dollars in the money boxes", () => {
  const shown = sectionFieldMap("money", OTHER);
  assert.equal(shown["money.onCall.preEventLow"], "35");
  assert.equal(shown["money.onCall.duringFrom"], "75.50");
  assert.equal(shown["money.salt.price"], "19.99");
  assert.equal(sectionFieldMap("money", DEFAULT_CONFIG)["money.salt.price"], "");
});

test("Junk in a money box is refused in plain words and nothing changes", () => {
  const words = one("money", { "money.onCall.preEventLow": "thirty" });
  assert.deepEqual(words.problems, ['On-call prices: booked before the event, from must be an amount in dollars, like 45 or 45.50. "thirty" is not one.']);
  assert.deepEqual(words.config, DEFAULT_CONFIG);

  const tooFine = one("money", { "money.salt.price": "12.345" });
  assert.deepEqual(tooFine.problems, ['Salt: what a salt customer pays per application can have at most two digits after the dot. "12.345" has more.']);

  const negative = one("money", { "money.salt.cost": "-5" });
  assert.deepEqual(negative.problems, ["Salt: what one application costs in material cannot be negative."]);
});

test("Junk in a number box is refused in plain words and nothing changes", () => {
  const result = one("tiers", { "tier.gold.triggerCm": "abc", "tier.silver.passes": "2.5" });
  assert.deepEqual(result.problems, [
    'Gold: trigger depth must be a number. "abc" is not one.',
    'Silver: passes per event must be a whole number. "2.5" is not one.',
  ]);
  assert.deepEqual(result.config, DEFAULT_CONFIG);
});

test("A long pasted mess is cut short when it is quoted back", () => {
  const result = one("events", { "rules.heavyCm": "x".repeat(500) });
  assert.equal(result.problems.length, 1);
  assert.ok(result.problems[0].length < 120, result.problems[0]);
});

test("A decimal comma and a thousands comma are both read the way they were meant", () => {
  assert.equal(cleanNumber("2,5"), "2.5");
  assert.equal(cleanNumber("1,250"), "1250");
  assert.equal(cleanNumber("1,250.75"), "1250.75");
  assert.equal(cleanNumber(" -7 "), "-7");
  assert.equal(cleanNumber(".5"), ".5");
  assert.equal(cleanNumber("1,2345"), null);
  assert.equal(cleanNumber("12 cm"), null);
  assert.equal(cleanNumber(""), null);
  const result = one("events", { "rules.minEventCm": "0,5" });
  assert.equal(result.config.rules.minEventCm, 0.5);
});

test("Temperatures below zero are read as negative numbers", () => {
  const result = one("snow", { "rules.snowType.dryAtOrBelowC": "-8.5", "rules.liquidToSnow.rainFreezesAtOrBelowC": "-0" });
  assert.deepEqual(result.problems, []);
  assert.equal(result.config.rules.snowType.dryAtOrBelowC, -8.5);
  assert.ok(Object.is(result.config.rules.liquidToSnow.rainFreezesAtOrBelowC, 0), "minus zero is stored as plain zero");
});

test("A clock time is stored as HH:MM whether or not the hour was typed with a leading zero", () => {
  const result = one("times", { "rules.clearBy": "6:45", "rules.quietHours.start": "22:15:00" });
  assert.deepEqual(result.problems, []);
  assert.equal(result.config.rules.clearBy, "06:45");
  assert.equal(result.config.rules.quietHours.start, "22:15");
});

test("A clock time that does not exist is refused in plain words", () => {
  const result = one("times", { "rules.clearBy": "25:00", "rules.nightWindow.start": "two" });
  assert.deepEqual(result.problems, [
    'Gold and Platinum clear by must be a clock time like 07:00. "25:00" is not one.',
    'Night window starts must be a clock time like 07:00. "two" is not one.',
  ]);
  assert.deepEqual(result.config, DEFAULT_CONFIG);
});

test("The winter season start is stored as MM-DD however the month and day were typed", () => {
  for (const typed of ["09-15", "9-15", "09/15", " 9 / 15 "]) {
    const result = one("ice", { "rules.saltSeasonStart": typed });
    assert.deepEqual(result.problems, [], typed);
    assert.equal(result.config.rules.saltSeasonStart, "09-15", typed);
  }
});

test("A winter season start that is not a day every year has is refused in plain words", () => {
  for (const typed of ["September", "13-01", "02-29", "31-12"]) {
    const result = one("ice", { "rules.saltSeasonStart": typed });
    assert.deepEqual(result.problems, [`Winter season starts must be a month and day like 08-01 (August 1), on a day every year has. "${typed}" is not one.`]);
    assert.deepEqual(result.config, DEFAULT_CONFIG);
  }
  assert.deepEqual(one("ice", { "rules.saltSeasonStart": "  " }).problems, ["Winter season starts cannot be left blank."]);
});

test("The Ice and salt section has the freezing drizzle minimum and the winter season start, each with a hint", () => {
  const fields = sectionFields("ice", DEFAULT_CONFIG);
  const drizzle = fields.find((f) => f.name === "rules.ice.minHourlyMm");
  assert.equal(drizzle?.label, "Smallest amount in one hour that counts as freezing rain");
  assert.equal(drizzle?.value, "0.1");
  assert.match(drizzle?.hint ?? "", /drizzle/);
  const season = fields.find((f) => f.name === "rules.saltSeasonStart");
  assert.equal(season?.label, "Winter season starts");
  assert.equal(season?.value, "08-01");
  assert.match(season?.hint ?? "", /Reservations made on or after this date count for this winter's salt list\./);
});

test("The freezing drizzle minimum can be set to 0 to count every trace, and cannot be left blank", () => {
  const zero = one("ice", { "rules.ice.minHourlyMm": "0" });
  assert.deepEqual(zero.problems, []);
  assert.equal(zero.config.rules.ice.minHourlyMm, 0);
  assert.deepEqual(validateConfig(zero.config), []);
  assert.deepEqual(one("ice", { "rules.ice.minHourlyMm": "" }).problems, ["Smallest amount in one hour that counts as freezing rain cannot be left blank."]);
});

test("A share is typed as a percent and stored as a share from 0 to 1", () => {
  assert.equal(sectionFieldMap("forecast", DEFAULT_CONFIG)["rules.confidence.disagreeShare"], "30");
  const result = one("forecast", { "rules.confidence.disagreeShare": "40%", "rules.confidence.singleSourceBand": "12.5" });
  assert.deepEqual(result.problems, []);
  assert.equal(result.config.rules.confidence.disagreeShare, 0.4);
  assert.equal(result.config.rules.confidence.singleSourceBand, 0.125);
  const over = one("forecast", { "rules.confidence.disagreeShare": "150" });
  assert.deepEqual(over.problems, ['And at least this share of the larger total must be a percent from 0 to 100. "150" is not.']);
});

test("The towns a tier is sold in come from the ticked boxes", () => {
  const fields = sectionFieldMap("tiers", DEFAULT_CONFIG);
  assert.equal(fields["tier.platinum.town.petawawa"], "on");
  assert.equal("tier.platinum.town.pembroke" in fields, false, "an unticked box is not posted at all");
  fields["tier.platinum.town.pembroke"] = "on";
  delete fields["tier.gold.town.petawawa"];
  const result = parseSection("tiers", DEFAULT_CONFIG, fields);
  assert.deepEqual(result.config.tiers.platinum.towns, ["petawawa", "pembroke"]);
  assert.deepEqual(result.config.tiers.gold.towns, ["pembroke"]);
  assert.deepEqual(result.config.tiers.silver.towns, ["petawawa", "pembroke"]);
});

test("A tier with no town ticked is caught by the settings check before anything is saved", () => {
  const fields = sectionFieldMap("tiers", DEFAULT_CONFIG);
  delete fields["tier.gold.town.petawawa"];
  delete fields["tier.gold.town.pembroke"];
  const result = parseSection("tiers", DEFAULT_CONFIG, fields);
  assert.deepEqual(result.config.tiers.gold.towns, []);
  assert.deepEqual(validateConfig(result.config), ["Gold must be sold in at least one town."]);
});

test("Ticking Confirmed clears the CONFIRM badge on a trigger, and unticking it brings the badge back", () => {
  const badge = (config: Config, name: string) => sectionFields("tiers", config).find((f) => f.name === name)?.badge;
  assert.equal(badge(DEFAULT_CONFIG, "tier.platinum.triggerCm"), "CONFIRM");
  assert.equal(badge(DEFAULT_CONFIG, "tier.gold.triggerCm"), null);
  const ticked = one("tiers", { "tier.platinum.confirmed": "on" });
  assert.equal(ticked.config.tiers.platinum.confirmed, true);
  assert.equal(badge(ticked.config, "tier.platinum.triggerCm"), null);
  const fields = sectionFieldMap("tiers", DEFAULT_CONFIG);
  delete fields["tier.gold.confirmed"];
  delete fields["tier.gold.nightPass"];
  const unticked = parseSection("tiers", DEFAULT_CONFIG, fields);
  assert.equal(unticked.config.tiers.gold.confirmed, false);
  assert.equal(unticked.config.tiers.gold.nightPass, false);
  assert.equal(badge(unticked.config, "tier.gold.triggerCm"), "CONFIRM");
});

test("The snow types that drift come from the ticked boxes, in the usual order", () => {
  const fields = sectionFieldMap("drift", DEFAULT_CONFIG);
  fields["rules.drift.type.wet"] = "on";
  fields["rules.drift.type.average"] = "on";
  delete fields["rules.drift.type.dry"];
  assert.deepEqual(parseSection("drift", DEFAULT_CONFIG, fields).config.rules.drift.types, ["average", "wet"]);
});

// ---------------------------------------------------------------------------
// The water to snow table
// ---------------------------------------------------------------------------

test("A band typed on a spare row of the water to snow table is saved in its place, warmest first", () => {
  const result = one("snow", { "band.3.atOrAboveC": "-6", "band.3.ratio": "11" });
  assert.deepEqual(result.problems, []);
  assert.deepEqual(result.config.rules.liquidToSnow.bands, [
    { atOrAboveC: -1, ratio: 7 }, { atOrAboveC: -4, ratio: 10 }, { atOrAboveC: -6, ratio: 11 }, { atOrAboveC: -10, ratio: 13 },
  ]);
  assert.deepEqual(validateConfig(result.config), []);
});

test("Blanking both boxes of a water to snow band removes it", () => {
  const result = one("snow", { "band.1.atOrAboveC": "", "band.1.ratio": "" });
  assert.deepEqual(result.problems, []);
  assert.deepEqual(result.config.rules.liquidToSnow.bands, [{ atOrAboveC: -1, ratio: 7 }, { atOrAboveC: -10, ratio: 13 }]);
});

test("A half filled water to snow band is refused, and so are two bands at the same temperature", () => {
  const half = one("snow", { "band.3.atOrAboveC": "-6" });
  assert.deepEqual(half.problems, ["Water to snow band 4 needs both a temperature and a ratio. Leave both blank to remove the band."]);
  assert.deepEqual(half.config, DEFAULT_CONFIG);
  const twice = one("snow", { "band.3.atOrAboveC": "-4", "band.3.ratio": "11" });
  assert.deepEqual(twice.problems, ["Two water to snow bands start at -4 C. Each band needs its own temperature."]);
  const junk = one("snow", { "band.0.ratio": "lots" });
  assert.deepEqual(junk.problems, ['Water to snow band 1: ratio must be a number. "lots" is not one.']);
});

test("The water to snow table always shows spare rows to add a band on", () => {
  const rows = (config: Config) => sectionFields("snow", config).filter((f) => f.name.endsWith(".ratio") && f.name.startsWith("band.")).length;
  assert.equal(rows(DEFAULT_CONFIG), 5);
  assert.equal(rows(OTHER), 6);
});

// ---------------------------------------------------------------------------
// Fleet
// ---------------------------------------------------------------------------

test("Renaming a unit moves its routes to the new name and leaves the breakdown routes alone", () => {
  const result = one("fleet", { "unit.0.id": " tr9 " });
  assert.deepEqual(result.problems, []);
  assert.equal(result.config.units[0].id, "TR9");
  assert.deepEqual(result.config.routes.filter((r) => r.slot === "TR1"), []);
  assert.equal(result.config.routes.filter((r) => r.slot === "TR9").length, 3);
  assert.deepEqual(result.config.routes.filter((r) => r.breakdown), DEFAULT_CONFIG.routes.filter((r) => r.breakdown));
  assert.deepEqual(validateConfig(result.config), []);
});

test("A unit can be added from the Add a unit boxes", () => {
  const result = one("fleet", {
    "unit.new.id": "tr4", "unit.new.model": "Made-up tractor", "unit.new.town": "pembroke",
    "unit.new.depth.dry": "28", "unit.new.maxShiftHours": "10", "unit.new.operatorCost": "31.25",
  });
  assert.deepEqual(result.problems, []);
  assert.equal(result.config.units.length, 5);
  assert.deepEqual(result.config.units[4], {
    id: "TR4", model: "Made-up tractor", town: "pembroke", blowerMaxDepthCm: { dry: 28, average: null, wet: null },
    maxShiftHours: 10, operatorCostCentsPerHour: 3125, fuelCostCentsPerHour: null,
  });
  assert.deepEqual(result.config.units.slice(0, 4), DEFAULT_CONFIG.units);
  assert.deepEqual(validateConfig(result.config), []);
});

test("Typing in the Add a unit boxes without a name is refused, so nothing is silently dropped", () => {
  const result = one("fleet", { "unit.new.model": "Made-up tractor" });
  assert.deepEqual(result.problems, ["To add a unit, give it a name (for example TR4). To add nothing, clear the Add a unit boxes."]);
  assert.deepEqual(result.config, DEFAULT_CONFIG);
});

test("A unit that still has routes cannot be removed, and the message says what to do", () => {
  const result = one("fleet", { "unit.2.remove": "on" });
  assert.deepEqual(result.problems, ["TR3 still has 3 routes. Move or remove them on the Routes page before taking the unit out."]);
  assert.deepEqual(result.config, DEFAULT_CONFIG);
});

test("A unit with no routes can be removed", () => {
  const basis = cloneConfig(DEFAULT_CONFIG);
  basis.routes = basis.routes.filter((r) => r.slot !== "TR3");
  const result = one("fleet", { "unit.2.remove": "on" }, basis);
  assert.deepEqual(result.problems, []);
  assert.deepEqual(result.config.units.map((u) => u.id), ["TR1", "TR2", "TR5M"]);
  assert.deepEqual(validateConfig(result.config), []);
});

test("A fleet form drawn before someone else changed the fleet is refused whole", () => {
  const fields = sectionFieldMap("fleet", DEFAULT_CONFIG);
  const shorter = cloneConfig(DEFAULT_CONFIG);
  shorter.units.splice(1, 1);
  const result = parseSection("fleet", shorter, fields);
  assert.equal(result.problems.length, 1);
  assert.match(result.problems[0], /fleet was changed somewhere else/);
  assert.deepEqual(result.config, shorter);

  const longer = cloneConfig(DEFAULT_CONFIG);
  longer.units.push({ ...longer.units[0], id: "TR8" });
  assert.equal(parseSection("fleet", DEFAULT_CONFIG, sectionFieldMap("fleet", longer)).problems.length, 1);
});

test("A unit cannot take the name of a breakdown slot or be left without a name", () => {
  const slot = one("fleet", { "unit.0.id": "pet-a" });
  assert.deepEqual(slot.problems, ["PET-A is the name of a breakdown slot, so a unit cannot use it. Pick another name."]);
  const blank = one("fleet", { "unit.0.id": "  " });
  assert.deepEqual(blank.problems, ["TR1: unit name cannot be left blank."]);
});

test("Blank fleet values carry a FILL IN badge and name the stand-in in use", () => {
  const fields = sectionFields("fleet", DEFAULT_CONFIG);
  const wet = fields.find((f) => f.name === "unit.0.depth.wet");
  assert.equal(wet?.badge, "FILL IN");
  assert.equal(wet?.standIn, `Stand-in in use: ${STAND_INS.blowerMaxDepthCm.wet} cm.`);
  const shift = fields.find((f) => f.name === "unit.0.maxShiftHours");
  assert.equal(shift?.standIn, `Stand-in in use: ${STAND_INS.maxShiftHours} hours.`);
  const cost = fields.find((f) => f.name === "unit.0.operatorCost");
  assert.equal(cost?.badge, "FILL IN");
  assert.match(cost?.standIn ?? "", /left out of the event cost/);
  assert.deepEqual(fields.filter((f) => f.name.startsWith("unit.new.") && f.badge !== null), [], "the blank Add a unit row never shows a badge");
  assert.deepEqual(sectionFields("fleet", OTHER).filter((f) => f.badge !== null), []);
});

test("The count of values still to do matches the badges", () => {
  // Four units, each with three depth limits, a shift limit and two costs.
  assert.equal(sectionToDo("fleet", DEFAULT_CONFIG), 24);
  assert.equal(sectionToDo("tiers", DEFAULT_CONFIG), 1);
  assert.equal(sectionToDo("walkways", DEFAULT_CONFIG), 3);
  assert.equal(sectionToDo("money", DEFAULT_CONFIG), 7);
  assert.equal(sectionToDo("times", DEFAULT_CONFIG), 0);
  for (const section of SECTION_IDS) assert.equal(sectionToDo(section, OTHER), section === "tiers" ? 3 : 0, section);
});

// ---------------------------------------------------------------------------
// Reset, and the shape of the field list
// ---------------------------------------------------------------------------

test("Resetting one section brings back its starting values and leaves every other section alone", () => {
  const result = resetSection("money", OTHER);
  assert.deepEqual(result.problems, []);
  assert.deepEqual(result.config.money, DEFAULT_CONFIG.money);
  assert.deepEqual({ ...result.config, money: OTHER.money }, OTHER);
});

test("Resetting every section brings back every starting value and keeps the route table", () => {
  let config = cloneConfig(OTHER);
  for (const section of SECTION_IDS) {
    const result = resetSection(section, config);
    assert.deepEqual(result.problems, [], section);
    config = result.config;
  }
  assert.deepEqual(config.routes, OTHER.routes);
  assert.deepEqual({ ...config, routes: DEFAULT_CONFIG.routes }, DEFAULT_CONFIG);
});

test("Every input has a name of its own, a label, and is posted by the form unless it is an unticked box", () => {
  for (const config of [DEFAULT_CONFIG, OTHER]) {
    const all = new Set<string>();
    for (const section of SECTION_IDS) {
      const fields = sectionFields(section, config);
      const map = sectionFieldMap(section, config);
      assert.ok(fields.length > 0, section);
      for (const f of fields) {
        assert.equal(all.has(f.name), false, `${f.name} is used twice`);
        all.add(f.name);
        assert.notEqual(f.label.trim(), "", f.name);
        if (f.kind === "tick" && f.value !== "on") assert.equal(f.name in map, false, f.name);
        else assert.equal(map[f.name], f.value, f.name);
        if (f.kind === "choice") assert.ok(f.options.some((o) => o.value === f.value), f.name);
      }
      assert.equal(Object.keys(map).every((name) => all.has(name)), true, section);
    }
  }
});

test("The page lists each section once, with a title and a plain description", () => {
  assert.deepEqual(SETTINGS_SECTIONS.map((s) => s.id), [...SECTION_IDS]);
  for (const s of SETTINGS_SECTIONS) {
    assert.notEqual(s.title, "");
    assert.notEqual(s.blurb, "");
  }
  assert.equal(isSectionId("fleet"), true);
  assert.equal(isSectionId("routes"), false);
  assert.equal(isSectionId(undefined), false);
});

test("No label, hint, description or problem line contains a long dash", () => {
  const dash = /[\u2012\u2013\u2014\u2015]/;
  const lines: string[] = [];
  for (const s of SETTINGS_SECTIONS) lines.push(s.title, s.blurb);
  for (const config of [DEFAULT_CONFIG, OTHER]) {
    for (const section of SECTION_IDS) {
      for (const f of sectionFields(section, config)) lines.push(f.label, f.hint, f.group, f.standIn, f.unit, ...f.options.map((o) => o.label));
      // Every box filled with junk, to collect every problem line the section can write.
      const junk: Fields = {};
      for (const f of sectionFields(section, config)) junk[f.name] = f.kind === "hidden" ? f.value : f.kind === "tick" ? "on" : "?";
      lines.push(...parseSection(section, config, junk).problems);
      const blank: Fields = {};
      for (const f of sectionFields(section, config)) blank[f.name] = f.kind === "hidden" ? f.value : "";
      lines.push(...parseSection(section, config, blank).problems);
    }
  }
  lines.push(...applyRouteForm(DEFAULT_CONFIG, { slot: "?", town: "?", set: "?", km: "?", "stops.gold": "?", minPerDriveway: "?", totalMinutes: "?" }).problems);
  lines.push(...applyWalkwayForm(DEFAULT_CONFIG, { town: "?", stops: "?", minPerStop: "?", totalMinutes: "?" }).problems);
  lines.push(routeTiming(DEFAULT_CONFIG.routes[0], DEFAULT_CONFIG).note, walkwayTiming(DEFAULT_CONFIG.walkways.routes[0]).note, problemMessage(["a", "b"]));
  assert.ok(lines.length > 300);
  assert.deepEqual(lines.filter((line) => dash.test(line)), []);
});

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

/** A made-up route for the tests. */
const madeUpRoute = (over: Partial<RouteConfig> = {}): RouteConfig => ({
  id: "tr1-gold_platinum", name: "TR1 Gold + Platinum", slot: "TR1", town: "petawawa", set: "gold_platinum", breakdown: false,
  stops: { platinum: 4, gold: 10, silver: 0, bronze: 0 }, km: 10, minPerDriveway: 4, totalMinutes: null, ...over,
});

test("Saving a route without touching it leaves the whole route table as it was", () => {
  for (const route of DEFAULT_CONFIG.routes) {
    const result = applyRouteForm(DEFAULT_CONFIG, routeFieldMap(route));
    assert.deepEqual(result.problems, [], route.id);
    assert.deepEqual(result.config, DEFAULT_CONFIG, route.id);
  }
  const filled = cloneConfig(DEFAULT_CONFIG);
  filled.routes[1] = madeUpRoute({ totalMinutes: 95.5, km: 12.5 });
  assert.deepEqual(applyRouteForm(filled, routeFieldMap(filled.routes[1])).config, filled);
});

test("An edited route keeps its id and its place in the table", () => {
  const fields = { ...routeFieldMap(DEFAULT_CONFIG.routes[1]), name: "Made-up loop", "stops.gold": "12", "stops.platinum": "3", km: "8.5", minPerDriveway: "3.5", totalMinutes: "" };
  const result = applyRouteForm(DEFAULT_CONFIG, fields);
  assert.deepEqual(result.problems, []);
  assert.deepEqual(result.config.routes[1], {
    id: "tr1-gold_platinum", name: "Made-up loop", slot: "TR1", town: "petawawa", set: "gold_platinum", breakdown: false,
    stops: { platinum: 3, gold: 12, silver: 0, bronze: 0 }, km: 8.5, minPerDriveway: 3.5, totalMinutes: null,
  });
  assert.equal(result.config.routes.length, DEFAULT_CONFIG.routes.length);
  assert.deepEqual(validateConfig(result.config), []);
});

test("A new route gets an id of its own, a name when none was typed, and 0 for blank stops and km", () => {
  const result = applyRouteForm(DEFAULT_CONFIG, { id: "", slot: "tr2", town: "petawawa", set: "gold_platinum", "stops.gold": "9", minPerDriveway: "", totalMinutes: "70" });
  assert.deepEqual(result.problems, []);
  assert.deepEqual(result.route, {
    id: "tr2-gold_platinum-2", name: "TR2 Gold + Platinum", slot: "TR2", town: "petawawa", set: "gold_platinum", breakdown: false,
    stops: { platinum: 0, gold: 9, silver: 0, bronze: 0 }, km: 0, minPerDriveway: null, totalMinutes: 70,
  });
  assert.equal(result.config.routes.length, DEFAULT_CONFIG.routes.length + 1);
  assert.deepEqual(validateConfig(result.config), []);
});

test("A new route in a town where Platinum is not sold is named Gold, the same as the starting table", () => {
  const result = applyRouteForm(DEFAULT_CONFIG, { slot: "TR5M", town: "pembroke", set: "gold_platinum" });
  assert.equal(result.route?.name, "TR5M Gold");
});

test("A new breakdown route must use a breakdown slot in that slot's own town", () => {
  const good = applyRouteForm(DEFAULT_CONFIG, { breakdown: "on", slot: "PEM-1", town: "pembroke", set: "silver_bronze" });
  assert.deepEqual(good.problems, []);
  assert.equal(good.route?.breakdown, true);
  assert.equal(good.route?.id, "pem-1-silver_bronze-2");
  const wrongSlot = applyRouteForm(DEFAULT_CONFIG, { breakdown: "on", slot: "TR1", town: "petawawa", set: "platinum" });
  assert.deepEqual(wrongSlot.problems, ["A breakdown route must use PET-A, PET-B or PEM-1, not TR1."]);
  const wrongTown = applyRouteForm(DEFAULT_CONFIG, { breakdown: "on", slot: "PET-A", town: "pembroke", set: "silver_bronze" });
  assert.deepEqual(wrongTown.problems, ["PET-A is a Petawawa breakdown slot, so the town must be Petawawa."]);
});

test("A route for a unit that is not in the fleet is refused in plain words", () => {
  const result = applyRouteForm(DEFAULT_CONFIG, { slot: "TR7", town: "petawawa", set: "platinum" });
  assert.deepEqual(result.problems, ["TR7 is not one of the units. Add it under Settings, Fleet first."]);
  assert.deepEqual(result.config, DEFAULT_CONFIG);
  assert.equal(result.route, null);
});

test("Junk in the route form is refused line by line and nothing changes", () => {
  const result = applyRouteForm(DEFAULT_CONFIG, { slot: "", town: "ottawa", set: "all", "stops.gold": "a few", "stops.silver": "2.5", km: "far", minPerDriveway: "quick", totalMinutes: "long" });
  assert.deepEqual(result.problems, [
    "Pick the unit that runs this route.",
    "Pick the town: Petawawa or Pembroke.",
    "Pick the route set: Platinum only, Gold + Platinum, Silver + Bronze.",
    'Gold stops must be a whole number. "a few" is not one.',
    'Silver stops must be a whole number. "2.5" is not one.',
    'Km must be a number. "far" is not one.',
    'Minutes per driveway must be a number. "quick" is not one.',
    'Total route minutes must be a number. "long" is not one.',
  ]);
  assert.deepEqual(result.config, DEFAULT_CONFIG);
});

test("A route form for a route that has since been removed is refused", () => {
  const result = applyRouteForm(DEFAULT_CONFIG, { ...routeFieldMap(madeUpRoute()), id: "gone" });
  assert.deepEqual(result.problems, ["That route is no longer in the table. Reload the page and try again."]);
});

test("Removing a route takes out that route and no other", () => {
  const result = removeRoute(DEFAULT_CONFIG, "tr2-platinum");
  assert.deepEqual(result.problems, []);
  assert.equal(result.route?.id, "tr2-platinum");
  assert.deepEqual(result.config.routes, DEFAULT_CONFIG.routes.filter((r) => r.id !== "tr2-platinum"));
  assert.deepEqual(removeRoute(DEFAULT_CONFIG, "gone").problems, ["That route is already gone. Reload the page."]);
});

test("The unit list for a route is the fleet on a normal night and the three slots in the breakdown set", () => {
  assert.deepEqual(slotChoices(DEFAULT_CONFIG, false), ["TR1", "TR2", "TR3", "TR5M"]);
  assert.deepEqual(slotChoices(DEFAULT_CONFIG, true), ["PET-A", "PET-B", "PEM-1"]);
  assert.deepEqual(BREAKDOWN_SLOTS, ["PET-A", "PET-B", "PEM-1"]);
});

test("Walkway routes are saved, added and removed the same way", () => {
  for (const w of DEFAULT_CONFIG.walkways.routes) {
    assert.deepEqual(applyWalkwayForm(DEFAULT_CONFIG, walkwayFieldMap(w)).config, DEFAULT_CONFIG);
  }
  const edited = applyWalkwayForm(DEFAULT_CONFIG, { id: "walk-pembroke", name: "", town: "pembroke", stops: "14", minPerStop: "6.5", totalMinutes: "" });
  assert.deepEqual(edited.problems, []);
  assert.deepEqual(edited.config.walkways.routes[1], { id: "walk-pembroke", name: "Pembroke walkways", town: "pembroke", stops: 14, minPerStop: 6.5, totalMinutes: null });
  const added = applyWalkwayForm(DEFAULT_CONFIG, { name: "Made-up walkway loop", town: "petawawa", stops: "", totalMinutes: "40" });
  assert.deepEqual(added.route, { id: "walk-petawawa-2", name: "Made-up walkway loop", town: "petawawa", stops: 0, minPerStop: null, totalMinutes: 40 });
  assert.deepEqual(validateConfig(added.config), []);
  const junk = applyWalkwayForm(DEFAULT_CONFIG, { town: "", stops: "some", minPerStop: "x", totalMinutes: "y" });
  assert.deepEqual(junk.problems, [
    "Pick the town: Petawawa or Pembroke.",
    'Stops must be a whole number. "some" is not one.',
    'Minutes per stop must be a number. "x" is not one.',
    'Total minutes must be a number. "y" is not one.',
  ]);
  assert.deepEqual(removeWalkway(DEFAULT_CONFIG, "walk-petawawa").config.walkways.routes.map((w) => w.id), ["walk-pembroke"]);
  assert.equal(removeWalkway(DEFAULT_CONFIG, "gone").problems.length, 1);
});

test("An imported file can replace the whole route table", () => {
  const imported = [madeUpRoute(), madeUpRoute({ id: "tr2-platinum", slot: "TR2", set: "platinum", name: "Made-up loop" })];
  const result = mergeImportedRoutes(DEFAULT_CONFIG.routes, imported, true);
  assert.deepEqual(result, { routes: imported, doubles: 0 });
  assert.notEqual(result.routes[0], imported[0], "the table holds copies, not the imported objects");
});

test("An imported file can be added to the table: every route keeps an id of its own and likely doubles are counted", () => {
  const imported = [madeUpRoute(), madeUpRoute({ id: "tr1-gold_platinum-2", name: "Made-up second loop" }), madeUpRoute({ id: "tr9-platinum", slot: "TR9", set: "platinum" })];
  const result = mergeImportedRoutes(DEFAULT_CONFIG.routes, imported, false);
  assert.equal(result.routes.length, DEFAULT_CONFIG.routes.length + 3);
  assert.deepEqual(result.routes.slice(0, DEFAULT_CONFIG.routes.length), DEFAULT_CONFIG.routes);
  assert.deepEqual(result.routes.slice(-3).map((r) => r.id), ["tr1-gold_platinum-2", "tr1-gold_platinum-3", "tr9-platinum"]);
  assert.equal(new Set(result.routes.map((r) => r.id)).size, result.routes.length);
  assert.equal(result.doubles, 2);
});

test("A downloaded route table that is imported back as a replacement is the same table", () => {
  const filled = cloneConfig(DEFAULT_CONFIG);
  filled.routes[0] = { ...filled.routes[0], stops: { platinum: 6, gold: 0, silver: 0, bronze: 0 }, km: 4.5, minPerDriveway: 3.5 };
  filled.routes[4] = { ...filled.routes[4], name: "Made-up loop, east side", stops: { platinum: 5, gold: 11, silver: 0, bronze: 0 }, totalMinutes: 120 };
  const parsed = parseRoutesCsv(routesToCsv(filled.routes), filled);
  assert.deepEqual(parsed.errors, []);
  assert.deepEqual(mergeImportedRoutes(filled.routes, parsed.routes, true).routes, filled.routes);
});

test("The example row shown as CSV help imports cleanly as one made-up route", () => {
  const parsed = parseRoutesCsv(`${ROUTES_CSV_HEADER}\n${ROUTES_CSV_EXAMPLE_ROW}\n`, DEFAULT_CONFIG);
  assert.deepEqual(parsed.errors, []);
  assert.deepEqual(parsed.warnings, []);
  assert.deepEqual(parsed.routes, [{
    id: "tr1-gold_platinum", name: "Made-up loop", slot: "TR1", town: "petawawa", set: "gold_platinum", breakdown: false,
    stops: { platinum: 4, gold: 10, silver: 0, bronze: 0 }, km: 12.5, minPerDriveway: 4, totalMinutes: null,
  }]);
  assert.equal(ROUTES_CSV_EXAMPLE_ROW.split(",").length, ROUTES_CSV_HEADER.split(",").length);
});

test("A route says where its minutes come from: the owner's total, the stops, or a stand-in", () => {
  const total = routeTiming(madeUpRoute({ totalMinutes: 95 }), DEFAULT_CONFIG);
  assert.deepEqual([total.minutes, total.basis], [95, "total"]);
  // 14 driveways at 4 minutes, plus 10 km at 25 km/h (24 minutes), yard in town.
  const worked = routeTiming(madeUpRoute(), DEFAULT_CONFIG);
  assert.deepEqual([worked.minutes, worked.basis], [80, "worked_out"]);
  assert.equal(worked.note, "14 driveways at 4 minutes each, plus the road and the drive from the yard.");
  // 14 driveways at the stand-in pace, plus the same 24 minutes of road.
  const standIn = routeTiming(madeUpRoute({ minPerDriveway: null }), DEFAULT_CONFIG);
  assert.deepEqual([standIn.minutes, standIn.basis], [14 * STAND_INS.minPerDriveway + 24, "stand_in"]);
  assert.match(standIn.note, new RegExp(`Stand-in in use: ${STAND_INS.minPerDriveway} minutes per driveway`));
  const empty = routeTiming(DEFAULT_CONFIG.routes[0], DEFAULT_CONFIG);
  assert.deepEqual([empty.minutes, empty.basis], [0, "empty"]);
});

test("A walkway route says where its minutes come from too", () => {
  const w = DEFAULT_CONFIG.walkways.routes[0];
  assert.equal(walkwayTiming(w).basis, "empty");
  assert.deepEqual([walkwayTiming({ ...w, stops: 10 }).minutes, walkwayTiming({ ...w, stops: 10 }).basis], [10 * STAND_INS.walkwayMinPerStop, "stand_in"]);
  assert.deepEqual([walkwayTiming({ ...w, stops: 10, minPerStop: 5 }).minutes, walkwayTiming({ ...w, stops: 10, minPerStop: 5 }).basis], [50, "worked_out"]);
  assert.deepEqual([walkwayTiming({ ...w, stops: 10, totalMinutes: 45 }).minutes, walkwayTiming({ ...w, stops: 10, totalMinutes: 45 }).basis], [45, "total"]);
});

test("Problems are handed to the form as a heading line and one line each", () => {
  assert.equal(problemMessage(["Gold trigger must be more than 0 cm."]), "Not saved. One thing to fix:\nGold trigger must be more than 0 cm.");
  assert.equal(problemMessage(["a", "b", "c"]), "Not saved. 3 things to fix:\na\nb\nc");
});
