import type { Config, RouteConfig, RouteSet, SnowType, Tier, TownId, UnitConfig, WalkwayRoute } from "./types";
import { TIERS, TOWNS } from "./types";
import { BREAKDOWN_SLOTS, BREAKDOWN_SLOT_TOWN, DEFAULT_CONFIG, STAND_INS, cloneConfig, routeMinutes, routeStops, walkwayMinutes } from "./defaults";
import { monthDayText, parseMonthDay } from "./run-shared";

/**
 * The Settings and Routes screens, as plain data.
 *
 * Every setting the owner can edit is described once here: its form field
 * name, its label, how to show the saved value and how to read back what was
 * typed. The page draws its inputs from this list and the save action reads
 * the posted form with the same list, so a field can never be drawn under one
 * name and read under another.
 *
 * Pure: text in, a Config out. This file only checks that what was typed is
 * the right kind of thing (a number, an amount of dollars, a clock time).
 * Whether the numbers make sense together is validateConfig's job, and the
 * store runs it before anything is saved.
 */

/** A posted form as plain text: field name to what was typed. A box that was not ticked is simply absent. */
export type Fields = Record<string, string>;

export type FieldKind = "number" | "whole" | "dollars" | "percent" | "clock" | "text" | "tick" | "choice" | "hidden";
export type FieldBadge = "FILL IN" | "CONFIRM" | null;
export type FieldOption = { value: string; label: string };

/** One input on the Settings page, ready to draw. */
export type FieldSpec = {
  /** The form field name. */
  name: string;
  label: string;
  kind: FieldKind;
  /** What the form shows now: "" for a blank, "on" for a ticked box. */
  value: string;
  /** True when the owner may leave it empty (stored as "not filled in yet"). */
  blankOk: boolean;
  /** True when a minus sign makes sense (temperatures, map coordinates). */
  signed: boolean;
  /** "cm", "minutes", "$" and so on. Empty when there is none. */
  unit: string;
  hint: string;
  /** The sub-heading this field sits under ("Gold", "TR1"). Empty for none. */
  group: string;
  options: FieldOption[];
  badge: FieldBadge;
  /** Shown next to the badge: the stand-in in use, or what is left out, until the value is filled in. */
  standIn: string;
};

export const SECTION_IDS = [
  "tiers", "times", "events", "snow", "drift", "ice", "ridge", "forecast", "shadow", "towns", "fleet", "walkways", "money",
] as const;
export type SectionId = (typeof SECTION_IDS)[number];

export function isSectionId(s: unknown): s is SectionId {
  return typeof s === "string" && (SECTION_IDS as readonly string[]).includes(s);
}

const SNOW_TYPES: SnowType[] = ["dry", "average", "wet"];
const ROUTE_SETS: RouteSet[] = ["platinum", "gold_platinum", "silver_bronze"];
const SIZES = ["one_car", "two_car", "three_plus", "long_rural"] as const;
type Size = (typeof SIZES)[number];
const SIZE_LABEL: Record<Size, string> = {
  one_car: "One car driveway", two_car: "Two car driveway", three_plus: "Three cars or more", long_rural: "Long rural driveway",
};

export const ROUTE_SET_LABEL: Record<RouteSet, string> = {
  platinum: "Platinum only", gold_platinum: "Gold + Platinum", silver_bronze: "Silver + Bronze",
};

/** The slots of the breakdown route set live in defaults.ts. Handed on here for the Routes page. */
export { BREAKDOWN_SLOTS };

/** A made-up row for the CSV help on the Routes page, in the column order of ROUTES_CSV_HEADER (routes-csv.ts). */
export const ROUTES_CSV_EXAMPLE_ROW = "Made-up loop,TR1,Petawawa,Gold + Platinum,4,10,0,0,12.5,4,,no";

/** The most water-to-snow bands the form will read. A form limit, not a rule. */
export const BAND_ROWS_MAX = 24;

const STALE_FLEET = "The fleet was changed somewhere else while this form was open. Nothing was saved. Reload the page and try again.";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const pad = (n: number) => String(n).padStart(2, "0");
const isBlank = (raw: string | undefined) => raw === undefined || raw.trim() === "";
const isOn = (raw: string | undefined) => raw === "on" || raw === "true" || raw === "yes" || raw === "1";
const isTown = (v: unknown): v is TownId => typeof v === "string" && (TOWNS as string[]).includes(v);
const isSet = (v: unknown): v is RouteSet => typeof v === "string" && (ROUTE_SETS as string[]).includes(v);
/** What was typed, quoted back in a problem line, cut short so a pasted page of text does not fill the screen. */
const quote = (raw: string) => {
  const s = raw.trim();
  return `"${s.length > 40 ? `${s.slice(0, 40)}...` : s}"`;
};

// ---------------------------------------------------------------------------
// Reading what was typed
// ---------------------------------------------------------------------------

export type Read<T> = { ok: true; value: T } | { ok: false; problem: string };

/**
 * Tidy what was typed into a plain number ("1,250" is 1250, "2,5" is 2.5), or
 * null when it is not a number. A comma followed by exactly three digits is a
 * thousands mark; a comma followed by one or two digits at the end is a
 * decimal comma, as a French keyboard types it.
 */
export function cleanNumber(raw: string): string | null {
  let s = raw.trim().replace(/\s+/g, "").replace(/\u2212/g, "-");
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, "");
  else if (/^-?\d+,\d{1,2}$/.test(s)) s = s.replace(",", ".");
  return /^-?(\d+(\.\d*)?|\.\d+)$/.test(s) ? s : null;
}

/** A number that must be there. */
export function readNumber(raw: string | undefined, label: string, whole = false): Read<number> {
  if (raw === undefined || isBlank(raw)) return { ok: false, problem: `${label} cannot be left blank.` };
  const clean = cleanNumber(raw);
  const n = clean === null ? Number.NaN : Number(clean);
  const kind = whole ? "a whole number" : "a number";
  if (!Number.isFinite(n) || (whole && !Number.isInteger(n))) return { ok: false, problem: `${label} must be ${kind}. ${quote(raw)} is not one.` };
  return { ok: true, value: n === 0 ? 0 : n };
}

/** A number the owner may leave blank. Blank is stored as null: "not filled in yet". */
export function readBlankNumber(raw: string | undefined, label: string, whole = false): Read<number | null> {
  if (isBlank(raw)) return { ok: true, value: null };
  return readNumber(raw, label, whole);
}

/** Dollars as typed ("45", "45.50", "$1,250") to whole cents. */
export function readDollars(raw: string | undefined, label: string): Read<number> {
  if (raw === undefined || isBlank(raw)) return { ok: false, problem: `${label} cannot be left blank.` };
  const s = raw.replace(/\$/g, "").trim();
  if (/^[-\u2212]/.test(s)) return { ok: false, problem: `${label} cannot be negative.` };
  const clean = cleanNumber(s);
  if (clean === null) return { ok: false, problem: `${label} must be an amount in dollars, like 45 or 45.50. ${quote(raw)} is not one.` };
  if (/\.\d{3,}$/.test(clean)) return { ok: false, problem: `${label} can have at most two digits after the dot. ${quote(raw)} has more.` };
  return { ok: true, value: Math.round(Number(clean) * 100) };
}

export function readBlankDollars(raw: string | undefined, label: string): Read<number | null> {
  if (isBlank(raw)) return { ok: true, value: null };
  return readDollars(raw, label);
}

/** A clock time ("7:00", "07:00", "07:00:00") as "07:00". */
export function readClock(raw: string | undefined, label: string): Read<string> {
  if (raw === undefined || isBlank(raw)) return { ok: false, problem: `${label} cannot be left blank.` };
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(raw.trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) {
    return { ok: false, problem: `${label} must be a clock time like 07:00. ${quote(raw)} is not one.` };
  }
  return { ok: true, value: `${pad(Number(m[1]))}:${m[2]}` };
}

/** A month and day ("08-01", "8-1", "08/01") as "08-01". */
export function readMonthDay(raw: string | undefined, label: string): Read<string> {
  if (raw === undefined || isBlank(raw)) return { ok: false, problem: `${label} cannot be left blank.` };
  const md = parseMonthDay(raw.trim().replace(/[/. ]+/g, "-"));
  if (!md) return { ok: false, problem: `${label} must be a month and day like 08-01 (August 1), on a day every year has. ${quote(raw)} is not one.` };
  return { ok: true, value: monthDayText(md) };
}

/** A percent as typed ("30", "30%") to a share from 0 to 1. */
export function readPercent(raw: string | undefined, label: string): Read<number> {
  const r = readNumber(raw === undefined ? raw : raw.replace(/%/g, ""), label);
  if (!r.ok) return r;
  if (r.value < 0 || r.value > 100) return { ok: false, problem: `${label} must be a percent from 0 to 100. ${quote(raw ?? "")} is not.` };
  return { ok: true, value: r.value / 100 };
}

// ---------------------------------------------------------------------------
// Showing a saved value in an input
// ---------------------------------------------------------------------------

export function showNumber(n: number | null | undefined): string {
  return n == null || !Number.isFinite(n) ? "" : String(n);
}

/** Cents as the dollars an input shows: 3000 is "30", 4550 is "45.50". */
export function showDollars(cents: number | null | undefined): string {
  if (cents == null || !Number.isFinite(cents)) return "";
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);
}

/** A share from 0 to 1 as a percent: 0.3 is "30". */
export function showPercent(share: number | null | undefined): string {
  if (share == null || !Number.isFinite(share)) return "";
  return String(Math.round(share * 1e8) / 1e6);
}

/** "7:00" as "07:00", the way a time input wants it. Anything else is shown as it is. */
export function showClock(s: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  return m ? `${pad(Number(m[1]))}:${m[2]}` : s;
}

// ---------------------------------------------------------------------------
// One field: how to draw it and how to read it back
// ---------------------------------------------------------------------------

type Def = {
  name: string;
  label: string;
  kind: FieldKind;
  blankOk: boolean;
  signed: boolean;
  unit: string;
  hint: string;
  group: string;
  options: FieldOption[];
  standIn: string;
  /** Skipped by the field by field pass: the section's `finish` step reads it instead. */
  late: boolean;
  show: (c: Config) => string;
  /** Reads what was typed and writes it into the draft, or returns what is wrong in plain words. */
  take: (draft: Config, raw: string | undefined) => string | null;
  badge: (c: Config) => FieldBadge;
};

type Opts = {
  unit?: string;
  hint?: string;
  group?: string;
  signed?: boolean;
  /** Shown beside a FILL IN or CONFIRM badge. */
  standIn?: string;
  late?: boolean;
  /** Never show a badge (the blank "add a unit" row). */
  quiet?: boolean;
  badge?: (c: Config) => FieldBadge;
};

function base(name: string, label: string, kind: FieldKind, o: Opts): Def {
  return {
    name, label, kind,
    blankOk: false, signed: o.signed ?? false, unit: o.unit ?? "", hint: o.hint ?? "", group: o.group ?? "", options: [],
    standIn: o.standIn ?? "", late: o.late ?? false,
    show: () => "", take: () => null, badge: o.quiet ? () => null : o.badge ?? (() => null),
  };
}

/** The name a problem line uses: "Gold: trigger depth". */
function says(d: Def): string {
  return d.group === "" ? d.label : `${d.group}: ${lowerFirst(d.label)}`;
}

function num(name: string, label: string, get: (c: Config) => number, set: (c: Config, v: number) => void, o: Opts = {}, whole = false): Def {
  const d = base(name, label, whole ? "whole" : "number", o);
  d.show = (c) => showNumber(get(c));
  d.take = (draft, raw) => {
    const r = readNumber(raw, says(d), whole);
    if (!r.ok) return r.problem;
    set(draft, r.value);
    return null;
  };
  return d;
}

function blankNum(name: string, label: string, get: (c: Config) => number | null, set: (c: Config, v: number | null) => void, o: Opts = {}, whole = false): Def {
  const d = base(name, label, whole ? "whole" : "number", o);
  d.blankOk = true;
  d.show = (c) => showNumber(get(c));
  d.take = (draft, raw) => {
    const r = readBlankNumber(raw, says(d), whole);
    if (!r.ok) return r.problem;
    set(draft, r.value);
    return null;
  };
  if (!o.quiet && !o.badge) d.badge = (c) => (get(c) == null ? "FILL IN" : null);
  return d;
}

function dollars(name: string, label: string, get: (c: Config) => number, set: (c: Config, cents: number) => void, o: Opts = {}): Def {
  const d = base(name, label, "dollars", { unit: "$", ...o });
  d.show = (c) => showDollars(get(c));
  d.take = (draft, raw) => {
    const r = readDollars(raw, says(d));
    if (!r.ok) return r.problem;
    set(draft, r.value);
    return null;
  };
  return d;
}

function blankDollars(name: string, label: string, get: (c: Config) => number | null, set: (c: Config, cents: number | null) => void, o: Opts = {}): Def {
  const d = base(name, label, "dollars", { unit: "$", ...o });
  d.blankOk = true;
  d.show = (c) => showDollars(get(c));
  d.take = (draft, raw) => {
    const r = readBlankDollars(raw, says(d));
    if (!r.ok) return r.problem;
    set(draft, r.value);
    return null;
  };
  if (!o.quiet && !o.badge) d.badge = (c) => (get(c) == null ? "FILL IN" : null);
  return d;
}

function percent(name: string, label: string, get: (c: Config) => number, set: (c: Config, share: number) => void, o: Opts = {}): Def {
  const d = base(name, label, "percent", { unit: "%", ...o });
  d.show = (c) => showPercent(get(c));
  d.take = (draft, raw) => {
    const r = readPercent(raw, says(d));
    if (!r.ok) return r.problem;
    set(draft, r.value);
    return null;
  };
  return d;
}

function clock(name: string, label: string, get: (c: Config) => string, set: (c: Config, v: string) => void, o: Opts = {}): Def {
  const d = base(name, label, "clock", o);
  d.show = (c) => showClock(get(c));
  d.take = (draft, raw) => {
    const r = readClock(raw, says(d));
    if (!r.ok) return r.problem;
    set(draft, r.value);
    return null;
  };
  return d;
}

function text(name: string, label: string, get: (c: Config) => string, set: (c: Config, v: string) => void, o: Opts & { required?: boolean } = {}): Def {
  const d = base(name, label, "text", o);
  d.blankOk = !o.required;
  d.show = (c) => get(c);
  d.take = (draft, raw) => {
    const v = (raw ?? "").trim();
    if (v === "" && o.required) return `${says(d)} cannot be left blank.`;
    set(draft, v);
    return null;
  };
  return d;
}

/** A day of the year typed as month and day, stored as "MM-DD". Drawn as a plain text box. */
function monthDay(name: string, label: string, get: (c: Config) => string, set: (c: Config, v: string) => void, o: Opts = {}): Def {
  const d = base(name, label, "text", o);
  d.show = (c) => get(c);
  d.take = (draft, raw) => {
    const r = readMonthDay(raw, says(d));
    if (!r.ok) return r.problem;
    set(draft, r.value);
    return null;
  };
  return d;
}

function tick(name: string, label: string, get: (c: Config) => boolean, set: (c: Config, on: boolean) => void, o: Opts = {}): Def {
  const d = base(name, label, "tick", o);
  d.blankOk = true;
  d.show = (c) => (get(c) ? "on" : "");
  d.take = (draft, raw) => {
    set(draft, isOn(raw));
    return null;
  };
  return d;
}

function choice(name: string, label: string, options: FieldOption[], get: (c: Config) => string, set: (c: Config, v: string) => void, o: Opts = {}): Def {
  const d = base(name, label, "choice", o);
  d.options = options;
  d.show = (c) => get(c);
  d.take = (draft, raw) => {
    const v = (raw ?? "").trim();
    if (!options.some((opt) => opt.value === v)) return `${says(d)}: pick one of ${options.map((opt) => opt.label).join(", ")}.`;
    set(draft, v);
    return null;
  };
  return d;
}

const townName = (c: Config, town: TownId) => c.towns[town]?.name || cap(town);
const townOptions = (c: Config): FieldOption[] => TOWNS.map((t) => ({ value: t, label: townName(c, t) }));

// ---------------------------------------------------------------------------
// The sections
// ---------------------------------------------------------------------------

type Section = {
  id: SectionId;
  title: string;
  blurb: string;
  defs: (c: Config) => Def[];
  /** Refuses the whole form before anything is read (a form drawn from an older copy of the settings). */
  guard?: (base: Config, fields: Fields) => string | null;
  /** Reads the parts that are not one field to one value: table rows, adding and removing. */
  finish?: (draft: Config, base: Config, fields: Fields, problems: string[]) => void;
};

function tierDefs(c: Config): Def[] {
  const out: Def[] = [];
  for (const tier of TIERS) {
    const group = cap(tier);
    const t = (x: Config) => x.tiers[tier];
    out.push(num(`tier.${tier}.triggerCm`, "Trigger depth", (x) => t(x).triggerCm, (x, v) => { t(x).triggerCm = v; }, {
      group, unit: "cm", hint: "Snow on the ground that triggers service for this package.",
      badge: (x) => (t(x).confirmed ? null : "CONFIRM"),
      standIn: "Not confirmed yet. Tick Confirmed below once this number is right.",
    }));
    for (const town of TOWNS) {
      out.push(tick(`tier.${tier}.town.${town}`, `Sold in ${townName(c, town)}`, (x) => t(x).towns.includes(town), (x, on) => {
        t(x).towns = TOWNS.filter((other) => (other === town ? on : t(x).towns.includes(other)));
      }, { group }));
    }
    out.push(num(`tier.${tier}.passes`, "Passes per event", (x) => t(x).passes, (x, v) => { t(x).passes = v; }, { group, hint: "Normal passes in one snow event." }, true));
    out.push(tick(`tier.${tier}.nightPass`, "Gets the overnight pass, clear by the morning deadline", (x) => t(x).nightPass, (x, on) => { t(x).nightPass = on; }, { group }));
    out.push(num(`tier.${tier}.priority`, "Priority", (x) => t(x).priority, (x, v) => { t(x).priority = v; }, { group, hint: "1 is served first." }, true));
    out.push(tick(`tier.${tier}.confirmed`, "Confirmed: this trigger is right", (x) => t(x).confirmed, (x, on) => { t(x).confirmed = on; }, { group }));
  }
  return out;
}

function timeDefs(): Def[] {
  return [
    clock("rules.clearBy", "Gold and Platinum clear by", (c) => c.rules.clearBy, (c, v) => { c.rules.clearBy = v; }, { hint: "The morning deadline." }),
    clock("rules.nightWindow.start", "Night window starts", (c) => c.rules.nightWindow.start, (c, v) => { c.rules.nightWindow.start = v; }, { hint: "Overnight first passes run inside this window." }),
    clock("rules.nightWindow.end", "Night window ends", (c) => c.rules.nightWindow.end, (c, v) => { c.rules.nightWindow.end = v; }),
    num("rules.bufferMin", "Buffer before the deadline", (c) => c.rules.bufferMin, (c, v) => { c.rules.bufferMin = v; }, { unit: "minutes", hint: "Slack between the planned finish and the deadline." }),
    num("rules.reportBeforeRollMin", "Report to the yard before wheels roll", (c) => c.rules.reportBeforeRollMin, (c, v) => { c.rules.reportBeforeRollMin = v; }, { unit: "minutes" }),
    clock("rules.quietHours.start", "Quiet hours start", (c) => c.rules.quietHours.start, (c, v) => { c.rules.quietHours.start = v; }, { hint: "No customer messages inside quiet hours." }),
    clock("rules.quietHours.end", "Quiet hours end", (c) => c.rules.quietHours.end, (c, v) => { c.rules.quietHours.end = v; }),
  ];
}

function eventDefs(): Def[] {
  return [
    num("rules.mergeGapHours", "Gap that joins snow into one event", (c) => c.rules.mergeGapHours, (c, v) => { c.rules.mergeGapHours = v; }, { unit: "hours", hint: "Snow hours closer together than this are one event." }),
    num("rules.minEventCm", "Smallest snowfall that counts as an event", (c) => c.rules.minEventCm, (c, v) => { c.rules.minEventCm = v; }, { unit: "cm" }),
    num("rules.heavyCm", "Heavy event depth", (c) => c.rules.heavyCm, (c, v) => { c.rules.heavyCm = v; }, { unit: "cm", hint: "At or above this: passes as often as the fleet can manage, then a full cleanup." }),
    num("rules.longEventHours", "Long event length", (c) => c.rules.longEventHours, (c, v) => { c.rules.longEventHours = v; }, { unit: "hours", hint: "At or above this the event gets paced passes." }),
    num("rules.imminentHours", "Get ready when an event is this close", (c) => c.rules.imminentHours, (c, v) => { c.rules.imminentHours = v; }, { unit: "hours" }),
    num("rules.horizonHours", "How far ahead to look", (c) => c.rules.horizonHours, (c, v) => { c.rules.horizonHours = v; }, { unit: "hours" }),
    num("rules.followUpHours", "Follow-up event window", (c) => c.rules.followUpHours, (c, v) => { c.rules.followUpHours = v; }, { unit: "hours", hint: "A second event inside this many hours of the first one ending is a follow-up." }),
    num("rules.secondCrewGapHours", "Second crew gap", (c) => c.rules.secondCrewGapHours, (c, v) => { c.rules.secondCrewGapHours = v; }, { unit: "hours", hint: "A follow-up starting sooner than this calls for a second crew. Later than this it is a rest call." }),
    num("rules.restHours", "Rest between shifts", (c) => c.rules.restHours, (c, v) => { c.rules.restHours = v; }, { unit: "hours" }),
    num("rules.hardShiftCapHours", "Hard shift cap", (c) => c.rules.hardShiftCapHours, (c, v) => { c.rules.hardShiftCapHours = v; }, { unit: "hours", hint: "Nobody is planned past this in one day, whatever the unit setting says." }),
  ];
}

const bandName = (i: number, part: "atOrAboveC" | "ratio") => `band.${i}.${part}`;
/** How many band rows the form draws: the saved bands plus two spare rows, never fewer than five. */
function bandRows(c: Config): number {
  return Math.min(BAND_ROWS_MAX, Math.max(5, c.rules.liquidToSnow.bands.length + 2));
}

function snowDefs(c: Config): Def[] {
  const st = (x: Config) => x.rules.snowType;
  const lts = (x: Config) => x.rules.liquidToSnow;
  const out: Def[] = [
    num("rules.snowType.dryAtOrBelowC", "Dry powder at or below", (x) => st(x).dryAtOrBelowC, (x, v) => { st(x).dryAtOrBelowC = v; }, { unit: "C", signed: true, hint: "Mean temperature through the event." }),
    num("rules.snowType.wetAtOrAboveC", "Wet and heavy at or above", (x) => st(x).wetAtOrAboveC, (x, v) => { st(x).wetAtOrAboveC = v; }, { unit: "C", signed: true }),
    num("rules.snowType.drySlr", "Dry when the snow ratio is at or above", (x) => st(x).drySlr, (x, v) => { st(x).drySlr = v; }, { hint: "Centimetres of snow per centimetre of water, when the ratio is known." }),
    num("rules.snowType.wetSlr", "Wet when the snow ratio is at or below", (x) => st(x).wetSlr, (x, v) => { st(x).wetSlr = v; }),
  ];
  for (let i = 0; i < bandRows(c); i++) {
    const group = `Water to snow band ${i + 1}`;
    out.push(blankNum(bandName(i, "atOrAboveC"), "At or above", (x) => lts(x).bands[i]?.atOrAboveC ?? null, () => {}, { group, unit: "C", signed: true, late: true, quiet: true }));
    out.push(blankNum(bandName(i, "ratio"), "1 mm of water makes this many mm of snow", (x) => lts(x).bands[i]?.ratio ?? null, () => {}, { group, late: true, quiet: true }));
  }
  out.push(num("rules.liquidToSnow.coldestRatio", "Ratio when it is colder than every band", (x) => lts(x).coldestRatio, (x, v) => { lts(x).coldestRatio = v; }));
  out.push(num("rules.liquidToSnow.rainFreezesAtOrBelowC", "Rain counts as freezing rain at or below", (x) => lts(x).rainFreezesAtOrBelowC, (x, v) => { lts(x).rainFreezesAtOrBelowC = v; }, { unit: "C", signed: true }));
  return out;
}

function snowFinish(draft: Config, _base: Config, fields: Fields, problems: string[]): void {
  const bands: { atOrAboveC: number; ratio: number }[] = [];
  let bad = false;
  for (let i = 0; i < BAND_ROWS_MAX; i++) {
    const tRaw = fields[bandName(i, "atOrAboveC")];
    const rRaw = fields[bandName(i, "ratio")];
    if (isBlank(tRaw) && isBlank(rRaw)) continue;
    const label = `Water to snow band ${i + 1}`;
    if (isBlank(tRaw) || isBlank(rRaw)) {
      problems.push(`${label} needs both a temperature and a ratio. Leave both blank to remove the band.`);
      bad = true;
      continue;
    }
    const t = readNumber(tRaw, `${label}: temperature`);
    const r = readNumber(rRaw, `${label}: ratio`);
    if (!t.ok) problems.push(t.problem);
    if (!r.ok) problems.push(r.problem);
    if (!t.ok || !r.ok) { bad = true; continue; }
    if (bands.some((b) => b.atOrAboveC === t.value)) {
      problems.push(`Two water to snow bands start at ${t.value} C. Each band needs its own temperature.`);
      bad = true;
      continue;
    }
    bands.push({ atOrAboveC: t.value, ratio: r.value });
  }
  if (bad) return;
  // Warmest band first, whatever order the rows were typed in.
  bands.sort((a, b) => b.atOrAboveC - a.atOrAboveC);
  draft.rules.liquidToSnow.bands = bands;
}

function driftDefs(): Def[] {
  const d = (x: Config) => x.rules.drift;
  const out: Def[] = [
    num("rules.drift.gustKph", "Gusts that move snow", (x) => d(x).gustKph, (x, v) => { d(x).gustKph = v; }, { unit: "km/h", hint: "At or above this, drifting is possible." }),
    num("rules.drift.likelyGustKph", "Gusts that make drifting likely", (x) => d(x).likelyGustKph, (x, v) => { d(x).likelyGustKph = v; }, { unit: "km/h" }),
    num("rules.drift.minCm", "Smallest snowfall that drifts", (x) => d(x).minCm, (x, v) => { d(x).minCm = v; }, { unit: "cm" }),
  ];
  for (const type of SNOW_TYPES) {
    out.push(tick(`rules.drift.type.${type}`, `${cap(type)} snow drifts`, (x) => d(x).types.includes(type), (x, on) => {
      d(x).types = SNOW_TYPES.filter((other) => (other === type ? on : d(x).types.includes(other)));
    }));
  }
  return out;
}

function iceDefs(): Def[] {
  const i = (x: Config) => x.rules.ice;
  return [
    num("rules.ice.freezingRainMm", "Freezing rain that calls for salt", (x) => i(x).freezingRainMm, (x, v) => { i(x).freezingRainMm = v; }, { unit: "mm" }),
    num("rules.ice.minHourlyMm", "Smallest amount in one hour that counts as freezing rain", (x) => i(x).minHourlyMm, (x, v) => { i(x).minHourlyMm = v; }, {
      unit: "mm",
      hint: "Forecasts often show a trace of drizzle, a few hundredths of a millimetre an hour, on a cold night. Hour after hour that used to add up to a salt call on nights that did not need one. An hour with less than this is left out. Type 0 to count every trace.",
    }),
    num("rules.ice.rainOnSnowMm", "Rain on new snow that means slush", (x) => i(x).rainOnSnowMm, (x, v) => { i(x).rainOnSnowMm = v; }, { unit: "mm" }),
    num("rules.ice.refreezeWithinHours", "A refreeze this soon after a pass calls for salt", (x) => i(x).refreezeWithinHours, (x, v) => { i(x).refreezeWithinHours = v; }, { unit: "hours" }),
    num("rules.ice.saltWorksDownToC", "Rock salt works down to", (x) => i(x).saltWorksDownToC, (x, v) => { i(x).saltWorksDownToC = v; }, { unit: "C", signed: true, hint: "Colder than this the plan says to use treated salt or grit." }),
    monthDay("rules.saltSeasonStart", "Winter season starts", (x) => x.rules.saltSeasonStart, (x, v) => { x.rules.saltSeasonStart = v; }, {
      hint: "Month and day, like 08-01 for August 1. Reservations made on or after this date count for this winter's salt list. Older ones are last winter's and are left off.",
    }),
  ];
}

function ridgeDefs(c: Config): Def[] {
  const r = (x: Config) => x.rules.ridge;
  const out: Def[] = TOWNS.map((town) =>
    num(`rules.ridge.cityPlowHoursAfterEnd.${town}`, `${townName(c, town)}: city plow is usually done this long after the snow ends`, (x) => r(x).cityPlowHoursAfterEnd[town], (x, v) => { r(x).cityPlowHoursAfterEnd[town] = v; }, { unit: "hours" }),
  );
  out.push(num("rules.ridge.lateAfterHours", "The city is late after", (x) => r(x).lateAfterHours, (x, v) => { r(x).lateAfterHours = v; }, { unit: "hours", hint: "Past this a ridge return pass is flagged." }));
  return out;
}

function forecastDefs(): Def[] {
  const cf = (x: Config) => x.rules.confidence;
  const p = (x: Config) => x.rules.pull;
  return [
    num("rules.confidence.disagreeCm", "Sources disagree when they are this far apart", (x) => cf(x).disagreeCm, (x, v) => { cf(x).disagreeCm = v; }, { unit: "cm" }),
    percent("rules.confidence.disagreeShare", "And at least this share of the larger total", (x) => cf(x).disagreeShare, (x, v) => { cf(x).disagreeShare = v; }),
    percent("rules.confidence.singleSourceBand", "Low to high band when only one source is in", (x) => cf(x).singleSourceBand, (x, v) => { cf(x).singleSourceBand = v; }, { hint: "A share of the likely amount, each way." }),
    num("rules.pull.normalMin", "Pull the weather every", (x) => p(x).normalMin, (x, v) => { p(x).normalMin = v; }, { unit: "minutes" }),
    num("rules.pull.nearEventMin", "Near an event, pull every", (x) => p(x).nearEventMin, (x, v) => { p(x).nearEventMin = v; }, { unit: "minutes" }),
    num("rules.pull.nearEventHours", "An event is near when it is within", (x) => p(x).nearEventHours, (x, v) => { p(x).nearEventHours = v; }, { unit: "hours" }),
  ];
}

function shadowDefs(): Def[] {
  return [
    num("rules.shadowEvents", "Shadow mode events", (c) => c.rules.shadowEvents, (c, v) => { c.rules.shadowEvents = v; }, { hint: "The first this many events are plan and compare only: nothing is published to crews." }, true),
    num("rules.materialStartShiftMin", "A start time change of this much is a real change", (c) => c.rules.materialStartShiftMin, (c, v) => { c.rules.materialStartShiftMin = v; }, { unit: "minutes", hint: "Smaller moves do not alert the dispatcher." }),
  ];
}

function townDefs(c: Config): Def[] {
  const out: Def[] = [
    text("yard.address", "Yard address", (x) => x.yard.address, (x, v) => { x.yard.address = v; }),
    text("timezone", "Time zone", (x) => x.timezone, (x, v) => { x.timezone = v; }, { required: true, hint: "A zone name such as America/Toronto. Every time on every screen uses it." }),
    num("rules.routeSpeedKph", "Road speed between driveways", (x) => x.rules.routeSpeedKph, (x, v) => { x.rules.routeSpeedKph = v; }, { unit: "km/h", hint: "Used only for a route that has no total minutes." }),
  ];
  for (const town of TOWNS) {
    // The heading is the saved name, so a renamed town still reads right.
    const group = townName(c, town);
    const t = (x: Config) => x.towns[town];
    out.push(text(`town.${town}.name`, "Name", (x) => t(x).name, (x, v) => { t(x).name = v; }, { group, required: true }));
    out.push(num(`town.${town}.travelFromYardMin`, "Drive from the yard", (x) => t(x).travelFromYardMin, (x, v) => { t(x).travelFromYardMin = v; }, { group, unit: "minutes", hint: "One way. 0 for the town the yard is in." }));
    out.push(num(`town.${town}.lat`, "Latitude", (x) => t(x).lat, (x, v) => { t(x).lat = v; }, { group, signed: true, hint: "Where the weather is read for this town." }));
    out.push(num(`town.${town}.lon`, "Longitude", (x) => t(x).lon, (x, v) => { t(x).lon = v; }, { group, signed: true }));
  }
  return out;
}

const blankUnit = (): UnitConfig => ({
  id: "", model: "", town: TOWNS[0], blowerMaxDepthCm: { dry: null, average: null, wet: null },
  maxShiftHours: null, operatorCostCentsPerHour: null, fuelCostCentsPerHour: null,
});

const unitName = (key: string, part: string) => `unit.${key}.${part}`;

/** The fields of one unit. `at` finds the unit in a config; the "add a unit" row reads into a spare unit instead. */
function unitDefs(c: Config, key: string, group: string, at: (x: Config) => UnitConfig, o: { late: boolean; quiet: boolean }): Def[] {
  const shared = { group, late: o.late, quiet: o.quiet };
  const out: Def[] = [
    text(unitName(key, "id"), "Unit name", (x) => at(x).id, (x, v) => { at(x).id = v.toUpperCase(); }, { ...shared, required: true, hint: "Short and in capitals, like TR4. Routes and the dispatch sheet use it." }),
    text(unitName(key, "model"), "Model", (x) => at(x).model, (x, v) => { at(x).model = v; }, shared),
    choice(unitName(key, "town"), "Home town", townOptions(c), (x) => at(x).town, (x, v) => { if (isTown(v)) at(x).town = v; }, shared),
  ];
  for (const type of SNOW_TYPES) {
    out.push(blankNum(unitName(key, `depth.${type}`), `Blower depth limit, ${type} snow`, (x) => at(x).blowerMaxDepthCm[type], (x, v) => { at(x).blowerMaxDepthCm[type] = v; }, {
      ...shared, unit: "cm", standIn: `Stand-in in use: ${STAND_INS.blowerMaxDepthCm[type]} cm.`,
    }));
  }
  out.push(blankNum(unitName(key, "maxShiftHours"), "Longest shift", (x) => at(x).maxShiftHours, (x, v) => { at(x).maxShiftHours = v; }, {
    ...shared, unit: "hours", standIn: `Stand-in in use: ${STAND_INS.maxShiftHours} hours.`,
  }));
  out.push(blankDollars(unitName(key, "operatorCost"), "Operator cost per hour", (x) => at(x).operatorCostCentsPerHour, (x, v) => { at(x).operatorCostCentsPerHour = v; }, {
    ...shared, standIn: "No stand-in for money: left out of the event cost until filled in.",
  }));
  out.push(blankDollars(unitName(key, "fuelCost"), "Fuel cost per hour", (x) => at(x).fuelCostCentsPerHour, (x, v) => { at(x).fuelCostCentsPerHour = v; }, {
    ...shared, standIn: "No stand-in for money: left out of the event cost until filled in.",
  }));
  return out;
}

const NEW_UNIT_GROUP = "Add a unit";

function fleetDefs(c: Config): Def[] {
  const out: Def[] = [];
  c.units.forEach((u, i) => {
    const group = u.id || `Unit ${i + 1}`;
    const was = base(unitName(String(i), "was"), "Unit", "hidden", { group });
    was.show = (x) => x.units[i]?.id ?? "";
    out.push(was);
    out.push(...unitDefs(c, String(i), group, (x) => x.units[i], { late: false, quiet: false }));
    out.push(tick(unitName(String(i), "remove"), "Remove this unit", () => false, () => {}, {
      group, late: true, hint: "Tick and save to take this unit out of the fleet. Move its routes to another unit first.",
    }));
  });
  const spare = blankUnit();
  const fresh = unitDefs(c, "new", NEW_UNIT_GROUP, () => spare, { late: true, quiet: true });
  for (const d of fresh) {
    d.blankOk = true;
    if (d.name === unitName("new", "id")) d.hint = "Leave the name blank to add nothing. Short and in capitals, like TR4.";
  }
  out.push(...fresh);
  return out;
}

function fleetGuard(basis: Config, fields: Fields): string | null {
  for (let i = 0; i < basis.units.length; i++) {
    if ((fields[unitName(String(i), "was")] ?? "") !== basis.units[i].id) return STALE_FLEET;
  }
  return fields[unitName(String(basis.units.length), "was")] !== undefined ? STALE_FLEET : null;
}

function fleetFinish(draft: Config, basis: Config, fields: Fields, problems: string[]): void {
  // A renamed unit keeps its routes: they follow the new name.
  const renamed = new Map<string, string>();
  basis.units.forEach((u, i) => {
    const now = draft.units[i]?.id ?? "";
    if (now !== "" && now !== u.id) renamed.set(u.id, now);
  });
  if (renamed.size > 0) {
    for (const r of draft.routes) {
      const to = r.breakdown ? undefined : renamed.get(r.slot);
      if (to !== undefined) r.slot = to;
    }
  }

  const kept: UnitConfig[] = [];
  draft.units.forEach((u, i) => {
    if (!isOn(fields[unitName(String(i), "remove")])) { kept.push(u); return; }
    const routes = draft.routes.filter((r) => !r.breakdown && r.slot === u.id).length;
    if (routes > 0) {
      problems.push(`${u.id} still has ${routes} route${routes === 1 ? "" : "s"}. Move or remove ${routes === 1 ? "it" : "them"} on the Routes page before taking the unit out.`);
      kept.push(u);
    }
  });

  const newId = (fields[unitName("new", "id")] ?? "").trim();
  const spare = blankUnit();
  const fresh = unitDefs(basis, "new", NEW_UNIT_GROUP, () => spare, { late: true, quiet: true });
  if (newId === "") {
    const typed = fresh.some((d) => d.kind !== "choice" && !isBlank(fields[d.name]));
    if (typed) problems.push("To add a unit, give it a name (for example TR4). To add nothing, clear the Add a unit boxes.");
  } else {
    let ok = true;
    for (const d of fresh) {
      const p = d.take(draft, fields[d.name]);
      if (p) { problems.push(p); ok = false; }
    }
    if (ok) kept.push(spare);
  }

  for (const u of kept) {
    if (BREAKDOWN_SLOTS.includes(u.id)) problems.push(`${u.id} is the name of a breakdown slot, so a unit cannot use it. Pick another name.`);
  }
  draft.units = kept;
}

function walkwayDefs(): Def[] {
  const w = (x: Config) => x.walkways;
  return [
    blankNum("walkways.crewSize", "Crew size", (x) => w(x).crewSize, (x, v) => { w(x).crewSize = v; }, { unit: "people" }, true),
    blankDollars("walkways.costPerHour", "Crew cost per hour", (x) => w(x).costCentsPerHour, (x, v) => { w(x).costCentsPerHour = v; }, { standIn: "No stand-in for money: left out of the event cost until filled in." }),
    blankNum("walkways.maxShiftHours", "Longest shift", (x) => w(x).maxShiftHours, (x, v) => { w(x).maxShiftHours = v; }, { unit: "hours", standIn: `Stand-in in use: ${STAND_INS.maxShiftHours} hours.` }),
    num("walkways.startAfterRollMin", "Start after the tractors roll", (x) => w(x).startAfterRollMin, (x, v) => { w(x).startAfterRollMin = v; }, { unit: "minutes", hint: "So walkways are done after the driveway is open." }),
    num("walkways.triggerCm", "Walkway trigger depth", (x) => w(x).triggerCm, (x, v) => { w(x).triggerCm = v; }, { unit: "cm" }),
  ];
}

function moneyDefs(): Def[] {
  const oc = (x: Config) => x.money.onCall;
  const salt = (x: Config) => x.money.salt;
  const out: Def[] = [
    dollars("money.onCall.preEventLow", "Booked before the event, from", (x) => oc(x).preEventLowCents, (x, v) => { oc(x).preEventLowCents = v; }, { group: "On-call prices" }),
    dollars("money.onCall.preEventHigh", "Booked before the event, up to", (x) => oc(x).preEventHighCents, (x, v) => { oc(x).preEventHighCents = v; }, { group: "On-call prices" }),
    dollars("money.onCall.duringFrom", "Booked while crews are out, from", (x) => oc(x).duringFromCents, (x, v) => { oc(x).duringFromCents = v; }, { group: "On-call prices" }),
    num("money.onCall.openHoursBefore", "Open booking this long before the start", (x) => oc(x).openHoursBefore, (x, v) => { oc(x).openHoursBefore = v; }, { group: "On-call prices", unit: "hours" }),
    blankNum("money.onCall.minPerStop", "Minutes one on-call stop adds to a route", (x) => oc(x).minPerStop, (x, v) => { oc(x).minPerStop = v; }, {
      group: "On-call prices", unit: "minutes", standIn: `Stand-in in use: ${STAND_INS.onCallMinPerStop} minutes.`,
    }),
  ];
  for (const size of SIZES) {
    out.push(blankNum(`money.onCall.sizeFactor.${size}`, SIZE_LABEL[size], (x) => oc(x).sizeFactor[size], (x, v) => { oc(x).sizeFactor[size] = v; }, {
      group: "On-call price by driveway size", hint: "A multiplier: 1 is the base price, 1.5 is half as much again.",
      standIn: "Blank: the base price is used for this size.",
    }));
  }
  out.push(blankDollars("money.salt.price", "What a salt customer pays per application", (x) => salt(x).priceCentsPerApplication, (x, v) => { salt(x).priceCentsPerApplication = v; }, {
    group: "Salt", standIn: "No stand-in for money: salt revenue is left out until filled in.",
  }));
  out.push(blankDollars("money.salt.cost", "What one application costs in material", (x) => salt(x).costCentsPerApplication, (x, v) => { salt(x).costCentsPerApplication = v; }, {
    group: "Salt", standIn: "No stand-in for money: salt cost is left out until filled in.",
  }));
  return out;
}

const SECTIONS: Record<SectionId, Section> = {
  tiers: { id: "tiers", title: "Service tiers", blurb: "What each package gets: the depth that triggers it, where it is sold, how many passes, and who is served first.", defs: tierDefs },
  times: { id: "times", title: "Times", blurb: "The morning deadline, the overnight window, how early operators report, and when customers are not to be messaged.", defs: timeDefs },
  events: { id: "events", title: "Event rules", blurb: "What counts as one event, when it is heavy or long, and how long people may work and must rest.", defs: eventDefs },
  snow: {
    id: "snow", title: "Snow type and water to snow table",
    blurb: "How the forecast is read as dry, average or wet snow, and how millimetres of water become centimetres of snow. Bands are sorted warmest first when saved. Blank rows are ignored: blank a row to remove it.",
    defs: snowDefs, finish: snowFinish,
  },
  drift: { id: "drift", title: "Drifting", blurb: "When wind is strong enough to move snow back onto cleared driveways.", defs: driftDefs },
  ice: { id: "ice", title: "Ice and salt", blurb: "When freezing rain, slush or a refreeze calls for salt, and which reservations are on this winter's salt list.", defs: iceDefs },
  ridge: { id: "ridge", title: "City plow ridge", blurb: "When each town usually clears residential streets, so the ridge at the end of the driveway can be planned for.", defs: ridgeDefs },
  forecast: { id: "forecast", title: "Forecast confidence and weather pulls", blurb: "When two forecast sources count as disagreeing, and how often the weather is pulled.", defs: forecastDefs },
  shadow: { id: "shadow", title: "Shadow mode and plan changes", blurb: "How many events run as plan and compare only, and how big a change has to be before the dispatcher is alerted.", defs: shadowDefs },
  towns: { id: "towns", title: "Towns, yard and travel", blurb: "Where the yard is and how long the drive is to each town.", defs: townDefs },
  fleet: {
    id: "fleet", title: "Fleet",
    blurb: "Each tractor: what it is, where it works, how deep it can blow in one pass, how long its operator may work, and what it costs per hour.",
    defs: fleetDefs, guard: fleetGuard, finish: fleetFinish,
  },
  walkways: { id: "walkways", title: "Walkways", blurb: "The shovelling crew. Walkway routes themselves are on the Routes page.", defs: walkwayDefs },
  money: { id: "money", title: "Money", blurb: "On-call prices and salt. Type dollars, for example 45 or 45.50.", defs: moneyDefs },
};

/** The sections in the order the page shows them. */
export const SETTINGS_SECTIONS: { id: SectionId; title: string; blurb: string }[] = SECTION_IDS.map((id) => ({
  id, title: SECTIONS[id].title, blurb: SECTIONS[id].blurb,
}));

/** Every input of one section, with the saved values, ready to draw. */
export function sectionFields(section: SectionId, config: Config): FieldSpec[] {
  return SECTIONS[section].defs(config).map((d) => {
    const badge = d.badge(config);
    return {
      name: d.name, label: d.label, kind: d.kind, value: d.show(config), blankOk: d.blankOk, signed: d.signed,
      unit: d.unit, hint: d.hint, group: d.group, options: d.options, badge, standIn: badge === null ? "" : d.standIn,
    };
  });
}

/** How many values in a section still carry a FILL IN or CONFIRM badge. */
export function sectionToDo(section: SectionId, config: Config): number {
  return sectionFields(section, config).filter((f) => f.badge !== null).length;
}

/**
 * Exactly what a browser posts for one section when nothing has been edited:
 * every input by name, with unticked boxes left out the way a form leaves
 * them out.
 */
export function sectionFieldMap(section: SectionId, config: Config): Fields {
  const out: Fields = {};
  for (const d of SECTIONS[section].defs(config)) {
    const value = d.show(config);
    if (d.kind === "tick" && value !== "on") continue;
    out[d.name] = value;
  }
  return out;
}

/**
 * Read one section's posted form into a copy of the settings. Only that
 * section's values change. With any problem the returned config is an
 * untouched copy of `base`, and the caller saves nothing.
 */
export function parseSection(section: SectionId, basis: Config, fields: Fields): { config: Config; problems: string[] } {
  const s = SECTIONS[section];
  const stale = s.guard ? s.guard(basis, fields) : null;
  if (stale !== null) return { config: cloneConfig(basis), problems: [stale] };
  const draft = cloneConfig(basis);
  const problems: string[] = [];
  for (const d of s.defs(basis)) {
    if (d.late) continue;
    const problem = d.take(draft, fields[d.name]);
    if (problem !== null) problems.push(problem);
  }
  if (s.finish) s.finish(draft, basis, fields, problems);
  return problems.length > 0 ? { config: cloneConfig(basis), problems } : { config: draft, problems };
}

/**
 * One section put back to the starting values. Every other section, and the
 * route table, is left as it is.
 */
export function resetSection(section: SectionId, basis: Config, defaults: Config = DEFAULT_CONFIG): { config: Config; problems: string[] } {
  if (section === "fleet") {
    const draft = cloneConfig(basis);
    draft.units = cloneConfig(defaults).units;
    return { config: draft, problems: [] };
  }
  return parseSection(section, basis, sectionFieldMap(section, defaults));
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

/** The units (or breakdown slots) a route in this table may be given to. */
export function slotChoices(config: Config, breakdown: boolean): string[] {
  return breakdown ? [...BREAKDOWN_SLOTS] : config.units.map((u) => u.id);
}

/** What the route form posts for a saved route. */
export function routeFieldMap(r: RouteConfig): Fields {
  const out: Fields = {
    id: r.id, name: r.name, slot: r.slot, town: r.town, set: r.set,
    km: showNumber(r.km), minPerDriveway: showNumber(r.minPerDriveway), totalMinutes: showNumber(r.totalMinutes),
  };
  if (r.breakdown) out.breakdown = "on";
  for (const tier of TIERS) out[`stops.${tier}`] = showNumber(r.stops[tier]);
  return out;
}

function freeId(taken: Set<string>, stem: string): string {
  let id = stem;
  for (let n = 2; taken.has(id); n++) id = `${stem}-${n}`;
  return id;
}

/** The name a route gets when the box is left blank: the same scheme as the starting route table and the CSV import. */
function defaultRouteName(slot: string, town: TownId, set: RouteSet, config: Config): string {
  const label = set === "gold_platinum" && !config.tiers.platinum.towns.includes(town) ? "Gold" : ROUTE_SET_LABEL[set];
  return `${slot} ${label}`;
}

/**
 * Read the route form and put the route into a copy of the settings: an edit
 * when the form carries the id of a saved route, a new route when the id is
 * blank. Blank stops and blank km count as 0, the same as the CSV import.
 */
export function applyRouteForm(basis: Config, fields: Fields): { config: Config; problems: string[]; route: RouteConfig | null } {
  const fail = (problems: string[]) => ({ config: cloneConfig(basis), problems, route: null });
  const id = (fields.id ?? "").trim();
  const existing = id === "" ? null : basis.routes.find((r) => r.id === id) ?? null;
  if (id !== "" && existing === null) return fail(["That route is no longer in the table. Reload the page and try again."]);

  const problems: string[] = [];
  const breakdown = existing ? existing.breakdown : isOn(fields.breakdown);
  const slot = (fields.slot ?? "").trim().toUpperCase();
  if (slot === "") problems.push("Pick the unit that runs this route.");
  else if (!slotChoices(basis, breakdown).includes(slot)) {
    problems.push(breakdown
      ? `A breakdown route must use ${BREAKDOWN_SLOTS.slice(0, -1).join(", ")} or ${BREAKDOWN_SLOTS[BREAKDOWN_SLOTS.length - 1]}, not ${slot}.`
      : `${slot} is not one of the units. Add it under Settings, Fleet first.`);
  }
  const town = fields.town;
  if (!isTown(town)) problems.push(`Pick the town: ${TOWNS.map((t) => townName(basis, t)).join(" or ")}.`);
  const set = fields.set;
  if (!isSet(set)) problems.push(`Pick the route set: ${ROUTE_SETS.map((s) => ROUTE_SET_LABEL[s]).join(", ")}.`);
  if (breakdown && isTown(town) && BREAKDOWN_SLOT_TOWN[slot] !== undefined && BREAKDOWN_SLOT_TOWN[slot] !== town) {
    const home = townName(basis, BREAKDOWN_SLOT_TOWN[slot]);
    problems.push(`${slot} is a ${home} breakdown slot, so the town must be ${home}.`);
  }

  const stops: Record<Tier, number> = { platinum: 0, gold: 0, silver: 0, bronze: 0 };
  for (const tier of TIERS) {
    const r = readBlankNumber(fields[`stops.${tier}`], `${cap(tier)} stops`, true);
    if (!r.ok) problems.push(r.problem);
    else stops[tier] = r.value ?? 0;
  }
  const km = readBlankNumber(fields.km, "Km");
  if (!km.ok) problems.push(km.problem);
  const minPerDriveway = readBlankNumber(fields.minPerDriveway, "Minutes per driveway");
  if (!minPerDriveway.ok) problems.push(minPerDriveway.problem);
  const totalMinutes = readBlankNumber(fields.totalMinutes, "Total route minutes");
  if (!totalMinutes.ok) problems.push(totalMinutes.problem);

  if (problems.length > 0 || !isTown(town) || !isSet(set) || !km.ok || !minPerDriveway.ok || !totalMinutes.ok) return fail(problems);

  const draft = cloneConfig(basis);
  const name = (fields.name ?? "").trim() || defaultRouteName(slot, town, set, basis);
  const route: RouteConfig = {
    id: existing ? existing.id : freeId(new Set(draft.routes.map((r) => r.id)), `${slot}-${set}`.toLowerCase()),
    name, slot, town, set, breakdown, stops, km: km.value ?? 0, minPerDriveway: minPerDriveway.value, totalMinutes: totalMinutes.value,
  };
  const at = draft.routes.findIndex((r) => r.id === route.id);
  if (at >= 0) draft.routes[at] = route;
  else draft.routes.push(route);
  return { config: draft, problems: [], route };
}

/** Take one route out of a copy of the settings. */
export function removeRoute(basis: Config, id: string): { config: Config; problems: string[]; route: RouteConfig | null } {
  const draft = cloneConfig(basis);
  const at = draft.routes.findIndex((r) => r.id === id);
  if (at < 0) return { config: draft, problems: ["That route is already gone. Reload the page."], route: null };
  const [route] = draft.routes.splice(at, 1);
  return { config: draft, problems: [], route };
}

/** What the walkway route form posts for a saved walkway route. */
export function walkwayFieldMap(w: WalkwayRoute): Fields {
  return { id: w.id, name: w.name, town: w.town, stops: showNumber(w.stops), minPerStop: showNumber(w.minPerStop), totalMinutes: showNumber(w.totalMinutes) };
}

/** Read the walkway route form: an edit when it carries a saved id, a new walkway route when the id is blank. */
export function applyWalkwayForm(basis: Config, fields: Fields): { config: Config; problems: string[]; route: WalkwayRoute | null } {
  const fail = (problems: string[]) => ({ config: cloneConfig(basis), problems, route: null });
  const id = (fields.id ?? "").trim();
  const existing = id === "" ? null : basis.walkways.routes.find((w) => w.id === id) ?? null;
  if (id !== "" && existing === null) return fail(["That walkway route is no longer in the table. Reload the page and try again."]);

  const problems: string[] = [];
  const town = fields.town;
  if (!isTown(town)) problems.push(`Pick the town: ${TOWNS.map((t) => townName(basis, t)).join(" or ")}.`);
  const stops = readBlankNumber(fields.stops, "Stops", true);
  if (!stops.ok) problems.push(stops.problem);
  const minPerStop = readBlankNumber(fields.minPerStop, "Minutes per stop");
  if (!minPerStop.ok) problems.push(minPerStop.problem);
  const totalMinutes = readBlankNumber(fields.totalMinutes, "Total minutes");
  if (!totalMinutes.ok) problems.push(totalMinutes.problem);
  if (problems.length > 0 || !isTown(town) || !stops.ok || !minPerStop.ok || !totalMinutes.ok) return fail(problems);

  const draft = cloneConfig(basis);
  const route: WalkwayRoute = {
    id: existing ? existing.id : freeId(new Set(draft.walkways.routes.map((w) => w.id)), `walk-${town}`),
    name: (fields.name ?? "").trim() || `${townName(basis, town)} walkways`,
    town, stops: stops.value ?? 0, minPerStop: minPerStop.value, totalMinutes: totalMinutes.value,
  };
  const at = draft.walkways.routes.findIndex((w) => w.id === route.id);
  if (at >= 0) draft.walkways.routes[at] = route;
  else draft.walkways.routes.push(route);
  return { config: draft, problems: [], route };
}

export function removeWalkway(basis: Config, id: string): { config: Config; problems: string[]; route: WalkwayRoute | null } {
  const draft = cloneConfig(basis);
  const at = draft.walkways.routes.findIndex((w) => w.id === id);
  if (at < 0) return { config: draft, problems: ["That walkway route is already gone. Reload the page."], route: null };
  const [route] = draft.walkways.routes.splice(at, 1);
  return { config: draft, problems: [], route };
}

/**
 * Put imported routes into the table. Replace: the file becomes the whole
 * table. Add: the file's routes go after the ones already there, each with an
 * id of its own. `doubles` counts added routes that share a unit and route set
 * with a route that was already in the table, which usually means the same
 * route is now in twice.
 */
export function mergeImportedRoutes(existing: RouteConfig[], imported: RouteConfig[], replace: boolean): { routes: RouteConfig[]; doubles: number } {
  const copy = (r: RouteConfig): RouteConfig => ({ ...r, stops: { ...r.stops } });
  if (replace) return { routes: imported.map(copy), doubles: 0 };
  const routes = existing.map(copy);
  const taken = new Set(routes.map((r) => r.id));
  let doubles = 0;
  for (const r of imported) {
    if (existing.some((e) => e.slot === r.slot && e.set === r.set && e.breakdown === r.breakdown)) doubles++;
    const id = taken.has(r.id) ? freeId(taken, `${r.slot}-${r.set}`.toLowerCase()) : r.id;
    taken.add(id);
    routes.push({ ...copy(r), id });
  }
  return { routes, doubles };
}

export type RouteTiming = {
  /** Yard to yard, the number the plan uses. */
  minutes: number;
  /** total: the owner's own total. worked_out: from stops and minutes each. stand_in: from stops and the stand-in pace. empty: no stops and no total yet. */
  basis: "total" | "worked_out" | "stand_in" | "empty";
  note: string;
};

/** The minutes the plan uses for a route, and where that number comes from. */
export function routeTiming(r: RouteConfig, config: Config): RouteTiming {
  const minutes = routeMinutes(r, config);
  const stops = routeStops(r);
  if (r.totalMinutes != null) return { minutes, basis: "total", note: "Your own total for the whole route." };
  if (stops === 0) return { minutes, basis: "empty", note: "No stops yet: fill in the stops, or a total for the whole route." };
  if (r.minPerDriveway == null) {
    return { minutes, basis: "stand_in", note: `Stand-in in use: ${STAND_INS.minPerDriveway} minutes per driveway, until you fill one in or real times are logged.` };
  }
  return { minutes, basis: "worked_out", note: `${stops} driveway${stops === 1 ? "" : "s"} at ${r.minPerDriveway} minutes each, plus the road and the drive from the yard.` };
}

/** The same for a walkway route. */
export function walkwayTiming(w: WalkwayRoute): RouteTiming {
  const minutes = walkwayMinutes(w);
  if (w.totalMinutes != null) return { minutes, basis: "total", note: "Your own total for the whole route." };
  if (w.stops === 0) return { minutes, basis: "empty", note: "No stops yet: fill in the stops, or a total for the whole route." };
  if (w.minPerStop == null) {
    return { minutes, basis: "stand_in", note: `Stand-in in use: ${STAND_INS.walkwayMinPerStop} minutes per stop, until you fill one in.` };
  }
  return { minutes, basis: "worked_out", note: `${w.stops} stop${w.stops === 1 ? "" : "s"} at ${w.minPerStop} minutes each.` };
}

/**
 * One saved outcome as the lines a form shows: the first line says what
 * happened, each line after it is one thing to fix.
 */
export function problemMessage(problems: string[]): string {
  const head = problems.length === 1 ? "Not saved. One thing to fix:" : `Not saved. ${problems.length} things to fix:`;
  return [head, ...problems].join("\n");
}
