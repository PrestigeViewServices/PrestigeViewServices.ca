/**
 * Sample CRM data for local testing. EVERYTHING HERE IS MADE UP: names are
 * invented, phone numbers use the reserved 555-01xx range and emails use
 * example.com. No real customer appears in this file, and none ever should
 * (this repository is public).
 *
 *   npm run db:seed:crm              add the sample clients
 *   npm run db:seed:crm -- --remove  take them out again
 *
 * Safety: it refuses to touch a database that is not on this computer unless
 * ALLOW_CRM_SEED=yes is set, so sample people cannot land in the live site
 * by accident. Every sample client carries the tag "sample".
 */
import { PrismaClient } from "@prisma/client";
import { syncPrimaryMethods } from "../lib/crm/clients";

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

async function remove() {
  const gone = await db.customer.deleteMany({ where: { tags: { has: TAG } } });
  await db.jobberRecord.deleteMany({ where: { jobberId: { startsWith: J } } });
  console.log(`Removed ${gone.count} sample clients.`);
}

async function add() {
  await remove();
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
  console.log(`Added ${CLIENTS.length} sample clients (tag "${TAG}"). Remove them with: npm run db:seed:crm -- --remove`);
}

(process.argv.includes("--remove") ? remove() : add())
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
