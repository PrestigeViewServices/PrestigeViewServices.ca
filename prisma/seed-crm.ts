/**
 * Sample CRM data for local testing. EVERYTHING HERE IS MADE UP: names are
 * invented, phone numbers use the reserved 555-01xx range and emails use
 * example.com. No real customer appears in this file, and none ever should
 * (this repository is public).
 *
 *   npm run db:seed:crm              add the sample clients, price list, requests, quotes, crews, jobs, visits, inbox conversations, invoices, payments and a year of history for the reports
 *   npm run db:seed:crm -- --remove  take them out again
 *
 * Safety: it refuses to touch a database that is not on this computer unless
 * ALLOW_CRM_SEED=yes is set, so sample people cannot land in the live site
 * by accident. Every sample client carries the tag "sample".
 */
import { PrismaClient } from "@prisma/client";
import { syncPrimaryMethods } from "../lib/crm/clients";
import { hashPassword } from "../lib/customer-auth";
import { pushDay } from "../lib/crm/crew-sync";
import { addTimeEntry, createJob, saveJob, setVisitStatus } from "../lib/crm/jobs";
import { createQuote, saveQuote } from "../lib/crm/quotes";
import { torontoDay } from "../lib/crm/quote-shared";
import { addDays, jobInputSchema, type WorkLineInput } from "../lib/crm/schedule-shared";
import { createRequest } from "../lib/crm/requests";
import { handleInboundSms, sendReply } from "../lib/crm/inbox";
import { depositInvoice, invoiceFromJob, invoiceInstallment, logManualPayment, markInvoiceSent, saveInstallments } from "../lib/crm/invoices";
import { monthlyDates } from "../lib/crm/invoice-shared";
import { templateFor, visitFields } from "../lib/crm/reminders";
import { shiftMonth } from "../lib/crm/reports";
import { fillTemplate, type Senders } from "../lib/crm/messaging";
import type { QuoteInput } from "../lib/crm/quote-shared";

const url = process.env.DATABASE_URL ?? "";
const host = url ? new URL(url).hostname : "";
const local = host === "localhost" || host === "127.0.0.1";
if (!url) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}
if (!local && process.env.ALLOW_CRM_SEED !== "yes") {
  console.error(`Refusing to add sample data to ${host}. This looks like a hosted database. Set ALLOW_CRM_SEED=yes only if you really mean it.`);
  process.exit(1);
}

const db = new PrismaClient();
const TAG = "sample";
const J = "sample-";
const CREW_PREFIX = "Sample crew";

type Seed = {
  first: string;
  last?: string;
  company?: string;
  n: number;
  status?: string;
  tags?: string[];
  source?: string;
  consent?: string;
  props: { street: string; city: string; postal: string; lat?: number; lng?: number; gate?: string; pets?: string; access?: string; label?: string }[];
  note?: string;
  jobber?: boolean;
};

const CLIENTS: Seed[] = [
  { first: "Avery", last: "Sample", n: 1, tags: ["weekly mow", "snow"], source: "Referral", consent: "granted", jobber: true, note: "Prefers a text the night before. Back gate sticks.", props: [{ street: "101 Example Maple St", city: "Petawawa", postal: "K8H 0A1", lat: 45.8975, lng: -77.2822, gate: "1357", pets: "One friendly lab", access: "Park on the street. Gate on the left side.", label: "Home" }] },
  { first: "Blake", last: "Testerson", n: 2, tags: ["biweekly mow"], source: "Google", consent: "unknown", jobber: true, props: [{ street: "202 Example Birch Rd", city: "Pembroke", postal: "K8A 0B2", lat: 45.8267, lng: -77.1109 }, { street: "204 Example Birch Rd", city: "Pembroke", postal: "K8A 0B2", label: "Rental" }] },
  { first: "Casey", last: "Demo", n: 3, status: "lead", tags: ["window cleaning"], source: "Door hanger", props: [{ street: "303 Example Cedar Cres", city: "Petawawa", postal: "K8H 0C3", lat: 45.9012, lng: -77.2755 }] },
  { first: "Devon", last: "Placeholder", n: 4, tags: ["weekly mow", "aeration"], source: "Facebook", consent: "granted", props: [{ street: "404 Example Pine Ave", city: "Petawawa", postal: "K8H 0D4", lat: 45.8931, lng: -77.2901, pets: "Cat, indoors" }] },
  { first: "Front desk", company: "Example Valley Dental", n: 5, tags: ["commercial", "snow"], source: "Referral", consent: "granted", jobber: true, props: [{ street: "505 Example Main St", city: "Pembroke", postal: "K8A 0E5", lat: 45.8251, lng: -77.1132, access: "Lot must be clear by 7 a.m. Salt the front walk." }] },
  { first: "Emery", last: "Mockford", n: 6, tags: ["gutters"], source: "Truck or yard sign", consent: "revoked", props: [{ street: "606 Example Spruce Ln", city: "Deep River", postal: "K0J 0F6" }] },
  { first: "Finley", last: "Fakename", n: 7, status: "lead", source: "Website", props: [] },
  { first: "Gray", last: "Sampleton", n: 8, tags: ["interlock"], source: "Repeat client", consent: "granted", props: [{ street: "808 Example Elm St", city: "Chalk River", postal: "K0J 0H8", lat: 46.0177, lng: -77.4487 }] },
  { first: "Harper", last: "Trial", n: 9, status: "archived", tags: ["moved away"], props: [{ street: "909 Example Oak Dr", city: "Petawawa", postal: "K8H 0J9" }] },
  { first: "Indigo", last: "Dummy", n: 10, tags: ["weekly mow", "holiday lights"], source: "Referral", consent: "granted", props: [{ street: "110 Example Aspen Way", city: "Petawawa", postal: "K8H 0K1", lat: 45.9044, lng: -77.2698, gate: "2468" }] },
];

const phone = (n: number) => `613-555-01${String(n).padStart(2, "0")}`;
const email = (s: Seed) => `${(s.company ?? `${s.first}.${s.last}`).toLowerCase().replace(/[^a-z]+/g, ".")}@example.com`;

const UNKNOWN_TEXTER = "613-555-0199";
const SAVED_MARK = " (sample)";

async function remove() {
  // Messages written for sample clients, their bell notifications, the unknown-number conversation and the sample saved replies.
  const sample = await db.customer.findMany({ where: { tags: { has: TAG } }, select: { id: true } });
  const threads = await db.crmThread.findMany({ where: { OR: [{ customerId: { in: sample.map((c) => c.id) } }, { phone: { endsWith: "6135550199" } }] }, select: { id: true } });
  await db.adminNotification.deleteMany({ where: { href: { in: threads.map((t) => `/admin/crm/inbox/${t.id}`) } } });
  await db.crmOutbox.deleteMany({ where: { customerId: { in: sample.map((c) => c.id) } } });
  await db.crmThread.deleteMany({ where: { id: { in: threads.map((t) => t.id) } } });
  await db.crmSavedReply.deleteMany({ where: { title: { endsWith: SAVED_MARK } } });
  // Requests, quotes and jobs belong to their client and go with it.
  const gone = await db.customer.deleteMany({ where: { tags: { has: TAG } } });
  await db.jobberRecord.deleteMany({ where: { jobberId: { startsWith: J } } });
  await db.crmCatalogItem.deleteMany({ where: { jobberProductId: { startsWith: J } } });
  // Sample crews, with their game plans. Real crews are never named this way.
  await db.pointEntry.deleteMany({ where: { member: { crew: { name: { startsWith: CREW_PREFIX } } } } });
  const crews = await db.crew.deleteMany({ where: { name: { startsWith: CREW_PREFIX } } });
  console.log(`Removed ${gone.count} sample clients and ${crews.count} sample crews.`);
}

/* ---------- Phase 2: price list, requests and quotes (all invented) ---------- */

const SAMPLE = { name: "Sample data", kind: "system" as const };

// name, division, price, cost, unit. Costs are made-up round numbers so margins show on screen.
const CATALOG: [string, string, number, number, string, string][] = [
  ["Weekly lawn mowing", "lawn", 5500, 2400, "visit", "Mow, trim and blow off hard surfaces."],
  ["Spring cleanup", "lawn", 28000, 13000, "each", "Leaves, sticks and winter debris removed and hauled away."],
  ["Core aeration", "lawn", 12000, 4500, "each", "Relieves compaction so water and nutrients reach the roots."],
  ["Overseeding", "lawn", 14000, 6500, "each", "Premium seed blend spread after aeration."],
  ["Exterior window cleaning", "exterior", 22000, 9000, "each", "All exterior glass, frames wiped."],
  ["Gutter cleaning", "exterior", 18000, 7000, "each", "Gutters and downspouts cleared and flushed."],
  ["House wash", "exterior", 39000, 15000, "each", "Soft wash of siding, soffits and fascia."],
  ["Seasonal snow clearing", "snow", 85000, 38000, "season", "Driveway cleared after every 5 cm snowfall, November to April."],
  ["Walkway shovelling", "snow", 22000, 11000, "season", "Front walk and steps cleared with each visit."],
  ["Holiday light installation", "lights", 65000, 30000, "each", "Install, take down and store. Lights supplied."],
];

const line = (c: Record<string, string>, name: string, over: Partial<QuoteInput["lines"][number]> = {}): QuoteInput["lines"][number] => {
  const item = CATALOG.find((x) => x[0] === name)!;
  return { catalogItemId: c[name] ?? null, name, description: item[5], qtyHundredths: 100, unitPriceCents: item[2], unitCostCents: item[3], taxable: true, kind: "item", packageKey: null, selected: false, ...over };
};

const quoteBase: Omit<QuoteInput, "title" | "lines"> = {
  propertyId: "", message: "", internalNotes: "", terms: "This quote is valid for 30 days. Prices include all labour, equipment and disposal unless noted. HST is shown separately.",
  discountKind: "none", discountValue: 0, depositKind: "none", depositValue: 0, selectedPackage: null, validUntil: "", followUpsOn: true,
};

async function addPhase2(ids: Record<number, string>) {
  const c: Record<string, string> = {};
  for (const [i, [name, category, price, cost, unit, description]] of CATALOG.entries()) {
    const row = await db.crmCatalogItem.create({ data: { name, category, unitPriceCents: price, unitCostCents: cost, unit, description, sort: i, jobberProductId: `${J}prod${i}` } });
    c[name] = row.id;
  }
  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);

  // Requests at each stage of the pipeline.
  await createRequest(db, SAMPLE, ids[3], { title: "Window cleaning, whole house", details: "Two storey. Wants it done before family visits.", services: ["Window cleaning"], source: "website", propertyId: "", assignedEmail: "", assessmentAt: "" });
  await createRequest(db, SAMPLE, ids[7], { title: "Snow removal for the winter", details: "Double driveway. Asked about walkway shovelling too.", services: ["Snow removal"], source: "phone", propertyId: "", assignedEmail: "", assessmentAt: "" });
  const lawnReq = await createRequest(db, SAMPLE, ids[4], { title: "Lawn care for the season", details: "Wants a price for weekly mowing with a spring cleanup.", services: ["Lawn mowing", "Spring or fall cleanup"], source: "referral", propertyId: "", assignedEmail: "", assessmentAt: "" });

  // 1. Sent four days ago, waiting on the client: packages plus add-ons.
  const sent = await createQuote(db, SAMPLE, { customerId: ids[4], requestId: lawnReq, title: "Lawn care for the season" });
  await saveQuote(db, SAMPLE, sent, {
    ...quoteBase, title: "Lawn care for the season", message: "Thanks for having us out. Pick the package that fits and tick any extras.",
    lines: [
      line(c, "Spring cleanup"),
      line(c, "Weekly lawn mowing", { kind: "package", packageKey: "good", name: "Biweekly mowing, 12 visits", qtyHundredths: 1200 }),
      line(c, "Weekly lawn mowing", { kind: "package", packageKey: "better", name: "Weekly mowing, 24 visits", qtyHundredths: 2400 }),
      line(c, "Weekly lawn mowing", { kind: "package", packageKey: "best", name: "Weekly mowing, 24 visits, with edging", qtyHundredths: 2400, unitPriceCents: 6500 }),
      line(c, "Core aeration", { kind: "optional" }),
      line(c, "Overseeding", { kind: "optional" }),
    ],
  });
  await db.crmQuote.update({ where: { id: sent }, data: { status: "sent", sentAt: daysAgo(4) } });
  await db.crmRequest.update({ where: { id: lawnReq }, data: { status: "quoted" } });

  // 2. A draft still being written.
  const draft = await createQuote(db, SAMPLE, { customerId: ids[1], title: "Fall gutter cleaning and house wash" });
  await saveQuote(db, SAMPLE, draft, { ...quoteBase, title: "Fall gutter cleaning and house wash", discountKind: "percent", discountValue: 1000, lines: [line(c, "Gutter cleaning"), line(c, "House wash")] });

  // 3. The client asked for changes.
  const changes = await createQuote(db, SAMPLE, { customerId: ids[10], title: "Holiday lights" });
  await saveQuote(db, SAMPLE, changes, { ...quoteBase, title: "Holiday lights", lines: [line(c, "Holiday light installation"), line(c, "Gutter cleaning", { kind: "optional", selected: true })] });
  await db.crmQuote.update({ where: { id: changes }, data: { status: "changes_requested", sentAt: daysAgo(6), viewedAt: daysAgo(5), changesRequestedAt: daysAgo(1), changeRequest: "Can you leave off the gutter cleaning, and do the lights the first week of December?" } });

  // 4. Approved by phone and ready to become a job, with a deposit.
  const approved = await createQuote(db, SAMPLE, { customerId: ids[5], title: "Seasonal snow contract" });
  await saveQuote(db, SAMPLE, approved, { ...quoteBase, title: "Seasonal snow contract", depositKind: "percent", depositValue: 2500, internalNotes: "Lot must be clear by 7 a.m.", lines: [line(c, "Seasonal snow clearing", { qtyHundredths: 200 }), line(c, "Walkway shovelling")] });
  await db.crmQuote.update({ where: { id: approved }, data: { status: "approved", sentAt: daysAgo(9), viewedAt: daysAgo(8), approvedAt: daysAgo(2), approvedName: "Front desk", approvedVia: "staff (Sample data), on the client's word" } });
  console.log(`Added ${CATALOG.length} price list items, 3 requests and 4 quotes.`);
}

/* ---------- Phase 3: crews, jobs, visits and a day sent to the crew app (all invented) ---------- */

const work = (name: string, over: Partial<WorkLineInput> = {}): WorkLineInput[] => {
  const item = CATALOG.find((x) => x[0] === name)!;
  return [{ name, description: item[5], qtyHundredths: 100, unitPriceCents: item[2], unitCostCents: item[3], taxable: true, ...over }];
};

async function addPhase3(ids: Record<number, string>) {
  // A sign-in PIN is only set when you pass one in, so a known PIN can never end up on a real site.
  const pin = /^\d{4,6}$/.test(process.env.SEED_CREW_PIN ?? "") ? await hashPassword(process.env.SEED_CREW_PIN as string) : null;
  const north = await db.crew.create({ data: { name: `${CREW_PREFIX} North`, truck: "Truck 1 (sample)", members: { create: [{ name: "Sam Sample", rank: "CREW_LEAD", pinHash: pin }, { name: "Alex Example" }] } } });
  const south = await db.crew.create({ data: { name: `${CREW_PREFIX} South`, truck: "Truck 2 (sample)", members: { create: [{ name: "Jo Placeholder", rank: "CREW_LEAD" }, { name: "Ray Demo" }] } } });
  const today = torontoDay();
  const propOf = async (n: number) => (await db.property.findFirst({ where: { customerId: ids[n] }, orderBy: { createdAt: "asc" }, select: { id: true } }))?.id ?? "";

  const job = async (n: number, input: Record<string, unknown>, lines: WorkLineInput[]) => {
    const id = await createJob(db, SAMPLE, { customerId: ids[n] });
    await saveJob(db, SAMPLE, id, jobInputSchema.parse({ propertyId: await propOf(n), ...input }), lines);
    return id;
  };
  const mow = { division: "lawn", kind: "recurring", windowStart: "08:00", windowEnd: "12:00", durationMin: 30, checklist: ["Gate closed behind you", "Blow off driveway and walks", "Clippings off the beds"], instructions: "Mow, trim, blow." };

  await job(1, { ...mow, title: "Weekly lawn mowing", repeat: "weekly", startDate: today, endDate: addDays(today, 140), crewId: north.id }, work("Weekly lawn mowing"));
  await job(4, { ...mow, title: "Weekly lawn mowing", repeat: "weekly", startDate: today, endDate: addDays(today, 140), crewId: north.id, windowStart: "09:00", windowEnd: "13:00" }, work("Weekly lawn mowing"));
  await job(10, { ...mow, title: "Biweekly lawn mowing", repeat: "biweekly", startDate: today, crewId: north.id }, work("Weekly lawn mowing", { name: "Biweekly lawn mowing", unitPriceCents: 6500 }));
  await job(3, { title: "Exterior window cleaning", division: "exterior", startDate: today, crewId: north.id, windowStart: "13:00", windowEnd: "16:00", durationMin: 90, checklist: ["Screens back on", "Walk the glass with the client"] }, work("Exterior window cleaning"));
  await job(2, { ...mow, title: "Biweekly lawn mowing", repeat: "biweekly", startDate: addDays(today, 1), crewId: south.id }, work("Weekly lawn mowing", { name: "Biweekly lawn mowing", unitPriceCents: 6500 }));
  await job(5, { title: "Lot and walkway check", division: "snow", kind: "recurring", repeat: "weekly", startDate: today, crewId: south.id, windowStart: "06:00", windowEnd: "07:00", durationMin: 45, billing: "fixed", instructions: "Lot clear by 7 a.m. Salt the front walk.", checklist: ["Front walk salted", "Accessible stall clear"] }, work("Seasonal snow clearing"));
  // Waiting in Unscheduled: no day, no crew.
  await job(8, { title: "Interlock repair, front walk", division: "interlock", durationMin: 240 }, [{ name: "Lift and relay sunken pavers", description: "About 6 square metres at the front walk.", qtyHundredths: 100, unitPriceCents: 145000, unitCostCents: 62000, taxable: true }]);
  // Has a day but no crew and no map pin.
  await job(6, { title: "Gutter cleaning", division: "exterior", startDate: addDays(today, 1), durationMin: 60 }, work("Gutter cleaning"));

  // One finished job with time on site, so job costing has something to show.
  const lights = await job(10, { title: "Holiday light installation", division: "lights", startDate: addDays(today, -1), crewId: north.id, durationMin: 180 }, work("Holiday light installation"));
  const done = await db.crmVisit.findFirstOrThrow({ where: { jobId: lights } });
  const at = (h: number, m = 0) => new Date(new Date(`${addDays(today, -1)}T12:00:00Z`).getTime() + ((h - 7) * 60 + m) * 60_000);
  await addTimeEntry(db, SAMPLE, done.id, { startedAt: at(9), endedAt: at(11, 45), people: 2, note: "Sample entry" });
  await setVisitStatus(db, SAMPLE, done.id, "complete", "", at(11, 45));

  // Today's North route is on the crew app; South has not been sent yet.
  const sent = await pushDay(db, SAMPLE, today, north.id);
  console.log(`Added 2 sample crews, 9 jobs and their visits. ${sent.stops} of today's visits are on ${north.name}'s game plan${pin ? "" : " (no crew PIN set: pass SEED_CREW_PIN=1234 to sign in at /crew)"}.`);
}

/* ---------- Phase 4: inbox conversations, a confirmed visit and a reschedule request (all invented) ---------- */

/** The seed never sends anything, whatever keys are set: these stand in for the text and email providers. */
const NO_SEND: Senders = {
  email: async () => ({ ok: true, id: "sample-not-sent" }),
  sms: async () => ({ ok: true, id: "sample-not-sent" }),
};

async function addPhase4(ids: Record<number, string>) {
  const today = torontoDay();
  /** Record a reminder as already delivered in test mode for the client's next visit after today, as the morning run would. */
  const remind = async (n: number) => {
    const v = await db.crmVisit.findFirst({
      where: { customerId: ids[n], status: "scheduled", date: { gt: today } },
      orderBy: { date: "asc" },
      select: {
        id: true, date: true, windowStart: true, windowEnd: true, status: true, title: true, linkVersion: true, customerId: true,
        customer: { select: { firstName: true, email: true, phone: true, smsConsent: true, contactPref: true, emailMarketingOk: true } },
        property: { select: { streetAddress: true, street2: true, city: true } },
        crew: { select: { name: true } },
        job: { select: { number: true, division: true } },
      },
    });
    if (!v) return;
    const t = await templateFor(db, "visit_reminder_first", "sms", v.job.division);
    if (!t) return;
    await db.crmOutbox.create({
      data: {
        channel: "sms", toAddress: phone(n), kind: "visit_reminder_first", entityType: "CrmVisit", entityId: v.id, customerId: v.customerId,
        body: fillTemplate(t.body, visitFields(v)), dedupeKey: `sample:reminder:${v.id}`, status: "test", mode: "test", detail: "Sample data: not delivered to anyone.",
        sentAt: new Date(Date.now() - 3 * 3_600_000), createdByName: "Sample data",
      },
    });
  };
  const text = (n: number | null, body: string, key: string) => handleInboundSms(db, { from: n ? phone(n) : UNKNOWN_TEXTER, body, sid: `sample-${key}` }, { senders: NO_SEND });

  await remind(1);
  await text(1, "C", "avery-confirm");
  await remind(4);
  await text(4, "R", "devon-reschedule");
  const chat = await text(10, "Hi, could the crew also trim the cedar hedge at the side on the next visit? Happy to pay extra.", "indigo-hedge");
  if (chat.threadId) {
    await sendReply(db, SAMPLE, { threadId: chat.threadId, channel: "note", body: "Hedge trim is about 45 minutes. Quote it as an add-on before the next visit." }, { senders: NO_SEND });
    await db.crmThread.update({ where: { id: chat.threadId }, data: { unread: true } });
  }
  await text(null, "Hello, do you do snow removal in Petawawa? Looking for a price for a double driveway.", "unknown-snow");

  for (const [i, r] of [
    ["Running late", "Hi {{name}}, the crew is running about 30 minutes behind today. Thanks for your patience."],
    ["Rain delay", "Hi {{name}}, the weather has pushed us back a day. We will be there tomorrow instead. Reply here if that does not work."],
    ["Quote on the way", "Hi {{name}}, thanks for reaching out. We will have a quote over to you within one business day."],
  ].entries()) {
    await db.crmSavedReply.create({ data: { title: `${r[0]}${SAVED_MARK}`, body: r[1], sortOrder: i } });
  }
  console.log("Added 4 inbox conversations (one confirmed visit, one reschedule request, one unread question, one unknown number) and 3 saved replies.");
}

/* ---------- Phase 5: invoices, payments, a deposit and a payment schedule (all invented) ---------- */

async function addPhase5(ids: Record<number, string>) {
  const today = torontoDay();
  const propOf = async (n: number) => (await db.property.findFirst({ where: { customerId: ids[n] }, orderBy: { createdAt: "asc" }, select: { id: true } }))?.id ?? "";
  /** A one-off job finished on a past day, ready to bill. */
  const finished = async (n: number, title: string, division: string, daysAgo: number, lines: WorkLineInput[]) => {
    const id = await createJob(db, SAMPLE, { customerId: ids[n] });
    await saveJob(db, SAMPLE, id, jobInputSchema.parse({ propertyId: await propOf(n), title, division, startDate: addDays(today, -daysAgo), durationMin: 60 }), lines);
    const v = await db.crmVisit.findFirstOrThrow({ where: { jobId: id } });
    await setVisitStatus(db, SAMPLE, v.id, "complete", "", new Date(`${addDays(today, -daysAgo)}T18:00:00Z`));
    return id;
  };
  const pay = (n: number, invoiceId: string, amountCents: number, method: string, daysAgo: number, reference = "") =>
    logManualPayment(db, SAMPLE, { customerId: ids[n], invoiceId }, { amountCents, method, reference, receivedOn: addDays(today, -daysAgo) }, { senders: NO_SEND });
  /** Make an invoice look as if it went out some days ago. Seed only: the app never backdates. */
  const backdate = (id: string, issuedDaysAgo: number, dueDaysFromToday: number) =>
    db.crmInvoice.update({ where: { id }, data: { issueDate: addDays(today, -issuedDaysAgo), dueDate: addDays(today, dueDaysFromToday), sentAt: new Date(Date.now() - issuedDaysAgo * 86_400_000) } });

  // 1. Paid in full: Devon's aeration, paid by cash.
  const aeration = await invoiceFromJob(db, SAMPLE, await finished(4, "Core aeration", "lawn", 20, work("Core aeration")));
  await markInvoiceSent(db, SAMPLE, aeration);
  await backdate(aeration, 19, -5);
  await pay(4, aeration, 13560, "cash", 12);

  // 2. Part paid: Indigo's holiday lights (finished yesterday in the Phase 3 sample), $300 e-transfer so far.
  const lightsJob = await db.crmJob.findFirstOrThrow({ where: { customerId: ids[10], division: "lights" }, select: { id: true } });
  const lights = await invoiceFromJob(db, SAMPLE, lightsJob.id);
  await markInvoiceSent(db, SAMPLE, lights);
  await pay(10, lights, 30000, "etransfer", 0, "Sample e-transfer");

  // 3. Past due: the dental office's snow contract, split into four payments. The first is out and late.
  const snow = await db.crmJob.findFirstOrThrow({ where: { customerId: ids[5], division: "snow" }, select: { id: true } });
  const dates = monthlyDates(addDays(today, -12), 4);
  await saveInstallments(db, SAMPLE, snow.id, dates.map((d, i) => ({ label: `Snow season: payment ${i + 1} of 4`, dueDate: d, amountCents: 21250, taxable: true })));
  const first = await db.crmInstallment.findFirstOrThrow({ where: { jobId: snow.id }, orderBy: { dueDate: "asc" } });
  const late = await invoiceInstallment(db, SAMPLE, first.id, today);
  await markInvoiceSent(db, SAMPLE, late);
  await backdate(late, 26, -12);

  // 4. A deposit, paid by cheque: Gray's interlock repair. The money now sits as client credit.
  const interlock = await db.crmJob.findFirstOrThrow({ where: { customerId: ids[8], division: "interlock" }, select: { id: true } });
  const deposit = await depositInvoice(db, SAMPLE, interlock.id, 40000);
  await markInvoiceSent(db, SAMPLE, deposit);
  await pay(8, deposit, 40000, "cheque", 2, "Cheque 1042 (sample)");

  // 5. A draft waiting to be checked and sent: Casey's gutter cleaning.
  await invoiceFromJob(db, SAMPLE, await finished(3, "Gutter cleaning", "exterior", 3, work("Gutter cleaning")));

  // 6. Finished and not invoiced yet, so "Ready to invoice" has something in it: Blake's spring cleanup.
  await finished(2, "Spring cleanup", "lawn", 2, work("Spring cleanup"));

  console.log("Added 5 sample invoices (paid, part paid, past due, a paid deposit, a draft), 3 payments, a 4-part payment schedule and 1 finished job waiting to be invoiced.");
}

/* ---------- Phase 6: a year of history so the reports have shape (all invented) ---------- */

async function addPhase6(ids: Record<number, string>) {
  const today = torontoDay();
  const [y, m] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
  // Busy spring and fall, quiet winter, by calendar month. Made-up round numbers.
  const SHAPE = [0.4, 0.3, 0.5, 1.3, 1.6, 1.4, 1.2, 1.2, 1.3, 1.5, 0.9, 0.6];
  let invoices = 0;
  for (const s of CLIENTS.filter((c) => c.jobber)) {
    const client = { id: `${J}c${s.n}` };
    // Months 2 to 11 back: the two most recent months already have a sample invoice each.
    for (let back = 2; back <= 11; back++) {
      const [yy, mm] = shiftMonth(y, m, -back);
      const subtotal = Math.round((s.company ? 900 : 180 + s.n * 40) * SHAPE[mm - 1]);
      const issued = `${yy}-${String(mm).padStart(2, "0")}-15`;
      await db.jobberRecord.create({
        data: {
          kind: "invoice", jobberId: `${J}h${s.n}-${back}`, clientJobberId: client.id,
          data: { id: `${J}h${s.n}-${back}`, invoiceNumber: String(100 + s.n * 20 + (12 - back)), subject: "Monthly services", invoiceStatus: "paid", issuedDate: issued, dueDate: issued, client, amounts: { subtotal, total: Math.round(subtotal * 113) / 100, invoiceBalance: 0 } },
        },
      });
      invoices++;
    }
    // Two older quotes each, one won and one lost, so the win rate has something to work with.
    const [wy, wm] = shiftMonth(y, m, -3);
    const [ly, lm] = shiftMonth(y, m, -5);
    const at = (yy: number, mm: number) => `${yy}-${String(mm).padStart(2, "0")}-10T14:00:00Z`;
    await db.jobberRecord.create({ data: { kind: "quote", jobberId: `${J}qw${s.n}`, clientJobberId: client.id, data: { id: `${J}qw${s.n}`, quoteNumber: String(120 + s.n), title: "Fall cleanup", quoteStatus: "approved", createdAt: at(wy, wm), sentAt: at(wy, wm), client, amounts: { subtotal: 280, total: 316.4 } } } });
    await db.jobberRecord.create({ data: { kind: "quote", jobberId: `${J}ql${s.n}`, clientJobberId: client.id, data: { id: `${J}ql${s.n}`, quoteNumber: String(140 + s.n), title: "House wash", quoteStatus: "archived", createdAt: at(ly, lm), sentAt: at(ly, lm), client, amounts: { subtotal: 390, total: 440.7 } } } });
  }

  // Crew time on two finished jobs, so revenue per crew hour has more than one line.
  let timed = 0;
  for (const [n, title, people, minutes] of [[4, "Core aeration", 1, 50], [2, "Spring cleanup", 2, 150]] as const) {
    const v = await db.crmVisit.findFirst({ where: { customerId: ids[n], title, status: "completed" }, select: { id: true, date: true } });
    if (!v?.date) continue;
    const start = new Date(`${v.date}T14:00:00Z`);
    await db.crmTimeEntry.create({ data: { visitId: v.id, startedAt: start, endedAt: new Date(start.getTime() + minutes * 60_000), people, source: "office", byName: "Sample data", note: "Sample entry" } });
    timed++;
  }
  console.log(`Added a year of sample history for the reports: ${invoices} older invoices and 6 older quotes in the Jobber copy, and crew time on ${timed} finished visits.`);
}

async function add() {
  await remove();
  const ids: Record<number, string> = {};
  for (const s of CLIENTS) {
    const jobberClientId = s.jobber ? `${J}c${s.n}` : null;
    const c = await db.customer.create({
      data: {
        kind: s.company ? "commercial" : "residential",
        firstName: s.first,
        lastName: s.last ?? null,
        companyName: s.company ?? null,
        email: email(s),
        phone: phone(s.n),
        status: s.status ?? "active",
        archivedAt: s.status === "archived" ? new Date() : null,
        tags: [...(s.tags ?? []), TAG],
        leadSource: s.source ?? null,
        smsConsent: s.consent ?? "unknown",
        smsConsentAt: s.consent && s.consent !== "unknown" ? new Date() : null,
        smsConsentSource: s.consent === "granted" ? "Sample data" : s.consent === "revoked" ? "Sample data: replied STOP" : null,
        jobberClientId,
        properties: {
          create: s.props.map((p, i) => ({
            streetAddress: p.street,
            city: p.city,
            postalCode: p.postal,
            label: p.label ?? null,
            lat: p.lat ?? null,
            lng: p.lng ?? null,
            geocodeSource: p.lat ? "manual" : null,
            gateCode: p.gate ?? null,
            petNotes: p.pets ?? null,
            accessNotes: p.access ?? null,
            jobberPropertyId: jobberClientId ? `${J}p${s.n}-${i}` : null,
          })),
        },
      },
    });
    ids[s.n] = c.id;
    await syncPrimaryMethods(db, c.id);
    if (s.note) await db.crmNote.create({ data: { customerId: c.id, body: s.note, pinned: true, authorName: "Sample data" } });
    await db.activityLog.create({ data: { entityType: "Customer", entityId: c.id, action: "created", summary: `Created sample client ${s.company ?? `${s.first} ${s.last}`}`, actorName: "Sample data", actorKind: "system" } });

    if (jobberClientId) {
      const client = { id: jobberClientId };
      const soon = new Date(Date.now() + 3 * 86_400_000).toISOString();
      const rows = [
        { kind: "quote", id: `q${s.n}`, data: { id: `${J}q${s.n}`, quoteNumber: String(100 + s.n), title: "Spring cleanup and first mow", quoteStatus: "awaiting_response", createdAt: "2026-04-02T14:00:00Z", client, amounts: { subtotal: 300, total: 339 } } },
        { kind: "job", id: `j${s.n}`, data: { id: `${J}j${s.n}`, jobNumber: 200 + s.n, title: s.company ? "Seasonal snow contract" : "Weekly mowing", jobStatus: "active", startAt: "2026-05-04T12:00:00Z", total: s.company ? 2260 : 62.15, client } },
        { kind: "visit", id: `v${s.n}a`, data: { id: `${J}v${s.n}a`, title: s.company ? "Snow clearing" : "Weekly mow", visitStatus: "upcoming", startAt: soon, client } },
        { kind: "visit", id: `v${s.n}b`, data: { id: `${J}v${s.n}b`, title: s.company ? "Snow clearing" : "Weekly mow", visitStatus: "completed", isComplete: true, startAt: "2026-11-20T14:00:00Z", client } },
        { kind: "invoice", id: `i${s.n}a`, data: { id: `${J}i${s.n}a`, invoiceNumber: String(300 + s.n), subject: "October services", invoiceStatus: "paid", issuedDate: "2026-11-01", client, amounts: { total: 248.6, invoiceBalance: 0 } } },
        { kind: "invoice", id: `i${s.n}b`, data: { id: `${J}i${s.n}b`, invoiceNumber: String(400 + s.n), subject: "November services", invoiceStatus: "past_due", issuedDate: "2026-12-01", client, amounts: { total: 124.3, invoiceBalance: 124.3 } } },
      ];
      for (const r of rows) {
        await db.jobberRecord.create({ data: { kind: r.kind, jobberId: `${J}${r.id}`, clientJobberId: jobberClientId, data: r.data } });
      }
    }
  }
  await addPhase2(ids);
  await addPhase3(ids);
  await addPhase4(ids);
  await addPhase5(ids);
  await addPhase6(ids);
  console.log(`Added ${CLIENTS.length} sample clients (tag "${TAG}"). Remove them with: npm run db:seed:crm -- --remove`);
}

(process.argv.includes("--remove") ? remove() : add())
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
