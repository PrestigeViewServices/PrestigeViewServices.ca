import type { ActualLog, PassKind, TownId } from "./types";
import { TOWNS } from "./types";
import { atLocal, localParts, localYmd } from "./time";

/**
 * Reading the "What was actually done" form.
 *
 * After an event the dispatcher types in what really happened: how much snow
 * was measured, which passes ran and when, how long each route took, when
 * Gold and Platinum were clear, and the trouble count. This file turns those
 * typed fields into an ActualLog, or into a list of plain problems to fix.
 *
 * Pure: no database, no clock. Dates and times are typed as local wall-clock
 * (the company time zone) and stored as UTC milliseconds, like every other
 * time in Scout. The limits in here only catch typing slips (a negative
 * number, a finish before the start). They are not business rules: those all
 * live in the Config.
 */

/** How many pass rows the form offers. */
export const MAX_ACTUAL_PASSES = 8;

/** The kinds of pass the dispatcher can pick from, in the order the form lists them. */
export const ACTUAL_PASS_KINDS: { value: PassKind | "other"; label: string }[] = [
  { value: "night", label: "Night pass: Gold + Platinum before the morning" },
  { value: "priority", label: "Priority pass: Gold + Platinum in the daytime" },
  { value: "platinum_only", label: "Platinum only" },
  { value: "storm", label: "Storm pass: during the snow" },
  { value: "main", label: "Main pass: Silver + Bronze, then Gold + Platinum" },
  { value: "cleanup", label: "Full cleanup" },
  { value: "ridge_return", label: "Back for the city plow ridge" },
  { value: "drift_touchup", label: "Drift touch-up" },
  { value: "slush_clear", label: "Slush clear" },
  { value: "other", label: "Other" },
];

/** The plain name of a pass kind ("Full cleanup"). */
export function passKindLabel(kind: PassKind | "other"): string {
  return ACTUAL_PASS_KINDS.find((k) => k.value === kind)?.label ?? "Other";
}

/**
 * The typed fields, however they arrived. The server action wraps the posted
 * form in this; tests hand in a plain object. A field that was not sent reads
 * as "" (or as an empty list for the tick boxes).
 */
export type FormReader = {
  get(name: string): string;
  getAll(name: string): string[];
};

/** A FormReader over name and value pairs (a posted form's entries, or a test's list). Values that are not text, such as uploaded files, are left out. */
export function formReader(entries: Iterable<[string, unknown]>): FormReader {
  const map = new Map<string, string[]>();
  for (const [name, value] of entries) {
    if (typeof value !== "string") continue;
    const list = map.get(name);
    if (list) list.push(value);
    else map.set(name, [value]);
  }
  return {
    get: (name) => map.get(name)?.[0] ?? "",
    getAll: (name) => map.get(name) ?? [],
  };
}

/** The names of the form fields, in one place so the form and the reader cannot drift apart. */
export const ACTUAL_FIELDS = {
  measured: (town: TownId) => `measured_${town}`,
  clear: (town: TownId) => `clear_${town}`,
  passTown: (i: number) => `pass_town_${i}`,
  passKind: (i: number) => `pass_kind_${i}`,
  passRoll: (i: number) => `pass_roll_${i}`,
  passFinish: (i: number) => `pass_finish_${i}`,
  passUnits: (i: number) => `pass_units_${i}`,
  passNote: (i: number) => `pass_note_${i}`,
  routeMinutes: (routeId: string) => `route_minutes_${routeId}`,
  missedStops: "missedStops",
  complaints: "complaints",
  damage: "damage",
  saltApplications: "saltApplications",
  onCallRevenue: "onCallRevenue",
  saltRevenue: "saltRevenue",
  notes: "notes",
} as const;

export type ActualFormOptions = {
  /** The company time zone the dates and times were typed in (config.timezone). */
  timezone: string;
  /** Route ids the form may report minutes for. Anything else is ignored. */
  routeIds: string[];
  /** Unit ids the tick boxes may name. Anything else is ignored. */
  unitIds: string[];
  /** Town names for the problem lines ("Petawawa"). Falls back to the town key. */
  townNames?: Partial<Record<TownId, string>>;
};

export type ActualFormResult = { ok: true; actual: ActualLog } | { ok: false; problems: string[] };

// Typing-slip limits, not rules: nobody measures 3 metres of new snow or runs one route for more than a day.
const MAX_CM = 300;
const MAX_ROUTE_MINUTES = 24 * 60;
const MAX_COUNT = 10_000;
const MAX_NOTE = 2_000;

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * A date and time typed in a "local date and time" box ("2027-01-13T02:55") as
 * a UTC instant, in the given zone. Null when the text is not a real date and
 * time. Seconds, when a browser sends them, are dropped.
 */
export function parseLocalDateTime(text: string, tz: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(text.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi] = m;
  if (Number(h) > 23 || Number(mi) > 59) return null;
  const ymd = `${y}-${mo}-${d}`;
  // A day that does not exist (February 30) rolls into the next month: refuse it instead.
  const check = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
  if (check.getUTCFullYear() !== Number(y) || check.getUTCMonth() !== Number(mo) - 1 || check.getUTCDate() !== Number(d)) return null;
  const t = atLocal(ymd, `${h}:${mi}`, tz);
  return Number.isFinite(t) ? t : null;
}

/** An instant as the text a "local date and time" box wants ("2027-01-13T02:55"), in the given zone. Used to show a saved log again. */
export function localDateTimeValue(t: number | null | undefined, tz: string): string {
  if (t == null || !Number.isFinite(t)) return "";
  const p = localParts(t, tz);
  return `${localYmd(t, tz)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** Dollars as typed ("$1,234.50", "40") to whole cents. Null when it is not an amount of money, or is negative. */
export function parseDollars(text: string): number | null {
  const s = text.trim().replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$|^\.\d{1,2}$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

/** Cents as the plain dollars a number box wants ("1234.50"). Used to show a saved log again. */
export function dollarsValue(cents: number | null | undefined): string {
  if (cents == null || !Number.isFinite(cents) || cents === 0) return "";
  return (cents / 100).toFixed(2);
}

/** A plain number as typed ("6.5"). Null when it is not a number. A comma is refused rather than guessed at: "1,5" could be one and a half or a slip. */
function parseNumber(text: string): number | null {
  const s = text.trim();
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/**
 * Turn the typed form into an ActualLog.
 *
 * Blank means "not recorded": a blank measurement or clear time is stored as
 * null, a blank count as 0, a blank route as no entry. A pass row counts as
 * filled in once it has a time, a ticked unit or a note. Every problem is
 * reported at once so the dispatcher fixes the form in one go, and nothing is
 * saved while there is one.
 */
export function parseActualForm(form: FormReader, opts: ActualFormOptions): ActualFormResult {
  const tz = opts.timezone;
  const problems: string[] = [];
  const townName = (town: TownId) => opts.townNames?.[town] ?? town;

  // Measured snow, per town.
  const measuredCm: Record<TownId, number | null> = { petawawa: null, pembroke: null };
  for (const town of TOWNS) {
    const raw = form.get(ACTUAL_FIELDS.measured(town)).trim();
    if (!raw) continue;
    const n = parseNumber(raw);
    if (n == null || n > MAX_CM) problems.push(`Measured snow for ${townName(town)} must be a number of centimetres from 0 to ${MAX_CM}.`);
    else measuredCm[town] = Math.round(n * 10) / 10;
  }

  // When Gold and Platinum were clear, per town.
  const goldPlatinumClearAt: Record<TownId, number | null> = { petawawa: null, pembroke: null };
  for (const town of TOWNS) {
    const raw = form.get(ACTUAL_FIELDS.clear(town)).trim();
    if (!raw) continue;
    const t = parseLocalDateTime(raw, tz);
    if (t == null) problems.push(`The time Gold and Platinum were clear in ${townName(town)} is not a date and time.`);
    else goldPlatinumClearAt[town] = t;
  }

  // The passes that ran.
  const knownUnits = new Set(opts.unitIds);
  const knownKinds = new Set<string>(ACTUAL_PASS_KINDS.map((k) => k.value));
  const passes: ActualLog["passes"] = [];
  for (let i = 0; i < MAX_ACTUAL_PASSES; i++) {
    const rollRaw = form.get(ACTUAL_FIELDS.passRoll(i)).trim();
    const finishRaw = form.get(ACTUAL_FIELDS.passFinish(i)).trim();
    const note = form.get(ACTUAL_FIELDS.passNote(i)).trim();
    const units = unique(form.getAll(ACTUAL_FIELDS.passUnits(i)).map((u) => u.trim()).filter((u) => knownUnits.has(u)));
    if (!rollRaw && !finishRaw && !note && units.length === 0) continue;

    const name = `Pass row ${i + 1}`;
    const townRaw = form.get(ACTUAL_FIELDS.passTown(i)).trim();
    const town = TOWNS.find((t) => t === townRaw);
    if (!town) problems.push(`${name}: pick the town.`);
    const kindRaw = form.get(ACTUAL_FIELDS.passKind(i)).trim();
    const kind = knownKinds.has(kindRaw) ? (kindRaw as PassKind | "other") : null;
    if (!kind) problems.push(`${name}: pick the kind of pass.`);

    const rollAt = rollRaw ? parseLocalDateTime(rollRaw, tz) : null;
    const finishAt = finishRaw ? parseLocalDateTime(finishRaw, tz) : null;
    if (!rollRaw) problems.push(`${name}: add the date and time the wheels rolled.`);
    else if (rollAt == null) problems.push(`${name}: the roll time is not a date and time.`);
    if (!finishRaw) problems.push(`${name}: add the date and time it finished.`);
    else if (finishAt == null) problems.push(`${name}: the finish time is not a date and time.`);
    if (rollAt != null && finishAt != null && finishAt < rollAt) problems.push(`${name}: the finish time is before the roll time.`);
    if (note.length > MAX_NOTE) problems.push(`${name}: the note is too long (keep it under ${MAX_NOTE} characters).`);

    if (town && kind && rollAt != null && finishAt != null && finishAt >= rollAt && note.length <= MAX_NOTE) {
      passes.push(note ? { town, kind, rollAt, finishAt, units, note } : { town, kind, rollAt, finishAt, units });
    }
  }
  // Earliest first, so the log reads in the order the night went.
  passes.sort((a, b) => a.rollAt - b.rollAt);

  // Real minutes per route.
  const routeMinutes: Record<string, number> = {};
  for (const id of unique(opts.routeIds)) {
    const raw = form.get(ACTUAL_FIELDS.routeMinutes(id)).trim();
    if (!raw) continue;
    const n = parseNumber(raw);
    if (n == null || n <= 0 || n > MAX_ROUTE_MINUTES) problems.push(`Minutes for route ${id} must be a number from 1 to ${MAX_ROUTE_MINUTES}.`);
    else routeMinutes[id] = Math.round(n);
  }

  // The trouble count.
  const count = (field: string, what: string): number => {
    const raw = form.get(field).trim();
    if (!raw) return 0;
    if (!/^\d+$/.test(raw) || Number(raw) > MAX_COUNT) {
      problems.push(`${what} must be a whole number, 0 or more.`);
      return 0;
    }
    return Number(raw);
  };
  const missedStops = count(ACTUAL_FIELDS.missedStops, "Missed stops");
  const complaints = count(ACTUAL_FIELDS.complaints, "Complaints");
  const damage = count(ACTUAL_FIELDS.damage, "Damage reports");
  const saltApplications = count(ACTUAL_FIELDS.saltApplications, "Salt applications");

  // Money, typed in dollars and kept in cents.
  const dollars = (field: string, what: string): number => {
    const raw = form.get(field).trim();
    if (!raw) return 0;
    const cents = parseDollars(raw);
    if (cents == null) {
      problems.push(`${what} must be a dollar amount, 0 or more.`);
      return 0;
    }
    return cents;
  };
  const onCallRevenueCents = dollars(ACTUAL_FIELDS.onCallRevenue, "On-call revenue");
  const saltRevenueCents = dollars(ACTUAL_FIELDS.saltRevenue, "Salt revenue");

  const notes = form.get(ACTUAL_FIELDS.notes).trim();
  if (notes.length > MAX_NOTE) problems.push(`The notes are too long (keep them under ${MAX_NOTE} characters).`);

  if (problems.length > 0) return { ok: false, problems };

  const actual: ActualLog = {
    measuredCm,
    passes,
    routeMinutes,
    goldPlatinumClearAt,
    missedStops,
    complaints,
    damage,
    saltApplications,
    onCallRevenueCents,
    saltRevenueCents,
  };
  if (notes) actual.notes = notes;
  return { ok: true, actual };
}

/** True when the log has nothing in it at all: the form was sent blank. */
export function isEmptyActual(a: ActualLog): boolean {
  return (
    TOWNS.every((t) => a.measuredCm[t] == null && a.goldPlatinumClearAt[t] == null) &&
    a.passes.length === 0 &&
    Object.keys(a.routeMinutes).length === 0 &&
    a.missedStops === 0 && a.complaints === 0 && a.damage === 0 && a.saltApplications === 0 &&
    a.onCallRevenueCents === 0 && a.saltRevenueCents === 0 &&
    !a.notes
  );
}

function unique(list: string[]): string[] {
  return [...new Set(list)];
}
