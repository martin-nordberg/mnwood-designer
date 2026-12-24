/**
 * Estimated weight [MAT-11, design §14.2]: each part's volume × its material's density (wood at
 * 12% MC, from species.json). Hardware is its modeled solid × its metal's density × how much of
 * that solid is metal. The volume is the evaluated part's (joinery and shaping included) where
 * there is one, else its blank's.
 */

import { materialInfo } from "../data/index.ts";
import { hardwareItem } from "../hardware/catalog.ts";
import { bodySize } from "../model/transforms.ts";
import type { InstId, Model, Units } from "../model/types.ts";

/** Cubic model units → m³. */
const M3: Record<Units, number> = { in: 0.0254 ** 3, mm: 1e-9 };

/** One instance's weight in kg, from its volume in cubic model units. */
export function partWeight(model: Model, inst: InstId, volume?: number): number {
  const i = model.instances[inst];
  const def = i && model.definitions[i.defId];
  if (!def) return 0;
  const size = bodySize(def);
  const v = volume ?? size[0] * size[1] * size[2];
  const fill = def.kind === "hardware" ? (hardwareItem(def.shape.item)?.fill ?? 1) : 1;
  return v * M3[model.settings.units] * materialInfo(def.material).density * fill;
}

export interface WeightTotal {
  kg: number;
  /** Instances weighed from their blank, not their evaluated geometry. */
  estimated: number;
}

/** The whole piece, or the instances given. */
export function totalWeight(
  model: Model,
  volumeOf: (inst: InstId) => number | undefined,
  insts: readonly InstId[] = Object.keys(model.instances) as InstId[],
): WeightTotal {
  let kg = 0;
  let estimated = 0;
  for (const id of insts) {
    const v = volumeOf(id);
    if (v === undefined) estimated++;
    kg += partWeight(model, id, v);
  }
  return { kg, estimated };
}

/** "12.4 lb", "6 oz", "3.2 kg", "450 g". */
export function formatWeight(kg: number, units: Units): string {
  if (units === "in") {
    const lb = kg * 2.2046226;
    if (lb < 1) return `${Math.max(1, Math.round(lb * 16))} oz`;
    return `${lb < 10 ? lb.toFixed(1) : Math.round(lb)} lb`;
  }
  if (kg < 1) return `${Math.max(1, Math.round(kg * 1000))} g`;
  return `${kg < 10 ? kg.toFixed(1) : Math.round(kg)} kg`;
}
