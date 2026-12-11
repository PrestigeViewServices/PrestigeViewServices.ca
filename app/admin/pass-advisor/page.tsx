import type { ReactNode } from "react";
import { CloudSnow } from "lucide-react";
import { NotConfigured } from "@/components/admin/not-configured";
import { Panel } from "@/components/admin/page-header";
import { TodayApprove } from "@/components/admin/pass-advisor/today-approve";
import { TodayAssumptions } from "@/components/admin/pass-advisor/today-assumptions";
import { TodayBreakdown } from "@/components/admin/pass-advisor/today-breakdown";
import { TodayCall } from "@/components/admin/pass-advisor/today-call";
import { TodayChanges } from "@/components/admin/pass-advisor/today-changes";
import { TodayCrew } from "@/components/admin/pass-advisor/today-crew";
import { TodayDrafts } from "@/components/admin/pass-advisor/today-drafts";
import { TodayFlags } from "@/components/admin/pass-advisor/today-flags";
import { TodayHeader } from "@/components/admin/pass-advisor/today-header";
import { TodayJump, type TodaySectionId } from "@/components/admin/pass-advisor/today-jump";
import { TodayMeasured } from "@/components/admin/pass-advisor/today-measured";
import { TodayNextUp } from "@/components/admin/pass-advisor/today-next-up";
import { TodayOnCallMoney } from "@/components/admin/pass-advisor/today-oncall-money";
import { TodayPasses } from "@/components/admin/pass-advisor/today-passes";
import { TodaySalt } from "@/components/admin/pass-advisor/today-salt";
import { TodayScoutSays } from "@/components/admin/pass-advisor/today-scout-says";
import { TodayShadowBanner } from "@/components/admin/pass-advisor/today-shadow-banner";
import { TodayWeather } from "@/components/admin/pass-advisor/today-weather";
import { requireRole } from "@/lib/auth";
import { isDbReady, missingDbEnvVars } from "@/lib/db";
import { SCOUT_NAME } from "@/lib/pass-advisor/brand";
import { comparePlans } from "@/lib/pass-advisor/diff";
import { nextEventStartAt, planPassCount } from "@/lib/pass-advisor/run-shared";
import type { ScoutView } from "@/lib/pass-advisor/server/records";
import { runScout } from "@/lib/pass-advisor/server/run";
import { loadView } from "@/lib/pass-advisor/server/store";
import { dispatchText } from "@/lib/pass-advisor/text";
import { MINUTE } from "@/lib/pass-advisor/time";
import { TOWNS } from "@/lib/pass-advisor/types";
import { pullDueMinutes } from "@/lib/pass-advisor/weather-parse";

export const dynamic = "force-dynamic";
// A look at the page can pull the weather when the plan is stale, and a slow feed takes a while to give up.
export const maxDuration = 60;

/** True when the newest plan is older than the weather pull cadence in the settings (or there is no plan yet). */
function isStale(view: ScoutView, now: number): boolean {
  const run = view.run;
  if (!run) return true;
  const dueMinutes = pullDueMinutes(now, nextEventStartAt(run.plan, now), view.config);
  return now - run.createdAt > dueMinutes * MINUTE;
}

/**
 * What the page shows: the stored view, checked again first when the newest
 * plan is stale. A check that fails never takes the page down: the last
 * stored plan is shown with a small note.
 */
async function currentView(): Promise<{ view: ScoutView | null; now: number; refreshNote: string | null }> {
  const first = Date.now();
  const view = await loadView(first);
  if (!view) return { view: null, now: first, refreshNote: null };
  try {
    if (!isStale(view, first)) return { view, now: first, refreshNote: null };
    const res = await runScout({ trigger: "view" });
    if (!res.ok) return { view, now: first, refreshNote: "Could not refresh" };
    const now = Date.now();
    const again = await loadView(now);
    return again ? { view: again, now, refreshNote: null } : { view, now: first, refreshNote: null };
  } catch {
    return { view, now: first, refreshNote: "Could not refresh" };
  }
}

/** A block a jump link can land on, clear of the sticky top bar. */
function Section({ id, children }: { id: TodaySectionId; children: ReactNode }) {
  return (
    <div id={id} className="scroll-mt-20">
      {children}
    </div>
  );
}

/**
 * Scout, the Today screen: the call for each town, the next action, then the
 * reasons. Read at 3 a.m. on a phone, so it is one column and the order is
 * the order a dispatcher needs things in. The page works nothing out itself:
 * every number comes from the stored plan the rules engine made.
 */
export default async function ScoutTodayPage() {
  await requireRole(["ultimate_admin", "admin", "manager"]);
  const notConfigured = (
    <NotConfigured
      service="Database"
      reason={`${SCOUT_NAME} keeps its settings, weather pulls and plans in Postgres.`}
      envVars={["DATABASE_URL"]}
      missing={missingDbEnvVars()}
    />
  );
  if (!isDbReady()) return notConfigured;

  const { view, now, refreshNote } = await currentView();
  if (!view) return notConfigured;

  const { config, run } = view;
  const tz = config.timezone;

  if (!run) {
    return (
      <div className="space-y-5">
        <TodayHeader updatedAt={null} now={now} tz={tz} refreshNote={refreshNote} />
        {view.shadow.shadow && <TodayShadowBanner remaining={view.shadow.remaining} />}
        <Panel>
          <div className="flex flex-col items-center gap-2 py-8 text-center">
            <CloudSnow className="h-6 w-6 text-slate-600" />
            <p className="text-[15px] font-semibold text-slate-200">No plan yet.</p>
            <p className="max-w-md text-[13px] leading-snug text-slate-500">
              Tap Refresh to pull the weather and make the first plan. After that {SCOUT_NAME} checks on its own.
            </p>
          </div>
        </Panel>
        {view.configProblems.length > 0 && <TodayAssumptions assumptions={[]} configProblems={view.configProblems} />}
      </div>
    );
  }

  const plan = run.plan;
  // State (done passes, units down, on-call bookings) is saved on the open snow event, so the switches need one.
  const storm = view.storm && view.storm.status === "open" ? view.storm : null;
  const stormId = storm ? storm.id : null;
  const shadow = storm ? storm.shadow : view.shadow.shadow;
  const down = storm ? storm.state.down : plan.down;
  const booked = storm ? storm.state.onCall : [];
  const measureTown = TOWNS.find((town) => plan.towns[town].event != null) ?? TOWNS[0];

  // The dispatch of the plan on screen, for the group chat. Salt add-on addresses are left out: they stay in the app.
  let groupText = "";
  try {
    groupText = dispatchText(plan, config, { outlooks: run.outlooks, shadow });
  } catch {
    groupText = "";
  }

  // Published, and the plan has been worked out again since: has it moved in a way that matters?
  let changedSincePublish: { material: boolean; lines: string[] } | null = null;
  if (storm && storm.dispatch && storm.publishedAt != null && storm.dispatch.runId !== run.id) {
    try {
      const change = comparePlans(storm.dispatch.plan.signature, plan.signature, config);
      changedSincePublish = { material: change.material, lines: change.lines };
    } catch {
      changedSincePublish = { material: false, lines: [] };
    }
  }

  return (
    <div className="space-y-5">
      {/* 1. Header */}
      <TodayHeader updatedAt={run.createdAt} now={now} tz={tz} refreshNote={refreshNote} />
      {/* 2. Shadow banner */}
      {(shadow || view.shadow.shadow) && <TodayShadowBanner remaining={view.shadow.remaining} />}
      {/* 3. The call */}
      <TodayCall plan={plan} config={config} now={now} />
      {/* 4. Next up */}
      <TodayNextUp plan={plan} outlooks={run.outlooks} config={config} now={now} />
      <TodayJump />
      {/* 5. Scout says */}
      <TodayScoutSays words={run.words} />
      {/* 6. What changed */}
      <TodayChanges change={run.change} previousAt={view.previous ? view.previous.createdAt : null} tz={tz} />
      {/* 7. Flags */}
      <TodayFlags plan={plan} config={config} />
      {/* 8. Pass plan per town */}
      <Section id="passes">
        <TodayPasses plan={plan} config={config} stormId={stormId} now={now} />
      </Section>
      <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
        {/* 9. Crew plan */}
        <Section id="crew">
          <TodayCrew plan={plan} config={config} now={now} />
        </Section>
        {/* 10. Breakdown switch */}
        <TodayBreakdown plan={plan} config={config} stormId={stormId} down={down} />
      </div>
      <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
        {/* 11. Measured at the yard */}
        <Section id="measure">
          <TodayMeasured measurements={view.measurements} config={config} defaultTown={measureTown} />
        </Section>
        {/* 12. Ice and salt */}
        <TodaySalt plan={plan} config={config} now={now} />
      </div>
      {/* 13. On-call and money */}
      <Section id="money">
        <TodayOnCallMoney plan={plan} config={config} stormId={stormId} booked={booked} now={now} />
      </Section>
      {/* 14. Weather */}
      <Section id="weather">
        <TodayWeather
          outlooks={run.outlooks}
          plan={plan}
          official={run.official}
          observation={run.observation}
          feeds={view.feeds}
          config={config}
          now={now}
        />
      </Section>
      {/* 15. Customer message drafts */}
      <TodayDrafts words={run.words} config={config} now={now} />
      {/* 16. Assumptions */}
      <TodayAssumptions assumptions={plan.assumptions} configProblems={view.configProblems} />
      {/* 17. Approve */}
      <Section id="approve">
        <TodayApprove
          storm={storm}
          runId={run.id}
          runIsForStorm={storm != null && run.stormId === storm.id}
          passCount={planPassCount(plan)}
          shadow={shadow}
          shadowRemaining={view.shadow.remaining}
          acks={view.acks}
          crewTotal={view.crewTotal}
          changedSincePublish={changedSincePublish}
          groupText={groupText}
          now={now}
          tz={tz}
        />
      </Section>
    </div>
  );
}
