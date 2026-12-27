import "./fixtures/crm-on";
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.CRM_LINK_SECRET = "unit-test-link-secret-0123456789";

test("quote links: signed, checked, cancelled by a new version", async () => {
  const { quotePath, parseSlug, checkQuoteToken, linksConfigured } = await import("../lib/crm/links");
  assert.equal(linksConfigured(), true);
  const id = "cmabcdefghij0123456789xyz";
  const path = quotePath(id, 1)!;
  assert.match(path, /^\/q\/cmabcdefghij0123456789xyz-[A-Za-z0-9_-]{22}$/);
  const parsed = parseSlug(path.slice(3))!;
  assert.equal(parsed.id, id);
  assert.equal(checkQuoteToken(id, 1, parsed.token), true);
  assert.equal(checkQuoteToken(id, 2, parsed.token), false, "bumping the version cancels old links");
  assert.equal(checkQuoteToken("cmabcdefghij0123456789xyy", 1, parsed.token), false, "a token only opens its own quote");
  assert.equal(checkQuoteToken(id, 1, parsed.token.slice(0, 21) + (parsed.token.endsWith("A") ? "B" : "A")), false);
  assert.equal(parseSlug("not-a-quote"), null);
  assert.equal(parseSlug(`${id}-short`), null);
  assert.equal(parseSlug("../../etc/passwd-aaaaaaaaaaaaaaaaaaaaaa"), null);
});

test("quote links fail closed without a secret, and never fall back to the admin password", async () => {
  const { quotePath, checkQuoteToken, linksConfigured } = await import("../lib/crm/links");
  const saved = { link: process.env.CRM_LINK_SECRET, session: process.env.ADMIN_SESSION_SECRET, pass: process.env.ADMIN_PASSWORD };
  delete process.env.CRM_LINK_SECRET;
  delete process.env.ADMIN_SESSION_SECRET;
  process.env.ADMIN_PASSWORD = "a-long-admin-password-123456";
  try {
    assert.equal(linksConfigured(), false);
    assert.equal(quotePath("cmabcdefghij0123456789xyz", 1), null);
    assert.equal(checkQuoteToken("cmabcdefghij0123456789xyz", 1, "a".repeat(22)), false);
  } finally {
    process.env.CRM_LINK_SECRET = saved.link;
    if (saved.session) process.env.ADMIN_SESSION_SECRET = saved.session;
    if (saved.pass) process.env.ADMIN_PASSWORD = saved.pass; else delete process.env.ADMIN_PASSWORD;
  }
});

test("quiet hours: no texts before 8 a.m. or from 8 p.m., Toronto time, winter and summer", async () => {
  const { inQuietHours, nextAllowedSmsTime } = await import("../lib/crm/messaging");
  // December: Toronto is UTC-5.
  assert.equal(inQuietHours(new Date("2026-12-04T12:59:00Z")), true, "7:59 a.m.");
  assert.equal(inQuietHours(new Date("2026-12-04T13:00:00Z")), false, "8:00 a.m.");
  assert.equal(inQuietHours(new Date("2026-12-05T00:59:00Z")), false, "7:59 p.m.");
  assert.equal(inQuietHours(new Date("2026-12-05T01:00:00Z")), true, "8:00 p.m.");
  // July: Toronto is UTC-4.
  assert.equal(inQuietHours(new Date("2026-07-10T11:59:00Z")), true, "7:59 a.m. in summer");
  assert.equal(inQuietHours(new Date("2026-07-10T12:00:00Z")), false, "8:00 a.m. in summer");

  const late = new Date("2026-12-05T03:10:00Z"); // 10:10 p.m. Friday
  assert.equal(nextAllowedSmsTime(late).toISOString(), "2026-12-05T13:00:00.000Z", "held until 8 a.m. Saturday");
  const ok = new Date("2026-12-04T18:00:00Z");
  assert.equal(nextAllowedSmsTime(ok).getTime(), ok.getTime());
  // The night clocks go forward (Mar 14 2027, 2 a.m.): 8 a.m. is then 12:00 UTC, not 13:00.
  assert.equal(nextAllowedSmsTime(new Date("2027-03-14T04:30:00Z")).toISOString(), "2027-03-14T12:00:00.000Z");
});

test("every text names the business and says how to opt out", async () => {
  const { smsText, fillTemplate, toE164, moduleOfKind } = await import("../lib/crm/messaging");
  const t = smsText("Hi Avery, your quote is ready: https://example.com/q/x");
  assert.ok(t.startsWith("Prestige View Services: "));
  assert.ok(t.endsWith("Reply STOP to opt out."));
  assert.equal(smsText(t), t, "it is not added twice");
  assert.equal(fillTemplate("Hi {{first_name}}, {{ missing }}!", { first_name: "Avery" }), "Hi Avery, !");
  assert.equal(toE164("613-555-0101"), "+16135550101");
  assert.equal(toE164("1 (613) 555-0101"), "+16135550101");
  assert.equal(toE164("555-0101"), null);
  assert.equal(moduleOfKind("quote_followup"), "quotes");
  assert.equal(moduleOfKind("something_else"), null, "unknown kinds can never go live");
});

test("service texts need no opt-in but stop at STOP; promotional texts need a recorded yes", async () => {
  const { canText, textPurpose, SERVICE_TEXT_KINDS } = await import("../lib/crm/text-consent");
  for (const k of ["visit_booked", "visit_reminder_first", "visit_reminder_second", "visit_on_my_way", "visit_complete", "visit_confirmed", "visit_reschedule_ack", "quote_sent", "invoice_sent", "invoice_overdue", "payment_receipt", "inbox_reply"]) {
    assert.equal(textPurpose(k), "service", k);
  }
  assert.equal(SERVICE_TEXT_KINDS.length, 12);
  assert.equal(textPurpose("visit_review"), "marketing", "a review request is treated as promotional");
  assert.equal(textPurpose("quote_followup"), "marketing", "a quote follow-up is treated as promotional");
  assert.equal(textPurpose("spring_promo"), "marketing", "an unknown kind is never a service text");

  const phone = "613-555-0101";
  assert.deepEqual(canText({ phone, smsConsent: "unknown" }, "service"), { ok: true, basis: "service", note: "Service text, no opt-in on file." });
  assert.deepEqual(canText({ phone, smsConsent: "granted" }, "service"), { ok: true, basis: "consent", note: "Client agreed to texts." });
  assert.equal(canText({ phone, smsConsent: "granted" }, "marketing").ok, true);
  const stop = canText({ phone, smsConsent: "revoked" }, "service");
  assert.equal(stop.ok, false);
  assert.equal(!stop.ok && stop.why, "This client replied STOP, so texts cannot be sent. Email or call instead.");
  assert.equal(canText({ phone, smsConsent: "revoked" }, "marketing").ok, false);
  const promo = canText({ phone, smsConsent: "unknown" }, "marketing");
  assert.equal(!promo.ok && promo.reason, "no_consent");
  const none = canText({ phone: null, smsConsent: "granted" }, "service");
  assert.equal(!none.ok && none.reason, "no_number");
  assert.equal(canText({ phone: "  ", smsConsent: "unknown" }, "service").ok, false);
  assert.equal(canText(null, "service").ok, false);
  // A number that replied STOP is refused whatever the client's own setting says.
  for (const smsConsent of ["unknown", "granted"]) {
    const n = canText({ phone, smsConsent, numberOptedOut: true }, "service");
    assert.equal(!n.ok && n.reason, "opted_out");
    assert.equal(!n.ok && n.why, "This phone number replied STOP, so texts cannot be sent to it. Email or call instead.");
  }
});

test("the opt-out line is added once, also to a body that already ends with it", async () => {
  const { smsText } = await import("../lib/crm/messaging");
  const once = smsText("Hi Avery, your lawn mowing is booked for Thursday.");
  assert.equal(once, "Prestige View Services: Hi Avery, your lawn mowing is booked for Thursday. Reply STOP to opt out.");
  assert.equal(smsText(smsText(once)), once);
  // Mentioning STOP is not the opt-out line: the line is still added.
  assert.equal(
    smsText("Prestige View Services: reply STOP to stop texts."),
    "Prestige View Services: reply STOP to stop texts. Reply STOP to opt out."
  );
  assert.equal(smsText("Snow STOP sign by the gate is in the way."), "Prestige View Services: Snow STOP sign by the gate is in the way. Reply STOP to opt out.");
  // The exact phrase, in any case, counts as already there.
  assert.equal(smsText("Your visit is booked. reply stop to opt out"), "Prestige View Services: Your visit is booked. reply stop to opt out");
  // One business name only, and nothing outside plain GSM-7 (no dashes like an en dash).
  const gsm7 = /^[A-Za-z0-9 @$\n\r_!"#%&'()*+,\-./:;<=>?]*$/;
  for (const body of ["Hi Avery, see you at 9 a.m.", "Prestige View Services: your invoice is ready."]) {
    const out = smsText(body);
    assert.equal(out.split("Prestige View Services").length - 1, 1, out);
    assert.ok(gsm7.test(out), out);
  }
});

test("Toronto wall-clock conversion round-trips, including across the clock change", async () => {
  const { torontoLocalToDate, dateToTorontoLocal } = await import("../lib/crm/format");
  assert.equal(torontoLocalToDate("2026-12-08T09:30")!.toISOString(), "2026-12-08T14:30:00.000Z");
  assert.equal(torontoLocalToDate("2026-07-08T09:30")!.toISOString(), "2026-07-08T13:30:00.000Z");
  assert.equal(dateToTorontoLocal(new Date("2026-07-08T13:30:00Z")), "2026-07-08T09:30");
  assert.equal(torontoLocalToDate("tomorrow"), null);
});

test("signatures must be a real PNG data URL of sane size", async () => {
  const { cleanSignature, MAX_SIGNATURE_CHARS } = await import("../lib/crm/quotes");
  const ok = `data:image/png;base64,${"A".repeat(800)}`;
  assert.equal(cleanSignature(ok), ok);
  assert.throws(() => cleanSignature(""), /sign in the box/);
  assert.throws(() => cleanSignature("data:image/svg+xml;base64,AAAA"), /did not come through/);
  assert.throws(() => cleanSignature(`data:image/png;base64,${"A".repeat(800)}"><script>`), /did not come through/);
  assert.throws(() => cleanSignature(`data:image/png;base64,${"A".repeat(MAX_SIGNATURE_CHARS)}`), /too large/);
  assert.throws(() => cleanSignature("data:image/png;base64,AAAA"), /sign in the box/, "an empty canvas is not a signature");
});

test("catalog: Jobber categories are guessed into divisions", async () => {
  const { guessCategory } = await import("../lib/crm/catalog");
  assert.equal(guessCategory("Weekly lawn mowing"), "lawn");
  assert.equal(guessCategory("Gutter cleaning"), "exterior");
  assert.equal(guessCategory("Seasonal snow contract"), "snow");
  assert.equal(guessCategory("Interlock patio"), "interlock");
  assert.equal(guessCategory("Holiday lights install"), "lights");
  assert.equal(guessCategory("Consulting"), "other");
});
