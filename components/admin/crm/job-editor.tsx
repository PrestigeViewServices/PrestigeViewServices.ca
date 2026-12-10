"use client";

import { useState } from "react";
import { saveJobAction } from "@/app/admin/crm/job-actions";
import { adminBtn } from "@/components/admin/page-header";
import { oneLineAddress } from "@/lib/crm/format";
import type { PresetChoice } from "@/lib/crm/presets";
import { DIVISIONS, DIVISION_LABEL, REPEATS, REPEAT_LABEL, checklistFromText, recurrenceLabel } from "@/lib/crm/schedule-shared";
import { ActionForm, SubmitButton } from "./action-form";
import { LinesEditor, rowsToLines, toLineRows, type LineChoice } from "./lines-editor";
import { PeoplePicker, type PeopleSource, type PersonChoice } from "./people-picker";
import { hint, input, label, textarea } from "./styles";

export type EditorJob = {
  title: string;
  division: string;
  propertyId: string | null;
  kind: string;
  repeat: string | null;
  intervalDays: number | null;
  startDate: string | null;
  endDate: string | null;
  crewId: string | null;
  windowStart: string | null;
  windowEnd: string | null;
  durationMin: number | null;
  checklist: string;
  instructions: string | null;
  billing: string;
  notes: string | null;
  /** People picked for this job, by name. Empty means it goes to the crew. */
  assignees: { id: string; name: string; src?: "dispatch" }[];
  lines: { name: string; description: string | null; qtyHundredths: number; unitPriceCents: number; unitCostCents: number; taxable: boolean }[];
};

/**
 * Everything a job is: what, where, how often, which crew, and the price.
 * Saving a repeating job creates its visits about ten weeks ahead and keeps
 * topping them up. Visits somebody moved or edited by hand are left alone.
 */
export function JobEditor({
  jobId,
  initial,
  properties,
  crews,
  people,
  peopleSource = "team",
  peopleProblem = null,
  presets,
  catalog,
  showCost,
  locked,
}: {
  jobId: string;
  initial: EditorJob;
  properties: { id: string; streetAddress: string; street2: string | null; city: string }[];
  crews: { id: string; name: string }[];
  people: PersonChoice[];
  peopleSource?: PeopleSource;
  peopleProblem?: string | null;
  presets: PresetChoice[];
  catalog: LineChoice[];
  showCost: boolean;
  /** Closed and archived jobs are read-only until reopened. */
  locked: boolean;
}) {
  const [j, setJ] = useState<Omit<EditorJob, "lines">>(initial);
  const [rows, setRows] = useState(() => toLineRows(initial.lines));
  const [who, setWho] = useState(() => initial.assignees.map((a) => a.id));
  const [added, setAdded] = useState<string | null>(null);
  const up = (patch: Partial<Omit<EditorJob, "lines">>) => setJ((p) => ({ ...p, ...patch }));
  /** Add a preset to this job: its lines go on the end, and its checklist and instructions fill in what is missing. Nothing typed is replaced. */
  const addPreset = (id: string) => {
    const p = presets.find((x) => x.id === id);
    if (!p) return;
    setRows((r) => [...r, ...toLineRows(p.lines.map((l) => ({ name: l.name, description: l.description ?? null, qtyHundredths: l.qtyHundredths, unitPriceCents: l.unitPriceCents, unitCostCents: l.unitCostCents ?? 0, taxable: l.taxable })))]);
    setJ((cur) => {
      const have = checklistFromText(cur.checklist);
      const extra = p.checklist.filter((c) => !have.some((h) => h.toLowerCase() === c.toLowerCase()));
      const blankTitle = !cur.title.trim() || cur.title.trim() === "New job";
      return {
        ...cur,
        title: blankTitle ? p.name : cur.title,
        division: blankTitle ? p.division : cur.division,
        durationMin: cur.durationMin ?? p.durationMin,
        checklist: [...have, ...extra].slice(0, 30).join("\n"),
        instructions: cur.instructions?.trim() ? cur.instructions : (p.instructions ?? ""),
      };
    });
    const zero = p.lines.filter((l) => l.unitPriceCents === 0).length;
    setAdded(`Added ${p.lines.length} line${p.lines.length === 1 ? "" : "s"} from "${p.name}".${zero ? ` ${zero} ha${zero === 1 ? "s" : "ve"} no price yet: set it below.` : ""} Save the job to keep them.`);
  };
  const recurring = j.kind === "recurring";
  const payload = JSON.stringify({
    job: {
      title: j.title, division: j.division, propertyId: j.propertyId ?? "", kind: j.kind,
      repeat: recurring ? j.repeat : null,
      intervalDays: recurring && j.repeat === "custom" ? j.intervalDays : null,
      startDate: j.startDate ?? "", endDate: recurring ? (j.endDate ?? "") : "",
      crewId: j.crewId ?? "", windowStart: j.windowStart ?? "", windowEnd: j.windowEnd ?? "",
      durationMin: j.durationMin, checklist: checklistFromText(j.checklist), instructions: j.instructions ?? "", billing: j.billing, notes: j.notes ?? "",
      assignees: who,
    },
    lines: rowsToLines(rows),
  });
  const preview = recurring && j.repeat && j.startDate ? recurrenceLabel({ kind: "recurring", repeat: j.repeat, intervalDays: j.intervalDays, startDate: j.startDate, endDate: j.endDate || null }) : null;

  return (
    <ActionForm action={saveJobAction}>
      <input type="hidden" name="id" value={jobId} />
      <input type="hidden" name="payload" value={payload} />
      <fieldset disabled={locked} className="space-y-5 disabled:opacity-70">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className={label} htmlFor="job-title">Job title</label>
            <input id="job-title" className={input} value={j.title} onChange={(e) => up({ title: e.target.value })} maxLength={140} />
          </div>
          <div>
            <label className={label} htmlFor="job-division">Division</label>
            <select id="job-division" className={input} value={j.division} onChange={(e) => up({ division: e.target.value })}>
              {DIVISIONS.map((d) => <option key={d} value={d}>{DIVISION_LABEL[d]}</option>)}
            </select>
            <p className={hint}>Sets the colour on the schedule.</p>
          </div>
          <div>
            <label className={label} htmlFor="job-property">Property</label>
            <select id="job-property" className={input} value={j.propertyId ?? ""} onChange={(e) => up({ propertyId: e.target.value || null })}>
              <option value="">No property</option>
              {properties.map((p) => <option key={p.id} value={p.id}>{oneLineAddress(p)}</option>)}
            </select>
          </div>
        </div>

        <div className="rounded-lg border border-white/[0.07] p-3">
          <p className="text-[13px] font-semibold text-white">When</p>
          <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="One time or repeating">
            {[["one_off", "One time"], ["recurring", "Repeats"]].map(([k, text]) => (
              <label key={k} className={`inline-flex h-10 cursor-pointer items-center gap-2 rounded-md border px-3 text-[13.5px] ${j.kind === k ? "border-primary/60 bg-primary/15 text-white" : "border-white/[0.09] text-slate-300"}`}>
                <input type="radio" name="job-kind" className="accent-blue-500" checked={j.kind === k} onChange={() => up({ kind: k, repeat: k === "recurring" ? (j.repeat ?? "weekly") : j.repeat })} /> {text}
              </label>
            ))}
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {recurring && (
              <div>
                <label className={label} htmlFor="job-repeat">How often</label>
                <select id="job-repeat" className={input} value={j.repeat ?? "weekly"} onChange={(e) => up({ repeat: e.target.value })}>
                  {REPEATS.map((r) => <option key={r} value={r}>{REPEAT_LABEL[r]}</option>)}
                </select>
              </div>
            )}
            {recurring && j.repeat === "custom" && (
              <div>
                <label className={label} htmlFor="job-interval">Days apart</label>
                <input id="job-interval" className={input} inputMode="numeric" value={j.intervalDays ?? ""} onChange={(e) => up({ intervalDays: e.target.value ? Number(e.target.value.replace(/\D/g, "")) || null : null })} placeholder="10" />
              </div>
            )}
            <div>
              <label className={label} htmlFor="job-start">{recurring ? "First visit" : "Visit date"}</label>
              <input id="job-start" type="date" className={input} value={j.startDate ?? ""} onChange={(e) => up({ startDate: e.target.value || null })} />
              {!recurring && <p className={hint}>Leave empty to schedule it later.</p>}
            </div>
            {recurring && (
              <div>
                <label className={label} htmlFor="job-end">Season ends</label>
                <input id="job-end" type="date" className={input} value={j.endDate ?? ""} onChange={(e) => up({ endDate: e.target.value || null })} />
                <p className={hint}>Empty = keeps going.</p>
              </div>
            )}
          </div>
          {preview && <p className="mt-2 text-[12.5px] text-sky-200">{preview}</p>}
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className={label} htmlFor="job-crew">Crew</label>
              <select id="job-crew" className={input} value={j.crewId ?? ""} onChange={(e) => up({ crewId: e.target.value || null })}>
                <option value="">No crew yet</option>
                {crews.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className={label} htmlFor="job-ws">Arrive from</label>
              <input id="job-ws" type="time" className={input} value={j.windowStart ?? ""} onChange={(e) => up({ windowStart: e.target.value || null })} />
            </div>
            <div>
              <label className={label} htmlFor="job-we">Arrive by</label>
              <input id="job-we" type="time" className={input} value={j.windowEnd ?? ""} onChange={(e) => up({ windowEnd: e.target.value || null })} />
            </div>
            <div>
              <label className={label} htmlFor="job-dur">Minutes on site</label>
              <input id="job-dur" className={input} inputMode="numeric" value={j.durationMin ?? ""} onChange={(e) => up({ durationMin: e.target.value ? Number(e.target.value.replace(/\D/g, "")) || 0 : null })} placeholder="30" />
            </div>
          </div>
          <div className="mt-3">
            <PeoplePicker idPrefix="job" people={people} value={who} onChange={setWho} already={initial.assignees} source={peopleSource} problem={peopleProblem} />
          </div>
        </div>

        <div>
          <p className="mb-2 text-[13px] font-semibold text-white">Work and price{recurring ? " (each visit)" : ""}</p>
          {presets.length > 0 && (
            <div className="mb-3 sm:max-w-sm">
              <label className={label} htmlFor="job-preset">Add a preset</label>
              <select id="job-preset" className={input} value="" onChange={(e) => addPreset(e.target.value)}>
                <option value="">Choose a ready-made service…</option>
                {DIVISIONS.filter((d) => presets.some((p) => p.division === d)).map((d) => (
                  <optgroup key={d} label={DIVISION_LABEL[d]}>
                    {presets.filter((p) => p.division === d).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </optgroup>
                ))}
              </select>
              {added && <p role="status" className="mt-1 text-[12px] text-sky-200">{added}</p>}
            </div>
          )}
          <LinesEditor rows={rows} onChange={setRows} catalog={catalog} showCost={showCost} flagUnpriced />
          <div className="mt-3 sm:max-w-xs">
            <label className={label} htmlFor="job-billing">How it is billed</label>
            <select id="job-billing" className={input} value={j.billing} onChange={(e) => up({ billing: e.target.value })}>
              <option value="per_visit">Each visit is billed</option>
              <option value="fixed">One fixed price for the whole job</option>
            </select>
            <p className={hint}>Each visit: every finished visit is invoiced for its own lines. Fixed price: one invoice, or a payment schedule, set in Billing on this page.</p>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor="job-check">Crew checklist (one item per line)</label>
            <textarea id="job-check" className={textarea} rows={5} value={j.checklist} onChange={(e) => up({ checklist: e.target.value })} placeholder={"Gate closed\nBlow off driveway and walks"} />
            <p className={hint}>Crews tick these off on their phone.</p>
          </div>
          <div>
            <label className={label} htmlFor="job-instr">Instructions for the crew</label>
            <textarea id="job-instr" className={textarea} rows={5} value={j.instructions ?? ""} onChange={(e) => up({ instructions: e.target.value })} placeholder="Shown on the stop in the crew app" />
            <p className={hint}>Gate code, pets and access notes are added from the property on their own.</p>
          </div>
          <div className="sm:col-span-2">
            <label className={label} htmlFor="job-notes">Office notes (crews never see these)</label>
            <textarea id="job-notes" className={textarea} rows={2} value={j.notes ?? ""} onChange={(e) => up({ notes: e.target.value })} />
          </div>
        </div>

        {locked ? (
          <p className="text-[12px] text-slate-500">This job is closed. Reopen it to change it.</p>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <SubmitButton className={adminBtn.primary}>Save job</SubmitButton>
            <p className="text-[12px] text-slate-500">Crews never see prices.</p>
          </div>
        )}
      </fieldset>
    </ActionForm>
  );
}
