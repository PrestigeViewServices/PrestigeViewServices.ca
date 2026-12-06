import { getDb, isDbReady, missingDbEnvVars } from "@/lib/db";
import { requireRole } from "@/lib/auth";
import { NotConfigured } from "@/components/admin/not-configured";
import { PageHeader, Panel, Badge } from "@/components/admin/page-header";
import { GamePlanTabs } from "@/components/admin/game-plan/tabs";

export const dynamic = "force-dynamic";

/** What the log covers, in the words the filter shows. */
const KINDS: Record<string, { label: string; types: string[] }> = {
  points: { label: "Points", types: ["PointEntry", "PointRule"] },
  plans: { label: "Game plans", types: ["GamePlan", "GamePlanStop", "Crew", "FieldLead", "FieldIssue"] },
  people: { label: "People and sign-in", types: ["CrewMember"] },
  settings: { label: "Settings", types: ["CrewSetting", "CrewSignIn"] },
};
const ALL = Object.values(KINDS).flatMap((k) => k.types);

const when = (d: Date) => d.toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Toronto" });
const WHO_CLS: Record<string, string> = {
  owner: "border-amber-500/30 bg-amber-500/10 text-amber-200",
  office: "border-sky-500/30 bg-sky-500/10 text-sky-200",
  crew: "border-emerald-500/30 bg-emerald-500/10 text-emerald-200",
};

/** Who changed what in Game Plan: points, plans, people, PINs and settings. Read-only. */
export default async function ActivityPage(props: { searchParams: Promise<{ kind?: string; q?: string }> }) {
  await requireRole(["ultimate_admin", "admin", "manager"]);
  if (!isDbReady()) {
    return <NotConfigured service="Database" reason="The activity log lives in Postgres." envVars={["DATABASE_URL"]} missing={missingDbEnvVars()} />;
  }
  const db = getDb()!;
  const sp = await props.searchParams;
  const kind = sp.kind && KINDS[sp.kind] ? sp.kind : "";
  const q = (sp.q ?? "").trim().slice(0, 60);
  const rows = await db.activityLog.findMany({
    where: {
      entityType: { in: kind ? KINDS[kind].types : ALL },
      ...(q ? { OR: [{ summary: { contains: q, mode: "insensitive" as const } }, { actorName: { contains: q, mode: "insensitive" as const } }] } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { id: true, createdAt: true, action: true, summary: true, actorName: true, actorKind: true },
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Activity"
        description="Every change to points, game plans, people, PINs and settings, with who made it. Nothing here can be edited or deleted."
        actions={
          <form className="flex flex-wrap items-center gap-2">
            <select id="act-kind" name="kind" defaultValue={kind} className="h-9 rounded-md border border-white/10 bg-[#0A0E18] px-2 text-sm text-white">
              <option value="">Everything</option>
              {Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
            <input id="act-q" name="q" defaultValue={q} placeholder="Search name or text" className="h-9 w-44 rounded-md border border-white/10 bg-[#0A0E18] px-2 text-sm text-white" />
            <button className="h-9 rounded-sm border border-white/[0.09] px-3 text-[13px] text-slate-300">Go</button>
          </form>
        }
      />
      <GamePlanTabs />
      <Panel title="Latest 200" bodyClassName="p-0">
        <ul className="divide-y divide-white/[0.05]">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-[13px]">
              <span className="w-32 shrink-0 text-[12px] tabular-nums text-slate-500">{when(r.createdAt)}</span>
              <Badge cls={WHO_CLS[r.actorKind ?? ""]}>{r.actorName ?? "System"}</Badge>
              <span className="min-w-0 flex-1 text-slate-200">{r.summary}</span>
            </li>
          ))}
          {rows.length === 0 && <li className="px-4 py-8 text-center text-[13px] text-slate-500">Nothing logged yet{q || kind ? " for that filter" : ""}.</li>}
        </ul>
      </Panel>
    </div>
  );
}
