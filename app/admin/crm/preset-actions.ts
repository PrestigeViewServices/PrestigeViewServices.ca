"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { requireCrm } from "@/lib/crm/access";
import { presetInputSchema } from "@/lib/crm/preset-shared";
import { loadStarterPresets, savePreset, setPresetActive } from "@/lib/crm/presets";
import { workLinesSchema } from "@/lib/crm/schedule-shared";
import type { FormState } from "./actions";

/**
 * Server actions for job presets. Same rules as the other CRM actions: check
 * the role first, return the outcome instead of throwing, and let the library
 * functions write the activity log. Presets set what a job is sold as, so
 * they are the owner's to change.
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
function touch() {
  for (const p of ["/admin/crm/presets", "/admin/crm/jobs/new", "/admin/crm/catalog"]) revalidatePath(p);
}

export async function loadStarterPresetsAction(_prev: FormState, _fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm("owner");
    const r = await loadStarterPresets(db(), actor);
    touch();
    return {
      ok: true,
      message: r.added
        ? `Added ${r.added} preset${r.added === 1 ? "" : "s"}.${r.alreadyHere ? ` ${r.alreadyHere} were already here and were left alone.` : ""} Set the prices next.`
        : "Every starter preset is already here. Nothing was changed.",
    };
  } catch (err) {
    return fail(err);
  }
}

export async function savePresetAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const id = s(fd, "id") || null;
  let saved: string | null = null;
  try {
    const actor = await requireCrm("owner");
    let payload: Record<string, unknown> | null = null;
    try {
      const v = JSON.parse(s(fd, "payload"));
      payload = v && typeof v === "object" ? (v as Record<string, unknown>) : null;
    } catch {
      payload = null;
    }
    if (!payload) return { ok: false, message: "The form could not be read. Reload the page and try again." };
    const input = presetInputSchema.safeParse(payload.preset);
    if (!input.success) return { ok: false, message: input.error.issues[0]?.message ?? "Check the form and try again." };
    const lines = workLinesSchema.safeParse(payload.lines);
    if (!lines.success) {
      const first = lines.error.issues[0];
      const n = typeof first?.path[0] === "number" ? `Line ${first.path[0] + 1}: ` : "";
      return { ok: false, message: `${n}${first?.message ?? "Check the lines and try again."}` };
    }
    if (lines.data.length === 0) return { ok: false, message: "Add at least one line, so a job made from this preset has something on it." };
    saved = await savePreset(db(), actor, id, input.data, lines.data);
    touch();
  } catch (err) {
    return fail(err);
  }
  if (!id && saved) redirect(`/admin/crm/presets/${saved}`);
  return { ok: true, message: "Preset saved. Jobs already made from it are not changed." };
}

export async function setPresetActiveAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm("owner");
    const id = s(fd, "id");
    if (!id) return { ok: false, message: "Preset not found" };
    const active = s(fd, "active") === "1";
    await setPresetActive(db(), actor, id, active);
    touch();
    return { ok: true, message: active ? "Preset is offered on new jobs again." : "Preset retired. It is no longer offered on new jobs." };
  } catch (err) {
    return fail(err);
  }
}
