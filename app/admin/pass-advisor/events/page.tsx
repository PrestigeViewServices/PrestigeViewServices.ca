import Link from "next/link";
import { ChevronRight, CloudSnow } from "lucide-react";
import { NotConfigured } from "@/components/admin/not-configured";
import { PageHeader, Panel } from "@/components/admin/page-header";
import { SCOUT_ROLES, StormBadges, cm, townLabel } from "@/components/admin/pass-advisor/events-bits";
import { requireRole } from "@/lib/auth";
import { isDbReady, missingDbEnvVars } from "@/lib/db";
import { SCOUT_NAME, SCOUT_PATH } from "@/lib/pass-advisor/brand";
import { shadowState } from "@/lib/pass-advisor/learning";
import { getConfig, listStorms } from "@/lib/pass-advisor/server/store";
import { fmtDayTime } from "@/lib/pass-advisor/time";
import { TOWNS } from "@/lib/pass-advisor/types";

export const dynamic = "force-dynamic";
export const metadata = { title: "Snow events" };

/** How many storms the list shows. A season is far fewer than this. */
const LIST_SIZE = 100;

/**
 * Every snow event Scout has opened, newest first. An event is opened by
 * Scout itself when the forecast reaches a trigger; this page is where the
 * dispatcher goes afterwards to log what was really done and close it.
 */
export default async function EventsPage() {
  await requireRole([...SCOUT_ROLES]);
  if (!isDbReady()) {
    return (
      <NotConfigured service="Database" reason={`${SCOUT_NAME} keeps its snow events in Postgres.`} envVars={["DATABASE_URL"]} missing={missingDbEnvVars()} />
    );
  }
  const [config, list] = await Promise.all([getConfig(), listStorms(LIST_SIZE)]);
  const storms = [...list].sort((a, b) => b.startAt - a.startAt);
  const tz = config.timezone;
  const closed = storms.filter((s) => s.status === "closed").length;
  const shadow = shadowState(closed, config);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Events"
        description="Each snow event, newest first. After an event: open it, log what was actually done, then close it."
      />

      {shadow.shadow && (
        <p className="rounded-xl border border-amber-400/30 bg-amber-400/[0.07] px-4 py-3 text-[13.5px] leading-snug text-amber-100">
          Shadow mode: {SCOUT_NAME} plans, you log what was really done, and nothing is sent to crews.{" "}
          {shadow.remaining} more {shadow.remaining === 1 ? "event" : "events"} to close before a plan can be approved and published.
        </p>
      )}

      {storms.length === 0 ? (
        <Panel>
          <div className="flex flex-col items-center gap-2 py-8 text-center">
            <CloudSnow className="h-6 w-6 text-slate-600" />
            <p className="text-[14px] text-slate-300">No snow events yet.</p>
            <p className="max-w-md text-[12.5px] leading-snug text-slate-500">
              {SCOUT_NAME} opens an event by itself when the forecast for a town reaches a service trigger. It will show here, and this is where you log what was actually done and close it.
            </p>
            <Link href={SCOUT_PATH} className="mt-2 inline-flex min-h-11 items-center text-[13px] font-medium text-sky-300 hover:text-white">
              Back to Today
            </Link>
          </div>
        </Panel>
      ) : (
        <ul className="space-y-3">
          {storms.map((s) => (
            <li key={s.id}>
              <Link
                href={`${SCOUT_PATH}/events/${s.id}`}
                className="flex min-h-11 items-center gap-3 rounded-xl border border-white/[0.07] bg-[#0E1322] p-4 transition-colors hover:border-white/20"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[15px] font-semibold text-white">{s.label}</h2>
                    <StormBadges storm={s} />
                  </div>
                  <p className="mt-1 text-[12.5px] tabular-nums text-slate-400">
                    Snow from {fmtDayTime(s.startAt, tz)} to {fmtDayTime(s.endAt, tz)}
                    {s.closedAt != null && `. Closed ${fmtDayTime(s.closedAt, tz)}`}
                  </p>
                  {s.status === "closed" && s.review ? (
                    <ul className="mt-1.5 space-y-0.5 text-[13px] tabular-nums text-slate-300">
                      {TOWNS.map((t) => {
                        const forecast = s.review?.forecastCm[t] ?? null;
                        const measured = s.review?.measuredCm[t] ?? null;
                        if (forecast == null && measured == null) return null;
                        return (
                          <li key={t}>
                            {townLabel(config.towns, t)}: planned on {cm(forecast)}, measured {cm(measured)}
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="mt-1.5 text-[13px] text-slate-300">
                      {s.status === "closed"
                        ? "Closed."
                        : s.actual
                          ? "The log is saved. Close the event to see the review."
                          : "Waiting for the log of what was actually done."}
                    </p>
                  )}
                </div>
                <ChevronRight className="h-5 w-5 shrink-0 text-slate-500" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
