import Link from "next/link";
import { Search } from "lucide-react";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { PageHeader, Panel, adminBtn } from "@/components/admin/page-header";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { input } from "@/components/admin/crm/styles";
import { createQuoteAction } from "@/app/admin/crm/quote-actions";
import { clientName, clientWhere, parseClientFilters } from "@/lib/crm/client-shared";
import { oneLineAddress } from "@/lib/crm/format";
import { requireCrm } from "@/lib/crm/access";

export const dynamic = "force-dynamic";
export const metadata = { title: "New quote" };

/** Pick who the quote is for. Quotes always belong to a client, so there are no orphans to clean up later. */
export default async function NewQuotePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCrm();
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 80) : "";
  const clients = await db.customer.findMany({
    where: clientWhere({ ...parseClientFilters({ q }), status: "current" }),
    orderBy: q ? [{ lastName: "asc" }, { firstName: "asc" }] : { updatedAt: "desc" },
    take: 25,
    select: {
      id: true, firstName: true, lastName: true, companyName: true, kind: true, phone: true,
      properties: { where: { archivedAt: null }, orderBy: { createdAt: "asc" }, take: 1, select: { streetAddress: true, street2: true, city: true } },
    },
  });

  return (
    <div className="max-w-2xl space-y-5">
      <PageHeader title="New quote" description="Who is it for?" actions={<Link href="/admin/crm/quotes" className={adminBtn.secondary}>Cancel</Link>} />

      <form method="get" className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input name="q" defaultValue={q} placeholder="Name, phone, email or address" aria-label="Find a client" className={input + " pl-9"} autoFocus />
        </div>
        <button type="submit" className={adminBtn.secondary + " h-10"}>Find</button>
      </form>

      <Panel title={q ? `Matches for "${q}"` : "Recently updated clients"} bodyClassName="p-0">
        {clients.length === 0 ? (
          <div className="p-4 text-[13px] text-slate-400">
            Nobody matches. <Link href="/admin/crm/requests/new" className="text-slate-200 underline">Enter them as a new request</Link> and start the quote from there.
          </div>
        ) : (
          <ul className="divide-y divide-white/[0.05]">
            {clients.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-[14px] font-medium text-white">{clientName(c)}</p>
                  <p className="truncate text-[12.5px] text-slate-500">{c.properties[0] ? oneLineAddress(c.properties[0]) : c.phone ?? "No property on file"}</p>
                </div>
                <ActionForm action={createQuoteAction} quiet className="shrink-0">
                  <input type="hidden" name="customerId" value={c.id} />
                  <SubmitButton className={adminBtn.primary}>Quote</SubmitButton>
                </ActionForm>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
