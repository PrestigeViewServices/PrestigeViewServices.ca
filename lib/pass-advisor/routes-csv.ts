import type { Config, RouteConfig, RouteSet, Tier, TownId } from "./types";
import { TIERS, TOWNS } from "./types";
import { BREAKDOWN_SLOTS, DEFAULT_CONFIG, routeStops } from "./defaults";

/**
 * The route table as a spreadsheet: the owner exports it, edits it in Excel or
 * Google Sheets, and imports it back. Pure text in, plain objects out. A bad
 * row never stops the import: it is skipped and reported with its line number.
 */

/** The columns `routesToCsv` writes and `parseRoutesCsv` reads, in order. */
export const ROUTES_CSV_HEADER =
  "Route name,Unit,Town,Route set,Platinum stops,Gold stops,Silver stops,Bronze stops,Km,Avg minutes per driveway,Total route minutes,Breakdown";

type Column = "name" | "slot" | "town" | "set" | Tier | "km" | "minPerDriveway" | "totalMinutes" | "breakdown";

/** What each column is called when we talk about it in an error or warning. */
const COLUMN_LABEL: Record<Column, string> = {
  name: "Route name", slot: "Unit", town: "Town", set: "Route set",
  platinum: "Platinum stops", gold: "Gold stops", silver: "Silver stops", bronze: "Bronze stops",
  km: "Km", minPerDriveway: "Avg minutes per driveway", totalMinutes: "Total route minutes", breakdown: "Breakdown",
};

/** Other headings people type for the same column. Compared with case, spaces and punctuation removed. */
const ALIASES: Record<Column, string[]> = {
  name: ["routename", "route", "name"],
  slot: ["unit", "slot", "tractor", "unitslot", "unitorslot"],
  town: ["town", "city", "area"],
  set: ["routeset", "set", "tiers", "packages", "package"],
  platinum: ["platinumstops", "platinum", "platinumdriveways"],
  gold: ["goldstops", "gold", "golddriveways"],
  silver: ["silverstops", "silver", "silverdriveways"],
  bronze: ["bronzestops", "bronze", "bronzedriveways"],
  km: ["km", "kms", "kilometres", "kilometers", "distance", "distancekm", "routekm"],
  minPerDriveway: ["avgminutesperdriveway", "averageminutesperdriveway", "minutesperdriveway", "avgminperdriveway", "minperdriveway"],
  totalMinutes: ["totalrouteminutes", "totalminutes", "routeminutes", "totalmin", "minutes"],
  breakdown: ["breakdown", "breakdownset", "breakdownroute"],
};

const REQUIRED: Column[] = ["slot", "town", "set"];
const SET_LABEL: Record<RouteSet, string> = { platinum: "Platinum only", gold_platinum: "Gold + Platinum", silver_bronze: "Silver + Bronze" };
/** Which tiers belong on each kind of route. */
const SET_TIERS: Record<RouteSet, Tier[]> = { platinum: ["platinum"], gold_platinum: ["gold", "platinum"], silver_bronze: ["silver", "bronze"] };

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The most rows under the column names. A route table is a few dozen rows: anything this long is the wrong file. */
const MAX_ROWS = 500;

/**
 * Text a spreadsheet would run as a formula when it opens the file: it starts
 * with =, +, -, @, a tab or a carriage return. `routesToCsv` puts a single
 * quote in front of such text, and `parseRoutesCsv` takes that one quote off
 * again, so an export read back in gives the same names. Text that already
 * starts with single quotes ahead of such a character is guarded too, so the
 * quote taken off on the way in is always the one put on.
 */
const FORMULA_START = /^'*[=+\-@\t\r]/;
const GUARDED = /^'+[=+\-@\t\r]/;
const unguard = (s: string) => (GUARDED.test(s) ? s.slice(1) : s);

type Row = { line: number; cells: string[] };

/** Comma, semicolon or tab: whichever the first line with text uses most. */
function delimiterOf(text: string): string {
  const first = text.split(/\r\n|\r|\n/).find((l) => l.trim() !== "") ?? "";
  let best = ",";
  let bestCount = 0;
  for (const d of [",", ";", "\t"]) {
    const count = first.split(d).length - 1;
    if (count > bestCount) { best = d; bestCount = count; }
  }
  return best;
}

/** Split CSV text into rows of trimmed cells. Handles quotes, doubled quotes, commas and line breaks inside quotes, CRLF and blank lines. */
function splitCsv(text: string): { rows: Row[]; unclosedQuoteLine: number | null } {
  const s = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const delimiter = delimiterOf(s);
  const rows: Row[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let quoteLine = 1;
  let line = 1;
  let rowLine = 1;
  const endRow = () => {
    cells.push(cell);
    const trimmed = cells.map((c) => c.trim());
    if (trimmed.some((c) => c !== "")) rows.push({ line: rowLine, cells: trimmed });
    cells = [];
    cell = "";
  };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else {
        if (ch === "\n") line++;
        cell += ch;
      }
      continue;
    }
    if (ch === '"' && cell.trim() === "") { quoted = true; quoteLine = line; cell = ""; continue; }
    if (ch === delimiter) { cells.push(cell); cell = ""; continue; }
    if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      endRow();
      line++;
      rowLine = line;
      continue;
    }
    cell += ch;
  }
  endRow();
  return { rows, unclosedQuoteLine: quoted ? quoteLine : null };
}

/** "" is blank (null). Anything that is not a plain number is "bad". */
function readNumber(raw: string): number | null | "bad" {
  if (raw === "") return null;
  if (!/^-?\d+(\.\d+)?$/.test(raw)) return "bad";
  return Number(raw);
}

function readTown(raw: string, config: Config): TownId | null {
  const s = raw.toLowerCase();
  if (s === "") return null;
  for (const town of TOWNS) {
    if (s === town || s === (config.towns[town]?.name ?? "").toLowerCase()) return town;
  }
  // A short form such as "Pet" or "Pem" is fine when only one town starts that way.
  const starts = TOWNS.filter((town) => s.length >= 3 && town.startsWith(s));
  return starts.length === 1 ? starts[0] : null;
}

/** "Platinum only", "Gold + Platinum", "Silver + Bronze", or the keys. Read by which tier names appear. */
function readSet(raw: string): RouteSet | null {
  const s = raw.toLowerCase();
  const has = (word: string) => s.includes(word);
  const top = has("platinum") || has("gold");
  const lower = has("silver") || has("bronze");
  if (top && lower) return null;
  if (lower) return "silver_bronze";
  if (has("gold")) return "gold_platinum";
  if (has("platinum")) return "platinum";
  return null;
}

function readYesNo(raw: string): boolean | null | "bad" {
  const s = raw.toLowerCase();
  if (s === "") return null;
  if (["yes", "y", "true", "1", "x"].includes(s)) return true;
  if (["no", "n", "false", "0"].includes(s)) return false;
  return "bad";
}

/** The name a route gets when the sheet leaves it blank: the same scheme as the starting route table. */
function defaultName(slot: string, town: TownId, set: RouteSet, config: Config): string {
  const platinumSoldHere = config.tiers.platinum.towns.includes(town);
  const label = set === "gold_platinum" && !platinumSoldHere ? "Gold" : SET_LABEL[set];
  return `${slot} ${label}`;
}

/**
 * Read a route table from CSV text. The header row is required. Each bad row
 * gives one plain error with its line number and is skipped; nothing at all is
 * imported when the header is wrong, or when the file has more than 500 rows.
 * `config` is only used for town names and for knowing which packages are sold
 * where (for the warnings).
 */
export function parseRoutesCsv(text: string, config: Config = DEFAULT_CONFIG): { routes: RouteConfig[]; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const { rows, unclosedQuoteLine } = splitCsv(typeof text === "string" ? text : "");
  if (rows.length === 0) return { routes: [], errors: ["The file is empty. The first row must be the column names."], warnings };
  if (rows.length - 1 > MAX_ROWS) {
    return {
      routes: [],
      errors: [`The file has ${rows.length - 1} rows under the column names, and a route table can have ${MAX_ROWS} at most. Check that it is the right file. Nothing was imported.`],
      warnings: [],
    };
  }

  // Header: find which position holds which column.
  const header = rows[0];
  const at = new Map<Column, number>();
  const unused: string[] = [];
  header.cells.forEach((cellText, index) => {
    const key = squash(cellText);
    if (key === "") return;
    const column = (Object.keys(ALIASES) as Column[]).find((c) => ALIASES[c].includes(key));
    if (!column) { unused.push(cellText); return; }
    if (at.has(column)) { warnings.push(`The column "${cellText}" appears twice: the first one is used.`); return; }
    at.set(column, index);
  });
  const missing = REQUIRED.filter((c) => !at.has(c));
  if (missing.length > 0) {
    return {
      routes: [],
      errors: [`The first row must be the column names. Missing: ${missing.map((c) => COLUMN_LABEL[c]).join(", ")}. Nothing was imported.`],
      warnings: [],
    };
  }
  for (const u of unused) warnings.push(`The column "${u}" is not used and was ignored.`);
  const absent = (Object.keys(COLUMN_LABEL) as Column[]).filter((c) => !at.has(c) && !REQUIRED.includes(c) && c !== "name" && c !== "breakdown");
  for (const c of absent) {
    const blankMeans = c === "minPerDriveway" || c === "totalMinutes" ? "left blank" : "set to 0";
    warnings.push(`There is no "${COLUMN_LABEL[c]}" column: it is ${blankMeans} on every route.`);
  }
  if (unclosedQuoteLine != null) errors.push(`Line ${unclosedQuoteLine}: a quote mark is opened and never closed. Check the rows from this line down.`);

  const routes: RouteConfig[] = [];
  const idCount = new Map<string, number>();
  const nameLines = new Map<string, number>();
  const get = (row: Row, c: Column): string => {
    const index = at.get(c);
    return index == null ? "" : row.cells[index] ?? "";
  };

  for (const row of rows.slice(1)) {
    const bad: string[] = [];
    if (row.cells.slice(header.cells.length).some((c) => c !== "")) {
      bad.push("it has more columns than the header (a comma inside a name needs quote marks around the name)");
    }

    const slot = unguard(get(row, "slot")).toUpperCase();
    if (slot === "") bad.push("the unit is blank");

    const townText = get(row, "town");
    const town = readTown(townText, config);
    if (!town) bad.push(townText === "" ? "the town is blank" : `the town "${townText}" is not ${TOWNS.map((t) => config.towns[t]?.name ?? cap(t)).join(" or ")}`);

    const setText = get(row, "set");
    const set = readSet(setText);
    if (!set) bad.push(setText === "" ? "the route set is blank" : `the route set "${setText}" is not Platinum only, Gold + Platinum or Silver + Bronze`);

    const stops: Record<Tier, number> = { platinum: 0, gold: 0, silver: 0, bronze: 0 };
    for (const tier of TIERS) {
      const raw = get(row, tier);
      const n = readNumber(raw);
      if (n === null) continue;
      if (n === "bad" || n < 0 || !Number.isInteger(n)) bad.push(`${cap(tier)} stops "${raw}" must be a whole number, 0 or more`);
      else stops[tier] = n;
    }

    let km = 0;
    const kmRaw = get(row, "km");
    const kmRead = readNumber(kmRaw);
    if (kmRead === "bad" || (kmRead !== null && kmRead < 0)) bad.push(`km "${kmRaw}" must be a number, 0 or more`);
    else if (kmRead !== null) km = kmRead;

    const line = row.line;
    const blankable = (c: "minPerDriveway" | "totalMinutes", label: string): number | null => {
      const raw = get(row, c);
      const n = readNumber(raw);
      if (n === null) return null;
      if (n === "bad" || n < 0) { bad.push(`${label} "${raw}" must be a number more than 0, or blank`); return null; }
      if (n === 0) { warnings.push(`Line ${line}: ${label} is 0, so it was left blank.`); return null; }
      return n;
    };
    const minPerDriveway = blankable("minPerDriveway", "minutes per driveway");
    const totalMinutes = blankable("totalMinutes", "total route minutes");

    const isBreakdownSlot = slot.startsWith("PET-") || slot.startsWith("PEM-");
    const breakdownRaw = get(row, "breakdown");
    const breakdownRead = readYesNo(breakdownRaw);
    let breakdown = isBreakdownSlot;
    if (breakdownRead === "bad") bad.push(`breakdown "${breakdownRaw}" must be yes or no`);
    else if (breakdownRead !== null) breakdown = breakdownRead;
    if (slot !== "" && breakdownRead !== "bad") {
      if (breakdown && !BREAKDOWN_SLOTS.includes(slot)) bad.push(`a breakdown route must use the unit ${BREAKDOWN_SLOTS.slice(0, -1).join(", ")} or ${BREAKDOWN_SLOTS[BREAKDOWN_SLOTS.length - 1]}, not ${slot}`);
      if (!breakdown && BREAKDOWN_SLOTS.includes(slot)) bad.push(`${slot} is a breakdown slot, so breakdown cannot be no`);
    }

    if (bad.length > 0 || !town || !set) {
      errors.push(`Line ${row.line}: ${bad.join("; ")}. This row was skipped.`);
      continue;
    }

    const name = unguard(get(row, "name")) || defaultName(slot, town, set, config);
    const baseId = `${slot}-${set}`.toLowerCase();
    const seen = (idCount.get(baseId) ?? 0) + 1;
    idCount.set(baseId, seen);
    const route: RouteConfig = {
      id: seen === 1 ? baseId : `${baseId}-${seen}`,
      name, slot, town, set, breakdown, stops, km, minPerDriveway, totalMinutes,
    };
    routes.push(route);

    // Things that import fine but look wrong.
    const townName = config.towns[town]?.name ?? cap(town);
    for (const tier of TIERS) {
      if (stops[tier] > 0 && !config.tiers[tier].towns.includes(town)) {
        warnings.push(`Line ${row.line}: ${name} has ${cap(tier)} stops in ${townName}, where ${cap(tier)} is not sold.`);
      } else if (stops[tier] > 0 && !SET_TIERS[set].includes(tier)) {
        warnings.push(`Line ${row.line}: ${name} is a ${SET_LABEL[set]} route but has ${cap(tier)} stops.`);
      }
    }
    if (routeStops(route) === 0) warnings.push(`Line ${row.line}: ${name} has no stops.`);
    const nameKey = name.toLowerCase();
    const firstLine = nameLines.get(nameKey);
    if (firstLine != null) warnings.push(`Line ${row.line}: the route name "${name}" is also on line ${firstLine}.`);
    else nameLines.set(nameKey, row.line);
  }

  if (rows.length === 1) errors.push("The file has column names but no routes under them.");
  return { routes, errors, warnings };
}

/**
 * Quote a cell only when it needs it. Text a spreadsheet would run as a
 * formula (see FORMULA_START) gets a single quote in front first, so it opens
 * as plain text. Numbers are written as they are.
 */
function csvCell(value: string | number | null): string {
  const raw = value == null ? "" : String(value);
  const s = typeof value === "string" && FORMULA_START.test(raw) ? `'${raw}` : raw;
  return /[",;\t\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Write the route table with the same columns `parseRoutesCsv` reads, so an export can be edited and imported back. */
export function routesToCsv(routes: RouteConfig[]): string {
  const lines = routes.map((r) =>
    [
      r.name, r.slot, cap(r.town), SET_LABEL[r.set],
      r.stops.platinum, r.stops.gold, r.stops.silver, r.stops.bronze,
      r.km, r.minPerDriveway, r.totalMinutes, r.breakdown ? "yes" : "no",
    ].map(csvCell).join(","),
  );
  return [ROUTES_CSV_HEADER, ...lines].join("\n") + "\n";
}
