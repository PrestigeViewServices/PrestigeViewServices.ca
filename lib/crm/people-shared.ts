/**
 * People on a job or a visit: the PURE parts.
 *
 * A job can go to a crew, to people picked one by one, or to both. The people
 * come from Crew Team (the same list the crews are built from), and what is
 * kept on the job is the person's id and their name. Nothing else about them.
 *
 * Once the PVS Dispatch bridge is set up, the people come from Dispatch's own
 * list instead, and are kept with `src: "dispatch"`: only those are sent to
 * the Dispatch To-do list. Someone picked earlier from Crew Team stays on the
 * job, marked "not in Dispatch, pick again", and is never sent.
 */

export type Assignee = { id: string; name: string; src?: "dispatch" };

export const MAX_PEOPLE = 12;

/** The shape of an id from the team list. It is only ever looked up, never trusted on its own. */
const PERSON_ID = /^[A-Za-z0-9_-]{8,40}$/;
export const isPersonId = (v: unknown): v is string => typeof v === "string" && PERSON_ID.test(v);

/** People as stored on a job or visit, read back safely. Anything malformed or repeated is dropped. */
export function toAssignees(v: unknown): Assignee[] {
  if (!Array.isArray(v)) return [];
  const out: Assignee[] = [];
  const seen = new Set<string>();
  for (const raw of v) {
    if (!raw || typeof raw !== "object") continue;
    const { id, name, src } = raw as { id?: unknown; name?: unknown; src?: unknown };
    if (!isPersonId(id) || typeof name !== "string" || !name.trim() || seen.has(id)) continue;
    seen.add(id);
    out.push(src === "dispatch" ? { id, name: name.trim().slice(0, 80), src: "dispatch" } : { id, name: name.trim().slice(0, 80) });
  }
  return out.slice(0, MAX_PEOPLE);
}

export const assigneeNames = (v: unknown) => toAssignees(v).map((a) => a.name).join(", ");

/** True when two stored lists name the same people, in any order. */
export const sameAssignees = (a: unknown, b: unknown) => {
  const ids = (v: unknown) => toAssignees(v).map((p) => p.id).sort().join(",");
  return ids(a) === ids(b);
};

/**
 * Who a visit goes to, in a few words for a list or a card: the crew, the
 * people, or both. `none` is what to say when it has neither.
 */
export function whoLabel(crewName: string | null | undefined, assignees: unknown, none = "No crew"): string {
  const people = assigneeNames(assignees);
  return [crewName, people].filter(Boolean).join(" · ") || none;
}
