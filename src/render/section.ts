/**
 * Section-plane math [VIEW-09] (design §10.8): which side a point is on, the planes three.js clips
 * with, a cut along an axis, flipping, and the badge's description. Pure: no scene, no DOM.
 */

import { Plane, Vector3 } from "three";
import { faceWorld } from "../model/transforms.ts";
import type { FaceName, InstId, Model, SectionPlane, Vec3 } from "../model/types.ts";

export { planeBasis } from "../geometry/sections.ts";

export const AXIS_NAMES = ["X", "Y", "Z"] as const;

const vec = (v: Vec3) => new Vector3(v[0], v[1], v[2]);

/** The side three.js keeps (it keeps a positive distance): opposite the arrow. */
export function keptPlane(s: SectionPlane, out = new Plane()): Plane {
  const n = vec(s.normal);
  return out.set(n.clone().negate(), n.dot(vec(s.point)));
}

/** The cut-away side, for drawing it faintly. */
export function removedPlane(s: SectionPlane, out = new Plane()): Plane {
  const n = vec(s.normal);
  return out.set(n, -n.dot(vec(s.point)));
}

/** A plane that keeps everything (a viewport with no section still has one clip plane). */
export const KEEP_ALL = new Plane(new Vector3(0, 0, 1), 1e9);

/** Signed distance along the arrow: positive on the cut-away side. */
export function sideOf(s: SectionPlane, p: { x: number; y: number; z: number }): number {
  const [nx, ny, nz] = s.normal;
  const [px, py, pz] = s.point;
  return nx * (p.x - px) + ny * (p.y - py) + nz * (p.z - pz);
}

/** Whether a part is cut by this section (all parts, or those in its scope). */
export function cuts(s: SectionPlane, instId: InstId): boolean {
  return s.on && (!s.scope || s.scope.includes(instId));
}

/** Whether a point of a part is cut away: on the arrow's side, beyond `eps`. */
export function isCutAway(
  s: SectionPlane | undefined,
  instId: InstId | undefined,
  p: { x: number; y: number; z: number },
  eps = 1e-6,
): boolean {
  if (!s?.on || (instId !== undefined && s.scope && !s.scope.includes(instId))) return false;
  return sideOf(s, p) > eps;
}

/**
 * A cut across `axis` (0 = X, 1 = Y, 2 = Z) through `center`, its arrow toward the viewer
 * (`viewDir` runs from the eye into the scene), or along +axis when seen edge-on.
 */
export function axisSection(axis: 0 | 1 | 2, center: Vec3, viewDir: Vec3): SectionPlane {
  const normal: [number, number, number] = [0, 0, 0];
  normal[axis] = viewDir[axis] > 1e-6 ? -1 : 1;
  return { normal, point: [...center], on: true, ghost: false };
}

/** The other side cut away; the plane stays where it is. */
export function flipSection(s: SectionPlane): SectionPlane {
  return { ...s, normal: [-s.normal[0] + 0, -s.normal[1] + 0, -s.normal[2] + 0] };
}

/** The axis a normal lies along, if it does. */
export function axisOf(normal: Vec3): 0 | 1 | 2 | undefined {
  const k = normal.findIndex((c) => Math.abs(Math.abs(c) - 1) < 1e-6);
  return k === 0 || k === 1 || k === 2 ? k : undefined;
}

/**
 * The badge's description: "3/8″ from Leg FL" for a plane on a face, "X = 12″" for one across an
 * axis (from the UCS origin), "fixed" otherwise; with "off" when it is turned off.
 */
export function sectionLabel(model: Model, s: SectionPlane, format: (v: number) => string): string {
  let where: string;
  const name = s.ref && model.instances[s.ref.instId]?.name;
  const axis = axisOf(s.normal);
  if (s.ref && name) where = `${format(s.ref.offset)} from ${name}`;
  else if (s.detached) where = "fixed";
  else if (axis !== undefined)
    where = `${AXIS_NAMES[axis]} = ${format(s.point[axis] - model.ucsOrigin[axis])}`;
  else where = "fixed";
  return s.on ? where : `${where} (off)`;
}

const arr = (v: Vector3): Vec3 => [v.x + 0, v.y + 0, v.z + 0];

/** Explode offsets by part, so planes follow faces where they're drawn [VIEW-06]. */
export type Offsets = ReadonlyMap<InstId, Vec3> | undefined;

/** A part's named face as drawn: its center and outward normal, or undefined if it's gone. */
export function drawnFace(
  model: Model,
  instId: InstId,
  face: FaceName,
  offsets?: Offsets,
): { point: Vector3; normal: Vector3 } | undefined {
  if (!model.instances[instId]) return undefined;
  const f = faceWorld(model, instId, face);
  const o = offsets?.get(instId);
  if (o) f.point.add(vec(o));
  return f;
}

/** A section on a part's face: the arrow is its outward normal, and nothing of it is cut yet. */
export function onFace(
  model: Model,
  instId: InstId,
  face: FaceName,
  offsets?: Offsets,
): Pick<SectionPlane, "normal" | "point" | "ref"> | undefined {
  const f = drawnFace(model, instId, face, offsets);
  if (!f) return undefined;
  return { normal: arr(f.normal), point: arr(f.point), ref: { instId, face, offset: 0 } };
}

/**
 * Rebuild a plane from the face it follows (after the part moved or resized), keeping its flip
 * and offset; without the face, it stays put and is marked detached. The same object when
 * nothing changed.
 */
export function followRef(model: Model, s: SectionPlane, offsets?: Offsets): SectionPlane {
  if (!s.ref) return s;
  const f = drawnFace(model, s.ref.instId, s.ref.face, offsets);
  if (!f) {
    const { ref: _, ...rest } = s;
    return { ...rest, detached: true };
  }
  const sign = vec(s.normal).dot(f.normal) >= 0 ? 1 : -1;
  const normal = arr(f.normal.clone().multiplyScalar(sign));
  const point = arr(f.point.clone().addScaledVector(f.normal, -s.ref.offset));
  const same = (a: Vec3, b: Vec3) => a.every((c, i) => Math.abs(c - (b[i] ?? 0)) < 1e-9);
  return same(normal, s.normal) && same(point, s.point) ? s : { ...s, normal, point };
}

/**
 * Move the plane `t` along its arrow. A plane on a face keeps following it, with its offset
 * (measured inward from the face) changed to match.
 */
export function moveAlong(
  model: Model,
  s: SectionPlane,
  t: number,
  offsets?: Offsets,
): SectionPlane {
  const n = vec(s.normal);
  if (s.ref) {
    const f = drawnFace(model, s.ref.instId, s.ref.face, offsets);
    if (f) {
      const offset = s.ref.offset - n.dot(f.normal) * t;
      return followRef(model, { ...s, ref: { ...s.ref, offset } }, offsets);
    }
  }
  return { ...s, point: arr(vec(s.point).addScaledVector(n, t)) };
}

/**
 * The typed offset: from the face it follows (positive deeper into the part); for a plane across
 * an axis, its position from the UCS origin, as the badge shows; otherwise along the arrow's
 * opposite from where it is now.
 */
export function atOffset(
  model: Model,
  s: SectionPlane,
  value: number,
  offsets?: Offsets,
): SectionPlane {
  if (s.ref && model.instances[s.ref.instId])
    return followRef(model, { ...s, ref: { ...s.ref, offset: value } }, offsets);
  const axis = axisOf(s.normal);
  if (axis !== undefined) {
    const point: [number, number, number] = [...s.point];
    point[axis] = model.ucsOrigin[axis] + value;
    return { ...s, point };
  }
  return moveAlong(model, s, -value, offsets);
}

/**
 * Where a drag along the arrow can snap (distances along it from `s.point`): the faces of the
 * given parts that are parallel to the plane (within 0.5°), and the planes midway between each
 * part's opposite faces.
 */
export function snapStops(
  model: Model,
  s: SectionPlane,
  ids: Iterable<InstId>,
  offsets?: Offsets,
): number[] {
  const n = vec(s.normal);
  const p0 = vec(s.point);
  const cos = Math.cos((0.5 * Math.PI) / 180);
  const stops: number[] = [];
  for (const id of ids)
    for (const pair of [
      ["L-", "L+"],
      ["W-", "W+"],
      ["T-", "T+"],
    ] as const) {
      const a = drawnFace(model, id, pair[0], offsets);
      const b = drawnFace(model, id, pair[1], offsets);
      if (!a || !b || Math.abs(a.normal.dot(n)) < cos) continue;
      const da = n.dot(a.point.clone().sub(p0));
      const db = n.dot(b.point.clone().sub(p0));
      stops.push(da, db, (da + db) / 2);
    }
  return stops;
}
