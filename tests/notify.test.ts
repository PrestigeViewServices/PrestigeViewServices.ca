import { test } from "node:test";
import assert from "node:assert/strict";

/**
 * Owner alerts: the owner's phone comes only from OWNER_NOTIFY_PHONE. With no
 * number set, no owner text is sent by Twilio and the log line names no
 * number. Fake keys and a fake fetch: nothing leaves this machine.
 */

test("with no OWNER_NOTIFY_PHONE the owner text is skipped, with a short warning and no number", async () => {
  const saved = { ...process.env };
  const realFetch = globalThis.fetch;
  const realWarn = console.warn;
  const realLog = console.log;
  const calls: string[] = [];
  const warnings: string[] = [];
  try {
    delete process.env.DATABASE_URL;
    delete process.env.OWNER_NOTIFY_PHONE;
    delete process.env.OWNER_SMS_GATEWAY;
    delete process.env.RESEND_API_KEY;
    process.env.TWILIO_ACCOUNT_SID = "ACtest";
    process.env.TWILIO_AUTH_TOKEN = "test-token";
    process.env.TWILIO_FROM_NUMBER = "+16135550150";
    globalThis.fetch = (async (url: string | URL | Request) => {
      calls.push(String(url));
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
    console.warn = (...args: unknown[]) => { warnings.push(args.map(String).join(" ")); };
    console.log = () => {};

    const { notifyOwner, notificationsConfigured } = await import("../lib/notify");
    assert.equal(notificationsConfigured().sms, false, "Twilio keys alone are not enough without the owner's number");
    const r = await notifyOwner({ kind: "lead", subject: "New lead", text: "A test lead." });
    assert.equal(r.sms.sent, false);
    assert.equal(r.sms.reason, "OWNER_NOTIFY_PHONE not set, so no owner text was sent");
    assert.equal(calls.filter((u) => u.includes("twilio")).length, 0, "Twilio is never called");
    assert.deepEqual(warnings, ["[notify] Owner text by Twilio skipped: OWNER_NOTIFY_PHONE is not set."]);
    assert.ok(!/\d{7,}/.test(warnings.join(" ")), "no phone number in the log");

    // With the number set, the text goes to that number.
    process.env.OWNER_NOTIFY_PHONE = "+16135550151";
    assert.equal(notificationsConfigured().sms, true);
    const r2 = await notifyOwner({ kind: "lead", subject: "New lead", text: "A test lead." });
    assert.equal(r2.sms.sent, true);
    assert.equal(calls.filter((u) => u.includes("twilio")).length, 1);
  } finally {
    globalThis.fetch = realFetch;
    console.warn = realWarn;
    console.log = realLog;
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
});

test("with no OWNER_NOTIFY_EMAIL the owner email is skipped, with a short warning and no address", async () => {
  const saved = { ...process.env };
  const realFetch = globalThis.fetch;
  const realWarn = console.warn;
  const realLog = console.log;
  const calls: string[] = [];
  const warnings: string[] = [];
  try {
    delete process.env.DATABASE_URL;
    delete process.env.OWNER_NOTIFY_EMAIL;
    delete process.env.OWNER_NOTIFY_PHONE;
    delete process.env.OWNER_SMS_GATEWAY;
    delete process.env.TWILIO_ACCOUNT_SID;
    process.env.RESEND_API_KEY = "re_test";
    globalThis.fetch = (async (url: string | URL | Request) => {
      calls.push(String(url));
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
    console.warn = (...args: unknown[]) => { warnings.push(args.map(String).join(" ")); };
    console.log = () => {};

    const { notifyOwner, notificationsConfigured } = await import("../lib/notify");
    assert.deepEqual(notificationsConfigured().recipients, [], "no built-in owner address");
    const r = await notifyOwner({ kind: "lead", subject: "New lead", text: "A test lead." });
    assert.equal(r.email.sent, false);
    assert.equal(r.email.reason, "OWNER_NOTIFY_EMAIL not set");
    assert.equal(calls.filter((u) => u.includes("resend")).length, 0, "Resend is never called");
    assert.ok(warnings.includes("[notify] OWNER_NOTIFY_EMAIL is not set; owner email skipped"));
    assert.ok(!/@/.test(warnings.join(" ")), "no address in the log");

    process.env.OWNER_NOTIFY_EMAIL = "owner@example.com";
    const r2 = await notifyOwner({ kind: "lead", subject: "New lead", text: "A test lead." });
    assert.equal(r2.email.sent, true);
  } finally {
    globalThis.fetch = realFetch;
    console.warn = realWarn;
    console.log = realLog;
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
});
