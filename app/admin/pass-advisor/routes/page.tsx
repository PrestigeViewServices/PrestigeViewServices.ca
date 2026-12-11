import Link from "next/link";
import { Download, ShieldCheck } from "lucide-react";
import { NotConfigured } from "@/components/admin/not-configured";
import { Badge, PageHeader, Panel, adminBtn } from "@/components/admin/page-header";
import { RoutesImport } from "@/components/admin/pass-advisor/routes-import";
import { NewRouteCard, RouteCard } from "@/components/admin/pass-advisor/routes-row";
import { NewWalkwayCard, WalkwayCard } from "@/components/admin/pass-advisor/routes-walkway-row";
import { TONE_GOOD, TONE_TODO } from "@/components/admin/pass-advisor/settings-field";
import { requireRole } from "@/lib/auth";
import { isDbReady, missingDbEnvVars } from "@/lib/db";
import { SCOUT_NAME, SCOUT_PATH } from "@/lib/pass-advisor/brand";
import { validateConfig } from "@/lib/pass-advisor/config-validate";
import { routeStops } from "@/lib/pass-advisor/defaults";
import { getConfig } from "@/lib/pass-advisor/server/store";
import { BREAKDOWN_SLOTS, routeTiming, walkwayTiming } from "@/lib/pass-advisor/settings-form";
import type { RouteTiming } from "@/lib/pass-advisor/settings-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Snow routes" };

/** "12 routes, 148 stops" for the line under a table's heading. */
function tally(routes: number, stops: number): string {
  return `${routes} ${routes === 1 ? "route" : "routes"}, ${stops} ${stops === 1 ? "stop" : "stops"}`;
}

/** How many routes in a table still run on a stand-in or have nothing filled in, as a badge. */
function OpenBadge({ timings }: { timings: RouteTiming[] }) {
  if (timings.length === 0) return null;
  const open = timings.filter((t) => t.basis === "stand_in" || t.basis === "empty").length;
  return open === 0 ? <Badge cls={TONE_GOOD}>All timed</Badge> : <Badge cls={TONE_TODO}>{open} to fill in</Badge>;
}

/**
 * The route table: how many stops each route has and how long it takes. The
 * plan times every pass from this table, so it is all editable here, one
 * route at a time, or all at once through a spreadsheet.
 */
export default async function RoutesPage() {
  await requireRole(["ultimate_admin", "admin", "manager"]);
  if (!isDbReady()) {
    return (
      <NotConfigured service="Database" reason={`${SCOUT_NAME} keeps its route table in Postgres.`} envVars={["DATABASE_URL"]} missing={missingDbEnvVars()} />
    );
  }
  const config = await getConfig();
  const problems = validateConfig(config);
  const normal = config.routes.filter((r) => !r.breakdown);
  const breakdown = config.routes.filter((r) => r.breakdown);
  const walkways = config.walkways.routes;
  const stopsOf = (list: typeof normal) => list.reduce((n, r) => n + routeStops(r), 0);
  const slots = `${BREAKDOWN_SLOTS.slice(0, -1).join(", ")} and ${BREAKDOWN_SLOTS[BREAKDOWN_SLOTS.length - 1]}`;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Routes"
        description="How many stops each route has and how long it takes. The plan times every pass from this table. Tap a route to change it."
        actions={
          <a href={`${SCOUT_PATH}/routes/export`} className={`${adminBtn.secondary} min-h-11`}>
            <Download className="h-4 w-4" />
            Download CSV
          </a>
        }
      />

      <p className="flex items-start gap-2.5 rounded-xl border border-sky-400/25 bg-sky-400/[0.06] px-4 py-3 text-[13.5px] leading-snug text-sky-100">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          Counts and times only. Never put a real address or a customer name on this page, not even in a route name: a route is a name you
          make up, a unit, how many stops and how many minutes.
        </span>
      </p>

      {problems.length > 0 && (
        <div role="alert" className="rounded-xl border border-rose-400/30 bg-rose-400/[0.07] px-4 py-3 text-[13.5px] leading-snug text-rose-100">
          <p className="font-semibold">
            The saved settings have {problems.length === 1 ? "a problem" : `${problems.length} problems`}. Until {problems.length === 1 ? "it is" : "they are"} fixed, a save on this page is refused.
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}

      <Panel
        title="Normal routes"
        subtitle={`An ordinary night, every unit running. ${tally(normal.length, stopsOf(normal))}.`}
        action={<OpenBadge timings={normal.map((r) => routeTiming(r, config))} />}
      >
        <div className="space-y-2.5">
          {normal.length === 0 && <p className="text-[13.5px] text-slate-400">No routes yet. Add the first one below, or import a spreadsheet.</p>}
          {normal.map((r) => (
            <RouteCard key={r.id} route={r} config={config} />
          ))}
          <NewRouteCard config={config} breakdown={false} />
        </div>
      </Panel>

      <Panel
        title="Breakdown routes"
        subtitle={`Used when a unit is marked down on Today. The slots are ${slots}. ${tally(breakdown.length, stopsOf(breakdown))}.`}
        action={<OpenBadge timings={breakdown.map((r) => routeTiming(r, config))} />}
      >
        <div className="space-y-2.5">
          {breakdown.length === 0 && (
            <p className="text-[13.5px] text-slate-400">No breakdown routes yet. Without them a breakdown replan cannot be timed.</p>
          )}
          {breakdown.map((r) => (
            <RouteCard key={r.id} route={r} config={config} />
          ))}
          <NewRouteCard config={config} breakdown />
        </div>
      </Panel>

      <Panel
        title="Walkway routes"
        subtitle={`The shovelling crew. ${tally(walkways.length, walkways.reduce((n, w) => n + w.stops, 0))}.`}
        action={<OpenBadge timings={walkways.map((w) => walkwayTiming(w))} />}
      >
        <div className="space-y-2.5">
          {walkways.length === 0 && <p className="text-[13.5px] text-slate-400">No walkway routes yet.</p>}
          {walkways.map((w) => (
            <WalkwayCard key={w.id} route={w} config={config} />
          ))}
          <NewWalkwayCard config={config} />
          <p className="text-[12.5px] leading-snug text-slate-500">
            Crew size, cost per hour and when the crew starts are in{" "}
            <Link href={`${SCOUT_PATH}/settings?open=walkways#walkways`} className="font-medium text-sky-300 underline-offset-2 hover:text-white hover:underline">
              Settings, Walkways
            </Link>
            .
          </p>
        </div>
      </Panel>

      <Panel title="Spreadsheet" subtitle="Download the table, edit it in Excel or Google Sheets, and import it back.">
        <RoutesImport routeCount={config.routes.length} />
      </Panel>
    </div>
  );
}
