import Link from "next/link";
import { FileText, Plus } from "lucide-react";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { AutoRefresh } from "@/components/admin/game-plan/auto-refresh";
import { Badge, PageHeader, Panel, adminBtn, td, th } from "@/components/admin/page-header";
import { chip, chipOn } from "@/components/admin/crm/styles";
import { clientName } from "@/lib/crm/client-shared";
import { ago, money } from "@/lib/crm/format";
import { QUOTE_BADGE, QUOTE_STATUSES, QUOTE_STATUS_LABEL, isExpired, type QuoteStatus } from "@/lib/crm/quote-shared";
import { moduleSource } from "@/lib/crm/settings";
import { requireCrm } from "@/lib/crm/access";

export const dynamic = "force-dynamic";
export const metadata = { title: "Quotes" };

const WAITING: QuoteStatus[] = ["sent", "viewed"];

export default async function QuotesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCrm();
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const sp = await searchParams;
  const raw = typeof sp.status === "string" ? sp.status : "open";
  const status = ["open", "waiting", "all"].includes(raw) || QUOTE_STATUSES.includes(raw as QuoteStatus) ? raw : "open";
  const where =
    status === "open" ? { status: { notIn: ["converted", "archived"] } } : status === "waiting" ? { status: { in: WAITING } } : status === "all" ? {} : { status };

  const [rows, groups, source] = await Promise.all([
    db.crmQuote.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      take: 150,
      select: {
        id: true, number: true, title: true, status: true, totalCents: true, sentAt: true, viewedAt: true, updatedAt: true, validUntil: true, followUpCount: true,
        customer: { select: { firstName: true, lastName: true, companyName: true, kind: true } },
      },
    }),
    db.crmQuote.groupBy({ by: ["status"], _count: true, _sum: { totalCents: true } }),
    moduleSource(db, "quotes"),
  ]);
  const g = (s: string) => groups.find((x) => x.status === s);
  const count = (...ss: string[]) => ss.reduce((a, s) => a + (g(s)?._count ?? 0), 0);
  const sum = (...ss: string[]) => ss.reduce((a, s) => a + (g(s)?._sum.totalCents ?? 0), 0);
  const tabs = [
    { key: "open", label: "Open", count: count("draft", "sent", "viewed", "approved", "changes_requested") },
    { key: "draft", label: "Drafts", count: count("draft") },
    { key: "waiting", label: "Waiting on client", count: count("sent", "viewed") },
    { key: "changes_requested", label: "Changes requested", count: count("changes_requested") },
    { key: "approved", label: "Approved, not a job yet", count: count("approved") },
    { key: "converted", label: "Converted", count: count("converted") },
    { key: "archived", label: "Archived", count: count("archived") },
  ];
  const decided = count("approved", "converted");
  const sentEver = decided + count("sent", "viewed", "changes_requested");
  const stats = [
    { label: "Waiting on clients", value: money(sum("sent", "viewed")), sub: `${count("sent", "viewed")} quote${count("sent", "viewed") === 1 ? "" : "s"} out` },
    { label: "Approved, not a job yet", value: money(sum("approved")), sub: count("approved") ? "Convert these to jobs" : "Nothing waiting", warn: count("approved") > 0 },
    { label: "Changes requested", value: String(count("changes_requested")), sub: count("changes_requested") ? "A client is waiting on you" : "None", warn: count("changes_requested") > 0 },
    { label: "Won so far", value: sentEver ? `${Math.round((decided / sentEver) * 100)}%` : "n/a", sub: `${decided} of ${sentEver} sent quotes` },
  ];

  return (
    <div className="space-y-5">
      <AutoRefresh seconds={20} />
      <PageHeader
        title="Quotes"
        description="Build it, send it, and see the moment the client opens or approves it"
        actions={
          <Link href="/admin/crm/quotes/new" className={adminBtn.primary}>
            <Plus className="h-3.5 w-3.5" /> New quote
          </Link>
        }
      />

      {source === "jobber" && (
        <p className="rounded-lg border border-sky-400/20 bg-sky-400/[0.06] p-3 text-[12.5px] text-sky-100/90">
          Quotes are still run from Jobber. You can build and send quotes here to try it, but every message stays in test (it goes to the
          owner, not the client) until an owner switches Quotes to the CRM in CRM Settings.
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="rounded-xl border border-white/[0.07] bg-[#0E1322] p-3">
            <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{s.label}</p>
            <p className={`mt-1 text-[20px] font-semibold tabular-nums ${s.warn ? "text-amber-300" : "text-white"}`}>{s.value}</p>
            <p className="mt-0.5 truncate text-[11.5px] text-slate-500">{s.sub}</p>
          </div>
        ))}
      </div>

      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {tabs.map((t) => (
          <Link key={t.key} href={t.key === "open" ? "/admin/crm/quotes" : `/admin/crm/quotes?status=${t.key}`} className={status === t.key ? chipOn : chip}>
            {t.label} <span className="tabular-nums opacity-70">{t.count}</span>
          </Link>
        ))}
      </div>

      {rows.length === 0 ? (
        <Panel>
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <FileText className="h-8 w-8 text-slate-600" />
            <p className="text-[14px] text-slate-300">No quotes here.</p>
            <p className="max-w-md text-[13px] text-slate-500">Start one from a request, from a client&apos;s page, or with New quote.</p>
          </div>
        </Panel>
      ) : (
        <>
          <ul className="space-y-2 md:hidden">
            {rows.map((q) => (
              <li key={q.id}>
                <Link href={`/admin/crm/quotes/${q.id}`} className="block rounded-xl border border-white/[0.07] bg-[#0E1322] p-3 active:bg-white/[0.04]">
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 truncate text-[15px] font-semibold text-white">{clientName(q.customer)}</p>
                    <p className="shrink-0 text-[15px] font-semibold tabular-nums text-white">{money(q.totalCents)}</p>
                  </div>
                  <p className="mt-0.5 truncate text-[13px] text-slate-300">#{q.number} {q.title}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <Badge cls={QUOTE_BADGE[q.status]}>{QUOTE_STATUS_LABEL[q.status as QuoteStatus] ?? q.status}</Badge>
                    {WAITING.includes(q.status as QuoteStatus) && isExpired(q.validUntil) && <Badge cls="border-rose-400/30 bg-rose-400/10 text-rose-200">Expired</Badge>}
                    <span className="text-[12px] text-slate-500">{q.sentAt ? `sent ${ago(q.sentAt)}` : `edited ${ago(q.updatedAt)}`}</span>
                  </div>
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
                    <th className={th}>Quote</th>
                    <th className={th + " text-right"}>Total</th>
                    <th className={th}>Status</th>
                    <th className={th}>Sent</th>
                    <th className={th}>Opened</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {rows.map((q) => (
                    <tr key={q.id} className="hover:bg-white/[0.02]">
                      <td className={td + " tabular-nums text-slate-500"}>{q.number}</td>
                      <td className={td}>
                        <Link href={`/admin/crm/quotes/${q.id}`} className="font-medium text-white hover:text-primary">{clientName(q.customer)}</Link>
                      </td>
                      <td className={td + " max-w-[300px] truncate text-slate-300"}>{q.title}</td>
                      <td className={td + " text-right font-medium tabular-nums text-white"}>{money(q.totalCents)}</td>
                      <td className={td}>
                        <Badge cls={QUOTE_BADGE[q.status]}>{QUOTE_STATUS_LABEL[q.status as QuoteStatus] ?? q.status}</Badge>
                        {WAITING.includes(q.status as QuoteStatus) && isExpired(q.validUntil) && <Badge cls="ml-1 border-rose-400/30 bg-rose-400/10 text-rose-200">Expired</Badge>}
                      </td>
                      <td className={td + " whitespace-nowrap text-slate-400"}>
                        {q.sentAt ? ago(q.sentAt) : <span className="text-slate-600">not sent</span>}
                        {q.followUpCount > 0 && <p className="text-[12px] text-slate-500">{q.followUpCount} follow-up{q.followUpCount === 1 ? "" : "s"}</p>}
                      </td>
                      <td className={td + " whitespace-nowrap text-slate-400"}>{q.viewedAt ? ago(q.viewedAt) : <span className="text-slate-600">not yet</span>}</td>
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
