import Link from "next/link";
import { ListTodo } from "lucide-react";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { PageHeader, Panel, adminBtn } from "@/components/admin/page-header";
import { TaskList } from "@/components/admin/crm/task-list";
import { chip, chipOn } from "@/components/admin/crm/styles";
import { getCrmActor, requireCrm } from "@/lib/crm/access";
import { clientName } from "@/lib/crm/client-shared";
import { torontoDay } from "@/lib/crm/quote-shared";
import { countTasks, sortTasks, taskState, type TaskState } from "@/lib/crm/task-shared";
import { allTasks } from "@/lib/crm/tasks";

export const dynamic = "force-dynamic";
export const metadata = { title: "Tasks" };

const VIEWS = [
  { key: "open", label: "To do" },
  { key: "done", label: "Done" },
] as const;

/** Open tasks read top to bottom in the order they need attention. */
const GROUPS: { state: TaskState; title: string }[] = [
  { state: "overdue", title: "Late" },
  { state: "today", title: "Due today" },
  { state: "upcoming", title: "Coming up" },
  { state: "no_date", title: "No deadline" },
];

export default async function TasksPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCrm();
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const sp = await searchParams;
  const view = sp.view === "done" ? "done" : "open";
  const actor = await getCrmActor();
  const mine = sp.who === "me" && !!actor?.email;
  const today = torontoDay();

  const rows = (await allTasks(db, view, mine ? actor!.email! : "")).map((t) => ({ ...t, clientLabel: clientName(t.customer) }));
  const sorted = sortTasks(rows, today);
  const counts = countTasks(rows, today);
  const href = (v: string, who: boolean) => `/admin/crm/tasks${v === "open" && !who ? "" : `?view=${v}${who ? "&who=me" : ""}`}`;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Tasks"
        description="To-dos on client files: call backs, drop-offs, checks. Tick one off when it is done. Paid work is a job, not a task."
        actions={
          <>
            <Link href="/admin/crm/jobs" className={adminBtn.secondary}>Jobs</Link>
            <Link href="/admin/crm/clients" className={adminBtn.primary}>Pick a client to add a task</Link>
          </>
        }
      />

      <nav aria-label="Task filters" className="flex flex-wrap gap-2">
        {VIEWS.map((v) => (
          <Link key={v.key} href={href(v.key, mine)} className={view === v.key ? chipOn : chip}>
            {v.label}
            {v.key === "open" && view === "open" && <span className="tabular-nums text-slate-400">{counts.open}</span>}
          </Link>
        ))}
        {actor?.email && (
          <>
            <span className="mx-1 hidden h-8 w-px bg-white/10 sm:block" aria-hidden />
            <Link href={href(view, false)} className={!mine ? chipOn : chip}>Everyone</Link>
            <Link href={href(view, true)} className={mine ? chipOn : chip}>Mine</Link>
          </>
        )}
      </nav>

      {sorted.length === 0 ? (
        <Panel>
          <div className="flex flex-col items-center gap-2 py-8 text-center">
            <ListTodo className="h-6 w-6 text-slate-600" />
            <p className="text-[14px] text-slate-300">{view === "open" ? (mine ? "Nothing on your list." : "Nothing to do.") : "No finished tasks yet."}</p>
            <p className="max-w-sm text-[12.5px] text-slate-500">Open a client and press New task. It shows here and on that client&apos;s file.</p>
            <Link href="/admin/crm/clients" className={`${adminBtn.primary} mt-2`}>Clients</Link>
          </div>
        </Panel>
      ) : view === "done" ? (
        <Panel title="Done" subtitle={`Last ${sorted.length}`}>
          <TaskList tasks={sorted} today={today} empty="" client />
        </Panel>
      ) : (
        GROUPS.map((g) => {
          const list = sorted.filter((t) => taskState(t, today) === g.state);
          return list.length === 0 ? null : (
            <Panel key={g.state} title={g.title} subtitle={`${list.length} task${list.length === 1 ? "" : "s"}`} className={g.state === "overdue" ? "border-rose-400/25" : undefined}>
              <TaskList tasks={list} today={today} empty="" client />
            </Panel>
          );
        })
      )}
    </div>
  );
}
