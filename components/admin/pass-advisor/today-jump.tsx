/** Sections of the Today screen a thumb can jump to. The ids are set on the page. */
export const TODAY_SECTIONS = [
  { id: "passes", label: "Passes" },
  { id: "crew", label: "Crew" },
  { id: "measure", label: "Measure" },
  { id: "money", label: "On-call" },
  { id: "weather", label: "Weather" },
  { id: "approve", label: "Approve" },
] as const;

export type TodaySectionId = (typeof TODAY_SECTIONS)[number]["id"];

/**
 * One row of jump links under the call and the next action, so the rest of a
 * long screen is one tap away on a phone. Plain anchors: no script needed.
 */
export function TodayJump() {
  return (
    <nav aria-label="Jump to" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 print:hidden">
      {TODAY_SECTIONS.map((s) => (
        <a
          key={s.id}
          href={`#${s.id}`}
          className="inline-flex min-h-[44px] shrink-0 items-center rounded-full border border-white/[0.09] bg-white/[0.02] px-4 text-[13px] font-medium text-slate-200 transition-colors hover:bg-white/[0.06] hover:text-white"
        >
          {s.label}
        </a>
      ))}
    </nav>
  );
}
