/**
 * Placement and frame math (design §5.2) [PART-11, PART-12, DUP-07].
 *
 * Local frame of a box-like part: x = L (grain), y = W, z = T, origin at the minimum corner of
 * its body. A cylinder's axis runs along x through (y, z) = (D/2, D/2).
 * World matrix = T(position) · R(rotation) · (mirrored ? S(-1,1,1) : I).
 * A linked instance's placement is op ∘ base, where op is the instance's link op.
 */

import { Box3, Matrix3, Matrix4, Quaternion, Vector3 } from "three";
import type {
  Affine,
  Axis,
  EdgeName,
  FaceName,
  InstId,
  Model,
  PartDefinition,
  PartInstance,
  Placement,
  Vec3,
} from "./types.ts";

// ---- Placements and matrices ----------------------------------------------------------------

const MIRROR_X = new Matrix4().makeScale(-1, 1, 1);
const clean = (x: number) => {
  const r = Math.round(x * 1e12) / 1e12;
  return r === 0 ? 0 : r; // no -0
};

export const IDENTITY_PLACEMENT: Placement = {
  position: [0, 0, 0],
  rotation: [0, 0, 0, 1],
  mirrored: false,
};

export function placementMatrix(p: Placement): Matrix4 {
  return new Matrix4().compose(
    new Vector3(...p.position),
    new Quaternion(...p.rotation),
    new Vector3(p.mirrored ? -1 : 1, 1, 1),
  );
}

/** Inverse of placementMatrix, for rigid or mirrored matrices. */
export function matrixToPlacement(m: Matrix4): Placement {
  const mirrored = m.determinant() < 0;
  const lin = mirrored ? m.clone().multiply(MIRROR_X) : m.clone();
  const position = new Vector3();
  const rotation = new Quaternion();
  lin.decompose(position, rotation, new Vector3());
  rotation.normalize();
  // Canonical sign: w ≥ 0, so equal rotations compare equal.
  if (rotation.w < 0) rotation.set(-rotation.x, -rotation.y, -rotation.z, -rotation.w);
  return {
    position: [clean(position.x), clean(position.y), clean(position.z)],
    rotation: [clean(rotation.x), clean(rotation.y), clean(rotation.z), clean(rotation.w)],
    mirrored,
  };
}

export const affineToMatrix = (a: Affine) => new Matrix4().fromArray(a);
export const matrixToAffine = (m: Matrix4): Affine => m.toArray().map(clean);

/** The instance's effective placement: op ∘ base for linked copies [DUP-07]. */
export function resolvedPlacement(model: Model, inst: PartInstance): Placement {
  return matrixToPlacement(resolvedMatrix(model, inst));
}

export function resolvedMatrix(model: Model, inst: PartInstance): Matrix4 {
  if (inst.link) {
    const group = model.linkGroups[inst.link.groupId];
    if (group) return affineToMatrix(inst.link.op).multiply(placementMatrix(group.base));
  }
  return placementMatrix(inst.placement);
}

export function worldMatrix(model: Model, instId: InstId): Matrix4 {
  const inst = model.instances[instId];
  if (!inst) throw new Error(`No instance ${instId}`);
  return resolvedMatrix(model, inst);
}

/**
 * Moving one linked copy by world delta D moves the shared base so the pattern holds:
 * base' = op⁻¹ · D · op · base (§5.2).
 */
export function movedBase(base: Placement, op: Affine, delta: Vec3): Placement {
  const opM = affineToMatrix(op);
  const d = new Matrix4().makeTranslation(delta[0], delta[1], delta[2]);
  const m = opM.clone().invert().multiply(d).multiply(opM).multiply(placementMatrix(base));
  return matrixToPlacement(m);
}

export function translated(p: Placement, delta: Vec3): Placement {
  return {
    ...p,
    position: [p.position[0] + delta[0], p.position[1] + delta[1], p.position[2] + delta[2]],
  };
}

/** Pre-multiply a placement by a world transform (rotate or mirror a part in the world). */
export function transformedPlacement(p: Placement, world: Matrix4): Placement {
  return matrixToPlacement(world.clone().multiply(placementMatrix(p)));
}

// ---- Local frame ----------------------------------------------------------------------------

/**
 * W and T are one size, set together: a cylinder's diameter, a turned part's square blank
 * [PART-04].
 */
export function oneAcross(kind: PartDefinition["kind"]): boolean {
  return kind === "cylinder" || kind === "turned";
}

/** Local extents [L, W, T] of a part's body. */
export function bodySize(def: PartDefinition): Vec3 {
  if (def.kind === "cylinder" || def.kind === "turned")
    return [def.shape.length, def.shape.diameter, def.shape.diameter];
  return [def.shape.length, def.shape.width, def.shape.thickness];
}

export function localBox(def: PartDefinition): Box3 {
  const [l, w, t] = bodySize(def);
  return new Box3(new Vector3(0, 0, 0), new Vector3(l, w, t));
}

export const AXIS_INDEX: Record<Axis, 0 | 1 | 2> = { L: 0, W: 1, T: 2 };
export const AXES: readonly Axis[] = ["L", "W", "T"];

export function faceAxis(face: FaceName): Axis {
  return face[0] as Axis;
}
export function faceSign(face: FaceName): 1 | -1 {
  return face[1] === "+" ? 1 : -1;
}
export function oppositeFace(face: FaceName): FaceName {
  return `${face[0]}${face[1] === "+" ? "-" : "+"}` as FaceName;
}
export function faceOf(axis: Axis, sign: 1 | -1): FaceName {
  return `${axis}${sign > 0 ? "+" : "-"}` as FaceName;
}

export function faceNormalLocal(face: FaceName): Vector3 {
  const n = new Vector3();
  n.setComponent(AXIS_INDEX[faceAxis(face)], faceSign(face));
  return n;
}

export function faceCenterLocal(def: PartDefinition, face: FaceName): Vector3 {
  const size = bodySize(def);
  const c = new Vector3(size[0] / 2, size[1] / 2, size[2] / 2);
  const i = AXIS_INDEX[faceAxis(face)];
  c.setComponent(i, faceSign(face) > 0 ? size[i] : 0);
  return c;
}

/** Canonical edge name: the two faces in L, W, T order. Undefined for parallel faces. */
export function edgeName(a: FaceName, b: FaceName): EdgeName | undefined {
  if (faceAxis(a) === faceAxis(b)) return undefined;
  return (AXIS_INDEX[faceAxis(a)] < AXIS_INDEX[faceAxis(b)] ? `${a}${b}` : `${b}${a}`) as EdgeName;
}

export function edgeFaces(edge: EdgeName): [FaceName, FaceName] {
  return [edge.slice(0, 2) as FaceName, edge.slice(2, 4) as FaceName];
}

/** The axis an edge runs along (the one neither face is on). */
export function edgeAxis(edge: EdgeName): Axis {
  const [a, b] = edgeFaces(edge);
  const used = new Set([faceAxis(a), faceAxis(b)]);
  return AXES.find((x) => !used.has(x)) as Axis;
}

/** Endpoints of an edge in the local frame. */
export function edgeEndpointsLocal(def: PartDefinition, edge: EdgeName): [Vector3, Vector3] {
  const size = bodySize(def);
  const p = new Vector3();
  for (const f of edgeFaces(edge)) {
    const i = AXIS_INDEX[faceAxis(f)];
    p.setComponent(i, faceSign(f) > 0 ? size[i] : 0);
  }
  const along = AXIS_INDEX[edgeAxis(edge)];
  const a = p.clone().setComponent(along, 0);
  const b = p.clone().setComponent(along, size[along]);
  return [a, b];
}

/** All 12 edges of a box. */
export function allEdges(): EdgeName[] {
  const out: EdgeName[] = [];
  for (const a of ["L", "W", "T"] as const)
    for (const b of ["L", "W", "T"] as const) {
      if (AXIS_INDEX[a] >= AXIS_INDEX[b]) continue;
      for (const sa of ["-", "+"])
        for (const sb of ["-", "+"]) out.push(`${a}${sa}${b}${sb}` as EdgeName);
    }
  return out;
}

// ---- World-space queries --------------------------------------------------------------------

export interface WorldPlane {
  normal: Vector3;
  point: Vector3;
}

/** A face's outward normal and center in world space (mirroring handled). */
export function faceWorld(model: Model, instId: InstId, face: FaceName): WorldPlane {
  const inst = model.instances[instId];
  const def = inst && model.definitions[inst.defId];
  if (!inst || !def) throw new Error(`No instance ${instId}`);
  const m = resolvedMatrix(model, inst);
  const normal = faceNormalLocal(face).applyMatrix3(new Matrix3().getNormalMatrix(m)).normalize();
  const point = faceCenterLocal(def, face).applyMatrix4(m);
  return { normal: snapUnit(normal), point };
}

/** The face of a part whose outward normal points closest to `worldDir`. */
export function faceTowards(model: Model, instId: InstId, worldDir: Vector3): FaceName {
  let best: FaceName = "T+";
  let bestDot = -Infinity;
  for (const f of ["L-", "L+", "W-", "W+", "T-", "T+"] as const) {
    const d = faceWorld(model, instId, f).normal.dot(worldDir);
    if (d > bestDot) {
      bestDot = d;
      best = f;
    }
  }
  return best;
}

/** Axis-aligned world bounds of a part's body. */
export function worldBox(model: Model, instId: InstId): Box3 {
  const inst = model.instances[instId];
  const def = inst && model.definitions[inst.defId];
  if (!inst || !def) throw new Error(`No instance ${instId}`);
  return localBox(def).applyMatrix4(resolvedMatrix(model, inst));
}

export function modelBox(model: Model, ids: Iterable<InstId> = Object.keys(model.instances)): Box3 {
  const box = new Box3();
  for (const id of ids) box.union(worldBox(model, id));
  return box;
}

/** Round components that are within 1e-9 of -1, 0 or 1 (axis-aligned normals stay exact). */
function snapUnit(v: Vector3): Vector3 {
  const s = (x: number) =>
    Math.abs(x) < 1e-9 ? 0 : Math.abs(Math.abs(x) - 1) < 1e-9 ? Math.sign(x) : x;
  return v.set(s(v.x), s(v.y), s(v.z));
}

/** True when a part's local axes line up with the world axes (the common, box-like case). */
export function isAxisAligned(model: Model, instId: InstId): boolean {
  const m = worldMatrix(model, instId);
  const e = m.elements;
  for (const col of [0, 4, 8]) {
    let nonZero = 0;
    for (let r = 0; r < 3; r++) if (Math.abs(e[col + r] as number) > 1e-9) nonZero++;
    if (nonZero !== 1) return false;
  }
  return true;
}

/** Which world axis (0 = X, 1 = Y, 2 = Z) and direction a local axis maps to, if aligned. */
export function worldAxisOf(
  model: Model,
  instId: InstId,
  axis: Axis,
): { index: 0 | 1 | 2; sign: 1 | -1 } | undefined {
  const m = worldMatrix(model, instId);
  const v = new Vector3().setComponent(AXIS_INDEX[axis], 1).transformDirection(m);
  for (const i of [0, 1, 2] as const) {
    const c = v.getComponent(i);
    if (Math.abs(Math.abs(c) - 1) < 1e-9) return { index: i, sign: c > 0 ? 1 : -1 };
  }
  return undefined;
}
