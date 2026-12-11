import { test } from "node:test";
import assert from "node:assert/strict";
import type { Config, RouteConfig } from "../lib/pass-advisor/types";
import { DEFAULT_CONFIG, blankRoutes, cloneConfig } from "../lib/pass-advisor/defaults";
import { mergeConfig, validateConfig } from "../lib/pass-advisor/config-validate";
import { ROUTES_CSV_HEADER, parseRoutesCsv, routesToCsv } from "../lib/pass-advisor/routes-csv";
import { makeConfig as makeFixtureConfig } from "./fixtures/pass-advisor-config";

// Every route, unit and number below is made up for the tests.

const HEADER = ROUTES_CSV_HEADER;

/** A filled-in copy of the starting route table: made-up stop counts on every route. */
function filledRoutes(): RouteConfig[] {
  return blankRoutes().map((r, i) => ({
    ...r,
    stops: {
      platinum: r.set === "silver_bronze" || r.town === "pembroke" ? 0 : 4 + i,
      gold: r.set === "gold_platinum" ? 20 + i : 0,
      silver: r.set === "silver_bronze" ? 15 + i : 0,
      bronze: r.set === "silver_bronze" ? 9 + i : 0,
    },
    km: 10.5 + i,
    minPerDriveway: i % 2 === 0 ? 3.5 : null,
    totalMinutes: i % 3 === 0 ? 180 + i : null,
  }));
}

/** DEFAULT_CONFIG with one edit, checked. */
function problemsAfter(edit: (c: Config) => void): string[] {
  const c = cloneConfig(DEFAULT_CONFIG);
  edit(c);
  return validateConfig(c);
}

// ---------------------------------------------------------------------------
// Routes CSV
// ---------------------------------------------------------------------------

test("the CSV header lists the twelve columns in the agreed order", () => {
  assert.equal(HEADER, "Route name,Unit,Town,Route set,Platinum stops,Gold stops,Silver stops,Bronze stops,Km,Avg minutes per driveway,Total route minutes,Breakdown");
});

test("an exported route table imports back exactly the same", () => {
  const routes = filledRoutes();
  const back = parseRoutesCsv(routesToCsv(routes));
  assert.deepEqual(back.errors, []);
  assert.deepEqual(back.routes, routes);
});

test("the blank starting route table also survives the round trip", () => {
  const back = parseRoutesCsv(routesToCsv(blankRoutes()));
  assert.deepEqual(back.errors, []);
  assert.deepEqual(back.routes, blankRoutes());
});

test("a route name with a comma in quotes stays one name", () => {
  const csv = [HEADER, '"TR1 Gold, north loop",TR1,Petawawa,Gold + Platinum,2,30,0,0,14,3,,no'].join("\n");
  const { routes, errors } = parseRoutesCsv(csv);
  assert.deepEqual(errors, []);
  assert.equal(routes[0].name, "TR1 Gold, north loop");
  assert.equal(routes[0].stops.gold, 30);
});

test("a name with a comma and a quote mark is written with quotes and read back", () => {
  const routes = filledRoutes().slice(0, 1);
  routes[0].name = 'TR1 "long", river side';
  const csv = routesToCsv(routes);
  assert.match(csv, /"TR1 ""long"", river side"/);
  assert.equal(parseRoutesCsv(csv).routes[0].name, 'TR1 "long", river side');
});

test("a file that starts with a byte order mark is read normally", () => {
  const csv = "﻿" + [HEADER, "TR1 Gold + Platinum,TR1,Petawawa,Gold + Platinum,2,30,0,0,14,3,,no"].join("\n");
  const { routes, errors } = parseRoutesCsv(csv);
  assert.deepEqual(errors, []);
  assert.equal(routes.length, 1);
  assert.equal(routes[0].slot, "TR1");
});

test("Windows line endings and blank lines are handled", () => {
  const csv = [HEADER, "", "TR1 Gold + Platinum,TR1,Petawawa,Gold + Platinum,2,30,0,0,14,3,,no", "   ", "TR2 Silver + Bronze,TR2,Petawawa,Silver + Bronze,0,0,20,12,9,,150,no", ""].join("\r\n");
  const { routes, errors } = parseRoutesCsv(csv);
  assert.deepEqual(errors, []);
  assert.deepEqual(routes.map((r) => r.slot), ["TR1", "TR2"]);
  assert.equal(routes[1].totalMinutes, 150);
});

test("each bad row is reported with its line number and skipped, and good rows still import", () => {
  const csv = [
    HEADER,
    "TR1 Gold + Platinum,TR1,Petawawa,Gold + Platinum,2,30,0,0,14,3,,no",
    "TR2 Gold + Platinum,TR2,Deep River,Gold + Platinum,2,30,0,0,14,3,,no",
    "",
    "TR3 Silver + Bronze,TR3,Petawawa,Silver + Bronze,0,0,-4,twelve,9,,,no",
    "TR3 Platinum only,TR3,Petawawa,Platinum only,6,0,0,0,5,,,no",
  ].join("\n");
  const { routes, errors } = parseRoutesCsv(csv);
  assert.deepEqual(routes.map((r) => r.name), ["TR1 Gold + Platinum", "TR3 Platinum only"]);
  assert.equal(errors.length, 2);
  assert.match(errors[0], /^Line 3: the town "Deep River" is not Petawawa or Pembroke\./);
  assert.match(errors[1], /^Line 5: /);
  assert.match(errors[1], /Silver stops "-4" must be a whole number, 0 or more/);
  assert.match(errors[1], /Bronze stops "twelve" must be a whole number, 0 or more/);
});

test("a row with a quoted line break keeps the right line number for the rows after it", () => {
  const csv = [HEADER, '"TR1 Gold\nnorth loop",TR1,Petawawa,Gold + Platinum,2,30,0,0,14,3,,no', "Bad row,TR2,Nowhere,Gold + Platinum,0,0,0,0,0,,,no"].join("\n");
  const { routes, errors } = parseRoutesCsv(csv);
  assert.equal(routes.length, 1);
  assert.match(errors[0], /^Line 4: /);
});

test("an unquoted comma in a name is caught as too many columns", () => {
  const csv = [HEADER, "TR1 Gold, north loop,TR1,Petawawa,Gold + Platinum,2,30,0,0,14,3,,no"].join("\n");
  const { routes, errors } = parseRoutesCsv(csv);
  assert.equal(routes.length, 0);
  assert.match(errors[0], /^Line 2: .*more columns than the header/);
});

test("nothing is imported when the header row is wrong", () => {
  const csv = ["TR1 Gold + Platinum,TR1,Petawawa,Gold + Platinum,2,30,0,0,14,3,,no", "TR2 Gold + Platinum,TR2,Petawawa,Gold + Platinum,2,30,0,0,14,3,,no"].join("\n");
  const { routes, errors } = parseRoutesCsv(csv);
  assert.equal(routes.length, 0);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /The first row must be the column names\. Missing: Unit, Town, Route set\. Nothing was imported\./);
});

test("an empty file is refused with a plain message", () => {
  assert.match(parseRoutesCsv("").errors[0], /The file is empty/);
  assert.match(parseRoutesCsv(HEADER + "\n").errors[0], /no routes under them/);
});

test("column names match in any case and by their common other names", () => {
  const csv = ["ROUTE,slot,City,Set,Platinum,Gold,Silver,Bronze,Distance,Min per driveway,Total minutes,Breakdown set", "North loop,tr1,PETAWAWA,gold_platinum,1,2,0,0,7.5,4,90,No"].join("\n");
  const { routes, errors } = parseRoutesCsv(csv);
  assert.deepEqual(errors, []);
  assert.deepEqual(routes[0], {
    id: "tr1-gold_platinum", name: "North loop", slot: "TR1", town: "petawawa", set: "gold_platinum", breakdown: false,
    stops: { platinum: 1, gold: 2, silver: 0, bronze: 0 }, km: 7.5, minPerDriveway: 4, totalMinutes: 90,
  });
});

test("the route set is read from its label or its key", () => {
  const row = (set: string) => `X,TR1,Petawawa,${set},0,0,0,0,0,,,no`;
  const csv = [HEADER, row("Platinum only"), row("platinum"), row("Gold + Platinum"), row("gold_platinum"), row("Gold"), row("Silver + Bronze"), row("silver_bronze"), row("Everything")].join("\n");
  const { routes, errors } = parseRoutesCsv(csv);
  assert.deepEqual(routes.map((r) => r.set), ["platinum", "platinum", "gold_platinum", "gold_platinum", "gold_platinum", "silver_bronze", "silver_bronze"]);
  assert.match(errors[0], /^Line 9: the route set "Everything" is not Platinum only, Gold \+ Platinum or Silver \+ Bronze/);
});

test("blank minutes per driveway and blank total minutes import as not filled in", () => {
  const csv = [HEADER, "TR1 Gold + Platinum,TR1,Petawawa,Gold + Platinum,2,30,0,0,14,,,no"].join("\n");
  const { routes } = parseRoutesCsv(csv);
  assert.equal(routes[0].minPerDriveway, null);
  assert.equal(routes[0].totalMinutes, null);
});

test("breakdown defaults to yes for PET- and PEM- units and to no for the rest", () => {
  const csv = [HEADER, "A,PET-A,Petawawa,Gold + Platinum,0,5,0,0,1,,,", "B,PEM-1,Pembroke,Gold + Platinum,0,5,0,0,1,,,", "C,TR1,Petawawa,Gold + Platinum,0,5,0,0,1,,,"].join("\n");
  const { routes, errors } = parseRoutesCsv(csv);
  assert.deepEqual(errors, []);
  assert.deepEqual(routes.map((r) => r.breakdown), [true, true, false]);
});

test("a breakdown row on a normal unit is refused with its line number", () => {
  const csv = [HEADER, "C,TR1,Petawawa,Gold + Platinum,0,5,0,0,1,,,yes"].join("\n");
  const { routes, errors } = parseRoutesCsv(csv);
  assert.equal(routes.length, 0);
  assert.match(errors[0], /^Line 2: a breakdown route must use the unit PET-A, PET-B or PEM-1, not TR1/);
});

test("a route id is made from the unit and the set, with a number added when it repeats", () => {
  const csv = [HEADER, "North,TR1,Petawawa,Gold + Platinum,0,5,0,0,1,,,no", "South,TR1,Petawawa,Gold + Platinum,0,6,0,0,1,,,no", "East,TR1,Petawawa,Gold + Platinum,0,7,0,0,1,,,no"].join("\n");
  assert.deepEqual(parseRoutesCsv(csv).routes.map((r) => r.id), ["tr1-gold_platinum", "tr1-gold_platinum-2", "tr1-gold_platinum-3"]);
});

test("a blank route name gets the same name the starting table uses", () => {
  const csv = [HEADER, ",TR5M,Pembroke,Gold + Platinum,0,5,0,0,1,,,no", ",TR1,Petawawa,Gold + Platinum,0,5,0,0,1,,,no"].join("\n");
  assert.deepEqual(parseRoutesCsv(csv).routes.map((r) => r.name), ["TR5M Gold", "TR1 Gold + Platinum"]);
});

test("Platinum stops in Pembroke import with a warning, because Platinum is not sold there", () => {
  const csv = [HEADER, "TR5M Gold,TR5M,Pembroke,Gold + Platinum,3,20,0,0,12,,,no"].join("\n");
  const { routes, warnings } = parseRoutesCsv(csv);
  assert.equal(routes.length, 1);
  assert.ok(warnings.some((w) => /^Line 2: TR5M Gold has Platinum stops in Pembroke, where Platinum is not sold\.$/.test(w)), warnings.join(" | "));
});

test("two routes with the same name import with a warning", () => {
  const csv = [HEADER, "Loop,TR1,Petawawa,Gold + Platinum,0,5,0,0,1,,,no", "loop,TR2,Petawawa,Gold + Platinum,0,5,0,0,1,,,no"].join("\n");
  const { routes, warnings } = parseRoutesCsv(csv);
  assert.equal(routes.length, 2);
  assert.ok(warnings.some((w) => /^Line 3: the route name "loop" is also on line 2\.$/.test(w)), warnings.join(" | "));
});

test("a route with no stops imports with a warning", () => {
  const csv = [HEADER, "Empty,TR1,Petawawa,Gold + Platinum,0,0,0,0,1,,,no"].join("\n");
  const { routes, warnings } = parseRoutesCsv(csv);
  assert.equal(routes.length, 1);
  assert.ok(warnings.some((w) => /^Line 2: Empty has no stops\.$/.test(w)), warnings.join(" | "));
});

test("a spreadsheet saved with semicolons instead of commas is still read", () => {
  const csv = [HEADER.replace(/,/g, ";"), "TR1 Gold + Platinum;TR1;Petawawa;Gold + Platinum;2;30;0;0;14;3;;no"].join("\n");
  const { routes, errors } = parseRoutesCsv(csv);
  assert.deepEqual(errors, []);
  assert.equal(routes[0].stops.gold, 30);
});

// ---------------------------------------------------------------------------
// mergeConfig
// ---------------------------------------------------------------------------

test("garbage in place of saved settings gives the defaults", () => {
  for (const garbage of [null, undefined, "not settings", 42, true, [], [1, 2, 3]]) {
    assert.deepEqual(mergeConfig(garbage), DEFAULT_CONFIG, `for ${JSON.stringify(garbage)}`);
  }
});

test("the merged settings never share memory with the defaults", () => {
  const merged = mergeConfig({});
  merged.tiers.gold.triggerCm = 99;
  merged.units[0].id = "CHANGED";
  merged.rules.drift.types.push("wet");
  assert.equal(DEFAULT_CONFIG.tiers.gold.triggerCm, 5);
  assert.equal(DEFAULT_CONFIG.units[0].id, "TR1");
  assert.deepEqual(DEFAULT_CONFIG.rules.drift.types, ["dry"]);
});

test("a setting added after the settings were saved is filled in from the defaults", () => {
  const saved = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  delete saved.rules.shadowEvents;
  delete saved.rules.liquidToSnow;
  delete saved.money.onCall.openHoursBefore;
  delete saved.walkways;
  saved.tiers.gold.triggerCm = 6;
  const merged = mergeConfig(saved);
  assert.equal(merged.rules.shadowEvents, DEFAULT_CONFIG.rules.shadowEvents);
  assert.deepEqual(merged.rules.liquidToSnow, DEFAULT_CONFIG.rules.liquidToSnow);
  assert.equal(merged.money.onCall.openHoursBefore, DEFAULT_CONFIG.money.onCall.openHoursBefore);
  assert.deepEqual(merged.walkways, DEFAULT_CONFIG.walkways);
  assert.equal(merged.tiers.gold.triggerCm, 6);
});

test("saved values are kept, including filled-in blanks", () => {
  const saved = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  saved.rules.clearBy = "06:30";
  saved.rules.bufferMin = 45;
  saved.tiers.platinum.confirmed = true;
  saved.money.salt.priceCentsPerApplication = 2500;
  saved.walkways.crewSize = 2;
  saved.towns.pembroke.travelFromYardMin = 22;
  const merged = mergeConfig(saved);
  assert.equal(merged.rules.clearBy, "06:30");
  assert.equal(merged.rules.bufferMin, 45);
  assert.equal(merged.tiers.platinum.confirmed, true);
  assert.equal(merged.money.salt.priceCentsPerApplication, 2500);
  assert.equal(merged.walkways.crewSize, 2);
  assert.equal(merged.towns.pembroke.travelFromYardMin, 22);
});

test("keys Scout does not know are dropped", () => {
  const saved = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  saved.mystery = { a: 1 };
  saved.rules.oldRule = 7;
  saved.units[0].colour = "green";
  const merged = mergeConfig(saved) as unknown as Record<string, unknown>;
  assert.equal("mystery" in merged, false);
  assert.equal("oldRule" in (merged.rules as Record<string, unknown>), false);
  assert.equal("colour" in (mergeConfig(saved).units[0] as unknown as Record<string, unknown>), false);
});

test("a value of the wrong kind falls back to the default for that one setting", () => {
  const saved = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  saved.rules.bufferMin = "thirty";
  saved.rules.clearBy = 700;
  saved.tiers.gold = "gold";
  saved.rules.heavyCm = 20;
  const merged = mergeConfig(saved);
  assert.equal(merged.rules.bufferMin, 30);
  assert.equal(merged.rules.clearBy, "07:00");
  assert.deepEqual(merged.tiers.gold, DEFAULT_CONFIG.tiers.gold);
  assert.equal(merged.rules.heavyCm, 20);
});

test("saved lists are taken whole, not mixed with the default lists", () => {
  const saved = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  saved.units = [{ id: "TR9", model: "Made-up tractor", town: "pembroke" }];
  saved.routes = [{ id: "tr9-gold_platinum", name: "TR9 Gold", slot: "TR9", town: "pembroke", set: "gold_platinum", stops: { gold: 12 }, km: 4 }];
  saved.walkways.routes = [];
  saved.rules.drift.types = ["dry", "average"];
  saved.rules.liquidToSnow.bands = [{ atOrAboveC: -2, ratio: 8 }];
  saved.tiers.platinum.towns = ["petawawa", "pembroke"];
  const merged = mergeConfig(saved);
  assert.equal(merged.units.length, 1);
  assert.deepEqual(merged.units[0], {
    id: "TR9", model: "Made-up tractor", town: "pembroke", blowerMaxDepthCm: { dry: null, average: null, wet: null },
    maxShiftHours: null, operatorCostCentsPerHour: null, fuelCostCentsPerHour: null,
  });
  assert.deepEqual(merged.routes, [{
    id: "tr9-gold_platinum", name: "TR9 Gold", slot: "TR9", town: "pembroke", set: "gold_platinum", breakdown: false,
    stops: { platinum: 0, gold: 12, silver: 0, bronze: 0 }, km: 4, minPerDriveway: null, totalMinutes: null,
  }]);
  assert.deepEqual(merged.walkways.routes, []);
  assert.deepEqual(merged.rules.drift.types, ["dry", "average"]);
  assert.deepEqual(merged.rules.liquidToSnow.bands, [{ atOrAboveC: -2, ratio: 8 }]);
  assert.deepEqual(merged.tiers.platinum.towns, ["petawawa", "pembroke"]);
});

test("a saved list with a broken entry is replaced by the default list", () => {
  const saved = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  saved.units = [{ id: "TR9", town: "pembroke" }, "TR10"];
  saved.routes = [{ id: "x", slot: "TR9", town: "moon", set: "gold_platinum" }];
  saved.rules.drift.types = ["fluffy"];
  saved.rules.liquidToSnow.bands = "none";
  const merged = mergeConfig(saved);
  assert.deepEqual(merged.units, DEFAULT_CONFIG.units);
  assert.deepEqual(merged.routes, DEFAULT_CONFIG.routes);
  assert.deepEqual(merged.rules.drift.types, DEFAULT_CONFIG.rules.drift.types);
  assert.deepEqual(merged.rules.liquidToSnow.bands, DEFAULT_CONFIG.rules.liquidToSnow.bands);
});

test("merging the defaults over themselves changes nothing", () => {
  assert.deepEqual(mergeConfig(JSON.parse(JSON.stringify(DEFAULT_CONFIG))), DEFAULT_CONFIG);
});

// ---------------------------------------------------------------------------
// validateConfig
// ---------------------------------------------------------------------------

test("the starting settings have no problems", () => {
  assert.deepEqual(validateConfig(DEFAULT_CONFIG), []);
});

test("a filled-in route table imported from CSV has no problems", () => {
  const c = cloneConfig(DEFAULT_CONFIG);
  c.routes = parseRoutesCsv(routesToCsv(filledRoutes())).routes;
  assert.deepEqual(validateConfig(c), []);
});

test("a trigger of 0 is refused in the owner's words", () => {
  assert.deepEqual(problemsAfter((c) => { c.tiers.gold.triggerCm = 0; }), ["Gold trigger must be more than 0 cm."]);
});

test("a trigger over 50 cm is refused", () => {
  assert.deepEqual(problemsAfter((c) => { c.tiers.bronze.triggerCm = 51; c.rules.heavyCm = 60; }), ["Bronze trigger must be 50 cm or less."]);
});

test("a tier sold in no town is refused", () => {
  assert.deepEqual(problemsAfter((c) => { c.tiers.silver.towns = []; }), ["Silver must be sold in at least one town."]);
});

test("passes per event must be 1 to 6", () => {
  assert.deepEqual(problemsAfter((c) => { c.tiers.gold.passes = 0; }), ["Gold passes per event must be a whole number from 1 to 6."]);
  assert.deepEqual(problemsAfter((c) => { c.tiers.platinum.passes = 7; }), ["Platinum passes per event must be a whole number from 1 to 6."]);
  assert.deepEqual(problemsAfter((c) => { c.tiers.platinum.passes = 6; }), []);
});

test("a clock setting that is not a clock time is refused", () => {
  assert.deepEqual(problemsAfter((c) => { c.rules.clearBy = "7am"; }), ["The clear-by time must be a clock time like 07:00."]);
  assert.deepEqual(problemsAfter((c) => { c.rules.quietHours.start = "25:00"; }), ["The quiet hours start must be a clock time like 07:00."]);
});

test("the night window must start before the clear-by time", () => {
  assert.deepEqual(problemsAfter((c) => { c.rules.nightWindow.start = "07:30"; }), ["The night window must start before the clear-by time (07:30 is not before 07:00)."]);
});

test("buffers must be 0 to 240 minutes", () => {
  assert.deepEqual(problemsAfter((c) => { c.rules.bufferMin = -5; }), ["The buffer before the deadline must be 0 minutes or more."]);
  assert.deepEqual(problemsAfter((c) => { c.rules.reportBeforeRollMin = 241; }), ["The report-to-yard lead time must be 240 minutes or less."]);
  assert.deepEqual(problemsAfter((c) => { c.rules.bufferMin = 0; c.rules.reportBeforeRollMin = 240; }), []);
});

test("the heavy event depth must be more than the largest trigger", () => {
  assert.deepEqual(problemsAfter((c) => { c.rules.heavyCm = 5; }), ["The heavy event depth (5 cm) must be more than the largest trigger (5 cm)."]);
});

test("the dry snow temperature must be below the wet snow temperature", () => {
  assert.deepEqual(problemsAfter((c) => { c.rules.snowType.dryAtOrBelowC = -1; }), ["The dry snow temperature (-1 C) must be below the wet snow temperature (-2 C)."]);
});

test("the dry snow ratio must be more than the wet snow ratio", () => {
  assert.deepEqual(problemsAfter((c) => { c.rules.snowType.drySlr = 9; }), ["The dry snow ratio (9) must be more than the wet snow ratio (9)."]);
});

test("snow ratio bands must run from warmest to coldest", () => {
  const problems = problemsAfter((c) => { c.rules.liquidToSnow.bands = [{ atOrAboveC: -4, ratio: 10 }, { atOrAboveC: -1, ratio: 7 }]; });
  assert.deepEqual(problems, ["Snow ratio bands must go from warmest to coldest: band 2 (-1 C) is not colder than band 1 (-4 C)."]);
});

test("snow ratios must be 1 to 40", () => {
  assert.deepEqual(problemsAfter((c) => { c.rules.liquidToSnow.bands[0].ratio = 0.5; }), ["Snow ratio band 1 ratio must be 1 or more."]);
  assert.deepEqual(problemsAfter((c) => { c.rules.liquidToSnow.coldestRatio = 41; }), ["The coldest snow ratio must be 40 or less."]);
});

test("the drifting gust speed cannot be above the likely drifting gust speed", () => {
  assert.deepEqual(problemsAfter((c) => { c.rules.drift.gustKph = 60; }), ["The drifting gust speed (60 km/h) cannot be more than the likely drifting gust speed (50 km/h)."]);
});

test("unit names must be filled in and used once", () => {
  assert.ok(problemsAfter((c) => { c.units[1].id = ""; }).includes("Unit 2 has no name."));
  assert.ok(problemsAfter((c) => { c.units[1].id = "TR1"; }).includes("The unit name TR1 is used more than once."));
});

test("a normal route must be assigned to one of the units", () => {
  assert.deepEqual(problemsAfter((c) => { c.routes[0].slot = "TR8"; }), ["TR1 Platinum only is assigned to TR8, which is not one of the units."]);
});

test("a breakdown route must be assigned to PET-A, PET-B or PEM-1", () => {
  const problems = problemsAfter((c) => { const r = c.routes.find((x) => x.breakdown); if (r) r.slot = "TR1"; });
  assert.deepEqual(problems, ["PET-A Platinum only is a breakdown route, so its unit must be PET-A, PET-B or PEM-1."]);
});

test("stops must be whole numbers, 0 or more", () => {
  assert.deepEqual(problemsAfter((c) => { c.routes[1].stops.gold = 12.5; }), ["TR1 Gold + Platinum Gold stops must be a whole number, 0 or more."]);
  assert.deepEqual(problemsAfter((c) => { c.routes[1].stops.platinum = -1; }), ["TR1 Gold + Platinum Platinum stops must be a whole number, 0 or more."]);
});

test("route distance cannot be negative", () => {
  assert.deepEqual(problemsAfter((c) => { c.routes[1].km = -2; }), ["TR1 Gold + Platinum distance must be 0 km or more."]);
});

test("a setting that may be blank must be more than 0 when it is filled in", () => {
  assert.deepEqual(problemsAfter((c) => { c.routes[1].minPerDriveway = 0; }), ["TR1 Gold + Platinum minutes per driveway must be more than 0, or left blank."]);
  assert.deepEqual(problemsAfter((c) => { c.units[0].blowerMaxDepthCm.wet = -3; }), ["TR1 blower depth limit for wet snow must be more than 0 cm, or left blank."]);
  assert.deepEqual(problemsAfter((c) => { c.walkways.crewSize = 0; }), ["The shovelling crew size must be more than 0, or left blank."]);
  assert.deepEqual(problemsAfter((c) => { c.routes[1].minPerDriveway = 3.5; c.units[0].blowerMaxDepthCm.wet = 15; c.walkways.crewSize = 2; }), []);
});

test("a shift limit cannot be longer than the hard shift cap", () => {
  assert.deepEqual(problemsAfter((c) => { c.units[2].maxShiftHours = 14; }), ["TR3 shift limit (14 hours) cannot be more than the hard shift cap (13 hours)."]);
  assert.deepEqual(problemsAfter((c) => { c.walkways.maxShiftHours = 16; }), ["The shovelling crew shift limit (16 hours) cannot be more than the hard shift cap (13 hours)."]);
  assert.deepEqual(problemsAfter((c) => { c.units[2].maxShiftHours = 13; }), []);
});

test("money is never negative, and a cost of 0 is allowed", () => {
  assert.deepEqual(problemsAfter((c) => { c.money.onCall.preEventLowCents = -100; }), ["The low pre-event on-call price cannot be negative."]);
  assert.deepEqual(problemsAfter((c) => { c.units[0].fuelCostCentsPerHour = -1; }), ["TR1 fuel cost per hour cannot be negative."]);
  assert.deepEqual(problemsAfter((c) => { c.money.salt.costCentsPerApplication = -1; }), ["The salt cost per application cannot be negative."]);
  assert.deepEqual(problemsAfter((c) => { c.units[0].operatorCostCentsPerHour = 0; }), []);
});

test("the pre-event on-call price range cannot be upside down", () => {
  assert.deepEqual(problemsAfter((c) => { c.money.onCall.preEventLowCents = 6000; }), ["The low pre-event on-call price cannot be more than the high one."]);
});

test("the weather pull must be every 15 to 720 minutes", () => {
  assert.deepEqual(problemsAfter((c) => { c.rules.pull.nearEventMin = 10; }), ["The near-event weather pull must be 15 minutes or more."]);
  assert.deepEqual(problemsAfter((c) => { c.rules.pull.normalMin = 721; }), ["The normal weather pull must be 720 minutes or less."]);
});

test("shadow mode events must be a whole number from 0 to 20", () => {
  assert.deepEqual(problemsAfter((c) => { c.rules.shadowEvents = 21; }), ["The number of shadow mode events must be 20 or less."]);
  assert.deepEqual(problemsAfter((c) => { c.rules.shadowEvents = 2.5; }), ["The number of shadow mode events must be a whole number."]);
  assert.deepEqual(problemsAfter((c) => { c.rules.shadowEvents = 0; }), []);
});

test("a number that is not a number is named plainly instead of crashing", () => {
  assert.deepEqual(problemsAfter((c) => { c.rules.bufferMin = Number.NaN; }), ["The buffer before the deadline must be a number."]);
});

test("an unknown time zone is refused", () => {
  assert.deepEqual(problemsAfter((c) => { c.timezone = "Mars/Olympus"; }), ['The time zone "Mars/Olympus" is not a time zone this server knows.']);
});

test("settings saved before the freezing drizzle minimum existed get the starting value", () => {
  const saved = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  delete saved.rules.ice.minHourlyMm;
  saved.rules.ice.freezingRainMm = 0.4;
  const merged = mergeConfig(saved);
  assert.equal(merged.rules.ice.minHourlyMm, 0.1);
  assert.equal(merged.rules.ice.freezingRainMm, 0.4);
  assert.deepEqual(validateConfig(merged), []);
});

test("a saved freezing drizzle minimum is kept, including 0", () => {
  for (const value of [0, 0.25, 5]) {
    const saved = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
    saved.rules.ice.minHourlyMm = value;
    assert.equal(mergeConfig(saved).rules.ice.minHourlyMm, value);
    assert.deepEqual(validateConfig(mergeConfig(saved)), []);
  }
});

test("the freezing drizzle minimum must be between 0 and 5 mm", () => {
  assert.deepEqual(problemsAfter((c) => { c.rules.ice.minHourlyMm = -0.1; }), ["The smallest hourly amount that counts as freezing rain must be 0 mm or more."]);
  assert.deepEqual(problemsAfter((c) => { c.rules.ice.minHourlyMm = 6; }), ["The smallest hourly amount that counts as freezing rain must be 5 mm or less."]);
  assert.deepEqual(problemsAfter((c) => { c.rules.ice.minHourlyMm = Number.NaN; }), ["The smallest hourly amount that counts as freezing rain must be a number."]);
});

test("settings saved before the winter season start existed get the starting value", () => {
  const saved = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  delete saved.rules.saltSeasonStart;
  const merged = mergeConfig(saved);
  assert.equal(merged.rules.saltSeasonStart, "08-01");
  assert.deepEqual(validateConfig(merged), []);
});

test("a saved winter season start is kept, written with two digits each", () => {
  for (const [saved, kept] of [["10-15", "10-15"], ["9-5", "09-05"], [" 07-01 ", "07-01"]]) {
    const raw = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
    raw.rules.saltSeasonStart = saved;
    assert.equal(mergeConfig(raw).rules.saltSeasonStart, kept, saved);
  }
});

test("a saved winter season start that cannot be read falls back to the starting value", () => {
  for (const bad of ["August 1", "13-01", "02-30", "02-29", "00-10", "", 801, null]) {
    const raw = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
    raw.rules.saltSeasonStart = bad;
    assert.equal(mergeConfig(raw).rules.saltSeasonStart, "08-01", String(bad));
  }
});

test("a winter season start that is not a month and day every year has is refused", () => {
  const refused = ["The winter season start must be a month and day like 08-01 (August 1), on a day every year has."];
  for (const bad of ["8-1", "August 1", "13-01", "04-31", "02-29", ""]) {
    assert.deepEqual(problemsAfter((c) => { c.rules.saltSeasonStart = bad; }), refused, bad);
  }
  for (const good of ["08-01", "01-01", "12-31", "02-28"]) {
    assert.deepEqual(problemsAfter((c) => { c.rules.saltSeasonStart = good; }), [], good);
  }
});

test("several problems are all listed, one line each", () => {
  const problems = problemsAfter((c) => { c.tiers.gold.triggerCm = 0; c.rules.shadowEvents = 99; c.units[0].id = ""; });
  assert.ok(problems.length >= 3);
  assert.ok(problems.includes("Gold trigger must be more than 0 cm."));
  assert.ok(problems.includes("The number of shadow mode events must be 20 or less."));
});

test("merged garbage always passes the checks, because it is the defaults", () => {
  assert.deepEqual(validateConfig(mergeConfig("garbage")), []);
});

// ---------------------------------------------------------------------------
// Routes CSV: text a spreadsheet would run as a formula, and the row limit
// ---------------------------------------------------------------------------

/** The first route of the starting table with another name and unit. All made up. */
function oneRoute(name: string, slot = "TR1"): RouteConfig[] {
  return [{ ...blankRoutes()[0], name, slot }];
}

test("a route name a spreadsheet would run as a formula is written with a single quote in front", () => {
  for (const [name, cell] of [
    ["=SUM(A1:A9)", "'=SUM(A1:A9)"],
    ["+1 made-up route", "'+1 made-up route"],
    ["-made-up route", "'-made-up route"],
    ["@made-up", "'@made-up"],
  ]) {
    const line = routesToCsv(oneRoute(name)).split("\n")[1];
    assert.ok(line.startsWith(`${cell},TR1,`), `${name} gave ${line}`);
  }
});

test("a formula with a comma or a quote mark in it is guarded and then quoted", () => {
  const line = routesToCsv(oneRoute('=HYPERLINK("made-up","x")')).split("\n")[1];
  assert.ok(line.startsWith(`"'=HYPERLINK(""made-up"",""x"")",TR1,`), line);
});

test("a name that starts with a tab or a carriage return is guarded too", () => {
  assert.ok(routesToCsv(oneRoute("\t=1+1")).split("\n")[1].startsWith(`"'\t=1+1",TR1,`));
  assert.ok(routesToCsv(oneRoute("\r=1+1")).startsWith(`${HEADER}\n"'\r=1+1",TR1,`));
});

test("an ordinary name is written as it is, with no quote in front", () => {
  for (const name of ["TR1 Gold + Platinum", "North loop - east side", "Route 7 = long one", "'Round the lake"]) {
    const line = routesToCsv(oneRoute(name)).split("\n")[1];
    assert.ok(line.startsWith(`${name},TR1,`), line);
  }
});

test("numbers are never given a quote in front", () => {
  const lines = routesToCsv(filledRoutes()).split("\n").slice(1).filter((l) => l !== "");
  assert.ok(lines.length > 0);
  for (const line of lines) assert.doesNotMatch(line, /'/);
});

test("a unit a spreadsheet would run as a formula is guarded as well", () => {
  const line = routesToCsv(oneRoute("Made-up route", "=TR1")).split("\n")[1];
  assert.ok(line.startsWith("Made-up route,'=TR1,"), line);
});

test("an export with guarded names reads back with the names it started with", () => {
  const names = ["=SUM(A1:A9)", "+1 made-up route", "-made-up route", "@made-up", '=HYPERLINK("made-up","x")', "'Round the lake", "'=already quoted", "''=twice quoted", "Plain made-up route"];
  const routes = names.map((name) => oneRoute(name)[0]);
  const back = parseRoutesCsv(routesToCsv(routes));
  assert.deepEqual(back.errors, []);
  assert.deepEqual(back.routes.map((r) => r.name), names);
});

test("a guarded unit reads back as the unit it was", () => {
  const back = parseRoutesCsv(routesToCsv(oneRoute("Made-up route", "-TR9")));
  assert.deepEqual(back.errors, []);
  assert.equal(back.routes[0].slot, "-TR9");
});

test("a typed name that only starts with an apostrophe keeps it on import", () => {
  const csv = `${HEADER}\n'Round the lake,TR1,Petawawa,Gold + Platinum,0,5,0,0,3,,,no\n`;
  assert.equal(parseRoutesCsv(csv).routes[0].name, "'Round the lake");
});

test("a file with more than 500 rows is refused whole, in plain words", () => {
  const row = "Made-up route,TR1,Petawawa,Gold + Platinum,0,5,0,0,3,,,no";
  const tooMany = parseRoutesCsv(`${HEADER}\n${Array(501).fill(row).join("\n")}\n`);
  assert.deepEqual(tooMany.routes, []);
  assert.deepEqual(tooMany.errors, ["The file has 501 rows under the column names, and a route table can have 500 at most. Check that it is the right file. Nothing was imported."]);
  assert.deepEqual(tooMany.warnings, []);
});

test("a file with exactly 500 rows is read", () => {
  const row = "Made-up route,TR1,Petawawa,Gold + Platinum,0,5,0,0,3,,,no";
  const full = parseRoutesCsv(`${HEADER}\n${Array(500).fill(row).join("\n")}\n`);
  assert.deepEqual(full.errors, []);
  assert.equal(full.routes.length, 500);
});

// ---------------------------------------------------------------------------
// validateConfig: upper limits
// ---------------------------------------------------------------------------

const LONG = "x".repeat(81);
const JUST_FITS = "x".repeat(80);

test("the made-up settings the other tests run on have no problems", () => {
  assert.deepEqual(validateConfig(makeFixtureConfig()), []);
});

test("more than 200 routes is refused with one line, not one line per route", () => {
  const problems = problemsAfter((c) => {
    c.routes = Array.from({ length: 201 }, (_, i) => ({ ...c.routes[0], id: `made-up-${i}`, name: `Made-up route ${i}` }));
  });
  assert.deepEqual(problems, ["There are 201 routes. Scout can keep 200 at most."]);
});

test("exactly 200 routes is allowed", () => {
  const problems = problemsAfter((c) => {
    c.routes = Array.from({ length: 200 }, (_, i) => ({ ...c.routes[0], id: `made-up-${i}`, name: `Made-up route ${i}` }));
  });
  assert.deepEqual(problems, []);
});

test("a huge route table is refused quickly: routes past the limit are not looked at", () => {
  const problems = problemsAfter((c) => {
    c.routes = Array.from({ length: 5000 }, (_, i) => ({ ...c.routes[0], id: "", name: `Made-up route ${i}`, km: -1 }));
  });
  assert.equal(problems[0], "There are 5000 routes. Scout can keep 200 at most.");
  assert.ok(problems.length <= 1 + 200 * 2, `${problems.length} lines`);
});

test("more than 50 units is refused", () => {
  const problems = problemsAfter((c) => {
    const first = c.units[0];
    c.units = [...c.units, ...Array.from({ length: 51 - c.units.length }, (_, i) => ({ ...first, id: `MADE-UP-${i}` }))];
  });
  assert.deepEqual(problems, ["There are 51 units. Scout can keep 50 at most."]);
});

test("more than 50 walkway routes is refused", () => {
  const problems = problemsAfter((c) => {
    const first = c.walkways.routes[0];
    c.walkways.routes = Array.from({ length: 51 }, (_, i) => ({ ...first, id: `made-up-walk-${i}`, name: `Made-up walkway ${i}` }));
  });
  assert.deepEqual(problems, ["There are 51 walkway routes. Scout can keep 50 at most."]);
});

test("a route name over 80 characters is refused without repeating it", () => {
  const problems = problemsAfter((c) => { c.routes[0].name = LONG; });
  assert.deepEqual(problems, ["Route 1 name must be 80 characters or fewer."]);
  assert.deepEqual(problemsAfter((c) => { c.routes[0].name = JUST_FITS; }), []);
});

test("a route id over 80 characters is refused", () => {
  assert.deepEqual(problemsAfter((c) => { c.routes[0].id = LONG; }), [`${DEFAULT_CONFIG.routes[0].name} id must be 80 characters or fewer.`]);
});

test("a unit name over 80 characters is refused without repeating it", () => {
  const problems = problemsAfter((c) => { c.units[0].id = LONG; });
  assert.ok(problems.includes("Unit 1 name must be 80 characters or fewer."));
  for (const line of problems) assert.ok(line.length < 200, line);
});

test("a unit model over 80 characters is refused", () => {
  assert.deepEqual(problemsAfter((c) => { c.units[0].model = LONG; }), [`${DEFAULT_CONFIG.units[0].id} model must be 80 characters or fewer.`]);
});

test("a route assigned to an overlong unit is named with the unit cut short", () => {
  const problems = problemsAfter((c) => { c.routes[0].slot = "y".repeat(500); c.routes[0].breakdown = false; });
  const name = DEFAULT_CONFIG.routes[0].name;
  assert.deepEqual(problems, [`${name} unit must be 80 characters or fewer.`, `${name} is assigned to ${"y".repeat(80)}..., which is not one of the units.`]);
});

test("a walkway route name or id over 80 characters is refused", () => {
  assert.deepEqual(problemsAfter((c) => { c.walkways.routes[0].name = LONG; }), ["Walkway route 1 name must be 80 characters or fewer."]);
  assert.deepEqual(problemsAfter((c) => { c.walkways.routes[0].id = LONG; }), [`${DEFAULT_CONFIG.walkways.routes[0].name} id must be 80 characters or fewer.`]);
});

test("a town name over 80 characters is refused", () => {
  assert.deepEqual(problemsAfter((c) => { c.towns.pembroke.name = LONG; }), ["The Pembroke town name must be 80 characters or fewer."]);
});

test("the yard address may be up to 200 characters and no more", () => {
  assert.deepEqual(problemsAfter((c) => { c.yard.address = "x".repeat(200); }), []);
  assert.deepEqual(problemsAfter((c) => { c.yard.address = "x".repeat(201); }), ["The yard address must be 200 characters or fewer."]);
});

test("an overlong time zone is refused without printing all of it", () => {
  const problems = problemsAfter((c) => { c.timezone = "z".repeat(5000); });
  assert.deepEqual(problems, [`The time zone "${"z".repeat(80)}..." is not a time zone this server knows.`]);
});

test("stops on a route are capped at 5000 for each package", () => {
  const name = DEFAULT_CONFIG.routes[0].name;
  assert.deepEqual(problemsAfter((c) => { c.routes[0].stops.gold = 5001; }), [`${name} Gold stops must be 5000 or less.`]);
  assert.deepEqual(problemsAfter((c) => { c.routes[0].stops.gold = 5000; }), []);
});

test("stops on a walkway route are capped at 5000", () => {
  const name = DEFAULT_CONFIG.walkways.routes[0].name;
  assert.deepEqual(problemsAfter((c) => { c.walkways.routes[0].stops = 5001; }), [`${name} stops must be 5000 or less.`]);
});

test("a route distance is capped at 2000 km", () => {
  const name = DEFAULT_CONFIG.routes[0].name;
  assert.deepEqual(problemsAfter((c) => { c.routes[0].km = 2000.5; }), [`${name} distance must be 2000 km or less.`]);
  assert.deepEqual(problemsAfter((c) => { c.routes[0].km = 2000; }), []);
});

test("every minutes setting is capped at 10000", () => {
  const route = DEFAULT_CONFIG.routes[0].name;
  const walk = DEFAULT_CONFIG.walkways.routes[0].name;
  assert.deepEqual(problemsAfter((c) => { c.routes[0].minPerDriveway = 10001; }), [`${route} minutes per driveway must be 10000 or less, or left blank.`]);
  assert.deepEqual(problemsAfter((c) => { c.routes[0].totalMinutes = 10001; }), [`${route} total route minutes must be 10000 or less, or left blank.`]);
  assert.deepEqual(problemsAfter((c) => { c.walkways.routes[0].minPerStop = 10001; }), [`${walk} minutes per stop must be 10000 or less, or left blank.`]);
  assert.deepEqual(problemsAfter((c) => { c.walkways.routes[0].totalMinutes = 10001; }), [`${walk} total minutes must be 10000 or less, or left blank.`]);
  assert.deepEqual(problemsAfter((c) => { c.money.onCall.minPerStop = 10001; }), ["The minutes one on-call stop adds must be 10000 or less, or left blank."]);
  assert.deepEqual(problemsAfter((c) => { c.rules.materialStartShiftMin = 10001; }), ["The start time change that counts as a material change must be 10000 minutes or less."]);
  assert.deepEqual(problemsAfter((c) => { c.routes[0].totalMinutes = 10000; c.routes[0].minPerDriveway = 10000; c.rules.materialStartShiftMin = 10000; }), []);
});

test("an hourly cost is capped at $10,000 an hour", () => {
  const unit = DEFAULT_CONFIG.units[0].id;
  assert.deepEqual(problemsAfter((c) => { c.units[0].operatorCostCentsPerHour = 1_000_001; }), [`${unit} operator cost per hour must be $10,000 or less.`]);
  assert.deepEqual(problemsAfter((c) => { c.units[0].fuelCostCentsPerHour = 1_000_001; }), [`${unit} fuel cost per hour must be $10,000 or less.`]);
  assert.deepEqual(problemsAfter((c) => { c.walkways.costCentsPerHour = 1_000_001; }), ["The shovelling crew cost per hour must be $10,000 or less."]);
  assert.deepEqual(problemsAfter((c) => { c.units[0].operatorCostCentsPerHour = 1_000_000; c.walkways.costCentsPerHour = 12_000; }), []);
});

test("an hourly cost may still be blank, and still cannot be negative", () => {
  const unit = DEFAULT_CONFIG.units[0].id;
  assert.deepEqual(problemsAfter((c) => { c.units[0].operatorCostCentsPerHour = null; }), []);
  assert.deepEqual(problemsAfter((c) => { c.units[0].operatorCostCentsPerHour = -1; }), [`${unit} operator cost per hour cannot be negative.`]);
});
