import type { PrismaClient } from "@prisma/client";
import { SERVICE_OPTIONS } from "./quote-shared";
import { addDays } from "./schedule-shared";
import { torontoDay } from "./quote-shared";

/**
 * Which services a client already has, worked out from their jobs, so the
 * client hub can mark "You have this" and the client page can flag what to
 * offer next.
 *
 * A client "has" a service when a job of theirs is active, or had a visit
 * completed in the last 18 months, and the job's service type or the words
 * in its title and lines point at that service.
 */

type JobLike = { division: string | null; title: string; lines: { name: string }[] };

/** One rule per service on the request form. A whole division counts on its own where it means one thing. */
const RULES: { service: (typeof SERVICE_OPTIONS)[number]; division?: string; words: RegExp }[] = [
  { service: "Lawn mowing", words: /\bmow|\blawn (care|cut|maintenance)|grass cut/i },
  { service: "Spring or fall cleanup", words: /clean[\s-]?up|leaf|leaves/i },
  { service: "Aeration, dethatching, overseeding", words: /aerat|dethatch|over[\s-]?seed/i },
  { service: "Window cleaning", words: /window/i },
  { service: "Gutter cleaning", words: /gutter|eaves/i },
  { service: "Pressure or house washing", words: /pressure|power[\s-]?wash|house[\s-]?wash|soft[\s-]?wash/i },
  { service: "Snow removal", division: "snow", words: /snow|plow|plough|shovel/i },
  { service: "Interlock or landscaping", division: "interlock", words: /interlock|landscap|paver|retaining wall/i },
  { service: "Holiday lights", division: "lights", words: /holiday light|christmas light|light (install|hanging)/i },
];

/** Pure: the services a set of jobs covers. */
export function servicesIn(jobs: JobLike[]): string[] {
  const have = new Set<string>();
  for (const j of jobs) {
    const text = [j.title, ...j.lines.map((l) => l.name)].join(" | ");
    for (const r of RULES) if ((r.division && j.division === r.division) || r.words.test(text)) have.add(r.service);
  }
  return RULES.map((r) => r.service).filter((s) => have.has(s));
}

/** Pure: what to offer next, in the order of the request form. */
export const servicesToOffer = (have: string[]): string[] => RULES.map((r) => r.service as string).filter((s) => !have.includes(s));

/**
 * Pure: the services shown by work copied from Jobber. Only titles come
 * across, so this reads the words. A job counts while it is not archived in
 * Jobber, or when it (or a visit) is dated in the last 18 months.
 */
export function servicesInJobberWork(work: { kind: string; title: string; status: string | null; date: string | null }[], today: string = torontoDay()): string[] {
  const since = addDays(today, -548);
  const live = work.filter((w) => (w.kind === "job" && !/archiv/i.test(w.status ?? "archived")) || ((w.kind === "job" || w.kind === "visit") && (w.date ?? "").slice(0, 10) >= since));
  return servicesIn(live.map((w) => ({ division: null, title: w.title, lines: [] })));
}

/** Pure: put two lists of services together, in the order of the request form. */
export const mergeServices = (...lists: string[][]): string[] => RULES.map((r) => r.service as string).filter((s) => lists.some((l) => l.includes(s)));

export const ALL_SERVICES: readonly string[] = RULES.map((r) => r.service);

export async function servicesClientHas(db: PrismaClient, customerId: string, today: string = torontoDay()): Promise<string[]> {
  const since = addDays(today, -548);
  const jobs = await db.crmJob.findMany({
    where: { customerId, OR: [{ status: "active" }, { visits: { some: { status: "completed", date: { gte: since } } } }] },
    select: { division: true, title: true, lines: { select: { name: true } } },
    take: 100,
  });
  return servicesIn(jobs);
}
