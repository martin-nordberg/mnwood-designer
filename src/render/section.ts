/**
 * Section-plane math [VIEW-09] (design §10.8): which side a point is on, the planes three.js clips
 * with, a cut along an axis, flipping, and the badge's description. Pure: no scene, no DOM.
 */

import { Plane, Vector3 } from "three";
import type { InstId, Model, SectionPlane, Vec3 } from "../model/types.ts";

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

/** Two unit vectors spanning the plane, with `normal` = u × v. */
export function planeBasis(normal: Vec3): { u: Vector3; v: Vector3 } {
  const n = vec(normal).normalize();
  const helper = Math.abs(n.z) < 0.9 ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0);
  const u = new Vector3().crossVectors(helper, n).normalize();
  const v = new Vector3().crossVectors(n, u).normalize();
  return { u, v };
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
  else if (axis !== undefined)
    where = `${AXIS_NAMES[axis]} = ${format(s.point[axis] - model.ucsOrigin[axis])}`;
  else where = "fixed";
  return s.on ? where : `${where} (off)`;
}
