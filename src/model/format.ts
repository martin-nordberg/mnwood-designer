/**
 * Length formatting for display [MODEL-05, MODEL-06, DIM-05]. See docs/design.md §4.
 */

import { type Units, unitSuffix } from "./units.ts";

export interface FormatOptions {
  units: Units;
  /** Inch models only: show fractions or decimals. */
  display?: "fraction" | "decimal";
  /** Fraction denominator: 16 for general dimensions, 64 for joinery [MODEL-06]. */
  denominator?: number;
  /** Decimal places for inch decimals (default 3). */
  decimals?: number;
  /** Append the unit (″ or mm). */
  withUnit?: boolean;
}

/** Below this, a value counts as exact at the chosen precision (float noise only). */
const EXACT = 1e-9;

/** Mark for a value just above or below the shown fraction. U+2212 avoids confusion with a sign. */
export const ABOVE_MARK = "+";
export const BELOW_MARK = "\u2212";

function gcd(a: number, b: number): number {
  let x = a;
  let y = b;
  while (y) [x, y] = [y, x % y];
  return x;
}

function trimDecimal(value: number, places: number): string {
  const s = value.toFixed(places);
  return s.includes(".") ? s.replace(/\.?0+$/, "") : s;
}

/** Format a length in the model's units. */
export function formatLength(value: number, options: FormatOptions): string {
  const { units, withUnit = false } = options;
  const suffix = withUnit ? unitSuffix(units) : "";

  if (units === "mm") {
    // Whole millimeters, plus one decimal place when needed.
    const text = trimDecimal(value, 1);
    return (text === "-0" ? "0" : text) + suffix;
  }

  if (options.display === "decimal") {
    const text = trimDecimal(value, options.decimals ?? 3);
    return (text === "-0" ? "0" : text) + suffix;
  }

  return formatFraction(value, options.denominator ?? 16) + suffix;
}

/** Inches as a reduced mixed number at `denominator` precision, e.g. "3 1/2", "15/32", "3 5/16+". */
export function formatFraction(value: number, denominator: number): string {
  const negative = value < 0;
  const abs = Math.abs(value);
  const steps = Math.round(abs * denominator);
  const shown = steps / denominator;
  const whole = Math.floor(steps / denominator);
  let num = steps - whole * denominator;
  let den = denominator;
  if (num !== 0) {
    const g = gcd(num, den);
    num /= g;
    den /= g;
  }

  let text: string;
  if (num === 0) text = String(whole);
  else if (whole === 0) text = `${num}/${den}`;
  else text = `${whole} ${num}/${den}`;

  if (negative && steps !== 0) text = `-${text}`;

  const diff = abs - shown;
  if (Math.abs(diff) > EXACT * Math.max(1, abs)) {
    // Mark direction relative to the signed value.
    const above = negative ? diff < 0 : diff > 0;
    text += above ? ABOVE_MARK : BELOW_MARK;
  }
  return text;
}

/**
 * Format a length the way a model's settings ask for: general or joinery precision [MODEL-06].
 * For mm, the precision is the number of decimal places shown at most.
 */
export function formatForSettings(
  value: number,
  settings: {
    units: Units;
    display: "fraction" | "decimal";
    precisionGeneral: number;
    precisionJoinery: number;
  },
  options: { joinery?: boolean; withUnit?: boolean } = {},
): string {
  const precision = options.joinery ? settings.precisionJoinery : settings.precisionGeneral;
  if (settings.units === "mm") {
    const text = trimDecimal(value, Math.max(0, Math.min(3, precision)));
    return (text === "-0" ? "0" : text) + (options.withUnit ? unitSuffix("mm") : "");
  }
  return formatLength(value, {
    units: "in",
    display: settings.display,
    denominator: precision,
    decimals: 3,
    withUnit: options.withUnit,
  });
}
