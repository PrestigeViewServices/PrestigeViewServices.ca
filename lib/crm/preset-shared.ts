import { z } from "zod";
import { DIVISIONS, REPEATS, workLineSchema, type WorkLineInput } from "./schedule-shared";

/**
 * Job presets: the PURE parts. A preset is a ready-made job (what the client
 * gets, what the crew does, and its lines). Picking one fills a new job, so
 * nobody types a service from scratch.
 *
 * A preset line with no price takes the price of the price-list item with
 * the same name when there is one, and is $0 until the owner sets it. The
 * built-in starter set is in preset-starter.ts.
 */

export const PRESET_NAME_MAX = 100;

export const presetInputSchema = z
  .object({
    name: z.string().trim().min(1, "Give the preset a name").max(PRESET_NAME_MAX),
    division: z.enum(DIVISIONS).default("other"),
    description: z.string().trim().max(1000).optional().default(""),
    kind: z.enum(["one_off", "recurring"]).default("one_off"),
    repeat: z.enum(REPEATS).nullable().optional().default(null),
    durationMin: z.number().int().min(0).max(1440).nullable().optional().default(null),
    checklist: z.array(z.string().trim().min(1).max(120)).max(30).optional().default([]),
    instructions: z.string().trim().max(2000).optional().default(""),
  })
  .superRefine((p, ctx) => {
    if (p.kind === "recurring" && !p.repeat) ctx.addIssue({ code: "custom", path: ["repeat"], message: "Choose how often it repeats" });
  });
export type PresetInput = z.infer<typeof presetInputSchema>;

export type PresetLine = WorkLineInput;

/** Lines as stored on a preset, read back safely. Anything malformed is dropped. */
export function toPresetLines(v: unknown): PresetLine[] {
  if (!Array.isArray(v)) return [];
  const out: PresetLine[] = [];
  for (const raw of v) {
    const r = workLineSchema.safeParse(raw);
    if (r.success) out.push(r.data);
  }
  return out.slice(0, 60);
}

export const toLabels = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim().slice(0, 120)).slice(0, 30) : [];

export type CatalogPrice = { name: string; unitPriceCents: number; unitCostCents: number; taxable: boolean };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Give preset lines their price. A line that already has a price keeps it.
 * A line at $0 takes the price, cost and tax setting of the catalog item with
 * the same name, when there is exactly that name in the catalog.
 */
export function priceLines(lines: PresetLine[], catalog: CatalogPrice[]): PresetLine[] {
  const byName = new Map(catalog.map((c) => [norm(c.name), c]));
  return lines.map((l) => {
    if (l.unitPriceCents !== 0) return l;
    const hit = byName.get(norm(l.name));
    return hit ? { ...l, unitPriceCents: hit.unitPriceCents, unitCostCents: hit.unitCostCents, taxable: hit.taxable } : l;
  });
}

/** How many of a preset's lines still have no price. Shown so nobody sends a $0 job by accident. */
export const unpriced = (lines: PresetLine[]) => lines.filter((l) => l.unitPriceCents === 0).length;
