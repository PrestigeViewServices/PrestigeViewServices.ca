import Link from "next/link";
import { Plus, Wrench } from "lucide-react";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { Badge, PageHeader, Panel, adminBtn, td, th } from "@/components/admin/page-header";
import { chip, chipOn } from "@/components/admin/crm/styles";
import { clientName } from "@/lib/crm/client-shared";
import { money } from "@/lib/crm/format";
import { CATEGORY_BADGE, torontoDay } from "@/lib/crm/quote-shared";
import { whoLabel } from "@/lib/crm/people-shared";
import { DIVISIONS, DIVISION_LABEL, JOB_BADGE, JOB_STATUS_LABEL, VISIT_OPEN, dayShort, recurrenceLabel } from "@/lib/crm/schedule-shared";
import { moduleSource } from "@/lib/crm/settings";
import { requireCrm } from "@/lib/crm/access";

export const dynamic = "force-dynamic";
export const metadata = { title: "Jobs" };

const TABS = [
  { key: "active", label: "Active" },
  { key: "recurring", label: "Repeating" },
  { key: "one_off", label: "One time" },
  { key: "unscheduled", label: "Needs scheduling" },
  { key: "completed", label: "Completed" },
  { key: "archived", label: "Archived" },
] as const;

export default async function JobsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCrm();
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const sp = await searchParams;
  const tab = TABS.some((t) => t.key === sp.tab) ? (sp.tab as (typeof TABS)[number]["key"]) : "active";
  const div = DIVISIONS.includes(sp.div as (typeof DIVISIONS)[number]) ? (sp.div as string) : "";
  const today = torontoDay();
  const unscheduledWhere = { status: "active", visits: { some: { OR: [{ date: null, status: "scheduled" }, { status: "skipped" }] } } };
  const where = {
    ...(tab === "active" ? { status: "active" } : tab === "recurring" ? { status: "active", kind: "recurring" } : tab === "one_off" ? { status: "active", kind: "one_off" } : tab === "unscheduled" ? unscheduledWhere : { status: tab }),
    ...(div ? { division: div } : {}),
  };

  const [rows, counts, needs, source] = await Promise.all([
    db.crmJob.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      take: 200,
      select: {
        id: true, number: true, title: true, status: true, division: true, kind: true, repeat: true, intervalDays: true, startDate: true, endDate: true, subtotalCents: true, billing: true,
        customer: { select: { firstName: true, lastName: true, companyName: true, kind: true } },
        crew: { select: { name: true } },
        assignees: true,
      },
    }),
    db.crmJob.groupBy({ by: ["status", "kind"], _count: true }),
    db.crmJob.count({ where: unscheduledWhere }),
    moduleSource(db, "jobs"),
  ]);
  const next = rows.length
    ? await db.crmVisit.groupBy({ by: ["jobId"], where: { jobId: { in: rows.map((r) => r.id) }, status: { in: VISIT_OPEN }, date: { gte: today } }, _min: { date: true } })
    : [];
  const nextBy = new Map(next.map((n) => [n.jobId, n._min.date]));
  const count = (f: (g: (typeof counts)[number]) => boolean) => counts.filter(f).reduce((a, g) => a + g._count, 0);
  const tabCount: Record<string, number> = {
    active: count((g) => g.status === "active"),
    recurring: count((g) => g.status === "active" && g.kind === "recurring"),
    one_off: count((g) => g.status === "active" && g.kind === "one_off"),
    unscheduled: needs,
    completed: count((g) => g.status === "completed"),
    archived: count((g) => g.status === "archived"),
  };
  const href = (t: string, d: string) => `/admin/crm/jobs?tab=${t}${d ? `&div=${d}` : ""}`;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Jobs"
        description="Work that is booked: one time jobs and repeating service. Each job makes the visits you see on the schedule."
        actions={
          <>
            <Link href="/admin/crm/tasks" className={adminBtn.secondary}>Tasks</Link>
            <Link href="/admin/crm/schedule" className={adminBtn.secondary}>Schedule</Link>
            <Link href="/admin/crm/routes" className={adminBtn.secondary}>Routes</Link>
            <Link href="/admin/crm/jobs/new" className={adminBtn.primary}><Plus className="h-4 w-4" /> New job</Link>
          </>
        }
      />
      {source === "jobber" && (
        <p className="rounded-lg border border-amber-400/20 bg-amber-400/[0.06] p-3 text-[12.5px] text-amber-100/90">
          Jobs and scheduling still run on Jobber. You can build jobs and a schedule here to try it, and send a day to the crew app when you
          choose to. Nothing here changes Jobber.
        </p>
      )}

      <nav aria-label="Job filters" className="flex gap-2 overflow-x-auto pb-1">
        {TABS.map((t) => (
          <Link key={t.key} href={href(t.key, div)} className={tab === t.key ? chipOn : chip}>
            {t.label} <span className="tabular-nums text-slate-400">{tabCount[t.key]}</span>
          </Link>
        ))}
      </nav>
      <nav aria-label="Filter by division" className="flex gap-2 overflow-x-auto pb-1">
        <Link href={href(tab, "")} className={!div ? chipOn : chip}>All divisions</Link>
        {DIVISIONS.map((d) => <Link key={d} href={href(tab, d)} className={div === d ? chipOn : chip}>{DIVISION_LABEL[d]}</Link>)}
      </nav>

      {rows.length === 0 ? (
        <Panel>
          <div className="flex flex-col items-center gap-2 py-8 text-center">
            <Wrench className="h-6 w-6 text-slate-600" />
            <p className="text-[14px] text-slate-300">No jobs here yet.</p>
            <p className="max-w-sm text-[12.5px] text-slate-500">Approve a quote and convert it, or start a job directly for a client.</p>
            <Link href="/admin/crm/jobs/new" className={`${adminBtn.primary} mt-2`}><Plus className="h-4 w-4" /> New job</Link>
          </div>
        </Panel>
      ) : (
        <>
          <ul className="space-y-2 md:hidden">
            {rows.map((j) => (
              <li key={j.id}>
                <Link href={`/admin/crm/jobs/${j.id}`} className="block rounded-xl border border-white/[0.07] bg-[#0E1322] p-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 text-[14.5px] font-semibold text-white">{clientName(j.customer)}</p>
                    <Badge cls={CATEGORY_BADGE[j.division] ?? CATEGORY_BADGE.other}>{DIVISION_LABEL[j.division as keyof typeof DIVISION_LABEL] ?? j.division}</Badge>
                  </div>
                  <p className="text-[13px] text-slate-300">#{j.number} · {j.title}</p>
                  <p className="mt-1 text-[12px] text-slate-500">{recurrenceLabel(j)}</p>
                  <div className="mt-1.5 flex items-center justify-between text-[12.5px]">
                    <span className={nextBy.get(j.id) ? "text-slate-300" : "text-amber-200"}>{nextBy.get(j.id) ? `Next: ${dayShort(nextBy.get(j.id)!)}` : j.status === "active" ? "No visit booked" : JOB_STATUS_LABEL[j.status]}</span>
                    <span className="tabular-nums text-slate-200">{money(j.subtotalCents)}{j.kind === "recurring" && j.billing === "per_visit" ? " a visit" : ""}</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
          <Panel className="hidden md:block" bodyClassName="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr>
                    <th className={th}>Job</th><th className={th}>Client</th><th className={th}>Division</th><th className={th}>Schedule</th><th className={th}>Crew or people</th><th className={th}>Next visit</th><th className={`${th} text-right`}>Before tax</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((j) => (
                    <tr key={j.id} className="border-t border-white/[0.05] hover:bg-white/[0.02]">
                      <td className={td}>
                        <Link href={`/admin/crm/jobs/${j.id}`} className="font-medium text-white hover:underline">#{j.number} · {j.title}</Link>
                        {j.status !== "active" && <span className="ml-2"><Badge cls={JOB_BADGE[j.status]}>{JOB_STATUS_LABEL[j.status]}</Badge></span>}
                      </td>
                      <td className={td}>{clientName(j.customer)}</td>
                      <td className={td}><Badge cls={CATEGORY_BADGE[j.division] ?? CATEGORY_BADGE.other}>{DIVISION_LABEL[j.division as keyof typeof DIVISION_LABEL] ?? j.division}</Badge></td>
                      <td className={`${td} text-slate-400`}>{recurrenceLabel(j)}</td>
                      <td className={td}>{whoLabel(j.crew?.name, j.assignees, "") || <span className="text-slate-500">None</span>}</td>
                      <td className={td}>{nextBy.get(j.id) ? dayShort(nextBy.get(j.id)!) : j.status === "active" ? <span className="text-amber-200">Not booked</span> : <span className="text-slate-500">n/a</span>}</td>
                      <td className={`${td} text-right tabular-nums`}>{money(j.subtotalCents)}{j.kind === "recurring" && j.billing === "per_visit" ? <span className="text-slate-500"> / visit</span> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}
