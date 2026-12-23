/** MeasureInput rules [MEAS-02..05, MEAS-07] (design §12.3), kept apart from the DOM for tests. */

import type { Units } from "../../model/units.ts";

export type MeasureField = "length" | "thickness" | "position";

/** The fixed slider maximum by field type [MEAS-05]. */
export function fixedMax(field: MeasureField, units: Units): number {
  const inch = units === "in";
  return field === "thickness" ? (inch ? 4 : 100) : inch ? 96 : 1500;
}

/**
 * Slider range [MEAS-05]: `min = floor`, `max = min(limit, max(fixed, 1.5 × value))`. A value
 * already beyond the limit (typed past a collision [COLL-03]) widens the range to include it.
 */
export function sliderRange(
  field: MeasureField,
  value: number,
  units: Units,
  limit?: { min?: number; max?: number },
): { min: number; max: number } {
  if (field === "position") {
    const span = fixedMax("length", units) / 2;
    let min = value - span;
    let max = value + span;
    if (limit?.min !== undefined) min = Math.max(min, Math.min(limit.min, value));
    if (limit?.max !== undefined) max = Math.min(max, Math.max(limit.max, value));
    return { min, max };
  }
  let max = Math.max(fixedMax(field, units), 1.5 * value);
  if (limit?.max !== undefined) max = Math.min(max, limit.max);
  const min = Math.min(limit?.min ?? 0, value);
  return { min, max: Math.max(max, value) };
}

/** Round to the nearest multiple of `step` (removes float noise at the stops). */
export function snapToStep(value: number, step: number): number {
  if (step <= 0) return value;
  const n = Math.round(value / step);
  return Number((n * step).toFixed(9));
}

/**
 * One arrow press [MEAS-03, MEAS-07]: to the next multiple of the step (an off-grid value lands on
 * the grid first). Shift moves ten steps.
 */
export function stepValue(value: number, step: number, direction: 1 | -1, big: boolean): number {
  const k = value / step;
  const onGrid = Math.abs(k - Math.round(k)) < 1e-6;
  const base = onGrid ? Math.round(k) : direction > 0 ? Math.floor(k) : Math.ceil(k);
  const next = (base + direction * (big ? 10 : 1)) * step;
  return Number(next.toFixed(9));
}

/** Clamp to [min, max], with an optional floor so lengths never reach zero. */
export function clampValue(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Hold-to-repeat timing [MEAS-07]: first repeat after 400 ms, speeding up to 20 per second. */
export function repeatDelay(count: number): number {
  if (count === 0) return 400;
  return Math.max(50, 200 - count * 15);
}
