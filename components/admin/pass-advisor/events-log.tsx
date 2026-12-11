import { passKindLabel } from "@/lib/pass-advisor/actual-form";
import { fmtDayTime, fmtDuration, MINUTE } from "@/lib/pass-advisor/time";
import { TOWNS } from "@/lib/pass-advisor/types";
import type { ActualLog, Config } from "@/lib/pass-advisor/types";
import { cm, money, townLabel } from "./events-bits";

/**
 * The saved "what was actually done" log, read only. Shown once an event is
 * closed, when the form is no longer offered.
 */
export function EventsLog({ actual, config, routeNames }: { actual: ActualLog; config: Config; routeNames: Record<string, string> }) {
  const tz = config.timezone;
  const timed = Object.entries(actual.routeMinutes);
  return (
    <div className="space-y-4 text-[13px]">
      <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
        {TOWNS.map((t) => (
          <Item key={`m-${t}`} label={`Measured, ${townLabel(config.towns, t)}`} value={cm(actual.measuredCm[t])} />
        ))}
        {TOWNS.map((t) => {
          const at = actual.goldPlatinumClearAt[t];
          return <Item key={`c-${t}`} label={`Gold and Platinum clear, ${townLabel(config.towns, t)}`} value={at == null ? "Not recorded" : fmtDayTime(at, tz)} />;
        })}
      </dl>

      <div>
        <h4 className="text-[12px] font-semibold uppercase tracking-[0.06em] text-slate-500">Passes that ran</h4>
        {actual.passes.length === 0 ? (
          <p className="mt-1 text-slate-400">None logged.</p>
        ) : (
          <ul className="mt-1.5 space-y-1.5">
            {actual.passes.map((p, i) => (
              <li key={i} className="rounded-md border border-white/[0.07] px-3 py-2 leading-snug">
                <p className="font-medium text-slate-100">
                  {townLabel(config.towns, p.town)}: {passKindLabel(p.kind)}
                </p>
                <p className="tabular-nums text-slate-300">
                  Rolled {fmtDayTime(p.rollAt, tz)}, finished {fmtDayTime(p.finishAt, tz)} ({fmtDuration((p.finishAt - p.rollAt) / MINUTE)})
                </p>
                <p className="text-slate-400">Units: {p.units.length > 0 ? p.units.join(", ") : "none ticked"}</p>
                {p.note && <p className="text-slate-400">{p.note}</p>}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <h4 className="text-[12px] font-semibold uppercase tracking-[0.06em] text-slate-500">Real route times</h4>
        {timed.length === 0 ? (
          <p className="mt-1 text-slate-400">No route was timed.</p>
        ) : (
          <ul className="mt-1 space-y-0.5 tabular-nums text-slate-300">
            {timed.map(([id, minutes]) => (
              <li key={id}>
                {routeNames[id] ?? id}: {fmtDuration(minutes)} ({minutes} minutes)
              </li>
            ))}
          </ul>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 lg:grid-cols-3">
        <Item label="Missed stops" value={String(actual.missedStops)} />
        <Item label="Complaints" value={String(actual.complaints)} />
        <Item label="Damage reports" value={String(actual.damage)} />
        <Item label="Salt applications" value={String(actual.saltApplications)} />
        <Item label="On-call revenue" value={money(actual.onCallRevenueCents)} />
        <Item label="Salt revenue" value={money(actual.saltRevenueCents)} />
      </dl>

      {actual.notes && (
        <div>
          <h4 className="text-[12px] font-semibold uppercase tracking-[0.06em] text-slate-500">Notes</h4>
          <p className="mt-1 whitespace-pre-wrap break-words text-slate-300">{actual.notes}</p>
        </div>
      )}
    </div>
  );
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11.5px] text-slate-500">{label}</dt>
      <dd className="break-words tabular-nums text-slate-200">{value}</dd>
    </div>
  );
}
