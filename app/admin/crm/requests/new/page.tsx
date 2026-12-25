import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { PageHeader, Panel, adminBtn } from "@/components/admin/page-header";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { RequestFields } from "@/components/admin/crm/request-fields";
import { hint, input, label } from "@/components/admin/crm/styles";
import { createRequestAction } from "@/app/admin/crm/quote-actions";
import { clientName } from "@/lib/crm/client-shared";
import { staffList } from "@/lib/crm/requests";
import { requireCrm } from "@/lib/crm/access";

export const dynamic = "force-dynamic";
export const metadata = { title: "New request" };

export default async function NewRequestPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCrm();
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const sp = await searchParams;
  const clientId = typeof sp.client === "string" ? sp.client : "";
  const [client, staff] = await Promise.all([
    clientId
      ? db.customer.findUnique({
          where: { id: clientId },
          select: { id: true, firstName: true, lastName: true, companyName: true, kind: true, properties: { where: { archivedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, streetAddress: true, street2: true, city: true } } },
        })
      : null,
    staffList(db),
  ]);
  if (clientId && !client) notFound();

  return (
    <div className="max-w-2xl space-y-5">
      <PageHeader
        title="New request"
        description={client ? `For ${clientName(client)}` : "Someone asked for work. Get it written down before it is forgotten."}
        actions={<Link href={client ? `/admin/crm/clients/${client.id}?tab=work` : "/admin/crm/requests"} className={adminBtn.secondary}>Cancel</Link>}
      />

      <ActionForm action={createRequestAction} className="space-y-5">
        {client ? (
          <input type="hidden" name="customerId" value={client.id} />
        ) : (
          <Panel title="Who is asking" subtitle="If their email or phone matches an existing client, the request goes on that client. No duplicates.">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="np-first" className={label}>First name</label>
                <input id="np-first" name="firstName" maxLength={60} autoComplete="off" className={input} />
              </div>
              <div>
                <label htmlFor="np-last" className={label}>Last name</label>
                <input id="np-last" name="lastName" maxLength={60} autoComplete="off" className={input} />
              </div>
              <div>
                <label htmlFor="np-phone" className={label}>Phone</label>
                <input id="np-phone" name="phone" type="tel" inputMode="tel" maxLength={40} autoComplete="off" className={input} />
              </div>
              <div>
                <label htmlFor="np-email" className={label}>Email</label>
                <input id="np-email" name="email" type="email" maxLength={200} autoComplete="off" className={input} />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="np-street" className={label}>Street address</label>
                <input id="np-street" name="streetAddress" maxLength={200} autoComplete="off" className={input} />
              </div>
              <div>
                <label htmlFor="np-city" className={label}>Town</label>
                <input id="np-city" name="city" maxLength={80} defaultValue="Petawawa" className={input} />
              </div>
              <div>
                <label htmlFor="np-postal" className={label}>Postal code</label>
                <input id="np-postal" name="postalCode" maxLength={20} autoComplete="off" className={input} />
              </div>
            </div>
            <p className={hint}>
              Already a client? <Link href="/admin/crm/clients" className="text-slate-300 underline">Find them</Link> and use &quot;New request&quot; on their page instead.
            </p>
          </Panel>
        )}

        <Panel title="The request">
          <RequestFields properties={client?.properties ?? []} staff={staff} />
        </Panel>

        <SubmitButton className={adminBtn.primary}>Save request</SubmitButton>
      </ActionForm>
    </div>
  );
}
