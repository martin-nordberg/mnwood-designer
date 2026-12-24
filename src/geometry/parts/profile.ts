/**
 * Curved, extruded parts [PART-05]: a closed outline in the L–W plane, as fractions of L and W,
 * extruded through T.
 */

import type { Curve2D, ProfileShape, Vec2 } from "../../model/types.ts";
import { flattenCurve } from "../curves/curves.ts";

/** Twice the signed area (positive counter-clockwise). */
export function signedArea2(pts: readonly Vec2[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i] as Vec2;
    const q = pts[(i + 1) % pts.length] as Vec2;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a;
}

/** The outline's points in model units, counter-clockwise, without the closing repeat. */
export function profilePolygon(shape: ProfileShape, chordError: number): Vec2[] {
  const { length: L, width: W } = shape;
  const pts = flattenCurve(shape.outline, chordError / Math.max(L, W, 1e-9)).map(
    ([x, y]) => [x * L, y * W] as Vec2,
  );
  const first = pts[0];
  const last = pts.at(-1);
  if (first && last && Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-9) pts.pop();
  return signedArea2(pts) < 0 ? pts.reverse() : pts;
}

export function crosses(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const o = (p: Vec2, q: Vec2, r: Vec2) =>
    (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(c, d, a);
  const d2 = o(c, d, b);
  const d3 = o(a, b, c);
  const d4 = o(a, b, d);
  return (
    ((d1 > 1e-12 && d2 < -1e-12) || (d1 < -1e-12 && d2 > 1e-12)) &&
    ((d3 > 1e-12 && d4 < -1e-12) || (d3 < -1e-12 && d4 > 1e-12))
  );
}

/** Why an outline can't be cut: closed, inside its blank, not crossing itself. */
export function outlineProblem(outline: Curve2D): string | undefined {
  const pts = flattenCurve(outline, 0.002);
  const first = pts[0];
  const last = pts.at(-1);
  if (!first || !last || pts.length < 4) return "An outline needs three corners or more.";
  if (Math.hypot(first[0] - last[0], first[1] - last[1]) > 1e-6)
    return "An outline must close: its last point is its first.";
  if (pts.some(([x, y]) => x < -1e-6 || x > 1 + 1e-6 || y < -1e-6 || y > 1 + 1e-6))
    return "The outline goes outside the part's blank.";
  const ring = pts.slice(0, -1);
  if (Math.abs(signedArea2(ring)) < 1e-6) return "The outline encloses nothing.";
  return selfCrossing(ring) ? "The outline crosses itself." : undefined;
}

/** Whether a closed ring of points crosses itself. */
export function selfCrossing(ring: readonly Vec2[]): boolean {
  const n = ring.length;
  for (let i = 0; i < n; i++)
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const a = ring[i] as Vec2;
      const b = ring[(i + 1) % n] as Vec2;
      if (crosses(a, b, ring[j] as Vec2, ring[(j + 1) % n] as Vec2)) return true;
    }
  return false;
}

/** A bracket foot: square at the back and top, an ogee-like sweep down to the toe. */
export function defaultProfile(units: "in" | "mm"): ProfileShape {
  const inch = units === "in";
  return {
    length: inch ? 6 : 150,
    width: inch ? 5 : 125,
    thickness: inch ? 0.75 : 19,
    outline: {
      start: [0, 0],
      segs: [
        { kind: "line", to: [0.3, 0] },
        {
          kind: "fair",
          via: [
            [0.45, 0.2],
            [0.7, 0.35],
          ],
          to: [1, 0.55],
        },
        { kind: "line", to: [1, 1] },
        { kind: "line", to: [0, 1] },
        { kind: "line", to: [0, 0] },
      ],
    },
  };
}
