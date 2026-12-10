import type { PrismaClient } from "@prisma/client";
import { describeChanges, logCrm, type Actor } from "./activity";
import { clientName } from "./client-shared";
import { createClient, saveProperty, setSmsConsent } from "./clients";
import { applyNumberOptOut, clientPhones, optedOutNumbers } from "./opt-out";
import { torontoLocalToDate } from "./format";
import { normalizeEmail, normalizePhone } from "./phone";
import { REQUEST_STATUS_LABEL, type PublicRequestInput, type RequestInput, type RequestStatus } from "./quote-shared";

/** Request writes. Every function logs who did what. Server-only. */

type Db = PrismaClient;
const nn = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);
const ref = (id: string) => ({ entityType: "CrmRequest", entityId: id });

/** Staff sign-ins that a request can be assigned to. */
export async function staffList(db: Db): Promise<{ email: string; name: string }[]> {
  const rows = await db.adminCredential.findMany({ select: { email: true, name: true }, orderBy: { email: "asc" } });
  return rows.map((r) => ({ email: r.email, name: r.name?.trim() || r.email }));
}

async function assignee(db: Db, email: string) {
  if (!email) return { assignedEmail: null, assignedName: null };
  const all = await staffList(db);
  const hit = all.find((s) => s.email.toLowerCase() === email.toLowerCase());
  if (!hit) throw new Error("That person does not have a sign-in");
  return { assignedEmail: hit.email, assignedName: hit.name };
}

async function ownProperty(db: Db, customerId: string, propertyId: string): Promise<string | null> {
  if (!propertyId) return null;
  const p = await db.property.findFirst({ where: { id: propertyId, customerId }, select: { id: true } });
  if (!p) throw new Error("That property does not belong to this client");
  return p.id;
}

export async function createRequest(db: Db, actor: Actor, customerId: string, input: RequestInput): Promise<string> {
  const client = await db.customer.findUnique({ where: { id: customerId } });
  if (!client) throw new Error("Client not found");
  const assessmentAt = input.assessmentAt ? torontoLocalToDate(input.assessmentAt) : null;
  if (input.assessmentAt && !assessmentAt) throw new Error("That assessment time does not look right");
  const row = await db.crmRequest.create({
    data: {
      customerId,
      propertyId: await ownProperty(db, customerId, input.propertyId),
      title: input.title,
      details: nn(input.details),
      services: input.services.filter(Boolean),
      source: input.source || "manual",
      status: assessmentAt ? "assessment_scheduled" : "new",
      assessmentAt,
      createdByName: actor.name,
      ...(await assignee(db, input.assignedEmail)),
    },
  });
  await logCrm(db, actor, ref(row.id), "created", `Request #${row.number} created for ${clientName(client)}: ${row.title}`);
  return row.id;
}

const LABELS = { title: "Title", details: "Details", services: "Services", source: "Source", assignedName: "Assigned to", assessmentAt: "Assessment", propertyId: "Property" };

export async function updateRequest(db: Db, actor: Actor, id: string, input: RequestInput): Promise<void> {
  const before = await db.crmRequest.findUnique({ where: { id } });
  if (!before) throw new Error("Request not found");
  const assessmentAt = input.assessmentAt ? torontoLocalToDate(input.assessmentAt) : null;
  if (input.assessmentAt && !assessmentAt) throw new Error("That assessment time does not look right");
  const data: Record<string, unknown> = {
    title: input.title,
    details: nn(input.details),
    services: input.services.filter(Boolean),
    source: input.source || before.source,
    propertyId: await ownProperty(db, before.customerId, input.propertyId),
    assessmentAt,
    ...(await assignee(db, input.assignedEmail)),
  };
  // Booking or clearing an assessment moves a request between New and Assessment booked, and nowhere else.
  if (assessmentAt && before.status === "new") data.status = "assessment_scheduled";
  if (!assessmentAt && before.status === "assessment_scheduled") data.status = "new";
  const changes = describeChanges(before as unknown as Record<string, unknown>, data, LABELS);
  if (data.status && data.status !== before.status) changes.push(`Status: ${REQUEST_STATUS_LABEL[before.status as RequestStatus] ?? before.status} to ${REQUEST_STATUS_LABEL[data.status as RequestStatus]}`);
  if (!changes.length) return;
  await db.crmRequest.update({ where: { id }, data });
  await logCrm(db, actor, ref(id), "updated", `Request #${before.number}: ${changes.join("; ")}`);
}

export async function setRequestStatus(db: Db, actor: Actor, id: string, status: RequestStatus): Promise<void> {
  const before = await db.crmRequest.findUnique({ where: { id } });
  if (!before) throw new Error("Request not found");
  if (before.status === status) return;
  await db.crmRequest.update({ where: { id }, data: { status } });
  await logCrm(db, actor, ref(id), "status", `Request #${before.number}: ${REQUEST_STATUS_LABEL[before.status as RequestStatus] ?? before.status} to ${REQUEST_STATUS_LABEL[status]}`);
}

export const WEBSITE_ACTOR: Actor = { name: "Website form", kind: "client" };

export type PersonInput = { firstName: string; lastName: string; phone: string; email: string; streetAddress: string; city: string; postalCode: string };

/**
 * Find the client this person already is (by email, then phone), or create
 * them as a lead. Never changes an existing client's name or contact details.
 * An address that client does not have yet is added as a property.
 */
export async function findOrCreatePerson(
  db: Db,
  actor: Actor,
  input: PersonInput,
  leadSource: string
): Promise<{ customerId: string; propertyId: string | null; isNewClient: boolean }> {
  const email = normalizeEmail(input.email);
  const phone = normalizePhone(input.phone);
  let customerId: string | null = null;
  for (const m of [email ? { kind: "email", normalized: email } : null, phone ? { kind: "phone", normalized: phone } : null]) {
    if (!m || customerId) continue;
    const hit = await db.crmContactMethod.findFirst({ where: m, orderBy: { createdAt: "asc" }, select: { customerId: true } });
    if (hit) customerId = hit.customerId;
  }
  const isNewClient = !customerId;
  if (!customerId) {
    customerId = await createClient(db, actor, {
      kind: "residential",
      firstName: input.firstName,
      lastName: input.lastName,
      companyName: "",
      email: input.email,
      phone: input.phone,
      status: "lead",
      tags: "",
      leadSource,
      contactPref: "",
      emailMarketingOk: true,
      billingStreet: "",
      billingStreet2: "",
      billingCity: "",
      billingRegion: "",
      billingPostalCode: "",
      notes: "",
    });
  }
  let propertyId: string | null = null;
  if (input.streetAddress && input.city) {
    const same = await db.property.findFirst({
      where: { customerId, archivedAt: null, streetAddress: { equals: input.streetAddress, mode: "insensitive" }, city: { equals: input.city, mode: "insensitive" } },
      select: { id: true },
    });
    propertyId =
      same?.id ??
      (await saveProperty(
        db,
        actor,
        customerId,
        null,
        { label: "", streetAddress: input.streetAddress, street2: "", city: input.city, region: "ON", postalCode: input.postalCode, gateCode: "", petNotes: "", accessNotes: "", notes: "", lat: null, lng: null },
        { lockJobber: false }
      ));
  }
  return { customerId, propertyId, isNewClient };
}

/**
 * A request from the public website form. Never overrides a "no" to texts.
 *
 * The form matches an existing client by email alone, so whoever fills it in
 * may not be that client. Its "texts OK" box therefore only records a "yes"
 * when no number on the client's file, and not the number typed on the form,
 * ever replied STOP; and it never clears a STOP (only staff can, see
 * setSmsConsent). A STOP found on the client's file turns their texts off.
 */
export async function intakePublicRequest(
  db: Db,
  input: PublicRequestInput
): Promise<{ requestId: string; number: number; customerId: string; isNewClient: boolean }> {
  const { customerId, propertyId, isNewClient } = await findOrCreatePerson(db, WEBSITE_ACTOR, input, "Website");
  // A STOP kept against a number on their file that the client record does not show yet.
  await applyNumberOptOut(db, customerId, [], WEBSITE_ACTOR);
  const client = await db.customer.findUniqueOrThrow({ where: { id: customerId } });
  if (input.smsOk && normalizePhone(input.phone) && client.smsConsent === "unknown") {
    const stopped = await optedOutNumbers(db, [...(await clientPhones(db, customerId, "all")), input.phone]);
    if (!stopped.length) await setSmsConsent(db, WEBSITE_ACTOR, customerId, "granted", "Ticked the box on the website request form");
  }

  const services = input.services.filter(Boolean);
  const row = await db.crmRequest.create({
    data: {
      customerId,
      propertyId,
      title: services.length ? services.slice(0, 3).join(", ") : "Website request",
      details: nn(input.details),
      services,
      source: "website",
      createdByName: WEBSITE_ACTOR.name,
    },
  });
  await logCrm(db, WEBSITE_ACTOR, ref(row.id), "created", `Request #${row.number} came in from the website for ${clientName(client)}`);
  return { requestId: row.id, number: row.number, customerId, isNewClient };
}
