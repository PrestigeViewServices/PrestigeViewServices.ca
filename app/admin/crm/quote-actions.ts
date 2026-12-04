"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ZodError } from "zod";
import { getDb } from "@/lib/db";
import { requireCrm } from "@/lib/crm/access";
import { logCrm } from "@/lib/crm/activity";
import { copyJobberProducts, saveCatalogItem, setCatalogActive } from "@/lib/crm/catalog";
import { deliverDue, requeue, setMessagingMode } from "@/lib/crm/messaging";
import { parseMoney } from "@/lib/crm/quote-math";
import {
  REQUEST_STATUSES,
  catalogInputSchema,
  cleanFollowUps,
  parseFollowUpDays,
  quoteInputSchema,
  requestInputSchema,
  type RequestStatus,
} from "@/lib/crm/quote-shared";
import {
  approveByStaff,
  cancelQuoteLinks,
  convertQuote,
  createQuote,
  reviseQuote,
  saveQuote,
  sendQuote,
  setQuoteArchived,
} from "@/lib/crm/quotes";
import { createRequest, findOrCreatePerson, setRequestStatus, updateRequest } from "@/lib/crm/requests";
import { setSetting } from "@/lib/crm/settings";
import type { FormState } from "./actions";

/**
 * Server actions for requests, the catalog, quotes and the message outbox.
 * Same rules as actions.ts: check the role first, return the outcome instead
 * of throwing, and let the library functions write the activity log.
 */

function db() {
  const d = getDb();
  if (!d) throw new Error("The database is not configured");
  return d;
}
const s = (fd: FormData, key: string) => String(fd.get(key) ?? "");
const on = (fd: FormData, key: string) => fd.get(key) === "on" || fd.get(key) === "true";

function fail(err: unknown): FormState {
  return { ok: false, message: err instanceof Error ? err.message : "Something went wrong. Try again." };
}
function invalid(err: ZodError): FormState {
  const fieldErrors: Record<string, string> = {};
  for (const issue of err.issues) fieldErrors[String(issue.path[0] ?? "form")] ??= issue.message;
  return { ok: false, message: Object.values(fieldErrors)[0] ?? "Check the form and try again.", fieldErrors };
}
function touch(extra: string[] = []) {
  for (const p of ["/admin/crm", "/admin/crm/requests", "/admin/crm/quotes", ...extra]) revalidatePath(p);
}

// ---- Requests ----------------------------------------------------------------

function readRequest(fd: FormData) {
  return requestInputSchema.safeParse({
    title: s(fd, "title"),
    details: s(fd, "details"),
    services: fd.getAll("services").map(String),
    source: s(fd, "source") || "manual",
    propertyId: s(fd, "propertyId"),
    assignedEmail: s(fd, "assignedEmail"),
    assessmentAt: s(fd, "assessmentAt"),
  });
}

/** New request, for an existing client (customerId) or for someone typed in on the spot. */
export async function createRequestAction(_prev: FormState, fd: FormData): Promise<FormState> {
  let id: string | null = null;
  try {
    const actor = await requireCrm();
    const d = db();
    const parsed = readRequest(fd);
    if (!parsed.success) return invalid(parsed.error);
    let customerId = s(fd, "customerId");
    let input = parsed.data;
    if (!customerId) {
      const person = {
        firstName: s(fd, "firstName").trim(),
        lastName: s(fd, "lastName").trim(),
        phone: s(fd, "phone").trim(),
        email: s(fd, "email").trim().toLowerCase(),
        streetAddress: s(fd, "streetAddress").trim(),
        city: s(fd, "city").trim(),
        postalCode: s(fd, "postalCode").trim(),
      };
      if (!person.firstName) return { ok: false, message: "Enter the person's first name, or pick an existing client." };
      if (!person.phone && !person.email) return { ok: false, message: "Enter a phone number or an email for this person." };
      const found = await findOrCreatePerson(d, actor, person, "Request");
      customerId = found.customerId;
      if (found.propertyId) input = { ...input, propertyId: found.propertyId };
    }
    id = await createRequest(d, actor, customerId, input);
    touch([`/admin/crm/clients/${customerId}`]);
  } catch (err) {
    return fail(err);
  }
  redirect(`/admin/crm/requests/${id}`);
}

export async function updateRequestAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const parsed = readRequest(fd);
    if (!parsed.success) return invalid(parsed.error);
    const id = s(fd, "id");
    await updateRequest(db(), actor, id, parsed.data);
    touch([`/admin/crm/requests/${id}`]);
    return { ok: true, message: "Saved" };
  } catch (err) {
    return fail(err);
  }
}

export async function setRequestStatusAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const status = s(fd, "status") as RequestStatus;
    if (!REQUEST_STATUSES.includes(status)) return { ok: false, message: "Unknown status" };
    const id = s(fd, "id");
    await setRequestStatus(db(), actor, id, status);
    touch([`/admin/crm/requests/${id}`]);
    return { ok: true, message: "Updated" };
  } catch (err) {
    return fail(err);
  }
}

// ---- Catalog -----------------------------------------------------------------

export async function saveCatalogItemAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const price = parseMoney(s(fd, "unitPrice"));
    const cost = parseMoney(s(fd, "unitCost") || "0");
    if (price === null) return { ok: false, message: "Enter the price as a number, like 55 or 55.00", fieldErrors: { unitPrice: "Not a number" } };
    if (cost === null) return { ok: false, message: "Enter the cost as a number, or leave it empty", fieldErrors: { unitCost: "Not a number" } };
    const parsed = catalogInputSchema.safeParse({
      name: s(fd, "name"),
      description: s(fd, "description"),
      category: s(fd, "category") || "other",
      unitPriceCents: price,
      unitCostCents: cost,
      unit: s(fd, "unit"),
      taxable: on(fd, "taxable"),
    });
    if (!parsed.success) return invalid(parsed.error);
    await saveCatalogItem(db(), actor, s(fd, "id") || null, parsed.data);
    revalidatePath("/admin/crm/catalog");
    return { ok: true, message: "Saved" };
  } catch (err) {
    return fail(err);
  }
}

export async function setCatalogActiveAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    await setCatalogActive(db(), actor, s(fd, "id"), s(fd, "active") === "true");
    revalidatePath("/admin/crm/catalog");
    return { ok: true, message: "Updated" };
  } catch (err) {
    return fail(err);
  }
}

export async function copyJobberProductsAction(_prev: FormState, _fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm("owner");
    const r = await copyJobberProducts(db(), actor);
    revalidatePath("/admin/crm/catalog");
    if (!r.added && !r.alreadyHere && !r.skipped) return { ok: true, message: "Nothing to copy yet. Run the Jobber import in CRM settings first." };
    return { ok: true, message: `Added ${r.added}. Already here: ${r.alreadyHere}.${r.skipped ? ` Skipped ${r.skipped} with no name.` : ""}` };
  } catch (err) {
    return fail(err);
  }
}

// ---- Quotes ------------------------------------------------------------------

export async function createQuoteAction(_prev: FormState, fd: FormData): Promise<FormState> {
  let id: string | null = null;
  try {
    const actor = await requireCrm();
    id = await createQuote(db(), actor, {
      customerId: s(fd, "customerId"),
      requestId: s(fd, "requestId") || undefined,
      propertyId: s(fd, "propertyId") || undefined,
      title: s(fd, "title") || undefined,
    });
    touch();
  } catch (err) {
    return fail(err);
  }
  redirect(`/admin/crm/quotes/${id}`);
}

/** The builder sends the whole quote as one JSON field, with money already in cents. */
export async function saveQuoteAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    let raw: unknown;
    try {
      raw = JSON.parse(s(fd, "payload"));
    } catch {
      return { ok: false, message: "The quote could not be read. Reload the page and try again." };
    }
    const parsed = quoteInputSchema.safeParse(raw);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      const line = first?.path[0] === "lines" && typeof first.path[1] === "number" ? `Line ${first.path[1] + 1}: ` : "";
      return { ok: false, message: `${line}${first?.message ?? "Check the quote and try again."}` };
    }
    const id = s(fd, "id");
    await saveQuote(db(), actor, id, parsed.data);
    touch([`/admin/crm/quotes/${id}`]);
    return { ok: true, message: "Saved" };
  } catch (err) {
    return fail(err);
  }
}

export async function sendQuoteAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const d = db();
    const id = s(fd, "id");
    const out = await sendQuote(d, actor, id, { email: on(fd, "email"), sms: on(fd, "sms") });
    // Deliver straight away rather than waiting for the daily run. Test mode still applies.
    const delivered = out.queuedIds.length ? await deliverDue(d, { onlyIds: out.queuedIds }) : null;
    touch([`/admin/crm/quotes/${id}`, "/admin/crm/outbox"]);
    const parts: string[] = [];
    if (delivered?.sent) parts.push(`${delivered.sent} sent to the client`);
    if (delivered?.test) parts.push(`${delivered.test} held in test mode (the client did not receive it)`);
    if (delivered?.waiting) parts.push(`${delivered.waiting} text waiting until 8 a.m.`);
    if (delivered?.skipped) parts.push(`${delivered.skipped} skipped`);
    if (delivered?.failed) parts.push(`${delivered.failed} failed, see the outbox`);
    if (!out.queuedIds.length) parts.push("Marked as sent. No message was queued, so share the link yourself");
    return { ok: !delivered?.failed, message: [...parts, ...out.notes].join(". ") + "." };
  } catch (err) {
    return fail(err);
  }
}

export async function approveQuoteByStaffAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const id = s(fd, "id");
    const said = s(fd, "clientSaid").trim();
    if (said.length < 3) return { ok: false, message: "Write how the client approved it, e.g. \"Said yes by phone, Dec 4\"." };
    await approveByStaff(db(), actor, id, said);
    touch([`/admin/crm/quotes/${id}`]);
    return { ok: true, message: "Marked as approved" };
  } catch (err) {
    return fail(err);
  }
}

async function quoteStep(fd: FormData, run: (id: string, actor: Awaited<ReturnType<typeof requireCrm>>) => Promise<string>): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const id = s(fd, "id");
    const message = await run(id, actor);
    touch([`/admin/crm/quotes/${id}`]);
    return { ok: true, message };
  } catch (err) {
    return fail(err);
  }
}

export async function reviseQuoteAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return quoteStep(fd, async (id, actor) => (await reviseQuote(db(), actor, id), "Back to draft. The old link no longer works; send it again when it is ready."));
}
export async function archiveQuoteAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const archived = s(fd, "archived") !== "false";
  return quoteStep(fd, async (id, actor) => (await setQuoteArchived(db(), actor, id, archived), archived ? "Archived" : "Restored as a draft"));
}
export async function cancelQuoteLinksAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return quoteStep(fd, async (id, actor) => (await cancelQuoteLinks(db(), actor, id), "Every link sent for this quote has stopped working."));
}

export async function convertQuoteAction(_prev: FormState, fd: FormData): Promise<FormState> {
  let jobId: string | null = null;
  try {
    const actor = await requireCrm();
    jobId = await convertQuote(db(), actor, s(fd, "id"));
    touch([`/admin/crm/quotes/${s(fd, "id")}`]);
  } catch (err) {
    return fail(err);
  }
  redirect(`/admin/crm/jobs/${jobId}`);
}

// ---- Outbox and messaging settings (owner) -------------------------------------

export async function requeueMessageAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    await requireCrm("owner");
    const d = db();
    const id = s(fd, "id");
    if (!(await requeue(d, id))) return { ok: false, message: "Only a failed or skipped message can be tried again." };
    const r = await deliverDue(d, { onlyIds: [id] });
    revalidatePath("/admin/crm/outbox");
    return { ok: !r.failed, message: r.sent ? "Sent" : r.test ? "Held in test mode" : r.waiting ? "Waiting until 8 a.m." : r.skipped ? "Skipped again, see the reason" : "Failed again, see the reason" };
  } catch (err) {
    return fail(err);
  }
}

export async function setMessagingModeAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm("owner");
    const mode = s(fd, "mode") === "live" ? "live" : "test";
    if (mode === "live" && s(fd, "confirm").trim().toUpperCase() !== "GO LIVE") return { ok: false, message: "Type GO LIVE to confirm. After this, clients receive real texts and emails." };
    const d = db();
    await setMessagingMode(d, mode, actor.name);
    await logCrm(d, actor, { entityType: "CrmSetting", entityId: "messaging.mode" }, "updated", mode === "live" ? "Messaging switched to LIVE: clients now receive texts and emails" : "Messaging switched back to test mode");
    revalidatePath("/admin/crm/settings");
    return { ok: true, message: mode === "live" ? "Messaging is live." : "Back in test mode. Nothing goes to clients." };
  } catch (err) {
    return fail(err);
  }
}

export async function saveFollowUpsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm("owner");
    const days = parseFollowUpDays(s(fd, "days"));
    if (on(fd, "on") && !days.length) return { ok: false, message: "Enter the days to follow up on, like 3, 7, 14." };
    const next = cleanFollowUps({ on: on(fd, "on"), days, email: on(fd, "email"), sms: on(fd, "sms") });
    const d = db();
    await setSetting(d, "auto.quoteFollowUps", next, actor.name);
    await logCrm(d, actor, { entityType: "CrmSetting", entityId: "auto.quoteFollowUps" }, "updated", next.on ? `Quote follow-ups ON: day ${next.days.join(", ")} by ${[next.email && "email", next.sms && "text"].filter(Boolean).join(" and ") || "nothing"}` : "Quote follow-ups switched off");
    revalidatePath("/admin/crm/settings");
    return { ok: true, message: next.on ? `On. Follow-ups go out on day ${next.days.join(", ")} after a quote is sent.` : "Off. No automatic follow-ups." };
  } catch (err) {
    return fail(err);
  }
}

export async function saveQuoteTermsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm("owner");
    const terms = s(fd, "terms").trim().slice(0, 3000);
    const d = db();
    await setSetting(d, "quotes.defaultTerms", terms, actor.name);
    await logCrm(d, actor, { entityType: "CrmSetting", entityId: "quotes.defaultTerms" }, "updated", "Default quote terms changed");
    revalidatePath("/admin/crm/settings");
    return { ok: true, message: "Saved. New quotes start with these terms." };
  } catch (err) {
    return fail(err);
  }
}

/** Choose whether a photo on a quote is shown to the client on the quote page. */
export async function setQuotePhotoVisibleAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const d = db();
    const quoteId = s(fd, "quoteId");
    const visible = s(fd, "visible") === "true";
    const file = await d.crmAttachment.findFirst({ where: { id: s(fd, "attachmentId"), quoteId }, include: { quote: { select: { number: true } } } });
    if (!file) return { ok: false, message: "That file is no longer on this quote." };
    if (visible && !(file.contentType ?? "").startsWith("image/")) return { ok: false, message: "Only photos can be shown on the quote page." };
    if (file.clientVisible !== visible) {
      await d.crmAttachment.update({ where: { id: file.id }, data: { clientVisible: visible } });
      await logCrm(d, actor, { entityType: "CrmQuote", entityId: quoteId }, "updated", `Quote #${file.quote?.number}: ${file.fileName} is ${visible ? "now shown to the client" : "hidden from the client again"}`);
    }
    touch([`/admin/crm/quotes/${quoteId}`]);
    return { ok: true, message: visible ? "The client can see it." : "Hidden from the client." };
  } catch (err) {
    return fail(err);
  }
}
