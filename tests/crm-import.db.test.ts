import "./fixtures/crm-on";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { fakeJobber, fakeJobberData } from "./fixtures/jobber-fake";

/**
 * Database tests for the importers. They need a THROWAWAY Postgres:
 *
 *   TEST_DATABASE_URL=postgresql://.../pvs_test npm test
 *
 * The database name must end in "_test" and the tests wipe the CRM tables in
 * it, so they refuse to run against anything else. Without the variable they
 * are skipped.
 */

const url = process.env.TEST_DATABASE_URL ?? "";
const dbName = url ? new URL(url).pathname.replace(/^\//, "") : "";
const usable = !!url && dbName.endsWith("_test");
const skip = usable ? false : url ? "TEST_DATABASE_URL must name a database ending in _test" : "TEST_DATABASE_URL not set";

let db: PrismaClient;
const OWNER = { name: "Test Owner", kind: "owner" as const };

before(async () => {
  if (!usable) return;
  process.env.DATABASE_URL = url;
  db = new PrismaClient({ datasources: { db: { url } } });
  await db.$executeRawUnsafe(
    'TRUNCATE "Customer", "CrmSmsOptOut", "JobberRecord", "CrmSetting", "CrmSyncRun", "ActivityLog", "CanvassAddress" RESTART IDENTITY CASCADE'
  );
  await db.canvassAddress.create({ data: { civicNumber: "9", street: "Birch Road", city: "Pembroke", lat: 45.8267, lng: -77.1109 } });
});

after(async () => {
  await db?.$disconnect();
});

async function runImport(data = fakeJobberData(), opts: Parameters<typeof fakeJobber>[1] = {}) {
  const { startJobberImport, stepJobberImport, importTiming } = await import("../lib/crm/jobber-import");
  importTiming.throttleWaitMs = 0;
  importTiming.idleWaitMs = 0;
  const fake = fakeJobber(data, opts);
  await startJobberImport(db, "Test Owner");
  let status = await stepJobberImport(db, { query: fake.query, budgetMs: 15_000 });
  for (let i = 0; i < 20 && status.state?.status === "running"; i++) {
    status = await stepJobberImport(db, { query: fake.query, budgetMs: 15_000 });
  }
  return { status, calls: fake.calls };
}

const snapshot = async () => ({
  customers: await db.customer.count(),
  properties: await db.property.count(),
  methods: await db.crmContactMethod.count(),
  staged: await db.jobberRecord.count(),
  logs: await db.activityLog.count(),
});

test("Jobber import builds clients, properties and staged work", { skip }, async () => {
  const { status } = await runImport(fakeJobberData(), { throttleOnce: true });
  assert.equal(status.state?.status, "done");
  assert.equal(status.percent, 100);

  const pat = await db.customer.findUnique({ where: { jobberClientId: "c1" }, include: { properties: { orderBy: { streetAddress: "asc" } }, contactMethods: true } });
  assert.ok(pat);
  assert.equal(pat.firstName, "Pat");
  assert.equal(pat.phone, "613-555-0101");
  assert.equal(pat.billingPostalCode, "K8H 1A1");
  assert.deepEqual(pat.tags, ["weekly mow"]);
  assert.equal(pat.smsConsent, "granted", "texting allowed in Jobber carries over, with its source");
  assert.match(pat.smsConsentSource ?? "", /Jobber/);
  assert.equal(pat.contactMethods.filter((m) => m.isPrimary).length, 2);

  assert.deepEqual(pat.properties.map((p) => p.streetAddress), ["12 Maple St", "9 Birch Rd"]);
  const [maple, birch] = pat.properties;
  assert.equal(maple.geocodeSource, "jobber");
  assert.equal(maple.lat, 45.9001);
  assert.equal(birch.jobberPropertyId, "p2", "a property with no client on its record is linked through the client's list");
  assert.equal(birch.geocodeSource, "local", "no pin from Jobber, so the local address table is used");
  assert.equal(birch.lat, 45.8267);

  const dental = await db.customer.findUnique({ where: { jobberClientId: "c2" }, include: { contactMethods: true } });
  assert.equal(dental?.kind, "commercial");
  assert.equal(dental?.smsConsent, "unknown");
  assert.ok(dental?.contactMethods.some((m) => m.source === "jobber" && m.normalized === "billing@example.com"));
  assert.equal((await db.customer.findUnique({ where: { jobberClientId: "c3" } }))?.status, "archived");

  assert.equal(await db.property.count({ where: { jobberPropertyId: "p4" } }), 0, "a property with no street is left out");
  assert.ok(status.state?.warnings.some((w) => /no street address/.test(w)));
  assert.ok(status.state?.warnings.some((w) => /Visits were skipped/.test(w)), "a kind Jobber does not offer is reported, not fatal");

  const { stagedWorkFor } = await import("../lib/crm/jobber-import");
  assert.equal(await db.jobberRecord.count({ where: { clientJobberId: "c1", kind: { in: ["invoice", "job", "quote"] } } }), 3, "the raw copies are kept");
  assert.deepEqual(await stagedWorkFor(db, "c1"), [], "work that came over as real CRM records is no longer listed as a Jobber copy");
  assert.equal(await db.jobberRecord.count({ where: { kind: "product" } }), 1);
  assert.equal((await db.crmSyncRun.findFirst({ where: { source: "jobber" } }))?.status, "done");
});

test("running the Jobber import again changes nothing", { skip }, async () => {
  const before = await snapshot();
  const { status } = await runImport();
  assert.equal(status.state?.status, "done");
  assert.deepEqual(await snapshot(), before, "no duplicates and no new log lines on a re-run");
  assert.deepEqual(status.state?.counts.clients, undefined, "no client was created or updated");
});

test("a change in Jobber flows through; CRM-only fields survive", { skip }, async () => {
  const pat = await db.customer.findUniqueOrThrow({ where: { jobberClientId: "c1" } });
  await db.customer.update({ where: { id: pat.id }, data: { tags: ["weekly mow", "corner lot"], leadSource: "Door hanger", smsConsent: "revoked" } });
  const birch = await db.property.findUniqueOrThrow({ where: { jobberPropertyId: "p2" } });
  await db.property.update({ where: { id: birch.id }, data: { gateCode: "4321", lat: 45.5, lng: -77.5, geocodeSource: "manual" } });

  const data = fakeJobberData();
  data.clients[0].phones = [{ number: "6135550177", primary: true, smsAllowed: true }];
  data.clients[0].tags = { nodes: [{ label: "weekly mow" }, { label: "VIP" }] };
  await runImport(data);

  const after = await db.customer.findUniqueOrThrow({ where: { id: pat.id } });
  assert.equal(after.phone, "613-555-0177");
  assert.deepEqual(after.tags, ["weekly mow", "corner lot", "VIP"], "tags are merged, never removed");
  assert.equal(after.leadSource, "Door hanger");
  assert.equal(after.smsConsent, "revoked", "a recorded opt-out is never overwritten by the import");
  const prop = await db.property.findUniqueOrThrow({ where: { id: birch.id } });
  assert.equal(prop.gateCode, "4321");
  assert.equal(prop.lat, 45.5, "a pin set by hand always wins");
  const log = await db.activityLog.findFirst({ where: { entityId: pat.id, action: "updated" }, orderBy: { createdAt: "desc" } });
  assert.match(log?.summary ?? "", /Phone: 613-555-0101 to 613-555-0177/);
  assert.equal(log?.actorName, "Jobber import");
});

test("once clients are run from the CRM, the import stops overwriting them", { skip }, async () => {
  const { setModuleSource } = await import("../lib/crm/settings");
  await setModuleSource(db, "clients", "crm", "Test Owner");
  const data = fakeJobberData();
  data.clients[0].firstName = "Patricia";
  await runImport(data);
  assert.equal((await db.customer.findUniqueOrThrow({ where: { jobberClientId: "c1" } })).firstName, "Pat");
  await setModuleSource(db, "clients", "jobber", "Test Owner");
});

test("an existing CRM client with the same email is linked, not duplicated", { skip }, async () => {
  const lead = await db.customer.create({ data: { firstName: "Jo", email: "Jo.New@example.com", status: "lead" } });
  const data = fakeJobberData();
  data.clients.push({ id: "c9", firstName: "Jo", lastName: "Nguyen", isCompany: false, isArchived: false, emails: [{ address: "jo.new@example.com", primary: true }], phones: [], tags: { nodes: [] }, clientProperties: { nodes: [] } });
  await runImport(data);
  const linked = await db.customer.findUniqueOrThrow({ where: { jobberClientId: "c9" } });
  assert.equal(linked.id, lead.id);
  assert.equal(linked.lastName, "Nguyen");
  assert.equal(await db.customer.count({ where: { email: { equals: "jo.new@example.com", mode: "insensitive" } } }), 1);
});

test("without introspection the import still brings clients across", { skip }, async () => {
  await db.crmSetting.deleteMany({ where: { key: "jobber.schema" } });
  const before = await db.customer.count();
  const { status, calls } = await runImport(fakeJobberData(), { introspection: false });
  assert.equal(status.state?.status, "done");
  assert.equal(await db.customer.count(), before);
  assert.ok(calls.includes("clients") && calls.includes("invoices"));
  assert.ok(!calls.includes("quotes"), "kinds with no known-safe query are skipped");
  assert.ok(status.state?.warnings.some((w) => /would not describe its fields/.test(w)));
});

test("only one stepper runs at a time", { skip }, async () => {
  const { claimLease, releaseLease } = await import("../lib/crm/jobber-import");
  assert.equal(await claimLease(db, "test.lease", 60_000), true);
  assert.equal(await claimLease(db, "test.lease", 60_000), false);
  await releaseLease(db, "test.lease");
  assert.equal(await claimLease(db, "test.lease", 60_000), true);
});

test("CSV import: preview saves nothing, a second import adds nothing", { skip }, async () => {
  const { importClientsCsv } = await import("../lib/crm/client-csv");
  const csv = [
    "First name,Last name,Email,Phone,Tags,Street,City",
    "Pat,Lee,pat.lee@example.com,613-555-0177,corner lot,77 Cedar Cres,Petawawa",
    "Robin,Fox,robin.fox@example.com,613-555-0150,snow,3 Spruce Ln,Deep River",
    "Robin,Fox,robin.fox@example.com,613-555-0150,snow,8 Aspen Way,Deep River",
  ].join("\n");
  const start = await snapshot();
  const preview = await importClientsCsv(db, OWNER, csv, true);
  assert.deepEqual({ n: preview.clientsNew, m: preview.clientsMatched, p: preview.propertiesNew }, { n: 1, m: 1, p: 3 });
  assert.deepEqual(await snapshot(), start, "a preview writes nothing");

  const real = await importClientsCsv(db, OWNER, csv, false);
  assert.deepEqual({ n: real.clientsNew, m: real.clientsMatched, p: real.propertiesNew }, { n: 1, m: 1, p: 3 });
  const robin = await db.customer.findFirstOrThrow({ where: { email: "robin.fox@example.com" }, include: { properties: true } });
  assert.equal(robin.properties.length, 2);
  const pat = await db.customer.findUniqueOrThrow({ where: { jobberClientId: "c1" } });
  assert.equal(pat.firstName, "Pat", "an existing client is not overwritten");
  assert.ok(pat.tags.includes("corner lot"));

  const again = await importClientsCsv(db, OWNER, csv, false);
  assert.deepEqual({ n: again.clientsNew, m: again.clientsMatched, p: again.propertiesNew }, { n: 0, m: 2, p: 0 });
});

test("client edits are logged with who made them, and Jobber-owned fields stay locked", { skip }, async () => {
  const { updateClient, saveProperty } = await import("../lib/crm/clients");
  const { clientInputSchema, propertyInputSchema } = await import("../lib/crm/client-shared");
  const pat = await db.customer.findUniqueOrThrow({ where: { jobberClientId: "c1" } });
  const input = clientInputSchema.parse({ firstName: "Patrick", lastName: "Lee", email: pat.email ?? "", phone: "613-555-0000", leadSource: "Referral", tags: pat.tags.join(",") });
  await updateClient(db, { name: "Dana (office)", kind: "office" }, pat.id, input, { lockJobber: true });
  const after = await db.customer.findUniqueOrThrow({ where: { id: pat.id } });
  assert.equal(after.firstName, "Pat", "name is owned by Jobber while the module is on Jobber");
  assert.equal(after.phone, pat.phone);
  assert.equal(after.leadSource, "Referral");
  const log = await db.activityLog.findFirst({ where: { entityId: pat.id }, orderBy: { createdAt: "desc" } });
  assert.equal(log?.actorName, "Dana (office)");
  assert.equal(log?.actorKind, "office");
  assert.match(log?.summary ?? "", /Lead source: Door hanger to Referral/);

  const prop = await db.property.findUniqueOrThrow({ where: { jobberPropertyId: "p1" } });
  await saveProperty(db, OWNER, pat.id, prop.id, propertyInputSchema.parse({ streetAddress: "99 Other St", city: "Pembroke", gateCode: "2468", lat: prop.lat, lng: prop.lng }), { lockJobber: true });
  const p2 = await db.property.findUniqueOrThrow({ where: { id: prop.id } });
  assert.equal(p2.streetAddress, "12 Maple St");
  assert.equal(p2.gateCode, "2468");
  const plog = await db.activityLog.findFirst({ where: { entityId: prop.id }, orderBy: { createdAt: "desc" } });
  assert.equal(plog?.summary, "Gate code changed", "the code itself never goes in the log");
});

test("Jobber import: a number that replied STOP here wins over 'texting allowed' in Jobber", { skip }, async () => {
  const { recordNumberChoice, numberOptedOut } = await import("../lib/crm/opt-out");
  await recordNumberChoice(db, "613-555-0161", true, "Replied STOP by text");
  await recordNumberChoice(db, "613-555-0162", true, "Replied STOP by text");
  const data = fakeJobberData();
  // A new client whose main number replied STOP, and one whose second number did.
  data.clients.push({ id: "c7", firstName: "Sky", lastName: "Sample", isCompany: false, isArchived: false, emails: [], phones: [{ number: "6135550161", primary: true, smsAllowed: true }], tags: { nodes: [] }, clientProperties: { nodes: [] } });
  data.clients.push({ id: "c8", firstName: "Lane", lastName: "Sample", isCompany: false, isArchived: false, emails: [], phones: [{ number: "6135550163", primary: true, smsAllowed: true }, { number: "6135550162", primary: false, smsAllowed: true }], tags: { nodes: [] }, clientProperties: { nodes: [] } });
  await runImport(data);
  for (const id of ["c7", "c8"]) {
    const c = await db.customer.findUniqueOrThrow({ where: { jobberClientId: id } });
    assert.equal(c.smsConsent, "revoked", `${id}: the STOP is kept, not overwritten by Jobber`);
    assert.equal(c.smsConsentSource, "This number replied STOP by text");
  }
  assert.equal(await numberOptedOut(db, "613-555-0161"), true, "the import never clears a STOP");
  assert.equal(await numberOptedOut(db, "613-555-0162"), true);
  const log = await db.activityLog.findFirst({ where: { action: "sms_opt_out", actorName: "Jobber import" } });
  assert.ok(log, "the change is logged under the Jobber import");
});

test("CSV import: a new or matched client whose number replied STOP is marked do-not-text", { skip }, async () => {
  const { importClientsCsv } = await import("../lib/crm/client-csv");
  const { recordNumberChoice, numberOptedOut } = await import("../lib/crm/opt-out");
  await recordNumberChoice(db, "613-555-0164", true, "Replied STOP by text");
  await recordNumberChoice(db, "613-555-0165", true, "Replied STOP by text");
  // An existing client with no phone yet; the CSV fills it in with a number that replied STOP.
  const existing = await db.customer.create({ data: { firstName: "Morgan", lastName: "Sample", email: "morgan.sample@example.com", smsConsent: "granted", smsConsentSource: "Verbal" } });
  const csv = [
    "First name,Last name,Email,Phone,Street,City",
    "Casey,Sample,casey.sample@example.com,613-555-0164,5 Poplar St,Pembroke",
    "Morgan,Sample,morgan.sample@example.com,613-555-0165,6 Poplar St,Pembroke",
    "Avery,Sample,avery.sample@example.com,613-555-0166,7 Poplar St,Pembroke",
  ].join("\n");

  const preview = await importClientsCsv(db, OWNER, csv, true);
  assert.equal(preview.clientsNew, 2);
  assert.equal((await db.customer.findUniqueOrThrow({ where: { id: existing.id } })).smsConsent, "granted", "a preview changes nothing");

  await importClientsCsv(db, OWNER, csv, false);
  const casey = await db.customer.findFirstOrThrow({ where: { email: "casey.sample@example.com" } });
  assert.equal(casey.smsConsent, "revoked");
  assert.equal((await db.customer.findUniqueOrThrow({ where: { id: existing.id } })).smsConsent, "revoked", "a STOP wins over an earlier yes");
  assert.equal((await db.customer.findFirstOrThrow({ where: { email: "avery.sample@example.com" } })).smsConsent, "unknown");
  assert.equal(await numberOptedOut(db, "613-555-0164"), true);
  assert.equal(await numberOptedOut(db, "613-555-0165"), true);
  const log = await db.activityLog.findFirst({ where: { entityId: casey.id, action: "sms_opt_out" } });
  assert.equal(log?.actorName, "Test Owner");
});
