/**
 * What a handle drag does (design §8.2): stretch keeps the opposite face fixed, move goes along
 * an axis or in the view's plane, rotate turns about the ring's axis through the selection's
 * center with angle snaps of 15° [SEL-14, SEL-15, PART-11]. Pure, so it can be tested.
 */

import { Vector3 } from "three";
import type { Command } from "../commands/command.ts";
import { moveBy, rotateAbout, setSize } from "../commands/partCommands.ts";
import { stretchFace } from "../commands/propagate.ts";
import { bodySize, faceAxis, faceSign, oneAcross } from "../model/transforms.ts";
import type { Axis, Model, Vec3 } from "../model/types.ts";
import type { Guide } from "../snapping/snap.ts";
import type { P2 } from "./boxSelect.ts";
import { snapTo } from "./createMath.ts";
import { AXIS_NAMES, type Glyph, type HandleSet } from "./handles.ts";

export const ANGLE_STEP = Math.PI / 12; // 15°: 15, 30, 45, 60 and 90 are all on it

export interface DragCommand {
  // biome-ignore lint/suspicious/noExplicitAny: the command and its arguments travel together
  command: Command<any>;
  args: unknown;
  /** For the prompt: what the drag is setting, and the value. */
  what: string;
  value: number;
  angle?: boolean;
  /** A flush-alignment guide when the drag snapped to another part [SEL-16]. */
  guide?: Guide;
  /** The drag was stopped by another part [COLL-02]. */
  blocked?: boolean;
}

export type Aligner = (
  dir: Vector3,
  moving: readonly Vector3[],
  delta: number,
) => { delta: number; guide: Guide } | undefined;

export interface DragInput {
  model: Model;
  glyph: Glyph;
  set: HandleSet;
  /** Viewport-local pixels at the press and now. */
  start: P2;
  now: P2;
  /** World units per pixel and the view's screen axes (for the plane move). */
  unitsPerPx: number;
  view: { right: readonly number[]; up: readonly number[]; dir: readonly number[] };
  /** Accumulated ring angle (radians, counter-clockwise on screen). */
  angle: number;
  step: number;
  snap: boolean;
  /** Flush alignment with other parts, tried before increments. */
  align?: Aligner;
  /** Collision prevention [COLL-02]; absent in sketch mode or for typed values [COLL-03, COLL-07]. */
  limit?: Limiter;
}

/** Clamp a motion at contact; a clamped move ends flush against the face it met [SEL-17]. */
export interface Limiter {
  move(delta: Vector3): Vector3;
  rotate(axis: Vector3, pivot: Vector3, angle: number): number;
  /** How far the face may grow (delta > 0) before meeting something. */
  stretch(g: Extract<Glyph, { kind: "stretch" }>, delta: number): number;
}

const AXIS_LABEL: Record<Axis, string> = { L: "Length", W: "Width", T: "Thickness" };

export function dragCommand(d: DragInput): DragCommand | undefined {
  const g = d.glyph;
  const dx = d.now.x - d.start.x;
  const dy = d.now.y - d.start.y;
  const snap = (v: number) => (d.snap ? snapTo(v, d.step) : v);
  switch (g.kind) {
    case "stretch": {
      const delta = (dx * g.unit.x + dy * g.unit.y) / g.pxPerUnit;
      const a = d.snap ? d.align?.(g.spec.dir, [g.spec.anchor], delta) : undefined;
      let c = a
        ? stretchTo(d.model, g, a.delta, 0)
        : stretchTo(d.model, g, delta, d.snap ? d.step : 0);
      if (c && d.limit) {
        const before = sizeBefore(d.model, g);
        const grow = c.value - before;
        const free = grow > 0 ? d.limit.stretch(g, grow) : grow;
        if (free < grow - 1e-12) c = stretchTo(d.model, g, free, 0);
        if (c && free < grow - 1e-12) return { ...c, blocked: true };
      }
      return c && a ? { ...c, guide: a.guide } : c;
    }
    case "move": {
      const raw = (dx * g.unit.x + dy * g.unit.y) / g.pxPerUnit;
      const a = d.snap ? d.align?.(g.dir, [d.set.box.min, d.set.box.max], raw) : undefined;
      let dist = a ? a.delta : snap(raw);
      let blocked = false;
      if (d.limit) {
        const free = d.limit.move(g.dir.clone().multiplyScalar(dist)).dot(g.dir);
        blocked = Math.abs(free) < Math.abs(dist) - 1e-12;
        dist = free;
      }
      const c = moveAlong(d.set, g.dir, dist, `Move ${AXIS_NAMES[g.axis]}`);
      return { ...c, guide: blocked ? undefined : a?.guide, blocked };
    }
    case "plane": {
      // Screen motion to world, then the components in the view's plane.
      return planeMove(d, [0, 0, 0], dx, dy, snap);
    }
    case "rotate": {
      const angle = d.snap
        ? Math.round(d.angle / ANGLE_STEP) * ANGLE_STEP
        : Math.round(d.angle / (Math.PI / 180)) * (Math.PI / 180);
      if (!d.limit) return rotateBy(d.set, g.axis, angle);
      const free = d.limit.rotate(g.axis, d.set.center, angle);
      return {
        ...rotateBy(d.set, g.axis, free),
        blocked: Math.abs(free) < Math.abs(angle) - 1e-12,
      };
    }
  }
}

function sizeBefore(model: Model, g: Extract<Glyph, { kind: "stretch" }>): number {
  const inst = model.instances[g.spec.inst];
  const def = inst && model.definitions[inst.defId];
  return def ? (bodySize(def)[{ L: 0, W: 1, T: 2 }[faceAxis(g.spec.face)]] ?? 0) : 0;
}

/** Stretch the face by `delta` world units outward; the new size snaps to the step. */
export function stretchTo(
  model: Model,
  g: Extract<Glyph, { kind: "stretch" }>,
  delta: number,
  step: number,
): DragCommand | undefined {
  const inst = model.instances[g.spec.inst];
  const def = inst && model.definitions[inst.defId];
  if (!def) return undefined;
  const axis = faceAxis(g.spec.face);
  const i = { L: 0, W: 1, T: 2 }[axis];
  const size0 = bodySize(def)[i] ?? 0;
  const raw = size0 + delta;
  const value = Math.max(step > 0 ? step : 1e-3, step > 0 ? snapTo(raw, step) : raw);
  // Cylinder diameters resize alone; lengths and box sizes carry the parts joined at the face.
  const round = oneAcross(def.kind) && axis !== "L";
  return {
    command: round ? setSize : stretchFace,
    args: round
      ? { inst: g.spec.inst, axis, value, fixed: faceSign(g.spec.face) > 0 ? "-" : "+" }
      : { inst: g.spec.inst, face: g.spec.face, value },
    what: round ? (def.kind === "turned" ? "Blank size" : "Diameter") : AXIS_LABEL[axis],
    value,
  };
}

export function moveAlong(set: HandleSet, dir: Vector3, dist: number, what: string): DragCommand {
  return {
    command: moveBy,
    args: { insts: set.insts, delta: [dir.x * dist, dir.y * dist, dir.z * dist] as Vec3 },
    what,
    value: dist,
  };
}

/** The pointer's motion carried onto the plane along the line of sight, snapped per axis. */
function planeMove(
  d: DragInput,
  delta: Vec3,
  dx: number,
  dy: number,
  snap: (v: number) => number,
): DragCommand | undefined {
  const g = d.glyph;
  if (g.kind !== "plane") return undefined;
  const { right, up, dir } = d.view;
  const n = g.normal;
  const w = [0, 1, 2].map((i) => ((right[i] ?? 0) * dx - (up[i] ?? 0) * dy) * d.unitsPerPx);
  const wn = (w[0] ?? 0) * n.x + (w[1] ?? 0) * n.y + (w[2] ?? 0) * n.z;
  const dn = (dir[0] ?? 0) * n.x + (dir[1] ?? 0) * n.y + (dir[2] ?? 0) * n.z;
  if (Math.abs(dn) < 1e-6) return undefined;
  for (const axis of g.axes) delta[axis] = snap((w[axis] ?? 0) - ((dir[axis] ?? 0) * wn) / dn);
  let blocked = false;
  if (d.limit) {
    const want = new Vector3(...delta);
    const free = d.limit.move(want);
    blocked = free.distanceTo(want) > 1e-12;
    delta = free.toArray() as Vec3;
  }
  return {
    command: moveBy,
    args: { insts: d.set.insts, delta },
    what: "Move",
    value: Math.hypot(...delta),
    blocked,
  };
}

export function rotateBy(set: HandleSet, axis: Vector3, angle: number): DragCommand {
  return {
    command: rotateAbout,
    args: {
      insts: set.insts,
      axis: [axis.x, axis.y, axis.z] as Vec3,
      angle,
      pivot: set.center.toArray() as Vec3,
    },
    what: "Rotate",
    value: (angle * 180) / Math.PI,
    angle: true,
  };
}
