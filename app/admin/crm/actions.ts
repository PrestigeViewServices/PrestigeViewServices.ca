"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ZodError } from "zod";
import { getDb } from "@/lib/db";
import { deletePhotoByPublicId } from "@/lib/cloudinary";
import { requireCrm } from "@/lib/crm/access";
import { logCrm } from "@/lib/crm/activity";
import {
  SMS_CONSENTS,
  clientInputSchema,
  contactInputSchema,
  parseClientFilters,
  clientFiltersToQuery,
  propertyInputSchema,
  type SmsConsent,
} from "@/lib/crm/client-shared";
import {
  addContactMethod,
  addNote,
  createClient,
  deleteContact,
  deleteNote,
  removeContactMethod,
  saveContact,
  saveProperty,
  setClientArchived,
  setNotePinned,
  setPropertyArchived,
  setSmsConsent,
  updateClient,
} from "@/lib/crm/clients";
import { CRM_MODULES, LIVE_MODULES, MODULE_LABEL, moduleSource, setModuleSource, type CrmModule } from "@/lib/crm/settings";

/**
 * CRM server actions. Every one RETURNS its outcome (never throws to the
 * page), checks the caller's role first, and writes an activity-log line
 * through lib/crm/clients.ts.
 */

export type FormState = {
  ok: boolean;
  message: string;
  fieldErrors?: Record<string, string>;
} | null;

function db() {
  const d = getDb();
  if (!d) throw new Error("The database is not configured");
  return d;
}

const s = (fd: FormData, key: string) => String(fd.get(key) ?? "");
const on = (fd: FormData, key: string) => fd.get(key) === "on" || fd.get(key) === "true";
const numOrNull = (fd: FormData, key: string) => {
  const raw = s(fd, key).trim();
  if (!raw) return null;
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? n : null;
};

function fail(err: unknown): FormState {
  return { ok: false, message: err instanceof Error ? err.message : "Something went wrong. Try again." };
}

function invalid(err: ZodError): FormState {
  const fieldErrors: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = String(issue.path[0] ?? "form");
    fieldErrors[key] ??= issue.message;
  }
  return { ok: false, message: Object.values(fieldErrors)[0] ?? "Check the form and try again.", fieldErrors };
}

function touch(clientId?: string) {
  revalidatePath("/admin/crm");
  revalidatePath("/admin/crm/clients");
  if (clientId) revalidatePath(`/admin/crm/clients/${clientId}`);
}

function readProperty(fd: FormData) {
  return propertyInputSchema.safeParse({
    label: s(fd, "label"),
    streetAddress: s(fd, "streetAddress"),
    street2: s(fd, "street2"),
    city: s(fd, "city"),
    region: s(fd, "region") || "ON",
    postalCode: s(fd, "postalCode"),
    gateCode: s(fd, "gateCode"),
    petNotes: s(fd, "petNotes"),
    accessNotes: s(fd, "accessNotes"),
    notes: s(fd, "propertyNotes"),
    lat: numOrNull(fd, "lat"),
    lng: numOrNull(fd, "lng"),
  });
}

// ---- Clients -----------------------------------------------------------------

export async function saveClientAction(_prev: FormState, fd: FormData): Promise<FormState> {
  let newId: string | null = null;
  try {
    const actor = await requireCrm();
    const id = s(fd, "id");
    const parsed = clientInputSchema.safeParse({
      kind: s(fd, "kind") || "residential",
      firstName: s(fd, "firstName"),
      lastName: s(fd, "lastName"),
      companyName: s(fd, "companyName"),
      email: s(fd, "email"),
      phone: s(fd, "phone"),
      status: s(fd, "status") || "active",
      tags: s(fd, "tags"),
      leadSource: s(fd, "leadSource"),
      contactPref: s(fd, "contactPref"),
      emailMarketingOk: on(fd, "emailMarketingOk"),
      billingStreet: s(fd, "billingStreet"),
      billingStreet2: s(fd, "billingStreet2"),
      billingCity: s(fd, "billingCity"),
      billingRegion: s(fd, "billingRegion"),
      billingPostalCode: s(fd, "billingPostalCode"),
      notes: s(fd, "notes"),
    });
    if (!parsed.success) return invalid(parsed.error);

    if (id) {
      const lockJobber = (await moduleSource(db(), "clients")) === "jobber";
      await updateClient(db(), actor, id, parsed.data, { lockJobber });
      touch(id);
      return { ok: true, message: "Saved." };
    }

    let property = null;
    if (s(fd, "streetAddress").trim()) {
      const p = readProperty(fd);
      if (!p.success) return invalid(p.error);
      property = p.data;
    }
    newId = await createClient(db(), actor, parsed.data, property);
    touch();
  } catch (err) {
    return fail(err);
  }
  redirect(`/admin/crm/clients/${newId}`);
}

export async function archiveClientAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm("owner");
    const id = s(fd, "id");
    const archived = s(fd, "archived") === "true";
    await setClientArchived(db(), actor, id, archived);
    touch(id);
    return { ok: true, message: archived ? "Client archived." : "Client restored." };
  } catch (err) {
    return fail(err);
  }
}

export async function consentAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const id = s(fd, "id");
    const consent = s(fd, "consent") as SmsConsent;
    if (!SMS_CONSENTS.includes(consent)) return { ok: false, message: "Pick a consent status." };
    const source = s(fd, "source").trim();
    if (consent === "granted" && source.length < 3) {
      return { ok: false, message: "Say how they agreed (for example: verbal, at the door)." };
    }
    await setSmsConsent(db(), actor, id, consent, source);
    touch(id);
    return { ok: true, message: "Text consent saved." };
  } catch (err) {
    return fail(err);
  }
}

// ---- Properties ---------------------------------------------------------------

export async function savePropertyAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const customerId = s(fd, "customerId");
    const parsed = readProperty(fd);
    if (!parsed.success) return invalid(parsed.error);
    const lockJobber = (await moduleSource(db(), "clients")) === "jobber";
    await saveProperty(db(), actor, customerId, s(fd, "propertyId") || null, parsed.data, { lockJobber });
    touch(customerId);
    return { ok: true, message: "Property saved." };
  } catch (err) {
    return fail(err);
  }
}

export async function archivePropertyAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const customerId = s(fd, "customerId");
    await setPropertyArchived(db(), actor, customerId, s(fd, "propertyId"), s(fd, "archived") === "true");
    touch(customerId);
    return { ok: true, message: "Done." };
  } catch (err) {
    return fail(err);
  }
}

// ---- Contacts and extra phones / emails ---------------------------------------

export async function saveContactAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const customerId = s(fd, "customerId");
    const parsed = contactInputSchema.safeParse({
      firstName: s(fd, "firstName"),
      lastName: s(fd, "lastName"),
      role: s(fd, "role"),
      isBilling: on(fd, "isBilling"),
      phone: s(fd, "phone"),
      email: s(fd, "email"),
    });
    if (!parsed.success) return invalid(parsed.error);
    await saveContact(db(), actor, customerId, s(fd, "contactId") || null, parsed.data);
    touch(customerId);
    return { ok: true, message: "Contact saved." };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteContactAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const customerId = s(fd, "customerId");
    await deleteContact(db(), actor, customerId, s(fd, "contactId"));
    touch(customerId);
    return { ok: true, message: "Contact removed." };
  } catch (err) {
    return fail(err);
  }
}

export async function addMethodAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const customerId = s(fd, "customerId");
    const kind = s(fd, "kind") === "email" ? "email" : "phone";
    await addContactMethod(db(), actor, customerId, { kind, value: s(fd, "value"), label: s(fd, "label") });
    touch(customerId);
    return { ok: true, message: "Added." };
  } catch (err) {
    return fail(err);
  }
}

export async function removeMethodAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const customerId = s(fd, "customerId");
    await removeContactMethod(db(), actor, customerId, s(fd, "methodId"));
    touch(customerId);
    return { ok: true, message: "Removed." };
  } catch (err) {
    return fail(err);
  }
}

// ---- Notes and files ----------------------------------------------------------

export async function addNoteAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const customerId = s(fd, "customerId");
    await addNote(db(), actor, customerId, {
      body: s(fd, "body"),
      propertyId: s(fd, "propertyId") || null,
      pinned: on(fd, "pinned"),
    });
    touch(customerId);
    return { ok: true, message: "Note added." };
  } catch (err) {
    return fail(err);
  }
}

export async function pinNoteAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const customerId = s(fd, "customerId");
    await setNotePinned(db(), actor, customerId, s(fd, "noteId"), s(fd, "pinned") === "true");
    touch(customerId);
    return { ok: true, message: "Done." };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteNoteAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const customerId = s(fd, "customerId");
    await deleteNote(db(), actor, customerId, s(fd, "noteId"));
    touch(customerId);
    return { ok: true, message: "Note deleted." };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteAttachmentAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const customerId = s(fd, "customerId");
    const file = await db().crmAttachment.findFirst({ where: { id: s(fd, "attachmentId"), customerId } });
    if (!file) return { ok: true, message: "Already gone." };
    await db().crmAttachment.delete({ where: { id: file.id } });
    if (file.publicId && (file.contentType ?? "").startsWith("image/")) await deletePhotoByPublicId(file.publicId);
    await logCrm(db(), actor, { entityType: "Customer", entityId: customerId }, "file_deleted", `Deleted file ${file.fileName}`);
    touch(customerId);
    return { ok: true, message: "File deleted." };
  } catch (err) {
    return fail(err);
  }
}

// ---- Saved views --------------------------------------------------------------

export async function saveViewAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const name = s(fd, "name").trim().slice(0, 40);
    if (!name) return { ok: false, message: "Give the view a name." };
    // Re-parse so only real filters are stored, never arbitrary query text.
    const query = clientFiltersToQuery(parseClientFilters(new URLSearchParams(s(fd, "query"))), { page: 1 });
    if (!query) return { ok: false, message: "Set a search or filter first, then save it." };
    const count = await db().crmSavedView.count({ where: { scope: "clients" } });
    if (count >= 30) return { ok: false, message: "30 saved views is the limit. Delete one first." };
    await db().crmSavedView.create({ data: { scope: "clients", name, query, createdBy: actor.name } });
    revalidatePath("/admin/crm/clients");
    return { ok: true, message: `Saved "${name}".` };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteViewAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    await requireCrm();
    await db().crmSavedView.deleteMany({ where: { id: s(fd, "viewId"), scope: "clients" } });
    revalidatePath("/admin/crm/clients");
    return { ok: true, message: "View deleted." };
  } catch (err) {
    return fail(err);
  }
}

// ---- Settings (owner) ----------------------------------------------------------

export async function setModuleSourceAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm("owner");
    const m = s(fd, "module") as CrmModule;
    const source = s(fd, "source") === "crm" ? "crm" : "jobber";
    if (!CRM_MODULES.includes(m)) return { ok: false, message: "Unknown module." };
    if (source === "crm" && !LIVE_MODULES.includes(m)) {
      return { ok: false, message: `${MODULE_LABEL[m]} is not built yet, so it stays on Jobber.` };
    }
    if (source === "crm" && s(fd, "confirm").trim().toUpperCase() !== "SWITCH") {
      return { ok: false, message: "Type SWITCH to confirm." };
    }
    await setModuleSource(db(), m, source, actor.name);
    await logCrm(db(), actor, { entityType: "CrmSetting", entityId: `module.${m}` }, "module_source", `${MODULE_LABEL[m]} now run on ${source === "crm" ? "the CRM" : "Jobber"}`);
    revalidatePath("/admin/crm", "layout");
    // The public lead form follows the Requests switch, so every public page is rebuilt.
    if (m === "requests") revalidatePath("/", "layout");
    return { ok: true, message: `${MODULE_LABEL[m]} now run on ${source === "crm" ? "the CRM" : "Jobber"}.` };
  } catch (err) {
    return fail(err);
  }
}
