import "./fixtures/crm-on";
import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyInbound, DEFAULT_TEMPLATES, MERGE_FIELDS, reminderDue, ruleFor, smsParts, TEMPLATE_KINDS, unknownFields, visitStart } from "../lib/crm/message-shared";
import { twilioSignature, validTwilioRequest } from "../lib/crm/twilio";

const at = (iso: string) => new Date(iso);
// June: Toronto is UTC-4. A visit on Thursday June 10 2027, arriving from 8 a.m.
const VISIT = { date: "2027-06-10", windowStart: "08:00" };
const RULE = { firstHours: 48, secondHours: 24 };

test("visit start is the arrival window in Toronto time, or 8 a.m. when none is set", () => {
  assert.equal(visitStart("2027-06-10", "13:30").toISOString(), "2027-06-10T17:30:00.000Z");
  assert.equal(visitStart("2027-06-10", null).toISOString(), "2027-06-10T12:00:00.000Z");
  assert.equal(visitStart("2027-01-12", "08:00").toISOString(), "2027-01-12T13:00:00.000Z"); // winter, UTC-5
});

test("daily timing: 48 hours means two mornings before, 24 hours the morning before", () => {
  const run = (day: string) => reminderDue(VISIT, RULE, at(`${day}T14:00:00Z`), day, "daily"); // 10 a.m. Toronto
  assert.equal(run("2027-06-07"), null);
  assert.equal(run("2027-06-08"), "first");
  assert.equal(run("2027-06-09"), "second");
  assert.equal(run("2027-06-10"), null); // 10 a.m. is after the 8 a.m. start
});

test("daily timing: an afternoon visit is still reminded the morning before, not the morning of", () => {
  const pm = { date: "2027-06-10", windowStart: "13:00" };
  assert.equal(reminderDue(pm, RULE, at("2027-06-09T14:00:00Z"), "2027-06-09", "daily"), "second");
  // The morning of: the second reminder is still "due" but its key already exists, so nothing new is queued.
  assert.equal(reminderDue(pm, RULE, at("2027-06-10T14:00:00Z"), "2027-06-10", "daily"), "second");
});

test("exact timing: due from the hour, and only one reminder at a time", () => {
  const run = (iso: string, day: string) => reminderDue(VISIT, RULE, at(iso), day, "exact");
  assert.equal(run("2027-06-08T11:59:00Z", "2027-06-08"), null); // 48h01 before
  assert.equal(run("2027-06-08T12:00:00Z", "2027-06-08"), "first");
  assert.equal(run("2027-06-09T11:59:00Z", "2027-06-09"), "first");
  assert.equal(run("2027-06-09T12:00:00Z", "2027-06-09"), "second");
  assert.equal(run("2027-06-10T12:00:00Z", "2027-06-10"), null); // started
});

test("a visit booked late gets the later reminder only, never two in a row", () => {
  // Booked the day before: both are due, the second wins.
  assert.equal(reminderDue(VISIT, RULE, at("2027-06-09T18:00:00Z"), "2027-06-09", "exact"), "second");
  assert.equal(reminderDue(VISIT, RULE, at("2027-06-09T18:00:00Z"), "2027-06-09", "daily"), "second");
});

test("a reminder switched off is never due, and a same-day reminder goes the morning of", () => {
  assert.equal(reminderDue(VISIT, { firstHours: null, secondHours: null }, at("2027-06-09T14:00:00Z"), "2027-06-09", "daily"), null);
  assert.equal(reminderDue(VISIT, { firstHours: 48, secondHours: null }, at("2027-06-09T14:00:00Z"), "2027-06-09", "daily"), "first");
  const pm = { date: "2027-06-10", windowStart: "13:00" };
  assert.equal(reminderDue(pm, { firstHours: null, secondHours: 2 }, at("2027-06-09T14:00:00Z"), "2027-06-09", "daily"), null);
  assert.equal(reminderDue(pm, { firstHours: null, secondHours: 2 }, at("2027-06-10T14:00:00Z"), "2027-06-10", "daily"), "second");
});

test("a service type uses its own rule, else the general one, else the built-in default", () => {
  const rules = [
    { division: "", firstHours: 72, secondHours: 24, sms: true, email: true },
    { division: "snow", firstHours: null, secondHours: 12, sms: true, email: false },
  ];
  assert.equal(ruleFor(rules, "snow").secondHours, 12);
  assert.equal(ruleFor(rules, "lawn").firstHours, 72);
  assert.equal(ruleFor([], "lawn").firstHours, 48);
});

test("only a message that is just the keyword counts as a command", () => {
  assert.equal(classifyInbound("C"), "confirm");
  assert.equal(classifyInbound(" c. "), "confirm");
  assert.equal(classifyInbound("Yes!"), "confirm");
  assert.equal(classifyInbound("R"), "reschedule");
  assert.equal(classifyInbound("reschedule"), "reschedule");
  assert.equal(classifyInbound("STOP"), "stop");
  assert.equal(classifyInbound("Unsubscribe"), "stop");
  assert.equal(classifyInbound("start"), "start");
  assert.equal(classifyInbound("Can you stop by Tuesday instead?"), "message");
  assert.equal(classifyInbound("Can we change the day"), "message");
  assert.equal(classifyInbound("Right on, thanks"), "message");
  assert.equal(classifyInbound(""), "message");
});

test("every built-in template uses only known merge fields, and every kind has wording", () => {
  for (const kind of TEMPLATE_KINDS) {
    const t = DEFAULT_TEMPLATES[kind];
    assert.ok(t.sms || t.email, `${kind} has no wording`);
    for (const c of [t.sms, t.email]) if (c) assert.deepEqual(unknownFields(`${c.subject ?? ""} ${c.body}`), [], kind);
  }
  assert.deepEqual(unknownFields("Hi {{name}}, see {{nonsense}} and {{ date }}"), ["nonsense"]);
  assert.ok(MERGE_FIELDS.some((f) => f.key === "time_window"));
});

test("reminder texts tell the client how to confirm or reschedule", () => {
  for (const kind of ["visit_reminder_first", "visit_reminder_second"] as const) {
    assert.match(DEFAULT_TEMPLATES[kind].sms!.body, /Reply C to confirm or R/);
  }
});

test("text length is counted in billing parts", () => {
  assert.equal(smsParts("a".repeat(160)), 1);
  assert.equal(smsParts("a".repeat(161)), 2);
  assert.equal(smsParts("é".repeat(71)), 2);
});

test("Twilio signature matches Twilio's published examples, and a wrong one is refused", () => {
  const url = "https://mycompany.com/myapp.php?foo=1&bar=2";
  const a = { CallSid: "CA1234567890ABCDE", Caller: "+12349013030", Digits: "1234", From: "+12349013030", To: "+18005551212" };
  assert.equal(twilioSignature("12345", url, a), "0/KCTR6DLpKmkAf8muzZqo1nDgQ=");
  const b = { CallSid: "CA1234567890ABCDE", Caller: "+14158675309", Digits: "1234", From: "+14158675309", To: "+18005551212" };
  assert.equal(twilioSignature("12345", url, b), "RSOYDt4T1cUTdK1PDd93/VVr8B8=");
  assert.equal(validTwilioRequest("12345", url, a, "0/KCTR6DLpKmkAf8muzZqo1nDgQ="), true);
  assert.equal(validTwilioRequest("12345", url, { ...a, Digits: "9999" }, "0/KCTR6DLpKmkAf8muzZqo1nDgQ="), false);
  assert.equal(validTwilioRequest("12345", url.replace("mycompany", "evil"), a, "0/KCTR6DLpKmkAf8muzZqo1nDgQ="), false);
  assert.equal(validTwilioRequest(undefined, url, a, "0/KCTR6DLpKmkAf8muzZqo1nDgQ="), false);
  assert.equal(validTwilioRequest("12345", url, a, null), false);
});
