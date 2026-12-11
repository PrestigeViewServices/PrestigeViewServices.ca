import { mentionsMoney } from "./ai-shared";
import type { ScoutAppTown, ScoutAppView, ScoutRole, ScoutTownId } from "./app-contract";
import { SCOUT_NAME } from "./brand";
import type { ScoutView } from "./server/records";
import { nextEventStartAt } from "./run-shared";
import { explainSentences, isMoneyTalk, noDashes } from "./text";
import { MINUTE } from "./time";
import type { Flag, TownPlan } from "./types";
import { TOWNS } from "./types";
import { pullDueMinutes } from "./weather-parse";

/**
 * Scout in My PVS: what the app screen is handed. A pure mapping from the
 * stored Scout view (the same one the website's Today screen draws) to the
 * shared contract in app-contract.ts.
 *
 * What never crosses:
 *  - customer addresses, phone numbers or emails. Salt is sent as a count
 *    only (the plan itself never holds the salt list; it stays in the
 *    website's database);
 *  - money, unless the person asking is the owner ("admin"). That covers
 *    the words too: anyone else never gets the AI-written explanation (the AI
 *    writes from a fact sheet that has the event cost and can word money any
 *    way it likes), only the rule-written one with money lines left out, and
 *    setup notes about costs or prices are left out.
 *
 * Every line of text goes through noDashes, so the screen never shows an em
 * dash, and nothing here works out a plan number: every number comes from
 * the stored plan the rules engine made.
 *
 * Before Scout's first plan (view.run is null) both towns still come back,
 * as "STAND_DOWN" and "clear" with the headline "Scout has not made a plan
 * yet", so the screen can draw the same layout and say so. Money is then
 * null for everyone.
 */

const SHOVEL = "shovel:";
const LEVEL_ORDER: Record<Flag["level"], number> = { critical: 0, warn: 1, info: 2 };
const TOWN_NAMES: Record<ScoutTownId, string> = { petawawa: "Petawawa", pembroke: "Pembroke" };

/** The headline for a town when there is no plan yet. */
export const NO_PLAN_HEADLINE = `${SCOUT_NAME} has not made a plan yet`;

const t = (s: unknown): string => noDashes(typeof s === "string" ? s : "");
const tn = (s: unknown): string | null => (typeof s === "string" && s.trim() !== "" ? noDashes(s) : null);

/** Lines in order, each through noDashes, blanks and repeats left out. */
function lines(list: readonly unknown[]): string[] {
  const out: string[] = [];
  for (const raw of list) {
    const line = t(raw).trim();
    if (line !== "" && !out.includes(line)) out.push(line);
  }
  return out;
}

/** True when a line talks about money: a dollar amount, cents, a price, a fee, a cost, revenue or wages. */
export function talksMoney(line: string): boolean {
  return mentionsMoney(line) || isMoneyTalk(line);
}

/** Critical first, then warn, then info. Within a level the plan's own order is kept. */
export function sortFlags<T extends { level: Flag["level"] }>(flags: readonly T[]): T[] {
  return flags
    .map((f, i) => ({ f, i }))
    .sort((a, b) => (LEVEL_ORDER[a.f.level] ?? 3) - (LEVEL_ORDER[b.f.level] ?? 3) || a.i - b.i)
    .map((x) => x.f);
}

function emptyTown(town: ScoutTownId, name: string): ScoutAppTown {
  return {
    town,
    name,
    status: "STAND_DOWN",
    phase: "clear",
    headline: NO_PLAN_HEADLINE,
    statusReason: t(`There is no plan yet. Ask ${SCOUT_NAME} for a fresh plan to pull the weather and make the first one.`),
    event: null,
    tiers: [],
    passes: [],
    flags: [],
    salt: { recommended: false, customers: 0, applyAt: null, reason: "", slushClearBy: null },
    ridge: { cityPlowExpectedAt: null, returnPass: false, note: "" },
    walkways: [],
    onCallCapacity: 0,
    confidence: { score: 0, level: "low", reasons: [] },
  };
}

function appTown(p: TownPlan, name: string): ScoutAppTown {
  const e = p.event;
  return {
    town: p.town,
    name,
    status: p.status,
    phase: p.phase,
    headline: t(p.headline),
    statusReason: t(p.statusReason),
    event: e
      ? {
          startAt: e.startAt,
          endAt: e.endAt,
          ongoing: e.ongoing,
          cm: { low: e.totalCm.low, likely: e.totalCm.likely, high: e.totalCm.high },
          planCm: e.planCm,
          planBasis: t(e.planBasis),
          fallenCm: e.fallenCm,
          toGoCm: e.toGoCm,
          peakRateCmH: e.peakRateCmH,
          snowType: e.snowType,
          drift: e.wind.drift,
          freezingRainMm: e.ice.freezingRainMm,
          sourcesDisagree: e.disagree,
          measured: e.measured ? { cm: e.measured.cm, at: e.measured.at } : null,
        }
      : null,
    tiers: p.tiers.map((c) => ({ tier: c.tier, serviced: c.serviced, passes: c.passes, triggerCm: c.triggerCm, reason: t(c.reason) })),
    passes: p.passes.map((x) => ({
      id: x.id,
      kind: x.kind,
      label: t(x.label),
      reason: t(x.reason),
      reportAt: x.reportAt,
      rollAt: x.rollAt,
      finishAt: x.finishAt,
      deadlineAt: x.deadlineAt,
      late: x.late,
      lateByMin: x.lateByMin,
      done: x.done,
      units: x.units.map((u) => ({ unit: u.unit, rollAt: u.rollAt, finishAt: u.finishAt, routes: u.routes.map((r) => t(r.name)) })),
    })),
    flags: sortFlags(p.flags).map((f) => ({ level: f.level, code: f.code, text: t(f.text), why: t(f.why) })),
    // A count only. No customer list, ever.
    salt: {
      recommended: p.salt.recommended,
      customers: p.salt.customers,
      applyAt: p.salt.applyAt,
      reason: t(p.salt.reason),
      slushClearBy: p.salt.slushClearBy,
    },
    ridge: { cityPlowExpectedAt: p.ridge.cityPlowExpectedAt, returnPass: p.ridge.returnPass, note: t(p.ridge.note) },
    walkways: p.walkways.map((w) => ({
      name: t(w.name),
      serviced: w.serviced,
      startAt: w.startAt,
      finishAt: w.finishAt,
      stops: w.stops,
      reason: t(w.reason),
    })),
    onCallCapacity: p.onCallCapacity,
    confidence: { score: p.confidence.score, level: p.confidence.level, reasons: lines(p.confidence.reasons) },
  };
}

/**
 * True when the newest plan is older than the weather pull cadence in the
 * settings, or there is no plan yet. The same rule the website's Today
 * screen uses before it draws (app/admin/pass-advisor/page.tsx), so opening
 * Scout in the app freshens a stale plan exactly as opening it on the
 * website does.
 */
export function planIsStale(view: Pick<ScoutView, "run" | "config">, now: number): boolean {
  const run = view.run;
  if (!run) return true;
  const dueMinutes = pullDueMinutes(now, nextEventStartAt(run.plan, now), view.config);
  return now - run.createdAt > dueMinutes * MINUTE;
}

export function toAppView(view: ScoutView, opts: { role: ScoutRole; now: number; scoutUrl: string }): ScoutAppView {
  const { config, run } = view;
  const plan = run ? run.plan : null;
  // State (done passes, units down) lives on the open snow event, as on the website's Today screen.
  const storm = view.storm && view.storm.status === "open" ? view.storm : null;
  const townName = (town: ScoutTownId): string => t(config.towns[town]?.name) || TOWN_NAMES[town];

  const shiftWho = (who: string): string => {
    if (!who.startsWith(SHOVEL)) return t(who);
    const route = config.walkways.routes.find((r) => r.id === who.slice(SHOVEL.length));
    return route ? t(`Shovelling crew: ${route.name}`) : "Shovelling crew";
  };

  const owner = opts.role === "admin";
  // The plan in words. Only the owner gets the stored words (which the AI may have written, money and all). Anyone
  // else always gets the rule-written words, never the AI's, whatever they say: no word filter can catch every way
  // money can be put. The money filter on the rule-written lines is a second lock.
  const words: { explanation: string; by: "rules" | "ai" } = { explanation: "", by: "rules" };
  if (run) {
    if (owner) {
      words.explanation = t(run.words.explanation).trim();
      words.by = run.words.source === "ai" ? "ai" : "rules";
    } else {
      words.explanation = t(explainSentences(run.plan, config).filter((line) => !talksMoney(line)).join(" ")).trim();
    }
  }

  const published = storm != null && storm.dispatch != null && storm.publishedAt != null;

  return {
    madeAt: run ? run.createdAt : null,
    trigger: run ? run.trigger : null,
    timezone: config.timezone,
    scoutUrl: opts.scoutUrl,
    storm: storm
      ? {
          id: storm.id,
          label: t(storm.label),
          shadow: storm.shadow,
          published,
          version: storm.dispatch ? storm.dispatch.version : null,
          readBy: published ? view.acks.map((a) => ({ name: t(a.memberName), crew: t(a.crewName), at: a.at })) : [],
          crewTotal: view.crewTotal,
        }
      : null,
    shadowEventsLeft: view.shadow.remaining,
    down: [...(storm ? storm.state.down : plan ? plan.down : [])],
    units: config.units.map((u) => ({ id: u.id, town: u.town, label: t(u.model ? `${u.id} (${u.model})` : u.id) })),
    towns: TOWNS.map((town) => (plan ? appTown(plan.towns[town], townName(town)) : emptyTown(town, townName(town)))),
    // Only a change that matters, as the website's "What changed" box shows it.
    changes: run && run.change.material ? lines(run.change.lines) : [],
    explanation: words.explanation,
    explanationBy: words.by,
    crew: plan
      ? {
          shifts: plan.crew.shifts.map((s) => ({
            who: shiftWho(s.who),
            town: s.town,
            reportAt: s.reportAt,
            endAt: s.endAt,
            hours: s.hours,
            limitHours: s.limitHours,
            overLimit: s.overLimit,
          })),
          secondCrew: { needed: plan.crew.secondCrew.needed, reason: t(plan.crew.secondCrew.reason) },
        }
      : { shifts: [], secondCrew: { needed: false, reason: "" } },
    setup: lines([...view.configProblems, ...(plan ? plan.assumptions : [])]).filter((line) => owner || !talksMoney(line)),
    feeds: view.feeds.map((f) => ({ feed: f.feed, town: f.town, ok: f.ok, ageMinutes: f.ageMinutes })),
    measurements: view.measurements.map((m) => ({ town: m.town, cm: m.cm, at: m.at, by: tn(m.by), note: tn(m.note) })),
    money:
      owner && plan
        ? {
            totalCostCents: plan.money.totalCostCents,
            costPerContractDrivewayCents: plan.money.costPerContractDrivewayCents,
            netCents: plan.money.netCents,
            paysForItself: plan.money.paysForItself,
            verdict: t(plan.money.verdict),
            complete: plan.money.complete,
          }
        : null,
  };
}
