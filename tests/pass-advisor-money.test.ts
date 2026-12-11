import test from "node:test";
import assert from "node:assert/strict";
import { buildPlan } from "../lib/pass-advisor/engine";
import { eventMoney, fmtMoney } from "../lib/pass-advisor/money";
import { comparePlans, signatureOf } from "../lib/pass-advisor/diff";
import type { Config, Money, OnCallBooking, Plan, PlanSignature, SnowEvent, TownId } from "../lib/pass-advisor/types";
import { at, makeConfig, makeEvent, makeInput } from "./fixtures/pass-advisor-config";
import type { EventSpec } from "./fixtures/pass-advisor-config";

// ---------------------------------------------------------------------------
// One made-up overnight event in Petawawa, planned at 6 p.m. Pembroke is quiet.
//
//   Tractor   route minutes (night pass + Pass 2)   shift hours (plus 30 min report, twice)
//   TR1       180 + 150 + 180 = 510                 9.5
//   TR2       200 + 160 + 200 = 560                 10.3
//   TR3       210 + 170 + 210 = 590                 10.8
//   Shovelling crew: 160 minutes plus 30 to report = 3.2 hours, 2 people.
// ---------------------------------------------------------------------------

const EVENING = at("2027-01-12", "18:00");

function overnight(over: Partial<EventSpec> = {}): SnowEvent {
  return makeEvent({ startAt: at("2027-01-12", "21:00"), hourlyCm: [1, 1.5, 2, 1.5, 1, 1, 1], ...over });
}

type MoneySpec = {
  config?: Config;
  events?: SnowEvent[];
  planNow?: number;
  onCall?: OnCallBooking[];
  saltCustomers?: Record<TownId, number>;
  /** Leave out to price the plan with no "now" at all. */
  moneyNow?: number;
};

/** Plan the event with the engine, then price it directly so each test controls what money is given. */
function priced(spec: MoneySpec = {}): { plan: Plan; money: Money } {
  const config = spec.config ?? makeConfig();
  const onCall = spec.onCall ?? [];
  const saltCustomers = spec.saltCustomers ?? { petawawa: 0, pembroke: 0 };
  const plan = buildPlan(makeInput({ now: spec.planNow ?? EVENING, config, petawawa: spec.events ?? [overnight()], onCall, saltCustomers }));
  const money = eventMoney({ config, towns: plan.towns, crew: plan.crew, onCall, saltCustomers, now: spec.moneyNow });
  return { plan, money };
}

const icy = (): SnowEvent =>
  overnight({ ice: { freezingRainMm: 1.5, freezingRainStartAt: at("2027-01-13", "02:00"), freezingRainEndAt: at("2027-01-13", "05:00") } });

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

test("money is written as dollars and cents with thousands separators", () => {
  assert.equal(fmtMoney(123450), "$1,234.50");
  assert.equal(fmtMoney(0), "$0.00");
  assert.equal(fmtMoney(5), "$0.05");
  assert.equal(fmtMoney(100000000), "$1,000,000.00");
});

test("a negative amount keeps its minus sign in front of the dollar sign", () => {
  assert.equal(fmtMoney(-149300), "-$1,493.00");
});

// ---------------------------------------------------------------------------
// Costs
// ---------------------------------------------------------------------------

test("operator cost is each tractor's shift hours at its own hourly rate", () => {
  const { money } = priced();
  assert.equal(money.operatorHours, 30.6);
  // 9.5 h, 10.3 h and 10.8 h at $30 an hour.
  assert.equal(money.operatorCostCents, 28500 + 30900 + 32400);
});

test("fuel cost is each tractor's time on its routes at its own fuel rate", () => {
  const { money } = priced();
  // 510, 560 and 590 route minutes at $15 an hour.
  assert.equal(money.fuelCostCents, 12750 + 14000 + 14750);
});

test("walkway cost is the crew's hours at the crew rate times the crew size", () => {
  const { money } = priced();
  // 3.2 hours at $25 an hour, 2 people.
  assert.equal(money.walkwayCostCents, 16000);
});

test("a blank crew size counts as one shoveller", () => {
  const config = makeConfig();
  config.walkways.crewSize = null;
  assert.equal(priced({ config }).money.walkwayCostCents, 8000);
});

test("the total cost is operators plus fuel plus walkways plus salt", () => {
  const { money } = priced({ events: [icy()], saltCustomers: { petawawa: 10, pembroke: 0 } });
  assert.equal(money.saltCostCents, 6000);
  assert.equal(money.totalCostCents, money.operatorCostCents + money.fuelCostCents + money.walkwayCostCents + money.saltCostCents);
  assert.equal(money.totalCostCents, 91800 + 41500 + 16000 + 6000);
});

test("contract driveways are the stops on the normal Gold + Platinum and Silver + Bronze routes in both towns", () => {
  // Petawawa 130 + 143, Pembroke 30 + 35. Platinum only routes and the breakdown set repeat driveways and are not counted.
  assert.equal(priced().money.contractDriveways, 338);
});

test("cost per contract driveway is the total cost shared over the contract driveways", () => {
  const { money } = priced();
  assert.equal(money.totalCostCents, 149300);
  assert.equal(money.costPerContractDrivewayCents, 442);
});

test("cost per contract driveway is zero when no routes have stops yet", () => {
  const config = makeConfig();
  for (const r of config.routes) r.stops = { platinum: 0, gold: 0, silver: 0, bronze: 0 };
  const { money } = priced({ config });
  assert.equal(money.contractDriveways, 0);
  assert.equal(money.costPerContractDrivewayCents, 0);
});

// ---------------------------------------------------------------------------
// Blank rates are left out and named, never guessed
// ---------------------------------------------------------------------------

test("with every rate filled in the money is complete and nothing is missing", () => {
  const { money } = priced();
  assert.equal(money.complete, true);
  assert.deepEqual(money.missing, []);
});

test("a blank operator rate is left out of the cost and named as missing", () => {
  const config = makeConfig();
  const tr2 = config.units.find((u) => u.id === "TR2");
  assert.ok(tr2);
  tr2.operatorCostCentsPerHour = null;
  const { money } = priced({ config });
  assert.equal(money.complete, false);
  assert.deepEqual(money.missing, ["TR2 operator cost per hour"]);
  assert.equal(money.operatorCostCents, 28500 + 32400);
  assert.equal(money.operatorHours, 30.6, "the hours are still counted");
  assert.match(money.verdict, /TR2 operator cost per hour/);
});

test("a blank fuel rate is left out of the cost and named as missing", () => {
  const config = makeConfig();
  const tr1 = config.units.find((u) => u.id === "TR1");
  assert.ok(tr1);
  tr1.fuelCostCentsPerHour = null;
  const { money } = priced({ config });
  assert.equal(money.complete, false);
  assert.deepEqual(money.missing, ["TR1 fuel cost per hour"]);
  assert.equal(money.fuelCostCents, 14000 + 14750);
});

test("a blank shovelling rate is left out of the cost and named as missing", () => {
  const config = makeConfig();
  config.walkways.costCentsPerHour = null;
  const { money } = priced({ config });
  assert.equal(money.complete, false);
  assert.deepEqual(money.missing, ["Shovelling crew cost per hour"]);
  assert.equal(money.walkwayCostCents, 0);
});

test("a blank salt cost and price are named as missing when salt is called for", () => {
  const config = makeConfig();
  config.money.salt = { priceCentsPerApplication: null, costCentsPerApplication: null };
  const { money } = priced({ config, events: [icy()], saltCustomers: { petawawa: 10, pembroke: 0 } });
  assert.equal(money.complete, false);
  assert.deepEqual(money.missing, ["Salt cost per application", "Salt price per application"]);
  assert.equal(money.saltCostCents, 0);
  assert.equal(money.saltRevenueCents, 0);
});

test("a blank rate that this event does not use is not counted as missing", () => {
  const config = makeConfig();
  // TR5M has no work (Pembroke is quiet) and there is no salt call.
  const tr5m = config.units.find((u) => u.id === "TR5M");
  assert.ok(tr5m);
  tr5m.operatorCostCentsPerHour = null;
  tr5m.fuelCostCentsPerHour = null;
  config.money.salt = { priceCentsPerApplication: null, costCentsPerApplication: null };
  const { money } = priced({ config, saltCustomers: { petawawa: 10, pembroke: 0 } });
  assert.equal(money.complete, true);
  assert.deepEqual(money.missing, []);
});

// ---------------------------------------------------------------------------
// Salt
// ---------------------------------------------------------------------------

test("salt cost and revenue are one application for each salt customer in a town with a salt call", () => {
  const { plan, money } = priced({ events: [icy()], saltCustomers: { petawawa: 10, pembroke: 7 } });
  assert.equal(plan.towns.petawawa.salt.recommended, true);
  assert.equal(plan.towns.pembroke.salt.recommended, false);
  // Only Petawawa's 10 customers: $6 cost and $25 price each.
  assert.equal(money.saltCostCents, 6000);
  assert.equal(money.saltRevenueCents, 25000);
});

test("salt costs and earns nothing when no salt is called for", () => {
  const { money } = priced({ saltCustomers: { petawawa: 10, pembroke: 7 } });
  assert.equal(money.saltCostCents, 0);
  assert.equal(money.saltRevenueCents, 0);
});

// ---------------------------------------------------------------------------
// On-call
// ---------------------------------------------------------------------------

test("a stop booked before the event is priced in the pre-event band times its size factor", () => {
  const onCall: OnCallBooking[] = [
    { town: "petawawa", size: "one_car", when: "pre" },
    { town: "petawawa", size: "two_car", when: "pre" },
  ];
  const { money } = priced({ onCall });
  assert.equal(money.onCall.booked, 2);
  // $30 to $50, and 1.2 times that for the two car driveway.
  assert.deepEqual(money.onCall.bookedRevenueCents, { low: 3000 + 3600, high: 5000 + 6000 });
});

test("a stop booked during the event is priced at the during-event price times its size factor", () => {
  const onCall: OnCallBooking[] = [
    { town: "petawawa", size: "long_rural", when: "during" },
    { town: "petawawa", size: "three_plus", when: "during" },
  ];
  const { money } = priced({ onCall });
  // $50 times 2 and $50 times 1.5, the same at the low and the high end.
  assert.deepEqual(money.onCall.bookedRevenueCents, { low: 10000 + 7500, high: 10000 + 7500 });
});

test("a blank size factor prices the stop as a standard driveway", () => {
  const config = makeConfig();
  config.money.onCall.sizeFactor.two_car = null;
  const { money } = priced({ config, onCall: [{ town: "petawawa", size: "two_car", when: "pre" }] });
  assert.deepEqual(money.onCall.bookedRevenueCents, { low: 3000, high: 5000 });
});

test("on-call capacity is the sum of both towns and potential revenue is that many stops at the pre-event band", () => {
  const { plan, money } = priced();
  const capacity = plan.towns.petawawa.onCallCapacity + plan.towns.pembroke.onCallCapacity;
  assert.ok(capacity > 0);
  assert.equal(money.onCall.capacity, capacity);
  assert.deepEqual(money.onCall.potentialRevenueCents, { low: capacity * 3000, high: capacity * 5000 });
});

test("the on-call advice says when to open booking, how many stops fit and what they are worth", () => {
  const { money } = priced({ moneyNow: EVENING });
  const { capacity, potentialRevenueCents } = money.onCall;
  assert.match(money.onCall.advice, /Open on-call booking at Tue Jan 12, 6:00 p\.m\./);
  assert.ok(money.onCall.advice.includes(`${capacity} more stops fit`));
  assert.ok(money.onCall.advice.includes(fmtMoney(potentialRevenueCents.low)));
  assert.ok(money.onCall.advice.includes(fmtMoney(potentialRevenueCents.high)));
});

test("with no room left the advice is not to take more on-call stops", () => {
  // Planned at 5 a.m. the night pass is late for 7 a.m., so nothing more is taken on.
  const { plan, money } = priced({ planNow: at("2027-01-13", "05:00"), events: [overnight({ now: at("2027-01-13", "05:00") })] });
  assert.equal(plan.towns.petawawa.onCallCapacity, 0);
  assert.equal(money.onCall.capacity, 0);
  assert.deepEqual(money.onCall.potentialRevenueCents, { low: 0, high: 0 });
  assert.match(money.onCall.advice, /Do not take more on-call stops/);
});

// ---------------------------------------------------------------------------
// When to open on-call booking
// ---------------------------------------------------------------------------

test("booking opens the configured hours before the event starts", () => {
  // The snow starts at 9 p.m. on the 12th: 24 hours before is 9 p.m. on the 11th.
  assert.equal(priced().money.onCall.openBookingAt, at("2027-01-11", "21:00"));
});

test("booking never opens before now", () => {
  assert.equal(priced({ moneyNow: EVENING }).money.onCall.openBookingAt, EVENING);
});

test("an opening time inside quiet hours moves to the end of quiet hours when the event starts after that", () => {
  const config = makeConfig();
  config.money.onCall.openHoursBefore = 8;
  // Starts 10 a.m. on the 13th: 8 hours before is 2 a.m., inside quiet hours that end at 7 a.m.
  const ev = makeEvent({ startAt: at("2027-01-13", "10:00"), hourlyCm: [2, 2, 2, 2] });
  const { money } = priced({ config, events: [ev], planNow: at("2027-01-12", "20:00"), moneyNow: at("2027-01-12", "20:00") });
  assert.equal(money.onCall.openBookingAt, at("2027-01-13", "07:00"));
});

test("an opening time inside quiet hours moves to just before quiet hours when the event starts before they end", () => {
  const config = makeConfig();
  config.money.onCall.openHoursBefore = 4;
  // Starts 5 a.m. on the 13th: 4 hours before is 1 a.m., and quiet hours do not end until 7 a.m.
  const ev = makeEvent({ startAt: at("2027-01-13", "05:00"), hourlyCm: [2, 2, 2, 2] });
  const { money } = priced({ config, events: [ev], planNow: EVENING, moneyNow: EVENING });
  assert.equal(money.onCall.openBookingAt, at("2027-01-12", "22:55"));
});

test("when quiet hours have already begun booking waits for them to end and the advice says the during-event price applies", () => {
  const config = makeConfig();
  config.money.onCall.openHoursBefore = 4;
  const lateEvening = at("2027-01-12", "23:30");
  const ev = makeEvent({ startAt: at("2027-01-13", "05:00"), hourlyCm: [2, 2, 2, 2] });
  const { money } = priced({ config, events: [ev], planNow: lateEvening, moneyNow: lateEvening });
  assert.equal(money.onCall.openBookingAt, at("2027-01-13", "07:00"));
  if (money.onCall.capacity > 0) assert.match(money.onCall.advice, /during-event price applies/);
});

test("with nothing planned there is no booking time and no cost", () => {
  const { money } = priced({ events: [] });
  assert.equal(money.onCall.openBookingAt, null);
  assert.equal(money.totalCostCents, 0);
  assert.equal(money.netCents, 0);
  assert.equal(money.complete, true);
  assert.match(money.onCall.advice, /No on-call booking to open/);
  assert.equal(money.verdict, "No event cost: nothing is planned.");
});

// ---------------------------------------------------------------------------
// Net and verdict
// ---------------------------------------------------------------------------

test("net is booked on-call at the low end plus salt revenue less the total cost", () => {
  const onCall: OnCallBooking[] = [{ town: "petawawa", size: "one_car", when: "pre" }];
  const { money } = priced({ events: [icy()], onCall, saltCustomers: { petawawa: 10, pembroke: 0 } });
  assert.equal(money.netCents, money.onCall.bookedRevenueCents.low + money.saltRevenueCents - money.totalCostCents);
  assert.equal(money.paysForItself, money.netCents >= 0);
});

test("an event with little extra revenue does not pay for itself and the verdict says contract revenue covers it", () => {
  const { money } = priced();
  assert.equal(money.netCents, -149300);
  assert.equal(money.paysForItself, false);
  assert.equal(
    money.verdict,
    "This event costs about $1,493.00 and brings in $0.00 from on-call and salt: it does not pay for itself. Contract revenue covers it at $4.42 per driveway.",
  );
});

test("an event with enough salt revenue pays for itself and the verdict says so", () => {
  // 100 salt customers: $2,500 in, $600 out.
  const { money } = priced({ events: [icy()], saltCustomers: { petawawa: 100, pembroke: 0 } });
  assert.equal(money.totalCostCents, 149300 + 60000);
  assert.equal(money.netCents, 250000 - 209300);
  assert.equal(money.paysForItself, true);
  assert.equal(money.verdict, "This event costs about $2,093.00 and brings in $2,500.00 from on-call and salt: it pays for itself.");
});

test("no money text contains an em dash, an en dash or a broken number", () => {
  const config = makeConfig();
  config.walkways.costCentsPerHour = null;
  const cases = [
    priced(),
    priced({ config }),
    priced({ events: [] }),
    priced({ events: [icy()], saltCustomers: { petawawa: 100, pembroke: 0 }, onCall: [{ town: "petawawa", size: "two_car", when: "during" }] }),
  ];
  for (const { money } of cases) {
    for (const text of [money.verdict, money.onCall.advice, ...money.missing]) {
      assert.ok(text.length > 0);
      assert.doesNotMatch(text, /[\u2013\u2014]|NaN|undefined|null/);
      assert.doesNotMatch(text, /\.\.|  /, "doubled period or space");
    }
  }
});

test("pricing a plan does not change the plan or the config", () => {
  const config = makeConfig();
  const plan = buildPlan(makeInput({ now: EVENING, config, petawawa: [overnight()] }));
  const before = JSON.stringify({ plan, config });
  eventMoney({ config, towns: plan.towns, crew: plan.crew, onCall: [], saltCustomers: { petawawa: 3, pembroke: 0 }, now: EVENING });
  assert.equal(JSON.stringify({ plan, config }), before);
});

test("the plan carries the same money as pricing it directly with the plan's own now", () => {
  const { plan, money } = priced({ moneyNow: EVENING });
  assert.deepEqual(plan.money, money);
});

// ---------------------------------------------------------------------------
// The plan signature
// ---------------------------------------------------------------------------

/** One pass as the signature lists it. The list rides along with the signature: see diff.ts. */
type Mark = { id: string; rollAt: number; done: boolean };
type TownSig = PlanSignature["towns"]["petawawa"] & { passes?: Mark[] };

test("the signature records each town's status, every planned pass, the first roll still to do and the plan depth", () => {
  const { plan } = priced();
  const id = plan.towns.petawawa.event?.id;
  assert.deepEqual(signatureOf(plan.towns, plan.breakdown), {
    towns: {
      petawawa: {
        status: "GO", passCount: 2, firstRollAt: at("2027-01-13", "03:00"), planCm: 9,
        passes: [
          { id: `${id}:night:1`, rollAt: at("2027-01-13", "03:00"), done: false },
          { id: `${id}:main:1`, rollAt: at("2027-01-13", "06:30"), done: false },
        ],
      },
      pembroke: { status: "STAND_DOWN", passCount: 0, firstRollAt: null, planCm: 0, passes: [] },
    },
    breakdown: false,
  });
});

test("ticking a pass done leaves the pass count alone and moves the first roll to the next pass still to do", () => {
  const now = at("2027-01-13", "06:45");
  const ev = overnight({ now });
  const plan = buildPlan(makeInput({ now, petawawa: [ev], donePassIds: [`${ev.id}:night:1`] }));
  const town: TownSig = signatureOf(plan.towns, plan.breakdown).towns.petawawa;
  assert.equal(town.passCount, 2);
  assert.equal(town.firstRollAt, now);
  assert.deepEqual(town.passes?.map((p) => p.done), [true, false]);
});

// ---------------------------------------------------------------------------
// What changed since the last plan
// ---------------------------------------------------------------------------

const ROLL = at("2027-01-13", "03:00");
const NIGHT: Mark = { id: "petawawa:2027-01-12T21:night:1", rollAt: ROLL, done: false };
const MAIN: Mark = { id: "petawawa:2027-01-12T21:main:1", rollAt: at("2027-01-13", "06:30"), done: false };
const RETURN: Mark = { id: "petawawa:2027-01-12T21:platinum_only:1", rollAt: at("2027-01-13", "09:00"), done: false };
const done = (mark: Mark, rollAt = mark.rollAt): Mark => ({ ...mark, rollAt, done: true });
const movedBy = (mark: Mark, minutes: number): Mark => ({ ...mark, rollAt: mark.rollAt + minutes * 60000 });

function townSig(passes: Mark[], over: Partial<TownSig> = {}): TownSig {
  const toDo = passes.filter((p) => !p.done);
  return {
    status: "GO",
    passCount: passes.length,
    firstRollAt: toDo.length > 0 ? Math.min(...toDo.map((p) => p.rollAt)) : null,
    planCm: 9,
    passes,
    ...over,
  };
}

/** A Petawawa plan with these passes. Pembroke is quiet. */
function sig(passes: Mark[] = [NIGHT, MAIN], over: Partial<TownSig> = {}, breakdown = false): PlanSignature {
  return { towns: { petawawa: townSig(passes, over), pembroke: townSig([], { status: "STAND_DOWN", planCm: 0 }) }, breakdown };
}

/** A signature as it was saved before passes were listed in it. */
function oldSig(over: Partial<PlanSignature["towns"]["petawawa"]> = {}): PlanSignature {
  return {
    towns: {
      petawawa: { status: "GO", passCount: 2, firstRollAt: ROLL, planCm: 9, ...over },
      pembroke: { status: "STAND_DOWN", passCount: 0, firstRollAt: null, planCm: 0 },
    },
    breakdown: false,
  };
}

test("the first plan is not a material change", () => {
  assert.deepEqual(comparePlans(null, sig(), makeConfig()), { material: false, lines: ["First plan."] });
});

test("an identical plan is not a material change and says nothing changed", () => {
  assert.deepEqual(comparePlans(sig(), sig(), makeConfig()), { material: false, lines: ["No change from the last plan."] });
});

// ---- Status ----------------------------------------------------------------

test("a status change is material and names the town and both statuses", () => {
  const change = comparePlans(sig([NIGHT, MAIN], { status: "STANDBY" }), sig(), makeConfig());
  assert.equal(change.material, true);
  assert.deepEqual(change.lines, ["Petawawa: status changed from STANDBY to GO."]);
});

test("a status change stays material when a pass was also marked done", () => {
  const change = comparePlans(sig(), sig([done(NIGHT), MAIN], { status: "STANDBY" }), makeConfig());
  assert.equal(change.material, true);
  assert.match(change.lines.join(" "), /status changed from GO to STANDBY/);
});

test("a stand down is written as two words", () => {
  const change = comparePlans(sig(), sig([NIGHT, MAIN], { status: "STAND_DOWN" }), makeConfig());
  assert.match(change.lines.join(" "), /from GO to STAND DOWN/);
});

// ---- Marking a pass done is not a change of plan ----------------------------

test("marking a pass done, with nothing else different, is not a material change and reports no pass count change", () => {
  const change = comparePlans(sig(), sig([done(NIGHT), MAIN]), makeConfig());
  assert.equal(change.material, false);
  assert.deepEqual(change.lines, ["Petawawa: 1 pass marked done since the last plan. That is not a change of plan."]);
});

test("marking every pass done is not a material change", () => {
  const change = comparePlans(sig(), sig([done(NIGHT), done(MAIN)]), makeConfig());
  assert.equal(change.material, false);
  assert.deepEqual(change.lines, ["Petawawa: 2 passes marked done since the last plan. That is not a change of plan."]);
});

test("a plan published in the evening and worked out again after the night pass is ticked done is not a material change", () => {
  const published = buildPlan(makeInput({ now: EVENING, petawawa: [overnight()] }));
  const later = at("2027-01-13", "06:30");
  const ev = overnight({ now: later });
  const replanned = buildPlan(makeInput({ now: later, petawawa: [ev], donePassIds: [`${ev.id}:night:1`] }));
  const change = comparePlans(published.signature, replanned.signature, makeConfig());
  assert.equal(change.material, false);
  assert.deepEqual(change.lines, ["Petawawa: 1 pass marked done since the last plan. That is not a change of plan."]);
});

test("a pass that had been marked done and is back on the list to do is material", () => {
  const change = comparePlans(sig([done(NIGHT), MAIN]), sig(), makeConfig());
  assert.equal(change.material, true);
  assert.match(change.lines.join(" "), /1 pass that had been marked done is back on the list to do/);
});

// ---- A pass added or dropped by the engine ----------------------------------

test("a pass added by the engine is material", () => {
  const change = comparePlans(sig(), sig([NIGHT, MAIN, RETURN]), makeConfig());
  assert.equal(change.material, true);
  assert.deepEqual(change.lines, ["Petawawa: the passes in the plan changed, 1 pass added. There were 2, now there are 3."]);
});

test("a pass dropped by the engine is material", () => {
  const change = comparePlans(sig([NIGHT, MAIN, RETURN]), sig(), makeConfig());
  assert.equal(change.material, true);
  assert.deepEqual(change.lines, ["Petawawa: the passes in the plan changed, 1 pass dropped. There were 3, now there are 2."]);
});

test("a pass swapped for a different one is material even though the count is the same", () => {
  const change = comparePlans(sig([NIGHT, MAIN]), sig([NIGHT, RETURN]), makeConfig());
  assert.equal(change.material, true);
  assert.match(change.lines.join(" "), /1 pass added and 1 pass dropped\. There were 2, now there are 2\./);
});

test("a pass added in the same replan as a pass marked done is still material", () => {
  const change = comparePlans(sig(), sig([done(NIGHT), MAIN, RETURN]), makeConfig());
  assert.equal(change.material, true);
  assert.match(change.lines.join(" "), /1 pass added/);
});

test("every pass dropped is material and says nothing is left to roll", () => {
  const change = comparePlans(sig(), sig([]), makeConfig());
  assert.equal(change.material, true);
  assert.match(change.lines.join(" "), /2 passes dropped/);
  assert.match(change.lines.join(" "), /first roll time of Wed Jan 13, 3:00 a\.m\. is gone/);
});

test("passes appearing where there were none is material and gives the new first roll time", () => {
  const before = sig([], { status: "STANDBY" });
  const after = sig([NIGHT, MAIN], { status: "STANDBY" });
  const change = comparePlans(before, after, makeConfig());
  assert.equal(change.material, true);
  assert.match(change.lines.join(" "), /there is now a first roll time, Wed Jan 13, 3:00 a\.m\./);
});

// ---- Start times, only on passes still to do in both plans ------------------

test("a first roll that moves by the alert line or more is material", () => {
  const change = comparePlans(sig(), sig([movedBy(NIGHT, -30), MAIN]), makeConfig());
  assert.equal(change.material, true);
  assert.deepEqual(change.lines, ["Petawawa: first roll moved 30 min earlier, from Wed Jan 13, 3:00 a.m. to Wed Jan 13, 2:30 a.m."]);
});

test("a first roll that moves by less than the alert line is reported but not material", () => {
  const change = comparePlans(sig(), sig([movedBy(NIGHT, 25), MAIN]), makeConfig());
  assert.equal(change.material, false);
  assert.equal(change.lines.length, 1);
  assert.match(change.lines[0], /first roll moved 25 min later/);
  assert.match(change.lines[0], /under the 30 minute alert line/);
});

test("the alert line for a moved roll comes from the config", () => {
  const config = makeConfig();
  config.rules.materialStartShiftMin = 20;
  assert.equal(comparePlans(sig(), sig([movedBy(NIGHT, 25), MAIN]), config).material, true);
});

test("the start time of a pass that is done in the new plan is ignored", () => {
  // The night pass was shown starting late at 5 a.m. Once done it is listed at its planned 3 a.m. again.
  const before = sig([movedBy(NIGHT, 120), MAIN]);
  const after = sig([done(NIGHT), MAIN]);
  const change = comparePlans(before, after, makeConfig());
  assert.equal(change.material, false);
  assert.doesNotMatch(change.lines.join(" "), /first roll moved/);
});

test("the start time of a pass that was already done in the last plan is ignored", () => {
  const change = comparePlans(sig([done(NIGHT), MAIN]), sig([done(NIGHT, ROLL + 60 * 60000), MAIN]), makeConfig());
  assert.deepEqual(change, { material: false, lines: ["No change from the last plan."] });
});

test("once a pass is done the next pass still to do is the one whose start time is compared", () => {
  const change = comparePlans(sig(), sig([done(NIGHT), movedBy(MAIN, 60)]), makeConfig());
  assert.equal(change.material, true);
  assert.match(change.lines.join(" "), /first roll moved 1 h later, from Wed Jan 13, 6:30 a\.m\. to Wed Jan 13, 7:30 a\.m\./);
});

test("a later pass that stays put is not reported as moved when the pass before it is marked done", () => {
  const change = comparePlans(sig(), sig([done(NIGHT), MAIN]), makeConfig());
  assert.doesNotMatch(change.lines.join(" "), /first roll/);
});

// ---- The rest ---------------------------------------------------------------

test("the breakdown switch turning on or off is material", () => {
  const on = comparePlans(sig(), sig([NIGHT, MAIN], {}, true), makeConfig());
  assert.equal(on.material, true);
  assert.match(on.lines.join(" "), /Breakdown plan is now on/);
  const off = comparePlans(sig([NIGHT, MAIN], {}, true), sig(), makeConfig());
  assert.equal(off.material, true);
  assert.match(off.lines.join(" "), /Breakdown plan is now off/);
});

test("a change in the planned snow alone is reported but not material", () => {
  const change = comparePlans(sig(), sig([NIGHT, MAIN], { planCm: 10.5 }), makeConfig());
  assert.equal(change.material, false);
  assert.deepEqual(change.lines, ["Petawawa: planned snow changed from 9 cm to 10.5 cm."]);
});

test("a change in Pembroke is reported under Pembroke's name", () => {
  const next = sig();
  next.towns.pembroke = townSig([{ id: "pembroke:2027-01-12T21:night:1", rollAt: ROLL, done: false }], { planCm: 7 });
  const change = comparePlans(sig(), next, makeConfig());
  assert.equal(change.material, true);
  assert.ok(change.lines.every((line) => line.startsWith("Pembroke: ")));
});

test("a signature saved before passes were listed is still compared by pass count and first roll", () => {
  const count = comparePlans(oldSig(), oldSig({ passCount: 3 }), makeConfig());
  assert.equal(count.material, true);
  assert.deepEqual(count.lines, ["Petawawa: the number of passes changed from 2 to 3."]);
  const roll = comparePlans(oldSig(), oldSig({ firstRollAt: ROLL - 45 * 60000 }), makeConfig());
  assert.equal(roll.material, true);
  assert.match(roll.lines.join(" "), /first roll moved 45 min earlier/);
  assert.deepEqual(comparePlans(oldSig(), oldSig(), makeConfig()), { material: false, lines: ["No change from the last plan."] });
});

test("an old signature compared with a new one falls back to pass count and first roll", () => {
  // The old one has no pass list, so the two cannot be compared pass by pass.
  assert.deepEqual(comparePlans(oldSig(), sig(), makeConfig()), { material: false, lines: ["No change from the last plan."] });
});

test("no change line contains an em dash, an en dash or a doubled period", () => {
  const cases: [PlanSignature, PlanSignature][] = [
    [sig(), sig([done(NIGHT), movedBy(MAIN, 90), RETURN], { status: "STANDBY", planCm: 14 }, true)],
    [sig(), sig([])],
    [sig([]), sig()],
    [sig([done(NIGHT), MAIN]), sig()],
    [oldSig(), oldSig({ status: "STAND_DOWN", passCount: 0, firstRollAt: null, planCm: 2 })],
  ];
  for (const [before, after] of cases) {
    for (const line of comparePlans(before, after, makeConfig()).lines) assert.doesNotMatch(line, /[\u2013\u2014]|NaN|undefined|\.\./);
  }
});
