import type { PrismaClient } from "@prisma/client";
import { describeChanges, logCrm, type Actor } from "./activity";
import { staffList } from "./requests";
import { countTasks, taskInputSchema, type TaskCounts, type TaskInput } from "./task-shared";

/**
 * Client tasks: writes and reads. Every write checks the task belongs to the
 * client it was sent with, and logs who did what on that client's activity.
 * Server-only.
 */

type Db = PrismaClient;
const ref = (customerId: string) => ({ entityType: "Customer", entityId: customerId });
const short = (title: string) => (title.length > 80 ? `${title.slice(0, 80)}...` : title);

async function assignee(db: Db, email: string) {
  if (!email) return { assignedEmail: null, assignedName: null };
  const hit = (await staffList(db)).find((s) => s.email.toLowerCase() === email.toLowerCase());
  if (!hit) throw new Error("That person does not have a sign-in");
  return { assignedEmail: hit.email, assignedName: hit.name };
}

/** The property, if it is one of this client's. A property from another client is refused. */
async function ownProperty(db: Db, customerId: string, propertyId: string): Promise<string | null> {
  if (!propertyId) return null;
  const p = await db.property.findFirst({ where: { id: propertyId, customerId }, select: { id: true } });
  if (!p) throw new Error("That property is not on this client's file");
  return p.id;
}

function parse(input: unknown): TaskInput {
  const parsed = taskInputSchema.safeParse(input);
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the task and try again");
  return parsed.data;
}

export async function addTask(db: Db, actor: Actor, customerId: string, raw: unknown): Promise<string> {
  const input = parse(raw);
  const client = await db.customer.findUnique({ where: { id: customerId }, select: { id: true } });
  if (!client) throw new Error("That client no longer exists");
  const task = await db.crmTask.create({
    data: {
      customerId,
      propertyId: await ownProperty(db, customerId, input.propertyId),
      title: input.title,
      details: input.details || null,
      dueOn: input.dueOn || null,
      ...(await assignee(db, input.assignedEmail)),
      createdByName: actor.name,
    },
  });
  await logCrm(db, actor, ref(customerId), "task_added", `Added a task: ${short(task.title)}${task.assignedName ? ` (for ${task.assignedName})` : ""}`);
  return task.id;
}

const LABELS = { title: "Task", details: "Details", dueOn: "Deadline", assignedName: "Assigned to" };

export async function saveTask(db: Db, actor: Actor, customerId: string, taskId: string, raw: unknown): Promise<void> {
  const input = parse(raw);
  const before = await db.crmTask.findFirst({ where: { id: taskId, customerId } });
  if (!before) throw new Error("That task is no longer on this client's file");
  const next = {
    title: input.title,
    details: input.details || null,
    dueOn: input.dueOn || null,
    propertyId: await ownProperty(db, customerId, input.propertyId),
    ...(await assignee(db, input.assignedEmail)),
  };
  await db.crmTask.update({ where: { id: taskId }, data: next });
  const changes = describeChanges(before, next, LABELS);
  if (before.propertyId !== next.propertyId) changes.push("Property changed");
  if (changes.length) await logCrm(db, actor, ref(customerId), "task_changed", `Changed the task "${short(before.title)}": ${changes.join("; ")}`);
}

/** Tick a task off, or put it back on the list. Doing either twice changes nothing. */
export async function setTaskDone(db: Db, actor: Actor, customerId: string, taskId: string, done: boolean, now: Date = new Date()): Promise<void> {
  const task = await db.crmTask.findFirst({ where: { id: taskId, customerId } });
  if (!task) throw new Error("That task is no longer on this client's file");
  if (!!task.doneAt === done) return;
  await db.crmTask.update({ where: { id: taskId }, data: done ? { doneAt: now, doneByName: actor.name } : { doneAt: null, doneByName: null } });
  await logCrm(db, actor, ref(customerId), done ? "task_done" : "task_reopened", `${done ? "Finished" : "Reopened"} the task: ${short(task.title)}`);
}

export async function deleteTask(db: Db, actor: Actor, customerId: string, taskId: string): Promise<void> {
  const task = await db.crmTask.findFirst({ where: { id: taskId, customerId } });
  if (!task) return;
  await db.crmTask.delete({ where: { id: taskId } });
  await logCrm(db, actor, ref(customerId), "task_deleted", `Deleted the task: ${short(task.title)}`);
}

const listed = {
  id: true,
  customerId: true,
  title: true,
  details: true,
  dueOn: true,
  assignedEmail: true,
  assignedName: true,
  doneAt: true,
  doneByName: true,
  createdByName: true,
  createdAt: true,
  propertyId: true,
  property: { select: { streetAddress: true, city: true } },
} as const;

/** One client's tasks: every open one, and the 30 most recently finished. */
export async function tasksFor(db: Db, customerId: string) {
  const [open, done] = await Promise.all([
    db.crmTask.findMany({ where: { customerId, doneAt: null }, orderBy: { createdAt: "asc" }, take: 200, select: listed }),
    db.crmTask.findMany({ where: { customerId, doneAt: { not: null } }, orderBy: { doneAt: "desc" }, take: 30, select: listed }),
  ]);
  return { open, done };
}
export type ClientTask = Awaited<ReturnType<typeof tasksFor>>["open"][number];

const withClient = {
  ...listed,
  customer: { select: { firstName: true, lastName: true, companyName: true, kind: true } },
} as const;

/** Tasks across every client, for the Tasks list. Archived clients' tasks are left out. */
export async function allTasks(db: Db, view: "open" | "done", assignedEmail = "") {
  const who = assignedEmail ? { assignedEmail } : {};
  return db.crmTask.findMany({
    where: { ...who, customer: { status: { not: "archived" } }, doneAt: view === "open" ? null : { not: null } },
    orderBy: view === "open" ? { createdAt: "asc" } : { doneAt: "desc" },
    take: view === "open" ? 500 : 100,
    select: withClient,
  });
}
export type ListedTask = Awaited<ReturnType<typeof allTasks>>[number];

/** How many tasks are open, late and due today across every client still on the books. */
export async function taskCounts(db: Db, today: string): Promise<TaskCounts> {
  const rows = await db.crmTask.findMany({ where: { doneAt: null, customer: { status: { not: "archived" } } }, select: { dueOn: true, doneAt: true }, take: 2000 });
  return countTasks(rows, today);
}
