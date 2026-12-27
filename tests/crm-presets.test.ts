import "./fixtures/crm-on";
import { test } from "node:test";
import assert from "node:assert/strict";
import { DRIVEWAY_TIER_DEFS } from "../lib/content/winter-packages";
import { senderReady, smsText } from "../lib/crm/messaging";
import { TEMPLATE_AUTOMATION, TEMPLATE_KINDS } from "../lib/crm/message-shared";
import { MAX_PEOPLE, assigneeNames, isPersonId, sameAssignees, toAssignees, whoLabel } from "../lib/crm/people-shared";
import { presetInputSchema, priceLines, toLabels, toPresetLines, unpriced } from "../lib/crm/preset-shared";
import { STARTER_PRESETS, starterLines } from "../lib/crm/preset-starter";
import { DIVISIONS, jobInputSchema, visitInputSchema } from "../lib/crm/schedule-shared";

/** Job presets, people on jobs and the booking confirmation: the rules that need no database. Everyone is made up. */

const line = (name: string, unitPriceCents = 0) => ({ name, description: "", qtyHundredths: 100, unitPriceCents, unitCostCents: 0, taxable: true });
const ID_A = "cmtestperson0000000000001";
const ID_B = "cmtestperson0000000000002";

/* ---------- the starter set ---------- */

test("the starter set has a preset for every service PVS sells", () => {
  const names = STARTER_PRESETS.map((p) => p.name.toLowerCase()).join(" | ");
  for (const wanted of [
    "lawn mowing", "spring cleanup", "fall cleanup", "aeration", "dethatching", "overseeding", "property maintenance",
    "window cleaning: exterior", "window cleaning: inside and out", "gutter cleaning", "pressure washing", "house washing",
    "seasonal snow removal", "residential snow removal: per visit", "walkway snow service", "salting and de-icing",
  ]) {
    assert.ok(names.includes(wanted), `no preset for "${wanted}"`);
  }
});

test("every starter preset is complete: its own key, a known service type, a description, a checklist and at least one line", () => {
  const keys = STARTER_PRESETS.map((p) => p.key);
  assert.equal(new Set(keys).size, keys.length, "keys repeat");
  assert.equal(new Set(STARTER_PRESETS.map((p) => p.name)).size, STARTER_PRESETS.length, "names repeat");
  for (const p of STARTER_PRESETS) {
    assert.match(p.key, /^[a-z][a-z0-9_]+$/, p.key);
    assert.ok((DIVISIONS as readonly string[]).includes(p.division), `${p.key}: ${p.division}`);
    assert.ok(p.description.trim().length > 20, `${p.key} needs a description`);
    assert.ok(p.checklist.length > 0, `${p.key} needs a checklist`);
    assert.ok(p.lines.length > 0, `${p.key} needs a line`);
    if (p.kind === "recurring") assert.ok(p.repeat, `${p.key} repeats but does not say how often`);
    // It must pass the same check a preset typed in by the owner passes.
    const parsed = presetInputSchema.safeParse({ name: p.name, division: p.division, description: p.description, kind: p.kind, repeat: p.kind === "recurring" ? p.repeat : null, checklist: p.checklist, instructions: p.instructions ?? "" });
    assert.ok(parsed.success, `${p.key}: ${parsed.success ? "" : parsed.error.issues[0]?.message}`);
    assert.equal(toPresetLines(starterLines(p)).length, p.lines.length, `${p.key} has a line the job form would refuse`);
  }
});

test("no price is made up: only the seasonal snow passes carry one, and it is the owner's single-driveway price", () => {
  const priced = STARTER_PRESETS.filter((p) => starterLines(p).some((l) => l.unitPriceCents !== 0));
  assert.deepEqual(priced.map((p) => p.key).sort(), DRIVEWAY_TIER_DEFS.map((t) => `snow_seasonal_${t.slug.toLowerCase()}`).sort());
  for (const t of DRIVEWAY_TIER_DEFS) {
    const p = STARTER_PRESETS.find((x) => x.key === `snow_seasonal_${t.slug.toLowerCase()}`)!;
    assert.deepEqual(starterLines(p).map((l) => l.unitPriceCents), [t.priceCents.ONE_CAR]);
    // The crew notes must not carry a price.
    assert.doesNotMatch(`${p.instructions} ${p.checklist.join(" ")}`, /\$\s?\d/);
  }
  // Everything else waits for the owner: every line at $0, and no dollar figure hidden in the wording.
  for (const p of STARTER_PRESETS.filter((x) => !priced.includes(x))) {
    assert.equal(unpriced(starterLines(p)), p.lines.length, p.key);
    assert.doesNotMatch(`${p.description} ${p.instructions ?? ""} ${p.lines.map((l) => `${l.name} ${l.description ?? ""}`).join(" ")}`, /\$\s?\d/, `${p.key} mentions a price`);
  }
});

/* ---------- pricing a preset ---------- */

test("a preset line at $0 takes the price-list price of the item with the same name; a line with its own price keeps it", () => {
  const catalog = [
    { name: "Gutter Cleaning", unitPriceCents: 18_000, unitCostCents: 6_000, taxable: true },
    { name: "Lawn mowing", unitPriceCents: 5_500, unitCostCents: 2_400, taxable: false },
  ];
  const out = priceLines([line("gutter cleaning"), line("Lawn mowing", 7_000), line("Something not on the list")], catalog);
  assert.deepEqual(out.map((l) => [l.unitPriceCents, l.unitCostCents]), [[18_000, 6_000], [7_000, 0], [0, 0]]);
  assert.equal(out[1].taxable, true, "a line with its own price keeps its own tax setting");
  assert.equal(unpriced(out), 1);
});

test("lines and checklists read back from storage drop anything malformed", () => {
  assert.equal(toPresetLines([line("Good line"), { name: "" }, "nonsense", null, { name: "No numbers" }]).length, 1);
  assert.deepEqual(toPresetLines("not a list"), []);
  assert.deepEqual(toLabels(["  Close the gate ", "", 4, null, "Photo when done"]), ["Close the gate", "Photo when done"]);
});

test("a repeating preset must say how often", () => {
  assert.equal(presetInputSchema.safeParse({ name: "Weekly mowing", kind: "recurring" }).success, false);
  assert.equal(presetInputSchema.safeParse({ name: "Weekly mowing", kind: "recurring", repeat: "weekly" }).success, true);
  assert.equal(presetInputSchema.safeParse({ name: "  " }).success, false);
});

/* ---------- people on a job ---------- */

test("people stored on a job are read back safely: no repeats, no junk, a sensible limit", () => {
  const stored = [{ id: ID_A, name: " Sam Lead " }, { id: ID_A, name: "Sam again" }, { id: "x", name: "Too short an id" }, { id: ID_B, name: "" }, "nonsense", null, { id: ID_B, name: "Alex Tech" }];
  assert.deepEqual(toAssignees(stored), [{ id: ID_A, name: "Sam Lead" }, { id: ID_B, name: "Alex Tech" }]);
  assert.deepEqual(toAssignees(null), []);
  assert.deepEqual(toAssignees({ id: ID_A, name: "Not a list" }), []);
  const crowd = Array.from({ length: MAX_PEOPLE + 5 }, (_, i) => ({ id: `cmtestperson${String(i).padStart(13, "0")}`, name: `Person ${i}` }));
  assert.equal(toAssignees(crowd).length, MAX_PEOPLE);
  assert.equal(assigneeNames(stored), "Sam Lead, Alex Tech");
});

test("the same people in another order count as no change", () => {
  const a = [{ id: ID_A, name: "Sam Lead" }, { id: ID_B, name: "Alex Tech" }];
  assert.equal(sameAssignees(a, [...a].reverse()), true);
  assert.equal(sameAssignees(a, [a[0]]), false);
  assert.equal(sameAssignees(null, []), true);
});

test("a list shows the crew, the people, or both, and only says No crew when there is neither", () => {
  const people = [{ id: ID_A, name: "Sam Lead" }, { id: ID_B, name: "Alex Tech" }];
  assert.equal(whoLabel("Crew 1", people), "Crew 1 · Sam Lead, Alex Tech");
  assert.equal(whoLabel(null, people), "Sam Lead, Alex Tech");
  assert.equal(whoLabel("Crew 1", null), "Crew 1");
  assert.equal(whoLabel(null, []), "No crew");
  assert.equal(whoLabel(undefined, [], ""), "");
});

test("the job and visit forms only accept ids that look like a person's id, and not too many", () => {
  assert.equal(isPersonId(ID_A), true);
  for (const bad of ["", "short", "has spaces in it here", "x".repeat(41), "drop table;--aaaa", 12345678, null]) assert.equal(isPersonId(bad), false, String(bad));
  assert.deepEqual(jobInputSchema.parse({ title: "Gutter cleaning" }).assignees, []);
  assert.deepEqual(jobInputSchema.parse({ title: "Gutter cleaning", assignees: [ID_A, ID_B] }).assignees, [ID_A, ID_B]);
  assert.equal(jobInputSchema.safeParse({ title: "Gutter cleaning", assignees: ["not an id!"] }).success, false);
  assert.equal(jobInputSchema.safeParse({ title: "Gutter cleaning", assignees: Array.from({ length: MAX_PEOPLE + 1 }, (_, i) => `cmtestperson${String(i).padStart(13, "0")}`) }).success, false);
  assert.equal(visitInputSchema.safeParse({ title: "Gutter cleaning", assignees: ["not an id!"] }).success, false);
});

/* ---------- booking confirmation ---------- */

test("the booking confirmation has no automation switch: it can only go when staff press send", () => {
  assert.ok((TEMPLATE_KINDS as readonly string[]).includes("visit_booked"));
  assert.equal(TEMPLATE_AUTOMATION.visit_booked, null);
});

test("a channel counts as set up only when every key its provider needs is there", () => {
  const twilio = { TWILIO_ACCOUNT_SID: "made-up-sid", TWILIO_AUTH_TOKEN: "made-up-token", TWILIO_FROM_NUMBER: "+16135550100" };
  assert.equal(senderReady("sms", {}), false);
  assert.equal(senderReady("sms", twilio), true);
  for (const k of Object.keys(twilio)) assert.equal(senderReady("sms", { ...twilio, [k]: "" }), false, `${k} missing`);
  assert.equal(senderReady("email", twilio), false);
  assert.equal(senderReady("email", { RESEND_API_KEY: "made-up-key" }), true);
});

test("the text shown in the preview is the text that is stored: wrapping it a second time changes nothing", () => {
  const once = smsText("Hi Jordan, your Gutter cleaning is booked for Thursday, June 10.");
  assert.equal(smsText(once), once);
  assert.match(once, /^Prestige View Services: /);
  assert.match(once, /Reply STOP to opt out\.$/);
});
