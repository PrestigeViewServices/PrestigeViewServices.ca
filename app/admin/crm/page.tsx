import Link from "next/link";
import { ArrowRight, MapPinOff, MessageSquareOff, Settings, UserPlus, Users } from "lucide-react";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { AutoRefresh } from "@/components/admin/game-plan/auto-refresh";
import { Badge, PageHeader, Panel, adminBtn } from "@/components/admin/page-header";
import { getCrmActor } from "@/lib/crm/access";
import { ago } from "@/lib/crm/format";
import { jobberImportStatus } from "@/lib/crm/jobber-import";
import { CRM_MODULES, LIVE_MODULES, MODULE_LABEL, moduleSources } from "@/lib/crm/settings";

export const dynamic = "force-dynamic";
export const metadata = { title: "CRM" };

export default async function CrmHomePage() {
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const actor = await getCrmActor();
  const owner = actor?.kind === "owner";

  const [active, leads, properties, noPin, noConsent, sources, importStatus, recent] = await Promise.all([
    db.customer.count({ where: { status: "active" } }),
    db.customer.count({ where: { status: "lead" } }),
    db.property.count({ where: { archivedAt: null } }),
    db.property.count({ where: { archivedAt: null, lat: null } }),
    db.customer.count({ where: { status: { not: "archived" }, smsConsent: "unknown", phone: { not: null } } }),
    moduleSources(db),
    jobberImportStatus(db),
    db.activityLog.findMany({
      where: { entityType: { in: ["Customer", "Property"] }, actorKind: { in: ["owner", "office"] } },
      orderBy: { createdAt: "desc" },
      take: 8,
      select: { id: true, entityType: true, entityId: true, summary: true, actorName: true, createdAt: true },
    }),
  ]);
  const last = importStatus.state;

  const tiles = [
    { label: "Active clients", value: active, href: "/admin/crm/clients?status=active", icon: Users },
    { label: "Leads", value: leads, href: "/admin/crm/clients?status=lead", icon: UserPlus },
    { label: "Properties with no map pin", value: noPin, href: "/admin/crm/clients?flag=nopin", icon: MapPinOff, warn: noPin > 0 },
    { label: "Text consent not asked", value: noConsent, href: "/admin/crm/clients?consent=unknown", icon: MessageSquareOff, warn: noConsent > 0 },
  ];

  return (
    <div className="space-y-6">
      <AutoRefresh seconds={30} />
      <PageHeader
        title="CRM"
        description={`${properties.toLocaleString("en-CA")} properties on file`}
        actions={
          <>
            {owner && (
              <Link href="/admin/crm/settings" className={adminBtn.secondary}>
                <Settings className="h-3.5 w-3.5" /> Settings
              </Link>
            )}
            <Link href="/admin/crm/clients" className={adminBtn.primary}>
              Clients <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((t) => (
          <Link key={t.label} href={t.href} className="rounded-xl border border-white/[0.07] bg-[#0E1322] p-4 transition-colors hover:bg-white/[0.03]">
            <t.icon className={`h-4 w-4 ${t.warn ? "text-amber-300" : "text-slate-500"}`} />
            <p className={`mt-2 text-[26px] font-semibold tabular-nums ${t.warn ? "text-amber-200" : "text-white"}`}>{t.value.toLocaleString("en-CA")}</p>
            <p className="text-[12.5px] text-slate-400">{t.label}</p>
          </Link>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Where things are run from" action={owner ? <Link href="/admin/crm/settings" className="text-[12px] text-slate-400 hover:text-white">Change</Link> : undefined}>
          <ul className="space-y-2">
            {CRM_MODULES.map((m) => (
              <li key={m} className="flex items-center justify-between gap-3 text-[13.5px]">
                <span className="text-slate-200">{MODULE_LABEL[m]}</span>
                {!LIVE_MODULES.includes(m) ? (
                  <Badge>Jobber · CRM version not built yet</Badge>
                ) : sources[m] === "crm" ? (
                  <Badge cls="border-emerald-400/30 bg-emerald-400/10 text-emerald-200">CRM</Badge>
                ) : (
                  <Badge cls="border-sky-400/30 bg-sky-400/10 text-sky-200">Jobber</Badge>
                )}
              </li>
            ))}
          </ul>
          <p className="mt-3 border-t border-white/[0.06] pt-3 text-[12.5px] text-slate-500">
            Jobber import: {last ? `${importStatus.label.toLowerCase()}${last.finishedAt ? `, ${ago(last.finishedAt)}` : ""}` : "not run yet"}
          </p>
        </Panel>

        <Panel title="Latest changes by the team">
          {recent.length === 0 ? (
            <p className="text-[13px] text-slate-500">Nothing yet.</p>
          ) : (
            <ul className="space-y-2.5">
              {recent.map((a) => (
                <li key={a.id} className="text-[13px]">
                  {a.entityType === "Customer" ? (
                    <Link href={`/admin/crm/clients/${a.entityId}?tab=activity`} className="text-slate-200 hover:text-white">{a.summary}</Link>
                  ) : (
                    <span className="text-slate-200">{a.summary}</span>
                  )}
                  <p className="text-[12px] text-slate-500">{a.actorName} · {ago(a.createdAt)}</p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
