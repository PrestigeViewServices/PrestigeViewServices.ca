import Link from "next/link";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { PageHeader, Panel, adminBtn } from "@/components/admin/page-header";
import { PresetEditor } from "@/components/admin/crm/preset-editor";
import { getCrmActor, requireCrm } from "@/lib/crm/access";

export const dynamic = "force-dynamic";
export const metadata = { title: "New job preset" };

export default async function NewPresetPage() {
  await requireCrm();
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const [actor, catalog] = await Promise.all([
    getCrmActor(),
    db.crmCatalogItem.findMany({ where: { active: true }, orderBy: [{ category: "asc" }, { sort: "asc" }, { name: "asc" }], select: { id: true, name: true, description: true, category: true, unitPriceCents: true, unitCostCents: true, taxable: true } }),
  ]);
  const owner = actor?.kind === "owner";

  return (
    <div className="max-w-3xl space-y-5">
      <PageHeader title="New job preset" description="Build the job once. After that it is one pick on any new job." actions={<Link href="/admin/crm/presets" className={adminBtn.secondary}>All presets</Link>} />
      <Panel title="Preset details">
        {owner ? (
          <PresetEditor
            presetId={null}
            locked={false}
            showCost
            catalog={catalog}
            initial={{ name: "", division: "lawn", description: "", kind: "one_off", repeat: null, durationMin: null, checklist: "", instructions: "", lines: [] }}
          />
        ) : (
          <p className="text-[13.5px] text-slate-400">Only an owner sign-in can add presets.</p>
        )}
      </Panel>
    </div>
  );
}
