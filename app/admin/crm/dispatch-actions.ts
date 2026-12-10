"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db";
import { requireCrm } from "@/lib/crm/access";
import { logCrm } from "@/lib/crm/activity";
import { SETTING_SWITCH, listDispatchPeople, runDispatchSync, sendToDispatch } from "@/lib/crm/dispatch-tasks";
import { dispatchBridgeConfig } from "@/lib/dispatch-bridge";
import { isYmd } from "@/lib/crm/schedule-shared";
import { setSetting } from "@/lib/crm/settings";
import type { FormState } from "./actions";

/**
 * Server actions for the PVS Dispatch To-do list. Same rules as the other
 * CRM actions: check the role first, return the outcome instead of throwing.
 *
 * Nothing here completes a visit. "Done in Dispatch" is shown on the visit,
 * and staff press Mark complete (the usual visit action) when it is right.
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
  for (const p of ["/admin/crm/schedule", "/admin/crm/settings", ...extra]) revalidatePath(p);
}
const NOT_SET_UP = "PVS Dispatch is not connected on this site. It only works on the live site, once PVS_BRIDGE_SECRET is set (see CRM settings).";

/** Owner: ask Dispatch for its people, to prove the connection works. */
export async function checkDispatchAction(_prev: FormState, _fd: FormData): Promise<FormState> {
  try {
    await requireCrm("owner");
    if (!dispatchBridgeConfig()) return { ok: false, message: NOT_SET_UP };
    const list = await listDispatchPeople(db(), { force: true });
    touch();
    if (list.error) return { ok: false, message: list.error };
    return { ok: true, message: `Connected. ${list.people.length} active ${list.people.length === 1 ? "person" : "people"} in PVS Dispatch.` };
  } catch (err) {
    return fail(err);
  }
}

/** Owner: switch sending jobs to the Dispatch To-do list on or off. */
export async function setDispatchTasksAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm("owner");
    const on = s(fd, "mode") === "on";
    if (on && !dispatchBridgeConfig()) return { ok: false, message: NOT_SET_UP };
    const d = db();
    await setSetting(d, SETTING_SWITCH, on ? "on" : "off", actor.name);
    await logCrm(d, actor, { entityType: "CrmSetting", entityId: SETTING_SWITCH }, "updated", on ? "Sending jobs to the PVS Dispatch To-do list switched on" : "Sending jobs to the PVS Dispatch To-do list switched off");
    touch();
    return {
      ok: true,
      message: on
        ? "On. Booked visits go over as they are saved, and the daily run catches the rest. Press Send now to do it all at once. Give them people in the app's Schedule."
        : "Off. Nothing more is sent. Tasks already in Dispatch stay there.",
    };
  } catch (err) {
    return fail(err);
  }
}

/** Owner: run the daily Dispatch step now. */
export async function runDispatchNowAction(_prev: FormState, _fd: FormData): Promise<FormState> {
  try {
    await requireCrm("owner");
    if (!dispatchBridgeConfig()) return { ok: false, message: NOT_SET_UP };
    const out = await runDispatchSync(db());
    touch();
    if (!out.on) return { ok: false, message: "Sending to Dispatch is switched off." };
    const sync = out.sync;
    const parts = [
      sync ? `${sync.sent} sent, ${sync.closed} taken off` : "",
      out.status?.done ? `${out.status.done} newly done in Dispatch` : "",
      sync?.failed ? `${sync.failed} could not be sent yet` : "",
      out.status?.error ?? "",
    ].filter(Boolean);
    return { ok: !sync?.failed && !out.status?.error, message: parts.join(". ") || "Nothing to send." };
  } catch (err) {
    return fail(err);
  }
}

/** "Send to Dispatch" for one visit or one day, while Jobs is still run from Jobber. */
export async function sendToDispatchAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    if (!dispatchBridgeConfig()) return { ok: false, message: NOT_SET_UP };
    const visitId = s(fd, "visitId");
    const date = s(fd, "date");
    if (!visitId && !isYmd(date)) return { ok: false, message: "Pick a visit or a day" };
    const out = await sendToDispatch(db(), actor, visitId ? { visitId } : { date });
    touch(visitId ? [`/admin/crm/visits/${visitId}`] : []);
    if (!out.sent && !out.closed && !out.failed) {
      return { ok: false, message: "Nothing went to Dispatch. A visit needs a day from yesterday to two weeks ahead, and sending switched on in CRM settings." };
    }
    return {
      ok: out.failed === 0,
      message: `${out.sent} sent to PVS Dispatch. Give them people in the app's Schedule${out.failed ? `. ${out.failed} could not be sent yet: it will try again` : ""}.`,
    };
  } catch (err) {
    return fail(err);
  }
}
