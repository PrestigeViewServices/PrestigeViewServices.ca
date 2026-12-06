import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../../lib/customer-auth";

/**
 * Shared set-up for the Game Plan database tests. They need a THROWAWAY
 * Postgres whose name ends in "_test":
 *
 *   TEST_DATABASE_URL=postgresql://.../pvs_test npm test
 *
 * Without the variable the tests are skipped. All names here are made up.
 */

const url = process.env.TEST_DATABASE_URL ?? "";
const dbName = url ? new URL(url).pathname.replace(/^\//, "") : "";
export const usable = !!url && dbName.endsWith("_test");
export const skip: false | string = usable ? false : url ? "TEST_DATABASE_URL must name a database ending in _test" : "TEST_DATABASE_URL not set";

export function openDb(): PrismaClient {
  process.env.DATABASE_URL = url;
  return new PrismaClient({ datasources: { db: { url } } });
}

export async function wipe(db: PrismaClient) {
  await db.$executeRawUnsafe(
    // "PointRule" is left alone: the migrations put the automatic rules in it
    // and other test files rely on them being there.
    'TRUNCATE "Crew", "CrewSetting", "RateLimitBucket", "ActivityLog", "CrewPhoto", "AdminNotification" RESTART IDENTITY CASCADE'
  );
}

export const TODAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

export function shiftDay(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export type World = Awaited<ReturnType<typeof seedWorld>>;

/** Two crews, a few people, today's published plan with three stops, and the auto photo rule. */
export async function seedWorld(db: PrismaClient) {
  await wipe(db);
  const alpha = await db.crew.create({ data: { name: "Alpha" } });
  const bravo = await db.crew.create({ data: { name: "Bravo" } });
  const mk = async (crewId: string, name: string, rank: "FIELD_SUPERVISOR" | "CREW_LEAD" | "SENIOR_TECH" | "TECHNICIAN" | "TRAINEE", pin: string | null) =>
    db.crewMember.create({ data: { crewId, name, rank, pinHash: pin ? await hashPassword(pin) : null, pinSetAt: pin ? new Date() : null } });
  const lead = await mk(alpha.id, "Lena Lead", "CREW_LEAD", "111111");
  const tech = await mk(alpha.id, "Tom Tech", "TECHNICIAN", "2222");
  const trainee = await mk(alpha.id, "Tia Trainee", "TRAINEE", "3333");
  const other = await mk(bravo.id, "Otto Other", "TECHNICIAN", "4444");
  const rule = await db.pointRule.upsert({
    where: { autoKey: "stop_photo" },
    create: { label: "After photo uploaded", points: 10, autoKey: "stop_photo" },
    update: { points: 10, active: true },
  });
  const plan = await db.gamePlan.create({
    data: {
      crewId: alpha.id,
      date: TODAY,
      published: true,
      gear: [{ label: "Mowers", done: false, byId: null }, { label: "Fuel", done: false, byId: null }],
      stops: { create: [0, 1, 2].map((i) => ({ sortOrder: i, address: `${10 + i} Test Street` })) },
    },
    include: { stops: { orderBy: { sortOrder: "asc" } } },
  });
  const bravoPlan = await db.gamePlan.create({
    data: { crewId: bravo.id, date: TODAY, published: true, stops: { create: [{ sortOrder: 0, address: "99 Other Road" }] } },
    include: { stops: true },
  });
  const who = (m: { id: string; name: string; crewId: string }) => ({ memberId: m.id, memberName: m.name, crewId: m.crewId });
  return { alpha, bravo, lead, tech, trainee, other, rule, plan, bravoPlan, who };
}
