import type { PrismaClient } from "@prisma/client";
import { toAssignees, type Assignee } from "./people-shared";

/**
 * The people a job or a visit can be given to. Server-only.
 *
 * They are the active people on Crew Team (Management, Crew Team), the same
 * list the crews are built from. Only the id and the name are read: no phone
 * number, no PIN, no rank.
 */

type Db = PrismaClient;

export type PersonChoice = { id: string; name: string; crew: string | null; title: string | null };

/** Everyone active on Crew Team, by name. */
export async function peopleChoices(db: Db): Promise<PersonChoice[]> {
  const rows = await db.crewMember.findMany({
    where: { active: true },
    orderBy: [{ name: "asc" }, { createdAt: "asc" }],
    select: { id: true, name: true, title: true, crew: { select: { name: true } } },
  });
  return rows.map((r) => ({ id: r.id, name: r.name, title: r.title, crew: r.crew.name }));
}

/**
 * Turn the ids picked on a form into people on file.
 *
 * An id that is not on Crew Team is refused. Someone already on this job who
 * has since been made inactive, or removed, stays on it until staff take
 * them off (`keep` is what the record holds now); they cannot be newly added.
 */
export async function resolvePeople(db: Db, ids: string[], keep: unknown = null): Promise<Assignee[]> {
  const unique = [...new Set(ids)];
  if (!unique.length) return [];
  const rows = await db.crewMember.findMany({ where: { id: { in: unique } }, select: { id: true, name: true, active: true } });
  const known = new Map(rows.map((r) => [r.id, r]));
  const already = new Map(toAssignees(keep).map((a) => [a.id, a]));
  const out: Assignee[] = [];
  for (const id of unique) {
    const hit = known.get(id);
    if (hit && (hit.active || already.has(id))) out.push({ id, name: hit.name.trim().slice(0, 80) });
    else if (already.has(id)) out.push(already.get(id)!);
    else throw new Error("One of those people is no longer on Crew Team. Reload the page and pick again.");
  }
  return out;
}
