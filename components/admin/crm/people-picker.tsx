"use client";

import Link from "next/link";
import { Check } from "lucide-react";
import type { PeopleSource, PersonChoice } from "@/lib/crm/people";
import { MAX_PEOPLE } from "@/lib/crm/people-shared";
import { chip, chipOn, hint, label } from "./styles";

export type { PeopleSource, PersonChoice };

/**
 * Pick the people a job or a visit goes to, one by one, with or instead of a
 * crew. The list is Crew Team (names only), or PVS Dispatch's people once the
 * bridge is set up. Someone already on the job who is no longer on the list
 * still shows, so they can be taken off.
 */
export function PeoplePicker({
  people,
  value,
  onChange,
  already = [],
  idPrefix,
  source = "team",
  problem = null,
}: {
  people: PersonChoice[];
  value: string[];
  onChange: (ids: string[]) => void;
  /** People stored on the record, in case one is no longer on the team list. */
  already?: { id: string; name: string; src?: "dispatch" }[];
  idPrefix: "job" | "visit";
  /** Where the list came from: Crew Team, or PVS Dispatch. */
  source?: PeopleSource;
  /** Why the Dispatch list may be out of date. */
  problem?: string | null;
}) {
  const fromDispatch = source === "dispatch";
  const known = new Set(people.map((p) => p.id));
  const gone = already.filter((a) => !known.has(a.id) && value.includes(a.id));
  const full = value.length >= MAX_PEOPLE;
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : full ? value : [...value, id]);
  const goneLabel = (g: { src?: "dispatch" }) => (fromDispatch ? (g.src === "dispatch" ? "no longer in Dispatch" : "not in Dispatch, pick again") : "no longer on the team");
  const all = [...people.map((p) => ({ ...p, left: null as string | null })), ...gone.map((g) => ({ id: g.id, name: g.name, crew: null, title: null, left: goneLabel(g) }))];
  const thing = idPrefix === "visit" ? "visit" : "job";

  return (
    <div>
      <p className={label} id={`${idPrefix}-people-label`}>People on this {thing} (instead of, or with, a crew)</p>
      {fromDispatch && problem && (
        <p className="mb-1.5 text-[12.5px] text-amber-200">{people.length ? `Showing the last list from PVS Dispatch. ${problem}` : problem}</p>
      )}
      {all.length === 0 && fromDispatch ? (
        <p className="rounded-md border border-dashed border-white/10 p-3 text-[13px] text-slate-400">
          No active people came back from PVS Dispatch. Check the connection under CRM settings, PVS Dispatch.
        </p>
      ) : all.length === 0 ? (
        <p className="rounded-md border border-dashed border-white/10 p-3 text-[13px] text-slate-400">
          Nobody is on the team list yet. Add your people under{" "}
          <Link href="/admin/game-plan/team" className="text-primary hover:underline">Management, Crew Team</Link> and they can be picked here by name.
        </p>
      ) : (
        <div className="flex flex-wrap gap-1.5" role="group" aria-labelledby={`${idPrefix}-people-label`}>
          {all.map((p) => {
            const on = value.includes(p.id);
            return (
              <button key={p.id} type="button" aria-pressed={on} disabled={!on && full} onClick={() => toggle(p.id)} className={`${on ? chipOn : chip} h-10 disabled:opacity-40`} title={[p.title, p.crew].filter(Boolean).join(" · ") || undefined}>
                {on && <Check className="h-3.5 w-3.5" />}
                {p.name}
                {p.left && <span className="text-[11px] font-normal text-amber-200">{p.left}</span>}
              </button>
            );
          })}
        </div>
      )}
      {all.length > 0 && (
        <p className={hint}>
          {value.length === 0
            ? `Nobody picked: the ${thing} goes to the crew chosen above. Tap a name to give it to that person.`
            : fromDispatch
              ? `${value.length} picked${full ? ` (${MAX_PEOPLE} is the most)` : ""}. Once you save, the ${thing} goes on their To-do list in PVS Dispatch (when sending is switched on), and their names show here and on the schedule.`
              : `${value.length} picked${full ? ` (${MAX_PEOPLE} is the most)` : ""}. Their names show on the ${thing} and on the schedule once you save. The crew app still follows the crew: choose a crew as well if the stop should be on a game plan.`}
        </p>
      )}
    </div>
  );
}
