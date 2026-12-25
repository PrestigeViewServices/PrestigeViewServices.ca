import Link from "next/link";
import { Banknote } from "lucide-react";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { PageHeader, Panel, adminBtn, td, th } from "@/components/admin/page-header";
import { chip, chipOn } from "@/components/admin/crm/styles";
import { clientName } from "@/lib/crm/client-shared";
import { day, dayTime, money } from "@/lib/crm/format";
import { METHOD_LABEL } from "@/lib/crm/invoice-shared";
import { torontoDay } from "@/lib/crm/quote-shared";
import { addDays, monthLabel, monthStart } from "@/lib/crm/schedule-shared";
import { requireCrm } from "@/lib/crm/access";

export const dynamic = "force-dynamic";
export const metadata = { title: "Payments" };

const SHOWS = ["money", "refunds", "credit", "all"] as const;
type Show = (typeof SHOWS)[number];

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCrm();
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const sp = await searchParams;
  const show: Show = SHOWS.includes(sp.show as Show) ? (sp.show as Show) : "money";
  const where = show === "money" ? { method: { not: "credit" }, amountCents: { gt: 0 } } : show === "refunds" ? { amountCents: { lt: 0 } } : show === "credit" ? { method: "credit" } : {};
  const today = torontoDay();
  // Toronto is 4 or 5 hours behind UTC; 05:00Z is midnight or 1 a.m. there, close enough for a month total.
  const from = new Date(`${monthStart(today)}T05:00:00Z`);
  const from30 = new Date(`${addDays(today, -30)}T05:00:00Z`);
  const [rows, month, byMethod] = await Promise.all([
    db.crmPayment.findMany({
      where,
      orderBy: { receivedAt: "desc" },
      take: 200,
      select: { id: true, amountCents: true, appliedCents: true, method: true, reference: true, note: true, receivedAt: true, createdByName: true, refundOfId: true, customer: { select: { id: true, firstName: true, lastName: true, companyName: true, kind: true } }, invoice: { select: { id: true, number: true } } },
    }),
    // Real money only: "client credit used" rows move nothing, refunds count against the month.
    db.crmPayment.aggregate({ where: { method: { not: "credit" }, receivedAt: { gte: from } }, _sum: { amountCents: true }, _count: true }),
    db.crmPayment.groupBy({ by: ["method"], where: { method: { not: "credit" }, receivedAt: { gte: from30 } }, _sum: { amountCents: true } }),
  ]);
  const tabs: { key: Show; label: string }[] = [{ key: "money", label: "Money in" }, { key: "refunds", label: "Refunds" }, { key: "credit", label: "Credit used" }, { key: "all", label: "Everything" }];

  return (
    <div className="space-y-5">
      <PageHeader title="Payments" description="Every dollar received, refunded or taken from client credit" actions={<Link href="/admin/crm/invoices" className={adminBtn.secondary}>Invoices</Link>} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-white/[0.07] bg-[#0E1322] p-3">
          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Received in {monthLabel(today)}</p>
          <p className="mt-1 text-[20px] font-semibold tabular-nums text-white">{money(month._sum.amountCents ?? 0)}</p>
          <p className="mt-0.5 text-[11.5px] text-slate-500">After refunds</p>
        </div>
        {byMethod.sort((a, b) => (b._sum.amountCents ?? 0) - (a._sum.amountCents ?? 0)).slice(0, 3).map((m) => (
          <div key={m.method} className="rounded-xl border border-white/[0.07] bg-[#0E1322] p-3">
            <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{METHOD_LABEL[m.method] ?? m.method}</p>
            <p className="mt-1 text-[20px] font-semibold tabular-nums text-white">{money(m._sum.amountCents ?? 0)}</p>
            <p className="mt-0.5 text-[11.5px] text-slate-500">Last 30 days</p>
          </div>
        ))}
      </div>

      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {tabs.map((t) => <Link key={t.key} href={t.key === "money" ? "/admin/crm/payments" : `/admin/crm/payments?show=${t.key}`} className={show === t.key ? chipOn : chip}>{t.label}</Link>)}
      </div>

      {rows.length === 0 ? (
        <Panel>
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <Banknote className="h-8 w-8 text-slate-600" />
            <p className="text-[14px] text-slate-300">Nothing here yet.</p>
            <p className="max-w-md text-[13px] text-slate-500">Record e-transfers, cash and cheques on an invoice. Card payments record themselves.</p>
          </div>
        </Panel>
      ) : (
        <>
          <ul className="space-y-2 md:hidden">
            {rows.map((p) => (
              <li key={p.id} className="rounded-xl border border-white/[0.07] bg-[#0E1322] p-3">
                <div className="flex items-start justify-between gap-2">
                  <Link href={`/admin/crm/clients/${p.customer.id}`} className="min-w-0 truncate text-[15px] font-semibold text-white">{clientName(p.customer)}</Link>
                  <p className={`shrink-0 text-[15px] font-semibold tabular-nums ${p.amountCents < 0 ? "text-rose-300" : "text-emerald-300"}`}>{money(p.amountCents)}</p>
                </div>
                <p className="mt-0.5 text-[13px] text-slate-300">{p.amountCents < 0 ? "Refund" : METHOD_LABEL[p.method] ?? p.method}{p.reference ? ` · ${p.reference}` : ""}</p>
                <p className="mt-0.5 text-[12px] text-slate-500">
                  {p.method === "card" ? dayTime(p.receivedAt) : day(p.receivedAt)}
                  {p.invoice ? <> · <Link href={`/admin/crm/invoices/${p.invoice.id}`} className="text-slate-300 underline decoration-white/20 underline-offset-2">Invoice #{p.invoice.number}</Link></> : " · client credit"}
                </p>
              </li>
            ))}
          </ul>
          <Panel className="hidden md:block" bodyClassName="p-0">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="border-b border-white/[0.06]">
                  <tr>
                    <th className={th}>Received</th>
                    <th className={th}>Client</th>
                    <th className={th}>Invoice</th>
                    <th className={th}>How</th>
                    <th className={th}>Reference</th>
                    <th className={th}>Recorded by</th>
                    <th className={th + " text-right"}>Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {rows.map((p) => (
                    <tr key={p.id} className="hover:bg-white/[0.02]">
                      <td className={td + " whitespace-nowrap text-slate-400"}>{p.method === "card" ? dayTime(p.receivedAt) : day(p.receivedAt)}</td>
                      <td className={td}><Link href={`/admin/crm/clients/${p.customer.id}`} className="font-medium text-white hover:text-primary">{clientName(p.customer)}</Link></td>
                      <td className={td}>{p.invoice ? <Link href={`/admin/crm/invoices/${p.invoice.id}`} className="text-slate-200 hover:text-white">#{p.invoice.number}</Link> : <span className="text-slate-500">Client credit</span>}</td>
                      <td className={td + " text-slate-300"}>{p.amountCents < 0 ? "Refund" : METHOD_LABEL[p.method] ?? p.method}</td>
                      <td className={td + " max-w-[220px] truncate text-slate-400"}>{p.reference ?? p.note ?? ""}</td>
                      <td className={td + " text-slate-400"}>{p.createdByName ?? ""}</td>
                      <td className={td + ` text-right font-medium tabular-nums ${p.amountCents < 0 ? "text-rose-300" : "text-emerald-300"}`}>{money(p.amountCents)}</td>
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
