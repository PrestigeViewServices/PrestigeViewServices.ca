import { dayTime } from "@/lib/crm/format";

type Row = { id: string; action: string; summary: string | null; actorName: string | null; actorKind: string | null; createdAt: Date };

/** Who changed what, newest first. Blue dot: system. Green: the client. */
export function ActivityList({ rows }: { rows: Row[] }) {
  if (rows.length === 0) return <p className="text-[13px] text-slate-500">Nothing logged yet.</p>;
  return (
    <ol className="space-y-3">
      {rows.map((a) => (
        <li key={a.id} className="flex gap-3">
          <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${a.actorKind === "system" ? "bg-sky-400" : a.actorKind === "client" ? "bg-emerald-400" : "bg-primary"}`} />
          <div className="min-w-0">
            <p className="break-words text-[13.5px] text-slate-200">{a.summary ?? a.action}</p>
            <p className="text-[12px] text-slate-500">
              {a.actorName ?? "System"} · {dayTime(a.createdAt)}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
