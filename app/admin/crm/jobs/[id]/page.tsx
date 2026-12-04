import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { Badge, PageHeader, Panel, adminBtn } from "@/components/admin/page-header";
import { ActivityList } from "@/components/admin/crm/activity-list";
import { getCrmActor } from "@/lib/crm/access";
import { activityFor } from "@/lib/crm/activity";
import { clientName } from "@/lib/crm/client-shared";
import { day, mapsLink, money, oneLineAddress } from "@/lib/crm/format";
import { lineCostCents, lineTotalCents } from "@/lib/crm/quote-math";

export const dynamic = "force-dynamic";
export const metadata = { title: "Job" };

/** A job as created from an approved quote. Scheduling, visits and time tracking arrive with Phase 3. */
export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const { id } = await params;
  const job = await db.crmJob.findUnique({
    where: { id },
    include: {
      customer: { select: { id: true, firstName: true, lastName: true, companyName: true, kind: true, phone: true } },
      property: true,
      quote: { select: { id: true, number: true, approvedName: true, approvedAt: true, depositCents: true } },
      lines: { orderBy: { sort: "asc" } },
    },
  });
  if (!job) notFound();
  const [actor, activity] = await Promise.all([getCrmActor(), activityFor(db, [{ entityType: "CrmJob", entityId: id }], 40)]);
  const owner = actor?.kind === "owner";
  const cost = job.lines.reduce((a, l) => a + lineCostCents(l), 0);

  return (
    <div className="max-w-4xl space-y-5">
      <PageHeader
        title={`Job #${job.number}`}
        meta={<Badge cls="border-emerald-400/30 bg-emerald-400/10 text-emerald-200">{job.status === "active" ? "Active" : job.status}</Badge>}
        description={
          <>
            <Link href={`/admin/crm/clients/${job.customer.id}`} className="text-slate-200 hover:text-white">{clientName(job.customer)}</Link>
            {` · created ${day(job.createdAt)}`}
          </>
        }
        actions={job.quote ? <Link href={`/admin/crm/quotes/${job.quote.id}`} className={adminBtn.secondary}>Quote #{job.quote.number}</Link> : undefined}
      />

      <p className="rounded-lg border border-sky-400/20 bg-sky-400/[0.06] p-3 text-[12.5px] text-sky-100/90">
        This job holds what the client approved. Scheduling it, sending it to a crew and tracking time come with the Jobs and Schedule
        phase. Until then, schedule the work in Jobber as you do today.
      </p>

      <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
        <Panel title={job.title} bodyClassName="p-0">
          <ul className="divide-y divide-white/[0.05]">
            {job.lines.map((l) => (
              <li key={l.id} className="flex items-start justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-[14px] font-medium text-white">{l.name}</p>
                  {l.description && <p className="whitespace-pre-wrap text-[12.5px] text-slate-400">{l.description}</p>}
                  <p className="text-[12px] text-slate-500">{l.qtyHundredths / 100} × {money(l.unitPriceCents)}{l.taxable ? "" : " · no HST"}</p>
                </div>
                <p className="shrink-0 text-[14px] font-semibold tabular-nums text-white">{money(lineTotalCents(l))}</p>
              </li>
            ))}
          </ul>
          <dl className="space-y-1 border-t border-white/[0.08] px-4 py-3 text-[14px]">
            <div className="flex justify-between"><dt className="text-slate-400">Before tax</dt><dd className="tabular-nums text-slate-100">{money(job.subtotalCents)}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-400">HST 13%</dt><dd className="tabular-nums text-slate-100">{money(job.taxCents)}</dd></div>
            <div className="flex items-baseline justify-between border-t border-white/[0.08] pt-2">
              <dt className="font-semibold text-white">Total</dt>
              <dd className="text-[20px] font-semibold tabular-nums text-white">{money(job.totalCents)}</dd>
            </div>
            {owner && cost > 0 && (
              <div className="flex justify-between text-[12.5px]"><dt className="text-slate-500">Expected gross profit</dt><dd className="tabular-nums text-emerald-300">{money(job.subtotalCents - cost)}</dd></div>
            )}
          </dl>
        </Panel>

        <div className="space-y-5">
          <Panel title="Where">
            {job.property ? (
              <a href={mapsLink(job.property)} target="_blank" rel="noreferrer" className="text-[13.5px] text-slate-200 hover:text-white">{oneLineAddress(job.property)}</a>
            ) : (
              <p className="text-[13px] text-amber-200">No property set on the quote.</p>
            )}
            {job.customer.phone && <a href={`tel:${job.customer.phone}`} className="mt-1 block text-[13px] text-slate-400 hover:text-white">{job.customer.phone}</a>}
          </Panel>
          {job.quote && (
            <Panel title="Approved">
              <p className="text-[13px] text-slate-300">{job.quote.approvedName ?? "Unknown"} · {day(job.quote.approvedAt)}</p>
              {job.quote.depositCents > 0 && <p className="mt-1 text-[13px] text-amber-200">Deposit due: {money(job.quote.depositCents)}</p>}
            </Panel>
          )}
          {job.notes && (
            <Panel title="Internal notes">
              <p className="whitespace-pre-wrap break-words text-[13px] text-slate-300">{job.notes}</p>
            </Panel>
          )}
          <Panel title="Activity">
            <ActivityList rows={activity} />
          </Panel>
        </div>
      </div>
    </div>
  );
}
