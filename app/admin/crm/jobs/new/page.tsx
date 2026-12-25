import Link from "next/link";
import { Search } from "lucide-react";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { PageHeader, Panel, adminBtn } from "@/components/admin/page-header";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { PresetPick } from "@/components/admin/crm/preset-pick";
import { hint, input, label } from "@/components/admin/crm/styles";
import { clientName } from "@/lib/crm/client-shared";
import { oneLineAddress } from "@/lib/crm/format";
import { presetChoices } from "@/lib/crm/presets";
import { createJobAction } from "../../job-actions";
import { requireCrm } from "@/lib/crm/access";

export const dynamic = "force-dynamic";
export const metadata = { title: "New job" };

export default async function NewJobPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCrm();
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const sp = await searchParams;
  const clientId = typeof sp.client === "string" ? sp.client : "";
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 80) : "";

  const client = clientId
    ? await db.customer.findUnique({
        where: { id: clientId },
        select: { id: true, firstName: true, lastName: true, companyName: true, kind: true, properties: { where: { archivedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, streetAddress: true, street2: true, city: true } } },
      })
    : null;
  const presets = client ? await presetChoices(db) : [];
  const words = q.split(/\s+/).filter(Boolean);
  const found =
    !client && q
      ? await db.customer.findMany({
          where: {
            status: { not: "archived" },
            AND: words.map((w) => ({
              OR: [
                { firstName: { contains: w, mode: "insensitive" as const } },
                { lastName: { contains: w, mode: "insensitive" as const } },
                { companyName: { contains: w, mode: "insensitive" as const } },
                { phone: { contains: w } },
                { properties: { some: { streetAddress: { contains: w, mode: "insensitive" as const } } } },
              ],
            })),
          },
          orderBy: { updatedAt: "desc" },
          take: 20,
          select: { id: true, firstName: true, lastName: true, companyName: true, kind: true, properties: { take: 1, select: { streetAddress: true, street2: true, city: true } } },
        })
      : [];

  return (
    <div className="max-w-2xl space-y-5">
      <PageHeader title="New job" description="Pick the client, then set what the job is and when it happens." actions={<Link href="/admin/crm/jobs" className={adminBtn.secondary}>Back to jobs</Link>} />

      {client ? (
        <Panel title={clientName(client)} action={<Link href="/admin/crm/jobs/new" className="text-[12px] text-slate-400 hover:text-white">Different client</Link>}>
          <ActionForm action={createJobAction} className="space-y-3">
            <input type="hidden" name="customerId" value={client.id} />
            <div>
              {presets.length > 0 ? (
                <PresetPick presets={presets} />
              ) : (
                <>
                  <p className={label}>Start from a preset</p>
                  <p className="rounded-md border border-dashed border-white/10 p-3 text-[13px] text-slate-400">No presets yet. <Link href="/admin/crm/presets" className="text-primary hover:underline">Set them up</Link> once and every service is one pick here.</p>
                </>
              )}
              {presets.length > 0 && <p className={hint}>Fills in the title, lines, checklist and crew instructions. <Link href="/admin/crm/presets" className="text-primary hover:underline">See or edit presets</Link></p>}
            </div>
            <div>
              <label className={label} htmlFor="new-job-title">Job title</label>
              <input id="new-job-title" name="title" className={input} maxLength={140} placeholder="Weekly lawn mowing" />
              <p className={hint}>Leave empty to use the preset&apos;s name. You can change it on the next screen.</p>
            </div>
            <div>
              <label className={label} htmlFor="new-job-property">Property</label>
              <select id="new-job-property" name="propertyId" className={input} defaultValue={client.properties[0]?.id ?? ""}>
                <option value="">No property</option>
                {client.properties.map((p) => <option key={p.id} value={p.id}>{oneLineAddress(p)}</option>)}
              </select>
              {client.properties.length === 0 && <p className="mt-1 text-[12px] text-amber-200">This client has no property on file. Add one on the client page so the crew gets an address.</p>}
            </div>
            <SubmitButton className={adminBtn.primary}>Create job</SubmitButton>
          </ActionForm>
        </Panel>
      ) : (
        <Panel title="Find the client">
          <form method="get" className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-500" />
              <input name="q" defaultValue={q} className={`${input} pl-9`} placeholder="Name, phone or street" aria-label="Search clients" autoFocus />
            </div>
            <button type="submit" className={`${adminBtn.primary} h-10`}>Search</button>
          </form>
          {q && found.length === 0 && (
            <p className="mt-3 text-[13px] text-slate-400">No client matches that. <Link href="/admin/crm/clients/new" className="text-primary hover:underline">Add a client</Link> first.</p>
          )}
          {found.length > 0 && (
            <ul className="mt-3 divide-y divide-white/[0.05]">
              {found.map((c) => (
                <li key={c.id}>
                  <Link href={`/admin/crm/jobs/new?client=${c.id}`} className="flex items-center justify-between gap-3 py-2.5 text-[14px] text-slate-100 hover:text-white">
                    <span className="min-w-0">
                      <span className="block font-medium">{clientName(c)}</span>
                      {c.properties[0] && <span className="block truncate text-[12.5px] text-slate-500">{oneLineAddress(c.properties[0])}</span>}
                    </span>
                    <span className="shrink-0 text-[12.5px] text-primary">Choose</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {!q && <p className={`${hint} mt-3`}>Jobs made from an approved quote are created with the Convert button on the quote, with the lines already filled in.</p>}
        </Panel>
      )}
    </div>
  );
}
