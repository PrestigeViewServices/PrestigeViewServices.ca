import type { PrismaClient } from "@prisma/client";
import { dispatchBridgeConfig } from "../dispatch-bridge";
import { isDispatchId } from "./dispatch-tasks-shared";
import { cachedDispatchPeople, listDispatchPeople } from "./dispatch-tasks";
import { toAssignees, type Assignee } from "./people-shared";

/**
 * The people a job or a visit can be given to. Server-only.
 *
 * They are the active people on Crew Team (Management, Crew Team), the same
 * list the crews are built from. Only the id and the name are read: no phone
 * number, no PIN, no rank.
 *
 * Once the PVS Dispatch bridge is set up (production only), the picker offers
 * Dispatch's active people instead, so a job can land on their To-do list.
 */

type Db = PrismaClient;

export type PersonChoice = { id: string; name: string; crew: string | null; title: string | null; src?: "dispatch" };

export type PeopleSource = "dispatch" | "team";
export type PickerPeople = { people: PersonChoice[]; source: PeopleSource; problem: string | null };

/** Who the job and visit pickers offer: Dispatch's people when the bridge is set up, else Crew Team. */
export async function pickerPeople(db: Db): Promise<PickerPeople> {
  if (!dispatchBridgeConfig()) return { people: await peopleChoices(db), source: "team", problem: null };
  const list = await listDispatchPeople(db).catch(() => ({ people: [], error: "PVS Dispatch could not be reached." }));
  return {
    people: list.people.map((p) => ({ id: p.id, name: p.name, crew: p.crew, title: p.role, src: "dispatch" as const })),
    source: "dispatch",
    problem: list.error,
  };
}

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
 *
 * A Dispatch id is checked against the last list Dispatch gave (the picker
 * just loaded it), and kept with `src: "dispatch"`.
 */
export async function resolvePeople(db: Db, ids: string[], keep: unknown = null): Promise<Assignee[]> {
  const unique = [...new Set(ids)];
  if (!unique.length) return [];
  const dispatch = dispatchBridgeConfig() && unique.some(isDispatchId) ? new Map((await cachedDispatchPeople(db)).map((p) => [p.id, p])) : new Map<string, { name: string }>();
  const rows = await db.crewMember.findMany({ where: { id: { in: unique } }, select: { id: true, name: true, active: true } });
  const known = new Map(rows.map((r) => [r.id, r]));
  const already = new Map(toAssignees(keep).map((a) => [a.id, a]));
  const out: Assignee[] = [];
  for (const id of unique) {
    const fromDispatch = dispatch.get(id.toLowerCase());
    if (fromDispatch) {
      out.push({ id: id.toLowerCase(), name: fromDispatch.name.trim().slice(0, 80), src: "dispatch" });
      continue;
    }
    const hit = known.get(id);
    if (hit && (hit.active || already.has(id))) out.push({ id, name: hit.name.trim().slice(0, 80) });
    else if (already.has(id)) out.push(already.get(id)!);
    else throw new Error(isDispatchId(id) ? "One of those people is no longer active in PVS Dispatch. Reload the page and pick again." : "One of those people is no longer on Crew Team. Reload the page and pick again.");
  }
  return out;
}
