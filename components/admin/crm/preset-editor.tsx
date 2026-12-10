"use client";

import { useState } from "react";
import { savePresetAction } from "@/app/admin/crm/preset-actions";
import { adminBtn } from "@/components/admin/page-header";
import { PRESET_NAME_MAX } from "@/lib/crm/preset-shared";
import { DIVISIONS, DIVISION_LABEL, REPEATS, REPEAT_LABEL, checklistFromText } from "@/lib/crm/schedule-shared";
import { ActionForm, SubmitButton } from "./action-form";
import { LinesEditor, rowsToLines, toLineRows, type LineChoice } from "./lines-editor";
import { hint, input, label, textarea } from "./styles";

export type EditorPreset = {
  name: string;
  division: string;
  description: string | null;
  kind: string;
  repeat: string | null;
  durationMin: number | null;
  checklist: string;
  instructions: string | null;
  lines: { name: string; description: string | null; qtyHundredths: number; unitPriceCents: number; unitCostCents: number; taxable: boolean }[];
};

/** A ready-made job: what it is, what the crew does, and its lines. Picking it on a new job fills all of this in. */
export function PresetEditor({ presetId, initial, catalog, showCost, locked }: { presetId: string | null; initial: EditorPreset; catalog: LineChoice[]; showCost: boolean; locked: boolean }) {
  const [p, setP] = useState<Omit<EditorPreset, "lines">>(initial);
  const [rows, setRows] = useState(() => toLineRows(initial.lines));
  const up = (patch: Partial<Omit<EditorPreset, "lines">>) => setP((x) => ({ ...x, ...patch }));
  const recurring = p.kind === "recurring";
  const payload = JSON.stringify({
    preset: {
      name: p.name, division: p.division, description: p.description ?? "", kind: p.kind,
      repeat: recurring ? (p.repeat ?? "weekly") : null,
      durationMin: p.durationMin, checklist: checklistFromText(p.checklist), instructions: p.instructions ?? "",
    },
    lines: rowsToLines(rows),
  });

  return (
    <ActionForm action={savePresetAction}>
      {presetId && <input type="hidden" name="id" value={presetId} />}
      <input type="hidden" name="payload" value={payload} />
      <fieldset disabled={locked} className="space-y-5 disabled:opacity-70">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className={label} htmlFor="preset-name">Preset name</label>
            <input id="preset-name" className={input} value={p.name} onChange={(e) => up({ name: e.target.value })} maxLength={PRESET_NAME_MAX} placeholder="Weekly lawn mowing" />
            <p className={hint}>This becomes the job title.</p>
          </div>
          <div>
            <label className={label} htmlFor="preset-division">Division</label>
            <select id="preset-division" className={input} value={p.division} onChange={(e) => up({ division: e.target.value })}>
              {DIVISIONS.map((d) => <option key={d} value={d}>{DIVISION_LABEL[d]}</option>)}
            </select>
          </div>
          <div>
            <label className={label} htmlFor="preset-dur">Minutes on site</label>
            <input id="preset-dur" className={input} inputMode="numeric" value={p.durationMin ?? ""} onChange={(e) => up({ durationMin: e.target.value ? Number(e.target.value.replace(/\D/g, "")) || 0 : null })} placeholder="45" />
          </div>
          <div className="sm:col-span-2">
            <label className={label} htmlFor="preset-desc">What this job is (for the office)</label>
            <textarea id="preset-desc" className={textarea} rows={2} value={p.description ?? ""} onChange={(e) => up({ description: e.target.value })} maxLength={1000} />
          </div>
        </div>

        <div className="rounded-lg border border-white/[0.07] p-3">
          <p className="text-[13px] font-semibold text-white">How often</p>
          <div className="mt-2 flex flex-wrap items-center gap-2" role="radiogroup" aria-label="One time or repeating">
            {[["one_off", "One time"], ["recurring", "Repeats"]].map(([k, text]) => (
              <label key={k} className={`inline-flex h-10 cursor-pointer items-center gap-2 rounded-md border px-3 text-[13.5px] ${p.kind === k ? "border-primary/60 bg-primary/15 text-white" : "border-white/[0.09] text-slate-300"}`}>
                <input type="radio" name="preset-kind" className="accent-blue-500" checked={p.kind === k} onChange={() => up({ kind: k, repeat: k === "recurring" ? (p.repeat ?? "weekly") : p.repeat })} /> {text}
              </label>
            ))}
            {recurring && (
              <select aria-label="How often" className={`${input} w-auto`} value={p.repeat ?? "weekly"} onChange={(e) => up({ repeat: e.target.value })}>
                {REPEATS.filter((r) => r !== "custom").map((r) => <option key={r} value={r}>{REPEAT_LABEL[r]}</option>)}
              </select>
            )}
          </div>
        </div>

        <div>
          <p className="mb-2 text-[13px] font-semibold text-white">Lines and prices</p>
          <LinesEditor rows={rows} onChange={setRows} catalog={catalog} showCost={showCost} />
          <p className={hint}>A line left at $0 takes the price of the price-list item with the same name, when there is one. Set a price here to fix it for this preset.</p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor="preset-check">Crew checklist (one item per line)</label>
            <textarea id="preset-check" className={textarea} rows={6} value={p.checklist} onChange={(e) => up({ checklist: e.target.value })} />
          </div>
          <div>
            <label className={label} htmlFor="preset-instr">Instructions for the crew</label>
            <textarea id="preset-instr" className={textarea} rows={6} value={p.instructions ?? ""} onChange={(e) => up({ instructions: e.target.value })} maxLength={2000} />
          </div>
        </div>

        {locked ? (
          <p className="text-[12px] text-slate-500">Only an owner sign-in can change presets.</p>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <SubmitButton className={adminBtn.primary}>{presetId ? "Save preset" : "Add preset"}</SubmitButton>
            <p className="text-[12px] text-slate-500">Jobs already made from a preset are never changed by editing it.</p>
          </div>
        )}
      </fieldset>
    </ActionForm>
  );
}
