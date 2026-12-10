import type { PrismaClient } from "@prisma/client";
import { parseCsv, toCsv } from "@/lib/csv";
import { logCrm, type Actor } from "./activity";
import { clientName, parseTags, type ClientFilters, clientWhere, clientOrderBy } from "./client-shared";
import { syncPrimaryMethods } from "./clients";
import { geocodeLocal } from "./geocode";
import { applyNumberOptOut } from "./opt-out";
import { formatPhone, formatPostalCode, normalizeEmail, normalizePhone } from "./phone";

/**
 * Client CSV export and import.
 *
 * Export: one row per property (a client with no property still gets a row),
 * so the file opens cleanly in Excel and round-trips through the import.
 *
 * Import: accepts this app's own export, a Jobber "Clients" export, or any
 * sheet with recognisable column names. It never overwrites a value already
 * on file: for a client it recognises it only fills blanks, adds tags and
 * adds properties it has not seen.
 */

type Db = PrismaClient;

export const EXPORT_HEADERS = [
  "Client ID",
  "Type",
  "First name",
  "Last name",
  "Company",
  "Email",
  "Phone",
  "Status",
  "Tags",
  "Lead source",
  "Text consent",
  "Billing street",
  "Billing city",
  "Billing province",
  "Billing postal code",
  "Property label",
  "Street",
  "Street 2",
  "City",
  "Province",
  "Postal code",
  "Pets",
  "Access notes",
  "Jobber client ID",
  "Created",
];

export async function exportClientsCsv(db: Db, filters: ClientFilters): Promise<{ csv: string; clients: number }> {
  const clients = await db.customer.findMany({
    where: clientWhere(filters),
    orderBy: clientOrderBy(filters),
    take: 20_000,
    include: { properties: { where: { archivedAt: null }, orderBy: { createdAt: "asc" } } },
  });
  const rows: unknown[][] = [];
  for (const c of clients) {
    const base = [
      c.id,
      c.kind,
      c.firstName,
      c.lastName,
      c.companyName,
      c.email,
      c.phone,
      c.status,
      c.tags.join(", "),
      c.leadSource,
      c.smsConsent,
      c.billingStreet,
      c.billingCity,
      c.billingRegion,
      c.billingPostalCode,
    ];
    const tail = [c.jobberClientId, c.createdAt.toISOString().slice(0, 10)];
    if (!c.properties.length) rows.push([...base, "", "", "", "", "", "", "", "", ...tail]);
    for (const p of c.properties) {
      rows.push([...base, p.label, p.streetAddress, p.street2, p.city, p.region, p.postalCode, p.petNotes, p.accessNotes, ...tail]);
    }
  }
  return { csv: toCsv(EXPORT_HEADERS, rows), clients: clients.length };
}

// ---- Import: reading the sheet (PURE) -----------------------------------------

type Field =
  | "id" | "jobberId" | "kind" | "firstName" | "lastName" | "name" | "companyName" | "email" | "phone"
  | "status" | "tags" | "leadSource" | "billingStreet" | "billingStreet2" | "billingCity"
  | "billingRegion" | "billingPostalCode" | "label" | "street" | "street2" | "city" | "region"
  | "postalCode" | "petNotes" | "accessNotes" | "notes" | "archived" | "lead";

/** Column names (lowercased, letters and digits only) -> field. */
const ALIASES: Record<string, Field> = {
  clientid: "id",
  jobberclientid: "jobberId",
  jobberid: "jobberId",
  type: "kind",
  clienttype: "kind",
  firstname: "firstName",
  first: "firstName",
  lastname: "lastName",
  last: "lastName",
  surname: "lastName",
  name: "name",
  fullname: "name",
  displayname: "name",
  clientname: "name",
  company: "companyName",
  companyname: "companyName",
  business: "companyName",
  email: "email",
  emails: "email",
  emailaddress: "email",
  phone: "phone",
  phonenumber: "phone",
  mobile: "phone",
  cell: "phone",
  mainphones: "phone",
  mainphone: "phone",
  mobilephones: "phone",
  mobilephone: "phone",
  homephones: "phone",
  homephone: "phone",
  workphones: "phone",
  textmessageenabledphone: "phone",
  status: "status",
  tags: "tags",
  leadsource: "leadSource",
  source: "leadSource",
  billingstreet: "billingStreet",
  billingstreet1: "billingStreet",
  billingaddress: "billingStreet",
  billingstreet2: "billingStreet2",
  billingcity: "billingCity",
  billingprovince: "billingRegion",
  billingstate: "billingRegion",
  billingpostalcode: "billingPostalCode",
  billingzipcode: "billingPostalCode",
  billingzip: "billingPostalCode",
  propertylabel: "label",
  street: "street",
  street1: "street",
  address: "street",
  streetaddress: "street",
  servicestreet1: "street",
  servicestreet: "street",
  serviceaddress: "street",
  propertystreet1: "street",
  street2: "street2",
  servicestreet2: "street2",
  propertystreet2: "street2",
  unit: "street2",
  city: "city",
  town: "city",
  servicecity: "city",
  propertycity: "city",
  province: "region",
  state: "region",
  servicestate: "region",
  serviceprovince: "region",
  postalcode: "postalCode",
  postal: "postalCode",
  zip: "postalCode",
  zipcode: "postalCode",
  servicezipcode: "postalCode",
  servicepostalcode: "postalCode",
  pets: "petNotes",
  accessnotes: "accessNotes",
  notes: "notes",
  archived: "archived",
  lead: "lead",
};

const headerKey = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

export type ParsedProperty = {
  label: string;
  street: string;
  street2: string;
  city: string;
  region: string;
  postalCode: string;
  petNotes: string;
  accessNotes: string;
};

export type ParsedClient = {
  row: number;
  id: string;
  jobberId: string;
  kind: "residential" | "commercial";
  firstName: string;
  lastName: string;
  companyName: string;
  email: string;
  phone: string;
  status: "lead" | "active" | "archived";
  tags: string[];
  leadSource: string;
  billingStreet: string;
  billingStreet2: string;
  billingCity: string;
  billingRegion: string;
  billingPostalCode: string;
  notes: string;
  properties: ParsedProperty[];
};

export type ParsedSheet = {
  clients: ParsedClient[];
  rowCount: number;
  errors: { row: number; message: string }[];
  ignoredColumns: string[];
  recognisedColumns: string[];
};

const truthy = (v: string) => /^(y|yes|true|1|x)$/i.test(v.trim());
/** A cell may hold several values ("a@x.ca, b@x.ca"): the first one is used. */
const firstOf = (v: string) => v.split(/[,;\n]/)[0]?.trim() ?? "";

export function parseClientSheet(text: string): ParsedSheet {
  const rows = parseCsv(text.replace(/^﻿/, ""), 20_001);
  const out: ParsedSheet = { clients: [], rowCount: 0, errors: [], ignoredColumns: [], recognisedColumns: [] };
  if (rows.length < 2) {
    out.errors.push({ row: 1, message: "The file has no rows under the header line." });
    return out;
  }
  const header = rows[0];
  const cols: (Field | null)[] = header.map((h) => ALIASES[headerKey(h)] ?? null);
  header.forEach((h, i) => (cols[i] ? out.recognisedColumns : out.ignoredColumns).push(h));
  if (!cols.some((c) => c === "firstName" || c === "name" || c === "companyName")) {
    out.errors.push({ row: 1, message: "No name column found. The sheet needs First name, Name or Company." });
    return out;
  }

  const byKey = new Map<string, ParsedClient>();
  for (let r = 1; r < rows.length; r++) {
    out.rowCount++;
    const cell: Partial<Record<Field, string>> = {};
    rows[r].forEach((v, i) => {
      const f = cols[i];
      // First non-empty column wins when several map to the same field (Main phone before Work phone).
      if (f && v && !cell[f]) cell[f] = v;
    });
    const g = (f: Field) => (cell[f] ?? "").trim();

    let first = g("firstName");
    let last = g("lastName");
    const company = g("companyName");
    if (!first && !last && g("name") && g("name").toLowerCase() !== company.toLowerCase()) {
      const parts = g("name").split(/\s+/);
      first = parts[0];
      last = parts.slice(1).join(" ");
    }
    if (!first && !company) {
      if (rows[r].some((v) => v)) out.errors.push({ row: r + 1, message: "No name or company on this row, so it was skipped." });
      continue;
    }
    const emailRaw = firstOf(g("email"));
    const email = normalizeEmail(emailRaw) ?? "";
    if (emailRaw && !email) out.errors.push({ row: r + 1, message: `"${emailRaw}" is not an email address, so it was left blank.` });
    const phoneRaw = firstOf(g("phone"));
    const phone = phoneRaw ? formatPhone(phoneRaw) : "";

    const statusRaw = g("status").toLowerCase();
    const status = truthy(g("archived")) || statusRaw === "archived" ? "archived" : truthy(g("lead")) || statusRaw === "lead" ? "lead" : "active";
    const kindRaw = g("kind").toLowerCase();
    const kind = kindRaw.startsWith("comm") || kindRaw === "company" || (!first && !!company) ? "commercial" : "residential";

    const key =
      g("id") || g("jobberId") || email || `${first}|${last}|${company}|${normalizePhone(phone) ?? phone}`.toLowerCase();
    let client = byKey.get(key);
    if (!client) {
      client = {
        row: r + 1,
        id: g("id"),
        jobberId: g("jobberId"),
        kind,
        firstName: (first || company).slice(0, 60),
        lastName: last.slice(0, 60),
        companyName: company.slice(0, 120),
        email,
        phone,
        status,
        tags: parseTags(g("tags")),
        leadSource: g("leadSource").slice(0, 80),
        billingStreet: g("billingStreet").slice(0, 200),
        billingStreet2: g("billingStreet2").slice(0, 120),
        billingCity: g("billingCity").slice(0, 80),
        billingRegion: g("billingRegion").slice(0, 40),
        billingPostalCode: formatPostalCode(g("billingPostalCode")).slice(0, 20),
        notes: g("notes").slice(0, 4000),
        properties: [],
      };
      byKey.set(key, client);
      out.clients.push(client);
    }
    const street = g("street");
    if (street) {
      if (!g("city")) {
        out.errors.push({ row: r + 1, message: `"${street}" has no town, so the property was skipped.` });
      } else if (!client.properties.some((p) => p.street.toLowerCase() === street.toLowerCase())) {
        client.properties.push({
          label: g("label").slice(0, 60),
          street: street.slice(0, 200),
          street2: g("street2").slice(0, 120),
          city: g("city").slice(0, 80),
          region: g("region").slice(0, 40) || "ON",
          postalCode: formatPostalCode(g("postalCode")).slice(0, 20),
          petNotes: g("petNotes").slice(0, 500),
          accessNotes: g("accessNotes").slice(0, 1500),
        });
      }
    }
  }
  return out;
}

// ---- Import: writing --------------------------------------------------------

export type CsvImportResult = {
  dryRun: boolean;
  rowCount: number;
  clientsNew: number;
  clientsMatched: number;
  propertiesNew: number;
  errors: { row: number; message: string }[];
  ignoredColumns: string[];
  recognisedColumns: string[];
};

async function findExisting(db: Db, c: ParsedClient): Promise<string | null> {
  if (c.id) {
    const hit = await db.customer.findUnique({ where: { id: c.id }, select: { id: true } });
    if (hit) return hit.id;
  }
  if (c.jobberId) {
    const hit = await db.customer.findUnique({ where: { jobberClientId: c.jobberId }, select: { id: true } });
    if (hit) return hit.id;
  }
  if (c.email) {
    const hit = await db.crmContactMethod.findFirst({ where: { kind: "email", normalized: c.email }, select: { customerId: true } });
    if (hit) return hit.customerId;
    const direct = await db.customer.findFirst({ where: { email: { equals: c.email, mode: "insensitive" } }, select: { id: true } });
    if (direct) return direct.id;
  }
  const phone = normalizePhone(c.phone);
  if (phone) {
    // A shared household phone is not proof on its own: the surname has to agree too.
    const hits = await db.crmContactMethod.findMany({
      where: { kind: "phone", normalized: phone },
      select: { customer: { select: { id: true, lastName: true, companyName: true, firstName: true } } },
      take: 5,
    });
    const same = hits.find((h) => {
      const a = (h.customer.lastName || h.customer.companyName || h.customer.firstName || "").toLowerCase();
      const b = (c.lastName || c.companyName || c.firstName).toLowerCase();
      return a === b;
    });
    if (same) return same.customer.id;
  }
  return null;
}

/** Reads the sheet and, unless `dryRun`, writes it. A dry run reports the same numbers. */
export async function importClientsCsv(db: Db, actor: Actor, text: string, dryRun: boolean): Promise<CsvImportResult> {
  const sheet = parseClientSheet(text);
  const result: CsvImportResult = {
    dryRun,
    rowCount: sheet.rowCount,
    clientsNew: 0,
    clientsMatched: 0,
    propertiesNew: 0,
    errors: sheet.errors.slice(0, 50),
    ignoredColumns: sheet.ignoredColumns,
    recognisedColumns: sheet.recognisedColumns,
  };
  const run = dryRun ? null : await db.crmSyncRun.create({ data: { source: "csv", startedBy: actor.name } });

  for (const c of sheet.clients) {
    let customerId = await findExisting(db, c);
    if (customerId) result.clientsMatched++;
    else result.clientsNew++;

    if (!dryRun) {
      if (!customerId) {
        const created = await db.customer.create({
          data: {
            kind: c.kind,
            firstName: c.firstName,
            lastName: c.lastName || null,
            companyName: c.companyName || null,
            email: c.email || null,
            phone: c.phone || null,
            status: c.status,
            archivedAt: c.status === "archived" ? new Date() : null,
            tags: c.tags,
            leadSource: c.leadSource || null,
            billingStreet: c.billingStreet || null,
            billingStreet2: c.billingStreet2 || null,
            billingCity: c.billingCity || null,
            billingRegion: c.billingRegion || null,
            billingPostalCode: c.billingPostalCode || null,
            notes: c.notes || null,
          },
        });
        customerId = created.id;
        await logCrm(db, actor, { entityType: "Customer", entityId: customerId }, "imported", `Imported ${clientName(created)} from a CSV file`);
      } else {
        const existing = await db.customer.findUnique({ where: { id: customerId } });
        if (existing) {
          const tags = [...existing.tags];
          for (const t of c.tags) if (!tags.some((x) => x.toLowerCase() === t.toLowerCase())) tags.push(t);
          const fill = {
            lastName: existing.lastName || c.lastName || null,
            companyName: existing.companyName || c.companyName || null,
            email: existing.email || c.email || null,
            phone: existing.phone || c.phone || null,
            leadSource: existing.leadSource || c.leadSource || null,
            billingStreet: existing.billingStreet || c.billingStreet || null,
            billingCity: existing.billingCity || c.billingCity || null,
            billingRegion: existing.billingRegion || c.billingRegion || null,
            billingPostalCode: existing.billingPostalCode || c.billingPostalCode || null,
            tags,
          };
          const before = existing as unknown as Record<string, unknown>;
          const filled = Object.keys(fill).filter((k) => k !== "tags" && before[k] !== (fill as Record<string, unknown>)[k]);
          if (filled.length || tags.length !== existing.tags.length) {
            await db.customer.update({ where: { id: customerId }, data: fill });
            await logCrm(db, actor, { entityType: "Customer", entityId: customerId }, "updated", "CSV import filled in blank fields or added tags");
          }
        }
      }
      await syncPrimaryMethods(db, customerId);
      await applyNumberOptOut(db, customerId, [], actor);
    }

    for (const p of c.properties) {
      const dupe = customerId
        ? await db.property.findFirst({
            where: { customerId, streetAddress: { equals: p.street, mode: "insensitive" } },
            select: { id: true },
          })
        : null;
      if (dupe) continue;
      result.propertiesNew++;
      if (dryRun || !customerId) continue;
      const pin = await geocodeLocal(db, { streetAddress: p.street, city: p.city });
      const created = await db.property.create({
        data: {
          customerId,
          label: p.label || null,
          streetAddress: p.street,
          street2: p.street2 || null,
          city: p.city,
          region: p.region || "ON",
          postalCode: p.postalCode || null,
          petNotes: p.petNotes || null,
          accessNotes: p.accessNotes || null,
          ...(pin ? { ...pin, geocodeSource: "local" } : {}),
        },
      });
      await logCrm(db, actor, { entityType: "Property", entityId: created.id }, "imported", `Imported property ${p.street}, ${p.city} from a CSV file`);
    }
  }

  if (run) {
    await db.crmSyncRun.update({
      where: { id: run.id },
      data: {
        status: "done",
        finishedAt: new Date(),
        counts: { rows: result.rowCount, clientsNew: result.clientsNew, clientsMatched: result.clientsMatched, propertiesNew: result.propertiesNew },
        warnings: result.errors.map((e) => `Row ${e.row}: ${e.message}`),
      },
    });
  }
  return result;
}
