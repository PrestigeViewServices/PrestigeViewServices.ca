import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { PageHeader, Panel, adminBtn } from "@/components/admin/page-header";
import { BatchPicker, type BatchRow } from "@/components/admin/crm/batch-picker";
import { hint } from "@/components/admin/crm/styles";
import { clientName } from "@/lib/crm/client-shared";
import { billableByClient } from "@/lib/crm/invoices";
import { dayShort } from "@/lib/crm/schedule-shared";
import { requireCrm } from "@/lib/crm/access";

export const dynamic = "force-dynamic";
export const metadata = { title: "Batch invoicing" };

export default async function BatchInvoicePage() {
  await requireCrm();
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const groups = await billableByClient(db);
  const [clients, visits, fixed] = await Promise.all([
    db.customer.findMany({ where: { id: { in: groups.map((g) => g.customerId) } }, select: { id: true, firstName: true, lastName: true, companyName: true, kind: true } }),
    db.crmVisit.findMany({ where: { id: { in: groups.flatMap((g) => g.visitIds) } }, select: { customerId: true, date: true } }),
    db.crmInstallment.count({ where: { status: "scheduled" } }),
  ]);
  const rows: BatchRow[] = groups
    .map((g) => {
      const dates = visits.filter((v) => v.customerId === g.customerId && v.date).map((v) => v.date as string).sort();
      const c = clients.find((x) => x.id === g.customerId);
      return { customerId: g.customerId, name: c ? clientName(c) : "Client", visits: g.visits, subtotalCents: g.subtotalCents, firstDate: dates[0] ? dayShort(dates[0]) : "no date", lastDate: dates.length ? dayShort(dates[dates.length - 1]) : "no date" };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="space-y-5">
      <PageHeader title="Batch invoicing" description="Finished visits nobody has billed yet, one draft invoice per client" actions={<Link href="/admin/crm/invoices?show=draft" className={adminBtn.secondary}>Drafts</Link>} />
      <Panel title="Ready to invoice" subtitle={rows.length ? `${rows.length} client${rows.length === 1 ? "" : "s"}` : undefined}>
        {rows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-8 text-center">
            <CheckCircle2 className="h-8 w-8 text-emerald-400/70" />
            <p className="text-[14px] text-slate-300">All finished work has been invoiced.</p>
          </div>
        ) : (
          <BatchPicker rows={rows} />
        )}
        <p className={hint}>
          Only completed visits with a price on them, from jobs billed per visit. Fixed-price jobs are billed from the job&apos;s page or by their payment schedule
          {fixed ? ` (${fixed} scheduled payment${fixed === 1 ? "" : "s"} coming up)` : ""}. Drafts are never sent on their own: review each one and press Send.
        </p>
      </Panel>
    </div>
  );
}
