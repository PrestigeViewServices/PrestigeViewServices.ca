import Link from "next/link";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { Badge, PageHeader, Panel, adminBtn } from "@/components/admin/page-header";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { JobberImportPanel } from "@/components/admin/crm/jobber-import-panel";
import { OwnerOnly } from "@/components/admin/crm/owner-only";
import { input } from "@/components/admin/crm/styles";
import { setModuleSourceAction } from "@/app/admin/crm/actions";
import { getCrmActor } from "@/lib/crm/access";
import { dayTime } from "@/lib/crm/format";
import { jobberImportStatus } from "@/lib/crm/jobber-import";
import { CRM_MODULES, LIVE_MODULES, MODULE_HELP, MODULE_LABEL, moduleSources } from "@/lib/crm/settings";
import { jobberConnectionStatus } from "@/lib/jobber";

export const dynamic = "force-dynamic";
export const metadata = { title: "CRM settings" };

export default async function CrmSettingsPage() {
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const actor = await getCrmActor();
  if (actor?.kind !== "owner") return <OwnerOnly what="CRM settings" />;

  const [sources, status, connection, runs] = await Promise.all([
    moduleSources(db),
    jobberImportStatus(db),
    jobberConnectionStatus(db).catch(() => ({ connected: false })),
    db.crmSyncRun.findMany({ orderBy: { startedAt: "desc" }, take: 8 }),
  ]);

  return (
    <div className="max-w-4xl space-y-6">
      <PageHeader title="CRM settings" description="Where each part of the business is run from, and the Jobber import." />

      <Panel title="Who runs what" subtitle="Jobber stays in charge of each module until you switch it here">
        <ul className="divide-y divide-white/[0.05]">
          {CRM_MODULES.map((m) => {
            const live = LIVE_MODULES.includes(m);
            const onCrm = sources[m] === "crm";
            return (
              <li key={m} className="py-4 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[14px] font-medium text-white">{MODULE_LABEL[m]}</p>
                  <Badge cls={onCrm ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-200" : "border-sky-400/30 bg-sky-400/10 text-sky-200"}>
                    {onCrm ? "Run from the CRM" : "Run from Jobber"}
                  </Badge>
                  {!live && <Badge>Not built yet</Badge>}
                </div>
                <p className="mt-1 text-[12.5px] text-slate-400">{MODULE_HELP[m]}</p>
                {live && (
                  <ActionForm action={setModuleSourceAction} className="mt-3">
                    <input type="hidden" name="module" value={m} />
                    <input type="hidden" name="source" value={onCrm ? "jobber" : "crm"} />
                    <div className="flex flex-wrap items-center gap-2">
                      {!onCrm && <input name="confirm" className={input + " max-w-[220px]"} placeholder="Type SWITCH to confirm" aria-label="Type SWITCH to confirm" autoComplete="off" />}
                      <SubmitButton className={adminBtn.secondary}>{onCrm ? "Hand back to Jobber" : "Switch to the CRM"}</SubmitButton>
                    </div>
                  </ActionForm>
                )}
              </li>
            );
          })}
        </ul>
      </Panel>

      <Panel title="Import from Jobber" subtitle="One way: reads from Jobber, never writes to it. Safe to run as often as you like.">
        <JobberImportPanel initial={status} connected={connection.connected} />
        <p className="mt-4 text-[12.5px] leading-relaxed text-slate-500">
          Brings across clients, properties, products and services, quotes, jobs, visits and invoices. Clients and properties become
          CRM records. Quotes, jobs, visits and invoices are kept as a read-only copy shown on each client&apos;s Work tab. After the first
          run it refreshes itself once a day.
        </p>
      </Panel>

      <Panel title="Import history">
        {runs.length === 0 ? (
          <p className="text-[13px] text-slate-500">No imports yet.</p>
        ) : (
          <ul className="divide-y divide-white/[0.05] text-[13px]">
            {runs.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                <span className="text-slate-200">
                  {r.source === "jobber" ? "Jobber" : "CSV file"} <span className="text-slate-500">· {dayTime(r.startedAt)} · {r.startedBy ?? "someone"}</span>
                </span>
                <Badge cls={r.status === "done" ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-200" : r.status === "failed" ? "border-rose-400/30 bg-rose-400/10 text-rose-200" : undefined}>
                  {r.status === "done" ? "Finished" : r.status === "failed" ? "Stopped" : "Running"}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Who can do what">
        <ul className="space-y-1.5 text-[13px] text-slate-400">
          <li><strong className="text-slate-200">Owner:</strong> everything, including this page, imports, exports and archiving clients.</li>
          <li><strong className="text-slate-200">Office:</strong> clients, properties, notes and files. No settings, imports, exports or sign-in management.</li>
          <li><strong className="text-slate-200">Crew lead and crew:</strong> the crew app with their PIN. They only see their own day.</li>
        </ul>
        <Link href="/admin/account" className={adminBtn.secondary + " mt-3"}>Manage sign-ins and roles</Link>
      </Panel>
    </div>
  );
}
