"use client";

import Link from "next/link";
import { Check } from "lucide-react";
import type { PersonChoice } from "@/lib/crm/people";
import { MAX_PEOPLE } from "@/lib/crm/people-shared";
import { chip, chipOn, hint, label } from "./styles";

export type { PersonChoice };

/**
 * Pick the people a job or a visit goes to, one by one, with or instead of a
 * crew. The list is Crew Team (names only). Someone already on the job who is
 * no longer active on the team still shows, so they can be taken off.
 */
export function PeoplePicker({
  people,
  value,
  onChange,
  already = [],
  idPrefix,
}: {
  people: PersonChoice[];
  value: string[];
  onChange: (ids: string[]) => void;
  /** People stored on the record, in case one is no longer on the team list. */
  already?: { id: string; name: string }[];
  idPrefix: "job" | "visit";
}) {
  const known = new Set(people.map((p) => p.id));
  const gone = already.filter((a) => !known.has(a.id) && value.includes(a.id));
  const full = value.length >= MAX_PEOPLE;
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : full ? value : [...value, id]);
  const all = [...people.map((p) => ({ ...p, left: false })), ...gone.map((g) => ({ id: g.id, name: g.name, crew: null, title: null, left: true }))];
  const thing = idPrefix === "visit" ? "visit" : "job";

  return (
    <div>
      <p className={label} id={`${idPrefix}-people-label`}>People on this {thing} (instead of, or with, a crew)</p>
      {all.length === 0 ? (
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
                {p.left && <span className="text-[11px] font-normal text-amber-200">no longer on the team</span>}
              </button>
            );
          })}
        </div>
      )}
      {all.length > 0 && (
        <p className={hint}>
          {value.length === 0
            ? `Nobody picked: the ${thing} goes to the crew chosen above. Tap a name to give it to that person.`
            : `${value.length} picked${full ? ` (${MAX_PEOPLE} is the most)` : ""}. Their names show on the ${thing} and on the schedule once you save. The crew app still follows the crew: choose a crew as well if the stop should be on a game plan.`}
        </p>
      )}
    </div>
  );
}
