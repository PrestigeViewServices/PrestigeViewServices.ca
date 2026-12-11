import { test } from "node:test";
import assert from "node:assert/strict";
import type { ScoutAppView } from "../lib/pass-advisor/app-contract";
import { NO_PLAN_HEADLINE, planIsStale, sortFlags, toAppView } from "../lib/pass-advisor/app-view";
import { buildPlan } from "../lib/pass-advisor/engine";
import type { RunRecord, ScoutView, StormRecord } from "../lib/pass-advisor/server/records";
import { HOUR, MINUTE } from "../lib/pass-advisor/time";
import type { Flag, Plan } from "../lib/pass-advisor/types";
import { at, makeConfig, makeEvent, makeInput, makeOutlook } from "./fixtures/pass-advisor-config";

/**
 * Scout in My PVS: the view the app is handed. Everything here is made up:
 * the times, the snow, the names, the notes.
 */

const NOW = at("2027-01-12", "18:00");
const URL = "https://example.test/admin/pass-advisor";
const EM = "\u2014";

function makePlan(): Plan {
  const config = makeConfig();
  const pet = makeEvent({ town: "petawawa", startAt: at("2027-01-12", "22:00"), hourlyCm: [2, 3, 3, 2, 2], ice: { freezingRainMm: 3 } });
  const pem = makeEvent({ town: "pembroke", startAt: at("2027-01-12", "23:00"), hourlyCm: [1, 2, 2, 2] });
  const plan = buildPlan(makeInput({ now: NOW, config, petawawa: [pet], pembroke: [pem], saltCustomers: { petawawa: 7, pembroke: 3 } }));
  // Flags in the wrong order, with an em dash, so the sorting and the dash clean-up are both seen.
  const extra: Flag[] = [
    { level: "info", code: "TEST_INFO", text: `Info line ${EM} first in the list`, why: "Made up." },
    { level: "warn", code: "TEST_WARN", text: "A warning", why: `Because ${EM} made up` },
    { level: "critical", code: "TEST_CRIT", text: "Critical line", why: "Made up." },
  ];
  plan.towns.petawawa.flags = [...extra, ...plan.towns.petawawa.flags];
  plan.towns.pembroke.headline = `Pembroke ${EM} test headline`;
  plan.assumptions = [...plan.assumptions, "A stand-in value is in use.", "A stand-in value is in use."];
  return plan;
}

function makeRun(plan: Plan): RunRecord {
  return {
    id: "run-1",
    createdAt: NOW - 5 * MINUTE,
    trigger: "cron",
    stormId: "storm-1",
    plan,
    outlooks: { petawawa: makeOutlook("petawawa"), pembroke: makeOutlook("pembroke") },
    change: { material: true, lines: [`First roll moved ${EM} now 21:30.`] },
    words: { source: "rules", model: null, explanation: `Snow tonight ${EM} plan below.\n\nSecond paragraph.`, customer: [] },
    official: { petawawa: null, pembroke: null },
    observation: null,
  };
}

function makeStorm(over: Partial<StormRecord> = {}): StormRecord {
  return {
    id: "storm-1",
    label: "Storm of Tue Jan 12",
    startAt: NOW,
    endAt: NOW + 6 * HOUR,
    status: "open",
    shadow: false,
    state: { down: ["TR2"], donePassIds: [], onCall: [], pinnedRolls: {} },
    dispatch: null,
    publishedAt: null,
    actual: null,
    review: null,
    costCents: null,
    closedAt: null,
    createdAt: NOW - HOUR,
    ...over,
  };
}

function makeView(over: Partial<ScoutView> = {}): ScoutView {
  const plan = makePlan();
  return {
    config: makeConfig(),
    configProblems: ["Route minutes are blank for one route.", "A stand-in value is in use."],
    run: makeRun(plan),
    previous: { id: "run-0", createdAt: NOW - HOUR },
    storm: makeStorm(),
    shadow: { shadow: true, remaining: 2 },
    measurements: [{ id: "m1", town: "petawawa", cm: 4, at: NOW - 30 * MINUTE, note: `Yard ${EM} north side`, by: "Test Dispatcher" }],
    acks: [],
    crewTotal: 5,
    feeds: [{ feed: "open-meteo", town: "petawawa", ok: true, fetchedAt: NOW - 20 * MINUTE, ageMinutes: 20, error: "should not cross" }],
    aiOn: false,
    ...over,
  };
}

/** Every string anywhere in the answer. */
function strings(v: unknown, out: string[] = []): string[] {
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) for (const x of v) strings(x, out);
  else if (v && typeof v === "object") for (const x of Object.values(v)) strings(x, out);
  return out;
}

const forRole = (role: "admin" | "manager" | "dispatcher", view = makeView()): ScoutAppView =>
  toAppView(view, { role, now: NOW, scoutUrl: URL });

test("app view: both towns, Petawawa first, with the plan's own call", () => {
  const v = forRole("dispatcher");
  assert.deepEqual(v.towns.map((t) => t.town), ["petawawa", "pembroke"]);
  assert.deepEqual(v.towns.map((t) => t.name), ["Petawawa", "Pembroke"]);
  const plan = makeView().run!.plan;
  assert.equal(v.towns[0].status, plan.towns.petawawa.status);
  assert.equal(v.towns[0].passes.length, plan.towns.petawawa.passes.length);
  assert.ok(v.towns[0].event, "Petawawa has an event");
  assert.equal(v.madeAt, NOW - 5 * MINUTE);
  assert.equal(v.trigger, "cron");
  assert.equal(v.scoutUrl, URL);
  assert.equal(v.timezone, makeConfig().timezone);
});

test("app view: money only for the owner", () => {
  assert.equal(forRole("manager").money, null);
  assert.equal(forRole("dispatcher").money, null);
  const admin = forRole("admin");
  assert.ok(admin.money);
  const plan = makeView().run!.plan;
  assert.equal(admin.money.totalCostCents, plan.money.totalCostCents);
  assert.equal(admin.money.netCents, plan.money.netCents);
  assert.equal(Object.keys(admin.money).sort().join(","), "complete,costPerContractDrivewayCents,netCents,paysForItself,totalCostCents,verdict");
  // Nothing money-shaped hides anywhere else for a manager.
  assert.ok(!JSON.stringify(forRole("manager")).match(/Cents/));
});

test("app view: flags come critical first, then warn, then info", () => {
  const flags = forRole("dispatcher").towns[0].flags;
  const rank = { critical: 0, warn: 1, info: 2 } as const;
  for (let i = 1; i < flags.length; i++) assert.ok(rank[flags[i - 1].level] <= rank[flags[i].level], `flag ${i} out of order`);
  assert.equal(flags[0].level, "critical");
  assert.ok(flags.some((f) => f.code === "TEST_INFO"));
  // Within a level the plan's own order is kept.
  const s = sortFlags([{ level: "info", n: 1 }, { level: "critical", n: 2 }, { level: "info", n: 3 }, { level: "warn", n: 4 }] as const);
  assert.deepEqual(s.map((f) => f.n), [2, 4, 1, 3]);
});

test("app view: no em dash anywhere, and no address-like text", () => {
  for (const role of ["admin", "manager", "dispatcher"] as const) {
    const all = strings(forRole(role));
    for (const s of all) assert.ok(!s.includes(EM) && !s.includes("\u2013"), `dash in: ${s}`);
    const text = all.join("\n");
    // The yard address in the settings never crosses, nor any street-shaped line.
    assert.ok(!text.includes("Example Yard Road"), "yard address leaked");
    assert.ok(!/\b\d{1,5}\s+[A-Z][a-z]+\s+(Road|Rd|Street|St|Avenue|Ave|Drive|Dr|Crescent|Cres|Court|Crt|Lane|Way)\b/.test(text), "address-like text");
    assert.ok(!/\b\d{3}[-. ]\d{3}[-. ]\d{4}\b/.test(text), "phone-like text");
    assert.ok(!/@[a-z0-9-]+\.[a-z]/i.test(text), "email-like text");
  }
});

test("app view: salt is a count, never a list", () => {
  const v = forRole("admin");
  const plan = makeView().run!.plan;
  assert.equal(v.towns[0].salt.customers, plan.towns.petawawa.salt.customers);
  assert.equal(typeof v.towns[0].salt.customers, "number");
  assert.deepEqual(Object.keys(v.towns[0].salt).sort(), ["applyAt", "customers", "reason", "recommended", "slushClearBy"]);
});

test("app view: the storm, the units, the switches and the setup notes", () => {
  const v = forRole("dispatcher");
  assert.equal(v.storm?.id, "storm-1");
  assert.equal(v.storm?.published, false);
  assert.equal(v.storm?.version, null);
  assert.deepEqual(v.storm?.readBy, []);
  assert.equal(v.storm?.crewTotal, 5);
  assert.equal(v.shadowEventsLeft, 2);
  assert.deepEqual(v.down, ["TR2"]);
  assert.deepEqual(v.units.map((u) => u.id), makeConfig().units.map((u) => u.id));
  assert.ok(v.units.every((u) => u.label.startsWith(u.id)));
  // Settings problems and the plan's stand-ins, each once.
  assert.equal(v.setup.filter((s) => s === "A stand-in value is in use.").length, 1);
  assert.ok(v.setup.includes("Route minutes are blank for one route."));
  assert.deepEqual(v.changes, ["First roll moved, now 21:30."]);
  assert.equal(v.explanationBy, "rules");
  // A dispatcher gets the rule-written words, built fresh; the owner gets the stored words, paragraphs kept.
  assert.ok(v.explanation.length > 0 && !v.explanation.includes("Second paragraph."));
  assert.ok(forRole("admin").explanation.includes("\n\nSecond paragraph."));
  assert.deepEqual(v.feeds, [{ feed: "open-meteo", town: "petawawa", ok: true, ageMinutes: 20 }]);
  assert.deepEqual(v.measurements.map((m) => [m.town, m.cm, m.by]), [["petawawa", 4, "Test Dispatcher"]]);
});

test("app view: a change that does not matter is not listed", () => {
  const view = makeView();
  view.run!.change = { material: false, lines: ["Small shift."] };
  assert.deepEqual(forRole("manager", view).changes, []);
});

test("app view: who read the published plan", () => {
  const view = makeView({
    storm: makeStorm({
      publishedAt: NOW - HOUR,
      dispatch: { version: 3, approvedAt: NOW - HOUR, approvedBy: "Test Owner", runId: "run-1", plan: makeView().run!.plan, sections: [], text: "" },
    }),
    acks: [{ memberId: "c1", memberName: "Test Operator", crewName: "Test Crew", at: NOW - 10 * MINUTE }],
  });
  const v = forRole("dispatcher", view);
  assert.equal(v.storm?.published, true);
  assert.equal(v.storm?.version, 3);
  assert.deepEqual(v.storm?.readBy, [{ name: "Test Operator", crew: "Test Crew", at: NOW - 10 * MINUTE }]);
});

test("app view: before the first plan both towns still come back, standing down, and no money", () => {
  const view = makeView({ run: null, previous: null, storm: null });
  const v = forRole("admin", view);
  assert.equal(v.madeAt, null);
  assert.equal(v.trigger, null);
  assert.equal(v.storm, null);
  assert.equal(v.money, null);
  assert.deepEqual(v.towns.map((t) => [t.town, t.status, t.phase, t.headline]), [
    ["petawawa", "STAND_DOWN", "clear", NO_PLAN_HEADLINE],
    ["pembroke", "STAND_DOWN", "clear", NO_PLAN_HEADLINE],
  ]);
  assert.deepEqual(v.towns[0].passes, []);
  assert.equal(v.towns[0].event, null);
  assert.deepEqual(v.crew, { shifts: [], secondCrew: { needed: false, reason: "" } });
  assert.deepEqual(v.changes, []);
  assert.equal(v.explanation, "");
  assert.deepEqual(v.down, []);
  assert.deepEqual(v.setup, ["Route minutes are blank for one route.", "A stand-in value is in use."]);
  for (const s of strings(v)) assert.ok(!s.includes(EM));
});

test("app view: a closed storm is not shown as the one being worked", () => {
  const v = forRole("dispatcher", makeView({ storm: makeStorm({ status: "closed" }) }));
  assert.equal(v.storm, null);
  assert.deepEqual(v.down, makeView().run!.plan.down);
});

test("app view: a plan is stale with no run, or once it is older than the pull cadence", () => {
  const view = makeView();
  assert.equal(planIsStale({ run: null, config: view.config }, NOW), true);
  assert.equal(planIsStale(view, NOW), false);
  assert.equal(planIsStale(view, NOW + 2 * 24 * HOUR), true);
});

test("app view: an explanation that talks money reaches only the owner; anyone else gets the rule-written words", () => {
  const view = makeView();
  view.run!.words = { source: "ai", model: "test-model", explanation: "Two passes tonight. The event costs about $412 in fuel and wages.", customer: [] };
  const admin = forRole("admin", view);
  assert.equal(admin.explanationBy, "ai");
  assert.ok(admin.explanation.includes("$412"));
  for (const role of ["manager", "dispatcher"] as const) {
    const v = forRole(role, view);
    assert.equal(v.explanationBy, "rules", role);
    assert.ok(v.explanation.length > 20, role);
    assert.ok(!v.explanation.includes("$412") && !v.explanation.includes("$"), role);
    assert.ok(!/\b(costs?|prices?|revenue|wages?|cents|fees?)\b/i.test(v.explanation), role);
  }
  // Money worded without any money word still never reaches anyone but the owner: they never get the AI's words.
  for (const explanation of ["The event does not pay for itself.", "Pembroke runs at a loss of 410 this event.", "Profit is thin.", "Two passes tonight, first roll at 21:30."]) {
    view.run!.words = { source: "ai", model: "test-model", explanation, customer: [] };
    assert.equal(forRole("admin", view).explanation, explanation);
    for (const role of ["manager", "dispatcher"] as const) {
      const v = forRole(role, view);
      assert.equal(v.explanationBy, "rules", `${role}: ${explanation}`);
      assert.ok(!v.explanation.includes(explanation), `${role}: ${explanation}`);
    }
  }
});

test("app view: setup notes about money are left out for everyone but the owner", () => {
  const view = makeView({ configProblems: ["The fuel price is a stand-in.", "Route minutes are blank for one route.", "Event cost uses $45 an hour."] });
  const admin = forRole("admin", view).setup;
  assert.ok(admin.includes("The fuel price is a stand-in."));
  assert.ok(admin.includes("Event cost uses $45 an hour."));
  for (const role of ["manager", "dispatcher"] as const) {
    const setup = forRole(role, view).setup;
    assert.ok(setup.includes("Route minutes are blank for one route."), role);
    assert.ok(!setup.some((s) => /price|cost|\$/i.test(s)), role);
  }
});
