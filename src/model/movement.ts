/**
 * Seasonal wood movement [GRAIN-03, design §14.4]: width × the species' dimensional change
 * coefficient per 1% MC (tangential, or radial for quartersawn stock) × the model's moisture
 * content range. Sheet goods and non-wood materials don't move.
 */

import { species } from "../data/index.ts";
import type { MaterialRef, ModelSettings, PartDefinition } from "./types.ts";

/** Change in width per unit width per 1% MC, or undefined for a material that doesn't move. */
export function movementCoefficient(mat: MaterialRef): number | undefined {
  if (mat.kind !== "species") return undefined;
  const s = species(mat.id);
  if (!s) return undefined;
  return mat.quartersawn ? s.coefficients.radial : s.coefficients.tangential;
}

/** The moisture content swing the model is built for, in % MC. */
export const moistureSwing = (settings: ModelSettings) =>
  Math.abs(settings.humidityRange[1] - settings.humidityRange[0]);

/** How much `width` of this material grows and shrinks across the grain, in the same units. */
export function seasonalMovement(
  settings: ModelSettings,
  mat: MaterialRef,
  width: number,
): number | undefined {
  const c = movementCoefficient(mat);
  return c === undefined ? undefined : width * c * moistureSwing(settings);
}

/** Whether a part moves across its grain: solid wood with a grain direction. */
export const moves = (def: PartDefinition) =>
  def.kind !== "hardware" &&
  def.grain !== "none" &&
  movementCoefficient(def.material) !== undefined;

/**
 * A frame's panel gap from the movement across `width` [GRAIN-03]: half each side, rounded up
 * to 1/32″ (0.5 mm), at least that much.
 */
export function suggestedPanelGap(
  settings: ModelSettings,
  mat: MaterialRef,
  width: number,
): number {
  const step = settings.units === "in" ? 1 / 32 : 0.5;
  const half = (seasonalMovement(settings, mat, width) ?? 0) / 2;
  return Math.max(step, Math.ceil(half / step - 1e-9) * step);
}
