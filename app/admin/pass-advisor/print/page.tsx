import Link from "next/link";
import { notFound } from "next/navigation";
import { CopyButton } from "@/components/admin/copy-button";
import { NotConfigured } from "@/components/admin/not-configured";
import { PageHeader, Panel } from "@/components/admin/page-header";
import { BackLink, SCOUT_ROLES } from "@/components/admin/pass-advisor/events-bits";
import { PrintButton } from "@/components/admin/pass-advisor/print-button";
import { PrintSheet } from "@/components/admin/pass-advisor/print-sheet";
import { requireRole } from "@/lib/auth";
import { getDb, missingDbEnvVars } from "@/lib/db";
import { SCOUT_NAME, SCOUT_PATH } from "@/lib/pass-advisor/brand";
import { sameSignature } from "@/lib/pass-advisor/run-shared";
import type { RunRecord, StormRecord } from "@/lib/pass-advisor/server/records";
import { getConfig, getStorm, loadView, saltList, toRunRecord } from "@/lib/pass-advisor/server/store";
import { dispatchSections, dispatchText } from "@/lib/pass-advisor/text";
import type { DispatchSection } from "@/lib/pass-advisor/text";
import { fmtDayTime } from "@/lib/pass-advisor/time";
import type { Config } from "@/lib/pass-advisor/types";

export const dynamic = "force-dynamic";
export const metadata = { title: "Snow Event Dispatch" };

/**
 * Print rules for this page only. The tag is rendered by this page and every
 * rule that touches the rest of the admin is scoped to "a page that holds the
 * sheet", so nothing here can change how any other page prints.
 *
 * On paper: everything that is not the sheet, and not an ancestor of it, is
 * hidden (sidebar, top bar, tabs, this page's own buttons). The ancestors are
 * flattened so the sheet starts at the top left of the paper. Page two starts
 * on a new sheet.
 *
 * Written without angle brackets, quotes or ampersands so it reads the same
 * however the tag's text is escaped.
 */
const PRINT_CSS = `
@media print {
  @page { size: letter portrait; margin: 12mm; }
  html:has(#scout-sheet), body:has(#scout-sheet) { background: #fff !important; }
  body:has(#scout-sheet) *:not(#scout-sheet):not(#scout-sheet *):not(:has(#scout-sheet)) { display: none !important; }
  body:has(#scout-sheet) *:has(#scout-sheet) {
    display: block !important; position: static !important; width: auto !important; max-width: none !important;
    height: auto !important; min-height: 0 !important; margin: 0 !important; padding: 0 !important; border: 0 !important;
    background: #fff !important; box-shadow: none !important; overflow: visible !important; transform: none !important;
  }
  #scout-sheet {
    display: block !important; width: auto !important; max-width: none !important; margin: 0 !important; padding: 0 !important;
    border: 0 !important; border-radius: 0 !important; box-shadow: none !important; background: #fff !important; color: #000 !important;
  }
  #scout-sheet .scout-page-two {
    margin-top: 0 !important; padding-top: 0 !important; border-top: 0 !important;
    break-before: page; page-break-before: always;
  }
  #scout-sheet .scout-block { break-inside: avoid; page-break-inside: avoid; }
}
`;

type Sheet = {
  /** published: crews see it now. approved: approved earlier, not showing now. draft: the current plan, never approved. */
  kind: "published" | "approved" | "draft";
  sections: DispatchSection[];
  text: string;
  meta: string;
};

/** The published snapshot when there is one, else the current plan as a draft. */
async function pickSheet(storm: StormRecord | null, run: RunRecord | null, config: Config, shadow: boolean): Promise<Sheet | null> {
  const tz = config.timezone;
  const snap = storm?.dispatch ?? null;
  const published = storm != null && snap != null && storm.publishedAt != null;
  const closedWithSnap = storm != null && snap != null && storm.status === "closed";
  if (snap && (published || closedWithSnap || !run)) {
    const approved = `Version ${snap.version}. Approved ${fmtDayTime(snap.approvedAt, tz)} by ${snap.approvedBy}.`;
    return {
      kind: published ? "published" : "approved",
      sections: snap.sections,
      text: snap.text,
      meta: published ? approved : `${approved} Not showing to crews now.`,
    };
  }
  if (!run) return null;
  const opts = { outlooks: run.outlooks, saltList: await saltList(), shadow };
  return {
    kind: "draft",
    sections: dispatchSections(run.plan, config, opts),
    // The text is the copy for the group chat: built without the salt list, so it carries no street address.
    text: dispatchText(run.plan, config, { outlooks: run.outlooks, shadow }),
    meta: `DRAFT. Not approved and not sent to crews. Plan made ${fmtDayTime(run.plan.generatedAt, tz)}.`,
  };
}

/**
 * The Snow Event Dispatch as a two page sheet, for the storm in ?storm=<id>
 * or the storm being worked now. Print it, or copy it as text.
 */
export default async function PrintPage({ searchParams }: { searchParams: Promise<{ storm?: string | string[] }> }) {
  await requireRole([...SCOUT_ROLES]);
  const db = getDb();
  if (!db) {
    return (
      <NotConfigured service="Database" reason={`${SCOUT_NAME} keeps its plans in Postgres.`} envVars={["DATABASE_URL"]} missing={missingDbEnvVars()} />
    );
  }
  const sp = await searchParams;
  const stormId = typeof sp.storm === "string" && sp.storm.trim() ? sp.storm.trim() : null;

  let config: Config;
  let storm: StormRecord | null;
  let run: RunRecord | null;
  let shadow: boolean;
  if (stormId) {
    const [found, cfg, row] = await Promise.all([
      getStorm(stormId),
      getConfig(),
      db.snowPlanRun.findFirst({ where: { stormId }, orderBy: { createdAt: "desc" } }),
    ]);
    if (!found) notFound();
    config = cfg;
    storm = found;
    run = row ? toRunRecord(row) : null;
    shadow = found.shadow;
  } else {
    const view = await loadView(Date.now());
    config = view ? view.config : await getConfig();
    storm = view?.storm ?? null;
    run = view?.run ?? null;
    shadow = storm ? storm.shadow : (view?.shadow.shadow ?? false);
  }

  const sheet = await pickSheet(storm, run, config, shadow);
  const back = stormId ? { href: `${SCOUT_PATH}/events/${stormId}`, label: "Back to the event" } : { href: SCOUT_PATH, label: "Back to Today" };
  const changedSince =
    sheet?.kind === "published" && run != null && storm?.dispatch != null && !sameSignature(run.plan.signature, storm.dispatch.plan.signature);

  return (
    <div className="space-y-5">
      <style>{PRINT_CSS}</style>

      <div className="space-y-4 print:hidden">
        <BackLink href={back.href}>{back.label}</BackLink>
        <PageHeader
          title="Print sheet"
          description="The Snow Event Dispatch on two letter pages. Page 1: status, weather, pass plan and times. Page 2: crew assignments, salting list, safety notes and risks."
          actions={
            sheet ? (
              <>
                <CopyButton text={sheet.text} label="Copy as text" copiedLabel="Copied" variant="outline" className="min-h-[44px]" />
                <PrintButton />
              </>
            ) : undefined
          }
        />

        {sheet?.kind === "draft" && (
          <p className="rounded-xl border border-amber-400/30 bg-amber-400/[0.07] px-4 py-3 text-[13.5px] leading-snug text-amber-100">
            {shadow
              ? `Shadow mode: this is a draft of the plan ${SCOUT_NAME} made. It has not been sent to crews, and the sheet says so. Do not dispatch from it.`
              : "This is a draft of the current plan. It has not been approved, so crews do not see it. The sheet is marked DRAFT."}
          </p>
        )}
        {sheet?.kind === "approved" && (
          <p className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-[13.5px] leading-snug text-slate-300">
            This is the last version that was approved. It is not showing in the crew app now.
          </p>
        )}
        {changedSince && storm?.dispatch && (
          <p className="rounded-xl border border-amber-400/30 bg-amber-400/[0.07] px-4 py-3 text-[13.5px] leading-snug text-amber-100">
            The plan has changed since version {storm.dispatch.version} was approved. This sheet is the approved version, the one crews see.{" "}
            <Link href={SCOUT_PATH} className="font-medium underline underline-offset-2 hover:text-white">
              Look over the new plan on the Today page
            </Link>
            .
          </p>
        )}
        {sheet && (
          <p className="text-[12.5px] leading-snug text-slate-500">
            The money section is left off the paper. Copy as text gives the copy for the group chat: no money and no salt add-on addresses. A long salting list can run onto a third page.
          </p>
        )}
      </div>

      {sheet ? (
        <PrintSheet
          heading="Snow Event Dispatch"
          label={storm?.label ?? "Current plan"}
          meta={sheet.meta}
          draft={sheet.kind === "draft"}
          sections={sheet.sections}
        />
      ) : (
        <Panel className="print:hidden">
          <div className="py-8 text-center">
            <p className="text-[14px] text-slate-300">There is no plan to print yet.</p>
            <p className="mx-auto mt-1 max-w-md text-[12.5px] leading-snug text-slate-500">
              {SCOUT_NAME} has not made a plan yet. Open the Today page and tap Refresh, then come back here.
            </p>
            <Link href={SCOUT_PATH} className="mt-2 inline-flex min-h-11 items-center text-[13px] font-medium text-sky-300 hover:text-white">
              Go to Today
            </Link>
          </div>
        </Panel>
      )}
    </div>
  );
}
