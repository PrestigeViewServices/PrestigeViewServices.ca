import type { Prisma, PrismaClient } from "@prisma/client";
import { logCrm, type Actor } from "./activity";
import {
  priceLines,
  toLabels,
  toPresetLines,
  type CatalogPrice,
  type PresetInput,
  type PresetLine,
} from "./preset-shared";
import { STARTER_PRESETS, starterLines } from "./preset-starter";
import { simpleTotals } from "./schedule-shared";

/** Job presets: load the starter set, save, retire, and fill a new job from one. Server-only. */

type Db = PrismaClient;
const nn = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);
const ref = (id: string) => ({ entityType: "CrmJobPreset", entityId: id });

/* ---------- presets ---------- */

/** Add the built-in presets that are not here yet. Ones already loaded, edited or retired are left exactly as they are. */
export async function loadStarterPresets(db: Db, actor: Actor): Promise<{ added: number; alreadyHere: number }> {
  const have = new Set((await db.crmJobPreset.findMany({ where: { key: { not: null } }, select: { key: true } })).map((p) => p.key));
  let added = 0;
  for (const [i, p] of STARTER_PRESETS.entries()) {
    if (have.has(p.key)) continue;
    await db.crmJobPreset.create({
      data: {
        key: p.key,
        name: p.name,
        division: p.division,
        description: p.description,
        kind: p.kind,
        repeat: p.kind === "recurring" ? (p.repeat ?? "weekly") : null,
        checklist: p.checklist,
        instructions: p.instructions ?? null,
        lines: starterLines(p) as unknown as Prisma.InputJsonValue,
        sort: i,
      },
    });
    added++;
  }
  if (added) await logCrm(db, actor, { entityType: "CrmJobPreset", entityId: "starter" }, "created", `Loaded ${added} job preset${added === 1 ? "" : "s"} from the starter set`);
  return { added, alreadyHere: STARTER_PRESETS.length - added };
}

export async function savePreset(db: Db, actor: Actor, id: string | null, input: PresetInput, lines: PresetLine[]): Promise<string> {
  const data = {
    name: input.name,
    division: input.division,
    description: nn(input.description),
    kind: input.kind,
    repeat: input.kind === "recurring" ? input.repeat : null,
    durationMin: input.durationMin,
    checklist: input.checklist,
    instructions: nn(input.instructions),
    lines: lines as unknown as Prisma.InputJsonValue,
  };
  if (!id) {
    const last = await db.crmJobPreset.aggregate({ _max: { sort: true } });
    const row = await db.crmJobPreset.create({ data: { ...data, sort: (last._max.sort ?? 0) + 1 } });
    await logCrm(db, actor, ref(row.id), "created", `Added the job preset "${row.name}"`);
    return row.id;
  }
  const before = await db.crmJobPreset.findUnique({ where: { id }, select: { name: true } });
  if (!before) throw new Error("Preset not found");
  await db.crmJobPreset.update({ where: { id }, data });
  await logCrm(db, actor, ref(id), "updated", `Job preset "${before.name}" saved${before.name !== input.name ? ` (now "${input.name}")` : ""}`);
  return id;
}

/** Retire or bring back a preset. A retired preset stays on file but is no longer offered on new jobs. */
export async function setPresetActive(db: Db, actor: Actor, id: string, active: boolean): Promise<void> {
  const before = await db.crmJobPreset.findUnique({ where: { id }, select: { name: true, active: true } });
  if (!before) throw new Error("Preset not found");
  if (before.active === active) return;
  await db.crmJobPreset.update({ where: { id }, data: { active } });
  await logCrm(db, actor, ref(id), active ? "restored" : "retired", `Job preset "${before.name}" ${active ? "brought back" : "retired"}`);
}

async function catalogPrices(db: Db): Promise<CatalogPrice[]> {
  return db.crmCatalogItem.findMany({ where: { active: true }, select: { name: true, unitPriceCents: true, unitCostCents: true, taxable: true } });
}

export type PresetChoice = {
  id: string;
  name: string;
  division: string;
  description: string | null;
  kind: string;
  repeat: string | null;
  durationMin: number | null;
  checklist: string[];
  instructions: string | null;
  lines: PresetLine[];
};

/** The presets offered on a job, with each line priced from the catalog where its own price is not set. */
export async function presetChoices(db: Db): Promise<PresetChoice[]> {
  const [rows, catalog] = await Promise.all([
    db.crmJobPreset.findMany({ where: { active: true }, orderBy: [{ division: "asc" }, { sort: "asc" }, { name: "asc" }] }),
    catalogPrices(db),
  ]);
  return rows.map((p) => ({
    id: p.id,
    name: p.name,
    division: p.division,
    description: p.description,
    kind: p.kind,
    repeat: p.repeat,
    durationMin: p.durationMin,
    checklist: toLabels(p.checklist),
    instructions: p.instructions,
    lines: priceLines(toPresetLines(p.lines), catalog),
  }));
}

/** What a new job starts with when it is made from a preset. Null when the preset is gone or retired. */
export async function presetFill(db: Db, presetId: string) {
  const p = await db.crmJobPreset.findFirst({ where: { id: presetId, active: true } });
  if (!p) return null;
  const lines = priceLines(toPresetLines(p.lines), await catalogPrices(db));
  const t = simpleTotals(lines);
  return {
    name: p.name,
    job: {
      title: p.name,
      division: p.division,
      kind: p.kind === "recurring" ? "recurring" : "one_off",
      repeat: p.kind === "recurring" ? p.repeat : null,
      durationMin: p.durationMin,
      checklist: toLabels(p.checklist),
      instructions: p.instructions,
      subtotalCents: t.subtotalCents,
      taxCents: t.taxCents,
      totalCents: t.totalCents,
    },
    lines: lines.map((l, i) => ({ sort: i, name: l.name, description: nn(l.description), qtyHundredths: l.qtyHundredths, unitPriceCents: l.unitPriceCents, unitCostCents: l.unitCostCents ?? 0, taxable: l.taxable })),
  };
}
