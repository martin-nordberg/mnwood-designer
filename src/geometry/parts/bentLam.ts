/**
 * Bent laminations [PART-06]: a band of constant thickness along a path in the plan (L–W),
 * extruded through T. The path's points are fractions of the plan inside the band's
 * half-thickness, so the band stays within L × W.
 */

import type { BentLamShape, Curve2D, Vec2 } from "../../model/types.ts";
import { flattenCurve } from "../curves/curves.ts";
import { selfCrossing, signedArea2 } from "./profile.ts";

/** Fractions → plan coordinates, inside the half-thickness margin. */
export function lamToPlan(shape: Pick<BentLamShape, "length" | "width" | "stack">) {
  const h = shape.stack / 2;
  const sx = Math.max(shape.length - shape.stack, 1e-9);
  const sy = Math.max(shape.width - shape.stack, 1e-9);
  return {
    to: (p: Vec2): Vec2 => [h + p[0] * sx, h + p[1] * sy],
    from: (p: Vec2): Vec2 => [(p[0] - h) / sx, (p[1] - h) / sy],
  };
}

/** The centerline in plan coordinates. */
export function lamPath(shape: BentLamShape, chordError: number): Vec2[] {
  const map = lamToPlan(shape).to;
  const pts = flattenCurve(shape.path, chordError / Math.max(shape.length, shape.width, 1e-9)).map(
    map,
  );
  return pts.filter((p, i) => {
    const q = pts[i - 1];
    return !q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-9;
  });
}

/** The centerline's length: what each ply is cut to (before trimming). */
export function lamLength(shape: BentLamShape, chordError = 0.002): number {
  const pts = lamPath(shape, chordError);
  let n = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1] as Vec2;
    const b = pts[i] as Vec2;
    n += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return n;
}

/** The band: the path offset half the stack to each side, as a counter-clockwise ring. */
export function bandPolygon(path: readonly Vec2[], stack: number): Vec2[] {
  const h = stack / 2;
  const n = path.length;
  const segNormal = (i: number): Vec2 => {
    const a = path[i] as Vec2;
    const b = path[i + 1] as Vec2;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    return [-dy / len, dx / len];
  };
  const left: Vec2[] = [];
  const right: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const n0 = segNormal(Math.max(0, i - 1));
    const n1 = segNormal(Math.min(n - 2, i));
    let nx = n0[0] + n1[0];
    let ny = n0[1] + n1[1];
    const len = Math.hypot(nx, ny) || 1;
    nx /= len;
    ny /= len;
    // Miter: keep the band's thickness at a bend (capped at a sharp one).
    const k = Math.min(2, 1 / Math.max(0.5, nx * n1[0] + ny * n1[1]));
    const p = path[i] as Vec2;
    left.push([p[0] + nx * h * k, p[1] + ny * h * k]);
    right.push([p[0] - nx * h * k, p[1] - ny * h * k]);
  }
  const ring = [...left, ...right.reverse()];
  return signedArea2(ring) < 0 ? ring.reverse() : ring;
}

/** Why a lamination can't be made: an open path inside the plan, its band not folding over. */
export function lamProblem(shape: BentLamShape): string | undefined {
  if (!(shape.stack > 0) || shape.stack >= Math.min(shape.length, shape.width) + 1e-9)
    return "The lamination is thicker than its plan.";
  if (!(shape.plies >= 1) || !Number.isInteger(shape.plies))
    return "A lamination has one ply or more.";
  return pathProblem(shape.path) ?? bendProblem(shape);
}

/** Plies bend smoothly: no corners, and no radius tighter than half the stack. */
function bendProblem(shape: BentLamShape): string | undefined {
  const pts = lamPath(shape, Math.max(shape.length, shape.width) * 2e-4);
  const h = shape.stack / 2;
  for (let i = 1; i + 1 < pts.length; i++) {
    const a = pts[i - 1] as Vec2;
    const b = pts[i] as Vec2;
    const c = pts[i + 1] as Vec2;
    const u: Vec2 = [b[0] - a[0], b[1] - a[1]];
    const v: Vec2 = [c[0] - b[0], c[1] - b[1]];
    const lu = Math.hypot(u[0], u[1]);
    const lv = Math.hypot(v[0], v[1]);
    const cos = (u[0] * v[0] + u[1] * v[1]) / (lu * lv);
    const turn = Math.acos(Math.min(1, Math.max(-1, cos)));
    if (turn > (25 * Math.PI) / 180) return "Plies bend smoothly: the path can't turn a corner.";
    // The radius of the circle through a, b and c.
    const cross = Math.abs(u[0] * v[1] - u[1] * v[0]);
    const chord = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const R = cross < 1e-15 ? Number.POSITIVE_INFINITY : (lu * lv * chord) / (2 * cross);
    if (R < h) return "The bend is too tight for the lamination's thickness.";
  }
  return selfCrossing(bandPolygon(pts, shape.stack))
    ? "The lamination runs into itself."
    : undefined;
}

export function pathProblem(path: Curve2D): string | undefined {
  const pts = flattenCurve(path, 0.002);
  if (pts.length < 2) return "A lamination's path needs two points or more.";
  const first = pts[0] as Vec2;
  const last = pts.at(-1) as Vec2;
  if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-6)
    return "A lamination's path has two ends.";
  if (pts.some(([x, y]) => x < -1e-6 || x > 1 + 1e-6 || y < -1e-6 || y > 1 + 1e-6))
    return "The path goes outside the part's plan.";
  return undefined;
}

/** A bowed apron: 30″ (760 mm) across, bowed 4″ (100 mm), 4″ tall, six 1/8″ plies. */
export function defaultBentLam(units: "in" | "mm"): BentLamShape {
  const inch = units === "in";
  return {
    length: inch ? 30 : 760,
    width: inch ? 4 : 100,
    thickness: inch ? 4 : 100,
    stack: inch ? 0.75 : 18,
    plies: 6,
    // A fair curve: the path's fractions would stretch a 3-point arc out of its plan.
    path: { start: [0, 0], segs: [{ kind: "fair", via: [[0.5, 1]], to: [1, 0] }] },
  };
}
