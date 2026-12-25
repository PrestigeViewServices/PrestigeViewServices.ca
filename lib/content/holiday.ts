/**
 * The holiday greeting, built to turn itself off.
 *
 * The greeting shows from December 1 through January 2 (inclusive) and is
 * gone on January 3 with no deploy and nobody having to remember. It comes
 * back by itself the next December. December 25 gets a "Merry Christmas"
 * variant and January 1 and 2 get a "Happy New Year" variant.
 *
 * The window is read in the business's own time zone (America/Toronto), not
 * the server's: production runs in UTC, where "today" rolls over five hours
 * before it does in Petawawa.
 *
 * Rules: no internal division names, no em dashes, no prices or promotions,
 * no invented facts. Inclusive wording ("Happy Holidays") all season, except
 * on Christmas Day itself, which says "Merry Christmas" (the owner's call,
 * December 2026).
 *
 * Keep this file free of imports. tests/holiday.test.ts runs against it
 * directly, and components/holiday-note.tsx ships it to the browser.
 */

/** The time zone the window is evaluated in. */
export const HOLIDAY_TIME_ZONE = "America/Toronto";

/** First day the greeting shows (local time, inclusive). */
export const HOLIDAY_WINDOW_START = { month: 12, day: 1 } as const;

/** Last day the greeting shows (local time, inclusive). */
export const HOLIDAY_WINDOW_END = { month: 1, day: 2 } as const;

/** The one local day the copy says "Merry Christmas". */
export const CHRISTMAS_DAY = { month: 12, day: 25 } as const;

/** From this local day to the end of the window, the copy says "Happy New Year". */
export const NEW_YEAR_START = { month: 1, day: 1 } as const;

export type HolidayGreeting = {
  /** Section heading on the home page card. */
  headline: string;
  /** Two or three sentences for the card body. */
  message: string;
  /** Who it is from. */
  signoff: string;
  /** One short line for a slim top bar. *Asterisks* mark the accent phrase (see splitAccents). */
  bannerLine: string;
  /** Three to five words for a small pill or footer note. */
  chip: string;
};

export type HolidayVariant = "holidays" | "christmas" | "new-year";

type MonthDay = { month: number; day: number };

const HOLIDAYS_COPY: HolidayGreeting = {
  headline: "Happy Holidays from all of us at Prestige View Services",
  message:
    "To our neighbours across Petawawa, Pembroke and the Ottawa Valley, thank you for trusting our crew with your homes this year. We hope your holidays are warm, safe and spent with the people who matter most. Our snow routes keep running right through the holidays, so your driveway is one thing you do not have to think about.",
  signoff: "The whole crew at Prestige View Services",
  bannerLine: "*Happy Holidays* from the PVS crew",
  chip: "Happy Holidays from our crew",
};

const CHRISTMAS_COPY: HolidayGreeting = {
  headline: "Merry Christmas from all of us at Prestige View Services",
  message:
    "To our neighbours across Petawawa, Pembroke and the Ottawa Valley, Merry Christmas. Thank you for trusting our crew with your homes this year. We hope today is warm, safe and spent with the people who matter most. Our crew is on call today, so if the snow comes, your driveway is still one thing you do not have to think about.",
  signoff: "The whole crew at Prestige View Services",
  bannerLine: "*Merry Christmas* from the PVS crew",
  chip: "Merry Christmas from our crew",
};

const NEW_YEAR_COPY: HolidayGreeting = {
  headline: "Happy New Year from all of us at Prestige View Services",
  message:
    "To our neighbours across Petawawa, Pembroke and the Ottawa Valley, thank you for trusting our crew with your homes this past year. We wish you a safe, warm and happy start to the new one. Our snow routes are running as usual, so your driveway is still one thing you do not have to think about.",
  signoff: "The whole crew at Prestige View Services",
  bannerLine: "*Happy New Year* from the PVS crew",
  chip: "Happy New Year, neighbours",
};

let formatter: Intl.DateTimeFormat | null | undefined;

/** Built once, on first use. Null if the runtime cannot do the time zone. */
function localFormatter(): Intl.DateTimeFormat | null {
  if (formatter === undefined) {
    try {
      formatter = new Intl.DateTimeFormat("en-US", {
        timeZone: HOLIDAY_TIME_ZONE,
        month: "numeric",
        day: "numeric",
      });
    } catch {
      formatter = null;
    }
  }
  return formatter;
}

/**
 * The month (1-12) and day of the month in Toronto at the given instant.
 * Null when the date is invalid or the time zone is unavailable, so callers
 * fail closed: no greeting, never a crash.
 */
function localMonthDay(now: Date): MonthDay | null {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) return null;
  const fmt = localFormatter();
  if (!fmt) return null;

  let month = NaN;
  let day = NaN;
  for (const part of fmt.formatToParts(now)) {
    if (part.type === "month") month = Number.parseInt(part.value, 10);
    else if (part.type === "day") day = Number.parseInt(part.value, 10);
  }
  if (!Number.isInteger(month) || !Number.isInteger(day)) return null;
  return { month, day };
}

/** True when a is the same day as b or later in the calendar year. */
function onOrAfter(a: MonthDay, b: MonthDay): boolean {
  return a.month > b.month || (a.month === b.month && a.day >= b.day);
}

/** True when a is the same day as b or earlier in the calendar year. */
function onOrBefore(a: MonthDay, b: MonthDay): boolean {
  return a.month < b.month || (a.month === b.month && a.day <= b.day);
}

/** Is the local day inside [start, end]? Handles a window that wraps past December 31. */
function inWindow(today: MonthDay, start: MonthDay, end: MonthDay): boolean {
  const wraps = !onOrBefore(start, end);
  return wraps
    ? onOrAfter(today, start) || onOrBefore(today, end)
    : onOrAfter(today, start) && onOrBefore(today, end);
}

/**
 * Which greeting applies at this instant: "holidays" from December 1 through
 * December 31, except "christmas" on December 25; "new-year" on January 1
 * and 2; null the rest of the year.
 */
export function holidayVariant(now: Date = new Date()): HolidayVariant | null {
  const today = localMonthDay(now);
  if (!today) return null;
  if (!inWindow(today, HOLIDAY_WINDOW_START, HOLIDAY_WINDOW_END)) return null;
  if (inWindow(today, NEW_YEAR_START, HOLIDAY_WINDOW_END)) return "new-year";
  if (inWindow(today, CHRISTMAS_DAY, CHRISTMAS_DAY)) return "christmas";
  return "holidays";
}

/** True from December 1 through January 2, Toronto time. */
export function isHolidaySeason(now: Date = new Date()): boolean {
  return holidayVariant(now) !== null;
}

/** The greeting copy for this instant, or null outside the holiday window. */
export function holidayGreeting(now: Date = new Date()): HolidayGreeting | null {
  const variant = holidayVariant(now);
  if (variant === null) return null;
  if (variant === "new-year") return NEW_YEAR_COPY;
  if (variant === "christmas") return CHRISTMAS_COPY;
  return HOLIDAYS_COPY;
}
