import Link from "next/link";
import { Inbox, Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { AutoRefresh } from "@/components/admin/game-plan/auto-refresh";
import { Badge, PageHeader, Panel, adminBtn, td, th } from "@/components/admin/page-header";
import { chip, chipOn } from "@/components/admin/crm/styles";
import { clientName } from "@/lib/crm/client-shared";
import { ago, dayTime, oneLineAddress } from "@/lib/crm/format";
import { REQUEST_BADGE, REQUEST_SOURCE_LABEL, REQUEST_STATUSES, REQUEST_STATUS_LABEL, type RequestStatus } from "@/lib/crm/quote-shared";
import { moduleSource } from "@/lib/crm/settings";
import { requireCrm } from "@/lib/crm/access";

export const dynamic = "force-dynamic";
export const metadata = { title: "Requests" };

const OPEN: RequestStatus[] = ["new", "assessment_scheduled"];

export default async function RequestsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCrm();
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const sp = await searchParams;
  const raw = typeof sp.status === "string" ? sp.status : "open";
  const status = raw === "all" || REQUEST_STATUSES.includes(raw as RequestStatus) ? raw : "open";
  const where = status === "open" ? { status: { in: OPEN } } : status === "all" ? {} : { status };

  const [rows, counts, source] = await Promise.all([
    db.crmRequest.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
      take: 150,
      include: {
        customer: { select: { id: true, firstName: true, lastName: true, companyName: true, kind: true, phone: true } },
        property: { select: { streetAddress: true, street2: true, city: true } },
        _count: { select: { quotes: true } },
      },
    }),
    db.crmRequest.groupBy({ by: ["status"], _count: true }),
    moduleSource(db, "requests"),
  ]);
  const n = (s: string) => counts.find((c) => c.status === s)?._count ?? 0;
  const tabs = [
    { key: "open", label: "Open", count: n("new") + n("assessment_scheduled") },
    ...REQUEST_STATUSES.map((s) => ({ key: s as string, label: REQUEST_STATUS_LABEL[s], count: n(s) })),
    { key: "all", label: "All", count: counts.reduce((a, c) => a + c._count, 0) },
  ];

  return (
    <div className="space-y-5">
      <AutoRefresh seconds={20} />
      <PageHeader
        title="Requests"
        description="Everyone who has asked for work, until it is quoted or closed"
        actions={
          <Link href="/admin/crm/requests/new" className={adminBtn.primary}>
            <Plus className="h-3.5 w-3.5" /> New request
          </Link>
        }
      />

      {source === "jobber" && (
        <p className="rounded-lg border border-sky-400/20 bg-sky-400/[0.06] p-3 text-[12.5px] text-sky-100/90">
          Requests are still run from Jobber, so the website form does not land here yet. You can enter requests by hand to try this out.
          An owner switches it over in CRM Settings.
        </p>
      )}

      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {tabs.map((t) => (
          <Link key={t.key} href={t.key === "open" ? "/admin/crm/requests" : `/admin/crm/requests?status=${t.key}`} className={status === t.key ? chipOn : chip}>
            {t.label} <span className="tabular-nums opacity-70">{t.count}</span>
          </Link>
        ))}
      </div>

      {rows.length === 0 ? (
        <Panel>
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <Inbox className="h-8 w-8 text-slate-600" />
            <p className="text-[14px] text-slate-300">{status === "open" ? "No open requests. Nothing is waiting on you." : "Nothing here."}</p>
          </div>
        </Panel>
      ) : (
        <>
          <ul className="space-y-2 md:hidden">
            {rows.map((r) => (
              <li key={r.id}>
                <Link href={`/admin/crm/requests/${r.id}`} className="block rounded-xl border border-white/[0.07] bg-[#0E1322] p-3 active:bg-white/[0.04]">
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 truncate text-[15px] font-semibold text-white">{clientName(r.customer)}</p>
                    <Badge cls={REQUEST_BADGE[r.status]}>{REQUEST_STATUS_LABEL[r.status as RequestStatus] ?? r.status}</Badge>
                  </div>
                  <p className="mt-0.5 truncate text-[13px] text-slate-300">{r.title}</p>
                  <p className="mt-0.5 truncate text-[12.5px] text-slate-500">
                    #{r.number} · {ago(r.createdAt)} · {REQUEST_SOURCE_LABEL[r.source] ?? r.source}
                    {r.assignedName ? ` · ${r.assignedName}` : " · unassigned"}
                  </p>
                  {r.assessmentAt && <p className="mt-0.5 text-[12.5px] text-sky-200">Assessment {dayTime(r.assessmentAt)}</p>}
                </Link>
              </li>
            ))}
          </ul>

          <Panel className="hidden md:block" bodyClassName="p-0">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="border-b border-white/[0.06]">
                  <tr>
                    <th className={th}>#</th>
                    <th className={th}>Client</th>
                    <th className={th}>Request</th>
                    <th className={th}>Came in</th>
                    <th className={th}>Assigned</th>
                    <th className={th}>Assessment</th>
                    <th className={th}>Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {rows.map((r) => (
                    <tr key={r.id} className="hover:bg-white/[0.02]">
                      <td className={td + " tabular-nums text-slate-500"}>{r.number}</td>
                      <td className={td}>
                        <Link href={`/admin/crm/requests/${r.id}`} className="font-medium text-white hover:text-primary">{clientName(r.customer)}</Link>
                        {r.property && <p className="text-[12px] text-slate-500">{oneLineAddress(r.property)}</p>}
                      </td>
                      <td className={td + " max-w-[280px] truncate text-slate-300"}>{r.title}</td>
                      <td className={td + " whitespace-nowrap text-slate-400"}>
                        {ago(r.createdAt)}
                        <p className="text-[12px] text-slate-500">{REQUEST_SOURCE_LABEL[r.source] ?? r.source}</p>
                      </td>
                      <td className={td + " text-slate-300"}>{r.assignedName ?? <span className="text-amber-300">Nobody</span>}</td>
                      <td className={td + " whitespace-nowrap text-slate-300"}>{r.assessmentAt ? dayTime(r.assessmentAt) : <span className="text-slate-600">none</span>}</td>
                      <td className={td}>
                        <Badge cls={REQUEST_BADGE[r.status]}>{REQUEST_STATUS_LABEL[r.status as RequestStatus] ?? r.status}</Badge>
                        {r._count.quotes > 0 && <span className="ml-1.5 text-[11.5px] text-slate-500">{r._count.quotes} quote{r._count.quotes === 1 ? "" : "s"}</span>}
                      </td>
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
