import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";

/**
 * A request made on the website must never vanish. From 20 to 23 December 2026
 * the database could not be reached: the request form answered "try again"
 * and the owner was told nothing. These tests hold the fix in place.
 * Fake keys and a fake fetch: nothing leaves this machine, and no database.
 */

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

const LEAD = {
  firstName: "Marie-Ève",
  lastName: "O'Brien",
  phone: "(613) 555-0199",
  email: "marie@example.com",
  streetAddress: "12 Test Street",
  city: "Petawawa",
  postalCode: "K8H 1A1",
  services: ["Snow removal"],
  details: "Driveway and the walk to the side door.",
  smsOk: true,
  website: "",
};

type Sent = { url: string; body: Record<string, unknown> };

/** Runs `fn` with a clean environment and a fake fetch that records what would have been sent. */
async function sandbox<T>(env: Record<string, string>, resendStatus: number, fn: (sent: Sent[]) => Promise<T>): Promise<T> {
  const saved = { ...process.env };
  const realFetch = globalThis.fetch;
  const real = { log: console.log, warn: console.warn, error: console.error };
  const sent: Sent[] = [];
  try {
    for (const k of ["DATABASE_URL", "RESEND_API_KEY", "OWNER_NOTIFY_EMAIL", "OWNER_NOTIFY_PHONE", "OWNER_SMS_GATEWAY", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM_NUMBER"]) delete process.env[k];
    Object.assign(process.env, env);
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      let body: Record<string, unknown> = {};
      try { body = JSON.parse(String(init?.body ?? "{}")); } catch { /* form-encoded (Twilio): not needed here */ }
      sent.push({ url: String(url), body });
      return new Response("{}", { status: resendStatus });
    }) as typeof fetch;
    console.log = () => {};
    console.warn = () => {};
    console.error = () => {};
    return await fn(sent);
  } finally {
    globalThis.fetch = realFetch;
    Object.assign(console, real);
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
}

const post = (path: string, body: unknown) =>
  new NextRequest(`http://localhost${path}`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.9" }, body: JSON.stringify(body) });

test("the owner alert for an unsaved request carries the whole request and says it was not saved", async () => {
  const { unsavedLeadNotice } = await import("../lib/crm/unsaved-lead");
  const { publicRequestSchema } = await import("../lib/crm/quote-shared");
  const n = unsavedLeadNotice(publicRequestSchema.parse(LEAD), "PrismaClientInitializationError");
  assert.equal(n.kind, "lead");
  assert.match(n.subject, /^NOT SAVED, call them: website request from Marie-Ève O'Brien$/);
  for (const part of ["could NOT be saved", "only copy", "(613) 555-0199 (texts OK)", "marie@example.com", "12 Test Street, Petawawa, K8H 1A1", "Snow removal", "Driveway and the walk to the side door.", "PrismaClientInitializationError"]) assert.ok(n.text.includes(part), part);
  assert.equal(n.replyTo, "marie@example.com");
  assert.ok(n.sms && n.sms.length <= 320 && n.sms.includes("NOT SAVED") && n.sms.includes("(613) 555-0199"));
  assert.ok(!/[\u2013\u2014]/.test(n.subject + n.text + n.sms), "no long dashes");
});

test("a request made while the database is down still reaches the owner, and the visitor is told it went through", async () => {
  await sandbox({ RESEND_API_KEY: "re_test", OWNER_NOTIFY_EMAIL: "owner@example.com" }, 200, async (sent) => {
    const { POST } = await import("../app/api/crm/request/route");
    const res = await POST(post("/api/crm/request", LEAD));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
    const mail = sent.filter((s) => s.url.includes("api.resend.com"));
    assert.equal(mail.length, 1, "one email to the owner");
    assert.match(String(mail[0]!.body.subject), /^NOT SAVED, call them/);
    assert.ok(String(mail[0]!.body.text).includes("(613) 555-0199"));
    assert.deepEqual(mail[0]!.body.to, ["owner@example.com"]);
  });
});

test("when it could be neither saved nor sent, the visitor is asked to call, never told it worked", async () => {
  // no database, and the email provider refuses
  await sandbox({ RESEND_API_KEY: "re_test", OWNER_NOTIFY_EMAIL: "owner@example.com" }, 500, async () => {
    const { POST } = await import("../app/api/crm/request/route");
    const res = await POST(post("/api/crm/request", LEAD));
    assert.equal(res.status, 503);
    assert.match((await res.json()).error, /call us/i);
  });
  // no database and nothing configured at all
  await sandbox({}, 200, async (sent) => {
    const { POST } = await import("../app/api/crm/request/route");
    const res = await POST(post("/api/crm/request", LEAD));
    assert.equal(res.status, 503);
    assert.equal(sent.length, 0);
  });
});

test("the support form does not say 'request received' when nobody received it", async () => {
  const ticket = { name: "Pat Tester", email: "pat@example.com", phone: "613-555-0142", type: "Quote", propertyAddress: "", details: "Please call me about snow removal for this winter.", hp: "" };
  const { supportSchema } = await import("../lib/support-schema");
  const parsed = supportSchema.safeParse(ticket);
  // Use a type the form really offers, whatever the list is today.
  const body = parsed.success ? ticket : { ...ticket, type: String((supportSchema as unknown as { shape: { type: { options: string[] } } }).shape.type.options[0]) };
  assert.ok(supportSchema.safeParse(body).success, "the test ticket is a valid one");

  await sandbox({}, 200, async () => {
    const { POST } = await import("../app/api/support/route");
    const res = await POST(post("/api/support", body));
    assert.equal(res.status, 500);
    assert.match((await res.json()).error, /call us/i);
  });
  await sandbox({ RESEND_API_KEY: "re_test", OWNER_NOTIFY_EMAIL: "owner@example.com" }, 200, async (sent) => {
    const { POST } = await import("../app/api/support/route");
    const res = await POST(post("/api/support", body));
    assert.equal(res.status, 200);
    const mail = sent.filter((s) => s.url.includes("api.resend.com"));
    assert.equal(mail.length, 1);
    assert.match(String(mail[0]!.body.subject), /^NOT SAVED, reply to them: Support ticket/);
  });
});

test("owner alerts are sent without waiting on the database, and the job application form follows the same rule", () => {
  const notify = read("lib/notify.ts");
  const send = notify.indexOf("await Promise.all([sendOwnerEmail(n), sendOwnerSms(n)])");
  assert.ok(send > 0);
  assert.ok(notify.indexOf("const feed = (async () => {") < send, "the feed write is started, not awaited, before the channels");
  assert.ok(notify.indexOf("await feed;") > send, "and only waited for after they have gone");
  const before = notify.slice(notify.indexOf("export async function notifyOwner"), send);
  assert.ok(!/\n\s+await recordNotification/.test(before.replace(/const feed = \(async \(\) => \{[\s\S]*?\}\)\(\);/, "")), "nothing awaits the database ahead of the email and text");

  const apply = read("app/api/apply/route.ts");
  assert.match(apply, /if \(!saved && !told\.email\.sent && !told\.sms\.sent\)/);
  assert.ok(apply.indexOf("saved = true;") > apply.indexOf("db.application.create"));
});

test("a referral link still lands on the form when the lookup fails", () => {
  const src = read("app/r/[code]/route.ts");
  const lookup = src.indexOf("db.member.findUnique");
  assert.ok(src.lastIndexOf("try {", lookup) > 0 && src.indexOf("} catch", lookup) > lookup, "the lookup is inside a try");
  assert.ok(src.indexOf("NextResponse.redirect(dest)") > src.indexOf("} catch", lookup), "and the redirect comes after it either way");
});

test("a failed page shows the phone number, and the health check gives nothing away", () => {
  const page = read("app/error.tsx");
  assert.ok(page.startsWith('"use client";'));
  assert.match(page, /href=\{`tel:\$\{formatPhone\(siteConfig\.phone\)\}`\}/);
  assert.match(page, /siteConfig\.phoneDisplay/);
  const last = read("app/global-error.tsx");
  assert.ok(last.includes('href="tel:+16133345858"') && last.includes("(613) 334-5858"));
  const site = read("lib/site.ts");
  assert.ok(site.includes('"+1-613-334-5858"') && site.includes('"(613) 334-5858"'), "the last-resort page shows the same number as the rest of the site");

  const health = read("app/api/health/route.ts");
  assert.match(health, /status: ok \? 200 : 503/);
  assert.match(health, /"Cache-Control": "no-store"/);
  assert.ok(!/err\.message|String\(err\)|process\.env/.test(health), "no error text or settings in the answer");
});

test("the health check answers 503 with no database, so a monitor sees it", async () => {
  await sandbox({}, 200, async () => {
    const { GET } = await import("../app/api/health/route");
    const res = await GET();
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.equal(body.ok, false);
    assert.equal(body.database, "not_configured");
    assert.deepEqual(Object.keys(body).sort(), ["database", "ms", "ok"]);
  });
});

test("Scout runs on one hourly schedule, not twenty-four daily ones", () => {
  const crons = JSON.parse(read("vercel.json")).crons as { path: string; schedule: string }[];
  const scout = crons.filter((c) => c.path === "/api/cron/pass-advisor");
  assert.deepEqual(scout, [{ path: "/api/cron/pass-advisor", schedule: "7 * * * *" }]);
  assert.equal(new Set(crons.map((c) => c.path)).size, crons.length, "no path is scheduled twice");
  assert.equal(crons.length, 5);
});

test("a friend's request keeps the referral code, and the page promises only what happens", async () => {
  await sandbox({ RESEND_API_KEY: "re_test", OWNER_NOTIFY_EMAIL: "owner@example.com" }, 200, async (sent) => {
    const { POST } = await import("../app/api/crm/request/route");
    const { REF_COOKIE } = await import("../lib/referrals");
    const req = new NextRequest("http://localhost/api/crm/request", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.10", cookie: `${REF_COOKIE}=PVS-TEST1` },
      body: JSON.stringify(LEAD),
    });
    const res = await POST(req);
    assert.equal(res.status, 200);
    const mail = sent.filter((s) => s.url.includes("api.resend.com"));
    assert.equal(mail.length, 1);
    assert.match(String(mail[0]!.body.text), /Came in on a referral link\. Referral code: /);
    assert.ok(String(mail[0]!.body.text).includes("Driveway and the walk to the side door."), "the customer's own notes are kept");
  });
  const banner = read("components/referral-welcome-banner.tsx");
  assert.ok(!banner.includes("already attached"), "no promise that the credit is attached by itself");
  assert.match(banner, /tell us \{name \|\| "who"\} sent you/);
});
