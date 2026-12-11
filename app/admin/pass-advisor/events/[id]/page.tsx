import Link from "next/link";
import { notFound } from "next/navigation";
import { Printer } from "lucide-react";
import { ActivityList } from "@/components/admin/crm/activity-list";
import { NotConfigured } from "@/components/admin/not-configured";
import { PageHeader, Panel, adminBtn } from "@/components/admin/page-header";
import { EventsActualForm, type ActualFormRoute } from "@/components/admin/pass-advisor/events-actual-form";
import { BackLink, SCOUT_ROLES, StormBadges, isPublished } from "@/components/admin/pass-advisor/events-bits";
import { CloseEventButton, UnpublishButton } from "@/components/admin/pass-advisor/events-controls";
import { EventsLog } from "@/components/admin/pass-advisor/events-log";
import { EventsPlanSummary } from "@/components/admin/pass-advisor/events-plan-summary";
import { EventsReview } from "@/components/admin/pass-advisor/events-review";
import { requireRole } from "@/lib/auth";
import { activityFor } from "@/lib/crm/activity";
import { getDb, missingDbEnvVars } from "@/lib/db";
import { SCOUT_NAME, SCOUT_PATH } from "@/lib/pass-advisor/brand";
import { routeStops } from "@/lib/pass-advisor/defaults";
import { getConfig, getStorm, toRunRecord } from "@/lib/pass-advisor/server/store";
import type { StormRecord } from "@/lib/pass-advisor/server/records";
import { fmtDayTime } from "@/lib/pass-advisor/time";
import { TOWNS } from "@/lib/pass-advisor/types";
import type { Config, Plan } from "@/lib/pass-advisor/types";

export const dynamic = "force-dynamic";
export const metadata = { title: "Snow event" };

/** How many lines of the event's history the page shows. */
const HISTORY_LINES = 40;

/**
 * The routes the log form asks real minutes for: the ones in the plan, plus
 * any already in the saved log. With no plan to go on, the routes of the set
 * that was in use (normal or breakdown) that have stops. Only routes still in
 * the route table are offered, because only those can be saved.
 */
function formRoutes(plan: Plan | null, config: Config, storm: StormRecord): ActualFormRoute[] {
  const known = new Map(config.routes.map((r) => [r.id, r]));
  const out = new Map<string, ActualFormRoute>();
  if (plan) {
    for (const town of TOWNS) {
      for (const pass of plan.towns[town]?.passes ?? []) {
        for (const unit of pass.units) {
          for (const r of unit.routes) {
            if (known.has(r.routeId) && !out.has(r.routeId)) out.set(r.routeId, { id: r.routeId, name: r.name, plannedMinutes: r.minutes });
          }
        }
      }
    }
  }
  for (const id of Object.keys(storm.actual?.routeMinutes ?? {})) {
    const r = known.get(id);
    if (r && !out.has(id)) out.set(id, { id, name: r.name, plannedMinutes: null });
  }
  if (out.size === 0) {
    const breakdown = storm.state.down.length > 0;
    for (const r of config.routes) {
      if (r.breakdown === breakdown && routeStops(r) > 0) out.set(r.id, { id: r.id, name: r.name, plannedMinutes: null });
    }
  }
  return [...out.values()];
}

/**
 * One snow event, start to finish: the plan Scout made, the form where the
 * dispatcher logs what was actually done, the Close button, and after that
 * the review that sets the two side by side.
 */
export default async function EventPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole([...SCOUT_ROLES]);
  const db = getDb();
  if (!db) {
    return (
      <NotConfigured service="Database" reason={`${SCOUT_NAME} keeps its snow events in Postgres.`} envVars={["DATABASE_URL"]} missing={missingDbEnvVars()} />
    );
  }
  const { id } = await params;
  const [storm, config] = await Promise.all([getStorm(id), getConfig()]);
  if (!storm) notFound();

  // The plan the review compares against: the last one made for this storm, else the approved one.
  const [runRow, activity] = await Promise.all([
    db.snowPlanRun.findFirst({ where: { stormId: storm.id }, orderBy: { createdAt: "desc" } }),
    activityFor(db, [{ entityType: "snow_storm", entityId: storm.id }], HISTORY_LINES),
  ]);
  const run = runRow ? toRunRecord(runRow) : null;
  const plan: Plan | null = run?.plan ?? storm.dispatch?.plan ?? null;

  const tz = config.timezone;
  const open = storm.status === "open";
  const published = isPublished(storm);
  const snapshot = storm.dispatch;
  const routeNames: Record<string, string> = {};
  for (const r of config.routes) routeNames[r.id] = r.name;
  const learnedLines = activity
    .filter((a) => a.action === "route_pace_learned" && a.summary)
    .map((a) => a.summary as string)
    .reverse();

  return (
    <div className="space-y-5">
      <BackLink href={`${SCOUT_PATH}/events`}>All events</BackLink>
      <PageHeader
        title={storm.label}
        meta={<StormBadges storm={storm} />}
        description={`Snow from ${fmtDayTime(storm.startAt, tz)} to ${fmtDayTime(storm.endAt, tz)}.${storm.closedAt != null ? ` Closed ${fmtDayTime(storm.closedAt, tz)}.` : ""}`}
        actions={
          plan ? (
            <Link href={`${SCOUT_PATH}/print?storm=${encodeURIComponent(storm.id)}`} className={`${adminBtn.secondary} h-11`}>
              <Printer className="h-4 w-4" />
              Print sheet
            </Link>
          ) : undefined
        }
      />

      {storm.shadow && (
        <p className="rounded-xl border border-amber-400/30 bg-amber-400/[0.07] px-4 py-3 text-[13.5px] leading-snug text-amber-100">
          Shadow mode event: {SCOUT_NAME} made the plan below, but nothing was sent to crews. Log what was actually done, then close the event. The review shows the differences.
        </p>
      )}

      {snapshot && (
        <Panel
          title={published ? "Published to crews" : "Approved earlier, not showing to crews now"}
          className={published ? "border-emerald-400/25" : undefined}
        >
          <p className="text-[13.5px] leading-snug text-slate-200">
            Snow Event Dispatch version {snapshot.version}, approved {fmtDayTime(snapshot.approvedAt, tz)} by {snapshot.approvedBy}.
          </p>
          {published ? (
            <div className="mt-3">
              <UnpublishButton stormId={storm.id} />
              <p className="mt-2 text-[12px] text-slate-500">Unpublishing only hides the dispatch in the crew app. The plan and the log stay as they are.</p>
            </div>
          ) : (
            <p className="mt-1 text-[12.5px] text-slate-400">
              {open ? "It was unpublished. Approve the plan again on the Today page to publish a new version." : "Closing the event took it out of the crew app."}
            </p>
          )}
        </Panel>
      )}

      {plan ? (
        <EventsPlanSummary
          plan={plan}
          config={config}
          title={`${SCOUT_NAME} planned`}
          subtitle={
            run
              ? `The plan made ${fmtDayTime(run.createdAt, tz)}, ${open ? "the newest for this event" : "the last one before the event was closed"}`
              : `Dispatch version ${snapshot?.version ?? ""}, the approved plan`
          }
        />
      ) : (
        <Panel title={`${SCOUT_NAME} planned`}>
          <p className="text-[13px] leading-snug text-slate-400">
            No plan is on file for this event any more, so there is nothing to show here. The log and the review below are kept.
          </p>
        </Panel>
      )}

      {open ? (
        <>
          <Panel
            title="What was actually done"
            subtitle="Type what really happened, not what was planned. You can save, come back and correct it until the event is closed."
          >
            <EventsActualForm stormId={storm.id} config={config} plan={plan} actual={storm.actual} routes={formRoutes(plan, config, storm)} />
          </Panel>
          <Panel title="Close event" subtitle="Closing compares the plan with the log, updates the scorecard and takes the dispatch out of the crew app.">
            <CloseEventButton stormId={storm.id} ready={storm.actual != null} />
          </Panel>
        </>
      ) : (
        <>
          {storm.review ? (
            <EventsReview review={storm.review} actual={storm.actual} config={config} shadow={storm.shadow} learnedLines={learnedLines} />
          ) : (
            <Panel title="Review">
              <p className="text-[13px] text-slate-400">This event was closed without a review on file.</p>
            </Panel>
          )}
          {storm.actual && (
            <Panel title="What was actually done" subtitle="The log as it was when the event was closed">
              <EventsLog actual={storm.actual} config={config} routeNames={routeNames} />
            </Panel>
          )}
        </>
      )}

      <Panel title="History" subtitle="Who did what on this event, newest first">
        <ActivityList rows={activity} />
      </Panel>
    </div>
  );
}
