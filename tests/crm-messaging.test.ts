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
