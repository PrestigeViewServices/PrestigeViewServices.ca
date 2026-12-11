import Link from "next/link";
import { ClipboardCheck } from "lucide-react";
import { NotConfigured } from "@/components/admin/not-configured";
import { Badge, PageHeader, Panel, td, th } from "@/components/admin/page-header";
import { SCOUT_ROLES, Stat, TONE, clockWords, cm, money, townLabel } from "@/components/admin/pass-advisor/events-bits";
import { requireRole } from "@/lib/auth";
import { isDbReady, missingDbEnvVars } from "@/lib/db";
import { SCOUT_NAME, SCOUT_PATH } from "@/lib/pass-advisor/brand";
import { getConfig, seasonView } from "@/lib/pass-advisor/server/store";
import type { StormRecord } from "@/lib/pass-advisor/server/records";
import { fmtDay } from "@/lib/pass-advisor/time";
import { TOWNS } from "@/lib/pass-advisor/types";
import type { Config, EventReview } from "@/lib/pass-advisor/types";

export const dynamic = "force-dynamic";
export const metadata = { title: "Snow scorecard" };

/** A closed storm that has both halves the scorecard counts: the log and the review. */
type Scored = StormRecord & { review: EventReview };

/** "Planned on 8 cm, measured 6.5 cm" for each town that had a number, one line per town. */
function ForecastLines({ review, config }: { review: EventReview; config: Config }) {
  const towns = TOWNS.filter((t) => review.forecastCm[t] != null || review.measuredCm[t] != null);
  if (towns.length === 0) return <span className="text-slate-500">Nothing forecast or measured</span>;
  return (
    <ul className="space-y-0.5 tabular-nums">
      {towns.map((t) => (
        <li key={t}>
          {townLabel(config.towns, t)}: planned on {cm(review.forecastCm[t])}, measured {cm(review.measuredCm[t])}
        </li>
      ))}
    </ul>
  );
}

/** Whether Gold and Platinum made the morning deadline, one badge per town. */
function DeadlineBadges({ review, config }: { review: EventReview; config: Config }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {TOWNS.map((t) => {
        const made = review.goldPlatinumBy7[t];
        const name = townLabel(config.towns, t);
        return (
          <Badge key={t} cls={made == null ? TONE.calm : made ? TONE.good : TONE.go}>
            {name}: {made == null ? "not recorded" : made ? "on time" : "late"}
          </Badge>
        );
      })}
    </div>
  );
}

/**
 * The season scorecard: how often Gold and Platinum were clear by the morning
 * deadline, how close the forecast was, and what an event cost and brought in.
 * Every number comes from events the dispatcher has logged and closed.
 */
export default async function ScorecardPage() {
  await requireRole([...SCOUT_ROLES]);
  if (!isDbReady()) {
    return (
      <NotConfigured service="Database" reason={`${SCOUT_NAME} keeps its snow events in Postgres.`} envVars={["DATABASE_URL"]} missing={missingDbEnvVars()} />
    );
  }
  const [config, season] = await Promise.all([getConfig(), seasonView()]);
  const tz = config.timezone;
  const deadline = clockWords(config.rules.clearBy);
  const card = season?.scorecard ?? null;
  const all = season?.storms ?? [];
  const scored = all.filter((s): s is Scored => s.status === "closed" && s.review != null && s.actual != null);
  const openCount = all.filter((s) => s.status === "open").length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Scorecard"
        description="The season so far. Every number here comes from events you have logged and closed."
      />

      {!card || scored.length === 0 ? (
        <Panel>
          <div className="flex flex-col items-center gap-2 py-8 text-center">
            <ClipboardCheck className="h-6 w-6 text-slate-600" />
            <p className="text-[14px] text-slate-300">No closed events yet.</p>
            <p className="max-w-md text-[12.5px] leading-snug text-slate-500">
              After the first event is logged and closed, this page shows how often Gold and Platinum were clear by {deadline}, how close the
              forecast was to what was measured, and the cost and revenue per event.
            </p>
            {openCount > 0 && (
              <Link href={`${SCOUT_PATH}/events`} className="mt-2 inline-flex min-h-11 items-center text-[13px] font-medium text-sky-300 hover:text-white">
                {openCount === 1 ? "1 event is open. Log it and close it" : `${openCount} events are open. Log them and close them`}
              </Link>
            )}
          </div>
        </Panel>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat
              label={`Gold and Platinum clear by ${deadline}`}
              value={card.clearBy7Pct == null ? "No data yet" : `${card.clearBy7Pct}%`}
              hint="Counted once per town per event, where the time the last Gold or Platinum driveway was cleared was logged."
            />
            <Stat
              label="Forecast accuracy"
              value={card.forecastMaeCm == null ? "No data yet" : `${cm(card.forecastMaeCm)} off`}
              hint="The average gap between the snowfall the plan used and what was measured. Smaller is better."
            />
            <Stat label="Cost per event" value={money(card.avgCostCents)} hint="The average planned cost: operators, fuel, shovelling and salt, priced from the settings." />
            <Stat label="Revenue per event" value={money(card.avgRevenueCents)} hint="The average on-call and salt revenue that was logged." />
            <Stat label="Events closed" value={card.events} />
            <Stat label="Missed stops" value={card.missedStops} hint="All closed events together" />
            <Stat label="Complaints" value={card.complaints} hint="All closed events together" />
            <Stat label="Damage reports" value={card.damage} hint="All closed events together" />
          </div>

          {/* Phone and tablet: one card per event. */}
          <ul className="space-y-3 lg:hidden">
            {scored.map((s) => (
              <li key={s.id} className="rounded-xl border border-white/[0.07] bg-[#0E1322] p-4">
                <Link href={`${SCOUT_PATH}/events/${s.id}`} className="inline-flex min-h-11 items-center text-[15px] font-semibold text-white hover:text-sky-200">
                  {s.label}
                </Link>
                <p className="text-[12.5px] text-slate-400">
                  {fmtDay(s.startAt, tz)}
                  {s.shadow ? ". Shadow mode" : ""}
                </p>
                <div className="mt-2 space-y-2 text-[13px] text-slate-200">
                  <ForecastLines review={s.review} config={config} />
                  <DeadlineBadges review={s.review} config={config} />
                  <p className="tabular-nums">
                    Cost {money(s.review.costCents)}, revenue {money(s.review.revenueCents)}
                  </p>
                  <p className="tabular-nums text-slate-400">
                    Missed stops {s.actual?.missedStops ?? 0}, complaints {s.actual?.complaints ?? 0}, damage {s.actual?.damage ?? 0}
                  </p>
                </div>
              </li>
            ))}
          </ul>

          {/* Laptop: the same events as a table. */}
          <Panel title="Event by event" subtitle="Newest first" className="hidden lg:block" bodyClassName="p-0">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-white/[0.06]">
                    <th className={th}>Event</th>
                    <th className={th}>Forecast against measured</th>
                    <th className={th}>Clear by {deadline}</th>
                    <th className={`${th} text-right`}>Cost</th>
                    <th className={`${th} text-right`}>Revenue</th>
                    <th className={`${th} text-right`}>Missed</th>
                    <th className={`${th} text-right`}>Complaints</th>
                    <th className={`${th} text-right`}>Damage</th>
                  </tr>
                </thead>
                <tbody>
                  {scored.map((s) => (
                    <tr key={s.id} className="border-b border-white/[0.04] last:border-0">
                      <td className={td}>
                        <Link href={`${SCOUT_PATH}/events/${s.id}`} className="font-medium text-white hover:text-sky-200">
                          {s.label}
                        </Link>
                        <p className="text-[12px] text-slate-500">
                          {fmtDay(s.startAt, tz)}
                          {s.shadow ? ". Shadow mode" : ""}
                        </p>
                      </td>
                      <td className={`${td} text-slate-200`}>
                        <ForecastLines review={s.review} config={config} />
                      </td>
                      <td className={td}>
                        <DeadlineBadges review={s.review} config={config} />
                      </td>
                      <td className={`${td} text-right tabular-nums text-slate-200`}>{money(s.review.costCents)}</td>
                      <td className={`${td} text-right tabular-nums text-slate-200`}>{money(s.review.revenueCents)}</td>
                      <td className={`${td} text-right tabular-nums text-slate-200`}>{s.actual?.missedStops ?? 0}</td>
                      <td className={`${td} text-right tabular-nums text-slate-200`}>{s.actual?.complaints ?? 0}</td>
                      <td className={`${td} text-right tabular-nums text-slate-200`}>{s.actual?.damage ?? 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}
