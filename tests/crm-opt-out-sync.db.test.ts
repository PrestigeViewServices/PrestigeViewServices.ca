import "./fixtures/crm-on";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

/**
 * The one-off STOP sync script (scripts/sync-sms-opt-outs.ts). Needs a
 * THROWAWAY Postgres whose name ends in "_test"; the script is pointed at it
 * explicitly. Everyone here is made up.
 */

const url = process.env.TEST_DATABASE_URL ?? "";
const dbName = url ? new URL(url).pathname.replace(/^\//, "") : "";
const usable = !!url && dbName.endsWith("_test");
const skip = usable ? false : url ? "TEST_DATABASE_URL must name a database ending in _test" : "TEST_DATABASE_URL not set";
const run = promisify(execFile);
const root = path.resolve(__dirname, "..");

let db: PrismaClient;

before(async () => {
  if (!usable) return;
  process.env.DATABASE_URL = url;
  db = new PrismaClient({ datasources: { db: { url } } });
  await db.$executeRawUnsafe('TRUNCATE "Customer", "CrmSmsOptOut", "CrmThread", "ActivityLog" RESTART IDENTITY CASCADE');
});
after(async () => {
  await db?.$disconnect();
});

async function person(first: string, phone: string | null, smsConsent = "unknown") {
  const { syncPrimaryMethods } = await import("../lib/crm/clients");
  const c = await db.customer.create({ data: { firstName: first, lastName: "Sample", phone, smsConsent } });
  await syncPrimaryMethods(db, c.id);
  return c;
}

async function script(...args: string[]) {
  // Only ever the throwaway test database.
  const env = { ...process.env, DATABASE_URL: url };
  return run(process.execPath, [path.join(root, "node_modules/tsx/dist/cli.mjs"), path.join(root, "scripts/sync-sms-opt-outs.ts"), ...args], { cwd: root, env });
}

test("the STOP sync: dry run by default, --apply marks clients do-not-text, counts only, never numbers or names", { skip }, async () => {
  const { recordNumberChoice } = await import("../lib/crm/opt-out");
  // Main number replied STOP, but the client still says "not asked" (as after the migration).
  await person("Alexis", "613-555-0151");
  // A second number of their own replied STOP; they had said yes earlier.
  const second = await person("Blake", "613-555-0152", "granted");
  await db.crmContactMethod.create({ data: { customerId: second.id, kind: "phone", value: "613-555-0153", normalized: "+16135550153" } });
  // Already do-not-text.
  await person("Cameron", "613-555-0154", "revoked");
  // Only a contact (a tenant) replied STOP: their number stays blocked, the client is left alone.
  const landlord = await person("Devon", "613-555-0155");
  await db.crmContact.create({ data: { customerId: landlord.id, firstName: "Tenant", methods: { create: { customerId: landlord.id, kind: "phone", value: "613-555-0156", normalized: "+16135550156" } } } });
  // Nothing to do with any STOP.
  await person("Emerson", "613-555-0157");
  // A number that later replied START is not on the list.
  await person("Finley", "613-555-0158");
  for (const n of ["613-555-0151", "613-555-0153", "613-555-0154", "613-555-0156", "613-555-0159"]) await recordNumberChoice(db, n, true, "Replied STOP by text");
  await recordNumberChoice(db, "613-555-0158", false, "Replied START by text");

  const consents = async () => Object.fromEntries((await db.customer.findMany({ select: { firstName: true, smsConsent: true } })).map((c) => [c.firstName, c.smsConsent]));
  const before = await consents();

  const dry = await script();
  assert.match(dry.stdout, /Mode: dry run/);
  assert.match(dry.stdout, /Numbers on the STOP list: 5\n/);
  assert.match(dry.stdout, /Clients with one of those numbers: 3\n/);
  assert.match(dry.stdout, /already do-not-text: 1\n/);
  assert.match(dry.stdout, /would be turned off: 2\n/);
  assert.deepEqual(await consents(), before, "a dry run writes nothing");
  assert.equal(await db.activityLog.count({ where: { action: "sms_opt_out" } }), 0);

  const real = await script("--apply");
  assert.match(real.stdout, /Mode: apply/);
  assert.match(real.stdout, /Clients changed: 2\n/);
  const now = await consents();
  assert.equal(now.Alexis, "revoked");
  assert.equal(now.Blake, "revoked");
  assert.equal(now.Cameron, "revoked");
  assert.equal(now.Devon, "unknown", "a contact's STOP does not turn the client off");
  assert.equal(now.Emerson, "unknown");
  assert.equal(now.Finley, "unknown");
  assert.equal(await db.activityLog.count({ where: { action: "sms_opt_out", actorName: "STOP sync" } }), 2);

  // No phone number and no name ever appears in what it prints.
  for (const out of [dry.stdout + dry.stderr, real.stdout + real.stderr]) {
    assert.doesNotMatch(out, /\d{3}\D?\d{3}\D?\d{4}/);
    assert.doesNotMatch(out, /Alexis|Blake|Cameron|Devon|Emerson|Finley|Sample/);
  }

  // Running it again changes nothing.
  const again = await script("--apply");
  assert.match(again.stdout, /Clients changed: 0\n/);
});

test("the STOP sync refuses to run without a database address", { skip: false }, async () => {
  // Set but empty, and a dry run, so even a stray .env file could never point it at a real database.
  const env = { ...process.env, DATABASE_URL: "" };
  await assert.rejects(
    run(process.execPath, [path.join(root, "node_modules/tsx/dist/cli.mjs"), path.join(root, "scripts/sync-sms-opt-outs.ts")], { cwd: root, env }),
    (e: { code?: number; stderr?: string }) => e.code === 1 && /DATABASE_URL is not set/.test(e.stderr ?? "")
  );
});

test("the migration's carry-over keeps a number whose latest word was STOP, and a STOP wins a tie with START", { skip }, async () => {
  const { readFileSync } = await import("node:fs");
  const sql = readFileSync(path.join(root, "prisma/migrations/20261210150000_crm_sms_opt_out/migration.sql"), "utf8");
  const insert = sql.slice(sql.indexOf("INSERT INTO"));
  await db.$executeRawUnsafe('TRUNCATE "CrmSmsOptOut", "CrmThread" RESTART IDENTITY CASCADE');
  const t = await db.crmThread.create({ data: { phone: "+16135550140" } });
  const msg = (address: string, body: string, at: string) => db.crmMessage.create({ data: { threadId: t.id, direction: "in", channel: "sms", address, body, createdAt: new Date(at) } });
  const same = "2026-11-01T15:00:00Z";
  await msg("+16135550141", "START", same); // tie: STOP and START at the same moment
  await msg("+16135550141", "stop", same);
  await msg("+16135550142", "Stop.", "2026-11-01T15:00:00Z"); // STOP, then START later: not kept
  await msg("+16135550142", "start", "2026-11-02T15:00:00Z");
  await msg("+16135550143", "start", "2026-11-01T15:00:00Z"); // START, then STOP later: kept
  await msg("+16135550143", "  UNSUBSCRIBE!", "2026-11-03T15:00:00Z");
  await msg("+16135550144", "please stop by on Tuesday", "2026-11-04T15:00:00Z"); // just a message
  await db.$executeRawUnsafe(insert);
  const rows = await db.crmSmsOptOut.findMany({ orderBy: { phone: "asc" } });
  assert.deepEqual(rows.map((r) => [r.phone, r.optedOut]), [["+16135550141", true], ["+16135550143", true]]);
});
