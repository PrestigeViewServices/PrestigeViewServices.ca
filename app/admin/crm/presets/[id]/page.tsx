import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { Badge, PageHeader, Panel, adminBtn } from "@/components/admin/page-header";
import { PresetEditor } from "@/components/admin/crm/preset-editor";
import { getCrmActor, requireCrm } from "@/lib/crm/access";
import { toLabels, toPresetLines } from "@/lib/crm/preset-shared";

export const dynamic = "force-dynamic";
export const metadata = { title: "Job preset" };

export default async function PresetPage({ params }: { params: Promise<{ id: string }> }) {
  await requireCrm();
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const { id } = await params;
  const [actor, preset, catalog] = await Promise.all([
    getCrmActor(),
    db.crmJobPreset.findUnique({ where: { id } }),
    db.crmCatalogItem.findMany({ where: { active: true }, orderBy: [{ category: "asc" }, { sort: "asc" }, { name: "asc" }], select: { id: true, name: true, description: true, category: true, unitPriceCents: true, unitCostCents: true, taxable: true } }),
  ]);
  if (!preset) notFound();
  const owner = actor?.kind === "owner";

  return (
    <div className="max-w-3xl space-y-5">
      <PageHeader
        title={preset.name}
        meta={!preset.active ? <Badge cls="border-white/10 bg-white/[0.04] text-slate-400">Retired</Badge> : undefined}
        description="A ready-made job. Changing it here only affects jobs made from it after you save."
        actions={<Link href="/admin/crm/presets" className={adminBtn.secondary}>All presets</Link>}
      />
      <Panel title={owner ? "Preset details" : "Preset details (read only)"}>
        <PresetEditor
          presetId={preset.id}
          locked={!owner}
          showCost={owner}
          catalog={catalog}
          initial={{
            name: preset.name,
            division: preset.division,
            description: preset.description,
            kind: preset.kind,
            repeat: preset.repeat,
            durationMin: preset.durationMin,
            checklist: toLabels(preset.checklist).join("\n"),
            instructions: preset.instructions,
            lines: toPresetLines(preset.lines).map((l) => ({ name: l.name, description: l.description ?? null, qtyHundredths: l.qtyHundredths, unitPriceCents: l.unitPriceCents, unitCostCents: l.unitCostCents ?? 0, taxable: l.taxable })),
          }}
        />
      </Panel>
    </div>
  );
}
