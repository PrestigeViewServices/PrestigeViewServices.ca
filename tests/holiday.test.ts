import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CHRISTMAS_DAY,
  HOLIDAY_TIME_ZONE,
  HOLIDAY_WINDOW_END,
  HOLIDAY_WINDOW_START,
  holidayGreeting,
  holidayVariant,
  isHolidaySeason,
} from "../lib/content/holiday";

/**
 * The holiday greeting must switch itself on December 1 and off after
 * January 2, by the clock in Petawawa, not the clock on the server.
 *
 * Every date here is an explicit UTC instant. Toronto is UTC-5 in winter, so
 * midnight in Toronto is 05:00Z. Nothing here depends on the machine's zone.
 */
const at = (iso: string) => new Date(iso);

/** Built from char codes so this file never contains the characters it bans. */
const EM_DASH = String.fromCharCode(0x2014);
const EN_DASH = String.fromCharCode(0x2013);

const greetingsToCheck = [
  holidayGreeting(at("2026-12-11T17:00:00Z")),
  holidayGreeting(at("2026-12-25T17:00:00Z")),
  holidayGreeting(at("2027-01-01T17:00:00Z")),
];

test("holiday window: the published constants are December 1 through January 2, Toronto time", () => {
  assert.equal(HOLIDAY_TIME_ZONE, "America/Toronto");
  assert.deepEqual(HOLIDAY_WINDOW_START, { month: 12, day: 1 });
  assert.deepEqual(HOLIDAY_WINDOW_END, { month: 1, day: 2 });
});

test("holiday window: opens at midnight on December 1, Toronto time", () => {
  assert.equal(isHolidaySeason(at("2026-12-01T05:00:00Z")), true, "Dec 1 00:00 Toronto");
  assert.equal(isHolidaySeason(at("2026-12-01T04:59:00Z")), false, "Nov 30 23:59 Toronto");
  assert.equal(isHolidaySeason(at("2026-12-01T04:59:59.999Z")), false, "the last millisecond of Nov 30");
});

test("holiday window: in season through December", () => {
  assert.equal(isHolidaySeason(at("2026-12-11T17:00:00Z")), true, "Dec 11");
  assert.equal(isHolidaySeason(at("2026-12-25T17:00:00Z")), true, "Dec 25");
  assert.equal(isHolidaySeason(at("2026-12-31T17:00:00Z")), true, "Dec 31");
});

test("holiday window: closes at the end of January 2, Toronto time", () => {
  assert.equal(isHolidaySeason(at("2027-01-03T04:59:00Z")), true, "Jan 2 23:59 Toronto");
  assert.equal(isHolidaySeason(at("2027-01-03T04:59:59.999Z")), true, "the last millisecond of Jan 2");
  assert.equal(isHolidaySeason(at("2027-01-03T05:00:00Z")), false, "Jan 3 00:00 Toronto");
});

test("holiday window: off for the rest of the year", () => {
  assert.equal(isHolidaySeason(at("2026-07-15T16:00:00Z")), false, "mid-summer");
  assert.equal(isHolidaySeason(at("2027-02-14T17:00:00Z")), false, "the February that must never say Happy Holidays");
  assert.equal(isHolidaySeason(at("2026-11-30T17:00:00Z")), false, "Nov 30");
  assert.equal(isHolidaySeason(at("2027-01-03T17:00:00Z")), false, "Jan 3");
});

test("holiday window: follows Toronto's date, not the UTC date", () => {
  // 03:00Z on Jan 3 is 22:00 on Jan 2 in Toronto: still in.
  assert.equal(isHolidaySeason(at("2027-01-03T03:00:00Z")), true);
  // 03:00Z on Dec 1 is 22:00 on Nov 30 in Toronto: not yet.
  assert.equal(isHolidaySeason(at("2026-12-01T03:00:00Z")), false);
});

test("holiday window: every day of a year is in or out as the calendar says", () => {
  // Noon in Toronto is 16:00Z or 17:00Z depending on daylight time; 17:00Z is
  // the same Toronto calendar day as the UTC date all year round.
  const inSeason: string[] = [];
  for (let t = Date.UTC(2027, 0, 1, 17); t < Date.UTC(2028, 0, 1, 17); t += 86_400_000) {
    const d = new Date(t);
    const month = d.getUTCMonth() + 1;
    const day = d.getUTCDate();
    const expected = month === 12 || (month === 1 && day <= 2);
    assert.equal(isHolidaySeason(d), expected, d.toISOString());
    if (isHolidaySeason(d)) inSeason.push(d.toISOString().slice(5, 10));
  }
  assert.equal(inSeason.length, 33, "31 days of December plus January 1 and 2");
  assert.equal(inSeason[0], "01-01");
  assert.equal(inSeason[1], "01-02");
  assert.equal(inSeason[2], "12-01");
});

test("holiday window: comes back by itself the next December", () => {
  assert.equal(isHolidaySeason(at("2027-12-01T05:00:00Z")), true);
  assert.equal(isHolidaySeason(at("2028-01-03T05:00:00Z")), false);
});

test("holiday window: a broken date fails closed", () => {
  assert.equal(isHolidaySeason(new Date(NaN)), false);
  assert.equal(holidayVariant(new Date(NaN)), null);
  assert.equal(holidayGreeting(new Date(NaN)), null);
});

test("holiday greeting: null outside the window", () => {
  for (const iso of [
    "2026-07-15T16:00:00Z",
    "2026-12-01T04:59:00Z",
    "2026-12-01T03:00:00Z",
    "2027-01-03T05:00:00Z",
    "2027-02-14T17:00:00Z",
  ]) {
    assert.equal(holidayGreeting(at(iso)), null, iso);
    assert.equal(holidayVariant(at(iso)), null, iso);
  }
});

test("holiday greeting: Happy Holidays through December 31, apart from Christmas Day", () => {
  for (const iso of [
    "2026-12-01T05:00:00Z",
    "2026-12-24T17:00:00Z",
    "2026-12-25T04:59:00Z", // Dec 24 23:59 Toronto
    "2026-12-26T05:00:00Z", // Dec 26 00:00 Toronto
    "2026-12-26T17:00:00Z",
    "2027-01-01T04:59:00Z", // Dec 31 23:59 Toronto
    "2027-01-01T03:00:00Z", // already Jan 1 in UTC, still Dec 31 in Toronto
  ]) {
    const g = holidayGreeting(at(iso));
    assert.ok(g, iso);
    assert.equal(holidayVariant(at(iso)), "holidays", iso);
    assert.match(g.headline, /^Happy Holidays\b/, iso);
    assert.match(g.chip, /^Happy Holidays\b/, iso);
    assert.match(g.bannerLine, /\*Happy Holidays\*/, iso);
    assert.doesNotMatch(g.headline + g.message + g.bannerLine + g.chip, /New Year|Christmas/, iso);
  }
});

test("holiday greeting: Merry Christmas on December 25, Toronto time, and only then", () => {
  assert.deepEqual(CHRISTMAS_DAY, { month: 12, day: 25 });
  for (const iso of [
    "2026-12-25T05:00:00Z", // Dec 25 00:00 Toronto
    "2026-12-25T17:00:00Z",
    "2026-12-26T04:59:00Z", // Dec 25 23:59 Toronto
    "2026-12-26T03:00:00Z", // already Dec 26 in UTC, still Christmas Day in Toronto
    "2027-12-25T17:00:00Z", // comes back by itself next year
  ]) {
    const g = holidayGreeting(at(iso));
    assert.ok(g, iso);
    assert.equal(holidayVariant(at(iso)), "christmas", iso);
    assert.equal(isHolidaySeason(at(iso)), true, iso);
    assert.match(g.headline, /^Merry Christmas\b/, iso);
    assert.match(g.chip, /^Merry Christmas\b/, iso);
    assert.match(g.bannerLine, /\*Merry Christmas\*/, iso);
    assert.doesNotMatch(g.headline + g.message + g.bannerLine + g.chip, /New Year|Happy Holidays/, iso);
  }
  // 03:00Z on Dec 25 is 22:00 on Dec 24 in Toronto: not yet.
  assert.equal(holidayVariant(at("2026-12-25T03:00:00Z")), "holidays");
});

test("holiday greeting: Happy New Year on January 1 and 2", () => {
  for (const iso of [
    "2027-01-01T05:00:00Z", // Jan 1 00:00 Toronto
    "2027-01-01T17:00:00Z",
    "2027-01-02T17:00:00Z",
    "2027-01-03T04:59:00Z", // Jan 2 23:59 Toronto
  ]) {
    const g = holidayGreeting(at(iso));
    assert.ok(g, iso);
    assert.equal(holidayVariant(at(iso)), "new-year", iso);
    assert.match(g.headline, /^Happy New Year\b/, iso);
    assert.match(g.chip, /^Happy New Year\b/, iso);
    assert.match(g.bannerLine, /\*Happy New Year\*/, iso);
    assert.doesNotMatch(g.headline + g.message + g.bannerLine + g.chip, /Happy Holidays|Christmas/, iso);
  }
});

test("holiday greeting: every field is filled in, in every variant", () => {
  for (const g of greetingsToCheck) {
    assert.ok(g);
    assert.deepEqual(Object.keys(g).sort(), ["bannerLine", "chip", "headline", "message", "signoff"]);
    for (const [field, value] of Object.entries(g)) {
      assert.equal(typeof value, "string", field);
      assert.ok(value.trim().length > 0, field);
      assert.equal(value, value.trim(), `${field} has no stray whitespace`);
    }
    const words = g.chip.split(/\s+/).length;
    assert.ok(words >= 3 && words <= 5, `chip is 3 to 5 words: "${g.chip}"`);
    const stars = g.bannerLine.split("*").length - 1;
    assert.equal(stars, 2, "the banner line wraps exactly one phrase in asterisks");
    for (const field of ["headline", "message", "signoff", "chip"] as const) {
      assert.doesNotMatch(g[field], /\*/, `${field} carries no accent markers`);
    }
  }
});

test("holiday greeting: copy rules hold (no em dash, no internal names, no prices)", () => {
  for (const g of greetingsToCheck) {
    assert.ok(g);
    for (const [field, value] of Object.entries(g)) {
      assert.equal(value.includes(EM_DASH), false, `${field}: em dash`);
      assert.equal(value.includes(EN_DASH), false, `${field}: en dash`);
      assert.doesNotMatch(value, /LawnPros|ClearView|SnowLand/i, `${field}: internal name`);
      assert.doesNotMatch(value, /[$%]|\bdiscount|\bsale\b|\boff\b/i, `${field}: price or promotion`);
      // Christmas Day is the one day the copy names a holiday (the owner's call).
      const named = g.headline.startsWith("Merry Christmas") ? /xmas|hanukkah|kwanzaa/i : /christmas|xmas|hanukkah|kwanzaa/i;
      assert.doesNotMatch(value, named, `${field}: keep it inclusive`);
      assert.doesNotMatch(value, /\bneighbor|\bcolor\b/i, `${field}: Canadian spelling`);
    }
  }
});
