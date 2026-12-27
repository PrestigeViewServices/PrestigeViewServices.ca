import "./fixtures/crm-on";
import { test } from "node:test";
import assert from "node:assert/strict";
import { countTasks, daysBetween, dueLabel, isRealDay, sortTasks, taskInputSchema, taskState } from "../lib/crm/task-shared";

/** Client tasks: the rules that need no database. Every name and date is made up. */

const TODAY = "2027-05-12"; // a Wednesday
const t = (dueOn: string | null, doneAt: string | null = null, createdAt = "2027-05-01T12:00:00Z", title = "x") => ({ title, dueOn, doneAt, createdAt });

test("tasks: a real calendar day is accepted, an impossible one is not", () => {
  assert.equal(isRealDay("2027-02-28"), true);
  assert.equal(isRealDay("2028-02-29"), true); // leap year
  assert.equal(isRealDay("2027-02-29"), false);
  assert.equal(isRealDay("2027-13-01"), false);
  assert.equal(isRealDay("12/05/2027"), false);
  assert.equal(isRealDay(""), false);
});

test("tasks: the form needs a title, trims it, and allows an empty deadline", () => {
  const ok = taskInputSchema.parse({ title: "  Call back about the fence  " });
  assert.deepEqual(ok, { title: "Call back about the fence", details: "", dueOn: "", propertyId: "", assignedEmail: "" });
  assert.equal(taskInputSchema.safeParse({ title: "   " }).success, false);
  assert.equal(taskInputSchema.safeParse({ title: "x".repeat(141) }).success, false);
  assert.equal(taskInputSchema.safeParse({ title: "Drop off stakes", dueOn: "2027-02-30" }).success, false);
  assert.equal(taskInputSchema.parse({ title: "Drop off stakes", dueOn: "2027-06-01" }).dueOn, "2027-06-01");
});

test("tasks: where a task stands depends on its deadline and whether it is done", () => {
  assert.equal(taskState(t("2027-05-11"), TODAY), "overdue");
  assert.equal(taskState(t("2027-05-12"), TODAY), "today");
  assert.equal(taskState(t("2027-05-13"), TODAY), "upcoming");
  assert.equal(taskState(t(null), TODAY), "no_date");
  // Done wins, even when the deadline has passed.
  assert.equal(taskState(t("2027-05-01", "2027-05-10T15:00:00Z"), TODAY), "done");
});

test("tasks: the deadline reads in plain words", () => {
  assert.equal(dueLabel(null, TODAY), "No deadline");
  assert.equal(dueLabel("2027-05-12", TODAY), "Due today");
  assert.equal(dueLabel("2027-05-13", TODAY), "Due tomorrow");
  assert.equal(dueLabel("2027-05-11", TODAY), "1 day late");
  assert.equal(dueLabel("2027-05-02", TODAY), "10 days late");
  assert.match(dueLabel("2027-05-21", TODAY), /^Due Fri\.?, May 21$/);
  assert.equal(daysBetween("2027-12-30", "2028-01-02"), 3);
  // Clocks change on 2027-03-14; a day is still a day.
  assert.equal(daysBetween("2027-03-13", "2027-03-15"), 2);
});

test("tasks: late first (longest late on top), then today, by deadline, no deadline, then done", () => {
  const list = [
    t(null, null, "2027-05-03T12:00:00Z", "no date, newer"),
    t("2027-05-20", null, undefined, "next week"),
    t("2027-05-12", null, undefined, "today"),
    t("2027-05-10", "2027-05-11T09:00:00Z", undefined, "done earlier"),
    t("2027-05-11", null, undefined, "1 day late"),
    t(null, null, "2027-05-02T12:00:00Z", "no date, older"),
    t("2027-05-01", null, undefined, "11 days late"),
    t(null, "2027-05-12T09:00:00Z", undefined, "done latest"),
    t("2027-05-14", null, undefined, "this week"),
  ];
  assert.deepEqual(sortTasks(list, TODAY).map((x) => x.title), [
    "11 days late", "1 day late", "today", "this week", "next week", "no date, older", "no date, newer", "done latest", "done earlier",
  ]);
  // Sorting does not change the list it was given.
  assert.equal(list[0].title, "no date, newer");
});

test("tasks: counts cover open tasks only", () => {
  const list = [t("2027-05-01"), t("2027-05-11"), t("2027-05-12"), t("2027-05-30"), t(null), t("2027-05-01", "2027-05-02T10:00:00Z")];
  assert.deepEqual(countTasks(list, TODAY), { open: 5, overdue: 2, today: 1 });
  assert.deepEqual(countTasks([], TODAY), { open: 0, overdue: 0, today: 0 });
});
