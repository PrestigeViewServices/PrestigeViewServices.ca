import type { PrismaClient } from "@prisma/client";
import { describeChanges, logCrm, type Actor } from "./activity";
import { money } from "./format";
import { toCents } from "./jobber-map";
import { CATALOG_CATEGORIES, type CatalogCategory, type CatalogInput } from "./quote-shared";

/** Products and services catalog. Server-only. */

type Db = PrismaClient;
const nn = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);
const ref = (id: string) => ({ entityType: "CrmCatalogItem", entityId: id });
const LABELS = { name: "Name", description: "Description", category: "Category", unit: "Unit", taxable: "Taxable" };

export async function saveCatalogItem(db: Db, actor: Actor, id: string | null, input: CatalogInput): Promise<string> {
  const data = {
    name: input.name,
    description: nn(input.description),
    category: input.category,
    unitPriceCents: input.unitPriceCents,
    unitCostCents: input.unitCostCents,
    unit: nn(input.unit),
    taxable: input.taxable,
  };
  if (!id) {
    const last = await db.crmCatalogItem.aggregate({ _max: { sort: true } });
    const row = await db.crmCatalogItem.create({ data: { ...data, sort: (last._max.sort ?? 0) + 1 } });
    await logCrm(db, actor, ref(row.id), "created", `Added "${row.name}" to the catalog at ${money(row.unitPriceCents)}`);
    return row.id;
  }
  const before = await db.crmCatalogItem.findUnique({ where: { id } });
  if (!before) throw new Error("Catalog item not found");
  const changes = describeChanges(before as unknown as Record<string, unknown>, data, LABELS);
  if (before.unitPriceCents !== data.unitPriceCents) changes.push(`Price: ${money(before.unitPriceCents)} to ${money(data.unitPriceCents)}`);
  if (before.unitCostCents !== data.unitCostCents) changes.push(`Cost: ${money(before.unitCostCents)} to ${money(data.unitCostCents)}`);
  if (!changes.length) return id;
  await db.crmCatalogItem.update({ where: { id }, data });
  await logCrm(db, actor, ref(id), "updated", `Catalog "${before.name}": ${changes.join("; ")}`);
  return id;
}

/** Retire or bring back an item. Retired items stay on old quotes but cannot be added to new ones. */
export async function setCatalogActive(db: Db, actor: Actor, id: string, active: boolean): Promise<void> {
  const before = await db.crmCatalogItem.findUnique({ where: { id } });
  if (!before) throw new Error("Catalog item not found");
  if (before.active === active) return;
  await db.crmCatalogItem.update({ where: { id }, data: { active } });
  await logCrm(db, actor, ref(id), active ? "restored" : "retired", `${active ? "Brought back" : "Retired"} catalog item "${before.name}"`);
}

/** Best guess at a division from Jobber's free-text category or the item name. */
export function guessCategory(text: string): CatalogCategory {
  const t = text.toLowerCase();
  if (/snow|plow|plough|shovel|\b(salt|salting|ice|de-?icing)\b/.test(t)) return "snow";
  if (/window|gutter|pressure|wash|eaves|siding/.test(t)) return "exterior";
  if (/interlock|paver|patio|retaining|stone/.test(t)) return "interlock";
  if (/light|christmas|holiday/.test(t)) return "lights";
  if (/lawn|mow|aerat|dethatch|seed|fertil|cleanup|clean-up|hedge|trim|mulch|garden|leaf/.test(t)) return "lawn";
  return "other";
}

/**
 * Copy the products and services staged by the Jobber import into the
 * catalog. Items already copied (matched by their Jobber id) are left exactly
 * as they are, so prices edited here are never overwritten.
 */
export async function copyJobberProducts(db: Db, actor: Actor): Promise<{ added: number; alreadyHere: number; skipped: number }> {
  const staged = await db.jobberRecord.findMany({ where: { kind: "product" }, orderBy: { firstSeenAt: "asc" } });
  const have = new Set((await db.crmCatalogItem.findMany({ where: { jobberProductId: { not: null } }, select: { jobberProductId: true } })).map((r) => r.jobberProductId));
  let sort = (await db.crmCatalogItem.aggregate({ _max: { sort: true } }))._max.sort ?? 0;
  const out = { added: 0, alreadyHere: 0, skipped: 0 };
  for (const rec of staged) {
    if (have.has(rec.jobberId)) {
      out.alreadyHere++;
      continue;
    }
    const d = (rec.data ?? {}) as Record<string, unknown>;
    const name = typeof d.name === "string" ? d.name.trim() : "";
    if (!name) {
      out.skipped++;
      continue;
    }
    const guess = guessCategory(name);
    await db.crmCatalogItem.create({
      data: {
        name: name.slice(0, 120),
        description: typeof d.description === "string" && d.description.trim() ? d.description.trim().slice(0, 1000) : null,
        category: (CATALOG_CATEGORIES as readonly string[]).includes(guess) ? guess : "other",
        unitPriceCents: Math.max(0, toCents(d.defaultUnitCost) ?? 0),
        unitCostCents: Math.max(0, toCents(d.internalUnitCost) ?? 0),
        taxable: d.taxable !== false,
        jobberProductId: rec.jobberId,
        sort: ++sort,
      },
    });
    out.added++;
  }
  if (out.added) await logCrm(db, actor, { entityType: "CrmCatalog", entityId: "catalog" }, "imported", `Copied ${out.added} products and services from Jobber into the catalog`);
  return out;
}
