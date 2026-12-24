/**
 * Turned parts [PART-04]: the profile (diameter along the length, as fractions) revolved about
 * the part's L axis, with the square sections left at full blank size for joinery.
 */

import type { Curve2D, TurnedShape, Vec2 } from "../../model/types.ts";
import { flattenCurve } from "../curves/curves.ts";

/** The smallest diameter a profile may turn to, as a fraction of the blank. */
export const MIN_TURNED = 0.05;

/** The profile's points in (x along L, radius), model units. */
export function turnedProfile(shape: TurnedShape, chordError: number): Vec2[] {
  const { length: L, diameter: d } = shape;
  const pts = flattenCurve(shape.profile, chordError / Math.max(L, d, 1e-9));
  return pts.map(([x, y]) => [x * L, (Math.min(1, Math.max(MIN_TURNED, y)) * d) / 2]);
}

/** The polygon to revolve: (radius, height along L), closed down the axis. */
export function turnedPolygon(shape: TurnedShape, chordError: number): Vec2[] {
  const prof = turnedProfile(shape, chordError);
  const out: Vec2[] = [[0, 0]];
  for (const [x, r] of prof) {
    const last = out.at(-1) as Vec2;
    if (Math.abs(last[1] - x) < 1e-12 && Math.abs(last[0] - r) < 1e-12) continue;
    out.push([r, x]);
  }
  out.push([0, shape.length]);
  return out;
}

/** Why a profile can't be turned: it must run from end to end without turning back. */
export function profileProblem(profile: Curve2D): string | undefined {
  const pts = flattenCurve(profile, 0.002);
  const first = pts[0];
  const last = pts.at(-1);
  if (!first || !last || pts.length < 2) return "A turning profile needs two points or more.";
  if (Math.abs(first[0]) > 1e-6 || Math.abs(last[0] - 1) > 1e-6)
    return "A turning profile runs from one end of the part to the other.";
  for (let i = 1; i < pts.length; i++)
    if ((pts[i]?.[0] ?? 0) < (pts[i - 1]?.[0] ?? 0) - 1e-6)
      return "A turning profile can't double back along the length.";
  if (pts.some(([, y]) => y > 1 + 1e-6)) return "A turning can't be wider than its blank.";
  if (pts.some(([, y]) => y < MIN_TURNED - 1e-6)) return "The turning is too thin there.";
  return undefined;
}

/**
 * A turned leg's default, standing on its L- end: a long taper up from the foot, a swelling,
 * a bead, then a square section at the top (L+) for the aprons.
 */
export function defaultTurned(units: "in" | "mm"): TurnedShape {
  const inch = units === "in";
  const length = inch ? 28 : 710;
  const diameter = inch ? 1.75 : 45;
  const square = inch ? 5.5 : 140;
  const e = 1 - square / length;
  return {
    length,
    diameter,
    squares: [{ from: length - square, to: length }],
    profile: {
      start: [0, 0.5],
      segs: [
        { kind: "line", to: [0.03, 0.5] },
        {
          kind: "fair",
          via: [
            [0.4, 0.72],
            [e - 0.12, 0.9],
          ],
          to: [e - 0.05, 0.8],
        },
        // A bead: a fair curve, since the profile's fractions stretch an arc out of round.
        { kind: "fair", via: [[e - 0.03, 0.95]], to: [e - 0.01, 0.8] },
        { kind: "line", to: [e, 1] },
        { kind: "line", to: [1, 1] },
      ],
    },
  };
}
