import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ACTUAL_FIELDS, ACTUAL_PASS_KINDS, MAX_ACTUAL_PASSES, dollarsValue, formReader, isEmptyActual, localDateTimeValue,
  parseActualForm, parseDollars, parseLocalDateTime, passKindLabel,
} from "../lib/pass-advisor/actual-form";
import type { ActualFormOptions } from "../lib/pass-advisor/actual-form";
import type { ActualLog } from "../lib/pass-advisor/types";
import { atLocal, fmtDayTime } from "../lib/pass-advisor/time";

// Everything here is made up: the routes, the units, the times and the money.
const TZ = "America/Toronto";
const OPTS: ActualFormOptions = {
  timezone: TZ,
  routeIds: ["tr1-gold_platinum", "tr2-gold_platinum", "tr5m-silver_bronze"],
  unitIds: ["TR1", "TR2", "TR5M"],
  townNames: { petawawa: "Petawawa", pembroke: "Pembroke" },
};

/** A typed form from a plain list of fields. A list value is a set of ticked boxes. */
function form(fields: Record<string, string | string[]>) {
  const entries: [string, unknown][] = [];
  for (const [name, value] of Object.entries(fields)) {
    for (const v of Array.isArray(value) ? value : [value]) entries.push([name, v]);
  }
  return formReader(entries);
}

/** Parse and insist it worked, so a test reads the log directly. */
function parsed(fields: Record<string, string | string[]>, opts: ActualFormOptions = OPTS): ActualLog {
  const r = parseActualForm(form(fields), opts);
  if (!r.ok) assert.fail(`expected the form to be accepted, got: ${r.problems.join(" | ")}`);
  return r.actual;
}

/** Parse and insist it was refused, so a test reads the problems directly. */
function refused(fields: Record<string, string | string[]>, opts: ActualFormOptions = OPTS): string[] {
  const r = parseActualForm(form(fields), opts);
  if (r.ok) assert.fail("expected the form to be refused");
  return r.problems;
}

/** One filled-in pass row. */
function passRow(i: number, over: Record<string, string | string[]> = {}): Record<string, string | string[]> {
  return {
    [ACTUAL_FIELDS.passTown(i)]: "petawawa",
    [ACTUAL_FIELDS.passKind(i)]: "night",
    [ACTUAL_FIELDS.passRoll(i)]: "2027-01-13T02:55",
    [ACTUAL_FIELDS.passFinish(i)]: "2027-01-13T06:20",
    [ACTUAL_FIELDS.passUnits(i)]: ["TR1", "TR2"],
    ...over,
  };
}

test("a blank form is accepted and records nothing", () => {
  const a = parsed({});
  assert.deepEqual(a, {
    measuredCm: { petawawa: null, pembroke: null },
    passes: [],
    routeMinutes: {},
    goldPlatinumClearAt: { petawawa: null, pembroke: null },
    missedStops: 0,
    complaints: 0,
    damage: 0,
    saltApplications: 0,
    onCallRevenueCents: 0,
    saltRevenueCents: 0,
  });
  assert.equal(isEmptyActual(a), true);
});

test("a log with one number in it is not empty", () => {
  assert.equal(isEmptyActual(parsed({ [ACTUAL_FIELDS.complaints]: "1" })), false);
});

test("measured snow is kept per town to one decimal, and a blank town stays unrecorded", () => {
  const a = parsed({ [ACTUAL_FIELDS.measured("petawawa")]: "8.46" });
  assert.equal(a.measuredCm.petawawa, 8.5);
  assert.equal(a.measuredCm.pembroke, null);
});

test("a measured zero is a real measurement, not a blank", () => {
  assert.equal(parsed({ [ACTUAL_FIELDS.measured("pembroke")]: "0" }).measuredCm.pembroke, 0);
});

test("measured snow that is not a number is refused with the town named", () => {
  const problems = refused({ [ACTUAL_FIELDS.measured("petawawa")]: "about 8" });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /Measured snow for Petawawa/);
});

test("a negative measurement is refused", () => {
  assert.match(refused({ [ACTUAL_FIELDS.measured("pembroke")]: "-2" })[0], /Pembroke/);
});

test("a typed local date and time becomes the right instant in the company time zone", () => {
  // 2:55 a.m. Eastern Standard Time is 7:55 UTC.
  assert.equal(parseLocalDateTime("2027-01-13T02:55", TZ), Date.UTC(2027, 0, 13, 7, 55));
});

test("a summer date uses daylight time", () => {
  // 2:55 a.m. Eastern Daylight Time is 6:55 UTC.
  assert.equal(parseLocalDateTime("2027-07-13T02:55", TZ), Date.UTC(2027, 6, 13, 6, 55));
});

test("seconds sent by a browser are dropped", () => {
  assert.equal(parseLocalDateTime("2027-01-13T02:55:40", TZ), Date.UTC(2027, 0, 13, 7, 55));
});

test("text that is not a date and time is refused", () => {
  for (const bad of ["", "tomorrow", "2027-01-13", "02:55", "2027-13-01T02:55", "2027-02-30T02:55", "2027-01-13T24:00", "2027-01-13T02:61"]) {
    assert.equal(parseLocalDateTime(bad, TZ), null, bad);
  }
});

test("a saved instant shows again as the same local date and time", () => {
  const t = atLocal("2027-01-13", "06:20", TZ);
  assert.equal(localDateTimeValue(t, TZ), "2027-01-13T06:20");
  assert.equal(parseLocalDateTime(localDateTimeValue(t, TZ), TZ), t);
  assert.equal(localDateTimeValue(null, TZ), "");
});

test("the time Gold and Platinum were clear is stored per town", () => {
  const a = parsed({ [ACTUAL_FIELDS.clear("petawawa")]: "2027-01-13T06:40" });
  assert.equal(a.goldPlatinumClearAt.petawawa, atLocal("2027-01-13", "06:40", TZ));
  assert.equal(fmtDayTime(a.goldPlatinumClearAt.petawawa as number, TZ), "Wed Jan 13, 6:40 a.m.");
  assert.equal(a.goldPlatinumClearAt.pembroke, null);
});

test("a clear time that is not a date and time is refused with the town named", () => {
  assert.match(refused({ [ACTUAL_FIELDS.clear("pembroke")]: "seven" })[0], /clear in Pembroke/);
});

test("a filled-in pass row is recorded with its town, kind, times and units", () => {
  const a = parsed({ ...passRow(0, { [ACTUAL_FIELDS.passNote(0)]: "  TR2 started late  " }) });
  assert.deepEqual(a.passes, [{
    town: "petawawa",
    kind: "night",
    rollAt: atLocal("2027-01-13", "02:55", TZ),
    finishAt: atLocal("2027-01-13", "06:20", TZ),
    units: ["TR1", "TR2"],
    note: "TR2 started late",
  }]);
});

test("a pass row with no note has no note field at all", () => {
  assert.equal("note" in parsed(passRow(0)).passes[0], false);
});

test("a pass row left untouched is skipped even though its town and kind boxes have values", () => {
  const a = parsed({ [ACTUAL_FIELDS.passTown(0)]: "petawawa", [ACTUAL_FIELDS.passKind(0)]: "night" });
  assert.equal(a.passes.length, 0);
});

test("pass rows are stored earliest first whatever order they were typed in", () => {
  const a = parsed({
    ...passRow(0, { [ACTUAL_FIELDS.passKind(0)]: "main", [ACTUAL_FIELDS.passRoll(0)]: "2027-01-13T10:00", [ACTUAL_FIELDS.passFinish(0)]: "2027-01-13T14:00" }),
    ...passRow(3),
  });
  assert.deepEqual(a.passes.map((p) => p.kind), ["night", "main"]);
});

test("a pass that runs past midnight keeps its two dates", () => {
  const a = parsed(passRow(0, { [ACTUAL_FIELDS.passRoll(0)]: "2027-01-12T23:30", [ACTUAL_FIELDS.passFinish(0)]: "2027-01-13T03:10" }));
  assert.equal(a.passes[0].finishAt - a.passes[0].rollAt, (3 * 60 + 40) * 60_000);
});

test("a pass row with a roll time but no finish time is refused with its row number", () => {
  const problems = refused(passRow(1, { [ACTUAL_FIELDS.passFinish(1)]: "" }));
  assert.deepEqual(problems, ["Pass row 2: add the date and time it finished."]);
});

test("a pass row with only a note still asks for its times", () => {
  const problems = refused({ [ACTUAL_FIELDS.passTown(0)]: "pembroke", [ACTUAL_FIELDS.passKind(0)]: "other", [ACTUAL_FIELDS.passNote(0)]: "Did the yard only" });
  assert.equal(problems.length, 2);
  assert.match(problems[0], /wheels rolled/);
  assert.match(problems[1], /finished/);
});

test("a pass that finishes before it rolls is refused", () => {
  const problems = refused(passRow(0, { [ACTUAL_FIELDS.passFinish(0)]: "2027-01-13T01:00" }));
  assert.deepEqual(problems, ["Pass row 1: the finish time is before the roll time."]);
});

test("a pass row with a made-up town or kind is refused", () => {
  const problems = refused(passRow(0, { [ACTUAL_FIELDS.passTown(0)]: "ottawa", [ACTUAL_FIELDS.passKind(0)]: "magic" }));
  assert.deepEqual(problems, ["Pass row 1: pick the town.", "Pass row 1: pick the kind of pass."]);
});

test("a ticked unit that is not in the fleet is ignored, and a unit ticked twice counts once", () => {
  const a = parsed(passRow(0, { [ACTUAL_FIELDS.passUnits(0)]: ["TR1", "TR9", "TR1"] }));
  assert.deepEqual(a.passes[0].units, ["TR1"]);
});

test("a pass can be logged with no unit ticked", () => {
  assert.deepEqual(parsed(passRow(0, { [ACTUAL_FIELDS.passUnits(0)]: [] })).passes[0].units, []);
});

test("rows past the last one the form offers are ignored", () => {
  assert.equal(parsed(passRow(MAX_ACTUAL_PASSES)).passes.length, 0);
  assert.equal(parsed(passRow(MAX_ACTUAL_PASSES - 1)).passes.length, 1);
});

test("real route minutes are kept only for routes that were filled in", () => {
  const a = parsed({ [ACTUAL_FIELDS.routeMinutes("tr1-gold_platinum")]: "172.4", [ACTUAL_FIELDS.routeMinutes("tr2-gold_platinum")]: "" });
  assert.deepEqual(a.routeMinutes, { "tr1-gold_platinum": 172 });
});

test("minutes for a route the form was not told about are ignored", () => {
  assert.deepEqual(parsed({ [ACTUAL_FIELDS.routeMinutes("made-up-route")]: "90" }).routeMinutes, {});
});

test("route minutes of zero, or with a comma in them, are refused with the route named", () => {
  assert.match(refused({ [ACTUAL_FIELDS.routeMinutes("tr5m-silver_bronze")]: "0" })[0], /route tr5m-silver_bronze/);
  assert.match(refused({ [ACTUAL_FIELDS.routeMinutes("tr5m-silver_bronze")]: "1,200" })[0], /route tr5m-silver_bronze/);
});

test("the trouble counts are whole numbers and blank means none", () => {
  const a = parsed({ [ACTUAL_FIELDS.missedStops]: "2", [ACTUAL_FIELDS.complaints]: "1", [ACTUAL_FIELDS.saltApplications]: "14" });
  assert.deepEqual([a.missedStops, a.complaints, a.damage, a.saltApplications], [2, 1, 0, 14]);
});

test("a count with a decimal or a minus sign is refused by name", () => {
  assert.deepEqual(refused({ [ACTUAL_FIELDS.missedStops]: "1.5" }), ["Missed stops must be a whole number, 0 or more."]);
  assert.deepEqual(refused({ [ACTUAL_FIELDS.damage]: "-1" }), ["Damage reports must be a whole number, 0 or more."]);
});

test("dollars are typed as dollars and stored as cents", () => {
  const a = parsed({ [ACTUAL_FIELDS.onCallRevenue]: "$1,234.50", [ACTUAL_FIELDS.saltRevenue]: "40" });
  assert.equal(a.onCallRevenueCents, 123450);
  assert.equal(a.saltRevenueCents, 4000);
});

test("money that is not an amount is refused", () => {
  assert.equal(parseDollars("lots"), null);
  assert.equal(parseDollars("-5"), null);
  assert.equal(parseDollars("12.345"), null);
  assert.equal(parseDollars("19.99"), 1999);
  assert.equal(parseDollars(".5"), 50);
  assert.deepEqual(refused({ [ACTUAL_FIELDS.saltRevenue]: "free" }), ["Salt revenue must be a dollar amount, 0 or more."]);
});

test("saved cents show again as plain dollars, and zero shows as blank", () => {
  assert.equal(dollarsValue(123450), "1234.50");
  assert.equal(dollarsValue(0), "");
  assert.equal(dollarsValue(null), "");
  assert.equal(parseDollars(dollarsValue(123450)), 123450);
});

test("notes are trimmed and left out when blank", () => {
  assert.equal(parsed({ [ACTUAL_FIELDS.notes]: "  Wet snow, slow going.  " }).notes, "Wet snow, slow going.");
  assert.equal("notes" in parsed({ [ACTUAL_FIELDS.notes]: "   " }), false);
});

test("every problem is reported at once so the form is fixed in one go", () => {
  const problems = refused({
    [ACTUAL_FIELDS.measured("petawawa")]: "x",
    [ACTUAL_FIELDS.clear("pembroke")]: "y",
    [ACTUAL_FIELDS.complaints]: "z",
    ...passRow(0, { [ACTUAL_FIELDS.passFinish(0)]: "" }),
  });
  assert.equal(problems.length, 4);
});

test("no problem line contains an em dash or an en dash", () => {
  const problems = refused({
    [ACTUAL_FIELDS.measured("petawawa")]: "x",
    [ACTUAL_FIELDS.clear("petawawa")]: "x",
    [ACTUAL_FIELDS.routeMinutes("tr1-gold_platinum")]: "x",
    [ACTUAL_FIELDS.missedStops]: "x",
    [ACTUAL_FIELDS.onCallRevenue]: "x",
    [ACTUAL_FIELDS.notes]: "n".repeat(2001),
    ...passRow(0, { [ACTUAL_FIELDS.passTown(0)]: "", [ACTUAL_FIELDS.passKind(0)]: "", [ACTUAL_FIELDS.passRoll(0)]: "x", [ACTUAL_FIELDS.passFinish(0)]: "x", [ACTUAL_FIELDS.passNote(0)]: "n".repeat(2001) }),
  });
  assert.ok(problems.length >= 10);
  for (const line of [...problems, ...ACTUAL_PASS_KINDS.map((k) => k.label)]) assert.doesNotMatch(line, /[\u2013\u2014]/);
});

test("a problem line falls back to the town key when no town names are given", () => {
  const problems = refused({ [ACTUAL_FIELDS.measured("petawawa")]: "x" }, { ...OPTS, townNames: undefined });
  assert.match(problems[0], /petawawa/);
});

test("the same form gives the same log every time", () => {
  const fields = { ...passRow(0), [ACTUAL_FIELDS.measured("petawawa")]: "9", [ACTUAL_FIELDS.routeMinutes("tr1-gold_platinum")]: "180" };
  assert.deepEqual(parsed(fields), parsed(fields));
});

test("an uploaded file or other non-text value is left out of the reader", () => {
  const r = formReader([["notes", { name: "photo.jpg" }], ["notes", "typed"], ["complaints", 3]]);
  assert.equal(r.get("notes"), "typed");
  assert.equal(r.get("complaints"), "");
  assert.deepEqual(r.getAll("missing"), []);
});

test("every pass kind has a plain label and an unknown one reads as Other", () => {
  assert.equal(passKindLabel("cleanup"), "Full cleanup");
  assert.equal(passKindLabel("other"), "Other");
  assert.equal(passKindLabel("mystery" as "other"), "Other");
  assert.equal(new Set(ACTUAL_PASS_KINDS.map((k) => k.value)).size, ACTUAL_PASS_KINDS.length);
});
