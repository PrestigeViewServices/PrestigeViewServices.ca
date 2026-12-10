"use client";

import { useState } from "react";
import { saveVisitAction } from "@/app/admin/crm/job-actions";
import { adminBtn } from "@/components/admin/page-header";
import { checklistFromText } from "@/lib/crm/schedule-shared";
import { ActionForm, SubmitButton } from "./action-form";
import { LinesEditor, rowsToLines, toLineRows, type LineChoice } from "./lines-editor";
import { PeoplePicker, type PeopleSource, type PersonChoice } from "./people-picker";
import { hint, input, label, textarea } from "./styles";

export type EditorVisit = {
  title: string;
  date: string | null;
  crewId: string | null;
  windowStart: string | null;
  windowEnd: string | null;
  durationMin: number | null;
  instructions: string | null;
  officeNote: string | null;
  checklist: string;
  /** People picked for this visit. Empty means it goes to the crew. */
  assignees: { id: string; name: string; src?: "dispatch" }[];
  lines: { name: string; description: string | null; qtyHundredths: number; unitPriceCents: number; unitCostCents: number; taxable: boolean }[];
};

/** One visit, edited on its own. After a save here, changes to the job no longer overwrite this visit. */
export function VisitEditor({ visitId, initial, crews, people, peopleSource = "team", peopleProblem = null, catalog, showCost, locked }: { visitId: string; initial: EditorVisit; crews: { id: string; name: string }[]; people: PersonChoice[]; peopleSource?: PeopleSource; peopleProblem?: string | null; catalog: LineChoice[]; showCost: boolean; locked: boolean }) {
  const [who, setWho] = useState(() => initial.assignees.map((a) => a.id));
  const [v, setV] = useState<Omit<EditorVisit, "lines">>(initial);
  const [rows, setRows] = useState(() => toLineRows(initial.lines));
  const up = (patch: Partial<Omit<EditorVisit, "lines">>) => setV((p) => ({ ...p, ...patch }));
  const payload = JSON.stringify({
    visit: { title: v.title, date: v.date ?? "", crewId: v.crewId ?? "", windowStart: v.windowStart ?? "", windowEnd: v.windowEnd ?? "", durationMin: v.durationMin, instructions: v.instructions ?? "", officeNote: v.officeNote ?? "", checklist: checklistFromText(v.checklist), assignees: who },
    lines: rowsToLines(rows),
  });
  return (
    <ActionForm action={saveVisitAction}>
      <input type="hidden" name="id" value={visitId} />
      <input type="hidden" name="payload" value={payload} />
      <fieldset disabled={locked} className="space-y-4 disabled:opacity-70">
        <div>
          <label className={label} htmlFor="visit-title">What the crew sees as the service</label>
          <input id="visit-title" className={input} value={v.title} onChange={(e) => up({ title: e.target.value })} maxLength={140} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label className={label} htmlFor="visit-date">Day</label>
            <input id="visit-date" type="date" className={input} value={v.date ?? ""} onChange={(e) => up({ date: e.target.value || null })} />
          </div>
          <div>
            <label className={label} htmlFor="visit-crew">Crew</label>
            <select id="visit-crew" className={input} value={v.crewId ?? ""} onChange={(e) => up({ crewId: e.target.value || null })}>
              <option value="">No crew yet</option>
              {crews.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label className={label} htmlFor="visit-ws">Arrive from</label>
            <input id="visit-ws" type="time" className={input} value={v.windowStart ?? ""} onChange={(e) => up({ windowStart: e.target.value || null })} />
          </div>
          <div>
            <label className={label} htmlFor="visit-we">Arrive by</label>
            <input id="visit-we" type="time" className={input} value={v.windowEnd ?? ""} onChange={(e) => up({ windowEnd: e.target.value || null })} />
          </div>
          <div>
            <label className={label} htmlFor="visit-dur">Minutes on site</label>
            <input id="visit-dur" className={input} inputMode="numeric" value={v.durationMin ?? ""} onChange={(e) => up({ durationMin: e.target.value ? Number(e.target.value.replace(/\D/g, "")) || 0 : null })} />
          </div>
        </div>
        <PeoplePicker idPrefix="visit" people={people} value={who} onChange={setWho} already={initial.assignees} source={peopleSource} problem={peopleProblem} />
        <div>
          <p className="mb-2 text-[13px] font-semibold text-white">Work and price for this visit</p>
          <LinesEditor rows={rows} onChange={setRows} catalog={catalog} showCost={showCost} flagUnpriced />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor="visit-check">Crew checklist (one item per line)</label>
            <textarea id="visit-check" className={textarea} rows={4} value={v.checklist} onChange={(e) => up({ checklist: e.target.value })} />
          </div>
          <div>
            <label className={label} htmlFor="visit-instr">Instructions for the crew</label>
            <textarea id="visit-instr" className={textarea} rows={4} value={v.instructions ?? ""} onChange={(e) => up({ instructions: e.target.value })} />
          </div>
          <div className="sm:col-span-2">
            <label className={label} htmlFor="visit-note">Office note (crews never see this)</label>
            <textarea id="visit-note" className={textarea} rows={2} value={v.officeNote ?? ""} onChange={(e) => up({ officeNote: e.target.value })} />
          </div>
        </div>
        {locked ? (
          <p className={hint}>This visit is closed. Reopen it to change it.</p>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <SubmitButton className={adminBtn.primary}>Save visit</SubmitButton>
            <p className={hint}>Saving here makes this visit its own: later edits to the job leave it alone.</p>
          </div>
        )}
      </fieldset>
    </ActionForm>
  );
}
