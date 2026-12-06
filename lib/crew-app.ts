import { cookies } from "next/headers";
import type { Prisma } from "@prisma/client";
import { getDb } from "./db";
import { hashPassword } from "./customer-auth";
import {
  createDeviceToken,
  createSessionToken,
  DEVICE_MS,
  memberForSession,
  pinTaken,
  SESSION_MS,
  verifyDeviceToken,
  verifySessionToken,
  type DeviceClaim,
} from "./gameplan/crew-auth";
import { awardOnce, COUNTED } from "./gameplan/points";

/**
 * Crew app (/crew) — shared helpers.
 *
 * Sign-in is a personal PIN (set by the office under Admin > Game Plan >
 * Team). No accounts, no emails. The rules live in lib/gameplan/crew-auth.ts:
 * a session lasts one shift, a phone set up for one person only asks for
 * that person's PIN, and resetting a PIN signs that person out everywhere.
 *
 * Two cookies, both httpOnly:
 *   pvs_crew      the session. Signed, 14 hours.
 *   pvs_crew_dev  whose phone this is. Signed, one year. It signs nobody in;
 *                 it only decides whose PIN the sign-in screen checks.
 *
 * Dates are YYYY-MM-DD strings in the business timezone (America/Toronto),
 * so "today" on a phone in Petawawa and "today" on a Vercel server in
 * Virginia agree.
 */

export const CREW_COOKIE = "pvs_crew";
export const CREW_DEVICE_COOKIE = "pvs_crew_dev";
export const CREW_SESSION_MAX_AGE_SECONDS = SESSION_MS / 1000;
export const BUSINESS_TZ = "America/Toronto";

/**
 * The signing key. It is the dashboard's session secret with a suffix, so a
 * crew cookie can never pass as a dashboard one. There is deliberately no
 * fallback to the dashboard password: without ADMIN_SESSION_SECRET, crew
 * sign-in is simply off.
 */
function secret(): string {
  const s = (process.env.ADMIN_SESSION_SECRET ?? "").trim();
  return s ? `${s}.crew` : "";
}

export function isCrewAuthConfigured(): boolean {
  return secret().length > 0;
}

export type CrewSession = { crewId: string; memberId: string; exp: number };

/** The signed-in crew member, verified against the database, or null. */
export async function getCrewSession(): Promise<
  | (CrewSession & {
      crewName: string;
      memberName: string;
      rank: CrewRank;
      lastSeenAt: Date | null;
    })
  | null
> {
  const store = await cookies();
  const token = store.get(CREW_COOKIE)?.value;
  if (!token) return null;
  const claim = verifySessionToken(secret(), token);
  if (!claim) return null;
  const db = getDb();
  if (!db) return null;
  // The crew comes from the database, not the cookie, so a member moved to
  // another crew keeps their session and sees the new crew's plan.
  const m = await memberForSession(db, claim);
  if (!m) return null;
  return { crewId: m.crewId, memberId: m.memberId, exp: m.exp, crewName: m.crewName, memberName: m.memberName, rank: m.rank as CrewRank, lastSeenAt: m.lastSeenAt };
}

const cookieBase = () => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
});

export async function setCrewCookie(memberId: string, sessionVersion: number) {
  const store = await cookies();
  store.set(CREW_COOKIE, createSessionToken(secret(), memberId, sessionVersion), { ...cookieBase(), maxAge: CREW_SESSION_MAX_AGE_SECONDS });
}

export async function clearCrewCookie() {
  const store = await cookies();
  store.set(CREW_COOKIE, "", { path: "/", maxAge: 0 });
}

/** Whose phone this is, from the device cookie, or null. */
export async function getCrewDevice(): Promise<DeviceClaim | null> {
  const store = await cookies();
  const token = store.get(CREW_DEVICE_COOKIE)?.value;
  return token ? verifyDeviceToken(secret(), token) : null;
}

export async function setCrewDeviceCookie(memberId: string, deviceVersion: number) {
  const store = await cookies();
  store.set(CREW_DEVICE_COOKIE, createDeviceToken(secret(), memberId, deviceVersion), { ...cookieBase(), maxAge: DEVICE_MS / 1000 });
}

export async function clearCrewDeviceCookie() {
  const store = await cookies();
  store.set(CREW_DEVICE_COOKIE, "", { path: "/", maxAge: 0 });
}

// ---- Ranks -------------------------------------------------------------------

export const RANKS = ["FIELD_SUPERVISOR", "CREW_LEAD", "SENIOR_TECH", "TECHNICIAN", "TRAINEE"] as const;
export type CrewRank = (typeof RANKS)[number];
export const RANK_LABEL: Record<CrewRank, string> = {
  FIELD_SUPERVISOR: "Field Supervisor",
  CREW_LEAD: "Crew Lead",
  SENIOR_TECH: "Senior Technician",
  TECHNICIAN: "Technician",
  TRAINEE: "Trainee",
};
export const RANK_SHORT: Record<CrewRank, string> = {
  FIELD_SUPERVISOR: "Supervisor",
  CREW_LEAD: "Lead",
  SENIOR_TECH: "Sr. Tech",
  TECHNICIAN: "Tech",
  TRAINEE: "Trainee",
};
/** Lower = more senior. */
export function rankOrder(r: CrewRank): number {
  return RANKS.indexOf(r);
}
export function isLeadOrAbove(r: CrewRank): boolean {
  return rankOrder(r) <= rankOrder("CREW_LEAD");
}
export type PhoneVisibility = "ALL" | "LEADS" | "NONE";
export function canSeePhone(vis: PhoneVisibility, rank: CrewRank): boolean {
  if (vis === "ALL") return true;
  if (vis === "LEADS") return isLeadOrAbove(rank);
  return false;
}

// ---- PINs ------------------------------------------------------------------

export { PIN_RE } from "./gameplan/crew-auth";

export async function hashPin(pin: string): Promise<string> {
  return hashPassword(pin);
}

/** True if another active member already uses this PIN. */
export async function pinInUse(pin: string, exceptMemberId?: string) {
  const db = getDb();
  if (!db) return false;
  return pinTaken(db, pin, exceptMemberId);
}

/** Stamps lastSeenAt at most every 10 minutes so polling doesn't hammer writes. */
export async function touchMember(memberId: string, lastSeenAt: Date | null) {
  const db = getDb();
  if (!db) return;
  if (lastSeenAt && Date.now() - lastSeenAt.getTime() < 10 * 60 * 1000) return;
  await db.crewMember.update({ where: { id: memberId }, data: { lastSeenAt: new Date() } }).catch(() => null);
}

// ---- Dates (business timezone) --------------------------------------------

const ymdFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: BUSINESS_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const hourFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: BUSINESS_TZ,
  hour: "numeric",
  hour12: false,
});

/** YYYY-MM-DD for `d` in the business timezone. */
export function ymd(d: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD already.
  return ymdFmt.format(d);
}

export function businessHour(d: Date = new Date()): number {
  return Number(hourFmt.format(d).replace(/\D/g, "")) % 24;
}

export function addDays(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}

/** Monday of the week containing dateStr. */
export function weekStart(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = (dt.getUTCDay() + 6) % 7;
  return addDays(dateStr, -dow);
}

export function prettyDate(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-CA", {
    weekday: "long",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

// ---- Settings ----------------------------------------------------------------

export async function getCrewSetting(key: string, fallback: string) {
  const db = getDb();
  if (!db) return fallback;
  const row = await db.crewSetting.findUnique({ where: { key } });
  return row?.value ?? fallback;
}

export async function setCrewSetting(key: string, value: string) {
  const db = getDb();
  if (!db) return;
  await db.crewSetting.upsert({
    where: { key },
    create: { key, value },
    update: { value },
  });
}

export async function seasonStart(): Promise<string> {
  const y = ymd().slice(0, 4);
  return getCrewSetting("seasonStart", `${y}-01-01`);
}

// ---- Daily plan defaults -----------------------------------------------------

export type CheckItem = { label: string; done: boolean; byId?: string | null };

export const PLAN_DEFAULTS = {
  gear: ["Mowers + trimmers", "Blower", "Fuel + 2-stroke mix", "Trip ticket signed out"],
  quality: [
    "Before/after photos uploaded",
    "Walkway + driveway blown clean",
    "Gate closed, tools counted",
    "Door hanger left (if customer not home)",
  ],
  endOfDay: ["Truck fueled + cleaned", "Trip ticket signed in", "Issues reported in the app"],
  mission: "Every stop done right, zero callbacks, truck back by 5.",
  contact: "",
  tomorrowDrop: "8 PM",
};

export type PlanDefaults = typeof PLAN_DEFAULTS;

const lines = (v: string) => v.split("\n").map((l) => l.trim()).filter(Boolean);

/** Company-wide defaults for new plans, editable under Team. */
export async function planDefaults(): Promise<PlanDefaults> {
  const db = getDb();
  if (!db) return PLAN_DEFAULTS;
  const rows = await db.crewSetting.findMany({ where: { key: { in: ["gearDefault", "qualityStandard", "endOfDayDefault", "missionDefault", "contactDefault", "tomorrowDrop"] } } });
  const get = (k: string) => rows.find((r) => r.key === k)?.value;
  return {
    gear: get("gearDefault") !== undefined ? lines(get("gearDefault")!) : PLAN_DEFAULTS.gear,
    quality: get("qualityStandard") !== undefined ? lines(get("qualityStandard")!) : PLAN_DEFAULTS.quality,
    endOfDay: get("endOfDayDefault") !== undefined ? lines(get("endOfDayDefault")!) : PLAN_DEFAULTS.endOfDay,
    mission: get("missionDefault") ?? PLAN_DEFAULTS.mission,
    contact: get("contactDefault") ?? PLAN_DEFAULTS.contact,
    tomorrowDrop: get("tomorrowDrop") ?? PLAN_DEFAULTS.tomorrowDrop,
  };
}

export function toCheckItems(v: unknown): CheckItem[] {
  if (!Array.isArray(v)) return [];
  const out: CheckItem[] = [];
  for (const x of v) {
    if (x && typeof x === "object" && typeof (x as CheckItem).label === "string") {
      out.push({ label: (x as CheckItem).label, done: !!(x as CheckItem).done, byId: (x as CheckItem).byId ?? null });
    }
  }
  return out;
}

// ---- Points ------------------------------------------------------------------

export type Standing = {
  memberId: string;
  name: string;
  rank: CrewRank;
  crewId: string;
  crewName: string;
  week: number;
  season: number;
};

/** Season + week totals for every active member, best season first. */
export async function standings(): Promise<Standing[]> {
  const db = getDb();
  if (!db) return [];
  const today = ymd();
  const [season, week] = [await seasonStart(), weekStart(today)];
  const [members, entries] = await Promise.all([
    db.crewMember.findMany({
      where: { active: true, crew: { active: true } },
      include: { crew: { select: { name: true } } },
    }),
    db.pointEntry.findMany({
      where: { date: { gte: season < week ? season : week }, ...COUNTED },
      select: { memberId: true, points: true, date: true },
    }),
  ]);
  const map = new Map<string, Standing>();
  for (const m of members) {
    map.set(m.id, {
      memberId: m.id,
      name: m.name,
      rank: m.rank as CrewRank,
      crewId: m.crewId,
      crewName: m.crew.name,
      week: 0,
      season: 0,
    });
  }
  for (const e of entries) {
    const s = map.get(e.memberId);
    if (!s) continue;
    if (e.date >= season) s.season += e.points;
    if (e.date >= week) s.week += e.points;
  }
  return [...map.values()].sort(
    (a, b) => b.season - a.season || b.week - a.week || a.name.localeCompare(b.name)
  );
}

/**
 * Pays an automatic rule (by autoKey) once per `key`, if the rule exists and
 * is on. A second call with the same key pays nothing.
 */
export async function awardAuto(
  autoKey: string,
  memberId: string,
  opts: { key: string; stopId?: string; note?: string; date?: string }
): Promise<boolean> {
  const db = getDb();
  if (!db) return false;
  return awardOnce(db, { autoKey, key: opts.key, memberId, stopId: opts.stopId ?? null, note: opts.note ?? null, date: opts.date });
}

// ---- Plan shaping ------------------------------------------------------------

export const planInclude = {
  lead: { select: { id: true, name: true } },
  crew: {
    select: {
      id: true,
      name: true,
      truck: true,
      members: {
        where: { active: true },
        orderBy: [{ rank: "asc" }, { name: "asc" }],
        select: { id: true, name: true, rank: true },
      },
    },
  },
  stops: {
    orderBy: { sortOrder: "asc" },
    include: { doneBy: { select: { id: true, name: true } } },
  },
} satisfies Prisma.GamePlanInclude;

/** The plan a crew sees: today's, plus tomorrow's after 5pm. */
export async function crewVisiblePlans(crewId: string) {
  const db = getDb();
  if (!db) return { today: null, tomorrow: null, date: ymd() };
  const today = ymd();
  const showTomorrow = businessHour() >= 17;
  const dates = showTomorrow ? [today, addDays(today, 1)] : [today];
  const plans = await db.gamePlan.findMany({
    where: { crewId, date: { in: dates }, published: true },
    include: planInclude,
  });
  return {
    date: today,
    today: plans.find((p) => p.date === today) ?? null,
    tomorrow: showTomorrow
      ? plans.find((p) => p.date === addDays(today, 1)) ?? null
      : null,
  };
}

// ---- Week view ---------------------------------------------------------------

export type WeekDay = {
  date: string;
  headline: string | null;
  truck: string | null;
  startTime: string | null;
  stopCount: number;
  doneCount: number;
  hasDetail: boolean;
};

/**
 * 14 days from this week's Monday for one crew: the headline you typed in
 * the Week grid, plus stop counts where a detailed plan exists. Drafts are
 * hidden. Headlines are always visible (that's the point of the week view);
 * the stop list itself still follows the today / tomorrow-after-5pm rule.
 */
export async function crewWeek(crewId: string): Promise<WeekDay[]> {
  const db = getDb();
  const today = ymd();
  const start = weekStart(today);
  const dates = Array.from({ length: 14 }, (_, i) => addDays(start, i));
  if (!db) return dates.map((date) => ({ date, headline: null, truck: null, startTime: null, stopCount: 0, doneCount: 0, hasDetail: false }));
  const plans = await db.gamePlan.findMany({
    where: { crewId, published: true, date: { in: dates } },
    select: {
      date: true, headline: true, truck: true, startTime: true,
      stops: { select: { status: true } },
    },
  });
  const byDate = new Map(plans.map((p) => [p.date, p]));
  return dates.map((date) => {
    const p = byDate.get(date);
    return {
      date,
      headline: p?.headline ?? null,
      truck: p?.truck ?? null,
      startTime: p?.startTime ?? null,
      stopCount: p?.stops.length ?? 0,
      doneCount: p?.stops.filter((s) => s.status !== "PENDING").length ?? 0,
      hasDetail: (p?.stops.length ?? 0) > 0,
    };
  });
}
