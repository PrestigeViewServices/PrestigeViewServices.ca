import Link from "next/link";
import { Download, MapPinOff, Plus, Upload, Users } from "lucide-react";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { AutoRefresh } from "@/components/admin/game-plan/auto-refresh";
import { Badge, PageHeader, Panel, adminBtn, td, th } from "@/components/admin/page-header";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { ClientFilterBar } from "@/components/admin/crm/client-filter-bar";
import { STATUS_BADGE, btnGhost, chip, chipOn, input } from "@/components/admin/crm/styles";
import { deleteViewAction, saveViewAction } from "@/app/admin/crm/actions";
import { getCrmActor, requireCrm } from "@/lib/crm/access";
import {
  CLIENT_PAGE_SIZE,
  STATUS_LABEL,
  clientFiltersToQuery,
  clientName,
  clientOrderBy,
  clientWhere,
  hasActiveFilters,
  parseClientFilters,
  type ClientStatus,
} from "@/lib/crm/client-shared";
import { oneLineAddress } from "@/lib/crm/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Clients" };

const BUILT_IN_VIEWS = [
  { name: "Leads", query: "status=lead" },
  { name: "No map pin", query: "flag=nopin" },
  { name: "Text consent not asked", query: "consent=unknown" },
  { name: "Commercial", query: "kind=commercial" },
];

export default async function ClientsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCrm();
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const actor = await getCrmActor();
  const owner = actor?.kind === "owner";

  const filters = parseClientFilters(await searchParams);
  const where = clientWhere(filters);
  const [total, clients, views, towns, tagRows, sources] = await Promise.all([
    db.customer.count({ where }),
    db.customer.findMany({
      where,
      orderBy: clientOrderBy(filters),
      skip: (filters.page - 1) * CLIENT_PAGE_SIZE,
      take: CLIENT_PAGE_SIZE,
      select: {
        id: true,
        kind: true,
        firstName: true,
        lastName: true,
        companyName: true,
        email: true,
        phone: true,
        status: true,
        tags: true,
        jobberClientId: true,
        properties: {
          where: { archivedAt: null },
          orderBy: { createdAt: "asc" },
          select: { streetAddress: true, street2: true, city: true, lat: true },
        },
      },
    }),
    db.crmSavedView.findMany({ where: { scope: "clients" }, orderBy: { name: "asc" } }),
    db.property.groupBy({ by: ["city"], where: { archivedAt: null }, _count: true, orderBy: { _count: { city: "desc" } }, take: 40 }),
    db.$queryRaw<{ tag: string }[]>`SELECT DISTINCT unnest("tags") AS tag FROM "Customer" ORDER BY 1 LIMIT 200`,
    db.customer.groupBy({ by: ["leadSource"], where: { leadSource: { not: null } }, _count: true, orderBy: { _count: { leadSource: "desc" } }, take: 40 }),
  ]);

  const currentQuery = clientFiltersToQuery(filters, { page: 1 });
  const filtered = hasActiveFilters(filters);
  const pages = Math.max(1, Math.ceil(total / CLIENT_PAGE_SIZE));
  const pageHref = (p: number) => `/admin/crm/clients?${clientFiltersToQuery(filters, { page: p })}`;
  const activeCount = (["status", "kind", "city", "tag", "source", "consent", "flag"] as const).filter(
    (k) => filters[k] !== "" && !(k === "status" && filters.status === "current")
  ).length;

  return (
    <div className="space-y-5">
      <AutoRefresh seconds={20} />
      <PageHeader
        title="Clients"
        description={`${total.toLocaleString("en-CA")} ${filtered ? "match" : total === 1 ? "client" : "clients"}`}
        actions={
          <>
            {owner && (
              <>
                <a href={`/api/admin/crm/clients/export?${currentQuery}`} className={adminBtn.secondary}>
                  <Download className="h-3.5 w-3.5" /> Export
                </a>
                <Link href="/admin/crm/clients/import" className={adminBtn.secondary}>
                  <Upload className="h-3.5 w-3.5" /> Import
                </Link>
              </>
            )}
            <Link href="/admin/crm/clients/new" className={adminBtn.primary}>
              <Plus className="h-3.5 w-3.5" /> New client
            </Link>
          </>
        }
      />

      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        <Link href="/admin/crm/clients" className={filtered ? chip : chipOn}>All current</Link>
        {BUILT_IN_VIEWS.map((v) => (
          <Link key={v.query} href={`/admin/crm/clients?${v.query}`} className={currentQuery === v.query ? chipOn : chip}>
            {v.name}
          </Link>
        ))}
        {views.map((v) => (
          <Link key={v.id} href={`/admin/crm/clients?${v.query}`} className={currentQuery === v.query ? chipOn : chip}>
            {v.name}
          </Link>
        ))}
      </div>

      <ClientFilterBar
        towns={towns.map((t) => t.city).filter(Boolean)}
        tags={tagRows.map((t) => t.tag)}
        sources={sources.map((s) => s.leadSource ?? "").filter(Boolean)}
        activeCount={activeCount}
      />

      {filtered && (
        <div className="flex flex-wrap items-end gap-3 rounded-xl border border-white/[0.07] bg-[#0E1322] p-3">
          {views.some((v) => v.query === currentQuery) ? (
            <ActionForm action={deleteViewAction} confirm="Delete this saved view?" quiet>
              <input type="hidden" name="viewId" value={views.find((v) => v.query === currentQuery)!.id} />
              <SubmitButton className={btnGhost}>Delete this saved view</SubmitButton>
            </ActionForm>
          ) : (
            <ActionForm action={saveViewAction} className="min-w-0 flex-1" resetOnOk>
              <input type="hidden" name="query" value={currentQuery} />
              <div className="flex gap-2">
                <input name="name" placeholder="Name this view, e.g. Pembroke weekly mows" maxLength={40} className={input} aria-label="View name" />
                <SubmitButton className={adminBtn.secondary + " shrink-0"}>Save view</SubmitButton>
              </div>
            </ActionForm>
          )}
          <Link href="/admin/crm/clients" className={btnGhost}>Clear filters</Link>
        </div>
      )}

      {clients.length === 0 ? (
        <Panel>
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <Users className="h-8 w-8 text-slate-600" />
            <p className="text-[14px] text-slate-300">{filtered ? "No clients match that search." : "No clients yet."}</p>
            {!filtered && (
              <p className="max-w-md text-[13px] text-slate-500">
                Add one by hand, import a CSV, or run the Jobber import from CRM Settings to bring everyone across.
              </p>
            )}
          </div>
        </Panel>
      ) : (
        <>
          {/* Phones: cards */}
          <ul className="space-y-2 md:hidden">
            {clients.map((c) => {
              const first = c.properties[0];
              return (
                <li key={c.id}>
                  <Link href={`/admin/crm/clients/${c.id}`} className="block rounded-xl border border-white/[0.07] bg-[#0E1322] p-3 active:bg-white/[0.04]">
                    <div className="flex items-start justify-between gap-2">
                      <p className="min-w-0 truncate text-[15px] font-semibold text-white">{clientName(c)}</p>
                      <Badge cls={STATUS_BADGE[c.status]}>{STATUS_LABEL[c.status as ClientStatus] ?? c.status}</Badge>
                    </div>
                    <p className="mt-0.5 truncate text-[13px] text-slate-400">
                      {first ? oneLineAddress(first) : "No property on file"}
                      {c.properties.length > 1 && ` +${c.properties.length - 1}`}
                    </p>
                    <p className="mt-0.5 truncate text-[12.5px] text-slate-500">{[c.phone, c.email].filter(Boolean).join("  ·  ") || "No contact details"}</p>
                  </Link>
                </li>
              );
            })}
          </ul>

          {/* Laptops: table */}
          <Panel className="hidden md:block" bodyClassName="p-0">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="border-b border-white/[0.06]">
                  <tr>
                    <th className={th}>Client</th>
                    <th className={th}>Phone</th>
                    <th className={th}>Email</th>
                    <th className={th}>Property</th>
                    <th className={th}>Tags</th>
                    <th className={th}>Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {clients.map((c) => {
                    const first = c.properties[0];
                    const noPin = c.properties.some((p) => p.lat === null);
                    return (
                      <tr key={c.id} className="hover:bg-white/[0.02]">
                        <td className={td}>
                          <Link href={`/admin/crm/clients/${c.id}`} className="font-medium text-white hover:text-primary">
                            {clientName(c)}
                          </Link>
                          {c.kind === "commercial" && c.companyName && (c.firstName !== c.companyName) && (
                            <p className="text-[12px] text-slate-500">{[c.firstName, c.lastName].filter(Boolean).join(" ")}</p>
                          )}
                        </td>
                        <td className={td + " whitespace-nowrap text-slate-300"}>{c.phone ? <a href={`tel:${c.phone}`} className="hover:text-white">{c.phone}</a> : <span className="text-slate-600">none</span>}</td>
                        <td className={td + " max-w-[220px] truncate text-slate-300"}>{c.email ?? <span className="text-slate-600">none</span>}</td>
                        <td className={td + " text-slate-300"}>
                          {first ? oneLineAddress(first) : <span className="text-slate-600">none</span>}
                          {c.properties.length > 1 && <span className="text-slate-500"> +{c.properties.length - 1}</span>}
                          {noPin && <MapPinOff className="ml-1.5 inline h-3.5 w-3.5 text-amber-300" aria-label="A property has no map pin" />}
                        </td>
                        <td className={td}>
                          <div className="flex max-w-[220px] flex-wrap gap-1">
                            {c.tags.slice(0, 3).map((t) => (
                              <Badge key={t}>{t}</Badge>
                            ))}
                            {c.tags.length > 3 && <span className="text-[11px] text-slate-500">+{c.tags.length - 3}</span>}
                          </div>
                        </td>
                        <td className={td}>
                          <Badge cls={STATUS_BADGE[c.status]}>{STATUS_LABEL[c.status as ClientStatus] ?? c.status}</Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Panel>

          {pages > 1 && (
            <nav className="flex items-center justify-between text-[13px] text-slate-400" aria-label="Pages">
              {filters.page > 1 ? <Link href={pageHref(filters.page - 1)} className={adminBtn.secondary}>Previous</Link> : <span />}
              <span>
                Page {filters.page} of {pages}
              </span>
              {filters.page < pages ? <Link href={pageHref(filters.page + 1)} className={adminBtn.secondary}>Next</Link> : <span />}
            </nav>
          )}
        </>
      )}
    </div>
  );
}
