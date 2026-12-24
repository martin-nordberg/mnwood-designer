/**
 * The bounds of a solid recipe [§5.4, OUT-03]. A box cut down by planes (miters, dovetails) is
 * bounded by the corners of what's left, not the box it started as: those are where three of
 * its planes meet inside all the others.
 */

import type { Vec2, Vec3 } from "../model/types.ts";
import type { SolidSpec } from "./evaluate.ts";

export interface Bounds3 {
  min: Vec3;
  max: Vec3;
}

type Plane = { n: Vec3; d: number }; // points x with n·x ≥ d

const empty = (): Bounds3 => ({
  min: [Infinity, Infinity, Infinity],
  max: [-Infinity, -Infinity, -Infinity],
});
const add = (b: Bounds3, p: readonly number[]) => {
  for (let i = 0; i < 3; i++) {
    b.min[i] = Math.min(b.min[i] ?? 0, p[i] ?? 0);
    b.max[i] = Math.max(b.max[i] ?? 0, p[i] ?? 0);
  }
};

/** Where three planes meet, if they do. */
function meet(a: Plane, b: Plane, c: Plane): Vec3 | undefined {
  const [a1, a2, a3] = a.n;
  const [b1, b2, b3] = b.n;
  const [c1, c2, c3] = c.n;
  const det = a1 * (b2 * c3 - b3 * c2) - a2 * (b1 * c3 - b3 * c1) + a3 * (b1 * c2 - b2 * c1);
  if (Math.abs(det) < 1e-12) return undefined;
  const x =
    (a.d * (b2 * c3 - b3 * c2) - a2 * (b.d * c3 - b3 * c.d) + a3 * (b.d * c2 - b2 * c.d)) / det;
  const y =
    (a1 * (b.d * c3 - b3 * c.d) - a.d * (b1 * c3 - b3 * c1) + a3 * (b1 * c.d - b.d * c1)) / det;
  const z =
    (a1 * (b2 * c.d - b.d * c2) - a2 * (b1 * c.d - b.d * c1) + a.d * (b1 * c2 - b2 * c1)) / det;
  return [x, y, z];
}

/** The bounds of a box cut down by planes: the corners of the convex solid left. */
export function trimmedBoxBounds(min: Vec3, max: Vec3, planes: Plane[]): Bounds3 {
  const all: Plane[] = [
    { n: [1, 0, 0], d: min[0] },
    { n: [-1, 0, 0], d: -max[0] },
    { n: [0, 1, 0], d: min[1] },
    { n: [0, -1, 0], d: -max[1] },
    { n: [0, 0, 1], d: min[2] },
    { n: [0, 0, -1], d: -max[2] },
    ...planes,
  ];
  const out = empty();
  const scale = Math.max(1, ...min.map(Math.abs), ...max.map(Math.abs));
  const tol = 1e-9 * scale;
  for (let i = 0; i < all.length; i++)
    for (let j = i + 1; j < all.length; j++)
      for (let k = j + 1; k < all.length; k++) {
        const p = meet(all[i] as Plane, all[j] as Plane, all[k] as Plane);
        if (!p) continue;
        if (all.every((q) => q.n[0] * p[0] + q.n[1] * p[1] + q.n[2] * p[2] >= q.d - tol))
          add(out, p);
      }
  return out;
}

/** Corners of a prism: its outline at both ends, through its matrix (column-major). */
function prismBounds(outline: readonly Vec2[], m: readonly number[], length: number): Bounds3 {
  const out = empty();
  for (const [x, y] of outline)
    for (const z of [0, length])
      add(out, [
        (m[0] ?? 0) * x + (m[4] ?? 0) * y + (m[8] ?? 0) * z + (m[12] ?? 0),
        (m[1] ?? 0) * x + (m[5] ?? 0) * y + (m[9] ?? 0) * z + (m[13] ?? 0),
        (m[2] ?? 0) * x + (m[6] ?? 0) * y + (m[10] ?? 0) * z + (m[14] ?? 0),
      ]);
  return out;
}

/**
 * A solid recipe's bounds, in the part's frame. `nominal`: a trimmed solid keeps the bounds it
 * had before its trims (a tenon mitered inside a leg is still its full length on a drawing).
 */
export function specBounds(s: SolidSpec, nominal = false): Bounds3 {
  switch (s.kind) {
    case "box":
      return { min: [...s.min], max: [...s.max] };
    case "cylinder": {
      const ax = ({ L: 0, W: 1, T: 2 } as const)[s.axis];
      const min = s.origin.map((v) => v - s.radius) as Vec3;
      const max = s.origin.map((v) => v + s.radius) as Vec3;
      min[ax] = s.origin[ax];
      max[ax] = s.origin[ax] + s.length;
      return { min, max };
    }
    case "prism":
      return prismBounds(s.outline, s.matrix, s.length);
    case "rod": {
      // The ends' boxes, grown by the radius: a little generous for a slanted rod.
      const out = empty();
      for (const p of [s.from, s.to]) {
        add(
          out,
          p.map((v) => v - s.radius),
        );
        add(
          out,
          p.map((v) => v + s.radius),
        );
      }
      return out;
    }
    case "union": {
      const out = empty();
      for (const p of s.parts) {
        const b = specBounds(p, nominal);
        add(out, b.min);
        add(out, b.max);
      }
      return out;
    }
    case "trim": {
      if (nominal) return specBounds(s.spec, true);
      // Trims of a box: exact; of anything else, the untrimmed bounds (a safe overestimate).
      const planes: Plane[] = [];
      let inner: SolidSpec = s;
      while (inner.kind === "trim") {
        planes.push({ n: inner.normal, d: inner.offset });
        inner = inner.spec;
      }
      if (inner.kind === "box") return trimmedBoxBounds(inner.min, inner.max, planes);
      return specBounds(inner);
    }
  }
}
