/**
 * Local wall-clock helpers for the rules engine. Pure: the only clock is the
 * time you pass in. Daylight saving is handled by asking Intl for the zone's
 * real offset at each instant.
 */

export const HOUR = 3_600_000;
export const MINUTE = 60_000;

export type LocalParts = { year: number; month: number; day: number; hour: number; minute: number; weekday: number };

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function partsFormat(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", weekday: "short",
    });
    fmtCache.set(tz, f);
  }
  return f;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The local date and time of an instant in a zone. */
export function localParts(t: number, tz: string): LocalParts {
  const out: Record<string, string> = {};
  for (const p of partsFormat(tz).formatToParts(new Date(t))) out[p.type] = p.value;
  return {
    year: Number(out.year), month: Number(out.month), day: Number(out.day),
    hour: Number(out.hour), minute: Number(out.minute), weekday: WEEKDAYS.indexOf(out.weekday),
  };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "2027-01-12" in the zone. */
export function localYmd(t: number, tz: string): string {
  const p = localParts(t, tz);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** Minutes after local midnight. */
export function localMinutes(t: number, tz: string): number {
  const p = localParts(t, tz);
  return p.hour * 60 + p.minute;
}

/** "07:00" to minutes after midnight. Bad input gives 0. */
export function hhmm(s: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) return 0;
  return Math.min(23, Number(m[1])) * 60 + Math.min(59, Number(m[2]));
}

/** The calendar day after (or before) a "YYYY-MM-DD" day. */
export function addDays(ymd: string, n: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

/**
 * The instant of a local wall-clock time on a local day, e.g.
 * atLocal("2027-01-13", "07:00", "America/Toronto"). On the spring-forward
 * night a time that does not exist lands within an hour of it.
 */
export function atLocal(ymd: string, clock: string, tz: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  const mins = hhmm(clock);
  const guess = Date.UTC(y, m - 1, d, Math.floor(mins / 60), mins % 60);
  // Correct the guess by the zone's offset, twice, so a change of offset near the target settles.
  let t = guess;
  for (let i = 0; i < 2; i++) {
    const p = localParts(t, tz);
    const seen = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    t += guess - seen;
  }
  return t;
}

/** The next time the local clock reads `clock`, at or after `t`. */
export function nextLocal(t: number, clock: string, tz: string): number {
  const today = localYmd(t, tz);
  const a = atLocal(today, clock, tz);
  return a >= t ? a : atLocal(addDays(today, 1), clock, tz);
}

/** The last time the local clock read `clock`, at or before `t`. */
export function prevLocal(t: number, clock: string, tz: string): number {
  const today = localYmd(t, tz);
  const a = atLocal(today, clock, tz);
  return a <= t ? a : atLocal(addDays(today, -1), clock, tz);
}

/** True when the local time of `t` is inside [start, end). The window may wrap past midnight ("23:00" to "07:00"). */
export function inLocalWindow(t: number, start: string, end: string, tz: string): boolean {
  const now = localMinutes(t, tz);
  const s = hhmm(start);
  const e = hhmm(end);
  if (s === e) return false;
  return s < e ? now >= s && now < e : now >= s || now < e;
}

/** "3:30 a.m." in the zone. */
export function fmtTime(t: number, tz: string): string {
  const p = localParts(t, tz);
  const h12 = p.hour % 12 === 0 ? 12 : p.hour % 12;
  return `${h12}:${pad(p.minute)} ${p.hour < 12 ? "a.m." : "p.m."}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Tue Jan 12" in the zone. */
export function fmtDay(t: number, tz: string): string {
  const p = localParts(t, tz);
  return `${WEEKDAYS[p.weekday]} ${MONTHS[p.month - 1]} ${p.day}`;
}

/** "Tue Jan 12, 3:30 a.m." in the zone. */
export function fmtDayTime(t: number, tz: string): string {
  return `${fmtDay(t, tz)}, ${fmtTime(t, tz)}`;
}

/** "2 h 15 min", "45 min". */
export function fmtDuration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r} min`;
  return r === 0 ? `${h} h` : `${h} h ${r} min`;
}

/** Round an instant down, or up, to a step of minutes. */
export function floorTo(t: number, stepMin: number): number {
  const s = stepMin * MINUTE;
  return Math.floor(t / s) * s;
}
export function ceilTo(t: number, stepMin: number): number {
  const s = stepMin * MINUTE;
  return Math.ceil(t / s) * s;
}
