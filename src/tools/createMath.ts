/**
 * Geometry of the Create tool (design §8.1) [SEL-05..07]: the creation plane, points on it from
 * screen rays, and the placement of the part a dragged rectangle makes.
 */

import { Matrix4, Quaternion, Vector3 } from "three";
import type { PartKind, Placement, Vec3 } from "../model/types.ts";

/** A plane to draw on: origin, in-plane axes u and v, and n toward the viewer (u × v = n). */
export interface DrawPlane {
  origin: Vector3;
  u: Vector3;
  v: Vector3;
  n: Vector3;
  /** Where it came from, for the prompt. */
  source: "face" | "view" | "nearest";
}

const AXES = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)] as const;

/** In-plane axes for a normal: the two world axes (or part axes) left over, right-handed. */
export function planeFrom(
  origin: Vector3,
  n: Vector3,
  along?: Vector3,
  source: DrawPlane["source"] = "view",
): DrawPlane {
  const normal = n.clone().normalize();
  let u: Vector3;
  if (along && Math.abs(along.dot(normal)) < 1e-6) u = along.clone().normalize();
  else {
    // The world axis least aligned with n, made perpendicular.
    const ranked = [...AXES].sort((a, b) => Math.abs(a.dot(normal)) - Math.abs(b.dot(normal)));
    u = (ranked[0] as Vector3)
      .clone()
      .addScaledVector(normal, -(ranked[0] as Vector3).dot(normal))
      .normalize();
  }
  const v = normal.clone().cross(u).normalize();
  return { origin: origin.clone(), u: tidy(u), v: tidy(v), n: tidy(normal), source };
}

/**
 * The plane for a press: a face under the pointer (flush on the viewer's side), else the plane
 * through the UCS origin facing the view (standard views), else the world plane most nearly
 * facing the screen (iso and orbited views) [SEL-06, SEL-07].
 */
export function choosePlane(
  viewDir: Vector3,
  standard: boolean,
  ucs: Vec3,
  face?: { point: Vector3; normal: Vector3; along?: Vector3 },
): DrawPlane {
  if (face) {
    const n = face.normal.dot(viewDir) <= 0 ? face.normal : face.normal.clone().negate();
    return planeFrom(face.point, n, face.along, "face");
  }
  const origin = new Vector3(...ucs);
  if (standard) return planeFrom(origin, viewDir.clone().negate(), undefined, "view");
  let best = AXES[2] as Vector3;
  for (const a of AXES) if (Math.abs(a.dot(viewDir)) > Math.abs(best.dot(viewDir))) best = a;
  const n = best.clone().multiplyScalar(best.dot(viewDir) > 0 ? -1 : 1);
  return planeFrom(origin, n, undefined, "nearest");
}

/** Where a view ray (through `rayPoint`, along `viewDir`) meets the plane; undefined if parallel. */
export function rayOnPlane(
  plane: DrawPlane,
  rayPoint: Vector3,
  viewDir: Vector3,
): Vector3 | undefined {
  const denom = viewDir.dot(plane.n);
  if (Math.abs(denom) < 1e-9) return undefined;
  const t = plane.origin.clone().sub(rayPoint).dot(plane.n) / denom;
  return rayPoint.clone().addScaledVector(viewDir, t);
}

/** Plane coordinates of a world point, relative to the plane origin. */
export function toPlane(plane: DrawPlane, p: Vector3): { a: number; b: number } {
  const d = p.clone().sub(plane.origin);
  return { a: d.dot(plane.u), b: d.dot(plane.v) };
}

export function fromPlane(plane: DrawPlane, a: number, b: number): Vector3 {
  return plane.origin.clone().addScaledVector(plane.u, a).addScaledVector(plane.v, b);
}

export function snapTo(value: number, step: number): number {
  return step > 0 ? Math.round(value / step) * step : value;
}

export interface Rect {
  /** Plane coordinates of the press and the current corner. */
  a0: number;
  b0: number;
  a1: number;
  b1: number;
}

export interface NewPartGeometry {
  shape:
    | { length: number; width: number; thickness: number }
    | { length: number; diameter: number };
  placement: Placement;
  /** The rectangle's sides as drawn, for the live dimensions. */
  along: { length: number; width: number };
}

/**
 * The part a rectangle makes: the longer side is L (the grain) [SEL-05]; the thickness (or the
 * diameter) extrudes toward the viewer. A cylinder takes the long side as its axis and lies on
 * the plane, centered on the drag. Undefined when the rectangle is too small.
 */
export function partFromRect(
  kind: PartKind,
  size: number,
  plane: DrawPlane,
  r: Rect,
  min = 1e-6,
): NewPartGeometry | undefined {
  const da = r.a1 - r.a0;
  const db = r.b1 - r.b0;
  const aLonger = Math.abs(da) >= Math.abs(db);
  const length = Math.max(Math.abs(da), Math.abs(db));
  const across = Math.min(Math.abs(da), Math.abs(db));
  if (length < min || (kind !== "cylinder" && across < min)) return undefined;
  const eL = (aLonger ? plane.u : plane.v).clone();
  const eW = plane.n.clone().cross(eL).normalize();
  const width = kind === "cylinder" ? size : across;
  const center = fromPlane(
    plane,
    (r.a0 + r.a1) / 2,
    kind === "cylinder" && aLonger ? r.b0 : (r.b0 + r.b1) / 2,
  );
  if (kind === "cylinder" && !aLonger) center.copy(fromPlane(plane, r.a0, (r.b0 + r.b1) / 2));
  const position = center.addScaledVector(eL, -length / 2).addScaledVector(eW, -width / 2);
  const q = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(eL, eW, plane.n));
  const placement: Placement = {
    position: position.toArray().map(clean) as Vec3,
    rotation: [q.x, q.y, q.z, q.w].map(clean) as [number, number, number, number],
    mirrored: false,
  };
  const shape =
    kind === "cylinder" ? { length, diameter: size } : { length, width: across, thickness: size };
  return { shape, placement, along: { length, width: across } };
}

function tidy(v: Vector3): Vector3 {
  return v.set(clean(v.x), clean(v.y), clean(v.z));
}

/** Tidy floating-point noise (−0, 1e-17) so saved files stay readable. */
function clean(x: number): number {
  const r = Math.round(x * 1e9) / 1e9;
  return r === 0 ? 0 : r;
}
