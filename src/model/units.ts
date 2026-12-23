/**
 * Model units and numeric tolerance [MODEL-04, MODEL-09].
 *
 * Every length is stored as a float64 in the model's canonical unit: inches for imperial models,
 * millimeters for metric ones. Nothing is ever converted between the two [OS-05].
 */

export type Units = "in" | "mm";

/** Comparison tolerance per unit: 0.001″ or 0.01 mm. */
export const EPS: Readonly<Record<Units, number>> = { in: 0.001, mm: 0.01 };

export function eps(units: Units): number {
  return EPS[units];
}

/** True when two lengths are equal within the model tolerance. */
export function nearlyEqual(a: number, b: number, units: Units): boolean {
  return Math.abs(a - b) <= EPS[units];
}

/** Unit suffix used when a length is shown with its unit. */
export function unitSuffix(units: Units): string {
  return units === "in" ? '"' : " mm";
}
