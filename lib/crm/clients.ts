import type { PrismaClient } from "@prisma/client";
import { describeChanges, logCrm, type Actor } from "./activity";
import {
  SMS_CONSENT_LABEL,
  clientName,
  parseTags,
  type ClientInput,
  type ContactInput,
  type PropertyInput,
  type SmsConsent,
} from "./client-shared";
import { geocodeLocal } from "./geocode";
import { applyNumberOptOut, clearClientNumbers } from "./opt-out";
import { formatPhone, formatPostalCode, normalizeEmail, normalizePhone, phoneDigits } from "./phone";

/**
 * Client and property writes. Every function here logs what changed and who
 * changed it. Server-only (touches the database).
 *
 * `lockJobber`: true while the clients module is still on Jobber AND the
 * record came from Jobber. Then the fields Jobber owns (name, company, type,
 * primary email and phone, billing address; a property's address) are left
 * exactly as imported, and only CRM-only fields are saved.
 */

type Db = PrismaClient;
const nn = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);

const CLIENT_LABELS = {
  kind: "Type",
  firstName: "First name",
  lastName: "Last name",
  companyName: "Company",
  email: "Email",
  phone: "Phone",
  status: "Status",
  tags: "Tags",
  leadSource: "Lead source",
  contactPref: "Preferred contact",
  emailMarketingOk: "Marketing emails",
  billingStreet: "Billing street",
  billingStreet2: "Billing line 2",
  billingCity: "Billing town",
  billingRegion: "Billing province",
  billingPostalCode: "Billing postal code",
  notes: "Notes",
} as const;

const PROPERTY_LABELS = {
  label: "Label",
  streetAddress: "Street",
  street2: "Line 2",
  city: "Town",
  region: "Province",
  postalCode: "Postal code",
  gateCode: "Gate code",
  petNotes: "Pets",
  accessNotes: "Access notes",
  notes: "Notes",
} as const;

function clientData(input: ClientInput) {
  return {
    kind: input.kind,
    firstName: input.firstName || input.companyName,
    lastName: nn(input.lastName),
    companyName: nn(input.companyName),
    email: nn(input.email),
    phone: input.phone ? formatPhone(input.phone) : null,
    status: input.status,
    tags: parseTags(input.tags),
    leadSource: nn(input.leadSource),
    contactPref: nn(input.contactPref),
    emailMarketingOk: input.emailMarketingOk,
    billingStreet: nn(input.billingStreet),
    billingStreet2: nn(input.billingStreet2),
    billingCity: nn(input.billingCity),
    billingRegion: nn(input.billingRegion),
    billingPostalCode: input.billingPostalCode ? formatPostalCode(input.billingPostalCode) : null,
    notes: nn(input.notes),
  };
}

/** Fields the Jobber import owns while the clients module is on Jobber. */
const JOBBER_CLIENT_FIELDS = [
  "kind",
  "firstName",
  "lastName",
  "companyName",
  "email",
  "phone",
  "billingStreet",
  "billingStreet2",
  "billingCity",
  "billingRegion",
  "billingPostalCode",
] as const;

/**
 * Keeps the primary phone and email rows in CrmContactMethod in step with
 * Customer.phone / Customer.email, so search and inbound matching only ever
 * look in one place.
 */
export async function syncPrimaryMethods(db: Db, customerId: string): Promise<void> {
  const c = await db.customer.findUnique({
    where: { id: customerId },
    select: { email: true, phone: true },
  });
  if (!c) return;
  const wanted = [
    { kind: "email", value: c.email, normalized: normalizeEmail(c.email) },
    {
      kind: "phone",
      value: c.phone,
      normalized: normalizePhone(c.phone) ?? (phoneDigits(c.phone) || null),
    },
  ];
  for (const w of wanted) {
    const existing = await db.crmContactMethod.findMany({
      where: { customerId, contactId: null, kind: w.kind, isPrimary: true },
      orderBy: { createdAt: "asc" },
    });
    if (!w.value || !w.normalized) {
      if (existing.length) {
        await db.crmContactMethod.deleteMany({ where: { id: { in: existing.map((e) => e.id) } } });
      }
      continue;
    }
    // A non-primary row with the same value becomes the primary instead of duplicating.
    const twin = await db.crmContactMethod.findFirst({
      where: { customerId, contactId: null, kind: w.kind, normalized: w.normalized, isPrimary: false },
    });
    const [keep, ...extra] = existing;
    if (extra.length) {
      await db.crmContactMethod.deleteMany({ where: { id: { in: extra.map((e) => e.id) } } });
    }
    if (keep) {
      await db.crmContactMethod.update({
        where: { id: keep.id },
        data: { value: w.value, normalized: w.normalized },
      });
      if (twin) await db.crmContactMethod.delete({ where: { id: twin.id } });
    } else if (twin) {
      await db.crmContactMethod.update({ where: { id: twin.id }, data: { isPrimary: true, value: w.value } });
    } else {
      await db.crmContactMethod.create({
        data: { customerId, kind: w.kind, value: w.value, normalized: w.normalized, isPrimary: true },
      });
    }
  }
}

/** Existing clients sharing this email or phone, for the duplicate warning. */
export async function findDuplicateClients(
  db: Db,
  input: { email?: string | null; phone?: string | null },
  exceptId?: string
) {
  const email = normalizeEmail(input.email);
  const phone = normalizePhone(input.phone);
  const or = [
    ...(email ? [{ kind: "email", normalized: email }] : []),
    ...(phone ? [{ kind: "phone", normalized: phone }] : []),
  ];
  if (!or.length) return [];
  const hits = await db.crmContactMethod.findMany({
    where: { OR: or, ...(exceptId ? { customerId: { not: exceptId } } : {}) },
    select: {
      customer: {
        select: { id: true, kind: true, firstName: true, lastName: true, companyName: true },
      },
    },
    take: 5,
  });
  const seen = new Map<string, { id: string; name: string }>();
  for (const h of hits) seen.set(h.customer.id, { id: h.customer.id, name: clientName(h.customer) });
  return [...seen.values()];
}

async function withPin(db: Db, input: PropertyInput) {
  if (input.lat != null && input.lng != null) {
    return { lat: input.lat, lng: input.lng, geocodeSource: "manual" as const };
  }
  const hit = await geocodeLocal(db, input);
  return hit ? { ...hit, geocodeSource: "local" as const } : { lat: null, lng: null, geocodeSource: null };
}

function propertyData(input: PropertyInput) {
  return {
    label: nn(input.label),
    streetAddress: input.streetAddress,
    street2: nn(input.street2),
    city: input.city,
    region: input.region || "ON",
    postalCode: input.postalCode ? formatPostalCode(input.postalCode) : null,
    gateCode: nn(input.gateCode),
    petNotes: nn(input.petNotes),
    accessNotes: nn(input.accessNotes),
    notes: nn(input.notes),
  };
}

export async function createClient(
  db: Db,
  actor: Actor,
  input: ClientInput,
  property?: PropertyInput | null
): Promise<string> {
  const data = clientData(input);
  const created = await db.customer.create({ data });
  await syncPrimaryMethods(db, created.id);
  await logCrm(db, actor, { entityType: "Customer", entityId: created.id }, "created", `Created client ${clientName(created)}`);
  // Their number replied STOP before they were a client: no texts.
  await applyNumberOptOut(db, created.id);
  if (property) await saveProperty(db, actor, created.id, null, property, { lockJobber: false });
  return created.id;
}

export async function updateClient(
  db: Db,
  actor: Actor,
  id: string,
  input: ClientInput,
  opts: { lockJobber: boolean }
): Promise<void> {
  const before = await db.customer.findUnique({ where: { id } });
  if (!before) throw new Error("Client not found");
  const data: Record<string, unknown> = clientData(input);
  if (opts.lockJobber && before.jobberClientId) {
    for (const f of JOBBER_CLIENT_FIELDS) delete data[f];
  }
  // Archiving has its own action; the form only moves between lead and active.
  if (before.status === "archived") delete data.status;
  const changes = describeChanges(before as unknown as Record<string, unknown>, data, CLIENT_LABELS);
  if (!changes.length) return;
  await db.customer.update({ where: { id }, data });
  await syncPrimaryMethods(db, id);
  await logCrm(db, actor, { entityType: "Customer", entityId: id }, "updated", changes.join("; "));
  await applyNumberOptOut(db, id);
}

export async function setClientArchived(db: Db, actor: Actor, id: string, archived: boolean) {
  const before = await db.customer.findUnique({ where: { id }, select: { status: true } });
  if (!before) throw new Error("Client not found");
  if ((before.status === "archived") === archived) return;
  await db.customer.update({
    where: { id },
    data: archived ? { status: "archived", archivedAt: new Date() } : { status: "active", archivedAt: null },
  });
  await logCrm(
    db,
    actor,
    { entityType: "Customer", entityId: id },
    archived ? "archived" : "restored",
    archived ? "Archived the client" : "Restored the client from the archive"
  );
}

/** Why staff cannot move a client from "do not text" back to "not asked". */
export const CONSENT_UNDO_REFUSED =
  "This client is opted out of texts. That only changes if they reply START by text, or if you pick \"Yes, they agreed\" and say how they agreed.";
export const CONSENT_NOTE_NEEDED = "Say how they agreed (for example: verbal, at the door).";

/**
 * Records a texting consent decision. `source` says how it was captured
 * ("verbal, at the door", "quote form", "STOP reply") and is kept as evidence.
 *
 * A client marked "revoked" (they replied STOP, or staff chose do-not-text)
 * can NOT be moved back to "unknown": service texts go to "unknown", so that
 * would quietly undo a STOP. They leave "revoked" only by replying START, or
 * by staff choosing "granted" with a note on how the client agreed. A
 * "granted" recorded by STAFF with that note also clears a STOP kept against
 * the client's own numbers (never a contact's: see clearClientNumbers). A
 * "granted" from the website form, an import or anything else clears nothing.
 */
export async function setSmsConsent(
  db: Db,
  actor: Actor,
  id: string,
  consent: SmsConsent,
  source: string
) {
  const before = await db.customer.findUnique({
    where: { id },
    select: { smsConsent: true, smsConsentSource: true },
  });
  if (!before) throw new Error("Client not found");
  const src = source.trim().slice(0, 160) || null;
  if (before.smsConsent === "revoked" && consent === "unknown") throw new Error(CONSENT_UNDO_REFUSED);
  if (consent === "granted" && (src ?? "").length < 3) throw new Error(CONSENT_NOTE_NEEDED);
  if (before.smsConsent === consent && (!src || src === before.smsConsentSource)) return;
  await db.customer.update({
    where: { id },
    data: { smsConsent: consent, smsConsentAt: consent === "unknown" ? null : new Date(), smsConsentSource: src },
  });
  // Only a "yes" recorded by staff clears a STOP kept against a number. A "yes" from anything the
  // public can submit (the website form matches a client by email alone) never does.
  const cleared = consent === "granted" && isStaff(actor) ? await clearClientNumbers(db, id, `Client agreed to texts: ${src}`) : [];
  await logCrm(
    db,
    actor,
    { entityType: "Customer", entityId: id },
    "sms_consent",
    before.smsConsent === consent
      ? `Text consent note updated (${src})`
      : `Text consent: ${SMS_CONSENT_LABEL[before.smsConsent as SmsConsent] ?? before.smsConsent} to ${SMS_CONSENT_LABEL[consent]}${src ? ` (${src})` : ""}${cleared.length ? `. STOP cleared for ${cleared.join(", ")}` : ""}`
  );
}

/** Office staff (owner or office), as opposed to the website form, a client link, the crew app or an import. */
function isStaff(actor: Actor): boolean {
  return actor.kind === "owner" || actor.kind === "office";
}

export async function saveProperty(
  db: Db,
  actor: Actor,
  customerId: string,
  propertyId: string | null,
  input: PropertyInput,
  opts: { lockJobber: boolean }
): Promise<string> {
  const data = propertyData(input);
  if (!propertyId) {
    const pin = await withPin(db, input);
    const created = await db.property.create({ data: { customerId, ...data, ...pin } });
    await logCrm(
      db,
      actor,
      { entityType: "Property", entityId: created.id },
      "created",
      `Added property ${created.streetAddress}, ${created.city}${pin.lat == null ? " (no map pin found)" : ""}`
    );
    return created.id;
  }
  const before = await db.property.findFirst({ where: { id: propertyId, customerId } });
  if (!before) throw new Error("Property not found");
  const next: Record<string, unknown> = { ...data };
  const locked = opts.lockJobber && !!before.jobberPropertyId;
  if (locked) {
    for (const f of ["streetAddress", "street2", "city", "region", "postalCode"]) delete next[f];
  }
  const addressChanged =
    !locked && (before.streetAddress !== data.streetAddress || before.city !== data.city);
  const pinSubmitted = input.lat != null && input.lng != null;
  const pinEdited = pinSubmitted && (before.lat !== input.lat || before.lng !== input.lng);
  if (pinEdited) {
    Object.assign(next, { lat: input.lat, lng: input.lng, geocodeSource: "manual" });
  } else if (!pinSubmitted || before.lat == null || (addressChanged && before.geocodeSource !== "manual")) {
    // Pin cleared, never found, or the address moved: match it again from the address.
    Object.assign(
      next,
      await withPin(db, {
        ...input,
        lat: null,
        lng: null,
        streetAddress: locked ? before.streetAddress : input.streetAddress,
        city: locked ? before.city : input.city,
      })
    );
  }
  const changes = describeChanges(before as unknown as Record<string, unknown>, next, PROPERTY_LABELS, ["gateCode"]);
  const pinMoved = "lat" in next && (next.lat !== before.lat || next.lng !== before.lng);
  if (!changes.length && !pinMoved) return propertyId;
  await db.property.update({ where: { id: propertyId }, data: next });
  if (pinMoved) changes.push(next.lat == null ? "Map pin removed" : "Map pin updated");
  await logCrm(db, actor, { entityType: "Property", entityId: propertyId }, "updated", changes.join("; "));
  return propertyId;
}

export async function setPropertyArchived(
  db: Db,
  actor: Actor,
  customerId: string,
  propertyId: string,
  archived: boolean
) {
  const p = await db.property.findFirst({ where: { id: propertyId, customerId } });
  if (!p) throw new Error("Property not found");
  await db.property.update({ where: { id: propertyId }, data: { archivedAt: archived ? new Date() : null } });
  await logCrm(
    db,
    actor,
    { entityType: "Property", entityId: propertyId },
    archived ? "archived" : "restored",
    `${archived ? "Archived" : "Restored"} property ${p.streetAddress}`
  );
}

async function writeContactMethods(db: Db, customerId: string, contactId: string, input: ContactInput) {
  await db.crmContactMethod.deleteMany({ where: { contactId } });
  const rows = [];
  const email = normalizeEmail(input.email);
  if (email) rows.push({ customerId, contactId, kind: "email", value: email, normalized: email });
  if (input.phone) {
    rows.push({
      customerId,
      contactId,
      kind: "phone",
      value: formatPhone(input.phone),
      normalized: normalizePhone(input.phone) ?? phoneDigits(input.phone),
    });
  }
  if (rows.length) await db.crmContactMethod.createMany({ data: rows });
}

export async function saveContact(
  db: Db,
  actor: Actor,
  customerId: string,
  contactId: string | null,
  input: ContactInput
): Promise<void> {
  const data = {
    firstName: input.firstName,
    lastName: nn(input.lastName),
    role: nn(input.role),
    isBilling: input.isBilling,
  };
  const who = [input.firstName, input.lastName].filter(Boolean).join(" ");
  if (!contactId) {
    const c = await db.crmContact.create({ data: { customerId, ...data } });
    await writeContactMethods(db, customerId, c.id, input);
    await logCrm(db, actor, { entityType: "Customer", entityId: customerId }, "contact_added", `Added contact ${who}${data.role ? ` (${data.role})` : ""}`);
    await applyNumberOptOut(db, customerId);
    return;
  }
  const existing = await db.crmContact.findFirst({ where: { id: contactId, customerId } });
  if (!existing) throw new Error("Contact not found");
  await db.crmContact.update({ where: { id: contactId }, data });
  await writeContactMethods(db, customerId, contactId, input);
  await logCrm(db, actor, { entityType: "Customer", entityId: customerId }, "contact_updated", `Updated contact ${who}`);
  await applyNumberOptOut(db, customerId);
}

export async function deleteContact(db: Db, actor: Actor, customerId: string, contactId: string) {
  const existing = await db.crmContact.findFirst({ where: { id: contactId, customerId } });
  if (!existing) return;
  await db.crmContact.delete({ where: { id: contactId } });
  await logCrm(
    db,
    actor,
    { entityType: "Customer", entityId: customerId },
    "contact_removed",
    `Removed contact ${[existing.firstName, existing.lastName].filter(Boolean).join(" ")}`
  );
}

/** An extra phone or email on the client itself (not tied to another person). */
export async function addContactMethod(
  db: Db,
  actor: Actor,
  customerId: string,
  input: { kind: "phone" | "email"; value: string; label: string }
): Promise<void> {
  const normalized =
    input.kind === "email" ? normalizeEmail(input.value) : normalizePhone(input.value);
  if (!normalized) {
    throw new Error(input.kind === "email" ? "That email address does not look right" : "Phone numbers need 10 digits");
  }
  const clash = await db.crmContactMethod.findFirst({
    where: { customerId, kind: input.kind, normalized },
  });
  if (clash) throw new Error("That is already on this client");
  const value = input.kind === "email" ? normalized : formatPhone(input.value);
  await db.crmContactMethod.create({
    data: { customerId, kind: input.kind, value, normalized, label: nn(input.label) },
  });
  await logCrm(db, actor, { entityType: "Customer", entityId: customerId }, "method_added", `Added ${input.kind} ${value}`);
  if (input.kind === "phone") await applyNumberOptOut(db, customerId);
}

export async function removeContactMethod(db: Db, actor: Actor, customerId: string, methodId: string) {
  const m = await db.crmContactMethod.findFirst({
    where: { id: methodId, customerId, isPrimary: false, contactId: null },
  });
  if (!m) return;
  await db.crmContactMethod.delete({ where: { id: methodId } });
  await logCrm(db, actor, { entityType: "Customer", entityId: customerId }, "method_removed", `Removed ${m.kind} ${m.value}`);
}

export async function setClientTags(db: Db, actor: Actor, customerId: string, tags: string[]) {
  const before = await db.customer.findUnique({ where: { id: customerId }, select: { tags: true } });
  if (!before) throw new Error("Client not found");
  const next = parseTags(tags);
  const changes = describeChanges({ tags: before.tags }, { tags: next }, { tags: "Tags" });
  if (!changes.length) return;
  await db.customer.update({ where: { id: customerId }, data: { tags: next } });
  await logCrm(db, actor, { entityType: "Customer", entityId: customerId }, "tags", changes[0]);
}

export async function addNote(
  db: Db,
  actor: Actor,
  customerId: string,
  input: { body: string; propertyId?: string | null; pinned?: boolean }
): Promise<string> {
  const body = input.body.trim().slice(0, 5000);
  if (!body) throw new Error("Write something first");
  const note = await db.crmNote.create({
    data: {
      customerId,
      propertyId: input.propertyId || null,
      body,
      pinned: !!input.pinned,
      authorName: actor.name,
    },
  });
  await logCrm(db, actor, { entityType: "Customer", entityId: customerId }, "note_added", `Added a note: ${body.slice(0, 80)}${body.length > 80 ? "..." : ""}`);
  return note.id;
}

export async function setNotePinned(db: Db, actor: Actor, customerId: string, noteId: string, pinned: boolean) {
  const n = await db.crmNote.findFirst({ where: { id: noteId, customerId } });
  if (!n) return;
  await db.crmNote.update({ where: { id: noteId }, data: { pinned } });
  await logCrm(db, actor, { entityType: "Customer", entityId: customerId }, pinned ? "note_pinned" : "note_unpinned", `${pinned ? "Pinned" : "Unpinned"} a note`);
}

export async function deleteNote(db: Db, actor: Actor, customerId: string, noteId: string) {
  const n = await db.crmNote.findFirst({ where: { id: noteId, customerId } });
  if (!n) return;
  await db.crmNote.delete({ where: { id: noteId } });
  await logCrm(db, actor, { entityType: "Customer", entityId: customerId }, "note_deleted", `Deleted a note written by ${n.authorName ?? "someone"}`);
}
