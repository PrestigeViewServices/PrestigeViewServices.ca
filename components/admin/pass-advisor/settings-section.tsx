import { ChevronDown } from "lucide-react";
import { saveSectionAction } from "@/app/admin/pass-advisor/settings/actions";
import { Badge } from "@/components/admin/page-header";
import type { FieldSpec, SectionId } from "@/lib/pass-advisor/settings-form";
import { SettingsFields, TONE_TODO, btnQuiet, btnSave } from "./settings-field";
import { ScoutForm, ScoutSubmit } from "./settings-form";

/**
 * A short fingerprint of what a form is showing. When the saved values change,
 * the fingerprint changes and the form draws its boxes again from them.
 */
export function stampOf(values: string[]): string {
  let h = 5381;
  for (const v of values) {
    for (let i = 0; i < v.length; i++) h = (Math.imul(h, 33) ^ v.charCodeAt(i)) >>> 0;
    h = (Math.imul(h, 33) ^ 31) >>> 0;
  }
  return `${values.length}-${h.toString(36)}`;
}

/** "3 to fill in", "1 to confirm": what is still open in a section, as badges. */
export function ToDoBadges({ fields }: { fields: FieldSpec[] }) {
  const fill = fields.filter((f) => f.badge === "FILL IN").length;
  const confirm = fields.filter((f) => f.badge === "CONFIRM").length;
  if (fill === 0 && confirm === 0) return null;
  return (
    <span className="flex shrink-0 flex-col items-end gap-1">
      {fill > 0 && <Badge cls={TONE_TODO}>{fill} to fill in</Badge>}
      {confirm > 0 && <Badge cls={TONE_TODO}>{confirm} to confirm</Badge>}
    </span>
  );
}

/**
 * One section of the Scout settings: a bar to tap open, its boxes, and its
 * own Save and Reset buttons. Saving one section never touches another.
 */
export function SettingsSection({
  section,
  fields,
  open,
}: {
  section: { id: SectionId; title: string; blurb: string };
  fields: FieldSpec[];
  open: boolean;
}) {
  const stamp = stampOf(fields.map((f) => `${f.name}=${f.value}`));
  return (
    <details id={section.id} open={open} className="group scroll-mt-4 rounded-xl border border-white/[0.07] bg-[#0E1322]">
      <summary className="flex min-h-[56px] cursor-pointer list-none items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span role="heading" aria-level={2} className="block text-[15px] font-semibold text-white">
            {section.title}
          </span>
          <span className="mt-0.5 block text-[12.5px] leading-snug text-slate-400">{section.blurb}</span>
        </span>
        <ToDoBadges fields={fields} />
        <ChevronDown className="h-5 w-5 shrink-0 text-slate-500 transition-transform group-open:rotate-180" />
      </summary>
      <div className="border-t border-white/[0.06] p-4">
        <ScoutForm
          action={saveSectionAction}
          stamp={stamp}
          footer={
            <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
              <ScoutSubmit className={btnSave}>Save this section</ScoutSubmit>
              <ScoutSubmit
                intent="reset"
                className={btnQuiet}
                confirm={`Put "${section.title}" back to the starting values? What is saved in this section now is replaced. Other sections and the route table are not touched.`}
              >
                Reset this section to the starting values
              </ScoutSubmit>
            </div>
          }
        >
          <input type="hidden" name="section" value={section.id} readOnly />
          <SettingsFields fields={fields} />
        </ScoutForm>
      </div>
    </details>
  );
}
