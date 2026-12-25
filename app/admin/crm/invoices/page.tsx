import Link from "next/link";
import { Layers, Receipt } from "lucide-react";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { AutoRefresh } from "@/components/admin/game-plan/auto-refresh";
import { Badge, PageHeader, Panel, adminBtn, td, th } from "@/components/admin/page-header";
import { chip, chipOn } from "@/components/admin/crm/styles";
import { clientName } from "@/lib/crm/client-shared";
import { money } from "@/lib/crm/format";
import { INVOICE_BADGE, INVOICE_LABEL, INVOICE_OPEN, invoiceView } from "@/lib/crm/invoice-shared";
import { billableByClient, receivables } from "@/lib/crm/invoices";
import { torontoDay } from "@/lib/crm/quote-shared";
import { dayShort } from "@/lib/crm/schedule-shared";
import { moduleSource } from "@/lib/crm/settings";
import { requireCrm } from "@/lib/crm/access";

export const dynamic = "force-dynamic";
export const metadata = { title: "Invoices" };

const SHOWS = ["open", "draft", "overdue", "paid", "void", "all"] as const;
type Show = (typeof SHOWS)[number];

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCrm();
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const sp = await searchParams;
  const show: Show = SHOWS.includes(sp.show as Show) ? (sp.show as Show) : "open";
  const today = torontoDay();
  const where =
    show === "open" ? { status: { in: INVOICE_OPEN } }
    : show === "overdue" ? { status: { in: INVOICE_OPEN }, dueDate: { lt: today } }
    : show === "all" ? {}
    : { status: show };

  const [rows, groups, r, waiting, source] = await Promise.all([
    db.crmInvoice.findMany({
      where,
      orderBy: show === "open" || show === "overdue" ? [{ dueDate: "asc" }, { number: "asc" }] : { number: "desc" },
      take: 200,
      select: { id: true, number: true, title: true, kind: true, status: true, totalCents: true, paidCents: true, issueDate: true, dueDate: true, viewedAt: true, customer: { select: { firstName: true, lastName: true, companyName: true, kind: true } } },
    }),
    db.crmInvoice.groupBy({ by: ["status"], _count: true }),
    receivables(db, today),
    billableByClient(db),
    moduleSource(db, "invoices"),
  ]);
  const count = (...ss: string[]) => ss.reduce((a, s) => a + (groups.find((g) => g.status === s)?._count ?? 0), 0);
  const tabs: { key: Show; label: string; count: number }[] = [
    { key: "open", label: "Awaiting payment", count: r.openCount },
    { key: "overdue", label: "Past due", count: r.overdueCount },
    { key: "draft", label: "Drafts", count: count("draft") },
    { key: "paid", label: "Paid", count: count("paid") },
    { key: "void", label: "Void", count: count("void") },
    { key: "all", label: "All", count: count("draft", "sent", "partial", "paid", "void") },
  ];
  const waitingCents = waiting.reduce((a, w) => a + w.subtotalCents, 0);
  const stats = [
    { label: "Owed to you", value: money(r.openCents), sub: `${r.openCount} invoice${r.openCount === 1 ? "" : "s"} out` },
    { label: "Past due", value: money(r.overdueCents), sub: r.overdueCount ? `${r.overdueCount} to chase` : "Nothing late", warn: r.overdueCount > 0 },
    { label: "Done, not invoiced", value: money(waitingCents), sub: waiting.length ? `${waiting.length} client${waiting.length === 1 ? "" : "s"} waiting` : "All caught up", warn: waiting.length > 0, href: "/admin/crm/invoices/batch" },
    { label: "Drafts to send", value: String(r.draftCount), sub: r.draftCount ? "Review and send" : "None", warn: r.draftCount > 0, href: "/admin/crm/invoices?show=draft" },
  ];

  return (
    <div className="space-y-5">
      <AutoRefresh seconds={30} />
      <PageHeader
        title="Invoices"
        description="Bill finished work, see who owes what, and record what comes in"
        actions={
          <>
            <Link href="/admin/crm/payments" className={adminBtn.secondary}>Payments</Link>
            <Link href="/admin/crm/invoices/batch" className={adminBtn.primary}><Layers className="h-3.5 w-3.5" /> Batch invoice{waiting.length ? ` (${waiting.length})` : ""}</Link>
          </>
        }
      />

      {source === "jobber" && (
        <p className="rounded-lg border border-sky-400/20 bg-sky-400/[0.06] p-3 text-[12.5px] text-sky-100/90">
          Invoicing is still run from Jobber. You can build invoices here to try it, but every invoice email or text stays a test (it goes to the
          owner, not the client) until an owner switches Invoices to the CRM in CRM Settings. Do not bill the same work in both places.
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((s) => {
          const body = (
            <>
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{s.label}</p>
              <p className={`mt-1 text-[20px] font-semibold tabular-nums ${s.warn ? "text-amber-300" : "text-white"}`}>{s.value}</p>
              <p className="mt-0.5 truncate text-[11.5px] text-slate-500">{s.sub}</p>
            </>
          );
          const cls = "block rounded-xl border border-white/[0.07] bg-[#0E1322] p-3";
          return s.href ? <Link key={s.label} href={s.href} className={`${cls} hover:bg-white/[0.03]`}>{body}</Link> : <div key={s.label} className={cls}>{body}</div>;
        })}
      </div>

      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {tabs.map((t) => (
          <Link key={t.key} href={t.key === "open" ? "/admin/crm/invoices" : `/admin/crm/invoices?show=${t.key}`} className={show === t.key ? chipOn : chip}>
            {t.label} <span className="tabular-nums opacity-70">{t.count}</span>
          </Link>
        ))}
      </div>

      {rows.length === 0 ? (
        <Panel>
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <Receipt className="h-8 w-8 text-slate-600" />
            <p className="text-[14px] text-slate-300">No invoices here.</p>
            <p className="max-w-md text-[13px] text-slate-500">Invoice finished work with Batch invoice, from a job&apos;s page, or start a blank one from a client&apos;s page.</p>
          </div>
        </Panel>
      ) : (
        <>
          <ul className="space-y-2 md:hidden">
            {rows.map((i) => {
              const view = invoiceView(i, today);
              return (
                <li key={i.id}>
                  <Link href={`/admin/crm/invoices/${i.id}`} className="block rounded-xl border border-white/[0.07] bg-[#0E1322] p-3 active:bg-white/[0.04]">
                    <div className="flex items-start justify-between gap-2">
                      <p className="min-w-0 truncate text-[15px] font-semibold text-white">{clientName(i.customer)}</p>
                      <p className="shrink-0 text-[15px] font-semibold tabular-nums text-white">{money(INVOICE_OPEN.includes(i.status) ? i.totalCents - i.paidCents : i.totalCents)}</p>
                    </div>
                    <p className="mt-0.5 truncate text-[13px] text-slate-300">#{i.number} {i.title}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <Badge cls={INVOICE_BADGE[view]}>{INVOICE_LABEL[view]}</Badge>
                      {i.kind === "deposit" && <Badge cls="border-violet-400/30 bg-violet-400/10 text-violet-200">Deposit</Badge>}
                      <span className="text-[12px] text-slate-500">{i.dueDate ? `due ${dayShort(i.dueDate)}` : "no due date"}</span>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>

          <Panel className="hidden md:block" bodyClassName="p-0">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="border-b border-white/[0.06]">
                  <tr>
                    <th className={th}>#</th>
                    <th className={th}>Client</th>
                    <th className={th}>Invoice</th>
                    <th className={th + " text-right"}>Total</th>
                    <th className={th + " text-right"}>Balance</th>
                    <th className={th}>Status</th>
                    <th className={th}>Due</th>
                    <th className={th}>Opened</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {rows.map((i) => {
                    const view = invoiceView(i, today);
                    const owed = INVOICE_OPEN.includes(i.status) ? i.totalCents - i.paidCents : 0;
                    return (
                      <tr key={i.id} className="hover:bg-white/[0.02]">
                        <td className={td + " tabular-nums text-slate-500"}>{i.number}</td>
                        <td className={td}><Link href={`/admin/crm/invoices/${i.id}`} className="font-medium text-white hover:text-primary">{clientName(i.customer)}</Link></td>
                        <td className={td + " max-w-[280px] truncate text-slate-300"}>{i.title}{i.kind === "deposit" && <Badge cls="ml-1.5 border-violet-400/30 bg-violet-400/10 text-violet-200">Deposit</Badge>}</td>
                        <td className={td + " text-right tabular-nums text-slate-300"}>{money(i.totalCents)}</td>
                        <td className={td + " text-right font-medium tabular-nums text-white"}>{owed ? money(owed) : <span className="text-slate-600">0</span>}</td>
                        <td className={td}><Badge cls={INVOICE_BADGE[view]}>{INVOICE_LABEL[view]}</Badge></td>
                        <td className={td + " whitespace-nowrap text-slate-400"}>{i.dueDate ? dayShort(i.dueDate) : <span className="text-slate-600">none</span>}</td>
                        <td className={td + " whitespace-nowrap text-slate-400"}>{i.viewedAt ? "Yes" : i.status === "draft" ? "" : <span className="text-slate-600">not yet</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}
