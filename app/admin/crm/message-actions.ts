"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { requireCrm } from "@/lib/crm/access";
import { logCrm } from "@/lib/crm/activity";
import { linkThread, logIncoming, sendReply, threadForCustomer, updateThread } from "@/lib/crm/inbox";
import { AUTOMATION_LABEL, AUTOMATIONS, isTemplateKind, ruleInputSchema, ruleLabel, SMS_ONLY, TEMPLATE_LABEL, templateInputSchema, unknownFields, type Automation } from "@/lib/crm/message-shared";
import { clearClientReply, setAutomation } from "@/lib/crm/reminders";
import { setSetting } from "@/lib/crm/settings";
import type { FormState } from "./actions";

/**
 * Server actions for the inbox, reminders and message templates.
 *
 * Office staff can read and answer the inbox and manage saved replies.
 * Switching an automation on, changing when reminders go out and changing
 * the wording clients receive are owner-only.
 */

function db() {
  const d = getDb();
  if (!d) throw new Error("The database is not configured");
  return d;
}
const s = (fd: FormData, key: string) => String(fd.get(key) ?? "").trim();
function fail(err: unknown): FormState {
  if (err && typeof err === "object" && "issues" in err) {
    const first = (err as { issues: { message: string }[] }).issues[0];
    return { ok: false, message: first?.message ?? "Check the form and try again." };
  }
  return { ok: false, message: err instanceof Error ? err.message : "Something went wrong. Try again." };
}
function touch(extra: string[] = []) {
  for (const p of ["/admin/crm", "/admin/crm/inbox", "/admin/crm/messages", ...extra]) revalidatePath(p);
}

// ---- Inbox ---------------------------------------------------------------------

export async function replyAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const threadId = s(fd, "threadId");
    const r = await sendReply(db(), actor, { threadId, channel: s(fd, "channel"), subject: s(fd, "subject"), body: s(fd, "body") });
    touch([`/admin/crm/inbox/${threadId}`, "/admin/crm/outbox"]);
    return { ok: true, message: r.note };
  } catch (err) {
    return fail(err);
  }
}

export async function logIncomingAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const threadId = s(fd, "threadId");
    await logIncoming(db(), actor, threadId, s(fd, "body"), s(fd, "channel") === "sms" ? "sms" : "email");
    touch([`/admin/crm/inbox/${threadId}`]);
    return { ok: true, message: "Added to the conversation." };
  } catch (err) {
    return fail(err);
  }
}

export async function threadAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const id = s(fd, "threadId");
    const op = s(fd, "op");
    const change =
      op === "close" ? { status: "closed" as const }
      : op === "open" ? { status: "open" as const }
      : op === "read" ? { unread: false }
      : op === "unread" ? { unread: true }
      : op === "clear_flag" ? { clearFlag: true }
      : op === "assign" ? { assignedTo: s(fd, "assignedTo") || null }
      : op === "assign_me" ? { assignedTo: actor.name }
      : null;
    if (!change) return { ok: false, message: "Unknown action." };
    await updateThread(db(), actor, id, change);
    touch([`/admin/crm/inbox/${id}`]);
    const said: Record<string, string> = { close: "Closed. It reopens by itself if they write again.", open: "Reopened.", read: "Marked as read.", unread: "Marked as unread.", clear_flag: "Reschedule request cleared.", assign: "Saved.", assign_me: "Assigned to you." };
    return { ok: true, message: said[op] };
  } catch (err) {
    return fail(err);
  }
}

export async function linkThreadAction(_prev: FormState, fd: FormData): Promise<FormState> {
  let target: string | null = null;
  try {
    const actor = await requireCrm();
    const customerId = s(fd, "customerId");
    if (!customerId) return { ok: false, message: "Choose the client these texts are from" };
    target = await linkThread(db(), actor, s(fd, "threadId"), customerId);
    touch();
  } catch (err) {
    return fail(err);
  }
  redirect(`/admin/crm/inbox/${target}`);
}

/** Open (or start) the conversation with a client, from their page. */
export async function openThreadAction(_prev: FormState, fd: FormData): Promise<FormState> {
  let id: string | null = null;
  try {
    await requireCrm();
    const customerId = s(fd, "customerId");
    if (!(await db().customer.findUnique({ where: { id: customerId }, select: { id: true } }))) return { ok: false, message: "Client not found" };
    id = await threadForCustomer(db(), customerId);
  } catch (err) {
    return fail(err);
  }
  redirect(`/admin/crm/inbox/${id}`);
}

export async function clearReplyAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const visitId = s(fd, "visitId");
    await clearClientReply(db(), visitId, actor);
    touch([`/admin/crm/visits/${visitId}`, "/admin/crm/schedule"]);
    return { ok: true, message: "Cleared." };
  } catch (err) {
    return fail(err);
  }
}

// ---- Saved replies (office) ---------------------------------------------------

export async function saveSavedReplyAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    await requireCrm();
    const title = s(fd, "title").slice(0, 80);
    const body = s(fd, "body").slice(0, 2000);
    if (!title) return { ok: false, message: "Give the saved reply a short name", fieldErrors: { title: "Needed" } };
    if (!body) return { ok: false, message: "Write the reply", fieldErrors: { body: "Needed" } };
    const id = s(fd, "id");
    if (id) await db().crmSavedReply.update({ where: { id }, data: { title, body } });
    else await db().crmSavedReply.create({ data: { title, body, sortOrder: await db().crmSavedReply.count() } });
    touch();
    return { ok: true, message: "Saved." };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteSavedReplyAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    await requireCrm();
    await db().crmSavedReply.deleteMany({ where: { id: s(fd, "id") } });
    touch();
    return { ok: true, message: "Removed." };
  } catch (err) {
    return fail(err);
  }
}

// ---- Automations, reminder times and wording (owner) --------------------------

export async function automationAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm("owner");
    const a = s(fd, "automation") as Automation;
    if (!AUTOMATIONS.includes(a)) return { ok: false, message: "Unknown automation." };
    const on = s(fd, "on") === "1";
    if (on && s(fd, "confirm").toUpperCase() !== "ON") return { ok: false, message: "Type ON to confirm. This lets the CRM message clients by itself." };
    await setAutomation(db(), a, on, actor.name);
    await logCrm(db(), actor, { entityType: "CrmSetting", entityId: `auto.${a}` }, "automation", `${AUTOMATION_LABEL[a]} switched ${on ? "on" : "off"}`);
    touch();
    return { ok: true, message: `${AUTOMATION_LABEL[a]} switched ${on ? "on" : "off"}.` };
  } catch (err) {
    return fail(err);
  }
}

const hours = (v: string): number | null => {
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : NaN;
};

export async function saveRuleAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm("owner");
    const input = ruleInputSchema.parse({ division: s(fd, "division"), firstHours: hours(s(fd, "firstHours")), secondHours: hours(s(fd, "secondHours")), sms: fd.get("sms") === "on", email: fd.get("email") === "on" });
    if (input.firstHours && input.secondHours && input.firstHours <= input.secondHours) return { ok: false, message: "The first reminder must be earlier (more hours before) than the second." };
    const data = { firstHours: input.firstHours, secondHours: input.secondHours, sms: input.sms, email: input.email, updatedByName: actor.name };
    await db().crmReminderRule.upsert({ where: { division: input.division }, create: { division: input.division, ...data }, update: data });
    await logCrm(db(), actor, { entityType: "CrmSetting", entityId: `reminders.${input.division || "all"}` }, "reminder_rule", `Reminder times for ${ruleLabel(input.division).toLowerCase()} set to ${[input.firstHours, input.secondHours].filter(Boolean).map((h) => `${h} h`).join(" and ") || "none"} before the visit`);
    touch();
    return { ok: true, message: "Saved." };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteRuleAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm("owner");
    const division = s(fd, "division");
    if (!division) return { ok: false, message: "The general rule cannot be removed. Change its times instead." };
    await db().crmReminderRule.deleteMany({ where: { division } });
    await logCrm(db(), actor, { entityType: "CrmSetting", entityId: `reminders.${division}` }, "reminder_rule", `${ruleLabel(division)} now follows the general reminder times`);
    touch();
    return { ok: true, message: "Removed. This service type now follows the general times." };
  } catch (err) {
    return fail(err);
  }
}

export async function reminderTimingAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm("owner");
    const mode = s(fd, "mode") === "exact" ? "exact" : "daily";
    await setSetting(db(), "reminders.timing", { mode }, actor.name);
    touch();
    return { ok: true, message: mode === "exact" ? "Saved. Reminders now go by the hour." : "Saved. Reminders go out with the morning run." };
  } catch (err) {
    return fail(err);
  }
}

export async function saveReviewAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm("owner");
    const url = s(fd, "url");
    if (url && !/^https:\/\/\S+$/.test(url)) return { ok: false, message: "The review link must start with https://", fieldErrors: { url: "Must start with https://" } };
    const delay = Number(s(fd, "delayHours") || "2");
    if (!Number.isFinite(delay) || delay < 0 || delay > 168) return { ok: false, message: "Wait between 0 and 168 hours", fieldErrors: { delayHours: "0 to 168" } };
    await setSetting(db(), "reviews.settings", { url, delayHours: Math.round(delay) }, actor.name);
    touch();
    return { ok: true, message: url ? "Saved." : "Saved. With no link, review requests are not sent." };
  } catch (err) {
    return fail(err);
  }
}

export async function saveTemplateAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm("owner");
    const input = templateInputSchema.parse({ kind: s(fd, "kind"), channel: s(fd, "channel"), division: s(fd, "division"), subject: s(fd, "subject"), body: s(fd, "body") });
    if (input.channel === "email" && SMS_ONLY.includes(input.kind)) return { ok: false, message: "This message only goes out as a text." };
    if (input.channel === "email" && !input.subject) return { ok: false, message: "An email needs a subject line", fieldErrors: { subject: "Needed" } };
    const bad = unknownFields(`${input.subject} ${input.body}`);
    if (bad.length) return { ok: false, message: `Unknown field${bad.length === 1 ? "" : "s"}: ${bad.map((b) => `{{${b}}}`).join(", ")}. Pick from the list of fields.` };
    if (input.kind.startsWith("visit_reminder") && input.channel === "sms" && !/\bC\b/.test(input.body)) return { ok: false, message: "Keep the line that tells the client to reply C to confirm or R to reschedule." };
    const data = { subject: input.channel === "email" ? input.subject : null, body: input.body, updatedByName: actor.name };
    await db().crmTemplate.upsert({ where: { kind_channel_division: { kind: input.kind, channel: input.channel, division: input.division } }, create: { kind: input.kind, channel: input.channel, division: input.division, ...data }, update: data });
    await logCrm(db(), actor, { entityType: "CrmTemplate", entityId: `${input.kind}:${input.channel}:${input.division || "all"}` }, "template_saved", `Wording changed: ${TEMPLATE_LABEL[input.kind]} (${input.channel === "sms" ? "text" : "email"}${input.division ? `, ${ruleLabel(input.division).toLowerCase()}` : ""})`);
    touch();
    return { ok: true, message: "Wording saved." };
  } catch (err) {
    return fail(err);
  }
}

export async function resetTemplateAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm("owner");
    const kind = s(fd, "kind");
    if (!isTemplateKind(kind)) return { ok: false, message: "Unknown message." };
    const channel = s(fd, "channel") === "email" ? "email" : "sms";
    const division = s(fd, "division");
    const r = await db().crmTemplate.deleteMany({ where: { kind, channel, division } });
    if (r.count) await logCrm(db(), actor, { entityType: "CrmTemplate", entityId: `${kind}:${channel}:${division || "all"}` }, "template_reset", `Wording put back to the original: ${TEMPLATE_LABEL[kind]} (${channel === "sms" ? "text" : "email"})`);
    touch();
    return { ok: true, message: division ? "Removed. This service type now uses the general wording." : "Back to the original wording." };
  } catch (err) {
    return fail(err);
  }
}
