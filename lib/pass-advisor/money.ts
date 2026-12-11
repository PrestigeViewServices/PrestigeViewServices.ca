/**
 * What an event costs and what it can bring in. Pure arithmetic on a finished
 * plan: no clock, no storage.
 *
 * A blank rate is never guessed. That part of the cost is left out, the
 * result is marked incomplete, and `missing` names the blank in plain words.
 */
import type { Config, CrewPlan, Money, OnCallBooking, TownId, TownPlan } from "./types";
import { TOWNS } from "./types";
import { routeStops } from "./defaults";
import { HOUR, MINUTE, fmtDayTime, inLocalWindow, nextLocal, prevLocal } from "./time";

/** Booking that would open inside quiet hours with no room after them opens this many minutes before they begin. A formatting choice, not a rule. */
const OPEN_BEFORE_QUIET_MIN = 5;

export type EventMoneyInput = {
  config: Config;
  towns: Record<TownId, TownPlan>;
  crew: CrewPlan;
  onCall: OnCallBooking[];
  saltCustomers: Record<TownId, number>;
  /** When given, on-call booking never opens before this moment. */
  now?: number;
};

/** "$1,234.50" from integer cents. */
export function fmtMoney(cents: number): string {
  const whole = Math.round(Math.abs(cents));
  const dollars = Math.floor(whole / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const rest = String(whole % 100).padStart(2, "0");
  return `${cents < 0 ? "-" : ""}$${dollars}.${rest}`;
}

export function eventMoney(a: EventMoneyInput): Money {
  const missing: string[] = [];
  const labour = operatorCost(a, missing);
  const fuelCostCents = fuelCost(a, missing);
  const walkwayCostCents = walkwayCost(a, missing);
  const salt = saltMoney(a, missing);
  const totalCostCents = labour.costCents + fuelCostCents + walkwayCostCents + salt.costCents;

  const contractDriveways = countContractDriveways(a.config);
  const costPerContractDrivewayCents = contractDriveways > 0 ? Math.round(totalCostCents / contractDriveways) : 0;

  const capacity = TOWNS.reduce((sum, town) => sum + a.towns[town].onCallCapacity, 0);
  const bookedRevenueCents = bookedRevenue(a.onCall, a.config);
  const { preEventLowCents, preEventHighCents } = a.config.money.onCall;
  const potentialRevenueCents = { low: capacity * preEventLowCents, high: capacity * preEventHighCents };
  const openBookingAt = bookingOpensAt(a);

  const netCents = bookedRevenueCents.low + salt.revenueCents - totalCostCents;
  const complete = missing.length === 0;
  const money: Money = {
    complete,
    missing,
    operatorHours: labour.hours,
    operatorCostCents: labour.costCents,
    fuelCostCents,
    walkwayCostCents,
    saltCostCents: salt.costCents,
    totalCostCents,
    contractDriveways,
    costPerContractDrivewayCents,
    onCall: {
      openBookingAt,
      capacity,
      booked: a.onCall.length,
      bookedRevenueCents,
      potentialRevenueCents,
      advice: "",
    },
    saltRevenueCents: salt.revenueCents,
    netCents,
    paysForItself: netCents >= 0,
    verdict: "",
  };
  money.onCall.advice = onePeriod(onCallAdvice(a, money));
  money.verdict = onePeriod(verdict(money));
  return money;
}

/** A sentence that ends on a time would read "6:00 p.m..": keep one period. */
function onePeriod(text: string): string {
  return text.replace(/([ap]\.m\.)\./g, "$1");
}

/** Operator pay: each tractor's shift hours at its own hourly rate. */
function operatorCost(a: EventMoneyInput, missing: string[]): { hours: number; costCents: number } {
  let hours = 0;
  let costCents = 0;
  for (const unit of a.config.units) {
    const shift = a.crew.shifts.find((s) => s.who === unit.id);
    if (!shift || shift.hours <= 0) continue;
    hours += shift.hours;
    if (unit.operatorCostCentsPerHour == null) missing.push(`${unit.id} operator cost per hour`);
    else costCents += Math.round(shift.hours * unit.operatorCostCentsPerHour);
  }
  return { hours: round1(hours), costCents };
}

/** Fuel: each tractor's time on its routes at its own hourly fuel rate. */
function fuelCost(a: EventMoneyInput, missing: string[]): number {
  const runMinutes = new Map<string, number>();
  for (const town of TOWNS) {
    for (const pass of a.towns[town].passes) {
      for (const run of pass.units) runMinutes.set(run.unit, (runMinutes.get(run.unit) ?? 0) + run.minutes);
    }
  }
  let costCents = 0;
  for (const unit of a.config.units) {
    const minutes = runMinutes.get(unit.id) ?? 0;
    if (minutes <= 0) continue;
    if (unit.fuelCostCentsPerHour == null) missing.push(`${unit.id} fuel cost per hour`);
    else costCents += Math.round((minutes / 60) * unit.fuelCostCentsPerHour);
  }
  return costCents;
}

/** Shovelling: crew hours at the crew rate, times the number of shovellers (one when the crew size is blank). */
function walkwayCost(a: EventMoneyInput, missing: string[]): number {
  const hours = a.crew.shifts.filter((s) => s.who.startsWith("shovel:")).reduce((sum, s) => sum + s.hours, 0);
  if (hours <= 0) return 0;
  const rate = a.config.walkways.costCentsPerHour;
  if (rate == null) {
    missing.push("Shovelling crew cost per hour");
    return 0;
  }
  return Math.round(hours * rate * (a.config.walkways.crewSize ?? 1));
}

/** Salt is an add-on: one application for each salt customer in a town where salt is recommended. */
function saltMoney(a: EventMoneyInput, missing: string[]): { costCents: number; revenueCents: number } {
  let applications = 0;
  for (const town of TOWNS) {
    if (a.towns[town].salt.recommended) applications += a.saltCustomers[town] ?? 0;
  }
  if (applications <= 0) return { costCents: 0, revenueCents: 0 };
  const { costCentsPerApplication, priceCentsPerApplication } = a.config.money.salt;
  if (costCentsPerApplication == null) missing.push("Salt cost per application");
  if (priceCentsPerApplication == null) missing.push("Salt price per application");
  return {
    costCents: costCentsPerApplication == null ? 0 : applications * costCentsPerApplication,
    revenueCents: priceCentsPerApplication == null ? 0 : applications * priceCentsPerApplication,
  };
}

/**
 * Contract driveways: stops on the normal Gold + Platinum and Silver + Bronze
 * routes. The Platinum only routes repeat Platinum driveways, and the
 * breakdown set repeats everything, so neither is counted.
 */
function countContractDriveways(config: Config): number {
  return config.routes
    .filter((r) => !r.breakdown && (r.set === "gold_platinum" || r.set === "silver_bronze"))
    .reduce((sum, r) => sum + routeStops(r), 0);
}

/** Booked stops: the pre-event band or the during-event price, each times the driveway size factor (1 when blank). */
function bookedRevenue(onCall: OnCallBooking[], config: Config): { low: number; high: number } {
  const prices = config.money.onCall;
  let low = 0;
  let high = 0;
  for (const booking of onCall) {
    const factor = prices.sizeFactor[booking.size] ?? 1;
    if (booking.when === "pre") {
      low += Math.round(prices.preEventLowCents * factor);
      high += Math.round(prices.preEventHighCents * factor);
    } else {
      low += Math.round(prices.duringFromCents * factor);
      high += Math.round(prices.duringFromCents * factor);
    }
  }
  return { low, high };
}

/** The start of the first event that has passes planned, across both towns. */
function firstPlannedEventStart(a: EventMoneyInput): number | null {
  const starts: number[] = [];
  for (const town of TOWNS) {
    const plan = a.towns[town];
    if (plan.event && plan.status !== "STAND_DOWN" && plan.passes.length > 0) starts.push(plan.event.startAt);
  }
  return starts.length > 0 ? Math.min(...starts) : null;
}

/**
 * When to open pre-event booking: the configured hours before the event, not
 * before now, and never inside quiet hours. A time inside quiet hours moves to
 * the end of the quiet window when that is still before the event, otherwise
 * to just before the quiet window began.
 */
function bookingOpensAt(a: EventMoneyInput): number | null {
  const startAt = firstPlannedEventStart(a);
  if (startAt == null) return null;
  const tz = a.config.timezone;
  const quiet = a.config.rules.quietHours;
  let openAt = startAt - a.config.money.onCall.openHoursBefore * HOUR;
  if (a.now != null) openAt = Math.max(openAt, a.now);
  if (!inLocalWindow(openAt, quiet.start, quiet.end, tz)) return openAt;
  const quietEnds = nextLocal(openAt, quiet.end, tz);
  if (quietEnds < startAt) return quietEnds;
  const beforeQuiet = prevLocal(openAt, quiet.start, tz) - OPEN_BEFORE_QUIET_MIN * MINUTE;
  // If that moment has already gone by, quiet hours still win: wait for them to end.
  return a.now != null && beforeQuiet < a.now ? quietEnds : beforeQuiet;
}

function onCallAdvice(a: EventMoneyInput, money: Money): string {
  const { capacity, booked, openBookingAt, potentialRevenueCents } = money.onCall;
  const startAt = firstPlannedEventStart(a);
  if (startAt == null || openBookingAt == null) return "No on-call booking to open: no passes are planned.";
  const bookedPart = booked > 0 ? ` ${booked} on-call ${booked === 1 ? "stop is" : "stops are"} already booked on that pass.` : "";
  if (capacity <= 0) {
    const alreadyBooked = booked > 0 ? ` ${booked} on-call ${booked === 1 ? "stop is" : "stops are"} already booked.` : "";
    return `Do not take more on-call stops for this event: none fit without risk to Gold and Platinum or to shift limits.${alreadyBooked}`;
  }
  const tz = a.config.timezone;
  const when = openBookingAt >= startAt
    ? `Open on-call booking at ${fmtDayTime(openBookingAt, tz)}, after quiet hours. The event will have started, so the during-event price applies.`
    : `Open on-call booking at ${fmtDayTime(openBookingAt, tz)}.`;
  return `${when} ${capacity} more ${capacity === 1 ? "stop fits" : "stops fit"} on the pass after the snow ends, worth ${fmtMoney(potentialRevenueCents.low)} to ${fmtMoney(potentialRevenueCents.high)} if they all sell at the pre-event price.${bookedPart}`;
}

/** One honest line: what it costs, what it brings in, and whether that covers it. */
function verdict(money: Money): string {
  const revenueCents = money.onCall.bookedRevenueCents.low + money.saltRevenueCents;
  const gaps = money.complete ? "" : ` Not counted because the rate is blank: ${money.missing.join(", ")}.`;
  if (money.totalCostCents === 0 && revenueCents === 0) {
    return money.complete ? "No event cost: nothing is planned." : `No event cost can be shown yet.${gaps}`;
  }
  const head = `This event costs about ${fmtMoney(money.totalCostCents)} and brings in ${fmtMoney(revenueCents)} from on-call and salt`;
  const perDriveway = money.contractDriveways > 0
    ? ` at ${fmtMoney(money.costPerContractDrivewayCents)} per driveway`
    : "";
  if (money.paysForItself) return `${head}: it pays for itself.${gaps}`;
  return `${head}: it does not pay for itself. Contract revenue covers it${perDriveway}.${gaps}`;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
