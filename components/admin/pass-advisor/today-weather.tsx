import type { ReactNode } from "react";
import { Badge, Panel } from "@/components/admin/page-header";
import { cmText, num, tone, when } from "@/components/admin/pass-advisor/today-shared";
import type { FeedHealth } from "@/lib/pass-advisor/server/records";
import { fmtDayTime, fmtDuration } from "@/lib/pass-advisor/time";
import { TOWNS } from "@/lib/pass-advisor/types";
import type {
  Config, Observation, OfficialForecast, Plan, SnowEvent, TownId, TownOutlook, WeatherAlert,
} from "@/lib/pass-advisor/types";

type Window = TownOutlook["windows"][number];

const WINDOW_LABEL: Record<Window["label"], string> = { next24: "Next 24 hours", next48: "24 to 48 hours" };

const SNOW_TYPE: Record<SnowEvent["snowType"], string> = { dry: "Dry powder", average: "Average", wet: "Wet and heavy" };

const DRIFT: Record<SnowEvent["wind"]["drift"], string> = {
  none: "No drifting expected",
  possible: "Drifting possible",
  likely: "Drifting likely",
};

const TREND: Record<SnowEvent["temp"]["trend"], string> = { falling: "Falling", steady: "Steady", rising: "Rising" };

const FEED_LABEL: Record<string, string> = {
  "open-meteo": "Forecast models",
  "eccc-citypage": "Environment Canada forecast",
  "eccc-alerts": "Environment Canada alerts",
  "eccc-swob": "Weather station",
};

const small = "text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500";

function temp(c: number | null): string {
  return c == null ? "not given" : `${num(c)}\u00b0C`;
}

/** "-12\u00b0C to -4\u00b0C", one value when only one is known, null when neither is. */
function tempRange(min: number | null, max: number | null): string | null {
  if (min == null && max == null) return null;
  if (min == null || max == null) return temp(min ?? max);
  return min === max ? temp(min) : `${temp(min)} to ${temp(max)}`;
}

function kph(v: number | null): string {
  return v == null ? "not given" : `${Math.round(v)} km/h`;
}

function mm(v: number): string {
  return `${num(v)} mm`;
}

/** "4 to 9 cm, likely 6.5", or "None" when the whole band is zero. */
function band(r: { low: number; likely: number; high: number }): string {
  if (r.high <= 0 && r.likely <= 0) return "None";
  return `${num(r.low)} to ${num(r.high)} cm, likely ${num(r.likely)}`;
}

/** An alert reads red when it is a warning, amber otherwise. */
function alertTone(a: WeatherAlert): string {
  return /warning|red/i.test(a.severity) ? tone.red : tone.amber;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className={small}>{label}</dt>
      <dd className="mt-0.5 text-[13.5px] leading-snug text-slate-200">{children}</dd>
    </div>
  );
}

function WindowCard({ w }: { w: Window }) {
  const range = tempRange(w.minC, w.maxC);
  return (
    <div className="rounded-md border border-white/[0.07] bg-white/[0.02] p-3">
      <p className={small}>{WINDOW_LABEL[w.label]}</p>
      <p className="mt-1 text-[15px] font-semibold text-white">Snow: {band(w.snowCm)}</p>
      <ul className="mt-1 space-y-0.5 text-[12.5px] text-slate-400">
        {w.freezingRainMm > 0 && <li className="text-amber-200">Freezing rain: {mm(w.freezingRainMm)}</li>}
        {w.rainMm > 0 && <li>Rain: {mm(w.rainMm)}</li>}
        {range && <li>Temperature: {range}</li>}
        {w.maxGustKph != null && <li>Gusts to {kph(w.maxGustKph)}</li>}
      </ul>
    </div>
  );
}

function EventFacts({ event, now, tz }: { event: SnowEvent; now: number; tz: string }) {
  const { wind, ice, temp: t, followUp } = event;
  const iceLines: string[] = [];
  if (ice.freezingRainMm > 0) {
    iceLines.push(
      `Freezing rain ${mm(ice.freezingRainMm)}${ice.freezingRainStartAt != null ? `, from ${when(ice.freezingRainStartAt, now, tz)}` : ""}${ice.freezingRainEndAt != null ? ` to ${when(ice.freezingRainEndAt, now, tz)}` : ""}`
    );
  }
  if (ice.icePelletsMm > 0) iceLines.push(`Ice pellets ${mm(ice.icePelletsMm)}`);
  if (ice.rainOnSnowMm > 0) iceLines.push(`Rain on new snow ${mm(ice.rainOnSnowMm)}`);
  if (ice.changeover) iceLines.push("Snow changes over to rain or freezing rain");

  return (
    <dl className="grid grid-cols-2 gap-x-3 gap-y-3 sm:grid-cols-3">
      <Fact label="Starts">{event.ongoing ? `Under way since ${when(event.startAt, now, tz)}` : when(event.startAt, now, tz)}</Fact>
      <Fact label="Ends">
        {when(event.endAt, now, tz)}
        <span className="block text-[12px] text-slate-500">{fmtDuration(event.durationHours * 60)} of snow</span>
      </Fact>
      <Fact label="Heaviest">
        {num(event.peakRateCmH)} cm an hour
        {event.peakAt != null && <span className="block text-[12px] text-slate-500">around {when(event.peakAt, now, tz)}</span>}
      </Fact>
      <Fact label="Snow type">
        {SNOW_TYPE[event.snowType]}
        {event.meanTempC != null && <span className="block text-[12px] text-slate-500">Mean {temp(event.meanTempC)}</span>}
      </Fact>
      <Fact label="Wind">
        {wind.maxGustKph != null ? `Gusts to ${kph(wind.maxGustKph)}` : `Wind ${kph(wind.maxWindKph)}`}
        <span className={wind.drift === "none" ? "block text-[12px] text-slate-500" : "block text-[12px] text-amber-200"}>
          {DRIFT[wind.drift]}
          {wind.windDropsAt != null ? `. Wind drops ${when(wind.windDropsAt, now, tz)}` : ""}
        </span>
      </Fact>
      <Fact label="Ice">
        {iceLines.length === 0 ? (
          "None expected"
        ) : (
          <span className="text-amber-200">
            {iceLines.map((line, i) => (
              <span key={i} className="block">
                {line}
              </span>
            ))}
          </span>
        )}
      </Fact>
      <Fact label="Temperature">
        {TREND[t.trend]}
        {tempRange(t.minC, t.maxC) && <span className="block text-[12px] text-slate-500">{tempRange(t.minC, t.maxC)}</span>}
        {t.flashFreezeAt != null && <span className="block text-[12px] text-amber-200">Flash freeze {when(t.flashFreezeAt, now, tz)}</span>}
        {t.refreezeAt != null && <span className="block text-[12px] text-amber-200">Refreeze {when(t.refreezeAt, now, tz)}</span>}
      </Fact>
      <Fact label="Follow-up snow">
        {followUp.chancePct}% chance
        {followUp.startAt != null && (
          <span className="block text-[12px] text-slate-500">
            {when(followUp.startAt, now, tz)}
            {followUp.cm != null ? `, about ${cmText(followUp.cm)}` : ""}
          </span>
        )}
      </Fact>
      <Fact label="So far">
        {cmText(event.fallenCm)} down, {cmText(event.toGoCm)} to come
        {event.measured && (
          <span className="block text-[12px] text-slate-500">
            Measured {cmText(event.measured.cm)} at {when(event.measured.at, now, tz)}
          </span>
        )}
      </Fact>
    </dl>
  );
}

function Sources({ event }: { event: SnowEvent }) {
  if (event.sources.length === 0) return null;
  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5">
        <p className={small}>Sources side by side</p>
        <Badge cls={event.disagree ? tone.amber : tone.slate}>
          {event.disagree ? `Sources disagree by ${cmText(event.spreadCm)}` : "Sources agree"}
        </Badge>
      </div>
      <ul className="mt-1.5 grid grid-cols-2 gap-2">
        {event.sources.map((s) => (
          <li key={s.source} className="rounded-md border border-white/[0.07] bg-white/[0.02] px-3 py-2">
            <p className="text-[18px] font-semibold tabular-nums text-white">{cmText(s.totalCm)}</p>
            <p className="text-[12px] leading-snug text-slate-400">{s.label}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Official({ official, tz }: { official: OfficialForecast | null; tz: string }) {
  if (!official || official.periods.length === 0) {
    return <p className="text-[12.5px] text-slate-500">Environment Canada's forecast text is not in yet.</p>;
  }
  return (
    <details>
      <summary className="flex min-h-[44px] cursor-pointer flex-wrap items-center gap-x-2 text-[13px] font-medium text-slate-300 hover:text-white">
        <span>Environment Canada's own forecast</span>
        {official.issuedAt != null && <span className="font-normal text-slate-500">issued {fmtDayTime(official.issuedAt, tz)}</span>}
      </summary>
      <dl className="space-y-2 pb-1">
        {official.periods.map((p, i) => (
          <div key={i}>
            <dt className="text-[12.5px] font-semibold text-slate-200">{p.name}</dt>
            <dd className="text-[13px] leading-snug text-slate-400">{p.text}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

function Station({ observation, now, tz }: { observation: Observation | null; now: number; tz: string }) {
  if (!observation) return <p className="text-[12.5px] text-slate-500">No station reading yet.</p>;
  const parts: string[] = [];
  if (observation.tempC != null) parts.push(temp(observation.tempC));
  if (observation.windKph != null) parts.push(`wind ${kph(observation.windKph)}`);
  if (observation.gustKph != null) parts.push(`gusts ${kph(observation.gustKph)}`);
  if (observation.snowDepthCm != null) parts.push(`${cmText(observation.snowDepthCm)} of snow on the ground`);
  return (
    <p className="text-[13px] leading-snug text-slate-300">
      <span className="font-semibold text-white">{observation.station}</span> at {when(observation.at, now, tz)}:{" "}
      {parts.length > 0 ? parts.join(", ") : "no values reported"}.
    </p>
  );
}

function Feeds({ feeds, config }: { feeds: FeedHealth[]; config: Config }) {
  if (feeds.length === 0) return <p className="text-[12.5px] text-slate-500">No weather has been pulled yet.</p>;
  return (
    <ul className="divide-y divide-white/[0.05]">
      {feeds.map((f) => (
        <li key={`${f.feed}:${f.town}`} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
          <span className="min-w-0 text-[13px] text-slate-200">
            {FEED_LABEL[f.feed] ?? f.feed}
            {f.town !== "all" && <span className="text-slate-500">, {config.towns[f.town].name}</span>}
          </span>
          <span className="flex items-center gap-2">
            <span className="text-[12px] tabular-nums text-slate-500">{fmtDuration(f.ageMinutes)} ago</span>
            <Badge cls={f.ok ? tone.green : tone.red}>{f.ok ? "OK" : "Failed"}</Badge>
          </span>
          {!f.ok && f.error && <span className="w-full text-[12px] leading-snug text-rose-200">{f.error}</span>}
        </li>
      ))}
    </ul>
  );
}

/**
 * Block 14: the weather behind the call. Per town: the next 24 and 24 to 48
 * hours, alerts in force, the facts of the event being planned, each source's
 * own total, and Environment Canada's forecast in its own words. Then the
 * latest station reading and how each weather feed is doing.
 */
export function TodayWeather({
  outlooks,
  plan,
  official,
  observation,
  feeds,
  config,
  now,
}: {
  outlooks: Record<TownId, TownOutlook>;
  /** The plan, for the event each town's call is built on. */
  plan: Plan;
  official: Record<TownId, OfficialForecast | null>;
  observation: Observation | null;
  feeds: FeedHealth[];
  config: Config;
  now: number;
}) {
  const tz = config.timezone;
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        {TOWNS.map((town) => {
          const outlook = outlooks[town];
          const event = plan.towns[town].event ?? outlook.events[0] ?? null;
          return (
            <Panel key={town} title={`Weather: ${config.towns[town].name}`}>
              <div className="space-y-4">
                {outlook.alerts.length > 0 && (
                  <ul className="space-y-2">
                    {outlook.alerts.map((a, i) => (
                      <li key={i} className={`rounded-md border px-3 py-2 ${alertTone(a)}`}>
                        <p className="text-[13.5px] font-semibold leading-snug">{a.headline}</p>
                        <p className="mt-0.5 text-[12px] opacity-80">
                          {a.severity}
                          {a.onsetAt != null ? `, from ${when(a.onsetAt, now, tz)}` : ""}
                          {a.expiresAt != null ? `, until ${when(a.expiresAt, now, tz)}` : ""}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="grid gap-2 sm:grid-cols-2">
                  {outlook.windows.map((w) => (
                    <WindowCard key={w.label} w={w} />
                  ))}
                </div>

                {event ? (
                  <>
                    <EventFacts event={event} now={now} tz={tz} />
                    <Sources event={event} />
                  </>
                ) : (
                  <p className="text-[13px] text-slate-400">No snow event inside the next {config.rules.horizonHours} hours.</p>
                )}

                {outlook.standaloneIce && (
                  <p className="rounded-md border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-[13px] leading-snug text-amber-100">
                    Freezing rain without snow: {mm(outlook.standaloneIce.freezingRainMm)}
                    {outlook.standaloneIce.startAt != null ? `, from ${when(outlook.standaloneIce.startAt, now, tz)}` : ""}
                    {outlook.standaloneIce.refreezeAt != null ? `. Refreeze ${when(outlook.standaloneIce.refreezeAt, now, tz)}` : ""}.
                  </p>
                )}

                {outlook.missingSecondOpinion && (
                  <p className="text-[12.5px] leading-snug text-amber-200">
                    The second opinion is missing, so this rests on one source and the range is wider.
                  </p>
                )}

                {outlook.sourcesUsed.length > 0 && (
                  <p className="text-[12px] leading-snug text-slate-500">
                    Used: {outlook.sourcesUsed.map((s) => `${s.label} (${fmtDuration(s.ageMinutes)} old)`).join(", ")}.
                  </p>
                )}

                <Official official={official[town] ?? null} tz={tz} />
              </div>
            </Panel>
          );
        })}
      </div>

      <Panel title="Station and weather feeds">
        <div className="space-y-3">
          <Station observation={observation} now={now} tz={tz} />
          <Feeds feeds={feeds} config={config} />
        </div>
      </Panel>
    </div>
  );
}
