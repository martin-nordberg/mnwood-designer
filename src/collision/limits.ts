/**
 * Collision prevention during drags (design §9.2) [COLL-02, COLL-05, COLL-06]. Parts are treated as
 * their oriented body boxes: when every box involved is axis-aligned and the motion is along an
 * axis, the free distance is the gap between facing faces (analytic); otherwise a separating-axis
 * test is bisected over the motion. The moving set includes linked copies; obstacles that already
 * overlap the moving set when the drag starts are left out until they separate.
 */

import { Matrix4, Vector3 } from "three";
import { planStretch } from "../commands/propagate.ts";
import {
  affineToMatrix,
  bodySize,
  faceWorld,
  localBox,
  oneAcross,
  resolvedPlacement,
  worldMatrix,
} from "../model/transforms.ts";
import type { DefId, FaceName, InstId, Model } from "../model/types.ts";
import { eps } from "../model/units.ts";
import { allowedPair } from "./narrow.ts";

/** An oriented box: center, three unit axes, half sizes. */
export interface Obb {
  id: InstId;
  c: Vector3;
  u: [Vector3, Vector3, Vector3];
  h: [number, number, number];
}

/**
 * Each part's box in its world place, per model state: the limits and drags ask for every
 * part's box on every call (500 parts) [NFR-02]. Boxes are never changed once made.
 */
const obbCache = new WeakMap<Model, Map<InstId, Obb | undefined>>();

export function obbOf(model: Model, id: InstId, m?: Matrix4): Obb | undefined {
  if (m) return makeObb(model, id, m);
  let byId = obbCache.get(model);
  if (!byId) {
    byId = new Map();
    obbCache.set(model, byId);
  }
  if (!byId.has(id))
    byId.set(id, model.instances[id] ? makeObb(model, id, worldMatrix(model, id)) : undefined);
  return byId.get(id);
}

function makeObb(model: Model, id: InstId, m: Matrix4): Obb | undefined {
  const inst = model.instances[id];
  const def = inst && model.definitions[inst.defId];
  if (!def) return undefined;
  const b = localBox(def);
  const c = b.getCenter(new Vector3()).applyMatrix4(m);
  const cols = [0, 1, 2].map((i) => new Vector3().setFromMatrixColumn(m, i));
  const size = b.getSize(new Vector3());
  return {
    id,
    c,
    u: cols.map((v) => v.clone().normalize()) as Obb["u"],
    h: cols.map((v, i) => (v.length() * size.getComponent(i)) / 2) as Obb["h"],
  };
}

/** Whether a box is square to the world axes, and its world AABB: worked out once per box. */
const boxInfo = new WeakMap<Obb, { aligned: boolean; min: number[]; max: number[] }>();
function infoOf(o: Obb): { aligned: boolean; min: number[]; max: number[] } {
  let i = boxInfo.get(o);
  if (!i) {
    i = { aligned: axisAligned(o), ...worldAabb(o) };
    boxInfo.set(o, i);
  }
  return i;
}

function axisAligned(o: Obb, tol = 1e-9): boolean {
  return o.u.every((u) => {
    const a = [Math.abs(u.x), Math.abs(u.y), Math.abs(u.z)].sort((x, y) => y - x);
    return Math.abs((a[0] ?? 0) - 1) < tol;
  });
}
const isAxisAligned = (o: Obb) => infoOf(o).aligned;
const aabb = (o: Obb) => infoOf(o);

/** World AABB of an OBB (exact for an axis-aligned one, around it otherwise). */
function worldAabb(o: Obb): { min: number[]; max: number[] } {
  const ext = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const u = o.u[i] as Vector3;
    const h = o.h[i] as number;
    ext[0] = (ext[0] ?? 0) + Math.abs(u.x) * h;
    ext[1] = (ext[1] ?? 0) + Math.abs(u.y) * h;
    ext[2] = (ext[2] ?? 0) + Math.abs(u.z) * h;
  }
  const c = [o.c.x, o.c.y, o.c.z];
  return { min: c.map((v, i) => v - (ext[i] ?? 0)), max: c.map((v, i) => v + (ext[i] ?? 0)) };
}

/** Separating-axis test: true when the boxes overlap by more than `tol` (touching is fine). */
export function obbOverlap(a: Obb, b: Obb, tol: number): boolean {
  // Boxes whose world AABBs are strictly apart can't overlap: no need for the 15 axes.
  const ia = infoOf(a);
  const ib = infoOf(b);
  for (let k = 0; k < 3; k++)
    if ((ia.max[k] ?? 0) < (ib.min[k] ?? 0) || (ib.max[k] ?? 0) < (ia.min[k] ?? 0)) return false;
  const axes: Vector3[] = [...a.u, ...b.u];
  for (const p of a.u)
    for (const q of b.u) {
      const x = p.clone().cross(q);
      if (x.lengthSq() > 1e-10) axes.push(x.normalize());
    }
  const d = b.c.clone().sub(a.c);
  for (const axis of axes) {
    const ra = a.u.reduce((s, u, i) => s + Math.abs(u.dot(axis)) * (a.h[i] ?? 0), 0);
    const rb = b.u.reduce((s, u, i) => s + Math.abs(u.dot(axis)) * (b.h[i] ?? 0), 0);
    if (Math.abs(d.dot(axis)) >= ra + rb - tol) return false;
  }
  return true;
}

function moved(o: Obb, m: Matrix4): Obb {
  const rot = new Matrix4().extractRotation(m);
  return {
    ...o,
    c: o.c.clone().applyMatrix4(m),
    u: o.u.map((u) => u.clone().applyMatrix4(rot)) as Obb["u"],
  };
}

export interface MovingSet {
  model: Model;
  /** The parts that move, with their link-group copies [COLL-06]. */
  ids: InstId[];
  moving: Obb[];
  /**
   * How each moving part's motion relates to the dragged part's: a world motion M becomes
   * C·M·C⁻¹ (C = op_j · op_i⁻¹ within a link group, so a mirrored copy moves mirrored).
   */
  frames: Map<InstId, Matrix4>;
  /** Everything else, less what already overlaps the moving set [COLL-05]. */
  obstacles: Obb[];
  tol: number;
}

/** Linked copies move (and stretch) together. */
export function withLinkedCopies(model: Model, ids: readonly InstId[]): InstId[] {
  const groups = new Set(ids.flatMap((id) => model.instances[id]?.link?.groupId ?? []));
  const out = new Set(ids);
  for (const i of Object.values(model.instances))
    if (i.link && groups.has(i.link.groupId)) out.add(i.id);
  return [...out];
}

/** Every instance of the definitions (a size change reaches all of them). */
export function sharingDefinitions(model: Model, ids: readonly InstId[]): InstId[] {
  const defs = new Set<DefId>(ids.flatMap((id) => model.instances[id]?.defId ?? []));
  return Object.values(model.instances)
    .filter((i) => defs.has(i.defId))
    .map((i) => i.id);
}

/**
 * The moving set for dragging `ids`: they and their linked copies. A copy's motion is the
 * dragged member's conjugated by their ops (design §5.2).
 */
export function movingSet(model: Model, dragged: readonly InstId[]): MovingSet {
  const ids = withLinkedCopies(model, dragged);
  const frames = new Map<InstId, Matrix4>();
  const refByGroup = new Map<string, InstId>();
  for (const id of dragged) {
    const g = model.instances[id]?.link?.groupId;
    if (g && !refByGroup.has(g)) refByGroup.set(g, id);
  }
  for (const id of ids) {
    const inst = model.instances[id];
    const ref = inst?.link ? refByGroup.get(inst.link.groupId) : undefined;
    const refInst = ref ? model.instances[ref] : undefined;
    if (inst?.link && refInst?.link)
      frames.set(
        id,
        affineToMatrix(inst.link.op).multiply(affineToMatrix(refInst.link.op).invert()),
      );
    else frames.set(id, new Matrix4());
  }
  return movingSetOf(model, ids, frames);
}

export function movingSetOf(
  model: Model,
  ids: readonly InstId[],
  frames = new Map<InstId, Matrix4>(),
): MovingSet {
  const tol = eps(model.settings.units);
  const idSet = new Set(ids);
  const moving = ids.flatMap((id) => obbOf(model, id) ?? []);
  const obstacles = Object.keys(model.instances)
    .filter((id) => !idSet.has(id))
    .flatMap((id) => obbOf(model, id) ?? [])
    .filter((o) => !moving.some((m) => allowedPair(model, m.id, o.id) || obbOverlap(m, o, tol)));
  return { model, ids: [...ids], moving, frames, obstacles, tol };
}

/** A world motion as seen by one moving part (its link frame applied). */
function motionFor(set: MovingSet, id: InstId, m: Matrix4): Matrix4 {
  const c = set.frames.get(id);
  if (!c) return m;
  return c.clone().multiply(m).multiply(c.clone().invert());
}

const ITERATIONS = 12;

/** The largest t in [0, 1] (as a fraction of the motion) before `hits(t)` becomes true. */
function bisect(hits: (t: number) => boolean, samples = 24): number {
  let free = 0;
  for (let i = 1; i <= samples; i++) {
    const t = i / samples;
    if (!hits(t)) {
      free = t;
      continue;
    }
    let lo = free;
    let hi = t;
    for (let k = 0; k < ITERATIONS; k++) {
      const mid = (lo + hi) / 2;
      if (hits(mid)) hi = mid;
      else lo = mid;
    }
    return lo;
  }
  return 1;
}

/**
 * How far the set can move along `delta` (world) before touching an obstacle: the allowed
 * fraction scaled back to a vector. Stops flush against the face it meets [SEL-17].
 */
export function maxMove(set: MovingSet, delta: Vector3): Vector3 {
  const len = delta.length();
  if (len < 1e-12 || !set.obstacles.length) return delta.clone();
  const deltas = set.moving.map((o) =>
    new Vector3().setFromMatrixPosition(
      motionFor(set, o.id, new Matrix4().makeTranslation(delta.x, delta.y, delta.z)),
    ),
  );
  const axisOf = (d: Vector3) =>
    [Math.abs(d.x), Math.abs(d.y), Math.abs(d.z)].findIndex(
      (v) => Math.abs(v - d.length()) < 1e-9 * Math.max(1, d.length()),
    );
  const aligned =
    deltas.every((d) => axisOf(d) >= 0) &&
    set.moving.every((o) => isAxisAligned(o)) &&
    set.obstacles.every((o) => isAxisAligned(o));
  if (aligned) {
    let fraction = 1;
    set.moving.forEach((m, i) => {
      const d = deltas[i] as Vector3;
      const axis = axisOf(d);
      const dl = d.length();
      const sign = Math.sign(d.getComponent(axis));
      const a = aabb(m);
      for (const o of set.obstacles) {
        const b = aabb(o);
        // Overlapping across the drag (beyond touching) on both other axes?
        const across = [0, 1, 2].every(
          (k) =>
            k === axis ||
            ((a.max[k] ?? 0) > (b.min[k] ?? 0) + set.tol &&
              (b.max[k] ?? 0) > (a.min[k] ?? 0) + set.tol),
        );
        if (!across) continue;
        const gap =
          sign > 0
            ? (b.min[axis] ?? 0) - (a.max[axis] ?? 0)
            : (a.min[axis] ?? 0) - (b.max[axis] ?? 0);
        if (gap >= -set.tol) fraction = Math.min(fraction, Math.max(0, gap) / dl);
      }
    });
    return delta.clone().multiplyScalar(fraction);
  }
  const hits = (t: number) => {
    const m = new Matrix4().makeTranslation(delta.x * t, delta.y * t, delta.z * t);
    return set.moving.some((a) => {
      const b = moved(a, motionFor(set, a.id, m));
      return set.obstacles.some((o) => obbOverlap(b, o, set.tol));
    });
  };
  return delta.clone().multiplyScalar(bisect(hits));
}

/** The largest rotation toward `angle` (radians) about `axis` through `pivot` [PART-11]. */
export function maxRotate(set: MovingSet, axis: Vector3, pivot: Vector3, angle: number): number {
  if (!set.obstacles.length || Math.abs(angle) < 1e-12) return angle;
  const hits = (t: number) => {
    const r = new Matrix4()
      .makeTranslation(pivot.x, pivot.y, pivot.z)
      .multiply(new Matrix4().makeRotationAxis(axis.clone().normalize(), angle * t))
      .multiply(new Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));
    return set.moving.some((a) => {
      const b = moved(a, motionFor(set, a.id, r));
      return set.obstacles.some((o) => obbOverlap(b, o, set.tol));
    });
  };
  return angle * bisect(hits, Math.max(8, Math.ceil(Math.abs(angle) / (Math.PI / 36))));
}

/**
 * The largest change in a size (`delta` added along a face's outward normal) before the face
 * meets an obstacle. Every instance of the definition stretches [COLL-06]; each moves its own
 * face along its own normal.
 */
export function maxStretch(
  set: MovingSet,
  faces: { id: InstId; normal: Vector3 }[],
  delta: number,
): number {
  if (delta <= 0 || !set.obstacles.length) return delta;
  let free = delta;
  for (const f of faces) {
    const one: MovingSet = {
      ...set,
      moving: set.moving.filter((m) => m.id === f.id),
      frames: new Map(),
    };
    // Growing a face outward meets the same obstacles as moving the box that way.
    const d = maxMove(one, f.normal.clone().multiplyScalar(delta)).length();
    free = Math.min(free, d);
  }
  return free;
}

/**
 * The free growth of a face stretched with propagation (design §6.3 rule 4): the face itself,
 * its definition's other instances, the stretching bridges and the parts carried along all stop
 * at the nearest obstacle outside the change [COLL-06].
 */
export function stretchLimiter(
  model: Model,
  inst: InstId,
  face: FaceName,
): (delta: number) => number {
  const plan = planStretch(model, inst, face);
  const own = sharingDefinitions(model, [inst]);
  const bridges = plan.stretches.flatMap((s) => sharingDefinitions(model, [s.inst]));
  const carried = withLinkedCopies(model, plan.moves);
  const inChange = new Set([...own, ...bridges, ...carried]);
  const outside = (s: MovingSet): MovingSet => ({
    ...s,
    obstacles: s.obstacles.filter((o) => !inChange.has(o.id)),
  });
  const growing = [
    ...own.map((id) => ({ id, normal: faceWorld(model, id, face).normal })),
    ...plan.stretches.flatMap((s) =>
      sharingDefinitions(model, [s.inst]).map((id) => ({
        id,
        normal: faceWorld(model, id, s.face).normal,
      })),
    ),
  ];
  const growSet = outside(movingSetOf(model, [...own, ...bridges]));
  const moveSet = carried.length ? outside(movingSet(model, plan.moves)) : undefined;
  return (delta) => {
    if (delta <= 0) return delta;
    let free = maxStretch(growSet, growing, delta);
    if (moveSet)
      free = Math.min(free, maxMove(moveSet, plan.normal.clone().multiplyScalar(delta)).length());
    return free;
  };
}

/**
 * The largest a size can get with the "-" face fixed (the default for the properties' fields)
 * before the "+" face meets another part [MEAS-05]. A cylinder's diameter grows on W and T.
 */
export function sizeLimit(model: Model, inst: InstId, axis: "L" | "W" | "T"): number | undefined {
  const i = model.instances[inst];
  const def = i && model.definitions[i.defId];
  if (!def) return undefined;
  const size = bodySize(def);
  const now = size[{ L: 0, W: 1, T: 2 }[axis]] ?? 0;
  const reach = Math.max(now * 4, model.settings.units === "in" ? 48 : 1200);
  if (!oneAcross(def.kind) || axis === "L") {
    // Carrying the parts joined at the face [PARAM-03].
    const free = stretchLimiter(model, inst, `${axis}+`)(reach);
    return free >= reach - 1e-9 ? undefined : now + free;
  }
  const ids = sharingDefinitions(model, [inst]);
  const set = movingSetOf(model, ids);
  if (!set.obstacles.length) return undefined;
  const axes: ("L" | "W" | "T")[] = ["W", "T"];
  let free = reach;
  for (const a of axes) {
    const faces = ids.map((id) => ({ id, normal: faceWorld(model, id, `${a}+`).normal }));
    free = Math.min(free, maxStretch(set, faces, reach));
  }
  return free >= reach - 1e-9 ? undefined : now + free;
}

/** How far a part can move along world axis k each way, as absolute positions [MEAS-05]. */
export function positionLimits(
  model: Model,
  inst: InstId,
  k: 0 | 1 | 2,
): { min?: number; max?: number } {
  const i = model.instances[inst];
  if (!i) return {};
  const set = movingSet(model, [inst]);
  if (!set.obstacles.length) return {};
  const reach = model.settings.units === "in" ? 120 : 3000;
  const dir = new Vector3().setComponent(k, 1);
  const up = maxMove(set, dir.clone().multiplyScalar(reach)).getComponent(k);
  const down = maxMove(set, dir.clone().multiplyScalar(-reach)).getComponent(k);
  const at = resolvedPlacement(model, i).position[k];
  return {
    min: down <= -reach + 1e-9 ? undefined : at + down,
    max: up >= reach - 1e-9 ? undefined : at + up,
  };
}
