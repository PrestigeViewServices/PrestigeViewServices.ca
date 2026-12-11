import { Badge } from "@/components/admin/page-header";
import { hint as hintCls, input } from "@/components/admin/crm/styles";
import type { FieldSpec } from "@/lib/pass-advisor/settings-form";
import { cn } from "@/lib/utils";
import { TONE } from "./events-bits";

/**
 * The inputs of the Scout Settings and Routes screens. Plain server-drawn
 * HTML: no client code in here. Every box is at least 44 px tall so it is
 * easy to hit with a thumb, and nothing needs a hover.
 */

/** The badge tones the other Scout screens use: amber for "needs attention", green for done, grey for plain. */
export const TONE_TODO = TONE.standby;
export const TONE_GOOD = TONE.good;
export const TONE_CALM = TONE.calm;

/** A text box, 44 px tall. */
export const box = cn(input, "h-11 min-w-0");
export const fieldLabel = "text-[12.5px] font-medium leading-snug text-slate-300";
const affix =
  "inline-flex h-11 shrink-0 items-center border border-white/[0.09] bg-white/[0.03] px-2.5 text-[12.5px] text-slate-400";

/** The big buttons under a form. */
export const btnSave =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-primary px-4 text-[14px] font-semibold text-white transition-colors hover:bg-blue-500";
export const btnQuiet =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-white/[0.09] bg-white/[0.02] px-4 text-[13px] font-medium text-slate-300 transition-colors hover:bg-white/[0.06] hover:text-white";
export const btnRemove =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-rose-500/30 bg-rose-500/10 px-4 text-[13px] font-medium text-rose-200 transition-colors hover:bg-rose-500/20";

/** The keyboard a phone shows. A box that may hold a minus sign gets the full keyboard: the number pads have no minus key. */
function keyboardFor(f: FieldSpec): "decimal" | "numeric" | "text" {
  if (f.signed) return "text";
  return f.kind === "whole" ? "numeric" : "decimal";
}

/** One setting: its label, its box, and under it the stand-in in use and a line of help. */
export function SettingsField({ field: f }: { field: FieldSpec }) {
  const id = `set-${f.name}`;
  const noteId = `${id}-note`;
  const hasNote = f.standIn !== "" || f.hint !== "";

  if (f.kind === "hidden") return <input type="hidden" name={f.name} value={f.value} readOnly />;

  const notes = hasNote && (
    <div id={noteId}>
      {f.standIn !== "" && <p className="mt-1 text-[12px] leading-snug text-amber-200/90">{f.standIn}</p>}
      {f.hint !== "" && <p className={cn(hintCls, "leading-snug")}>{f.hint}</p>}
    </div>
  );

  if (f.kind === "tick") {
    return (
      <div className="min-w-0">
        <label
          htmlFor={id}
          className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-white/[0.09] bg-[#0A0E18] px-3 py-2 text-[14px] text-slate-100"
        >
          <input
            id={id}
            type="checkbox"
            name={f.name}
            defaultChecked={f.value === "on"}
            aria-describedby={hasNote ? noteId : undefined}
            className="h-5 w-5 shrink-0 accent-primary"
          />
          <span className="min-w-0 leading-snug">{f.label}</span>
          {f.badge && <Badge cls={TONE_TODO} className="ml-auto">{f.badge}</Badge>}
        </label>
        {notes}
      </div>
    );
  }

  const heading = (
    <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1">
      <label htmlFor={id} className={fieldLabel}>
        {f.label}
      </label>
      {f.badge && <Badge cls={TONE_TODO}>{f.badge}</Badge>}
    </div>
  );

  if (f.kind === "choice") {
    return (
      <div className="min-w-0">
        {heading}
        <select id={id} name={f.name} defaultValue={f.value} aria-describedby={hasNote ? noteId : undefined} className={cn(box, "w-full")}>
          {f.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        {notes}
      </div>
    );
  }

  const before = f.kind === "dollars" ? "$" : "";
  const after = f.kind === "dollars" ? "" : f.unit;
  const typed = f.kind === "text" || f.kind === "clock";
  return (
    <div className="min-w-0">
      {heading}
      <div className="flex items-stretch">
        {before !== "" && <span className={cn(affix, "rounded-l-md border-r-0")}>{before}</span>}
        <input
          id={id}
          name={f.name}
          type={f.kind === "clock" ? "time" : "text"}
          inputMode={typed ? undefined : keyboardFor(f)}
          defaultValue={f.value}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="done"
          placeholder={f.blankOk && f.kind !== "text" ? "Not filled in" : undefined}
          aria-describedby={hasNote ? noteId : undefined}
          className={cn(box, "flex-1", before !== "" && "rounded-l-none", after !== "" && "rounded-r-none")}
        />
        {after !== "" && <span className={cn(affix, "rounded-r-md border-l-0")}>{after}</span>}
      </div>
      {notes}
    </div>
  );
}

/** Fields that share a sub-heading ("Gold", "TR1"), kept in the order the list gives them. */
function groupsOf(fields: FieldSpec[]): { name: string; fields: FieldSpec[] }[] {
  const out: { name: string; fields: FieldSpec[] }[] = [];
  for (const f of fields) {
    const last = out[out.length - 1];
    if (last && last.name === f.group) last.fields.push(f);
    else out.push({ name: f.group, fields: [f] });
  }
  return out;
}

/** One column on a phone and a tablet, two from the large breakpoint up. */
const grid = "grid grid-cols-1 gap-x-5 gap-y-4 lg:grid-cols-2";

/** Every input of one section, in a single column on a phone, under its sub-headings. */
export function SettingsFields({ fields }: { fields: FieldSpec[] }) {
  const hidden = fields.filter((f) => f.kind === "hidden");
  const groups = groupsOf(fields.filter((f) => f.kind !== "hidden"));
  return (
    <div className="space-y-4">
      {hidden.map((f) => (
        <SettingsField key={f.name} field={f} />
      ))}
      {groups.map((g, i) =>
        g.name === "" ? (
          <div key={`plain-${i}`} className={grid}>
            {g.fields.map((f) => (
              <SettingsField key={f.name} field={f} />
            ))}
          </div>
        ) : (
          <fieldset key={`${g.name}-${i}`} className="min-w-0 rounded-lg border border-white/[0.07] bg-white/[0.015] p-3 sm:p-4">
            <legend className="px-1.5 text-[13px] font-semibold text-white">{g.name}</legend>
            <div className={grid}>
              {g.fields.map((f) => (
                <SettingsField key={f.name} field={f} />
              ))}
            </div>
          </fieldset>
        ),
      )}
    </div>
  );
}
