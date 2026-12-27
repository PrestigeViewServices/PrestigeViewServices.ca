import "./fixtures/crm-on";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addMonths,
  checklistFromText,
  clock,
  hoursLabel,
  jobInputSchema,
  mergeChecks,
  monthGrid,
  occurrences,
  optimizeOrder,
  personMinutes,
  recurrenceLabel,
  routeStats,
  simpleTotals,
  weekStart,
  windowLabel,
} from "../lib/crm/schedule-shared";

/** Schedule rules with no database: recurrence, calendars, route math, time on site. */

test("weekly visits land on the same weekday inside the season", () => {
  const job = { kind: "recurring", repeat: "weekly", startDate: "2027-05-04", endDate: "2027-05-31" };
  assert.deepEqual(occurrences(job, "2027-01-01", "2027-12-31"), ["2027-05-04", "2027-05-11", "2027-05-18", "2027-05-25"]);
});

test("asking from the middle of a season starts on the next due day, not on the start day", () => {
  const job = { kind: "recurring", repeat: "biweekly", startDate: "2027-05-04", endDate: null };
  assert.deepEqual(occurrences(job, "2027-05-20", "2027-06-20"), ["2027-06-01", "2027-06-15"]);
  // A day that is itself due is included.
  assert.deepEqual(occurrences(job, "2027-05-18", "2027-05-18"), ["2027-05-18"]);
});

test("the season end is included and nothing is made after it", () => {
  const job = { kind: "recurring", repeat: "weekly", startDate: "2027-10-05", endDate: "2027-10-19" };
  assert.deepEqual(occurrences(job, "2027-10-01", "2028-01-01"), ["2027-10-05", "2027-10-12", "2027-10-19"]);
});

test("monthly keeps the day of the month and uses the last day in short months", () => {
  const job = { kind: "recurring", repeat: "monthly", startDate: "2027-01-31", endDate: null };
  assert.deepEqual(occurrences(job, "2027-01-01", "2027-05-01"), ["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
  assert.equal(addMonths("2028-01-31", 1), "2028-02-29"); // leap year
});

test("custom repeats every N days; one-off jobs and broken input make nothing", () => {
  assert.deepEqual(occurrences({ kind: "recurring", repeat: "custom", intervalDays: 10, startDate: "2027-06-01" }, "2027-06-01", "2027-06-30"), ["2027-06-01", "2027-06-11", "2027-06-21"]);
  assert.deepEqual(occurrences({ kind: "one_off", startDate: "2027-06-01" }, "2027-06-01", "2027-06-30"), []);
  assert.deepEqual(occurrences({ kind: "recurring", repeat: "weekly", startDate: "not a date" }, "2027-06-01", "2027-06-30"), []);
  assert.deepEqual(occurrences({ kind: "recurring", repeat: "weekly", startDate: "2027-06-01" }, "2027-07-01", "2027-06-01"), []);
});

test("a recurrence reads back in plain words", () => {
  assert.equal(recurrenceLabel({ kind: "recurring", repeat: "weekly", startDate: "2027-05-04", endDate: "2027-10-26" }), "Every week on Tuesdays, May 4 to Oct 26, 2027");
  assert.equal(recurrenceLabel({ kind: "one_off" }), "One visit");
});

test("weeks start on Monday and a month calendar is six full weeks", () => {
  assert.equal(weekStart("2026-12-06"), "2026-11-30"); // a Sunday belongs to the week before
  assert.equal(weekStart("2026-12-07"), "2026-12-07");
  const grid = monthGrid("2026-12-15");
  assert.equal(grid.length, 42);
  assert.equal(grid[0], "2026-11-30");
  assert.ok(grid.includes("2026-12-31"));
});

test("clock times read the way people say them", () => {
  assert.equal(clock("08:00"), "8 a.m.");
  assert.equal(clock("13:30"), "1:30 p.m.");
  assert.equal(clock("00:15"), "12:15 a.m.");
  assert.equal(windowLabel("08:00", "10:00"), "8 a.m. to 10 a.m.");
  assert.equal(windowLabel(null, null), "");
});

test("HST applies to taxable lines only, and a discount line reduces it", () => {
  const t = simpleTotals([
    { qtyHundredths: 200, unitPriceCents: 5_500, unitCostCents: 2_400, taxable: true },
    { qtyHundredths: 100, unitPriceCents: 2_000, taxable: false },
    { qtyHundredths: 100, unitPriceCents: -1_000, taxable: true },
  ]);
  assert.equal(t.subtotalCents, 12_000);
  assert.equal(t.taxCents, 1_300); // 13% of (11,000 - 1,000)
  assert.equal(t.totalCents, 13_300);
  assert.equal(t.costCents, 4_800);
});

test("a repeating job needs a pattern and a first date; windows must run forwards", () => {
  const bad = jobInputSchema.safeParse({ title: "Mowing", kind: "recurring" });
  assert.equal(bad.success, false);
  const msgs = bad.success ? [] : bad.error.issues.map((i) => i.message);
  assert.ok(msgs.includes("Choose how often it repeats"));
  assert.ok(msgs.includes("A repeating job needs a first visit date"));
  assert.equal(jobInputSchema.safeParse({ title: "Mowing", windowStart: "10:00", windowEnd: "08:00" }).success, false);
  assert.equal(jobInputSchema.safeParse({ title: "Mowing", kind: "recurring", repeat: "weekly", startDate: "2027-05-04", endDate: "2027-05-01" }).success, false);
  assert.equal(jobInputSchema.safeParse({ title: "Mowing", kind: "recurring", repeat: "weekly", startDate: "2027-05-04" }).success, true);
});

test("checklist edits keep the ticks on items whose wording did not change", () => {
  const before = [{ label: "Gate closed", done: true, by: "Sam" }, { label: "Blow off driveway", done: false }];
  const after = mergeChecks(checklistFromText("Gate closed\n\n  Edge the walkway \n"), before);
  assert.deepEqual(after, [{ label: "Gate closed", done: true, by: "Sam" }, { label: "Edge the walkway", done: false, by: null }]);
});

test("time on site multiplies by the people there and counts a running clock up to now", () => {
  const now = new Date("2027-05-04T15:00:00Z");
  const mins = personMinutes([
    { startedAt: "2027-05-04T13:00:00Z", endedAt: "2027-05-04T13:45:00Z", people: 2 },
    { startedAt: "2027-05-04T14:30:00Z", endedAt: null, people: 3 },
  ], now);
  assert.equal(mins, 45 * 2 + 30 * 3);
  assert.equal(hoursLabel(95), "1 h 35 min");
  assert.equal(hoursLabel(60), "1 h");
});

// Four stops along one road, given out of order. Coordinates are invented points near Petawawa.
const yard = { lat: 45.9, lng: -77.28 };
const A = { lat: 45.905, lng: -77.28 };
const B = { lat: 45.91, lng: -77.28 };
const C = { lat: 45.915, lng: -77.28 };
const D = { lat: 45.92, lng: -77.28 };

test("the best order visits stops along the road instead of zigzagging", () => {
  const scattered = [C, A, D, B];
  const order = optimizeOrder(scattered, yard);
  const km = (o: number[]) => routeStats(o.map((i) => scattered[i]), yard).km;
  assert.ok(km(order) < km([0, 1, 2, 3]), "the suggested order is shorter than the order given");
  // Out and back along a line: the drive equals twice the distance to the far end.
  assert.ok(Math.abs(km(order) - routeStats([A, B, C, D], yard).km) < 0.001);
  assert.deepEqual([...order].sort(), [0, 1, 2, 3], "every stop is still on the route exactly once");
});

test("stops with no map pin are kept, at the end, and do not break the totals", () => {
  const order = optimizeOrder([null, D, A, null, B], yard);
  assert.deepEqual(order.slice(-2), [0, 3]);
  assert.deepEqual([...order].sort(), [0, 1, 2, 3, 4]);
  const stats = routeStats([A, null, B], yard);
  assert.equal(stats.located, 2);
  assert.equal(stats.legs[1], null);
  assert.ok(stats.km > 0 && stats.driveMinutes > 0);
});

test("with no yard set, the day starts from the first stop and that stop stays first", () => {
  const order = optimizeOrder([B, D, A, C]);
  assert.equal(order[0], 0);
  assert.deepEqual([...order].sort(), [0, 1, 2, 3]);
});
