import Link from "next/link";
import { Check, RotateCcw, Trash2 } from "lucide-react";
import { Badge, adminBtn } from "@/components/admin/page-header";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { btnGhost, hint, input, label, textarea } from "@/components/admin/crm/styles";
import { addTaskAction, deleteTaskAction, saveTaskAction, taskDoneAction } from "@/app/admin/crm/task-actions";
import { day } from "@/lib/crm/format";
import { TASK_BADGE, TASK_DETAILS_MAX, TASK_TITLE_MAX, dueLabel, taskState } from "@/lib/crm/task-shared";

/**
 * Client tasks on screen: the add form, and a list where each task has one
 * big tick. Server components; the forms post to the task actions.
 */

export type TaskRowData = {
  id: string;
  customerId: string;
  title: string;
  details: string | null;
  dueOn: string | null;
  assignedEmail: string | null;
  assignedName: string | null;
  doneAt: Date | null;
  doneByName: string | null;
  createdByName: string | null;
  createdAt: Date;
  propertyId: string | null;
  property: { streetAddress: string; city: string } | null;
};
type Staff = { email: string; name: string };
type Prop = { id: string; streetAddress: string; city: string };

function TaskFields({ idPrefix, staff, properties, task }: { idPrefix: string; staff: Staff[]; properties: Prop[]; task?: TaskRowData }) {
  // A task tied to a property that has since been archived keeps that property in the list.
  const options = task?.propertyId && task.property && !properties.some((p) => p.id === task.propertyId) ? [...properties, { id: task.propertyId, ...task.property }] : properties;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <label htmlFor={`${idPrefix}-title`} className={label}>What needs doing</label>
        <input id={`${idPrefix}-title`} name="title" required maxLength={TASK_TITLE_MAX} defaultValue={task?.title ?? ""} placeholder="Call back about the fence quote" className={input} />
      </div>
      <div>
        <label htmlFor={`${idPrefix}-due`} className={label}>Deadline</label>
        <input id={`${idPrefix}-due`} name="dueOn" type="date" defaultValue={task?.dueOn ?? ""} className={input} />
        <p className={hint}>Leave empty if there is no deadline.</p>
      </div>
      <div>
        <label htmlFor={`${idPrefix}-who`} className={label}>Who does it</label>
        <select id={`${idPrefix}-who`} name="assignedEmail" defaultValue={task?.assignedEmail ?? ""} className={input}>
          <option value="">Anyone</option>
          {staff.map((p) => <option key={p.email} value={p.email}>{p.name}</option>)}
        </select>
      </div>
      {options.length > 1 ? (
        <div className="sm:col-span-2">
          <label htmlFor={`${idPrefix}-prop`} className={label}>Property</label>
          <select id={`${idPrefix}-prop`} name="propertyId" defaultValue={task?.propertyId ?? ""} className={input}>
            <option value="">Not tied to one property</option>
            {options.map((p) => <option key={p.id} value={p.id}>{p.streetAddress}, {p.city}</option>)}
          </select>
        </div>
      ) : (
        <input type="hidden" name="propertyId" value={task?.propertyId ?? ""} />
      )}
      <div className="sm:col-span-2">
        <label htmlFor={`${idPrefix}-details`} className={label}>Details (optional)</label>
        <textarea id={`${idPrefix}-details`} name="details" rows={2} maxLength={TASK_DETAILS_MAX} defaultValue={task?.details ?? ""} className={textarea} />
      </div>
    </div>
  );
}

export function TaskAddForm({ customerId, staff, properties }: { customerId: string; staff: Staff[]; properties: Prop[] }) {
  return (
    <ActionForm action={addTaskAction} resetOnOk>
      <input type="hidden" name="customerId" value={customerId} />
      <TaskFields idPrefix="task-new" staff={staff} properties={properties} />
      <div className="mt-4">
        <SubmitButton className={adminBtn.primary}>Add task</SubmitButton>
      </div>
    </ActionForm>
  );
}

/** The round tick. One tap finishes the task; on a finished task it puts it back. */
function Tick({ task }: { task: TaskRowData }) {
  const done = !!task.doneAt;
  return (
    <ActionForm action={taskDoneAction} quiet className="shrink-0">
      <input type="hidden" name="customerId" value={task.customerId} />
      <input type="hidden" name="taskId" value={task.id} />
      <input type="hidden" name="done" value={done ? "false" : "true"} />
      <SubmitButton
        className={
          done
            ? "inline-flex h-9 w-9 items-center justify-center rounded-full border border-emerald-400/40 bg-emerald-400/15 text-emerald-200 hover:bg-emerald-400/25"
            : "inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-white/[0.03] text-slate-500 hover:border-emerald-400/50 hover:text-emerald-200"
        }
      >
        {done ? <RotateCcw className="h-4 w-4" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />}
        <span className="sr-only">{done ? `Put "${task.title}" back on the list` : `Mark "${task.title}" done`}</span>
      </SubmitButton>
    </ActionForm>
  );
}

/**
 * A list of tasks. `client` adds the client's name with a link (the Tasks
 * page); `edit` adds the change and delete controls (the client's file).
 */
export function TaskList({
  tasks,
  today,
  empty,
  client,
  edit,
}: {
  tasks: (TaskRowData & { clientLabel?: string })[];
  today: string;
  empty: string;
  client?: boolean;
  edit?: { staff: Staff[]; properties: Prop[] };
}) {
  if (tasks.length === 0) return <p className="text-[13px] text-slate-500">{empty}</p>;
  return (
    <ul className="divide-y divide-white/[0.05]">
      {tasks.map((t) => {
        const st = taskState(t, today);
        return (
          <li key={t.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
            <Tick task={t} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                <p className={`min-w-0 text-[14px] ${t.doneAt ? "text-slate-500 line-through" : "text-slate-100"}`}>{t.title}</p>
                <Badge cls={TASK_BADGE[st]}>{t.doneAt ? `Done ${day(t.doneAt)}` : dueLabel(t.dueOn, today)}</Badge>
              </div>
              <p className="mt-0.5 flex flex-wrap gap-x-3 text-[12px] text-slate-500">
                {client && t.clientLabel && (
                  <Link href={`/admin/crm/clients/${t.customerId}?tab=tasks`} className="font-medium text-slate-300 hover:text-white">{t.clientLabel}</Link>
                )}
                <span>{t.assignedName ? `For ${t.assignedName}` : "For anyone"}</span>
                {t.property && <span>{t.property.streetAddress}, {t.property.city}</span>}
                {t.doneAt ? <span>Finished by {t.doneByName ?? "someone"}</span> : <span>Added {day(t.createdAt)}{t.createdByName ? ` by ${t.createdByName}` : ""}</span>}
              </p>
              {t.details && <p className="mt-1 whitespace-pre-wrap text-[13px] text-slate-400">{t.details}</p>}
              {edit && (
                <details className="mt-1.5">
                  <summary className="cursor-pointer text-[12px] font-medium text-slate-400 hover:text-white">Change or delete</summary>
                  <ActionForm action={saveTaskAction} className="mt-3">
                    <input type="hidden" name="customerId" value={t.customerId} />
                    <input type="hidden" name="taskId" value={t.id} />
                    <TaskFields idPrefix={`task-${t.id}`} staff={edit.staff} properties={edit.properties} task={t} />
                    <div className="mt-3">
                      <SubmitButton className={adminBtn.secondary}>Save task</SubmitButton>
                    </div>
                  </ActionForm>
                  <ActionForm action={deleteTaskAction} confirm="Delete this task? This cannot be undone." quiet className="mt-2">
                    <input type="hidden" name="customerId" value={t.customerId} />
                    <input type="hidden" name="taskId" value={t.id} />
                    <SubmitButton className={btnGhost}><Trash2 className="h-3.5 w-3.5" /> Delete task</SubmitButton>
                  </ActionForm>
                </details>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
