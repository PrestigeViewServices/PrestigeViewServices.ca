import Link from "next/link";
import { notFound } from "next/navigation";
import { FileText, MapPin, Phone } from "lucide-react";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { AutoRefresh } from "@/components/admin/game-plan/auto-refresh";
import { Badge, PageHeader, Panel, adminBtn } from "@/components/admin/page-header";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { ActivityList } from "@/components/admin/crm/activity-list";
import { RequestFields } from "@/components/admin/crm/request-fields";
import { btnGhost } from "@/components/admin/crm/styles";
import { createQuoteAction, setRequestStatusAction, updateRequestAction } from "@/app/admin/crm/quote-actions";
import { activityFor } from "@/lib/crm/activity";
import { clientName } from "@/lib/crm/client-shared";
import { dateToTorontoLocal, dayTime, mapsLink, money, oneLineAddress } from "@/lib/crm/format";
import { QUOTE_BADGE, QUOTE_STATUS_LABEL, REQUEST_BADGE, REQUEST_SOURCE_LABEL, REQUEST_STATUS_LABEL, type QuoteStatus, type RequestStatus } from "@/lib/crm/quote-shared";
import { staffList } from "@/lib/crm/requests";
import { requireCrm } from "@/lib/crm/access";

export const dynamic = "force-dynamic";
export const metadata = { title: "Request" };

export default async function RequestPage({ params }: { params: Promise<{ id: string }> }) {
  await requireCrm();
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const { id } = await params;
  const r = await db.crmRequest.findUnique({
    where: { id },
    include: {
      customer: {
        select: {
          id: true, firstName: true, lastName: true, companyName: true, kind: true, phone: true, email: true,
          properties: { where: { archivedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, streetAddress: true, street2: true, city: true } },
        },
      },
      property: true,
      quotes: { orderBy: { createdAt: "desc" }, select: { id: true, number: true, title: true, status: true, totalCents: true, createdAt: true } },
    },
  });
  if (!r) notFound();
  const [staff, activity] = await Promise.all([staffList(db), activityFor(db, [{ entityType: "CrmRequest", entityId: id }], 60)]);
  const status = r.status as RequestStatus;
  const closed = status === "archived" || status === "converted";

  return (
    <div className="max-w-5xl space-y-5">
      <AutoRefresh seconds={30} />
      <PageHeader
        title={`Request #${r.number}`}
        meta={<Badge cls={REQUEST_BADGE[r.status]}>{REQUEST_STATUS_LABEL[status] ?? r.status}</Badge>}
        description={
          <>
            <Link href={`/admin/crm/clients/${r.customer.id}`} className="text-slate-200 hover:text-white">{clientName(r.customer)}</Link>
            {" · "}{REQUEST_SOURCE_LABEL[r.source] ?? r.source} · {dayTime(r.createdAt)}
          </>
        }
        actions={<Link href="/admin/crm/requests" className={adminBtn.secondary}>All requests</Link>}
      />

      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <div className="space-y-5">
          <Panel title="The request">
            <ActionForm action={updateRequestAction}>
              <input type="hidden" name="id" value={r.id} />
              <RequestFields
                initial={{
                  title: r.title,
                  details: r.details,
                  services: r.services,
                  source: r.source,
                  propertyId: r.propertyId,
                  assignedEmail: r.assignedEmail,
                  assessmentAt: dateToTorontoLocal(r.assessmentAt),
                }}
                properties={r.customer.properties}
                staff={staff}
              />
              <SubmitButton className={adminBtn.primary + " mt-4"}>Save changes</SubmitButton>
            </ActionForm>
          </Panel>

          <Panel title="Activity" subtitle="Who changed what, newest first">
            <ActivityList rows={activity} />
          </Panel>
        </div>

        <div className="space-y-5">
          <Panel title="Next step">
            <ActionForm action={createQuoteAction} quiet>
              <input type="hidden" name="customerId" value={r.customer.id} />
              <input type="hidden" name="requestId" value={r.id} />
              <input type="hidden" name="propertyId" value={r.propertyId ?? ""} />
              <input type="hidden" name="title" value={r.title} />
              <SubmitButton className={adminBtn.primary + " w-full justify-center"}>
                <FileText className="h-3.5 w-3.5" /> {r.quotes.length ? "Start another quote" : "Start a quote"}
              </SubmitButton>
            </ActionForm>
            <div className="mt-3 flex flex-wrap gap-1 border-t border-white/[0.06] pt-3">
              {closed ? (
                <ActionForm action={setRequestStatusAction} quiet>
                  <input type="hidden" name="id" value={r.id} />
                  <input type="hidden" name="status" value="new" />
                  <SubmitButton className={btnGhost}>Reopen</SubmitButton>
                </ActionForm>
              ) : (
                <ActionForm action={setRequestStatusAction} confirm="Archive this request? Use this when the work is not going ahead." quiet>
                  <input type="hidden" name="id" value={r.id} />
                  <input type="hidden" name="status" value="archived" />
                  <SubmitButton className={btnGhost}>Archive (not going ahead)</SubmitButton>
                </ActionForm>
              )}
            </div>
          </Panel>

          <Panel title="Quotes for this request">
            {r.quotes.length === 0 ? (
              <p className="text-[13px] text-slate-500">None yet.</p>
            ) : (
              <ul className="divide-y divide-white/[0.05]">
                {r.quotes.map((q) => (
                  <li key={q.id} className="py-2.5 first:pt-0 last:pb-0">
                    <Link href={`/admin/crm/quotes/${q.id}`} className="flex items-center justify-between gap-2 text-[13.5px] text-slate-200 hover:text-white">
                      <span className="min-w-0 truncate">#{q.number} {q.title}</span>
                      <span className="shrink-0 tabular-nums">{money(q.totalCents)}</span>
                    </Link>
                    <Badge cls={QUOTE_BADGE[q.status]}>{QUOTE_STATUS_LABEL[q.status as QuoteStatus] ?? q.status}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Client">
            <p className="text-[14px] font-medium text-white">{clientName(r.customer)}</p>
            <div className="mt-2 space-y-1.5 text-[13px]">
              {r.customer.phone && (
                <a href={`tel:${r.customer.phone}`} className="flex items-center gap-2 text-slate-300 hover:text-white">
                  <Phone className="h-3.5 w-3.5 text-slate-500" /> {r.customer.phone}
                </a>
              )}
              {r.customer.email && <p className="truncate text-slate-400">{r.customer.email}</p>}
              {r.property && (
                <a href={mapsLink(r.property)} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-slate-300 hover:text-white">
                  <MapPin className="h-3.5 w-3.5 text-slate-500" /> {oneLineAddress(r.property)}
                </a>
              )}
            </div>
            <Link href={`/admin/crm/clients/${r.customer.id}`} className={btnGhost + " mt-2 -ml-2"}>Open client</Link>
          </Panel>
        </div>
      </div>
    </div>
  );
}
