/**
 * Hidden-line removal for drawings (design §13.2) [OUT-02]: 2-D line work for one view
 * direction. Orthographic, so a point is hidden exactly when some triangle covers it in the
 * view plane and lies nearer the viewer.
 *
 * 1. Edges: every part's feature edges, plus silhouette edges for this direction (a mesh edge
 *    between a triangle facing the viewer and one facing away; these outline curved parts).
 * 2. Visibility can only change where an edge's projection crosses another edge's (occluders'
 *    outlines are edges too), so edges are split at those crossings.
 * 3. Each piece's midpoint is tested against the triangles over it (a 2-D grid finds them).
 * 4. Pieces that continue each other with the same visibility are joined into polylines.
 */

import type { MeshData } from "../../geometry/kernel/interface.ts";

export type V3 = [number, number, number];

export interface ViewBasis {
  right: V3;
  up: V3;
  /** The direction the view looks (away from the viewer). */
  dir: V3;
}

export interface HlrPart {
  mesh: MeshData;
  /** Feature-edge segments in the part's local frame, xyz pairs. */
  edges: Float32Array;
  /** Local → world, column-major 4 × 4. */
  matrix: ArrayLike<number>;
}

export interface Polyline {
  /** x, y pairs in view coordinates (along right and up), model units. */
  points: number[];
  visible: boolean;
}

export interface ViewLines {
  lines: Polyline[];
  /** View-plane bounds of everything drawn: [minX, minY, maxX, maxY]. */
  bounds: [number, number, number, number];
}

interface Seg {
  a: V3; // view coordinates: x, y, depth toward the viewer
  b: V3;
}

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function transform(m: ArrayLike<number>, x: number, y: number, z: number): V3 {
  return [
    (m[0] ?? 0) * x + (m[4] ?? 0) * y + (m[8] ?? 0) * z + (m[12] ?? 0),
    (m[1] ?? 0) * x + (m[5] ?? 0) * y + (m[9] ?? 0) * z + (m[13] ?? 0),
    (m[2] ?? 0) * x + (m[6] ?? 0) * y + (m[10] ?? 0) * z + (m[14] ?? 0),
  ];
}

/** A 2-D bucket grid over the view plane. */
class Grid<T> {
  private readonly cells = new Map<number, T[]>();
  constructor(
    private readonly x0: number,
    private readonly y0: number,
    private readonly size: number,
  ) {}
  private range(minX: number, minY: number, maxX: number, maxY: number) {
    const s = this.size;
    return [
      Math.floor((minX - this.x0) / s),
      Math.floor((minY - this.y0) / s),
      Math.floor((maxX - this.x0) / s),
      Math.floor((maxY - this.y0) / s),
    ] as const;
  }
  add(item: T, minX: number, minY: number, maxX: number, maxY: number) {
    const [i0, j0, i1, j1] = this.range(minX, minY, maxX, maxY);
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const k = i * 100003 + j;
        const list = this.cells.get(k);
        if (list) list.push(item);
        else this.cells.set(k, [item]);
      }
  }
  /** Items whose cells overlap the box (each once). */
  query(minX: number, minY: number, maxX: number, maxY: number, out: Set<T>): Set<T> {
    out.clear();
    const [i0, j0, i1, j1] = this.range(minX, minY, maxX, maxY);
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++)
        for (const t of this.cells.get(i * 100003 + j) ?? []) out.add(t);
    return out;
  }
}

/** Line work for a view of `parts`. `eps` is the model's tolerance (lengths). */
export function hiddenLines(parts: readonly HlrPart[], view: ViewBasis, eps: number): ViewLines {
  const toward: V3 = [-view.dir[0], -view.dir[1], -view.dir[2]];
  const project = (p: V3): V3 => [dot(p, view.right), dot(p, view.up), dot(p, toward)];

  // Triangles and edges in view coordinates.
  const tris: V3[][] = [];
  const segs: Seg[] = [];
  for (const part of parts) {
    const { positions, indices } = part.mesh;
    const verts: V3[] = [];
    for (let i = 0; i < positions.length; i += 3)
      verts.push(
        project(
          transform(part.matrix, positions[i] ?? 0, positions[i + 1] ?? 0, positions[i + 2] ?? 0),
        ),
      );
    const facing: boolean[] = [];
    for (let t = 0; t < indices.length; t += 3) {
      const a = verts[indices[t] ?? 0] as V3;
      const b = verts[indices[t + 1] ?? 0] as V3;
      const c = verts[indices[t + 2] ?? 0] as V3;
      // Signed area in the view plane; a mirrored part (negative determinant) flips the winding.
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      tris.push([a, b, c]);
      facing.push(area > 0);
    }
    const m = part.matrix;
    const det =
      (m[0] ?? 0) * ((m[5] ?? 0) * (m[10] ?? 0) - (m[6] ?? 0) * (m[9] ?? 0)) -
      (m[4] ?? 0) * ((m[1] ?? 0) * (m[10] ?? 0) - (m[2] ?? 0) * (m[9] ?? 0)) +
      (m[8] ?? 0) * ((m[1] ?? 0) * (m[6] ?? 0) - (m[2] ?? 0) * (m[5] ?? 0));
    if (det < 0) for (let i = 0; i < facing.length; i++) facing[i] = !facing[i];
    // Silhouettes: mesh edges between a front-facing and a back-facing triangle.
    const owner = new Map<string, number>();
    for (let t = 0; t < indices.length / 3; t++)
      for (let e = 0; e < 3; e++) {
        const i = indices[t * 3 + e] ?? 0;
        const j = indices[t * 3 + ((e + 1) % 3)] ?? 0;
        const key = i < j ? `${i},${j}` : `${j},${i}`;
        const other = owner.get(key);
        if (other === undefined) owner.set(key, t);
        else {
          owner.delete(key);
          if (facing[t] !== facing[other]) segs.push({ a: verts[i] as V3, b: verts[j] as V3 });
        }
      }
    const ed = part.edges;
    for (let i = 0; i < ed.length; i += 6)
      segs.push({
        a: project(transform(m, ed[i] ?? 0, ed[i + 1] ?? 0, ed[i + 2] ?? 0)),
        b: project(transform(m, ed[i + 3] ?? 0, ed[i + 4] ?? 0, ed[i + 5] ?? 0)),
      });
  }

  // Bounds and grids.
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const s of segs)
    for (const p of [s.a, s.b]) {
      minX = Math.min(minX, p[0]);
      minY = Math.min(minY, p[1]);
      maxX = Math.max(maxX, p[0]);
      maxY = Math.max(maxY, p[1]);
    }
  if (!segs.length) return { lines: [], bounds: [0, 0, 0, 0] };
  const span = Math.max(maxX - minX, maxY - minY, eps);
  const cell = span / Math.max(8, Math.min(256, Math.sqrt(segs.length + tris.length)));
  const triGrid = new Grid<number>(minX, minY, cell);
  tris.forEach((t, i) => {
    const xs = t.map((p) => p[0]);
    const ys = t.map((p) => p[1]);
    triGrid.add(i, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
  });
  const segGrid = new Grid<number>(minX, minY, cell);
  segs.forEach((s, i) => {
    segGrid.add(
      i,
      Math.min(s.a[0], s.b[0]),
      Math.min(s.a[1], s.b[1]),
      Math.max(s.a[0], s.b[0]),
      Math.max(s.a[1], s.b[1]),
    );
  });

  const hiddenAt = (x: number, y: number, z: number, found: Set<number>): boolean => {
    triGrid.query(x, y, x, y, found);
    for (const i of found) {
      const [a, b, c] = tris[i] as [V3, V3, V3];
      const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
      if (Math.abs(d) < 1e-14) continue; // edge-on
      const l1 = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / d;
      const l2 = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / d;
      const l3 = 1 - l1 - l2;
      const inside = -1e-9;
      if (l1 < inside || l2 < inside || l3 < inside) continue;
      const depth = l1 * a[2] + l2 * b[2] + l3 * c[2];
      if (depth > z + eps) return true;
    }
    return false;
  };

  // Split each edge where other edges cross it, then test the pieces.
  const pieces: { a: [number, number]; b: [number, number]; visible: boolean }[] = [];
  const near = new Set<number>();
  const found = new Set<number>();
  segs.forEach((s, si) => {
    const dx = s.b[0] - s.a[0];
    const dy = s.b[1] - s.a[1];
    const len2 = dx * dx + dy * dy;
    if (len2 < eps * eps) return; // seen end-on: a point
    const ts = [0, 1];
    segGrid.query(
      Math.min(s.a[0], s.b[0]),
      Math.min(s.a[1], s.b[1]),
      Math.max(s.a[0], s.b[0]),
      Math.max(s.a[1], s.b[1]),
      near,
    );
    for (const oi of near) {
      if (oi === si) continue;
      const o = segs[oi] as Seg;
      const ex = o.b[0] - o.a[0];
      const ey = o.b[1] - o.a[1];
      const den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-12) continue; // parallel
      const t = ((o.a[0] - s.a[0]) * ey - (o.a[1] - s.a[1]) * ex) / den;
      const u = ((o.a[0] - s.a[0]) * dy - (o.a[1] - s.a[1]) * dx) / den;
      if (t > 1e-9 && t < 1 - 1e-9 && u >= -1e-9 && u <= 1 + 1e-9) ts.push(t);
    }
    ts.sort((p, q) => p - q);
    for (let k = 0; k + 1 < ts.length; k++) {
      const t0 = ts[k] as number;
      const t1 = ts[k + 1] as number;
      if ((t1 - t0) * Math.sqrt(len2) < eps) continue;
      const tm = (t0 + t1) / 2;
      const at = (t: number): V3 => [
        s.a[0] + dx * t,
        s.a[1] + dy * t,
        s.a[2] + (s.b[2] - s.a[2]) * t,
      ];
      const m = at(tm);
      const p0 = at(t0);
      const p1 = at(t1);
      pieces.push({
        a: [p0[0], p0[1]],
        b: [p1[0], p1[1]],
        visible: !hiddenAt(m[0], m[1], m[2], found),
      });
    }
  });

  return { lines: joinPieces(pieces, eps), bounds: [minX, minY, maxX, maxY] };
}

/** Join collinear pieces that meet end to end with the same visibility; drop exact duplicates. */
function joinPieces(
  pieces: { a: [number, number]; b: [number, number]; visible: boolean }[],
  eps: number,
): Polyline[] {
  const q = (v: number) => Math.round(v / eps);
  const keyOf = (p: [number, number]) => `${q(p[0])},${q(p[1])}`;
  // A visible piece wins over a hidden one on the same span (two parts' edges on one line).
  const seen = new Map<string, number>();
  const unique: typeof pieces = [];
  for (const p of pieces) {
    const [k1, k2] = [keyOf(p.a), keyOf(p.b)];
    const key = k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`;
    const at = seen.get(key);
    if (at === undefined) {
      seen.set(key, unique.length);
      unique.push(p);
    } else if (p.visible) (unique[at] as (typeof pieces)[number]).visible = true;
  }
  const ends = new Map<string, number[]>();
  unique.forEach((p, i) => {
    for (const e of [keyOf(p.a), keyOf(p.b)]) {
      const list = ends.get(e);
      if (list) list.push(i);
      else ends.set(e, [i]);
    }
  });
  const used = new Uint8Array(unique.length);
  const dir = (p: (typeof pieces)[number]) => {
    const dx = p.b[0] - p.a[0];
    const dy = p.b[1] - p.a[1];
    const l = Math.hypot(dx, dy) || 1;
    return [dx / l, dy / l] as const;
  };
  const out: Polyline[] = [];
  unique.forEach((start, i) => {
    if (used[i]) return;
    used[i] = 1;
    const [ux, uy] = dir(start);
    let a = start.a;
    let b = start.b;
    // Extend at each end through exactly one collinear continuation.
    for (const atEnd of [true, false]) {
      for (;;) {
        const tip = atEnd ? b : a;
        const next = (ends.get(keyOf(tip)) ?? []).find((j) => {
          if (used[j]) return false;
          const p = unique[j] as (typeof pieces)[number];
          if (p.visible !== start.visible) return false;
          const [vx, vy] = dir(p);
          return Math.abs(ux * vy - uy * vx) < 1e-6;
        });
        if (next === undefined) break;
        used[next] = 1;
        const p = unique[next] as (typeof pieces)[number];
        const far = keyOf(p.a) === keyOf(tip) ? p.b : p.a;
        if (atEnd) b = far;
        else a = far;
      }
    }
    out.push({ points: [a[0], a[1], b[0], b[1]], visible: start.visible });
  });
  return out;
}
