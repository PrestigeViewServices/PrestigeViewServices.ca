import { z } from "zod";

/**
 * Client tasks: the rules that need no database. PURE, usable from server
 * and client code.
 *
 * A task is a to-do on a client's file ("call back about the fence", "drop
 * off the snow stakes"). It is not billable work: that is a job, which makes
 * visits and invoices. A task has a title, an optional deadline, an optional
 * person, and is either open or done.
 */

export const TASK_TITLE_MAX = 140;
export const TASK_DETAILS_MAX = 2000;

const ymd = /^\d{4}-\d{2}-\d{2}$/;

/** True for a real calendar day written "YYYY-MM-DD" (2027-02-30 is not one). */
export function isRealDay(v: string): boolean {
  if (!ymd.test(v)) return false;
  const d = new Date(`${v}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export const taskInputSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Say what needs doing")
    .max(TASK_TITLE_MAX, `Keep the task under ${TASK_TITLE_MAX} characters`),
  details: z.string().trim().max(TASK_DETAILS_MAX, `Keep the details under ${TASK_DETAILS_MAX} characters`).default(""),
  dueOn: z
    .string()
    .trim()
    .default("")
    .refine((v) => !v || isRealDay(v), "Pick a real date"),
  propertyId: z.string().trim().default(""),
  assignedEmail: z.string().trim().default(""),
});
export type TaskInput = z.infer<typeof taskInputSchema>;

export type TaskState = "done" | "overdue" | "today" | "upcoming" | "no_date";

type Datable = { dueOn: string | null; doneAt: Date | string | null };

/** Where a task stands on `today` ("YYYY-MM-DD" in business time). */
export function taskState(t: Datable, today: string): TaskState {
  if (t.doneAt) return "done";
  if (!t.dueOn) return "no_date";
  if (t.dueOn < today) return "overdue";
  return t.dueOn === today ? "today" : "upcoming";
}

export const TASK_STATE_LABEL: Record<TaskState, string> = {
  done: "Done",
  overdue: "Overdue",
  today: "Due today",
  upcoming: "Coming up",
  no_date: "No deadline",
};

export const TASK_BADGE: Record<TaskState, string> = {
  done: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200",
  overdue: "border-rose-400/30 bg-rose-400/10 text-rose-200",
  today: "border-amber-400/30 bg-amber-400/10 text-amber-200",
  upcoming: "border-sky-400/30 bg-sky-400/10 text-sky-200",
  no_date: "border-white/10 bg-white/[0.04] text-slate-400",
};

/** Whole days from `from` to `to`, both "YYYY-MM-DD". Negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  const a = Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1, Number(from.slice(8, 10)));
  const b = Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1, Number(to.slice(8, 10)));
  return Math.round((b - a) / 86_400_000);
}

const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });

/** "Due today", "Due tomorrow", "3 days late", "Due Fri, Dec 18", or "No deadline". */
export function dueLabel(dueOn: string | null, today: string): string {
  if (!dueOn) return "No deadline";
  const n = daysBetween(today, dueOn);
  if (n === 0) return "Due today";
  if (n === 1) return "Due tomorrow";
  if (n === -1) return "1 day late";
  if (n < 0) return `${-n} days late`;
  return `Due ${dayFmt.format(new Date(`${dueOn}T00:00:00.000Z`))}`;
}

const RANK: Record<TaskState, number> = { overdue: 0, today: 1, upcoming: 2, no_date: 3, done: 4 };

/**
 * The order a list reads in: late first (longest late on top), then today,
 * then by deadline, then tasks with no deadline (oldest first), then done
 * (most recently finished first).
 */
export function sortTasks<T extends Datable & { createdAt: Date | string }>(tasks: readonly T[], today: string): T[] {
  const time = (v: Date | string | null) => (v ? new Date(v).getTime() : 0);
  return [...tasks].sort((a, b) => {
    const ra = RANK[taskState(a, today)];
    const rb = RANK[taskState(b, today)];
    if (ra !== rb) return ra - rb;
    if (a.doneAt && b.doneAt) return time(b.doneAt) - time(a.doneAt);
    if (a.dueOn && b.dueOn && a.dueOn !== b.dueOn) return a.dueOn.localeCompare(b.dueOn);
    return time(a.createdAt) - time(b.createdAt);
  });
}

export type TaskCounts = { open: number; overdue: number; today: number };

export function countTasks(tasks: readonly Datable[], today: string): TaskCounts {
  const out: TaskCounts = { open: 0, overdue: 0, today: 0 };
  for (const t of tasks) {
    const st = taskState(t, today);
    if (st === "done") continue;
    out.open += 1;
    if (st === "overdue") out.overdue += 1;
    if (st === "today") out.today += 1;
  }
  return out;
}
