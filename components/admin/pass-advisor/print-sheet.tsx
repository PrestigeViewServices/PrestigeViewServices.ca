import type { DispatchSection } from "@/lib/pass-advisor/text";

/**
 * The Snow Event Dispatch as a sheet of paper: white, black text, two pages.
 * Page one is what the dispatcher reads out (status, weather, pass plan,
 * times). Page two is what goes in the cab (crew assignments, salting list,
 * safety notes, risks). The print rules that hide the admin chrome live in the
 * print page; this component only lays the sheet out.
 */

/** The element the print page's CSS looks for. Everything outside it is hidden on paper. */
export const SHEET_ID = "scout-sheet";

/** Sections that belong on page one, matched on the start of the section title. */
const PAGE_ONE = [/^shadow mode/i, /^status/i, /^weather/i, /^pass plan/i, /^times/i];
/** Sections left off the paper: the money is for the office, not the cab. */
const LEFT_OFF = [/^money/i];

/** Splits the dispatch into the two printed pages, keeping the order the sections came in. */
export function splitSheet(sections: DispatchSection[]): { one: DispatchSection[]; two: DispatchSection[] } {
  const one: DispatchSection[] = [];
  const two: DispatchSection[] = [];
  for (const s of sections) {
    if (LEFT_OFF.some((re) => re.test(s.title))) continue;
    (PAGE_ONE.some((re) => re.test(s.title)) ? one : two).push(s);
  }
  return { one, two };
}

function SheetHead({ heading, label, meta, draft, continued }: { heading: string; label: string; meta: string; draft: boolean; continued?: boolean }) {
  return (
    <header className="scout-block mb-4 border-b-2 border-black pb-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-neutral-700">
            {heading}
            {continued ? ", page 2" : ""}
          </p>
          <h1 className="text-[20px] font-bold leading-tight text-black">{label}</h1>
        </div>
        {draft && <p className="shrink-0 border-2 border-black px-2 py-0.5 text-[13px] font-bold tracking-[0.14em] text-black">DRAFT</p>}
      </div>
      <p className="mt-1 text-[12px] leading-snug text-neutral-800">{meta}</p>
    </header>
  );
}

function SheetSection({ section }: { section: DispatchSection }) {
  return (
    <section className="scout-block mb-4">
      <h2 className="mb-1 border-b border-neutral-400 text-[12px] font-bold uppercase tracking-[0.1em] text-black">{section.title}</h2>
      {section.lines.length === 0 ? (
        <p className="text-[13px] leading-snug text-neutral-700">Nothing to list.</p>
      ) : (
        <ul className="space-y-0.5">
          {section.lines.map((line, i) => (
            <li key={`${i}:${line}`} className="break-words text-[13px] leading-snug text-black">
              {line}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function PrintSheet({
  heading, label, meta, draft, sections,
}: {
  /** The small line above the title, e.g. "Snow Event Dispatch". */
  heading: string;
  /** The storm's name, or a plain title when there is no storm. */
  label: string;
  /** Version, who approved it and when, or the words that say it is a draft. */
  meta: string;
  draft: boolean;
  sections: DispatchSection[];
}) {
  const { one, two } = splitSheet(sections);
  return (
    <article id={SHEET_ID} className="mx-auto w-full max-w-[8.5in] rounded-lg bg-white p-5 text-black shadow-lg sm:p-8">
      <div className="scout-page-one">
        <SheetHead heading={heading} label={label} meta={meta} draft={draft} />
        {one.map((s) => (
          <SheetSection key={s.title} section={s} />
        ))}
      </div>
      {two.length > 0 && (
        <div className="scout-page-two mt-8 border-t border-dashed border-neutral-300 pt-6">
          <SheetHead heading={heading} label={label} meta={meta} draft={draft} continued />
          {two.map((s) => (
            <SheetSection key={s.title} section={s} />
          ))}
        </div>
      )}
    </article>
  );
}
