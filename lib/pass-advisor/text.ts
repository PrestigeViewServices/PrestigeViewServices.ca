import type { Config, Flag, Phase, PlannedPass, Plan, Range, RouteSet, SnowEvent, SnowType, Status, Tier, TierCall, TownId, TownOutlook, TownPlan } from "./types";
import { TIERS, TOWNS } from "./types";
import { addDays, fmtDay, fmtDayTime, fmtDuration, fmtTime, hhmm, inLocalWindow, localParts, localYmd, nextLocal } from "./time";

/**
 * Every word Scout shows, written by rules from a finished Plan.
 *
 * The AI layer only rephrases what is built here. When the AI is down, slow,
 * or caught inventing a number by `checkAiText`, these are the words people
 * read. Nothing in this file decides anything: it only puts the plan into
 * plain English for a dispatcher, an operator in a cab, or a customer.
 *
 * No em dashes or en dashes ever leave this file: every output goes through
 * `noDashes`.
 */

export type DispatchSection = { title: string; lines: string[] };
export type DispatchOpts = {
  outlooks: Record<TownId, TownOutlook>;
  /** Salt add-on stops by town, already formatted by the caller (address lines). Shown only inside the app and on the crew sheet. */
  saltList?: Record<TownId, string[]>;
  /** "SHADOW MODE" banner when true. */
  shadow?: boolean;
  /**
   * Only for an office copy of `dispatchText`. The crews read the group chat,
   * so by default that text carries no Money section and no dollar amounts.
   * `dispatchSections` always returns Money as a section for the office screen.
   */
  includeMoney?: boolean;
};

// ---------------------------------------------------------------------------
// Small formatters. The fact sheet and the dispatch use the same ones, so a
// number always reads the same way wherever it appears.
// ---------------------------------------------------------------------------

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** One decimal at most, and never "-0". */
const n1 = (n: number): string => {
  const r = Math.round(n * 10) / 10;
  return String(r === 0 ? 0 : r);
};
const whole = (n: number): string => {
  const r = Math.round(n);
  return String(r === 0 ? 0 : r);
};
const cm = (n: number) => `${n1(n)} cm`;
const mm = (n: number) => `${n1(n)} mm`;
const deg = (n: number) => `${whole(n)} C`;
const kph = (n: number) => `${whole(n)} km/h`;
const hoursOf = (n: number) => `${n1(n)} ${n1(n) === "1" ? "hour" : "hours"}`;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const yesNo = (b: boolean) => (b ? "yes" : "no");

/** "$1,250" or "$1,234.50". */
function money(cents: number): string {
  const abs = Math.abs(Math.round(cents));
  const dollars = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const rest = abs % 100;
  return `${cents < 0 ? "-" : ""}$${dollars}${rest === 0 ? "" : `.${String(rest).padStart(2, "0")}`}`;
}

/** "A", "A and B", "A, B and C". */
function listOf(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** One line, single spaces. Engine sentences arrive as one line, this makes sure of it. */
const tidy = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
/**
 * A tidy line that ends like a sentence. The closing period is added only when
 * the text does not already end in one, so a sentence that ends on a time
 * ("... about Wed 5:30 a.m.") never gets a second period. Every sentence this
 * file writes is closed here, never with a "." typed after a value.
 */
function sentence(s: string | null | undefined): string {
  const t = tidy(s).replace(/([^.])\.\.$/, "$1.");
  if (t === "") return "";
  return /[.!?]$/.test(t) ? t : `${t}.`;
}

const weekday = (t: number, tz: string) => fmtDay(t, tz).split(" ")[0];
/** "Wed 2:35 a.m." */
const dayTime = (t: number, tz: string) => `${weekday(t, tz)} ${fmtTime(t, tz)}`;
/** "Wed 2:35 a.m. to 6:25 a.m.", with the second day named only when it differs. */
function span(a: number, b: number, tz: string): string {
  return localYmd(a, tz) === localYmd(b, tz) ? `${dayTime(a, tz)} to ${fmtTime(b, tz)}` : `${dayTime(a, tz)} to ${dayTime(b, tz)}`;
}
/** A settings clock ("07:00") the way people say it ("7:00 a.m."). */
function clock12(clock: string): string {
  const m = hhmm(clock);
  const h = Math.floor(m / 60);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m % 60).padStart(2, "0")} ${h < 12 ? "a.m." : "p.m."}`;
}

const STATUS_WORD: Record<Status, string> = { GO: "GO", STANDBY: "STANDBY", STAND_DOWN: "STAND DOWN" };
const PHASE_WORD: Record<Phase, string> = { happening: "snow under way", imminent: "starts soon", watch: "on watch", clear: "no snow event" };
const SNOW_WORD: Record<SnowType, string> = { dry: "dry powder", average: "average", wet: "wet and heavy" };
const DRIFT_WORD: Record<SnowEvent["wind"]["drift"], string> = { none: "no drifting expected", possible: "drifting possible", likely: "drifting likely" };
const LEVEL_WORD: Record<Flag["level"], string> = { critical: "CRITICAL", warn: "WARNING", info: "NOTE" };
const LEVEL_RANK: Record<Flag["level"], number> = { critical: 0, warn: 1, info: 2 };
const CAUSE_WORD: Record<string, string> = { freezing_rain: "freezing rain", rain_on_snow: "rain on new snow", refreeze: "a refreeze", flash_freeze: "a flash freeze" };
const FULL_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const townName = (town: TownId, config: Config) => config.towns[town]?.name ?? cap(town);
const tierNames = (tiers: Tier[]) => listOf(tiers.map(cap));
const activeTowns = (plan: Plan): TownId[] => TOWNS.filter((t) => plan.towns[t] && plan.towns[t].status !== "STAND_DOWN");
const openPasses = (tp: TownPlan): PlannedPass[] => tp.passes.filter((p) => !p.done);
/** Towns with a salt call. Ice without snow can call for salt in a town that is on STAND DOWN for plowing. */
const saltTowns = (plan: Plan): TownId[] => TOWNS.filter((t) => plan.towns[t] && plan.towns[t].salt.recommended);

/**
 * The engine's headline may open with the town and the status word ("Petawawa
 * GO: 6 cm."). The dispatch already prints both, so say them once.
 */
function stripStatus(headline: string, town = ""): string {
  let rest = tidy(headline);
  if (town !== "" && rest.toLowerCase().startsWith(`${town.toLowerCase()} `)) {
    const afterTown = rest.slice(town.length + 1);
    if (/^(GO|STANDBY|STAND[ _]DOWN)\b/i.test(afterTown)) rest = afterTown;
  }
  return cap(rest.replace(/^(GO|STANDBY|STAND[ _]DOWN)\b\s*[:.,]?\s*/i, ""));
}

function snowRange(r: Range): string {
  if (r.high <= 0 && r.likely <= 0) return "no snow";
  if (n1(r.low) === n1(r.high)) return `${cm(r.likely)} of snow`;
  return `${n1(r.low)} to ${n1(r.high)} cm of snow, likely ${cm(r.likely)}`;
}

/** Flags worth showing: everything from a town that is not standing down, and only warnings or worse from one that is. Critical first. */
function shownFlags(plan: Plan): Flag[] {
  const out: Flag[] = [];
  const seen = new Set<string>();
  for (const town of TOWNS) {
    const tp = plan.towns[town];
    if (!tp) continue;
    for (const f of tp.flags) {
      if (tp.status === "STAND_DOWN" && f.level === "info") continue;
      const key = `${f.code}|${f.town ?? town}|${f.text}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ ...f, town: f.town ?? town });
    }
  }
  return out.map((f, i) => ({ f, i })).sort((a, b) => LEVEL_RANK[a.f.level] - LEVEL_RANK[b.f.level] || a.i - b.i).map((x) => x.f);
}

// ---------------------------------------------------------------------------
// noDashes
// ---------------------------------------------------------------------------

const DASHES = "‒–—―⸺⸻﹘";
const HYPHEN_LIKE = /[‐‑−﹣－]/g;
const DASH_RUN = new RegExp(`([ \\t]*)([${DASHES}]+)([ \\t]*)`, "g");

/**
 * Take every em dash and en dash out of a text. Between numbers a dash
 * becomes "to" ("5 to 10 cm"), a dash used as a pause becomes a comma, a dash
 * used as a minus sign or inside a compound word becomes a plain hyphen.
 */
export function noDashes(s: string): string {
  if (typeof s !== "string" || s === "") return "";
  const out = s.replace(HYPHEN_LIKE, "-").replace(DASH_RUN, (match: string, lead: string, dash: string, trail: string, offset: number, all: string) => {
    const before = all.slice(Math.max(0, offset - 14), offset);
    const after = all.slice(offset + match.length, offset + match.length + 2);
    const lineStart = /(^|\n)[ \t]*$/.test(all.slice(0, offset));
    if (lineStart) return `${lead}- `;
    const numberAfter = /^\$?\d/.test(after);
    // "5–10", "5 cm – 10 cm", "$30–$50": a range.
    if (numberAfter && /\d ?[a-zA-Z%$/.]{0,6}$/.test(before) && !/\b(to|and|or|of|at|by|from|than)$/i.test(before)) return " to ";
    // " –5 C": the dash is a minus sign.
    if (numberAfter && trail === "" && (lead !== "" || /[(\[]$/.test(before))) return `${lead}-`;
    if (lead !== "" || trail !== "") return ", ";
    // Unspaced between words: an en dash joins a compound, an em dash is a pause.
    return dash.includes("—") || dash.includes("―") ? ", " : "-";
  });
  // Tidy what the swap can leave behind, and a sentence that ends on "a.m." or "p.m." keeps one period, not two.
  return out.replace(/,[ \t]*,/g, ",").replace(/,[ \t]*([.;:!?])/g, "$1").replace(/\b([ap]\.m\.)\.(?!\.)/g, "$1");
}

const clean = (lines: string[]): string[] => lines.map((l) => noDashes(l)).filter((l) => l.trim() !== "");

// ---------------------------------------------------------------------------
// Safety notes
// ---------------------------------------------------------------------------

/**
 * What the crew should watch for on this event. Built only from the plan and
 * the settings: every number in a note is a number from one of those.
 */
export function safetyNotes(plan: Plan, config: Config): string[] {
  const tz = config.timezone;
  const working = TOWNS.filter((t) => plan.towns[t] && openPasses(plan.towns[t]).length > 0);
  const salting = saltTowns(plan);
  const out: string[] = [];
  if (working.length === 0 && salting.length === 0) return out;

  const names = (towns: TownId[]) => listOf(towns.map((t) => townName(t, config)));
  const hasFlag = (town: TownId, code: string) => plan.towns[town].flags.some((f) => f.code === code);
  const eventOf = (town: TownId) => plan.towns[town].event;

  // Drifting and low visibility
  const drifting = working.filter((t) => hasFlag(t, "DRIFT") || (eventOf(t)?.wind.drift ?? "none") !== "none");
  if (drifting.length > 0) {
    const gusts = drifting.map((t) => eventOf(t)?.wind.maxGustKph).filter((g): g is number => g != null);
    const gustText = gusts.length > 0 ? `, with gusts to ${kph(Math.max(...gusts))}` : "";
    out.push(`Drifting snow and low visibility in ${names(drifting)}${gustText}. Slow down in open stretches, keep lights and beacon on, and watch for drifts across driveways.`);
  }

  // Freezing rain and ice under foot
  const icy = [...new Set([...working, ...salting])].filter((t) => {
    const e = eventOf(t);
    const causes = plan.towns[t].salt.causes;
    return (e != null && e.ice.freezingRainMm > 0) || causes.includes("freezing_rain") || causes.includes("flash_freeze") || causes.includes("refreeze");
  });
  if (icy.length > 0) {
    const freezingRain = icy.some((t) => (eventOf(t)?.ice.freezingRainMm ?? 0) > 0 || plan.towns[t].salt.causes.includes("freezing_rain"));
    out.push(`${freezingRain ? "Freezing rain" : "Ice after a freeze"} in ${names(icy)}: the footing is slick, often under fresh snow. Wear ice grips, climb in and out slowly holding the handles, and leave extra room to stop.`);
  }

  // Wet heavy snow
  const wet = working.filter((t) => eventOf(t)?.snowType === "wet");
  if (wet.length > 0) {
    out.push(`Wet heavy snow in ${names(wet)}: take smaller bites and clear the chute often. Stop the blower and the engine before you clear a plugged chute, and use the clearing tool, never a hand.`);
  }

  // Night work
  const night = working.filter((t) =>
    openPasses(plan.towns[t]).some((p) => p.kind === "night" || [p.reportAt, p.rollAt, p.finishAt].some((at) =>
      inLocalWindow(at, config.rules.nightWindow.start, config.rules.nightWindow.end, tz) || inLocalWindow(at, config.rules.quietHours.start, config.rules.quietHours.end, tz))),
  );
  if (night.length > 0) {
    out.push("Night work: wear reflective gear every time you step out, keep beacon and work lights on, and watch for people, pets and parked cars.");
  }

  // Fatigue
  const followUps = working.filter((t) => hasFlag(t, "FATIGUE") || eventOf(t)?.followUp.likely === true);
  const longShifts = plan.crew.shifts.filter((s) => s.overLimit);
  if (followUps.length > 0 || longShifts.length > 0 || plan.crew.secondCrew.needed || working.some((t) => hasFlag(t, "SHIFT_OVER_LIMIT"))) {
    const parts: string[] = [];
    if (longShifts.length > 0) {
      const worst = longShifts.reduce((a, b) => (b.hours > a.hours ? b : a));
      parts.push(`${shiftWho(worst.who, plan, config)} is planned for ${hoursOf(worst.hours)} against a limit of ${hoursOf(worst.limitHours)}`);
    }
    const gaps = followUps.map((t) => eventOf(t)?.followUp.gapHours).filter((g): g is number => g != null);
    if (gaps.length > 0) parts.push(`another event is likely ${hoursOf(Math.min(...gaps))} after this one ends`);
    else if (followUps.length > 0) parts.push("another event is likely soon after this one");
    out.push(`Fatigue${parts.length > 0 ? `: ${listOf(parts)}` : ""}. Take your breaks, rest when you are sent home, and say so early if you are too tired to drive.`);
  }

  // Breakdown working
  if (plan.breakdown) {
    const down = plan.down.length > 0 ? `${listOf(plan.down)} ${plan.down.length === 1 ? "is" : "are"} down, so the` : "The";
    out.push(`${down} breakdown routes are in use. They are longer and not your usual ones: check your route sheet before you roll and do not rush to make up time.`);
  }

  // The by-law
  if (working.length > 0) {
    out.push("Keep snow off the road and the sidewalk: it is a local by-law. Blow it onto the customer's own property.");
  }

  // Salt below its working temperature
  const floor = config.rules.ice.saltWorksDownToC;
  const tooCold = [...new Set([...working, ...salting])].filter((t) => {
    const minC = eventOf(t)?.temp.minC;
    return hasFlag(t, "SALT_TOO_COLD") || (plan.towns[t].salt.recommended && minC != null && minC < floor);
  });
  if (tooCold.length > 0) {
    const lows = tooCold.map((t) => eventOf(t)?.temp.minC).filter((c): c is number => c != null);
    const lowText = lows.length > 0 ? `, and the low in ${names(tooCold)} is ${deg(Math.min(...lows))}` : "";
    out.push(`Rock salt works poorly below ${deg(floor)}${lowText}. Use treated salt or grit.`);
  }

  return clean(out);
}

/** "TR1", or "The Petawawa walkways shovelling crew" for a "shovel:<routeId>" shift. */
function shiftWho(who: string, plan: Plan, config: Config): string {
  if (!who.startsWith("shovel:")) return who;
  const id = who.slice("shovel:".length);
  for (const town of TOWNS) {
    const w = plan.towns[town]?.walkways.find((x) => x.routeId === id);
    if (w) return `The ${w.name} shovelling crew`;
  }
  const fromConfig = config.walkways.routes.find((x) => x.id === id);
  return fromConfig ? `The ${fromConfig.name} shovelling crew` : "The shovelling crew";
}

// ---------------------------------------------------------------------------
// The Snow Event Dispatch
// ---------------------------------------------------------------------------

type Block = string[];
type Built = { title: string; blocks: Block[] };

function statusBlocks(plan: Plan, config: Config): Block[] {
  const blocks: Block[] = [];
  if (plan.breakdown) blocks.push([`Breakdown routes in use${plan.down.length > 0 ? `: ${listOf(plan.down)} down` : ""}.`]);
  for (const town of TOWNS) {
    const tp = plan.towns[town];
    if (!tp) continue;
    const name = townName(town, config);
    const head = sentence(stripStatus(tp.headline, name));
    if (tp.status === "STAND_DOWN") blocks.push([`${name}: STAND DOWN. ${head}`.trim(), ...(tp.salt.recommended ? ["Salt call: see the Salting list."] : [])]);
    else blocks.push([`${name}: ${STATUS_WORD[tp.status]}, ${PHASE_WORD[tp.phase]}`, head]);
  }
  return blocks;
}

function eventLines(e: SnowEvent, tp: TownPlan, tz: string): string[] {
  const lines: string[] = [];
  lines.push(sentence(e.ongoing ? `Snow started ${dayTime(e.startAt, tz)}, ends about ${dayTime(e.endAt, tz)}` : `Snow starts ${dayTime(e.startAt, tz)}, ends ${dayTime(e.endAt, tz)}`));
  lines.push(`Lasts about ${hoursOf(e.durationHours)}.`);
  lines.push(`Total: ${n1(e.totalCm.low) === n1(e.totalCm.high) ? cm(e.totalCm.likely) : `${n1(e.totalCm.low)} to ${n1(e.totalCm.high)} cm, likely ${cm(e.totalCm.likely)}`}`);
  lines.push(`Planning on ${cm(e.planCm)}.`);
  lines.push(sentence(e.planBasis));
  if (e.ongoing || e.fallenCm > 0) lines.push(`Fallen so far ${cm(e.fallenCm)}, still to come ${cm(e.toGoCm)}.`);
  if (e.measured) lines.push(sentence(`Measured at the yard: ${cm(e.measured.cm)} at ${dayTime(e.measured.at, tz)}`));
  lines.push(`Peak: ${n1(e.peakRateCmH)} cm an hour${e.peakAt != null ? `, about ${dayTime(e.peakAt, tz)}` : ""}`);
  lines.push(`Snow type: ${SNOW_WORD[e.snowType]}${e.meanTempC != null ? `, about ${deg(e.meanTempC)}` : ""}`);
  lines.push(`Wind: ${e.wind.maxGustKph != null ? `gusts to ${kph(e.wind.maxGustKph)}, ` : ""}${DRIFT_WORD[e.wind.drift]}`);
  if (e.wind.drift !== "none" && e.wind.windDropsAt != null) lines.push(sentence(`Wind eases about ${dayTime(e.wind.windDropsAt, tz)}`));

  const ice: string[] = [];
  if (e.ice.freezingRainMm > 0) {
    const when = e.ice.freezingRainStartAt != null && e.ice.freezingRainEndAt != null ? `, ${span(e.ice.freezingRainStartAt, e.ice.freezingRainEndAt, tz)}` : "";
    ice.push(`Freezing rain: ${mm(e.ice.freezingRainMm)}${when}`);
  }
  if (e.ice.icePelletsMm > 0) ice.push(`Ice pellets: ${mm(e.ice.icePelletsMm)}`);
  if (e.ice.rainOnSnowMm > 0) ice.push(`Rain on new snow: ${mm(e.ice.rainOnSnowMm)}`);
  if (e.ice.changeover) ice.push("Snow changes to rain or freezing rain during the event.");
  if (e.temp.flashFreezeAt != null) ice.push(sentence(`Flash freeze about ${dayTime(e.temp.flashFreezeAt, tz)}`));
  if (e.temp.refreezeAt != null) ice.push(sentence(`Refreeze about ${dayTime(e.temp.refreezeAt, tz)}`));
  lines.push(...(ice.length > 0 ? ice : ["Ice: none expected"]));

  lines.push(`Confidence: ${tp.confidence.level} (${whole(tp.confidence.score)} out of 100)`);
  for (const r of tp.confidence.reasons) lines.push(sentence(r));
  // The sources are only worth a line each when they do not agree.
  if (e.disagree) {
    for (const s of e.sources) lines.push(`${tidy(s.label)}: ${cm(s.totalCm)}`);
    lines.push(`The forecast sources are ${cm(e.spreadCm)} apart.`);
  }
  if (e.followUp.likely) lines.push(followUpLine(e, tz));
  return lines;
}

function followUpLine(e: SnowEvent, tz: string): string {
  const f = e.followUp;
  const size = f.cm != null ? `about ${cm(f.cm)}` : "more snow";
  const start = f.startAt != null ? ` from ${dayTime(f.startAt, tz)}` : "";
  const gap = f.gapHours != null ? `, ${hoursOf(f.gapHours)} after this one ends` : "";
  return `Another event is likely: ${size}${start}${gap} (${whole(f.chancePct)}% chance).`;
}

function weatherBlocks(plan: Plan, config: Config, outlooks: Record<TownId, TownOutlook>): Block[] {
  const tz = config.timezone;
  const blocks: Block[] = [];
  for (const town of activeTowns(plan)) {
    const tp = plan.towns[town];
    const outlook = outlooks?.[town];
    const lines: string[] = [`${townName(town, config)}:`];
    for (const label of ["next24", "next48"] as const) {
      const w = outlook?.windows.find((x) => x.label === label);
      if (!w) continue;
      lines.push(`${label === "next24" ? "Next 24 hours" : "24 to 48 hours"}: ${snowRange(w.snowCm)}`);
      const air: string[] = [];
      if (w.minC != null) air.push(`low ${deg(w.minC)}`);
      if (w.maxC != null) air.push(`high ${deg(w.maxC)}`);
      if (w.maxGustKph != null) air.push(`gusts to ${kph(w.maxGustKph)}`);
      if (air.length > 0) lines.push(cap(air.join(", ")));
      const wetBits: string[] = [];
      if (w.rainMm > 0) wetBits.push(`rain ${mm(w.rainMm)}`);
      if (w.freezingRainMm > 0) wetBits.push(`freezing rain ${mm(w.freezingRainMm)}`);
      if (wetBits.length > 0) lines.push(cap(wetBits.join(", ")));
    }
    if (tp.event) lines.push(...eventLines(tp.event, tp, tz));
    else lines.push("No snow event to plan for.");
    const ice = outlook?.standaloneIce;
    if (ice) {
      const bits: string[] = [];
      if (ice.freezingRainMm > 0) bits.push(`freezing rain ${mm(ice.freezingRainMm)}${ice.startAt != null ? ` from ${dayTime(ice.startAt, tz)}` : ""}`);
      if (ice.refreezeAt != null) bits.push(`refreeze about ${dayTime(ice.refreezeAt, tz)}`);
      if (bits.length > 0) lines.push(`Ice without snow: ${bits.join(", ")}`);
    }
    for (const later of tp.laterEvents) lines.push(`Later: about ${cm(later.planCm)} from ${dayTime(later.startAt, tz)}`);
    for (const a of outlook?.alerts ?? []) lines.push(`Alert: ${tidy(a.headline)}`);
    if (outlook?.missingSecondOpinion) lines.push("Only one forecast source came in. There is no second opinion.");
    blocks.push(lines);
  }
  return blocks.length > 0 ? blocks : [["No snow event to plan for."]];
}

function tierLine(c: TierCall): string {
  if (c.serviced) return `${cap(c.tier)}: ${plural(c.passes, "pass", "passes")}`;
  return `${cap(c.tier)}: no service, under the ${cm(c.triggerCm)} trigger${c.highCrossesOnly ? " (the high end would reach it)" : ""}`;
}

function passPlanBlocks(plan: Plan, config: Config): Block[] {
  const blocks: Block[] = [];
  for (const town of activeTowns(plan)) {
    const tp = plan.towns[town];
    const head: string[] = [`${townName(town, config)}:`, ...tp.tiers.map(tierLine)];
    if (tp.passes.length === 0) {
      blocks.push([...head, "No passes planned.", sentence(stripStatus(tp.statusReason, townName(town, config)))]);
      continue;
    }
    blocks.push(head);
    for (const p of tp.passes) {
      blocks.push([`${tidy(p.label)}${p.done ? " (done)" : ""}`, `For: ${tierNames(p.tiers)}`, `Why: ${sentence(p.reason)}`]);
    }
    if (tidy(tp.ridge.note) !== "") blocks.push([`Ridge: ${sentence(tp.ridge.note)}`]);
  }
  return blocks.length > 0 ? blocks : [["No passes planned."]];
}

function timesBlocks(plan: Plan, config: Config): Block[] {
  const tz = config.timezone;
  const blocks: Block[] = [];
  for (const town of activeTowns(plan)) {
    const tp = plan.towns[town];
    if (tp.passes.length === 0) continue;
    tp.passes.forEach((p, i) => {
      const lines: string[] = i === 0 ? [`${townName(town, config)}:`] : [];
      if (p.done) {
        lines.push(`${tidy(p.label)}: done`);
      } else {
        lines.push(tidy(p.label));
        lines.push(`Report to yard: ${dayTime(p.reportAt, tz)}`);
        lines.push(`Wheels rolling: ${dayTime(p.rollAt, tz)}`);
        lines.push(`Target finish: ${dayTime(p.finishAt, tz)}`);
        if (p.deadlineAt != null) lines.push(`Clear by: ${dayTime(p.deadlineAt, tz)}`);
        if (p.late) lines.push(`LATE: finishes ${fmtDuration(p.lateByMin)} after the deadline`);
        lines.push(`Snow down at roll: ${cm(p.depthAtRollCm)}${p.snowStillFalling ? ", still falling" : ""}`);
      }
      blocks.push(lines);
    });
  }
  return blocks.length > 0 ? blocks : [["No passes planned."]];
}

function shiftLine(who: string, plan: Plan): string | null {
  const s = plan.crew.shifts.find((x) => x.who === who);
  if (!s) return null;
  const text = `${hoursOf(s.hours)} planned, limit ${hoursOf(s.limitHours)}`;
  return s.overLimit ? `OVER THE LIMIT: ${text}` : `Shift: ${text}`;
}

function crewBlocks(plan: Plan, config: Config): Block[] {
  const tz = config.timezone;
  const blocks: Block[] = [];

  // Unit by unit, every route in the order it is run.
  type Leg = { name: string; startAt: number; finishAt: number; stops: number; done: boolean };
  const byUnit = new Map<string, { slots: Set<string>; towns: Set<TownId>; legs: Leg[] }>();
  for (const town of activeTowns(plan)) {
    for (const p of plan.towns[town].passes) {
      for (const u of p.units) {
        const entry = byUnit.get(u.unit) ?? { slots: new Set<string>(), towns: new Set<TownId>(), legs: [] };
        entry.slots.add(u.slot);
        entry.towns.add(u.town);
        for (const r of u.routes) entry.legs.push({ name: tidy(r.name), startAt: r.startAt, finishAt: r.finishAt, stops: r.stops, done: p.done });
        byUnit.set(u.unit, entry);
      }
    }
  }
  const order = config.units.map((u) => u.id);
  const rank = (id: string) => (order.indexOf(id) === -1 ? order.length : order.indexOf(id));
  const unitIds = [...byUnit.keys()].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0));
  for (const id of unitIds) {
    const entry = byUnit.get(id);
    if (!entry) continue;
    const otherSlots = [...entry.slots].filter((s) => s !== id);
    const lines: string[] = [`${id}${otherSlots.length > 0 ? `, covering ${listOf(otherSlots)}` : ""}, ${listOf([...entry.towns].map((t) => townName(t, config)))}`];
    const legs = entry.legs.map((leg, i) => ({ leg, i })).sort((a, b) => a.leg.startAt - b.leg.startAt || a.i - b.i).map((x) => x.leg);
    legs.forEach((leg, i) => {
      lines.push(`${i + 1}. ${leg.name}${leg.done ? " (done)" : ""}`);
      lines.push(`${span(leg.startAt, leg.finishAt, tz)}, ${plural(leg.stops, "driveway", "driveways")}`);
    });
    const shift = shiftLine(id, plan);
    if (shift) lines.push(shift);
    blocks.push(lines);
  }

  // The shovelling crews go separately.
  for (const town of activeTowns(plan)) {
    for (const w of plan.towns[town].walkways) {
      if (!w.serviced) {
        blocks.push([`${tidy(w.name)}: shovelling crew not going out.`, sentence(w.reason)]);
        continue;
      }
      const lines: string[] = [`Shovelling crew, ${tidy(w.name)}`];
      if (w.reportAt != null) lines.push(`Report to yard: ${dayTime(w.reportAt, tz)}`);
      if (w.startAt != null) lines.push(`Start: ${dayTime(w.startAt, tz)}`);
      if (w.finishAt != null) lines.push(`Finish about: ${dayTime(w.finishAt, tz)}`);
      lines.push(`${plural(w.stops, "stop", "stops")}${w.minutes != null ? `, about ${fmtDuration(w.minutes)}` : ""}`);
      const shift = shiftLine(`shovel:${w.routeId}`, plan);
      if (shift) lines.push(shift);
      lines.push(sentence(w.reason));
      blocks.push(lines);
    }
  }

  if (blocks.length === 0) return [["No crews called."]];
  blocks.push([`Second crew: ${plan.crew.secondCrew.needed ? "NEEDED" : "not needed"}`, sentence(plan.crew.secondCrew.reason)]);
  return blocks;
}

function saltBlocks(plan: Plan, config: Config, saltList: Record<TownId, string[]> | undefined): Block[] {
  const tz = config.timezone;
  const salting = saltTowns(plan);
  if (salting.length === 0) return [["No salt call"]];
  const active = activeTowns(plan);
  const towns = TOWNS.filter((t) => active.includes(t) || salting.includes(t));
  const blocks: Block[] = [];
  for (const town of towns) {
    const salt = plan.towns[town].salt;
    const name = townName(town, config);
    if (!salt.recommended) { blocks.push([`${name}: no salt call`]); continue; }
    const lines: string[] = [`${name}: SALT CALL`, sentence(salt.reason)];
    if (salt.causes.length > 0) lines.push(`Because of: ${listOf(salt.causes.map((c) => CAUSE_WORD[c] ?? c.replace(/_/g, " ")))}`);
    if (salt.applyAt != null) lines.push(`Best time to apply: ${dayTime(salt.applyAt, tz)}`);
    if (salt.slushClearBy != null) lines.push(`Clear the slush before: ${dayTime(salt.slushClearBy, tz)}`);
    lines.push(`Salt add-on customers: ${salt.customers}`);
    const stops = saltList?.[town] ?? [];
    if (stops.length > 0) lines.push(...stops.map((s) => tidy(s)));
    else if (salt.customers > 0) lines.push("The stops are on the crew sheet in the app.");
    blocks.push(lines);
  }
  return blocks;
}

function riskBlocks(plan: Plan, config: Config): Block[] {
  const flags = shownFlags(plan);
  if (flags.length === 0) return [["No risks flagged."]];
  return flags.map((f) => {
    const lines = [`${LEVEL_WORD[f.level]}${f.town ? `, ${townName(f.town, config)}` : ""}: ${sentence(f.text)}`];
    // The salt reason is already printed in full under Salting list: do not repeat a paragraph in a group chat.
    const saltReason = f.town ? tidy(plan.towns[f.town]?.salt.reason) : "";
    if (tidy(f.why) !== "" && tidy(f.why) === saltReason && plan.towns[f.town ?? "petawawa"].salt.recommended) lines.push("Why: see the Salting list.");
    else if (tidy(f.why) !== "") lines.push(`Why: ${sentence(f.why)}`);
    return lines;
  });
}

function moneyBlocks(plan: Plan): Block[] {
  const m = plan.money;
  const lines: string[] = [`Event cost: ${money(m.totalCostCents)}${m.complete ? "" : " (not everything is counted)"}`];
  lines.push(`Operators ${money(m.operatorCostCents)}, fuel ${money(m.fuelCostCents)}`);
  lines.push(`Shovelling ${money(m.walkwayCostCents)}, salt ${money(m.saltCostCents)}`);
  if (m.contractDriveways > 0) lines.push(`${money(m.costPerContractDrivewayCents)} per contract driveway (${plural(m.contractDriveways, "driveway", "driveways")})`);
  for (const missing of m.missing) lines.push(`Not counted: ${sentence(missing)}`);
  lines.push(`On-call: ${sentence(m.onCall.advice)}`);
  lines.push(sentence(m.verdict));
  return [lines];
}

function build(plan: Plan, config: Config, opts: DispatchOpts): Built[] {
  const out: Built[] = [];
  if (opts.shadow) {
    out.push({ title: "Shadow mode", blocks: [["SHADOW MODE: Scout is planning and comparing only.", "Do not dispatch from this sheet. The dispatcher's own call stands."]] });
  }
  out.push({ title: "Status", blocks: statusBlocks(plan, config) });
  out.push({ title: "Weather next 24 and 48 hours", blocks: weatherBlocks(plan, config, opts.outlooks) });
  out.push({ title: "Pass plan", blocks: passPlanBlocks(plan, config) });
  out.push({ title: "Times", blocks: timesBlocks(plan, config) });
  out.push({ title: "Crew assignments", blocks: crewBlocks(plan, config) });
  out.push({ title: "Salting list", blocks: saltBlocks(plan, config, opts.saltList) });
  const safety = safetyNotes(plan, config);
  out.push({ title: "Safety notes", blocks: safety.length > 0 ? safety.map((s) => [s]) : [["Nothing special for this event."]] });
  out.push({ title: "Risks", blocks: riskBlocks(plan, config) });
  if (plan.assumptions.length > 0) out.push({ title: "Assumptions", blocks: [plan.assumptions.map((a) => sentence(a))] });
  out.push({ title: MONEY_TITLE, blocks: moneyBlocks(plan) });
  return out.map((s) => ({ title: s.title, blocks: s.blocks.map(clean).filter((b) => b.length > 0) }));
}

/**
 * The Snow Event Dispatch as sections, in the owner's order: Status, Weather,
 * Pass plan, Times, Crew assignments, Salting list, Safety notes, Risks,
 * Assumptions (when there are any), Money. A town on STAND DOWN gets one line
 * under Status and nothing else.
 */
export function dispatchSections(plan: Plan, config: Config, opts: DispatchOpts): DispatchSection[] {
  return build(plan, config, opts).map((s) => ({ title: s.title, lines: s.blocks.flat() }));
}

/** The section the office sees and the crews do not. */
const MONEY_TITLE = "Money";
const hasDollars = (line: string) => /\$\s?\d/.test(line);
/** A setting that only matters to the event cost ("TR1 has no fuel cost per hour"). */
export const isMoneyTalk = (line: string) => hasDollars(line) || /\b(costs?|prices?|revenue|wages?)\b/i.test(line);

/**
 * Take the money out of the sections for the crew group chat: no Money
 * section, no assumption that is only about cost or price, and no line with a
 * dollar amount anywhere else. A block whose first line names a dollar amount
 * goes as a whole, so a "Why" is never left without its risk.
 */
function withoutMoney(sections: Built[]): Built[] {
  const out: Built[] = [];
  for (const s of sections) {
    if (s.title === MONEY_TITLE) continue;
    const drop = s.title === "Assumptions" ? isMoneyTalk : hasDollars;
    const blocks = s.blocks.filter((b) => b.length > 0 && !drop(b[0])).map((b) => b.filter((l) => !drop(l))).filter((b) => b.length > 0);
    if (blocks.length > 0) out.push({ title: s.title, blocks });
  }
  return out;
}

/**
 * The same dispatch as plain text for the crew group chat: section titles in
 * capitals, one fact per short line, a blank line between blocks, no markdown
 * and no emoji. It carries no money: the Money section and every dollar
 * amount are left out unless `opts.includeMoney` asks for an office copy. When
 * every town is on STAND DOWN it is only the status lines (and the salt call,
 * when ice without snow calls for one).
 */
export function dispatchText(plan: Plan, config: Config, opts: DispatchOpts): string {
  const sections = opts.includeMoney === true ? build(plan, config, opts) : withoutMoney(build(plan, config, opts));
  // With every town on STAND DOWN there is nothing to plow: only the status lines, plus the salt call when ice alone calls for one.
  const quiet = activeTowns(plan).length === 0;
  const kept = ["Shadow mode", "Status", ...(saltTowns(plan).length > 0 ? ["Salting list", "Safety notes", "Risks"] : [])];
  const out: string[] = ["SNOW EVENT DISPATCH", `Made ${fmtDayTime(plan.generatedAt, config.timezone)}`];
  for (const s of sections) {
    if (quiet && !kept.includes(s.title)) continue;
    out.push("", s.title.toUpperCase());
    s.blocks.forEach((b, i) => {
      if (i > 0) out.push("");
      out.push(...b);
    });
  }
  return noDashes(out.join("\n"));
}

/** The one section that can carry street addresses: the salt add-on stops. */
const SALT_TITLE = "Salting list";
const titleKey = (title: string) => (typeof title === "string" ? title.trim().toLowerCase() : "");

/**
 * The sections with the Salting list taken out. It is the only section that
 * holds customer street addresses, so this is what is kept once a storm is
 * closed: the record of the plan stays, the addresses do not.
 */
export function withoutSaltAddresses(sections: DispatchSection[]): DispatchSection[] {
  return (Array.isArray(sections) ? sections : []).filter((s) => titleKey(s?.title) !== titleKey(SALT_TITLE));
}

/**
 * The group chat text with its SALTING LIST part cut out, for text stored
 * before the addresses were left out of it. A part starts at a title in
 * capitals that follows a blank line and runs to the next such title.
 */
export function textWithoutSaltList(text: string): string {
  const lines = (typeof text === "string" ? text : "").split("\n");
  const isTitle = (i: number) => i > 0 && lines[i - 1].trim() === "" && /^[A-Z][A-Z0-9 ]*$/.test(lines[i]);
  const out: string[] = [];
  let skipping = false;
  for (let i = 0; i < lines.length; i++) {
    if (isTitle(i)) skipping = lines[i] === SALT_TITLE.toUpperCase();
    if (!skipping) out.push(lines[i]);
  }
  // The blank line that led into the part now leads into the next one. With no next one, it goes too.
  if (skipping) while (out.length > 0 && out[out.length - 1].trim() === "") out.pop();
  return out.join("\n");
}

/**
 * The sections a crew phone is sent: the same money rule as the group chat
 * text. No Money section, no assumption that is only about cost or price, and
 * no line with a dollar amount anywhere else. A "Why" line straight after a
 * dropped line goes with it, so a reason is never left without its risk. A
 * section left with no lines is dropped.
 */
export function sectionsWithoutMoney(sections: DispatchSection[]): DispatchSection[] {
  const out: DispatchSection[] = [];
  for (const s of Array.isArray(sections) ? sections : []) {
    if (!s || typeof s.title !== "string" || !Array.isArray(s.lines)) continue;
    if (titleKey(s.title).startsWith(titleKey(MONEY_TITLE))) continue;
    const drop = titleKey(s.title) === "assumptions" ? isMoneyTalk : hasDollars;
    const lines: string[] = [];
    let dropped = false;
    for (const line of s.lines) {
      if (typeof line !== "string") continue;
      dropped = drop(line) || (dropped && /^why\b/i.test(line.trim()));
      if (!dropped) lines.push(line);
    }
    if (lines.length > 0) out.push({ title: s.title, lines });
  }
  return out;
}

// ---------------------------------------------------------------------------
// The plan in a few plain sentences
// ---------------------------------------------------------------------------

function callSentence(plan: Plan, config: Config): string {
  const towns = TOWNS.filter((t) => plan.towns[t]);
  const phrase = (s: Status) => (s === "GO" ? "GO" : `on ${STATUS_WORD[s]}`);
  const statuses = new Set(towns.map((t) => plan.towns[t].status));
  if (towns.length > 1 && statuses.size === 1) {
    return `The call: ${listOf(towns.map((t) => townName(t, config)))} are ${towns.length === 2 ? "both" : "all"} ${phrase(plan.towns[towns[0]].status)}.`;
  }
  return `The call: ${listOf(towns.map((t) => `${townName(t, config)} is ${phrase(plan.towns[t].status)}`))}.`;
}

function whySentence(tp: TownPlan, config: Config): string {
  const tz = config.timezone;
  const name = townName(tp.town, config);
  const e = tp.event;
  const fallback = sentence(stripStatus(tp.statusReason, name)) || sentence(stripStatus(tp.headline, name)) || `Nothing in the forecast for ${name} reaches a trigger.`;
  if (!e || tp.status === "STAND_DOWN") return fallback;
  const serviced = tp.tiers.filter((c) => c.serviced);
  const when = e.ongoing ? `by ${dayTime(e.endAt, tz)}` : `from ${dayTime(e.startAt, tz)} to ${dayTime(e.endAt, tz)}`;
  if (serviced.length > 0) {
    return `In ${name}, about ${cm(e.planCm)} is expected ${when}, which reaches the trigger for ${tierNames(serviced.map((c) => c.tier))}.`;
  }
  const close = tp.tiers.filter((c) => c.highCrossesOnly);
  if (close.length > 0) {
    return `In ${name}, about ${cm(e.planCm)} is expected ${when}, which is under every trigger, but the high end of ${cm(e.totalCm.high)} would reach the ${tierNames(close.map((c) => c.tier))} trigger of ${cm(Math.min(...close.map((c) => c.triggerCm)))}.`;
  }
  return fallback;
}

function planSentence(tp: TownPlan, config: Config): string {
  const tz = config.timezone;
  const name = townName(tp.town, config);
  const open = openPasses(tp);
  if (open.length === 0) return tp.passes.length > 0 ? `Every planned pass for ${name} is done.` : `No passes are planned for ${name} yet.`;
  const first = open.reduce((a, b) => (b.rollAt < a.rollAt ? b : a));
  const last = open.reduce((a, b) => (b.finishAt > a.finishAt ? b : a));
  const lead = open.length < tp.passes.length ? `${name} has ${plural(open.length, "pass", "passes")} still to run` : `${name} gets ${plural(open.length, "pass", "passes")}`;
  const promise = open.filter((p) => p.deadlineAt != null).sort((a, b) => (a.deadlineAt ?? 0) - (b.deadlineAt ?? 0))[0];
  const finish = `the last pass should finish about ${dayTime(last.finishAt, tz)}`;
  if (promise && promise.deadlineAt != null) {
    const who = `${tierNames(promise.tiers)} ${promise.tiers.length === 1 ? "is" : "are"}`;
    if (promise.late) return sentence(`${lead}, but ${who} planned to finish ${fmtDuration(promise.lateByMin)} after the ${dayTime(promise.deadlineAt, tz)} deadline, and ${finish}`);
    return sentence(`${lead}: wheels roll ${dayTime(first.rollAt, tz)} so ${who} clear by ${dayTime(promise.deadlineAt, tz)}, and ${finish}`);
  }
  return sentence(`${lead}: wheels roll ${dayTime(first.rollAt, tz)}, and ${finish}`);
}

/**
 * `explainPlan` one sentence at a time: the call, why, what is planned, the
 * main risk, and what could change it. Always 4 to 8 entries.
 */
export function explainSentences(plan: Plan, config: Config): string[] {
  const active = activeTowns(plan);
  type Part = { order: number; priority: number; text: string };
  const parts: Part[] = [];
  const core = (order: number, text: string) => parts.push({ order, priority: 0, text });
  const extra = (order: number, priority: number, text: string) => parts.push({ order, priority, text });

  core(0, callSentence(plan, config));
  const salting = saltTowns(plan);
  const saltSentence = `Salt is called for in ${listOf(salting.map((t) => townName(t, config)))}.`;
  if (active.length === 0) {
    const towns = TOWNS.filter((t) => plan.towns[t]);
    const reasons = towns.map((t) => whySentence(plan.towns[t], config));
    if (new Set(reasons).size === 1) core(10, reasons[0]);
    else towns.forEach((t, i) => core(10 + i, `${townName(t, config)}: ${reasons[i]}`));
    if (salting.length > 0) {
      core(20, "No plow passes are planned.");
      const reason = tidy(plan.towns[salting[0]].salt.reason);
      core(40, salting.length === 1 && reason !== "" ? `${saltSentence.slice(0, -1)}: ${reason}` : saltSentence);
    } else {
      core(20, "No passes are planned and no crews are called.");
    }
  } else {
    active.forEach((t, i) => core(10 + i, whySentence(plan.towns[t], config)));
    active.forEach((t, i) => core(20 + i, planSentence(plan.towns[t], config)));

    const top = shownFlags(plan).find((f) => f.level !== "info");
    if (top) extra(30, 1, `The main risk${top.town ? ` in ${townName(top.town, config)}` : ""}: ${sentence(top.text)}`);

    if (salting.length > 0) extra(40, 3, saltSentence);
    if (plan.crew.secondCrew.needed) extra(50, 4, tidy(plan.crew.secondCrew.reason) !== "" ? `A second crew is needed: ${tidy(plan.crew.secondCrew.reason)}` : "A second crew is needed.");

    const levels = active.map((t) => ({ t, level: plan.towns[t].confidence.level }));
    const sameLevel = levels.every((l) => l.level === levels[0].level);
    extra(60, 5, sameLevel
      ? `Forecast confidence is ${levels[0].level}.`
      : `Forecast confidence is ${listOf(levels.map((l) => `${l.level} for ${townName(l.t, config)}`))}.`);

    const close = active.flatMap((t) => {
      const tiers = plan.towns[t].tiers.filter((c) => c.highCrossesOnly).map((c) => c.tier);
      return tiers.length > 0 ? [`${tierNames(tiers)} in ${townName(t, config)}`] : [];
    });
    const disagree = active.find((t) => plan.towns[t].event?.disagree);
    if (close.length > 0) extra(70, 2, `If the snow comes in at the high end, ${listOf(close)} would be called as well.`);
    else if (disagree) extra(70, 2, `The forecast sources for ${townName(disagree, config)} are ${cm(plan.towns[disagree].event?.spreadCm ?? 0)} apart, so the total may move.`);
  }
  core(80, "A new forecast or a depth measured at the yard can change this plan.");

  const cores = parts.filter((p) => p.priority === 0);
  const room = Math.max(0, 8 - cores.length);
  const extras = parts.filter((p) => p.priority > 0).sort((a, b) => a.priority - b.priority).slice(0, room);
  return [...cores, ...extras].sort((a, b) => a.order - b.order).map((p) => sentence(noDashes(p.text))).filter((t) => t !== "");
}

/** The call, why, and what could change it, in 4 to 8 plain sentences. This is what people read when the AI is off. */
export function explainPlan(plan: Plan, config: Config): string {
  return explainSentences(plan, config).join(" ");
}

// ---------------------------------------------------------------------------
// Customer drafts
// ---------------------------------------------------------------------------

/** A customer text never runs past this many characters. */
const DRAFT_MAX = 320;
const SIGN_OFF = "PVS SnowLand";
/** An event that starts at or after this local hour, or before EARLY_HOUR, is called "tonight's snow". Wording only. */
const EVENING_HOUR = 17;
const EARLY_HOUR = 5;

/** "Tonight's snow", "Today's snow", "Tomorrow's snow", "Friday's snow": never a clock time. */
function snowWord(e: SnowEvent, now: number, tz: string): string {
  if (e.startAt <= now) return e.endAt > now ? "The snow falling now" : "This snowfall";
  const today = localYmd(now, tz);
  const startDay = localYmd(e.startAt, tz);
  const start = localParts(e.startAt, tz);
  const evening = start.hour >= EVENING_HOUR;
  const early = start.hour < EARLY_HOUR;
  if (startDay === today) return evening || early ? "Tonight's snow" : "Today's snow";
  if (startDay === addDays(today, 1)) return early ? "Tonight's snow" : evening ? "Tomorrow night's snow" : "Tomorrow's snow";
  const dayName = FULL_DAYS[start.weekday];
  return dayName ? `${dayName}'s snow` : "The coming snow";
}

/** When a visit happens, in words a customer can plan around. Never a clock time. */
function visitPhrase(p: PlannedPass, now: number, tz: string): string {
  if (p.deadlineAt != null || p.kind === "night") return p.late ? "overnight and into the morning" : "overnight, before the morning";
  switch (p.kind) {
    case "main":
    case "cleanup":
      return "once the snow has ended";
    case "storm":
      return "while the snow is falling";
    case "ridge_return":
      return "after the town plows have been by";
    case "drift_touchup":
      return "after the wind eases";
    case "slush_clear":
      return "before the slush freezes";
    case "platinum_only":
      return p.snowStillFalling ? "while the snow is falling" : "once the snow has ended";
    default: {
      const today = localYmd(now, tz);
      const day = localYmd(p.rollAt, tz);
      if (day <= today) return "later today";
      return day === addDays(today, 1) ? "tomorrow" : "in the coming days";
    }
  }
}

/** How many visits the package gets and roughly when, with a shorter form for when space is tight. */
function visitsSentence(tp: TownPlan, call: TierCall, now: number, tz: string): { text: string; short: string } {
  const mine = tp.passes.filter((p) => p.tiers.includes(call.tier)).sort((a, b) => a.rollAt - b.rollAt);
  const count = call.passes > 0 ? call.passes : mine.length;
  const lead = tp.status === "GO" ? "You get" : "If the forecast holds, you get";
  const visits = count > 0 ? plural(count, "visit", "visits") : "a visit";
  if (count <= 0 || mine.length === 0) {
    const only = `${lead} ${visits} once the snow has ended.`;
    return { text: only, short: only };
  }
  const first = visitPhrase(mine[0], now, tz);
  const last = visitPhrase(mine[mine.length - 1], now, tz);
  const short = `${lead} ${visits}, the last ${last}.`;
  if (count === 1) return { text: `${lead} 1 visit, ${first}.`, short: `${lead} 1 visit, ${first}.` };
  if (first === last) return { text: `${lead} ${count} visits, ${first}.`, short };
  if (count === 2) return { text: `${lead} 2 visits: ${first}, then ${last}.`, short };
  return { text: `${lead} ${count} visits: the first ${first}, the last ${last}.`, short };
}

type DraftPart = { text: string; optional?: boolean; short?: string };

/**
 * Join the sentences into one text that fits. Too long: first drop the
 * optional sentences from the end, then swap sentences for their short form,
 * again from the end.
 */
function fitDraft(parts: DraftPart[]): string {
  const kept = parts.map((p) => ({ ...p }));
  const join = () => noDashes(kept.map((p) => (p.text === SIGN_OFF ? p.text : sentence(p.text))).filter((t) => t !== "").join(" "));
  while (join().length > DRAFT_MAX) {
    let at = -1;
    for (let i = kept.length - 1; i >= 0; i--) if (kept[i].optional) { at = i; break; }
    if (at !== -1) { kept.splice(at, 1); continue; }
    for (let i = kept.length - 1; i >= 0; i--) if (kept[i].short != null) { at = i; break; }
    if (at === -1) break;
    kept[at] = { text: kept[at].short ?? "" };
  }
  return join();
}

/**
 * One draft text per package per town that is on GO or STANDBY. A package
 * that is being serviced hears what it gets this event; a package under its
 * trigger hears that no visit is planned. A draft never promises a clock time
 * and never mentions a price. `holdUntil` is the end of quiet hours when `now`
 * is inside them (nothing goes to customers overnight), else null. These are
 * drafts: a person approves them before anything is sent.
 */
export function customerDrafts(plan: Plan, config: Config, now: number): { town: TownId; tier: Tier; text: string; holdUntil: number | null }[] {
  const tz = config.timezone;
  const quiet = config.rules.quietHours;
  const holdUntil = inLocalWindow(now, quiet.start, quiet.end, tz) ? nextLocal(now, quiet.end, tz) : null;
  const out: { town: TownId; tier: Tier; text: string; holdUntil: number | null }[] = [];
  for (const town of activeTowns(plan)) {
    const tp = plan.towns[town];
    const name = townName(town, config);
    const e = tp.event;
    for (const call of tp.tiers) {
      const opener = `${name} ${cap(call.tier)} snow update.`;
      const trigger = cm(call.triggerCm);
      let text: string;
      if (call.serviced) {
        const forecast = e
          ? `${snowWord(e, now, tz)} is forecast at about ${cm(e.planCm)}, over your package's ${trigger} trigger, so ${tp.status === "GO" ? "we are coming" : "we are getting ready"}.`
          : `Enough snow is forecast to reach your package's ${trigger} trigger.`;
        text = fitDraft([
          { text: opener },
          { text: forecast },
          visitsSentence(tp, call, now, tz),
          { text: "Every visit includes the plow ridge at the end of your driveway.", short: "The plow ridge is cleared every visit." },
          { text: "Please keep cars and bins off the driveway if you can.", optional: true },
          { text: SIGN_OFF },
        ]);
      } else {
        const forecast = e
          ? `${snowWord(e, now, tz)} is forecast at about ${cm(e.planCm)}, under your package's ${trigger} trigger, so no visit is planned for this one.`
          : `No snow that reaches your package's ${trigger} trigger is in the forecast, so no visit is planned.`;
        const maybe = call.highCrossesOnly && e
          ? `It could reach ${cm(e.totalCm.high)}. If it gets to your trigger, we will be out.`
          : "If more falls than forecast and it reaches your trigger, we will be out.";
        text = fitDraft([
          { text: opener },
          { text: forecast },
          { text: maybe },
          { text: "We are watching it closely.", optional: true },
          { text: SIGN_OFF },
        ]);
      }
      out.push({ town, tier: call.tier, text, holdUntil });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// The fact sheet for the AI, and the guard on what comes back
// ---------------------------------------------------------------------------

/**
 * Names on the fact sheet. Customer data stays in our database, and a route
 * name is something a person typed: it can hold a street or a customer's
 * name. So the sheet that goes to the AI provider never uses a typed name. A
 * route is called by the slot that drives it (a unit id or a breakdown slot
 * code) and its package set, and a walkway route by its town. The dispatch
 * for the office and the crews keeps the typed names: that text stays with us.
 */
function aiSetWords(config: Config, town: TownId, set: RouteSet): string {
  if (set === "platinum") return "Platinum only";
  if (set === "silver_bronze") return "Silver + Bronze";
  return config.tiers?.platinum?.towns?.includes(town) ? "Gold + Platinum" : "Gold";
}

/** "TR1 Gold + Platinum", "TR5M Silver + Bronze", "PET-A Gold + Platinum". */
const aiRouteLabel = (config: Config, town: TownId, slot: string, set: RouteSet): string => tidy(`${slot} ${aiSetWords(config, town, set)}`);

/** Walkway routes by id: "Petawawa walkways", or "Petawawa walkways 2" when a town has more than one. */
function aiWalkwayLabels(plan: Plan, config: Config): Map<string, string> {
  const byTown: Record<TownId, string[]> = { petawawa: [], pembroke: [] };
  const seen = new Set<string>();
  const add = (id: string, town: TownId) => {
    if (seen.has(id) || !byTown[town]) return;
    seen.add(id);
    byTown[town].push(id);
  };
  for (const w of config.walkways?.routes ?? []) add(w.id, w.town);
  for (const town of TOWNS) for (const w of plan.towns[town]?.walkways ?? []) add(w.routeId, w.town);
  const labels = new Map<string, string>();
  for (const town of TOWNS) {
    byTown[town].forEach((id, i) => labels.set(id, `${townName(town, config)} walkways${byTown[town].length > 1 ? ` ${i + 1}` : ""}`));
  }
  return labels;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The engine writes typed names into some of its sentences ("Maple run takes
 * 3 h 50 min", "the Main Street walkways crew"). This returns the function
 * every engine sentence goes through on its way to the fact sheet: it swaps
 * each typed route or walkway name for its generated label and tidies the
 * line. All names are swapped in one sweep, longest first, so a label that was
 * just put in is never matched again. A name that is an everyday word ("Gold")
 * is swapped wherever that word stands alone: keeping the name in is the one
 * thing this must never do.
 */
function aiNameScrubber(plan: Plan, config: Config, walkLabels: Map<string, string>): (text: string | null | undefined) => string {
  const swaps = new Map<string, string>();
  const labels = new Set<string>();
  const add = (name: string | null | undefined, label: string) => {
    labels.add(label);
    // Engine text may already have had its long dashes replaced, so both spellings are looked for.
    for (const typed of [tidy(name), tidy(noDashes(tidy(name)))]) {
      const key = typed.toLowerCase();
      if (key !== "" && key !== label.toLowerCase() && !swaps.has(key)) swaps.set(key, label);
    }
  };
  // The plan first: its sentences were written with the names it carries. Then the settings as they are now.
  for (const town of TOWNS) {
    const tp = plan.towns[town];
    for (const p of tp?.passes ?? []) for (const u of p.units) for (const r of u.routes) add(r.name, aiRouteLabel(config, u.town ?? town, u.slot, r.set));
    for (const w of tp?.walkways ?? []) add(w.name, walkLabels.get(w.routeId) ?? `${townName(w.town ?? town, config)} walkways`);
  }
  for (const r of config.routes ?? []) add(r.name, aiRouteLabel(config, r.town, r.slot, r.set));
  for (const w of config.walkways?.routes ?? []) add(w.name, walkLabels.get(w.id) ?? `${townName(w.town, config)} walkways`);
  if (swaps.size === 0) return tidy;
  // A generated label already in a sentence is read whole and left as it is, so a typed name that is the
  // start of one ("TR1 Gold" inside "TR1 Gold + Platinum") cannot cut it in two. A typed name always wins.
  for (const label of labels) if (!swaps.has(label.toLowerCase())) swaps.set(label.toLowerCase(), label);

  const names = [...swaps.keys()].sort((a, b) => b.length - a.length || (a < b ? -1 : 1));
  const scan = new RegExp(`(?<![\\p{L}\\p{N}])(?:${names.map((n) => escapeRe(n).replace(/ /g, "\\s+")).join("|")})(?![\\p{L}\\p{N}])`, "giu");
  // A match with no label cannot happen, and if it ever did the name still must not go out.
  return (text) => tidy((text ?? "").replace(scan, (found: string) => swaps.get(tidy(found).toLowerCase()) ?? "a route"));
}

/** Who a shift belongs to, without a typed name: a unit id, or "The Petawawa walkways shovelling crew". */
function aiShiftWho(who: string, walkLabels: Map<string, string>): string {
  if (!who.startsWith("shovel:")) return who;
  const label = walkLabels.get(who.slice("shovel:".length));
  return label ? `The ${label} shovelling crew` : "The shovelling crew";
}

function eventFacts(label: string, e: SnowEvent, tz: string, say: (text: string | null | undefined) => string): string[] {
  const t = (at: number | null) => (at == null ? "not known" : fmtDayTime(at, tz));
  const lines = [
    `${label} start: ${t(e.startAt)}`,
    `${label} end: ${t(e.endAt)}`,
    `${label} length: ${hoursOf(e.durationHours)}`,
    `${label} snow falling now: ${yesNo(e.ongoing)}`,
    `${label} total snow: low ${cm(e.totalCm.low)}, likely ${cm(e.totalCm.likely)}, high ${cm(e.totalCm.high)}`,
    `${label} plan number: ${cm(e.planCm)}`,
    `${label} plan basis: ${say(e.planBasis)}`,
    `${label} fallen so far: ${cm(e.fallenCm)}`,
    `${label} still to come: ${cm(e.toGoCm)}`,
    `${label} peak rate: ${n1(e.peakRateCmH)} cm an hour, at ${t(e.peakAt)}`,
    `${label} snow type: ${SNOW_WORD[e.snowType]}`,
    `${label} snow to liquid ratio: ${e.slr == null ? "not known" : n1(e.slr)}`,
    `${label} mean temperature: ${e.meanTempC == null ? "not known" : deg(e.meanTempC)}`,
    `${label} wind: steady ${e.wind.maxWindKph == null ? "not known" : kph(e.wind.maxWindKph)}, gusts ${e.wind.maxGustKph == null ? "not known" : kph(e.wind.maxGustKph)}, ${DRIFT_WORD[e.wind.drift]}, wind eases ${t(e.wind.windDropsAt)}`,
    `${label} ice: freezing rain ${mm(e.ice.freezingRainMm)}, ice pellets ${mm(e.ice.icePelletsMm)}, rain on new snow ${mm(e.ice.rainOnSnowMm)}, changeover ${yesNo(e.ice.changeover)}`,
    `${label} freezing rain window: ${t(e.ice.freezingRainStartAt)} to ${t(e.ice.freezingRainEndAt)}`,
    `${label} temperature: ${e.temp.trend}, low ${e.temp.minC == null ? "not known" : deg(e.temp.minC)}, high ${e.temp.maxC == null ? "not known" : deg(e.temp.maxC)}`,
    `${label} flash freeze: ${t(e.temp.flashFreezeAt)}`,
    `${label} refreeze: ${t(e.temp.refreezeAt)}`,
    `${label} follow-up event: ${e.followUp.likely ? "likely" : "not likely"}, ${whole(e.followUp.chancePct)}% chance, starts ${t(e.followUp.startAt)}, ${e.followUp.gapHours == null ? "gap not known" : `${hoursOf(e.followUp.gapHours)} after this one ends`}, ${e.followUp.cm == null ? "size not known" : `about ${cm(e.followUp.cm)}`}`,
    `${label} sources disagree: ${yesNo(e.disagree)}, ${cm(e.spreadCm)} apart`,
    `${label} confidence: ${e.confidence.level}, ${whole(e.confidence.score)} out of 100`,
  ];
  for (const s of e.sources) lines.push(`${label} source ${tidy(s.label)}: ${cm(s.totalCm)}`);
  if (e.measured) lines.push(`${label} measured at the yard: ${cm(e.measured.cm)} at ${t(e.measured.at)}`);
  return lines;
}

/**
 * The complete fact sheet handed to the AI: every number it may use, as
 * labelled lines, built only from the plan, the settings and the weather
 * outlook. It holds no customer data of any kind: no names, no addresses, no
 * salt list (only how many salt customers a town has), no yard address, and no
 * note a person typed. Routes and walkway routes go by a generated label
 * (unit or slot plus package set, or the town), never by the name typed for
 * them, and typed names inside engine sentences are swapped for the same
 * labels. Public alert text is public and stays as written. Same inputs, same
 * sheet.
 */
export function aiFacts(plan: Plan, config: Config, outlooks: Record<TownId, TownOutlook>): string {
  const tz = config.timezone;
  const r = config.rules;
  const t = (at: number | null) => (at == null ? "not known" : fmtDayTime(at, tz));
  const walkLabels = aiWalkwayLabels(plan, config);
  /** Every sentence the engine wrote goes through here: typed names out, one tidy line. */
  const say = aiNameScrubber(plan, config, walkLabels);
  const L: string[] = [];

  L.push("SCOUT FACT SHEET");
  L.push(`Made: ${t(plan.generatedAt)}`);
  L.push(`Time zone: ${config.timezone}`);
  L.push(`Breakdown routes in use: ${plan.breakdown ? `yes${plan.down.length > 0 ? `, down: ${plan.down.join(", ")}` : ""}` : "no"}`);

  L.push("", "RULES");
  L.push(`Clear-by time for the morning: ${clock12(r.clearBy)}`);
  L.push(`Night window for overnight first passes: ${clock12(r.nightWindow.start)} to ${clock12(r.nightWindow.end)}`);
  L.push(`Quiet hours, no customer messages: ${clock12(r.quietHours.start)} to ${clock12(r.quietHours.end)}`);
  L.push(`Buffer before the deadline: ${r.bufferMin} minutes`);
  L.push(`Report to yard before wheels roll: ${r.reportBeforeRollMin} minutes`);
  L.push(`Heavy event at or above: ${cm(r.heavyCm)}`);
  L.push(`Long event at or above: ${hoursOf(r.longEventHours)}`);
  L.push(`Rest between shifts: ${hoursOf(r.restHours)}`);
  L.push(`Hard shift cap: ${hoursOf(r.hardShiftCapHours)}`);
  L.push(`Drifting gusts from: ${kph(r.drift.gustKph)}, likely from ${kph(r.drift.likelyGustKph)}`);
  L.push(`Salt is called at freezing rain of: ${mm(r.ice.freezingRainMm)}, or rain on new snow of ${mm(r.ice.rainOnSnowMm)}`);
  L.push(`Rock salt works down to: ${deg(r.ice.saltWorksDownToC)}`);
  L.push(`City plows late after: ${hoursOf(r.ridge.lateAfterHours)}`);
  for (const town of TOWNS) L.push(`City plows usually done in ${townName(town, config)}: ${hoursOf(r.ridge.cityPlowHoursAfterEnd[town])} after the snow ends`);
  L.push(`Walkway trigger: ${cm(config.walkways.triggerCm)}`);
  for (const tier of TIERS) {
    const rule = config.tiers[tier];
    L.push(`${cap(tier)} package: trigger ${cm(rule.triggerCm)}${rule.confirmed ? "" : " (not confirmed yet)"}, ${plural(rule.passes, "pass", "passes")} per event, sold in ${listOf(rule.towns.map((x) => townName(x, config)))}, night pass ${yesNo(rule.nightPass)}`);
  }
  L.push(`On-call price booked before the event: ${money(config.money.onCall.preEventLowCents)} to ${money(config.money.onCall.preEventHighCents)}`);
  L.push(`On-call price booked while crews are out: from ${money(config.money.onCall.duringFromCents)}`);

  for (const town of TOWNS) {
    const tp = plan.towns[town];
    if (!tp) continue;
    const outlook = outlooks?.[town];
    L.push("", townName(town, config).toUpperCase());
    L.push(`Status: ${STATUS_WORD[tp.status]}`);
    L.push(`Phase: ${PHASE_WORD[tp.phase]}`);
    L.push(`Headline: ${say(tp.headline)}`);
    L.push(`Status reason: ${say(tp.statusReason)}`);
    L.push(`Confidence: ${tp.confidence.level}, ${whole(tp.confidence.score)} out of 100`);
    for (const reason of tp.confidence.reasons) L.push(`Confidence reason: ${say(reason)}`);

    for (const w of outlook?.windows ?? []) {
      L.push(`${w.label === "next24" ? "Next 24 hours" : "24 to 48 hours"}: snow low ${cm(w.snowCm.low)}, likely ${cm(w.snowCm.likely)}, high ${cm(w.snowCm.high)}; rain ${mm(w.rainMm)}; freezing rain ${mm(w.freezingRainMm)}; low ${w.minC == null ? "not known" : deg(w.minC)}; high ${w.maxC == null ? "not known" : deg(w.maxC)}; gusts ${w.maxGustKph == null ? "not known" : kph(w.maxGustKph)}`);
    }
    for (const a of outlook?.alerts ?? []) L.push(`Public alert (${tidy(a.kind)}, ${tidy(a.severity)}): ${tidy(a.headline)}; from ${t(a.onsetAt)} to ${t(a.expiresAt)}`);
    for (const s of outlook?.sourcesUsed ?? []) L.push(`Forecast source: ${tidy(s.label)}, ${whole(s.ageMinutes)} minutes old`);
    if (outlook) L.push(`Second opinion missing: ${yesNo(outlook.missingSecondOpinion)}`);
    if (outlook?.standaloneIce) {
      L.push(`Ice without snow: freezing rain ${mm(outlook.standaloneIce.freezingRainMm)}, starts ${t(outlook.standaloneIce.startAt)}, refreeze ${t(outlook.standaloneIce.refreezeAt)}`);
    }

    if (tp.event) L.push(...eventFacts("Event", tp.event, tz, say));
    else L.push("Event: none");
    tp.laterEvents.forEach((later, i) => L.push(...eventFacts(`Later event ${i + 1}`, later, tz, say)));

    for (const c of tp.tiers) {
      L.push(`${cap(c.tier)}: ${c.serviced ? "serviced" : "not serviced"}, ${plural(c.passes, "pass", "passes")} (${tp.passes.filter((p) => p.tiers.includes(c.tier)).length} in the pass list), trigger ${cm(c.triggerCm)}, high end crosses the trigger only: ${yesNo(c.highCrossesOnly)}. ${say(c.reason)}`);
    }

    L.push(`Passes planned: ${tp.passes.length}, still to do: ${openPasses(tp).length}`);
    for (const p of tp.passes) {
      L.push(`Pass: ${say(p.label)}; for ${tierNames(p.tiers)}; report ${t(p.reportAt)}; wheels roll ${t(p.rollAt)}; finish ${t(p.finishAt)}; clear by ${p.deadlineAt == null ? "no deadline" : t(p.deadlineAt)}; late ${p.late ? `yes, by ${whole(p.lateByMin)} minutes (${fmtDuration(p.lateByMin)})` : "no"}; snow down at roll ${cm(p.depthAtRollCm)}; snow still falling ${yesNo(p.snowStillFalling)}; done ${yesNo(p.done)}`);
      L.push(`Pass reason: ${say(p.reason)}`);
      for (const u of p.units) {
        L.push(`Unit ${u.unit}${u.slot !== u.unit ? ` covering ${u.slot}` : ""}: rolls ${t(u.rollAt)}, finishes ${t(u.finishAt)}, ${whole(u.minutes)} minutes (${fmtDuration(u.minutes)})`);
        for (const route of u.routes) {
          L.push(`Route ${aiRouteLabel(config, u.town ?? town, u.slot, route.set)}: ${t(route.startAt)} to ${t(route.finishAt)}, ${whole(route.minutes)} minutes (${fmtDuration(route.minutes)}), ${plural(route.stops, "driveway", "driveways")}`);
        }
      }
    }

    L.push(`Salt call: ${tp.salt.recommended ? "yes" : "no"}; causes ${tp.salt.causes.length > 0 ? tp.salt.causes.map((c) => CAUSE_WORD[c] ?? c.replace(/_/g, " ")).join(", ") : "none"}; best time to apply ${t(tp.salt.applyAt)}; salt add-on customers ${tp.salt.customers}; clear the slush before ${t(tp.salt.slushClearBy)}`);
    L.push(`Salt reason: ${say(tp.salt.reason)}`);
    L.push(`City plow expected: ${t(tp.ridge.cityPlowExpectedAt)}; ridge return pass ${yesNo(tp.ridge.returnPass)}`);
    if (tidy(tp.ridge.note) !== "") L.push(`Ridge note: ${say(tp.ridge.note)}`);
    for (const w of tp.walkways) {
      L.push(`Walkways ${walkLabels.get(w.routeId) ?? `${townName(w.town ?? town, config)} walkways`}: ${w.serviced ? "going out" : "not going out"}; report ${t(w.reportAt)}; start ${t(w.startAt)}; finish ${t(w.finishAt)}; ${w.minutes == null ? "time not known" : `${whole(w.minutes)} minutes (${fmtDuration(w.minutes)})`}; ${plural(w.stops, "stop", "stops")}. ${say(w.reason)}`);
    }
    L.push(`On-call stops that still fit: ${tp.onCallCapacity}`);
    for (const f of tp.flags) L.push(`Flag (${LEVEL_WORD[f.level]}, ${f.code}): ${say(f.text)} Why: ${say(f.why)}`);
  }

  L.push("", "CREW");
  for (const s of plan.crew.shifts) {
    L.push(`Shift ${aiShiftWho(s.who, walkLabels)} (${townName(s.town, config)}): report ${t(s.reportAt)}, end ${t(s.endAt)}, ${hoursOf(s.hours)} planned, limit ${hoursOf(s.limitHours)}, over the limit ${yesNo(s.overLimit)}`);
  }
  L.push(`Second crew needed: ${yesNo(plan.crew.secondCrew.needed)}. ${say(plan.crew.secondCrew.reason)}`);

  const m = plan.money;
  L.push("", "MONEY");
  L.push(`Every cost counted: ${yesNo(m.complete)}`);
  for (const missing of m.missing) L.push(`Not counted: ${say(missing)}`);
  L.push(`Operator hours: ${n1(m.operatorHours)}`);
  L.push(`Operator cost: ${money(m.operatorCostCents)}`);
  L.push(`Fuel cost: ${money(m.fuelCostCents)}`);
  L.push(`Shovelling cost: ${money(m.walkwayCostCents)}`);
  L.push(`Salt cost: ${money(m.saltCostCents)}`);
  L.push(`Total event cost: ${money(m.totalCostCents)}`);
  L.push(`Contract driveways: ${m.contractDriveways}`);
  L.push(`Cost per contract driveway: ${money(m.costPerContractDrivewayCents)}`);
  L.push(`On-call booking opens: ${t(m.onCall.openBookingAt)}`);
  L.push(`On-call stops booked: ${m.onCall.booked}, room for ${m.onCall.capacity} more`);
  L.push(`On-call revenue booked: ${money(m.onCall.bookedRevenueCents.low)} to ${money(m.onCall.bookedRevenueCents.high)}`);
  L.push(`On-call revenue if every free slot sells: ${money(m.onCall.potentialRevenueCents.low)} to ${money(m.onCall.potentialRevenueCents.high)}`);
  L.push(`On-call advice: ${say(m.onCall.advice)}`);
  L.push(`Salt revenue: ${money(m.saltRevenueCents)}`);
  L.push(`Net for the event: ${m.netCents < 0 ? `a loss of ${money(-m.netCents)}` : money(m.netCents)}`);
  L.push(`Pays for itself: ${yesNo(m.paysForItself)}`);
  L.push(`Verdict: ${say(m.verdict)}`);

  if (plan.assumptions.length > 0) {
    L.push("", "ASSUMPTIONS");
    for (const a of plan.assumptions) L.push(say(a));
  }
  return noDashes(L.join("\n"));
}

type Found = { kind: "number" | "time" | "money"; value: number; raw: string; meridiem: "a" | "p" | null };

/** Letters stuck to a number that are a unit, not part of a name. "9cm" is a number. "4066R" and "TR5M" are names. */
const UNIT_SUFFIX = new Set(["cm", "mm", "km", "kms", "kph", "kmh", "h", "hr", "hrs", "hour", "hours", "min", "mins", "minute", "minutes", "c", "x", "st", "nd", "rd", "th"]);
const NUMBER_SCAN = /\$\s?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?|(\d{1,2}):(\d{2})(?!\d)|(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?([A-Za-z]+)?/g;
const MERIDIEM_AHEAD = /^\s?([ap])(?:\.m\.?|m)(?![A-Za-z])/i;

/** Pull every number out of a text: plain numbers and decimals, clock times, and dollar amounts. Names like TR1 are skipped. */
function findNumbers(text: string): Found[] {
  const out: Found[] = [];
  NUMBER_SCAN.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = NUMBER_SCAN.exec(text)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    const prev = start > 0 ? text[start - 1] : "";
    const prev2 = start > 1 ? text[start - 2] : "";
    const rest = text.slice(end, end + 8);
    const lineSoFar = text.slice(text.lastIndexOf("\n", start - 1) + 1, start);

    if (m[0].startsWith("$")) {
      out.push({ kind: "money", value: Number(m[1].replace(/,/g, "") + (m[2] ?? "")), raw: m[0].replace(/\s/g, ""), meridiem: null });
      continue;
    }
    // Stuck to letters in front (TR1, PEM-1, next24): part of a name.
    if (/[A-Za-z_]/.test(prev) || (prev === "-" && /[A-Za-z]/.test(prev2))) continue;
    // A decimal tail we already read, such as the 5 in "3.5.5".
    if (prev === "." && /\d/.test(prev2)) continue;

    if (m[3] != null) {
      const ahead = MERIDIEM_AHEAD.exec(rest);
      const meridiem = ahead ? (ahead[1].toLowerCase() as "a" | "p") : null;
      out.push({ kind: "time", value: Number(m[3]) * 60 + Number(m[4]), raw: `${m[3]}:${m[4]}${meridiem ? ` ${meridiem}.m.` : ""}`, meridiem });
      continue;
    }

    const digits = `${m[5]}${m[6] ?? ""}`;
    const value = Number(digits.replace(/,/g, ""));
    const letters = m[7] ?? "";
    if (letters !== "") {
      const lower = letters.toLowerCase();
      if ((lower === "am" || lower === "pm") && m[6] == null && value >= 1 && value <= 12) {
        out.push({ kind: "time", value: value * 60, raw: `${digits} ${lower[0]}.m.`, meridiem: lower[0] as "a" | "p" });
        continue;
      }
      // "30m" is thirty minutes, "5100M" is a tractor model.
      const isUnit = letters === "m" || UNIT_SUFFIX.has(lower);
      if (!isUnit) continue;
    }
    // "1." or "2)" opening a line is a list marker, not a fact.
    if (letters === "" && m[6] == null && lineSoFar.trim() === "" && /^[.)]\s/.test(rest)) continue;
    // "7 a.m." is a time.
    const ahead = letters === "" && m[6] == null && value >= 1 && value <= 12 ? MERIDIEM_AHEAD.exec(rest) : null;
    if (ahead) {
      const meridiem = ahead[1].toLowerCase() as "a" | "p";
      out.push({ kind: "time", value: value * 60, raw: `${digits} ${meridiem}.m.`, meridiem });
      continue;
    }
    out.push({ kind: "number", value, raw: digits, meridiem: null });
  }
  return out;
}

const SMALL_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS_WORDS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const COUNTED_THINGS = "cm|centimetres?|centimeters?|mm|millimetres?|millimeters?|km|kilometres?|kilometers?|hours?|minutes?|degrees?|percent|pass|passes|visits?|tractors?|units?|dollars?|crews?|routes?|stops?|driveways?|events?";
const WORD_NUMBER_SCAN = new RegExp(
  `\\b(?:(${Object.keys(TENS_WORDS).join("|")})(?:[- ](${Object.keys(SMALL_WORDS).slice(1, 10).join("|")}))?|(${Object.keys(SMALL_WORDS).join("|")}))\\s+(?:more\\s+|full\\s+|extra\\s+)?(?:${COUNTED_THINGS})\\b`,
  "gi",
);

/** Numbers written as words in front of a thing being counted: "fifteen centimetres", "three passes". */
function findWordNumbers(text: string): Found[] {
  const out: Found[] = [];
  WORD_NUMBER_SCAN.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = WORD_NUMBER_SCAN.exec(text)) !== null) {
    const value = m[1] != null ? TENS_WORDS[m[1].toLowerCase()] + (m[2] != null ? SMALL_WORDS[m[2].toLowerCase()] : 0) : SMALL_WORDS[(m[3] ?? "").toLowerCase()];
    out.push({ kind: "number", value, raw: tidy(m[0]), meridiem: null });
  }
  return out;
}

const keyOf = (n: number) => Math.round(n * 1000);

/** Minutes after midnight a clock token could mean. "3:30" with no a.m. or p.m. could be either. */
function clockReadings(f: Found): number[] {
  const hour = Math.floor(f.value / 60);
  const minute = f.value % 60;
  if (hour > 23 || minute > 59) return [];
  if (f.meridiem == null) return hour >= 1 && hour <= 12 ? [f.value, (hour % 12) * 60 + minute, (hour % 12) * 60 + minute + 720] : [f.value];
  if (hour < 1 || hour > 12) return [];
  return [(hour % 12) * 60 + minute + (f.meridiem === "p" ? 720 : 0)];
}

/**
 * The guard that makes "the AI never invents a number" true. Dashes are
 * replaced first. Then every number in the text (plain numbers, clock times,
 * dollar amounts, and counted number words) must be a number on the fact
 * sheet. A dollar amount must match a dollar amount, a time must match a time.
 * One stranger and `ok` is false: the caller throws the AI text away and uses
 * the rule-written words instead.
 */
export function checkAiText(text: string, plan: Plan, config: Config, outlooks: Record<TownId, TownOutlook>): { ok: boolean; text: string; problems: string[] } {
  const cleaned = noDashes(typeof text === "string" ? text : "").trim();
  if (cleaned === "") return { ok: false, text: cleaned, problems: ["The AI text is empty."] };

  const numbers = new Set<number>();
  const amounts = new Set<number>();
  const times = new Set<number>();
  for (const f of findNumbers(aiFacts(plan, config, outlooks))) {
    if (f.kind === "money") amounts.add(keyOf(f.value));
    else if (f.kind === "time") for (const reading of clockReadings(f)) times.add(reading);
    else numbers.add(keyOf(f.value));
  }

  const problems: string[] = [];
  const say = (line: string) => { if (!problems.includes(line)) problems.push(line); };
  for (const f of [...findNumbers(cleaned), ...findWordNumbers(cleaned)]) {
    if (f.kind === "money") {
      if (!amounts.has(keyOf(f.value))) say(`The amount ${f.raw} is not in the plan.`);
    } else if (f.kind === "time") {
      if (!clockReadings(f).some((reading) => times.has(reading))) say(`The time ${f.raw} is not in the plan.`);
    } else if (!numbers.has(keyOf(f.value)) && !amounts.has(keyOf(f.value))) {
      say(`The number ${f.raw} is not in the plan.`);
    }
  }
  return { ok: problems.length === 0, text: cleaned, problems };
}
