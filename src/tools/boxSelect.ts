/**
 * Box selection [SEL-11]: dragging left to right selects parts entirely inside the box (window);
 * right to left selects parts the box touches (crossing). Parts are tested by the screen outline
 * of their body box.
 */

import { Vector3 } from "three";
import { localBox, worldMatrix } from "../model/transforms.ts";
import type { InstId, Model } from "../model/types.ts";

export interface P2 {
  x: number;
  y: number;
}

export interface ScreenRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export type BoxMode = "window" | "crossing";

/** Window when dragged to the right, crossing when dragged to the left. */
export function boxMode(start: P2, end: P2): BoxMode {
  return end.x >= start.x ? "window" : "crossing";
}

export function normalizeRect(a: P2, b: P2): ScreenRect {
  return {
    x0: Math.min(a.x, b.x),
    y0: Math.min(a.y, b.y),
    x1: Math.max(a.x, b.x),
    y1: Math.max(a.y, b.y),
  };
}

/** Convex hull, counter-clockwise (monotone chain). */
export function convexHull(points: readonly P2[]): P2[] {
  const pts = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (pts.length < 3) return pts;
  const cross = (o: P2, a: P2, b: P2) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: P2[] = [];
  for (const p of pts) {
    while (
      lower.length >= 2 &&
      cross(lower[lower.length - 2] as P2, lower[lower.length - 1] as P2, p) <= 0
    )
      lower.pop();
    lower.push(p);
  }
  const upper: P2[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i] as P2;
    while (
      upper.length >= 2 &&
      cross(upper[upper.length - 2] as P2, upper[upper.length - 1] as P2, p) <= 0
    )
      upper.pop();
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return [...lower, ...upper];
}

/** Separating-axis test between a convex polygon and an axis-aligned rectangle. */
export function polygonTouchesRect(poly: readonly P2[], r: ScreenRect): boolean {
  if (!poly.length) return false;
  const rect: P2[] = [
    { x: r.x0, y: r.y0 },
    { x: r.x1, y: r.y0 },
    { x: r.x1, y: r.y1 },
    { x: r.x0, y: r.y1 },
  ];
  const axes: P2[] = [
    { x: 1, y: 0 },
    { x: 0, y: 1 },
  ];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i] as P2;
    const b = poly[(i + 1) % poly.length] as P2;
    if (a.x !== b.x || a.y !== b.y) axes.push({ x: -(b.y - a.y), y: b.x - a.x });
  }
  for (const axis of axes) {
    const project = (ps: readonly P2[]) => {
      let min = Infinity;
      let max = -Infinity;
      for (const p of ps) {
        const d = p.x * axis.x + p.y * axis.y;
        min = Math.min(min, d);
        max = Math.max(max, d);
      }
      return [min, max] as const;
    };
    const [a0, a1] = project(poly);
    const [b0, b1] = project(rect);
    if (a1 < b0 || b1 < a0) return false;
  }
  return true;
}

export function pointsInside(points: readonly P2[], r: ScreenRect): boolean {
  return points.every((p) => p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1);
}

/** The parts a box selects, given a projection of world points to canvas pixels. */
export function boxSelect(
  model: Model,
  ids: Iterable<InstId>,
  toScreen: (p: Vector3) => P2,
  rect: ScreenRect,
  mode: BoxMode,
): InstId[] {
  const out: InstId[] = [];
  for (const id of ids) {
    const inst = model.instances[id];
    const def = inst && model.definitions[inst.defId];
    if (!def) continue;
    const b = localBox(def);
    const m = worldMatrix(model, id);
    const corners: P2[] = [];
    for (const x of [b.min.x, b.max.x])
      for (const y of [b.min.y, b.max.y])
        for (const z of [b.min.z, b.max.z])
          corners.push(toScreen(new Vector3(x, y, z).applyMatrix4(m)));
    const hit =
      mode === "window"
        ? pointsInside(corners, rect)
        : polygonTouchesRect(convexHull(corners), rect);
    if (hit) out.push(id);
  }
  return out;
}
