import Link from "next/link";
import { ClipboardList } from "lucide-react";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { Badge, PageHeader, Panel, adminBtn } from "@/components/admin/page-header";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { btnGhost, hint } from "@/components/admin/crm/styles";
import { getCrmActor, requireCrm } from "@/lib/crm/access";
import { money } from "@/lib/crm/format";
import { priceLines, toLabels, toPresetLines, unpriced } from "@/lib/crm/preset-shared";
import { STARTER_PRESETS } from "@/lib/crm/preset-starter";
import { CATALOG_CATEGORIES, CATEGORY_BADGE, CATEGORY_LABEL, type CatalogCategory } from "@/lib/crm/quote-shared";
import { REPEAT_LABEL, simpleTotals } from "@/lib/crm/schedule-shared";
import { loadStarterPresetsAction, setPresetActiveAction } from "../preset-actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Job presets" };

export default async function PresetsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCrm();
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const sp = await searchParams;
  const showOff = sp.show === "all";
  const [actor, rows, catalog] = await Promise.all([
    getCrmActor(),
    db.crmJobPreset.findMany({ orderBy: [{ sort: "asc" }, { name: "asc" }] }),
    db.crmCatalogItem.findMany({ where: { active: true }, select: { name: true, unitPriceCents: true, unitCostCents: true, taxable: true } }),
  ]);
  const owner = actor?.kind === "owner";
  const offCount = rows.filter((r) => !r.active).length;
  const shown = rows.filter((r) => showOff || r.active).map((r) => {
    const lines = priceLines(toPresetLines(r.lines), catalog);
    return { ...r, lines, missing: unpriced(lines), total: simpleTotals(lines).subtotalCents, checks: toLabels(r.checklist).length };
  });
  const haveKeys = new Set(rows.map((r) => r.key).filter(Boolean));
  const starterLeft = STARTER_PRESETS.filter((p) => !haveKeys.has(p.key)).length;
  const missingTotal = shown.filter((p) => p.active && p.missing > 0).length;

  return (
    <div className="max-w-4xl space-y-5">
      <PageHeader
        title="Job presets"
        description="Ready-made jobs for everything PVS sells. Pick one on a new job and the title, lines, checklist and crew instructions are filled in."
        actions={
          <>
            {offCount > 0 && (
              <Link href={showOff ? "/admin/crm/presets" : "/admin/crm/presets?show=all"} className={adminBtn.secondary}>
                {showOff ? "Hide retired" : `Show retired (${offCount})`}
              </Link>
            )}
            <Link href="/admin/crm/catalog" className={adminBtn.secondary}>Price list</Link>
            {owner && <Link href="/admin/crm/presets/new" className={adminBtn.primary}>New preset</Link>}
          </>
        }
      />

      {owner && starterLeft > 0 && (
        <Panel title="Load the PVS starter set" subtitle={`${starterLeft} ready-made job${starterLeft === 1 ? "" : "s"} for lawn, exterior cleaning, snow and more`}>
          <ActionForm action={loadStarterPresetsAction}>
            <SubmitButton className={adminBtn.primary}>Load the starter set</SubmitButton>
            <p className={hint}>
              Adds the ones not here yet, with their lines, checklist and crew instructions. No price in it is made up. The four seasonal snow passes carry the single-driveway season price from the winter packages list. Every other line takes the price of the price-list item with the same name, and stays at $0, flagged, until you set it. Nothing already here is changed.
            </p>
          </ActionForm>
        </Panel>
      )}

      {missingTotal > 0 && (
        <div className="rounded-lg border border-amber-400/25 bg-amber-400/[0.07] p-3">
          <p className="text-[13.5px] font-semibold text-amber-100">{missingTotal} preset{missingTotal === 1 ? " has" : "s have"} a line with no price</p>
          <p className="mt-0.5 text-[12.5px] text-amber-100/80">A job made from one of these starts at $0 on that line. Open the preset and set the price, or add the service to the price list under the same name.</p>
        </div>
      )}

      {shown.length === 0 ? (
        <Panel>
          <div className="flex flex-col items-center gap-2 py-8 text-center">
            <ClipboardList className="h-8 w-8 text-slate-600" />
            <p className="text-[14px] font-medium text-slate-200">No presets yet</p>
            <p className="max-w-sm text-[13px] text-slate-400">{owner ? "Load the starter set above, or add your own." : "An owner sign-in can load the starter set or add presets."}</p>
          </div>
        </Panel>
      ) : (
        CATALOG_CATEGORIES.filter((c) => shown.some((p) => p.division === c)).map((c) => (
          <Panel key={c} title={CATEGORY_LABEL[c as CatalogCategory]} subtitle={`${shown.filter((p) => p.division === c).length} preset${shown.filter((p) => p.division === c).length === 1 ? "" : "s"}`}>
            <ul className="divide-y divide-white/[0.05]">
              {shown.filter((p) => p.division === c).map((p) => (
                <li key={p.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2">
                      <Link href={`/admin/crm/presets/${p.id}`} className="text-[14.5px] font-semibold text-white hover:underline">{p.name}</Link>
                      <Badge cls={CATEGORY_BADGE[p.division] ?? CATEGORY_BADGE.other}>{p.kind === "recurring" ? (REPEAT_LABEL[p.repeat ?? "weekly"] ?? "Repeats") : "One time"}</Badge>
                      {!p.active && <Badge cls="border-white/10 bg-white/[0.04] text-slate-400">Retired</Badge>}
                      {p.active && p.missing > 0 && <Badge cls="border-amber-400/30 bg-amber-400/10 text-amber-200">{p.missing} line{p.missing === 1 ? "" : "s"} at $0</Badge>}
                    </p>
                    {p.description && <p className="mt-0.5 text-[13px] text-slate-400">{p.description}</p>}
                    <ul className="mt-1 space-y-0.5 text-[12.5px] text-slate-400">
                      {p.lines.map((l, i) => (
                        <li key={i} className="flex justify-between gap-3">
                          <span className="min-w-0 truncate">{l.name}</span>
                          {l.unitPriceCents === 0 ? <span className="shrink-0 text-amber-200">no price yet</span> : <span className="shrink-0 tabular-nums text-slate-300">{money(l.unitPriceCents)}</span>}
                        </li>
                      ))}
                    </ul>
                    <p className="mt-0.5 text-[12px] text-slate-500">{p.checks} checklist item{p.checks === 1 ? "" : "s"}{p.durationMin ? ` · ${p.durationMin} min on site` : ""}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {p.missing === p.lines.length ? (
                      <p className="text-[13.5px] font-semibold text-amber-200">Price not set</p>
                    ) : (
                      <>
                        <p className="text-[15px] font-semibold tabular-nums text-white">{money(p.total)}</p>
                        <p className="text-[11.5px] text-slate-500">{p.missing > 0 ? "before tax, without the unpriced lines" : "before tax"}</p>
                      </>
                    )}
                    {owner && (
                      <ActionForm action={setPresetActiveAction} quiet confirm={p.active ? `Retire "${p.name}"? It stays on file but is no longer offered on new jobs.` : undefined}>
                        <input type="hidden" name="id" value={p.id} />
                        <input type="hidden" name="active" value={p.active ? "0" : "1"} />
                        <SubmitButton className={btnGhost}>{p.active ? "Retire" : "Bring back"}</SubmitButton>
                      </ActionForm>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </Panel>
        ))
      )}
    </div>
  );
}
