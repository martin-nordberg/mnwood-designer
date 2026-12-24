/**
 * Selection handles (design §8.2) [SEL-14, SEL-15, PART-11]: stretch arrows on a part's faces,
 * move arrows along the world axes and a square for the plane facing the view, and a rotation
 * ring about the world axis nearest the line of sight. Laid out in screen space per viewport and
 * hit-tested in the same space, so what is drawn is what is grabbed.
 */

import { Box3, Matrix3, Vector3 } from "three";
import {
  faceCenterLocal,
  faceNormalLocal,
  oneAcross,
  worldBox,
  worldMatrix,
} from "../model/transforms.ts";
import { FACE_NAMES, type FaceName, type InstId, type Model } from "../model/types.ts";
import { type Projection, project } from "../render/projection.ts";
import type { P2 } from "./boxSelect.ts";

export const STRETCH_PX = 26;
export const MOVE_PX = 62;
export const RING_PX = 84;
export const GRAB_PX = 8;
/** Directions this foreshortened (|screen| per unit) or less get no handle. */
const MIN_SCREEN = 0.35;

export interface StretchSpec {
  kind: "stretch";
  inst: InstId;
  face: FaceName;
  anchor: Vector3;
  dir: Vector3;
}

export interface HandleSet {
  insts: InstId[];
  center: Vector3;
  box: Box3;
  stretch: StretchSpec[];
}

export type Glyph =
  | {
      kind: "stretch";
      id: string;
      spec: StretchSpec;
      base: P2;
      tip: P2;
      unit: P2;
      pxPerUnit: number;
    }
  | {
      kind: "move";
      id: string;
      axis: 0 | 1 | 2;
      dir: Vector3;
      base: P2;
      tip: P2;
      unit: P2;
      pxPerUnit: number;
    }
  | { kind: "plane"; id: string; normal: Vector3; axes: [0 | 1 | 2, 0 | 1 | 2]; base: P2; at: P2 }
  | { kind: "rotate"; id: string; axis: Vector3; base: P2; radius: number };

const WORLD = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)] as const;

/** The handles for a selection; undefined when nothing editable is selected. */
export function handleSet(model: Model, insts: readonly InstId[]): HandleSet | undefined {
  const ids = insts.filter((id) => model.instances[id]);
  if (!ids.length || ids.some((id) => model.instances[id]?.locked)) return undefined;
  const box = new Box3();
  for (const id of ids) box.union(worldBox(model, id));
  const stretch: StretchSpec[] = [];
  if (ids.length === 1) {
    const id = ids[0] as InstId;
    const inst = model.instances[id];
    const def = inst && model.definitions[inst.defId];
    if (def) {
      const m = worldMatrix(model, id);
      const nm = new Matrix3().getNormalMatrix(m);
      for (const face of FACE_NAMES) {
        // A cylinder's diameter has one handle per side, on W.
        if (oneAcross(def.kind) && face[0] === "T") continue;
        stretch.push({
          kind: "stretch",
          inst: id,
          face,
          anchor: faceCenterLocal(def, face).applyMatrix4(m),
          dir: faceNormalLocal(face).applyMatrix3(nm).normalize(),
        });
      }
    }
  }
  return { insts: ids, center: box.getCenter(new Vector3()), box, stretch };
}

/** Screen vector (x right, y down) per world unit along `d`, in pixels. */
export function screenVector(proj: Projection, d: Vector3): P2 {
  const s = 1 / proj.unitsPerPx;
  return {
    x: (d.x * proj.right[0] + d.y * proj.right[1] + d.z * proj.right[2]) * s,
    y: -(d.x * proj.up[0] + d.y * proj.up[1] + d.z * proj.up[2]) * s,
  };
}

/** The world axis most along the line of sight, pointing toward the viewer. */
export function viewAxis(proj: Projection): { index: 0 | 1 | 2; dir: Vector3 } {
  const dir = new Vector3(...proj.dir);
  let index: 0 | 1 | 2 = 2;
  for (const i of [0, 1, 2] as const)
    if (Math.abs((WORLD[i] as Vector3).dot(dir)) > Math.abs((WORLD[index] as Vector3).dot(dir)))
      index = i;
  const a = (WORLD[index] as Vector3).clone();
  return { index, dir: a.dot(dir) > 0 ? a.negate() : a };
}

export function layoutHandles(proj: Projection, set: HandleSet): Glyph[] {
  const out: Glyph[] = [];
  const at = (v: Vector3) => project(proj, v.x, v.y, v.z);
  const unitPerPx = proj.unitsPerPx;
  for (const s of set.stretch) {
    const sv = screenVector(proj, s.dir);
    const len = Math.hypot(sv.x, sv.y);
    if (len * unitPerPx < MIN_SCREEN) continue;
    const unit = { x: sv.x / len, y: sv.y / len };
    const base = at(s.anchor);
    out.push({
      kind: "stretch",
      id: `stretch:${s.face}`,
      spec: s,
      base,
      tip: { x: base.x + unit.x * STRETCH_PX, y: base.y + unit.y * STRETCH_PX },
      unit,
      pxPerUnit: len,
    });
  }
  const base = at(set.center);
  for (const axis of [0, 1, 2] as const) {
    const dir = WORLD[axis] as Vector3;
    const sv = screenVector(proj, dir);
    const len = Math.hypot(sv.x, sv.y);
    if (len * unitPerPx < MIN_SCREEN) continue;
    const unit = { x: sv.x / len, y: sv.y / len };
    out.push({
      kind: "move",
      id: `move:${axis}`,
      axis,
      dir,
      base,
      tip: { x: base.x + unit.x * MOVE_PX, y: base.y + unit.y * MOVE_PX },
      unit,
      pxPerUnit: len,
    });
  }
  const v = viewAxis(proj);
  const axes = ([0, 1, 2] as const).filter((i) => i !== v.index) as [0 | 1 | 2, 0 | 1 | 2];
  out.push({
    kind: "plane",
    id: "plane",
    normal: v.dir,
    axes,
    base,
    at: { x: base.x + 18, y: base.y - 18 },
  });
  out.push({ kind: "rotate", id: "rotate", axis: v.dir, base, radius: RING_PX });
  return out;
}

/** The handle under a viewport-local point, nearest first; stretch before move before rotate. */
export function glyphAt(glyphs: readonly Glyph[], p: P2): Glyph | undefined {
  const near = (q: P2, r = GRAB_PX) => Math.hypot(p.x - q.x, p.y - q.y) <= r;
  return (
    glyphs.find((g) => g.kind === "stretch" && near(g.tip)) ??
    glyphs.find((g) => g.kind === "move" && near(g.tip)) ??
    glyphs.find((g) => g.kind === "plane" && near(g.at, 9)) ??
    glyphs.find(
      (g) =>
        g.kind === "rotate" && Math.abs(Math.hypot(p.x - g.base.x, p.y - g.base.y) - g.radius) <= 6,
    )
  );
}

/** Signed angle (radians, counter-clockwise on screen) from a to b about c. */
export function screenAngle(c: P2, a: P2, b: P2): number {
  const a0 = Math.atan2(-(a.y - c.y), a.x - c.x);
  const a1 = Math.atan2(-(b.y - c.y), b.x - c.x);
  let d = a1 - a0;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

export const AXIS_NAMES = ["X", "Y", "Z"] as const;
