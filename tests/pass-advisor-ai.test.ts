import { test } from "node:test";
import assert from "node:assert/strict";

import type { AiReply, NoticePair, TextCheck } from "../lib/pass-advisor/ai-shared";
import {
  AI_DAILY_ATTEMPT_CAP, AI_EFFORT, AI_MAX_TOKENS, AI_SYSTEM_PROMPT, NOTICE_MAX_CHARS,
  aiAttemptGate, buildAiRequest, hasClockTime, mentionsMoney, parseAiReply, screenAiReply,
} from "../lib/pass-advisor/ai-shared";
import { SCOUT_SIGN_OFF } from "../lib/pass-advisor/brand";
import { aiWords } from "../lib/pass-advisor/server/ai";
import { aiFacts, checkAiText, customerDrafts, explainPlan } from "../lib/pass-advisor/text";
import { HOUR, MINUTE } from "../lib/pass-advisor/time";
import type { Plan, SaltCall, TierCall, TownId, TownOutlook, TownPlan } from "../lib/pass-advisor/types";
import { at, makeConfig, makeEvent, makeOutlook } from "./fixtures/pass-advisor-config";

// Everything here is made up. The real API is never called from these tests.
const FACTS = [
  "MADE-UP FACT SHEET",
  "petawawa: GO. Plan number 12 cm (8 low, 10 likely, 12 high).",
  "Pass 1 rolls 2:30 a.m., target finish 6:15 a.m., deadline 7:00 a.m.",
  "Watch for: the high estimate reaching 15 cm.",
].join("\n");
const WANTED: NoticePair[] = [
  { town: "petawawa", tier: "platinum" },
  { town: "petawawa", tier: "gold" },
  { town: "pembroke", tier: "silver" },
];
const MODEL = "made-up-model-1";
const DASHES = /[–—]/;

type Body = {
  model: string;
  max_tokens: number;
  system: string;
  messages: { role: string; content: string }[];
  output_config: { effort: string; format: { type: string; schema: unknown } };
};
type Schema = {
  additionalProperties: boolean;
  required: string[];
  properties: {
    explanation: { type: string };
    customer: { items: { additionalProperties: boolean; required: string[]; properties: { town: { enum: string[] }; tier: { enum: string[] }; text: { type: string } } } };
  };
};
const request = (facts = FACTS, wanted = WANTED, model = MODEL) => buildAiRequest(facts, wanted, model);
const bodyOf = (r: { body: object }): Body => r.body as Body;
const schemaOf = (r: { schema: object }): Schema => r.schema as Schema;

// ---------------------------------------------------------------------------
// The prompt
// ---------------------------------------------------------------------------

test("the user message carries the fact sheet word for word", () => {
  assert.ok(request().user.includes(FACTS));
});

test("the fact sheet and the list of pairs are the only parts of the user message that change", () => {
  const withFacts = request("FACTS-GO-HERE").user;
  const withNone = request("").user;
  assert.equal(withFacts.replace("FACTS-GO-HERE", ""), withNone);
});

test("the instructions are the same fixed text whatever the plan", () => {
  assert.equal(request().system, AI_SYSTEM_PROMPT);
  assert.equal(request("another made-up sheet", [], "another-model").system, AI_SYSTEM_PROMPT);
});

const RULES: [string, string][] = [
  ["it is a veteran snow and ice operations manager", "veteran snow and ice operations manager"],
  ["it works to the standard of a large professional contractor", "standard of a large professional contractor"],
  ["the standard means phased storm response", "phased storm response"],
  ["the standard means service-level tiers", "service-level tiers"],
  ["the standard means documented decisions", "documented decisions"],
  ["the reader is a dispatcher at 3 a.m.", "dispatcher who is reading it at 3 a.m."],
  ["explain the call and the reasons in plain language", "Explain the call and the reasons in plain language"],
  ["the plan is already made and final", "That plan is final"],
  ["use only numbers and times from the fact sheet, exactly as written", "Use only numbers and times that appear in the fact sheet, exactly as written"],
  ["add no new numbers of any kind", "Add no new numbers, times, amounts, percentages or dollar figures of any kind"],
  ["do not change any decision", "Do not change any decision"],
  ["say what would change the plan, from the watch-fors in the facts", "what would change the plan (only the watch-fors the fact sheet itself raises"],
  ["customer notices never promise or mention a clock time", "Customer notices never promise or mention a clock time"],
  ["customer notices never mention prices", "Customer notices never mention prices"],
  ["customer notices stay under the length limit", `under ${NOTICE_MAX_CHARS} characters`],
  ["customer notices are signed with the business name", `signed with: ${SCOUT_SIGN_OFF}`],
  ["no em dashes or en dashes", "No em dashes and no en dashes"],
  ["Canadian spelling", "Canadian spelling"],
  ["no emoji", "No emoji"],
  ["write a notice only for the pairs that are listed", "one for each town and package pair the user message lists, and no others"],
];
for (const [rule, phrase] of RULES) {
  test(`the instructions tell the model: ${rule}`, () => {
    assert.ok(AI_SYSTEM_PROMPT.includes(phrase), `missing: ${phrase}`);
  });
}

test("the length limit for a customer notice is 320 characters", () => {
  assert.equal(NOTICE_MAX_CHARS, 320);
});

test("the instructions and the request frame contain no em dash or en dash themselves", () => {
  assert.equal(DASHES.test(AI_SYSTEM_PROMPT), false);
  assert.equal(DASHES.test(request("").user), false);
  assert.equal(DASHES.test(JSON.stringify(request("").schema)), false);
});

test("the user message asks for one notice for each wanted pair", () => {
  const { user } = request();
  for (const line of ["- petawawa, platinum", "- petawawa, gold", "- pembroke, silver"]) assert.ok(user.includes(line), line);
  assert.ok(user.includes("and no others"));
});

test("a pair that was not wanted is not asked for", () => {
  assert.equal(request().user.includes("bronze"), false);
});

test("a pair listed twice is asked for once", () => {
  const { user } = request(FACTS, [WANTED[0], WANTED[0], WANTED[1]]);
  assert.equal(user.split("- petawawa, platinum").length - 1, 1);
});

test("with no pairs wanted the user message asks for an empty customer list", () => {
  const { user } = request(FACTS, []);
  assert.ok(user.includes("return an empty customer list"));
  assert.equal(user.includes("- petawawa"), false);
});

// ---------------------------------------------------------------------------
// The request body
// ---------------------------------------------------------------------------

test("the request body names the model it was given", () => {
  assert.equal(bodyOf(request()).model, MODEL);
});

test("the request body carries the JSON schema as the required output format", () => {
  const r = request();
  assert.deepEqual(bodyOf(r).output_config.format, { type: "json_schema", schema: r.schema });
});

test("the request body is one system prompt and one user message", () => {
  const r = request();
  assert.equal(bodyOf(r).system, r.system);
  assert.deepEqual(bodyOf(r).messages, [{ role: "user", content: r.user }]);
});

test("the request body has only the fields the API needs: no tools, no thinking or sampling settings, no customer-data fields", () => {
  assert.deepEqual(Object.keys(request().body).sort(), ["max_tokens", "messages", "model", "output_config", "system"]);
  assert.deepEqual(Object.keys(bodyOf(request()).output_config).sort(), ["effort", "format"]);
});

test("apart from the fact sheet the request holds no words for customer details", () => {
  const frame = JSON.stringify(request("").body).toLowerCase();
  for (const word of ["address", "phone", "email", "gate", "salt list", "postal"]) assert.equal(frame.includes(word), false, word);
});

test("the request body asks for a modest reply at the lightest effort", () => {
  const body = bodyOf(request());
  assert.equal(body.max_tokens, AI_MAX_TOKENS);
  assert.ok(AI_MAX_TOKENS >= 1500 && AI_MAX_TOKENS <= 2000);
  assert.equal(body.output_config.effort, AI_EFFORT);
  assert.equal(AI_EFFORT, "low");
});

test("the same inputs build the same request every time", () => {
  assert.equal(JSON.stringify(request().body), JSON.stringify(request().body));
});

test("the schema asks for an explanation and a customer list and allows nothing else", () => {
  const s = schemaOf(request());
  assert.deepEqual(s.required, ["explanation", "customer"]);
  assert.equal(s.additionalProperties, false);
  assert.deepEqual(Object.keys(s.properties).sort(), ["customer", "explanation"]);
});

test("the schema allows only our two towns and four packages on a customer notice", () => {
  const item = schemaOf(request()).properties.customer.items;
  assert.deepEqual(item.properties.town.enum, ["petawawa", "pembroke"]);
  assert.deepEqual(item.properties.tier.enum, ["platinum", "gold", "silver", "bronze"]);
  assert.deepEqual(item.required, ["town", "tier", "text"]);
  assert.equal(item.additionalProperties, false);
});

// ---------------------------------------------------------------------------
// Reading the reply
// ---------------------------------------------------------------------------

const GOOD: AiReply = {
  explanation: "Petawawa is a GO. The plan number is 12 cm, so Gold and Platinum get the night pass.",
  customer: [{ town: "petawawa", tier: "gold", text: `Snow is on the way. We will clear your driveway overnight, before the morning. ${SCOUT_SIGN_OFF}` }],
};
/** A made-up Messages API response whose text is `text`. */
const apiResponse = (text: string, over: Record<string, unknown> = {}) => ({
  id: "msg_made_up", type: "message", role: "assistant", model: MODEL, stop_reason: "end_turn",
  content: [{ type: "thinking", thinking: "", signature: "made-up" }, { type: "text", text }],
  ...over,
});

test("a good API response gives back the explanation and the customer notices", () => {
  assert.deepEqual(parseAiReply(apiResponse(JSON.stringify(GOOD))), GOOD);
});

test("a reply split over several text blocks is read as one", () => {
  const json = JSON.stringify(GOOD);
  const response = apiResponse("", { content: [{ type: "text", text: json.slice(0, 40) }, { type: "text", text: json.slice(40) }] });
  assert.deepEqual(parseAiReply(response), GOOD);
});

test("a reply with a sentence before and after the JSON is still read", () => {
  assert.deepEqual(parseAiReply(apiResponse(`Here is the briefing.\n${JSON.stringify(GOOD)}\nLet me know if you need more.`)), GOOD);
});

test("a reply inside a code fence is still read", () => {
  assert.deepEqual(parseAiReply(apiResponse("```json\n" + JSON.stringify(GOOD, null, 2) + "\n```")), GOOD);
});

test("stray braces in the text around the JSON do not stop it being read", () => {
  assert.deepEqual(parseAiReply(apiResponse(`Using the shape {explanation, customer} as asked: ${JSON.stringify(GOOD)}`)), GOOD);
});

test("braces and quotes inside the explanation do not confuse the reader", () => {
  const tricky: AiReply = { explanation: "The sheet says \"GO\" {for now} and } nothing else.", customer: [] };
  assert.deepEqual(parseAiReply(apiResponse(`Note: ${JSON.stringify(tricky)}`)), tricky);
});

test("the JSON as a plain string is read", () => {
  assert.deepEqual(parseAiReply(JSON.stringify(GOOD)), GOOD);
});

test("the reply object itself is read", () => {
  assert.deepEqual(parseAiReply(GOOD), GOOD);
});

test("a reply with no customer list is read as having no notices", () => {
  assert.deepEqual(parseAiReply(apiResponse(JSON.stringify({ explanation: "Stand down." }))), { explanation: "Stand down.", customer: [] });
});

test("an explanation of the wrong type makes the whole reply unreadable", () => {
  assert.equal(parseAiReply(apiResponse(JSON.stringify({ explanation: 12, customer: [] }))), null);
  assert.equal(parseAiReply({ explanation: ["a list"], customer: [] }), null);
});

test("an empty explanation makes the whole reply unreadable", () => {
  assert.equal(parseAiReply(apiResponse(JSON.stringify({ explanation: "   ", customer: [] }))), null);
});

test("a customer list of the wrong type is read as no notices", () => {
  assert.deepEqual(parseAiReply(apiResponse(JSON.stringify({ explanation: "Go.", customer: "none" }))), { explanation: "Go.", customer: [] });
});

test("a customer notice of the wrong shape is left out and the rest are kept", () => {
  const reply = { explanation: "Go.", customer: [{ town: "petawawa", tier: "gold", text: 5 }, null, "text", { town: "petawawa", tier: "gold" }, GOOD.customer[0]] };
  assert.deepEqual(parseAiReply(apiResponse(JSON.stringify(reply))), { explanation: "Go.", customer: GOOD.customer });
});

for (const [name, value] of [["null", null], ["undefined", undefined], ["a number", 7], ["true", true], ["a list", [GOOD]], ["an empty object", {}], ["an empty string", ""]] as [string, unknown][]) {
  test(`${name} is not a reply`, () => {
    assert.equal(parseAiReply(value), null);
  });
}

test("a reply cut off part way through the JSON is not a reply", () => {
  assert.equal(parseAiReply(apiResponse(JSON.stringify(GOOD).slice(0, 60), { stop_reason: "max_tokens" })), null);
});

test("a response with no text block is not a reply", () => {
  assert.equal(parseAiReply(apiResponse("", { content: [] })), null);
  assert.equal(parseAiReply(apiResponse("", { content: [{ type: "thinking", thinking: "" }] })), null);
});

test("a response the API marks as a refusal is never read, even if it has text", () => {
  assert.equal(parseAiReply(apiResponse(JSON.stringify(GOOD), { stop_reason: "refusal" })), null);
});

test("an API error body is not a reply", () => {
  assert.equal(parseAiReply({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } }), null);
});

test("reading a reply never throws, even on an object that throws when touched", () => {
  const hostile = new Proxy({}, { get() { throw new Error("made-up failure"); } });
  assert.equal(parseAiReply(hostile), null);
});

// ---------------------------------------------------------------------------
// Clock times and money in customer notices
// ---------------------------------------------------------------------------

const CLOCK: string[] = [
  "We will be there at 3:30.", "Clear by 07:00.", "Clear by 7 a.m. sharp.", "Clear by 7 A.M.", "Expect us around 7am.", "We roll at 2 pm.",
  "Done by 7a.m.", "Back at 4 p.m. for the ridge.", "We start at 6 o'clock.", "We start at 6 o’clock.", "Cleared by noon.",
  "We will be done before midnight.", "Clear by 7 in the morning.", "Your driveway will be open by 7.", "Crews arrive at 6, weather allowing.",
  "Nothing before 5.",
];
const NO_CLOCK: string[] = [
  "We will clear your driveway overnight, before the morning.", "We will be by once the snow has ended.", "Expect us later today.",
  "Tonight's snow is forecast under your package's 5 cm trigger.", "Service starts at 5 cm of snow.", "We come by 2 passes later.",
  "I am sure the afternoon will be clear.", "Thanks for your patience this morning.", "We expect about 12 centimetres.",
  "The storm should total around 10 to 15 cm.", `Stay warm. ${SCOUT_SIGN_OFF}`, "",
];
for (const s of CLOCK) {
  test(`this names a clock time: ${s}`, () => {
    assert.equal(hasClockTime(s), true);
  });
}
for (const s of NO_CLOCK) {
  test(`this names no clock time: ${s || "(empty)"}`, () => {
    assert.equal(hasClockTime(s), false);
  });
}

for (const s of ["An extra visit is $60.", "It costs 60 dollars.", "Same price as last year.", "No extra fee applies.", "Pricing is unchanged.", "Only 50 cents more.", "That is 50¢."]) {
  test(`this mentions money: ${s}`, () => {
    assert.equal(mentionsMoney(s), true);
  });
}
for (const s of ["We will clear your driveway overnight.", "Your package includes two passes.", "The recent snow was heavy."]) {
  test(`this does not mention money: ${s}`, () => {
    assert.equal(mentionsMoney(s), false);
  });
}

// ---------------------------------------------------------------------------
// Screening: what is allowed through
// ---------------------------------------------------------------------------

/** A stand-in for the number check in text.ts: 99 is the one number that is not in the made-up plan. It also takes dashes out, as the real one does. */
const check: TextCheck = (text) => {
  const bad = /\b99\b/.test(text);
  return { ok: !bad, text: text.replace(/\s*[–—]\s*/g, ", "), problems: bad ? ["99 is not a number in the plan."] : [] };
};
const notice = (text: string, town = "petawawa", tier = "gold") => ({ town, tier, text });
const signed = (text: string) => `${text} ${SCOUT_SIGN_OFF}`;
const screen = (customer: AiReply["customer"], explanation = GOOD.explanation) => screenAiReply({ explanation, customer }, WANTED, check);

test("a faithful reply passes whole", () => {
  const out = screen(GOOD.customer);
  assert.deepEqual(out.words, { explanation: GOOD.explanation, customer: GOOD.customer });
  assert.deepEqual(out.problems, []);
  assert.deepEqual(out.dropped, []);
});

test("an explanation with a number that is not in the plan throws the whole reply away", () => {
  const out = screen(GOOD.customer, "Expect 99 cm by morning.");
  assert.equal(out.words, null);
  assert.deepEqual(out.problems, ["99 is not a number in the plan."]);
});

test("an explanation that is empty after cleaning throws the whole reply away", () => {
  const out = screenAiReply({ explanation: "  ", customer: [] }, WANTED, check);
  assert.equal(out.words, null);
  assert.equal(out.problems.length, 1);
});

test("the explanation that comes back is the cleaned one, with dashes gone", () => {
  const out = screen([], "Petawawa is a GO — the plan number is 12 cm.");
  assert.equal(out.words?.explanation, "Petawawa is a GO, the plan number is 12 cm.");
});

test("a customer notice with a number that is not in the plan is dropped and the rest of the reply is kept", () => {
  const out = screen([notice(signed("Expect 99 cm tonight.")), notice(signed("We will be by overnight."), "petawawa", "platinum")]);
  assert.equal(out.words?.explanation, GOOD.explanation);
  assert.deepEqual(out.words?.customer.map((c) => c.tier), ["platinum"]);
  assert.deepEqual(out.dropped, ["petawawa gold: a number that is not in the plan"]);
});

test("a customer notice that names a clock time is dropped", () => {
  const out = screen([notice(signed("Your driveway will be clear by 7:00 a.m."))]);
  assert.deepEqual(out.words?.customer, []);
  assert.deepEqual(out.dropped, ["petawawa gold: a clock time"]);
});

test("a customer notice that mentions money is dropped", () => {
  const out = screen([notice(signed("An extra visit is $60."))]);
  assert.deepEqual(out.words?.customer, []);
  assert.deepEqual(out.dropped, ["petawawa gold: a mention of money"]);
});

test("a customer notice of 320 characters or more is dropped", () => {
  const long = signed("Snow ".repeat(70).trim() + ".");
  assert.ok(long.length >= 320);
  const out = screen([notice(long)]);
  assert.deepEqual(out.words?.customer, []);
  assert.deepEqual(out.dropped, ["petawawa gold: 320 characters or more"]);
});

test("a customer notice of 319 characters is kept", () => {
  const tail = ` ${SCOUT_SIGN_OFF}`;
  const text = "s".repeat(319 - tail.length) + tail;
  assert.equal(text.length, 319);
  assert.equal(screen([notice(text)]).words?.customer.length, 1);
});

test("a customer notice that is not signed with the business name is dropped", () => {
  const out = screen([notice("We will be by overnight.")]);
  assert.deepEqual(out.words?.customer, []);
  assert.deepEqual(out.dropped, [`petawawa gold: not signed ${SCOUT_SIGN_OFF}`]);
});

test("a customer notice for an unknown town or package is dropped", () => {
  const out = screen([notice(signed("Hello."), "ottawa", "gold"), notice(signed("Hello."), "petawawa", "diamond")]);
  assert.deepEqual(out.words?.customer, []);
  assert.equal(out.dropped.length, 2);
});

test("a customer notice for a real pair that was not asked for is dropped", () => {
  const out = screen([notice(signed("Hello."), "pembroke", "gold")]);
  assert.deepEqual(out.words?.customer, []);
  assert.equal(out.dropped.length, 1);
});

test("a second notice for the same town and package is dropped and the first is kept", () => {
  const out = screen([notice(signed("First.")), notice(signed("Second."))]);
  assert.deepEqual(out.words?.customer.map((c) => c.text), [signed("First.")]);
  assert.deepEqual(out.dropped, ["petawawa gold: a second notice for the same town and package"]);
});

test("town and package names are matched whatever their capitals or spacing", () => {
  const out = screen([notice(signed("Hello."), " Petawawa ", "GOLD")]);
  assert.deepEqual(out.words?.customer, [{ town: "petawawa", tier: "gold", text: signed("Hello.") }]);
});

test("a kept customer notice is the cleaned one, with dashes gone", () => {
  const out = screen([notice(signed("We will be by overnight — before the morning."))]);
  assert.equal(out.words?.customer[0].text, signed("We will be by overnight, before the morning."));
});

test("the lines that say why something was dropped never quote the model's words", () => {
  const marker = "zebra-made-up-phrase";
  const out = screen([notice(`${marker} at 7:00 a.m.`), notice(signed(marker), marker, marker)], GOOD.explanation);
  assert.equal(out.dropped.length, 2);
  assert.equal(out.dropped.join(" ").includes(marker), false);
});

// ---------------------------------------------------------------------------
// aiWords: the one caller of the API, run here against a stand-in
// ---------------------------------------------------------------------------
// The real API is never called: every test below swaps `fetch` for a stand-in
// first, and puts the real one back afterwards. The plan is made up.

const KEY = "made-up-key-for-tests";
const NOW = at("2027-01-12", "18:00");
const ROLL = at("2027-01-13", "02:30");
const scoutConfig = makeConfig();
const snow = makeEvent({ town: "petawawa", startAt: at("2027-01-12", "21:00"), hourlyCm: [2, 3, 3, 2, 2], now: NOW });
const noSalt: SaltCall = { recommended: false, causes: [], applyAt: null, customers: 0, reason: "No ice in the forecast.", slushClearBy: null };
/** Petawawa services every package but Bronze. Pembroke services none. */
const tierCalls = (going: boolean): TierCall[] =>
  (["platinum", "gold", "silver", "bronze"] as const).map((tier) => {
    const serviced = going && tier !== "bronze";
    return { tier, serviced, passes: serviced ? 1 : 0, triggerCm: scoutConfig.tiers[tier].triggerCm, reason: serviced ? "Over the trigger." : "Under the trigger.", highCrossesOnly: false };
  });
const goTown: TownPlan = {
  town: "petawawa", status: "GO", phase: "imminent", headline: "GO: 12 cm overnight", statusReason: "The plan number is over the trigger.",
  event: snow, laterEvents: [], tiers: tierCalls(true),
  passes: [{
    id: "pass-1", town: "petawawa", eventId: snow.id, seq: 1, kind: "night", label: "Pass 1, night", reason: "Clear before the morning.",
    tiers: ["platinum", "gold", "silver"], reportAt: ROLL - 30 * MINUTE, rollAt: ROLL, finishAt: ROLL + 3 * HOUR, deadlineAt: at("2027-01-13", "07:00"),
    late: false, lateByMin: 0, depthAtRollCm: 12, snowStillFalling: false, done: false,
    units: [{
      unit: "TR1", slot: "TR1", town: "petawawa", rollAt: ROLL, finishAt: ROLL + 3 * HOUR, minutes: 180,
      routes: [{ routeId: "made-up-route", name: "Made-up route", set: "gold_platinum", startAt: ROLL, finishAt: ROLL + 3 * HOUR, minutes: 180, stops: 42 }],
    }],
  }],
  salt: noSalt, ridge: { cityPlowExpectedAt: null, returnPass: false, note: "No ridge return planned." }, walkways: [], onCallCapacity: 4,
  flags: [{ level: "warn", code: "made_up", text: "A made-up flag.", why: "So the fact sheet has one.", town: "petawawa" }],
  confidence: { score: 80, level: "high", reasons: ["Both test sources agree."] },
};
const quietTown: TownPlan = {
  town: "pembroke", status: "STAND_DOWN", phase: "clear", headline: "STAND DOWN: no snow", statusReason: "Nothing in the forecast.",
  event: null, laterEvents: [], tiers: tierCalls(false), passes: [], salt: noSalt,
  ridge: { cityPlowExpectedAt: null, returnPass: false, note: "" }, walkways: [], onCallCapacity: 0, flags: [],
  confidence: { score: 80, level: "high", reasons: [] },
};
const madeUpPlan: Plan = {
  generatedAt: NOW, down: [], breakdown: false, towns: { petawawa: goTown, pembroke: quietTown },
  crew: {
    shifts: [{ who: "TR1", town: "petawawa", reportAt: ROLL - 30 * MINUTE, endAt: ROLL + 3 * HOUR, hours: 3.5, limitHours: 12, overLimit: false }],
    secondCrew: { needed: false, reason: "One shift covers it." },
  },
  money: {
    complete: true, missing: [], operatorHours: 3.5, operatorCostCents: 10500, fuelCostCents: 4000, walkwayCostCents: 0, saltCostCents: 0,
    totalCostCents: 14500, contractDriveways: 42, costPerContractDrivewayCents: 345,
    onCall: { openBookingAt: null, capacity: 4, booked: 0, bookedRevenueCents: { low: 0, high: 0 }, potentialRevenueCents: { low: 20000, high: 30000 }, advice: "Open booking in the evening." },
    saltRevenueCents: 0, netCents: -14500, paysForItself: false, verdict: "Contract work: the season price covers it.",
  },
  assumptions: ["A made-up assumption."],
  signature: {
    towns: { petawawa: { status: "GO", passCount: 1, firstRollAt: ROLL, planCm: 12 }, pembroke: { status: "STAND_DOWN", passCount: 0, firstRollAt: null, planCm: 0 } },
    breakdown: false,
  },
};
const scoutOutlooks: Record<TownId, TownOutlook> = { petawawa: makeOutlook("petawawa", [snow]), pembroke: makeOutlook("pembroke") };
const ASK = { plan: madeUpPlan, config: scoutConfig, outlooks: scoutOutlooks, now: NOW };

/** The rule-written words for the made-up plan: a reply made of these is as faithful as a reply can be. */
const ruleDrafts = customerDrafts(madeUpPlan, scoutConfig, NOW);
const FAITHFUL = {
  explanation: explainPlan(madeUpPlan, scoutConfig),
  customer: ruleDrafts.map((d) => ({ town: d.town, tier: d.tier, text: d.text })),
};
const said = (payload: unknown, over: Record<string, unknown> = {}) => apiResponse(JSON.stringify(payload), { model: "claude-fable-5-2", ...over });
const apiError = (status: number, kind: string, message = "made-up error message"): Step => ({ status, body: { type: "error", error: { type: kind, message } }, requestId: "req_made_up" });

/** What the stand-in API does with each request in turn. The last step repeats. */
type Step = { status?: number; body?: unknown; raw?: string; requestId?: string } | "network" | "hang";
type Sent = { url: string; method: string; headers: Record<string, string>; body: Record<string, unknown>; raw: string };
type Seen = { sent: Sent[]; log: string[] };

/** Run `run` with a stand-in API and a captured log, then put everything back as it was. */
async function withApi<T>(steps: Step[], run: (seen: Seen) => Promise<T>, set: { key?: string; model?: string } = {}): Promise<T> {
  const before = { fetch: globalThis.fetch, warn: console.warn, key: process.env.ANTHROPIC_API_KEY, model: process.env.SCOUT_AI_MODEL };
  const seen: Seen = { sent: [], log: [] };
  const put = (name: "ANTHROPIC_API_KEY" | "SCOUT_AI_MODEL", value: string | undefined) => {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  };
  put("ANTHROPIC_API_KEY", set.key ?? KEY);
  put("SCOUT_AI_MODEL", set.model);
  console.warn = (...parts: unknown[]) => void seen.log.push(parts.map(String).join(" "));
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    const raw = String(init?.body ?? "");
    seen.sent.push({ url: String(url), method: String(init?.method), headers: { ...(init?.headers as Record<string, string>) }, body: JSON.parse(raw) as Record<string, unknown>, raw });
    const step = steps[Math.min(seen.sent.length - 1, steps.length - 1)];
    if (step === "network") throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNRESET" } });
    if (step === "hang") {
      return await new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(Object.assign(new Error("This operation was aborted"), { name: "AbortError" })));
      });
    }
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (step.requestId) headers["request-id"] = step.requestId;
    return new Response(step.raw ?? JSON.stringify(step.body ?? {}), { status: step.status ?? 200, headers });
  }) as typeof fetch;
  try {
    return await run(seen);
  } finally {
    globalThis.fetch = before.fetch;
    console.warn = before.warn;
    put("ANTHROPIC_API_KEY", before.key);
    put("SCOUT_AI_MODEL", before.model);
  }
}
const userMessage = (s: Sent) => (s.body.messages as { role: string; content: string }[])[0].content;

test("the rule-written words for the made-up plan pass every check the AI words must pass", () => {
  const facts = (text: string) => checkAiText(text, madeUpPlan, scoutConfig, scoutOutlooks);
  assert.ok(ruleDrafts.length > 0);
  const out = screenAiReply(FAITHFUL, ruleDrafts, facts);
  assert.deepEqual({ problems: out.problems, dropped: out.dropped, kept: out.words?.customer.length }, { problems: [], dropped: [], kept: ruleDrafts.length });
});

test("with no API key there are no AI words and no request is made", async () => {
  await withApi([{ body: said(FAITHFUL) }], async ({ sent, log }) => {
    assert.equal(await aiWords(ASK), null);
    assert.deepEqual({ requests: sent.length, logLines: log.length }, { requests: 0, logLines: 0 });
  }, { key: "" });
});

test("an API key that is only spaces counts as no key", async () => {
  await withApi([{ body: said(FAITHFUL) }], async ({ sent }) => {
    assert.equal(await aiWords(ASK), null);
    assert.equal(sent.length, 0);
  }, { key: "   " });
});

test("a faithful reply comes back as the explanation and one notice for each rule-written draft", async () => {
  await withApi([{ body: said(FAITHFUL) }], async ({ sent, log }) => {
    const words = await aiWords(ASK);
    assert.deepEqual(words, { explanation: FAITHFUL.explanation, customer: FAITHFUL.customer, model: "claude-fable-5-2" });
    assert.deepEqual({ requests: sent.length, logLines: log.length }, { requests: 1, logLines: 0 });
  });
});

test("the model named in the result is the one that wrote the words, not the one asked for", async () => {
  await withApi([{ body: said(FAITHFUL, { model: "claude-opus-5-5" }) }], async ({ sent }) => {
    const words = await aiWords(ASK);
    assert.deepEqual({ asked: sent[0].body.model, wrote: words?.model }, { asked: "claude-fable-5-2", wrote: "claude-opus-5-5" });
  });
});

test("the request is one POST to the Messages API", async () => {
  await withApi([{ body: said(FAITHFUL) }], async ({ sent }) => {
    await aiWords(ASK);
    assert.deepEqual({ url: sent[0].url, method: sent[0].method }, { url: "https://api.anthropic.com/v1/messages", method: "POST" });
  });
});

test("the first request carries exactly four headers, with the API's own fallback switched on", async () => {
  await withApi([{ body: said(FAITHFUL) }], async ({ sent }) => {
    await aiWords(ASK);
    assert.deepEqual(sent[0].headers, {
      "content-type": "application/json",
      "x-api-key": KEY,
      "anthropic-version": "2026-10-21",
      "anthropic-beta": "server-side-fallback-2026-07-01",
    });
  });
});

test("the first request body is the built request plus the fallback setting, and nothing else", async () => {
  await withApi([{ body: said(FAITHFUL) }], async ({ sent }) => {
    await aiWords(ASK);
    const built = buildAiRequest(aiFacts(madeUpPlan, scoutConfig, scoutOutlooks), ruleDrafts, "claude-fable-5-2").body;
    assert.deepEqual(sent[0].body, { ...built, fallbacks: "default" });
  });
});

test("the API key travels in its header and never in the body", async () => {
  await withApi([{ body: said(FAITHFUL) }], async ({ sent }) => {
    await aiWords(ASK);
    assert.equal(sent[0].raw.includes(KEY), false);
  });
});

test("what is sent is the fact sheet, and the yard address is not in it", async () => {
  await withApi([{ body: said(FAITHFUL) }], async ({ sent }) => {
    await aiWords(ASK);
    assert.ok(scoutConfig.yard.address.length > 0);
    assert.ok(userMessage(sent[0]).includes(aiFacts(madeUpPlan, scoutConfig, scoutOutlooks)));
    assert.equal(sent[0].raw.includes(scoutConfig.yard.address), false);
  });
});

test("it asks for a notice for each town and package the rules wrote a draft for", async () => {
  await withApi([{ body: said(FAITHFUL) }], async ({ sent }) => {
    await aiWords(ASK);
    for (const d of ruleDrafts) assert.ok(userMessage(sent[0]).includes(`- ${d.town}, ${d.tier}`), `${d.town} ${d.tier}`);
    assert.equal(userMessage(sent[0]).includes("- pembroke,"), false);
  });
});

test("SCOUT_AI_MODEL chooses the model that is asked", async () => {
  await withApi([{ body: said(FAITHFUL, { model: "made-up-model-2" }) }], async ({ sent }) => {
    await aiWords(ASK);
    assert.equal(sent[0].body.model, "made-up-model-2");
  }, { model: " made-up-model-2 " });
});

test("when the API turns the request away, one more request goes to the backup model", async () => {
  await withApi([apiError(529, "overloaded_error"), { body: said(FAITHFUL, { model: "claude-opus-5-5" }) }], async ({ sent }) => {
    const words = await aiWords(ASK);
    assert.deepEqual({ requests: sent.length, second: sent[1].body.model, wrote: words?.model }, { requests: 2, second: "claude-opus-5-5", wrote: "claude-opus-5-5" });
  });
});

test("the backup request is a plain one: no fallback header and no fallback setting", async () => {
  await withApi([apiError(400, "invalid_request_error"), { body: said(FAITHFUL) }], async ({ sent }) => {
    await aiWords(ASK);
    assert.deepEqual(Object.keys(sent[1].headers).sort(), ["anthropic-version", "content-type", "x-api-key"]);
    assert.equal("fallbacks" in sent[1].body, false);
  });
});

test("with SCOUT_AI_MODEL set, the second request stays on that model", async () => {
  await withApi([apiError(500, "api_error"), { body: said(FAITHFUL) }], async ({ sent }) => {
    await aiWords(ASK);
    assert.deepEqual(sent.map((s) => s.body.model), ["made-up-model-2", "made-up-model-2"]);
  }, { model: "made-up-model-2" });
});

test("when the API turns both requests away there are no AI words", async () => {
  await withApi([apiError(500, "api_error")], async ({ sent, log }) => {
    assert.equal(await aiWords(ASK), null);
    assert.deepEqual({ requests: sent.length, logLines: log.length }, { requests: 2, logLines: 2 });
  });
});

test("a rejected key gives no AI words and is not tried again", async () => {
  await withApi([apiError(401, "authentication_error")], async ({ sent }) => {
    assert.equal(await aiWords(ASK), null);
    assert.equal(sent.length, 1);
  });
});

test("a request that does not get through gives no AI words and is not tried again", async () => {
  await withApi(["network"], async ({ sent, log }) => {
    assert.equal(await aiWords(ASK), null);
    assert.equal(sent.length, 1);
    assert.deepEqual(log, ["Scout AI: the request did not get through (ECONNRESET)"]);
  });
});

test("no reply inside 20 seconds gives no AI words", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
  await withApi(["hang"], async ({ log }) => {
    const pending = aiWords(ASK);
    await turn();
    t.mock.timers.tick(19_999);
    await turn();
    assert.equal(log.length, 0);
    t.mock.timers.tick(1);
    assert.equal(await pending, null);
    assert.deepEqual(log, ["Scout AI: no reply inside 20 seconds"]);
  });
});

test("an explanation with a number that is not in the plan throws the whole reply away", async () => {
  await withApi([{ body: said({ ...FAITHFUL, explanation: `${FAITHFUL.explanation} Expect 47 cm by the weekend.` }) }], async ({ sent, log }) => {
    assert.equal(await aiWords(ASK), null);
    assert.deepEqual({ requests: sent.length, logLines: log.length }, { requests: 1, logLines: 1 });
  });
});

test("a notice with a clock time is dropped and the other notices are kept", async () => {
  const customer = FAITHFUL.customer.map((c, i) => (i === 0 ? { ...c, text: `We will be at your driveway by 6:15 a.m. ${SCOUT_SIGN_OFF}` } : c));
  await withApi([{ body: said({ ...FAITHFUL, customer }) }], async ({ log }) => {
    const words = await aiWords(ASK);
    assert.deepEqual(words?.customer, FAITHFUL.customer.slice(1));
    assert.equal(log.length, 1);
  });
});

test("a reply the model declined gives no AI words", async () => {
  await withApi([{ body: said("", { stop_reason: "refusal", content: [] }) }], async ({ log }) => {
    assert.equal(await aiWords(ASK), null);
    assert.deepEqual(log, ["Scout AI: the model declined the request"]);
  });
});

test("a reply cut off at the token limit gives no AI words", async () => {
  const cut = apiResponse(JSON.stringify(FAITHFUL).slice(0, 60), { stop_reason: "max_tokens" });
  await withApi([{ body: cut }], async ({ log }) => {
    assert.equal(await aiWords(ASK), null);
    assert.deepEqual(log, ["Scout AI: the reply was cut off at the token limit"]);
  });
});

test("a reply that is not JSON gives no AI words", async () => {
  await withApi([{ raw: "<html>made-up gateway page</html>" }], async ({ log }) => {
    assert.equal(await aiWords(ASK), null);
    assert.deepEqual(log, ["Scout AI: the reply could not be read"]);
  });
});

test("the log never holds the key, the fact sheet or the model's words", async () => {
  const lines: string[] = [];
  const echo = `${KEY} SCOUT FACT SHEET zebra-made-up-phrase`;
  const cases: Step[][] = [
    [apiError(400, "invalid_request_error", echo)],
    [{ body: said({ ...FAITHFUL, explanation: `zebra-made-up-phrase. Expect 47 cm.` }) }],
    [{ body: said({ ...FAITHFUL, customer: [{ ...FAITHFUL.customer[0], text: "zebra-made-up-phrase at 6:15 a.m." }] }) }],
    ["network"],
  ];
  for (const steps of cases) await withApi(steps, async ({ log }) => { await aiWords(ASK); lines.push(...log); });
  assert.ok(lines.length >= 5);
  for (const line of lines) assert.equal(/made-up-key|FACT SHEET|zebra|\n/.test(line), false, line);
});

test("the log line for a failed number check gives the count of problems, never their text", async () => {
  await withApi([{ body: said({ ...FAITHFUL, explanation: `${FAITHFUL.explanation} Expect 47 cm by the weekend.` }) }], async ({ log }) => {
    assert.equal(await aiWords(ASK), null);
    assert.equal(log.length, 1);
    assert.match(log[0], /^Scout AI: the explanation failed the number check and was not used \(\d+ problems?\)$/);
    assert.doesNotMatch(log[0], /47|weekend|not in the plan/);
  });
});

// ---------------------------------------------------------------------------
// The daily cap on asking the model
// ---------------------------------------------------------------------------

test("the daily cap on asking the model is 40", () => {
  assert.equal(AI_DAILY_ATTEMPT_CAP, 40);
});

test("the first try of the day is allowed and counted as one", () => {
  assert.deepEqual(aiAttemptGate(null, "2027-01-12"), { allowed: true, next: { day: "2027-01-12", count: 1 } });
});

test("each allowed try adds one to today's count", () => {
  assert.deepEqual(aiAttemptGate({ day: "2027-01-12", count: 7 }, "2027-01-12"), { allowed: true, next: { day: "2027-01-12", count: 8 } });
});

test("the last try under the cap is allowed and the next one is refused", () => {
  const last = aiAttemptGate({ day: "2027-01-12", count: AI_DAILY_ATTEMPT_CAP - 1 }, "2027-01-12");
  assert.deepEqual(last, { allowed: true, next: { day: "2027-01-12", count: AI_DAILY_ATTEMPT_CAP } });
  assert.deepEqual(aiAttemptGate(last.next, "2027-01-12"), { allowed: false, next: { day: "2027-01-12", count: AI_DAILY_ATTEMPT_CAP } });
});

test("a refused try does not push the count up", () => {
  const over = aiAttemptGate({ day: "2027-01-12", count: 500 }, "2027-01-12");
  assert.deepEqual(over, { allowed: false, next: { day: "2027-01-12", count: 500 } });
});

test("a new day starts the count again", () => {
  const full = { day: "2027-01-12", count: AI_DAILY_ATTEMPT_CAP };
  assert.equal(aiAttemptGate(full, "2027-01-12").allowed, false);
  assert.deepEqual(aiAttemptGate(full, "2027-01-13"), { allowed: true, next: { day: "2027-01-13", count: 1 } });
});

test("exactly the cap's number of tries is allowed in one day", () => {
  let counter: { day: string; count: number } | null = null;
  let allowed = 0;
  for (let i = 0; i < AI_DAILY_ATTEMPT_CAP + 10; i++) {
    const gate = aiAttemptGate(counter, "2027-01-12");
    if (gate.allowed) allowed++;
    counter = gate.next;
  }
  assert.equal(allowed, AI_DAILY_ATTEMPT_CAP);
});

test("a stored counter that cannot be read counts as no tries yet", () => {
  const fresh = { allowed: true, next: { day: "2027-01-12", count: 1 } };
  for (const bad of ["garbage", 12, [], {}, { day: "2027-01-12" }, { day: 5, count: 3 }, { day: "2027-01-12", count: "many" }, { day: "2027-01-12", count: Number.NaN }]) {
    assert.deepEqual(aiAttemptGate(bad as unknown as null, "2027-01-12"), fresh, JSON.stringify(bad));
  }
});

test("a stored count that is negative or a fraction is read as a whole number, 0 or more", () => {
  assert.deepEqual(aiAttemptGate({ day: "2027-01-12", count: -3 }, "2027-01-12").next, { day: "2027-01-12", count: 1 });
  assert.deepEqual(aiAttemptGate({ day: "2027-01-12", count: 2.9 }, "2027-01-12").next, { day: "2027-01-12", count: 3 });
});
