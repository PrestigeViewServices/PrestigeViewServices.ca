import Link from "next/link";
import { NotConfigured } from "@/components/admin/not-configured";
import { Badge, PageHeader, Panel } from "@/components/admin/page-header";
import { TONE_GOOD, TONE_TODO } from "@/components/admin/pass-advisor/settings-field";
import { SettingsSection } from "@/components/admin/pass-advisor/settings-section";
import { requireRole } from "@/lib/auth";
import { isDbReady, missingDbEnvVars } from "@/lib/db";
import { SCOUT_NAME, SCOUT_PATH } from "@/lib/pass-advisor/brand";
import { validateConfig } from "@/lib/pass-advisor/config-validate";
import { listAssumptions } from "@/lib/pass-advisor/defaults";
import { getConfig } from "@/lib/pass-advisor/server/store";
import { SETTINGS_SECTIONS, isSectionId, sectionFields } from "@/lib/pass-advisor/settings-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Snow settings" };

const SETTINGS_PATH = `${SCOUT_PATH}/settings`;

/**
 * Every rule, time, fleet value and price the snow plan runs on, in sections
 * that each save on their own. Nothing here is fixed in the code: what is
 * typed on this page is what the plan uses. The route table has its own page.
 */
export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ open?: string | string[] }> }) {
  await requireRole(["ultimate_admin", "admin", "manager"]);
  if (!isDbReady()) {
    return (
      <NotConfigured service="Database" reason={`${SCOUT_NAME} keeps its settings in Postgres.`} envVars={["DATABASE_URL"]} missing={missingDbEnvVars()} />
    );
  }
  const params = await searchParams;
  const asked = Array.isArray(params.open) ? params.open[0] : params.open;
  const open = isSectionId(asked) ? asked : null;

  const config = await getConfig();
  const problems = validateConfig(config);
  const assumptions = listAssumptions(config);
  const sections = SETTINGS_SECTIONS.map((section) => {
    const fields = sectionFields(section.id, config);
    return { section, fields, toDo: fields.filter((f) => f.badge !== null).length };
  });
  const toDo = sections.reduce((n, s) => n + s.toDo, 0);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Settings"
        description={`Every rule, time, fleet value and price ${SCOUT_NAME} plans with. Open a section, change it, and save that section. Nothing else is touched.`}
        meta={toDo > 0 ? <Badge cls={TONE_TODO}>{toDo} still to fill in or confirm</Badge> : <Badge cls={TONE_GOOD}>All filled in</Badge>}
      />

      {problems.length > 0 && (
        <div role="alert" className="rounded-xl border border-rose-400/30 bg-rose-400/[0.07] px-4 py-3 text-[13.5px] leading-snug text-rose-100">
          <p className="font-semibold">The saved settings have {problems.length === 1 ? "a problem" : `${problems.length} problems`}. Fix {problems.length === 1 ? "it" : "them"} in the section named, then save that section.</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}

      <Panel
        title="Still on a stand-in"
        subtitle={`Until these are filled in, ${SCOUT_NAME} plans with the stand-in shown, or leaves the money out. It never guesses a price.`}
      >
        {assumptions.length === 0 ? (
          <p className="text-[13.5px] text-slate-300">Nothing is on a stand-in. Every value the plan uses is one you entered.</p>
        ) : (
          <ul className="list-disc space-y-1.5 pl-5 text-[13.5px] leading-snug text-slate-300">
            {assumptions.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-[12.5px] leading-snug text-slate-500">
          Route stops and route times are on the{" "}
          <Link href={`${SCOUT_PATH}/routes`} className="font-medium text-sky-300 underline-offset-2 hover:text-white hover:underline">
            Routes page
          </Link>
          .
        </p>
      </Panel>

      <nav aria-label="Sections" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {sections.map(({ section, toDo: n }) => (
          <Link
            key={section.id}
            href={`${SETTINGS_PATH}?open=${section.id}#${section.id}`}
            className="inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-white/[0.09] bg-white/[0.02] px-4 text-[13px] font-medium text-slate-300 transition-colors hover:bg-white/[0.06] hover:text-white"
          >
            {section.title}
            {n > 0 && <Badge cls={TONE_TODO}>{n}</Badge>}
          </Link>
        ))}
      </nav>

      <div className="space-y-3">
        {sections.map(({ section, fields }) => (
          <SettingsSection key={section.id} section={section} fields={fields} open={open === section.id} />
        ))}
      </div>
    </div>
  );
}
