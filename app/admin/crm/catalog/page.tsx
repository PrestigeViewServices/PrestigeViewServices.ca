import Link from "next/link";
import { Package } from "lucide-react";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { Badge, PageHeader, Panel, adminBtn } from "@/components/admin/page-header";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { btnGhost, hint, input, label, textarea } from "@/components/admin/crm/styles";
import { copyJobberProductsAction, saveCatalogItemAction, setCatalogActiveAction } from "@/app/admin/crm/quote-actions";
import { getCrmActor, requireCrm } from "@/lib/crm/access";
import { money } from "@/lib/crm/format";
import { centsToInput } from "@/lib/crm/quote-math";
import { CATALOG_CATEGORIES, CATEGORY_BADGE, CATEGORY_LABEL, type CatalogCategory } from "@/lib/crm/quote-shared";

export const dynamic = "force-dynamic";
export const metadata = { title: "Products and services" };

type Item = { id: string; name: string; description: string | null; category: string; unitPriceCents: number; unitCostCents: number; unit: string | null; taxable: boolean; active: boolean };

function ItemFields({ item, owner }: { item?: Item; owner: boolean }) {
  const k = item?.id ?? "new";
  return (
    <div className="grid gap-3 sm:grid-cols-6">
      {item && <input type="hidden" name="id" value={item.id} />}
      <div className="sm:col-span-4">
        <label htmlFor={`ci-name-${k}`} className={label}>Name</label>
        <input id={`ci-name-${k}`} name="name" required maxLength={120} defaultValue={item?.name ?? ""} placeholder="Weekly lawn mowing" className={input} />
      </div>
      <div className="sm:col-span-2">
        <label htmlFor={`ci-cat-${k}`} className={label}>Division</label>
        <select id={`ci-cat-${k}`} name="category" defaultValue={item?.category ?? "lawn"} className={input}>
          {CATALOG_CATEGORIES.map((c) => (
            <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>
          ))}
        </select>
      </div>
      <div className="sm:col-span-6">
        <label htmlFor={`ci-desc-${k}`} className={label}>Description the client sees</label>
        <textarea id={`ci-desc-${k}`} name="description" rows={2} maxLength={1000} defaultValue={item?.description ?? ""} className={textarea} />
      </div>
      <div className="sm:col-span-2">
        <label htmlFor={`ci-price-${k}`} className={label}>Default price ($)</label>
        <input id={`ci-price-${k}`} name="unitPrice" required inputMode="decimal" defaultValue={item ? centsToInput(item.unitPriceCents) : ""} placeholder="55.00" className={input} />
      </div>
      {owner ? (
        <div className="sm:col-span-2">
          <label htmlFor={`ci-cost-${k}`} className={label}>Your cost ($)</label>
          <input id={`ci-cost-${k}`} name="unitCost" inputMode="decimal" defaultValue={item ? centsToInput(item.unitCostCents) : ""} placeholder="22.00" className={input} />
          <p className={hint}>Labour and materials. Never shown to clients.</p>
        </div>
      ) : (
        <input type="hidden" name="unitCost" value={item ? centsToInput(item.unitCostCents) : "0"} />
      )}
      <div className="sm:col-span-2">
        <label htmlFor={`ci-unit-${k}`} className={label}>Per</label>
        <input id={`ci-unit-${k}`} name="unit" maxLength={20} defaultValue={item?.unit ?? ""} placeholder="visit, hour, each" className={input} />
      </div>
      <label className="flex min-h-9 items-center gap-2 text-[13.5px] text-slate-200 sm:col-span-6">
        <input type="checkbox" name="taxable" defaultChecked={item?.taxable ?? true} className="h-4 w-4 accent-blue-500" />
        Charge HST (13%)
      </label>
    </div>
  );
}

export default async function CatalogPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCrm();
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const actor = await getCrmActor();
  const owner = actor?.kind === "owner";
  const showOff = (await searchParams).show === "all";
  const [items, offCount, jobberProducts] = await Promise.all([
    db.crmCatalogItem.findMany({ where: showOff ? {} : { active: true }, orderBy: [{ category: "asc" }, { sort: "asc" }, { name: "asc" }] }),
    db.crmCatalogItem.count({ where: { active: false } }),
    db.jobberRecord.count({ where: { kind: "product" } }).catch(() => 0),
  ]);
  const groups = CATALOG_CATEGORIES.map((c) => ({ key: c, items: items.filter((i) => i.category === c) })).filter((g) => g.items.length);
  const other = items.filter((i) => !CATALOG_CATEGORIES.includes(i.category as CatalogCategory));
  if (other.length) groups.push({ key: "other", items: other });

  return (
    <div className="max-w-4xl space-y-5">
      <PageHeader
        title="Products and services"
        description="The price list quotes are built from. Changing a price here never changes a quote already written."
        actions={
          <>
            {offCount > 0 && (
              <a href={showOff ? "/admin/crm/catalog" : "/admin/crm/catalog?show=all"} className={adminBtn.secondary}>
                {showOff ? "Hide retired" : `Show retired (${offCount})`}
              </a>
            )}
            <Link href="/admin/crm/presets" className={adminBtn.secondary}>Job presets</Link>
          </>
        }
      />

      {owner && jobberProducts > 0 && (
        <Panel title="Copy your price list from Jobber" subtitle={`${jobberProducts} products and services came across in the import`}>
          <ActionForm action={copyJobberProductsAction}>
            <SubmitButton className={adminBtn.secondary}>Copy from Jobber</SubmitButton>
            <p className={hint}>Adds the ones not here yet. It never changes or removes anything already in this list, and nothing is written to Jobber.</p>
          </ActionForm>
        </Panel>
      )}

      <Panel title="Add a product or service">
        <ActionForm action={saveCatalogItemAction} resetOnOk>
          <ItemFields owner={owner} />
          <SubmitButton className={adminBtn.primary + " mt-4"}>Add to the list</SubmitButton>
        </ActionForm>
      </Panel>

      {groups.length === 0 ? (
        <Panel>
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <Package className="h-8 w-8 text-slate-600" />
            <p className="text-[14px] text-slate-300">Nothing on the price list yet.</p>
            <p className="max-w-md text-[13px] text-slate-500">Add your services above. A quote can still use one-off lines that are not on this list.</p>
          </div>
        </Panel>
      ) : (
        groups.map((g) => (
          <Panel key={g.key} title={CATEGORY_LABEL[g.key as CatalogCategory] ?? "Other"} subtitle={`${g.items.length} item${g.items.length === 1 ? "" : "s"}`} bodyClassName="p-0">
            <ul className="divide-y divide-white/[0.05]">
              {g.items.map((i) => {
                const margin = i.unitPriceCents > 0 && i.unitCostCents > 0 ? Math.round(((i.unitPriceCents - i.unitCostCents) / i.unitPriceCents) * 100) : null;
                return (
                  <li key={i.id}>
                    <details className="group">
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 hover:bg-white/[0.02]">
                        <div className="min-w-0">
                          <p className={`truncate text-[14px] font-medium ${i.active ? "text-white" : "text-slate-500 line-through"}`}>{i.name}</p>
                          {i.description && <p className="truncate text-[12.5px] text-slate-500">{i.description}</p>}
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          {!i.taxable && <Badge>No HST</Badge>}
                          {owner && margin !== null && (
                            <Badge cls={margin < 40 ? "border-amber-400/30 bg-amber-400/10 text-amber-200" : CATEGORY_BADGE.lawn}>{margin}% margin</Badge>
                          )}
                          <span className="text-[14px] font-semibold tabular-nums text-white">
                            {money(i.unitPriceCents)}
                            {i.unit && <span className="text-[12px] font-normal text-slate-500"> / {i.unit}</span>}
                          </span>
                        </div>
                      </summary>
                      <div className="border-t border-white/[0.05] bg-black/20 px-4 py-4">
                        <ActionForm action={saveCatalogItemAction}>
                          <ItemFields item={i} owner={owner} />
                          <SubmitButton className={adminBtn.primary + " mt-4"}>Save</SubmitButton>
                        </ActionForm>
                        <ActionForm action={setCatalogActiveAction} className="mt-2" quiet>
                          <input type="hidden" name="id" value={i.id} />
                          <input type="hidden" name="active" value={i.active ? "false" : "true"} />
                          <SubmitButton className={btnGhost + " -ml-2"}>{i.active ? "Retire (hide from new quotes)" : "Bring back"}</SubmitButton>
                        </ActionForm>
                      </div>
                    </details>
                  </li>
                );
              })}
            </ul>
          </Panel>
        ))
      )}
    </div>
  );
}
