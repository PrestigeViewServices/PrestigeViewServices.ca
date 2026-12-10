"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { requireCrm } from "@/lib/crm/access";
import { pushDay } from "@/lib/crm/crew-sync";
import { torontoLocalToDate } from "@/lib/crm/format";
import { geocodeLocal } from "@/lib/crm/geocode";
import {
  addTimeEntry,
  addVisit,
  closeJob,
  createJob,
  deleteTimeEntry,
  moveVisit,
  reopenJob,
  reorderDay,
  saveJob,
  setJobArchived,
  setVisitStatus,
  updateVisit,
} from "@/lib/crm/jobs";
import { parseMoney } from "@/lib/crm/quote-math";
import { sendVisitConfirmation } from "@/lib/crm/reminders";
import { cleanYard, isYmd, jobInputSchema, optimizeOrder, visitInputSchema, workLinesSchema, type Pt } from "@/lib/crm/schedule-shared";
import { getSetting, setSetting } from "@/lib/crm/settings";
import type { FormState } from "./actions";

/**
 * Server actions for jobs, visits, the schedule and routes. Same rules as the
 * other CRM actions: check the role first, return the outcome instead of
 * throwing, and let the library functions write the activity log.
 */

function db() {
  const d = getDb();
  if (!d) throw new Error("The database is not configured");
  return d;
}
const s = (fd: FormData, key: string) => String(fd.get(key) ?? "").trim();

function fail(err: unknown): FormState {
  return { ok: false, message: err instanceof Error ? err.message : "Something went wrong. Try again." };
}
function touch(extra: string[] = []) {
  for (const p of ["/admin/crm", "/admin/crm/jobs", "/admin/crm/schedule", "/admin/crm/routes", ...extra]) revalidatePath(p);
}
function readPayload(fd: FormData): Record<string, unknown> | null {
  try {
    const v = JSON.parse(s(fd, "payload"));
    return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
function firstIssue(issues: { path: PropertyKey[]; message: string }[], linesKey = "lines"): string {
  const first = issues[0];
  const line = first?.path[0] === linesKey && typeof first.path[1] === "number" ? `Line ${first.path[1] + 1}: ` : "";
  return `${line}${first?.message ?? "Check the form and try again."}`;
}

// ---- Jobs ----------------------------------------------------------------------

export async function createJobAction(_prev: FormState, fd: FormData): Promise<FormState> {
  let id: string | null = null;
  try {
    const actor = await requireCrm();
    const customerId = s(fd, "customerId");
    if (!customerId) return { ok: false, message: "Choose a client first" };
    id = await createJob(db(), actor, { customerId, title: s(fd, "title") || undefined, propertyId: s(fd, "propertyId") || null, presetId: s(fd, "presetId") || null });
    touch();
  } catch (err) {
    return fail(err);
  }
  redirect(`/admin/crm/jobs/${id}`);
}

export async function saveJobAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const raw = readPayload(fd);
    if (!raw) return { ok: false, message: "The job could not be read. Reload the page and try again." };
    const job = jobInputSchema.safeParse(raw.job);
    if (!job.success) return { ok: false, message: firstIssue(job.error.issues) };
    const lines = workLinesSchema.safeParse(raw.lines);
    if (!lines.success) return { ok: false, message: firstIssue(lines.error.issues.map((i) => ({ ...i, path: ["lines", ...i.path] }))) };
    const id = s(fd, "id");
    const out = await saveJob(db(), actor, id, job.data, lines.data);
    touch([`/admin/crm/jobs/${id}`]);
    const parts = [out.created ? `${out.created} visit${out.created === 1 ? "" : "s"} added` : "", out.removed ? `${out.removed} removed` : ""].filter(Boolean);
    return { ok: true, message: parts.length ? `Saved. ${parts.join(", ")}.` : "Saved" };
  } catch (err) {
    return fail(err);
  }
}

export async function jobStateAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const id = s(fd, "id");
    const op = s(fd, "op");
    const d = db();
    if (op === "close") await closeJob(d, actor, id);
    else if (op === "reopen") await reopenJob(d, actor, id);
    else if (op === "archive") await setJobArchived(d, actor, id, true);
    else if (op === "unarchive") await setJobArchived(d, actor, id, false);
    else return { ok: false, message: "Unknown action" };
    touch([`/admin/crm/jobs/${id}`]);
    return { ok: true, message: op === "close" ? "Job closed. Visits that were left are cancelled." : op === "reopen" ? "Job reopened" : op === "archive" ? "Archived" : "Restored" };
  } catch (err) {
    return fail(err);
  }
}

// ---- Visits --------------------------------------------------------------------

export async function addVisitAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const jobId = s(fd, "jobId");
    const date = s(fd, "date");
    if (date && !isYmd(date)) return { ok: false, message: "Use a date like 2027-05-04" };
    await addVisit(db(), actor, jobId, date || null);
    touch([`/admin/crm/jobs/${jobId}`]);
    return { ok: true, message: date ? "Visit added" : "Visit added to Unscheduled" };
  } catch (err) {
    return fail(err);
  }
}

/** Drag and drop, the "move" sheet and the visit page all land here. Empty date = take it off the schedule. */
export async function moveVisitAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const date = s(fd, "date");
    if (date && !isYmd(date)) return { ok: false, message: "Use a date like 2027-05-04" };
    const id = s(fd, "id");
    await moveVisit(db(), actor, id, { date: date || null, crewId: s(fd, "crewId") || null, beforeId: s(fd, "beforeId") || null });
    touch([`/admin/crm/visits/${id}`]);
    return { ok: true, message: date ? "Moved" : "Taken off the schedule" };
  } catch (err) {
    return fail(err);
  }
}

export async function saveVisitAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const raw = readPayload(fd);
    if (!raw) return { ok: false, message: "The visit could not be read. Reload the page and try again." };
    const visit = visitInputSchema.safeParse(raw.visit);
    if (!visit.success) return { ok: false, message: firstIssue(visit.error.issues) };
    const lines = workLinesSchema.safeParse(raw.lines);
    if (!lines.success) return { ok: false, message: firstIssue(lines.error.issues.map((i) => ({ ...i, path: ["lines", ...i.path] }))) };
    const id = s(fd, "id");
    await updateVisit(db(), actor, id, visit.data, lines.data);
    touch([`/admin/crm/visits/${id}`]);
    return { ok: true, message: "Saved" };
  } catch (err) {
    return fail(err);
  }
}

export async function visitStatusAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const id = s(fd, "id");
    const op = s(fd, "op");
    if (op !== "complete" && op !== "skip" && op !== "cancel" && op !== "reopen") return { ok: false, message: "Unknown action" };
    await setVisitStatus(db(), actor, id, op, s(fd, "note"));
    touch([`/admin/crm/visits/${id}`]);
    return { ok: true, message: { complete: "Marked complete", skip: "Marked skipped. It is back in Unscheduled to rebook.", cancel: "Visit cancelled", reopen: "Reopened" }[op] };
  } catch (err) {
    return fail(err);
  }
}

/** Tell the client their visit is booked, by text, email or both. Only ever runs when someone presses the button. */
export async function sendConfirmationAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const id = s(fd, "visitId");
    if (!id) return { ok: false, message: "Visit not found" };
    // `stamp` is the fingerprint of the message the page showed. Nothing goes out unless it still matches.
    const r = await sendVisitConfirmation(db(), id, { sms: fd.get("sms") === "on", email: fd.get("email") === "on", stamp: s(fd, "stamp") }, { name: actor.name, kind: actor.kind }, { again: fd.get("again") === "on" });
    touch([`/admin/crm/visits/${id}`]);
    const way = (c: string) => (c === "sms" ? "text" : "email");
    const parts: string[] = [];
    if (r.sent.length) parts.push(`Sent to the client by ${r.sent.map(way).join(" and ")}.`);
    if (r.test.length) parts.push(`Test mode: the ${r.test.map(way).join(" and ")} ${r.test.length > 1 ? "were" : "was"} saved under Messages. The client got nothing.`);
    if (r.held.length) parts.push("The text is held until 8 a.m. (no texts between 8 p.m. and 8 a.m.).");
    parts.push(...r.problems);
    const went = r.sent.length + r.test.length + r.held.length > 0;
    return { ok: went, message: parts.join(" ") || "Nothing was sent." };
  } catch (err) {
    return fail(err);
  }
}

// ---- Routes --------------------------------------------------------------------

async function yardPoint(d: ReturnType<typeof db>) {
  return cleanYard(await getSetting<unknown>(d, "routes.yard", null));
}

/** Put the stops that are still to do in the shortest sensible order. Stops already under way or done stay where they are. */
export async function optimizeRouteAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const d = db();
    const date = s(fd, "date");
    const crewId = s(fd, "crewId");
    if (!isYmd(date) || !crewId) return { ok: false, message: "Pick a day and a crew" };
    const visits = await d.crmVisit.findMany({
      where: { date, crewId, status: { not: "cancelled" } },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: { id: true, status: true, property: { select: { lat: true, lng: true } } },
    });
    const pt = (v: (typeof visits)[number]): Pt | null => (v.property?.lat != null && v.property?.lng != null ? { lat: v.property.lat, lng: v.property.lng } : null);
    const fixed = visits.filter((v) => v.status !== "scheduled");
    const open = visits.filter((v) => v.status === "scheduled");
    if (open.length < 2) return { ok: true, message: "Nothing to reorder" };
    const from = [...fixed].reverse().map(pt).find(Boolean) ?? (await yardPoint(d));
    const order = optimizeOrder(open.map(pt), from);
    const ids = [...fixed.map((v) => v.id), ...order.map((i) => open[i].id)];
    const unchanged = ids.every((id, i) => visits[i].id === id);
    if (unchanged) return { ok: true, message: "Already in the best order we can find" };
    await reorderDay(d, actor, date, crewId, ids, "put in best order");
    touch();
    const noPin = open.filter((v) => !pt(v)).length;
    return { ok: true, message: `Route reordered${noPin ? `. ${noPin} stop${noPin === 1 ? " has" : "s have"} no map pin and stayed at the end.` : "."}` };
  } catch (err) {
    return fail(err);
  }
}

export async function reorderRouteAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const date = s(fd, "date");
    const crewId = s(fd, "crewId");
    let ids: unknown;
    try {
      ids = JSON.parse(s(fd, "ids"));
    } catch {
      ids = null;
    }
    if (!isYmd(date) || !crewId || !Array.isArray(ids) || ids.some((x) => typeof x !== "string")) return { ok: false, message: "The new order could not be read. Reload and try again." };
    await reorderDay(db(), actor, date, crewId, ids as string[]);
    touch();
    return { ok: true, message: "Order saved" };
  } catch (err) {
    return fail(err);
  }
}

/** "Send to crew app": puts the day on the crew's game plan. Nothing reaches a crew before this is pressed. */
export async function pushDayAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const date = s(fd, "date");
    if (!isYmd(date)) return { ok: false, message: "Pick a day" };
    const out = await pushDay(db(), actor, date, s(fd, "crewId") || null, s(fd, "draft") !== "1");
    touch(["/admin/game-plan"]);
    if (!out.crews) return { ok: false, message: out.skippedNoCrew ? `Nothing sent: ${out.skippedNoCrew} visit${out.skippedNoCrew === 1 ? " has" : "s have"} no crew yet.` : "There are no visits to send for that day." };
    return {
      ok: true,
      message: `Sent ${out.stops} visit${out.stops === 1 ? "" : "s"} to ${out.crews} crew${out.crews === 1 ? "" : "s"}.${out.skippedNoCrew ? ` ${out.skippedNoCrew} with no crew ${out.skippedNoCrew === 1 ? "was" : "were"} left out.` : ""} Changes you make to this day now update the crew app on their next refresh.`,
    };
  } catch (err) {
    return fail(err);
  }
}

// ---- Time on site ----------------------------------------------------------------

export async function addTimeAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const visitId = s(fd, "visitId");
    const date = s(fd, "date");
    const start = s(fd, "start");
    const end = s(fd, "end");
    if (!isYmd(date) || !/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)) return { ok: false, message: "Enter the day, a start time and an end time" };
    const startedAt = torontoLocalToDate(`${date}T${start}`);
    const endedAt = torontoLocalToDate(`${date}T${end}`);
    if (!startedAt || !endedAt) return { ok: false, message: "Those times could not be read" };
    await addTimeEntry(db(), actor, visitId, { startedAt, endedAt, people: Number(s(fd, "people")) || 1, note: s(fd, "note") });
    touch([`/admin/crm/visits/${visitId}`]);
    return { ok: true, message: "Time added" };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteTimeAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const visitId = s(fd, "visitId");
    await deleteTimeEntry(db(), actor, visitId, s(fd, "entryId"));
    touch([`/admin/crm/visits/${visitId}`]);
    return { ok: true, message: "Removed" };
  } catch (err) {
    return fail(err);
  }
}

// ---- Owner settings ----------------------------------------------------------------

/** Where the trucks leave from, so routes can count the first and last leg. Looked up in our own address table; nothing leaves the site. */
export async function saveYardAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm("owner");
    const d = db();
    if (s(fd, "clear") === "1") {
      await setSetting(d, "routes.yard", {}, actor.name);
      touch(["/admin/crm/settings"]);
      return { ok: true, message: "Yard removed. Routes now start at the first stop." };
    }
    const street = s(fd, "streetAddress");
    const city = s(fd, "city");
    const lat = Number(s(fd, "lat"));
    const lng = Number(s(fd, "lng"));
    let point: { lat: number; lng: number } | null = s(fd, "lat") && s(fd, "lng") && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
    if (!point && street && city) point = await geocodeLocal(d, { streetAddress: street, city });
    if (!point) return { ok: false, message: "We could not find that address in our list. Check the spelling, or paste the latitude and longitude from a map." };
    const yard = cleanYard({ label: [street, city].filter(Boolean).join(", ") || "Yard", ...point });
    if (!yard) return { ok: false, message: "Those coordinates do not look right" };
    await setSetting(d, "routes.yard", yard, actor.name);
    touch(["/admin/crm/settings"]);
    return { ok: true, message: `Yard saved: ${yard.label}` };
  } catch (err) {
    return fail(err);
  }
}

export async function saveLabourRateAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm("owner");
    const raw = s(fd, "rate");
    const cents = raw ? parseMoney(raw) : 0;
    if (cents == null || cents < 0 || cents >= 100_000) return { ok: false, message: "Enter an hourly cost like 28.50, or leave it empty to switch job costing off" };
    await setSetting(db(), "costing.labourRateCents", cents, actor.name);
    touch(["/admin/crm/settings"]);
    return { ok: true, message: cents ? "Saved. Job pages now show labour cost and profit after labour." : "Labour cost switched off" };
  } catch (err) {
    return fail(err);
  }
}
