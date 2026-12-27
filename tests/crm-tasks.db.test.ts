import "./fixtures/crm-on";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";

/**
 * Database tests for client tasks. They need a THROWAWAY Postgres whose name
 * ends in "_test". Everyone is made up.
 */

const url = process.env.TEST_DATABASE_URL ?? "";
const dbName = url ? new URL(url).pathname.replace(/^\//, "") : "";
const usable = !!url && dbName.endsWith("_test");
const skip = usable ? false : url ? "TEST_DATABASE_URL must name a database ending in _test" : "TEST_DATABASE_URL not set";

let db: PrismaClient;
const OFFICE = { name: "Test Office", kind: "office" as const };
const OWNER = { name: "Test Owner", kind: "owner" as const };
const TODAY = "2027-05-12";

before(async () => {
  if (!usable) return;
  process.env.DATABASE_URL = url;
  db = new PrismaClient({ datasources: { db: { url } } });
  await db.$executeRawUnsafe('TRUNCATE "Customer", "CrmSmsOptOut", "AdminCredential", "ActivityLog" RESTART IDENTITY CASCADE');
  await db.adminCredential.create({ data: { id: "office-test", email: "office@example.test", name: "Morgan Office", role: "office", passwordHash: "not-a-real-hash" } });
});
after(async () => {
  await db?.$disconnect();
});

async function client(extra: Record<string, unknown> = {}) {
  const n = Math.random().toString(36).slice(2, 8);
  return db.customer.create({
    data: { firstName: "Jordan", lastName: `Sample-${n}`, phone: "613-555-0123", status: "active", properties: { create: { streetAddress: `${Math.floor(Math.random() * 900) + 100} Example Maple Dr`, city: "Petawawa" } }, ...extra },
    include: { properties: true },
  });
}
const logFor = (customerId: string) => db.activityLog.findMany({ where: { entityType: "Customer", entityId: customerId }, orderBy: { createdAt: "asc" }, select: { action: true, summary: true, actorName: true } });

test("a task is saved on the client's file with who added it, and logged", { skip }, async () => {
  const { addTask, tasksFor } = await import("../lib/crm/tasks");
  const c = await client();
  const id = await addTask(db, OFFICE, c.id, { title: "  Call back about the fence quote ", dueOn: "2027-05-14", assignedEmail: "OFFICE@example.test", propertyId: c.properties[0].id, details: "After 5 p.m." });
  const { open, done } = await tasksFor(db, c.id);
  assert.equal(done.length, 0);
  assert.equal(open.length, 1);
  assert.equal(open[0].id, id);
  assert.equal(open[0].title, "Call back about the fence quote");
  assert.equal(open[0].dueOn, "2027-05-14");
  assert.equal(open[0].assignedName, "Morgan Office");
  assert.equal(open[0].assignedEmail, "office@example.test");
  assert.equal(open[0].createdByName, "Test Office");
  assert.equal(open[0].property?.city, "Petawawa");
  const log = await logFor(c.id);
  assert.equal(log.length, 1);
  assert.equal(log[0].action, "task_added");
  assert.match(log[0].summary ?? "", /Call back about the fence quote \(for Morgan Office\)/);
  assert.equal(log[0].actorName, "Test Office");
});

test("a task with no title, an impossible date, a stranger or another client's property is refused and nothing is saved", { skip }, async () => {
  const { addTask } = await import("../lib/crm/tasks");
  const c = await client();
  const other = await client();
  await assert.rejects(addTask(db, OFFICE, c.id, { title: "  " }), /Say what needs doing/);
  await assert.rejects(addTask(db, OFFICE, c.id, { title: "Check the gate", dueOn: "2027-02-30" }), /real date/);
  await assert.rejects(addTask(db, OFFICE, c.id, { title: "Check the gate", assignedEmail: "nobody@example.test" }), /does not have a sign-in/);
  await assert.rejects(addTask(db, OFFICE, c.id, { title: "Check the gate", propertyId: other.properties[0].id }), /not on this client's file/);
  await assert.rejects(addTask(db, OFFICE, "no-such-client", { title: "Check the gate" }), /no longer exists/);
  assert.equal(await db.crmTask.count({ where: { customerId: { in: [c.id, other.id] } } }), 0);
});

test("ticking a task records who and when; ticking twice changes nothing; it can be put back", { skip }, async () => {
  const { addTask, setTaskDone, tasksFor } = await import("../lib/crm/tasks");
  const c = await client();
  const id = await addTask(db, OFFICE, c.id, { title: "Drop off the snow stakes" });
  const at = new Date("2027-05-12T14:00:00Z");
  await setTaskDone(db, OWNER, c.id, id, true, at);
  await setTaskDone(db, OFFICE, c.id, id, true, new Date("2027-05-13T14:00:00Z"));
  let lists = await tasksFor(db, c.id);
  assert.equal(lists.open.length, 0);
  assert.equal(lists.done[0].doneByName, "Test Owner");
  assert.equal(lists.done[0].doneAt?.toISOString(), at.toISOString());
  await setTaskDone(db, OFFICE, c.id, id, false);
  lists = await tasksFor(db, c.id);
  assert.equal(lists.open.length, 1);
  assert.equal(lists.open[0].doneAt, null);
  assert.equal(lists.open[0].doneByName, null);
  assert.deepEqual((await logFor(c.id)).map((l) => l.action), ["task_added", "task_done", "task_reopened"]);
});

test("a task can only be changed, ticked or deleted through its own client", { skip }, async () => {
  const { addTask, deleteTask, saveTask, setTaskDone } = await import("../lib/crm/tasks");
  const mine = await client();
  const theirs = await client();
  const id = await addTask(db, OFFICE, theirs.id, { title: "Check the back gate" });
  await assert.rejects(setTaskDone(db, OFFICE, mine.id, id, true), /no longer on this client's file/);
  await assert.rejects(saveTask(db, OFFICE, mine.id, id, { title: "Changed" }), /no longer on this client's file/);
  await deleteTask(db, OFFICE, mine.id, id);
  const still = await db.crmTask.findUnique({ where: { id } });
  assert.equal(still?.title, "Check the back gate");
  assert.equal(still?.doneAt, null);
  assert.equal((await logFor(mine.id)).length, 0);
});

test("changing a task logs what changed; saving it unchanged logs nothing", { skip }, async () => {
  const { addTask, saveTask } = await import("../lib/crm/tasks");
  const c = await client();
  const id = await addTask(db, OFFICE, c.id, { title: "Send the spring letter", dueOn: "2027-05-20" });
  await saveTask(db, OFFICE, c.id, id, { title: "Send the spring letter", dueOn: "2027-05-20" });
  await saveTask(db, OWNER, c.id, id, { title: "Send the spring letter", dueOn: "2027-05-25", assignedEmail: "office@example.test" });
  const log = await logFor(c.id);
  assert.deepEqual(log.map((l) => l.action), ["task_added", "task_changed"]);
  assert.match(log[1].summary ?? "", /Deadline: 2027-05-20 to 2027-05-25/);
  assert.match(log[1].summary ?? "", /Assigned to: .* to Morgan Office/);
  const row = await db.crmTask.findUnique({ where: { id } });
  assert.equal(row?.dueOn, "2027-05-25");
});

test("deleting a task removes it and logs it; deleting the client removes their tasks", { skip }, async () => {
  const { addTask, deleteTask } = await import("../lib/crm/tasks");
  const c = await client();
  const a = await addTask(db, OFFICE, c.id, { title: "Old reminder" });
  await addTask(db, OFFICE, c.id, { title: "Keep me" });
  await deleteTask(db, OFFICE, c.id, a);
  assert.equal(await db.crmTask.count({ where: { customerId: c.id } }), 1);
  assert.equal((await logFor(c.id)).at(-1)?.action, "task_deleted");
  await db.customer.delete({ where: { id: c.id } });
  assert.equal(await db.crmTask.count({ where: { customerId: c.id } }), 0);
});

test("the Tasks list covers every client still on the books, can be narrowed to one person, and counts late and due today", { skip }, async () => {
  const { addTask, allTasks, setTaskDone, taskCounts } = await import("../lib/crm/tasks");
  await db.crmTask.deleteMany({});
  const a = await client();
  const b = await client();
  const gone = await client({ status: "archived" });
  await addTask(db, OFFICE, a.id, { title: "Late one", dueOn: "2027-05-01", assignedEmail: "office@example.test" });
  await addTask(db, OFFICE, a.id, { title: "Today one", dueOn: TODAY });
  await addTask(db, OFFICE, b.id, { title: "Later one", dueOn: "2027-06-01" });
  const finished = await addTask(db, OFFICE, b.id, { title: "Finished one", dueOn: "2027-05-01" });
  await setTaskDone(db, OFFICE, b.id, finished, true);
  await addTask(db, OFFICE, gone.id, { title: "Archived client's task", dueOn: "2027-05-01" });

  const open = await allTasks(db, "open");
  assert.deepEqual(open.map((t) => t.title).sort(), ["Late one", "Later one", "Today one"]);
  assert.equal(open.find((t) => t.title === "Late one")?.customer.firstName, "Jordan");
  assert.deepEqual((await allTasks(db, "open", "office@example.test")).map((t) => t.title), ["Late one"]);
  assert.deepEqual((await allTasks(db, "done")).map((t) => t.title), ["Finished one"]);
  assert.deepEqual(await taskCounts(db, TODAY), { open: 3, overdue: 1, today: 1 });
});
