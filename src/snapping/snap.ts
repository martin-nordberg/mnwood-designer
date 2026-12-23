/**
 * Snapping and inference (design §8.4) [SEL-16, SEL-18]. Candidates come from the parts' body
 * boxes: vertices, edge midpoints, face centers and edges, plus the UCS origin. Priority:
 * vertex > midpoint > face center > origin > alignment > edge > increment. A held Shift turns
 * snapping off (the callers skip it).
 */

import { Vector3 } from "three";
import { localBox, worldMatrix } from "../model/transforms.ts";
import type { InstId, Model } from "../model/types.ts";

export const SNAP_PX = 12;

export type SnapKind =
  "vertex" | "midpoint" | "faceCenter" | "origin" | "alignment" | "edge" | "increment" | "free";

export interface SnapPoint {
  kind: "vertex" | "midpoint" | "faceCenter" | "origin";
  point: Vector3;
  inst?: InstId;
}

export interface SnapEdge {
  a: Vector3;
  b: Vector3;
  inst: InstId;
}

export interface Candidates {
  points: SnapPoint[];
  edges: SnapEdge[];
}

export interface Guide {
  from: Vector3;
  to: Vector3;
}

export interface SnapResult {
  point: Vector3;
  kind: SnapKind;
  guides: Guide[];
}

const PRIORITY: Record<SnapPoint["kind"], number> = {
  vertex: 0,
  midpoint: 1,
  faceCenter: 2,
  origin: 3,
};

/** Box corners in (x, y, z) bit order. */
const EDGES: [number, number][] = [
  [0, 1],
  [2, 3],
  [4, 5],
  [6, 7],
  [0, 2],
  [1, 3],
  [4, 6],
  [5, 7],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
];

/** Snap candidates from the given parts' bodies and the UCS origin. */
export function partCandidates(model: Model, ids: Iterable<InstId>): Candidates {
  const points: SnapPoint[] = [{ kind: "origin", point: new Vector3(...model.ucsOrigin) }];
  const edges: SnapEdge[] = [];
  for (const id of ids) {
    const inst = model.instances[id];
    const def = inst && model.definitions[inst.defId];
    if (!def) continue;
    const b = localBox(def);
    const m = worldMatrix(model, id);
    const corners: Vector3[] = [];
    for (let i = 0; i < 8; i++)
      corners.push(
        new Vector3(
          i & 1 ? b.max.x : b.min.x,
          i & 2 ? b.max.y : b.min.y,
          i & 4 ? b.max.z : b.min.z,
        ).applyMatrix4(m),
      );
    for (const c of corners) points.push({ kind: "vertex", point: c, inst: id });
    for (const [i, j] of EDGES) {
      const a = corners[i] as Vector3;
      const e = corners[j] as Vector3;
      points.push({ kind: "midpoint", point: a.clone().lerp(e, 0.5), inst: id });
      edges.push({ a, b: e, inst: id });
    }
    const center = b.getCenter(new Vector3());
    for (const axis of [0, 1, 2] as const)
      for (const end of [b.min, b.max]) {
        const c = center.clone();
        c.setComponent(axis, end.getComponent(axis));
        points.push({ kind: "faceCenter", point: c.applyMatrix4(m), inst: id });
      }
  }
  return { points, edges };
}

export interface PlaneLike {
  origin: Vector3;
  u: Vector3;
  v: Vector3;
  n: Vector3;
}

export interface PlaneSnapInput {
  /** The pointer's point on the plane. */
  raw: Vector3;
  plane: PlaneLike;
  pointer: { x: number; y: number };
  toScreen: (p: Vector3) => { x: number; y: number };
  candidates: Candidates;
  unitsPerPx: number;
  step: number;
  radiusPx?: number;
  /** Return snapped points where they are, not moved onto the plane (picking a 3-D point). */
  keepDepth?: boolean;
}

/** The point on the plane straight behind (along n) a candidate. */
function ontoPlane(plane: PlaneLike, p: Vector3): Vector3 {
  return p.clone().addScaledVector(plane.n, -p.clone().sub(plane.origin).dot(plane.n));
}

/** Snap a point on a drawing plane. */
export function snapOnPlane(s: PlaneSnapInput): SnapResult {
  const r = s.radiusPx ?? SNAP_PX;
  const dist = (p: Vector3) => {
    const q = s.toScreen(p);
    return Math.hypot(q.x - s.pointer.x, q.y - s.pointer.y);
  };
  // 1. Points, by priority then distance.
  let best: { p: SnapPoint; d: number } | undefined;
  for (const p of s.candidates.points) {
    const d = dist(p.point);
    if (d > r) continue;
    if (
      !best ||
      PRIORITY[p.kind] < PRIORITY[best.p.kind] ||
      (PRIORITY[p.kind] === PRIORITY[best.p.kind] && d < best.d)
    )
      best = { p, d };
  }
  if (best)
    return {
      point: s.keepDepth ? best.p.point.clone() : ontoPlane(s.plane, best.p.point),
      kind: best.p.kind,
      guides: [],
    };

  // 2. Alignment with other parts along the plane's axes, then increments for what is left.
  const tol = r * s.unitsPerPx;
  const rel = s.raw.clone().sub(s.plane.origin);
  const coords = [rel.dot(s.plane.u), rel.dot(s.plane.v)];
  const axes = [s.plane.u, s.plane.v];
  const guides: Guide[] = [];
  let aligned = false;
  const snapped = coords.map((c, i) => {
    const axis = axes[i] as Vector3;
    let near: { value: number; from: Vector3; d: number } | undefined;
    for (const p of s.candidates.points) {
      if (p.kind === "midpoint") continue;
      const value = p.point.clone().sub(s.plane.origin).dot(axis);
      const d = Math.abs(value - c);
      if (d <= tol && (!near || d < near.d)) near = { value, from: p.point, d };
    }
    if (near) {
      aligned = true;
      guides.push({ from: ontoPlane(s.plane, near.from), to: new Vector3() });
      return near.value;
    }
    return s.step > 0 ? Math.round(c / s.step) * s.step : c;
  });
  const point = s.plane.origin
    .clone()
    .addScaledVector(s.plane.u, snapped[0] ?? 0)
    .addScaledVector(s.plane.v, snapped[1] ?? 0);
  for (const g of guides) g.to.copy(point);
  if (aligned) return { point, kind: "alignment", guides };

  // 3. Edges (closest point on a body edge under the pointer), projected onto the plane.
  let edge: { p: Vector3; d: number } | undefined;
  for (const e of s.candidates.edges) {
    const a = s.toScreen(e.a);
    const b = s.toScreen(e.b);
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const len2 = abx * abx + aby * aby;
    const t =
      len2 > 0
        ? Math.max(0, Math.min(1, ((s.pointer.x - a.x) * abx + (s.pointer.y - a.y) * aby) / len2))
        : 0;
    const d = Math.hypot(a.x + abx * t - s.pointer.x, a.y + aby * t - s.pointer.y);
    if (d <= r / 2 && (!edge || d < edge.d)) edge = { p: e.a.clone().lerp(e.b, t), d };
  }
  if (edge) return { point: ontoPlane(s.plane, edge.p), kind: "edge", guides: [] };
  return { point, kind: s.step > 0 ? "increment" : "free", guides: [] };
}

/**
 * Flush alignment along one direction [SEL-16]: the moving coordinates (e.g. a face, or both ends
 * of a box) shifted by `delta`; if one lands within `tol` of a candidate's coordinate, the delta
 * that makes them equal, and a guide.
 */
export function alignAlong(
  dir: Vector3,
  moving: readonly Vector3[],
  delta: number,
  candidates: Candidates,
  tol: number,
): { delta: number; guide: Guide } | undefined {
  let best: { delta: number; guide: Guide; d: number } | undefined;
  for (const m of moving) {
    const at = m.dot(dir) + delta;
    for (const p of candidates.points) {
      if (p.kind === "midpoint" || p.kind === "faceCenter") continue;
      const target = p.point.dot(dir);
      const d = Math.abs(target - at);
      if (d <= tol && (!best || d < best.d)) {
        const snappedDelta = target - m.dot(dir);
        const to = m.clone().addScaledVector(dir, snappedDelta);
        best = { delta: snappedDelta, guide: { from: p.point.clone(), to }, d };
      }
    }
  }
  return best && { delta: best.delta, guide: best.guide };
}
