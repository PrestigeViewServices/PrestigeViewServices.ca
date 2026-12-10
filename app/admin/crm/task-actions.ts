"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db";
import { requireCrm } from "@/lib/crm/access";
import { addTask, deleteTask, saveTask, setTaskDone } from "@/lib/crm/tasks";
import type { FormState } from "./actions";

/**
 * Server actions for client tasks. Same rules as the other CRM actions: check
 * the sign-in first, return the outcome instead of throwing, and let the
 * library functions write the activity log.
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
function touch(customerId: string) {
  for (const p of ["/admin/crm", "/admin/crm/tasks", `/admin/crm/clients/${customerId}`]) revalidatePath(p);
}
const read = (fd: FormData) => ({
  title: s(fd, "title"),
  details: s(fd, "details"),
  dueOn: s(fd, "dueOn"),
  propertyId: s(fd, "propertyId"),
  assignedEmail: s(fd, "assignedEmail"),
});

export async function addTaskAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const customerId = s(fd, "customerId");
    await addTask(db(), actor, customerId, read(fd));
    touch(customerId);
    return { ok: true, message: "Task added." };
  } catch (err) {
    return fail(err);
  }
}

export async function saveTaskAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const customerId = s(fd, "customerId");
    await saveTask(db(), actor, customerId, s(fd, "taskId"), read(fd));
    touch(customerId);
    return { ok: true, message: "Task saved." };
  } catch (err) {
    return fail(err);
  }
}

export async function taskDoneAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const customerId = s(fd, "customerId");
    const done = s(fd, "done") === "true";
    await setTaskDone(db(), actor, customerId, s(fd, "taskId"), done);
    touch(customerId);
    return { ok: true, message: done ? "Done." : "Back on the list." };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteTaskAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const actor = await requireCrm();
    const customerId = s(fd, "customerId");
    await deleteTask(db(), actor, customerId, s(fd, "taskId"));
    touch(customerId);
    return { ok: true, message: "Task deleted." };
  } catch (err) {
    return fail(err);
  }
}
