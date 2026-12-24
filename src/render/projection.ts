/**
 * Per-viewport projections for screen-space overlays (design §10.6) [DIM-04]: a snapshot of one
 * viewport's camera that maps world points to CSS pixels inside that viewport.
 */

import { Matrix4, Vector3 } from "three";
import type { Rect } from "./layout.ts";
import type { Renderer, Viewport } from "./renderer.ts";
import type { ViewKind } from "./views.ts";

export interface Projection {
  id: number;
  kind: ViewKind;
  rect: Rect;
  /** World units per CSS pixel. */
  unitsPerPx: number;
  /** Screen axes in world space (x right, y up) and the view direction. */
  right: [number, number, number];
  up: [number, number, number];
  dir: [number, number, number];
  /** World → clip space. */
  viewProjection: number[];
}

export function snapshot(renderer: Renderer, vp: Viewport): Projection {
  renderer.updateCamera(vp);
  const cam = vp.camera;
  const m = new Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  const b = renderer.basisOf(vp);
  return {
    id: vp.id,
    kind: vp.kind,
    rect: { ...vp.rect },
    unitsPerPx: renderer.frameOf(vp).unitsPerPx,
    right: b.right.toArray() as [number, number, number],
    up: b.up.toArray() as [number, number, number],
    dir: b.dir.toArray() as [number, number, number],
    viewProjection: m.toArray(),
  };
}

const scratch = new Vector3();
const matrix = new Matrix4();

/** A world point in CSS pixels from the viewport's top-left corner. */
export function project(p: Projection, x: number, y: number, z: number): { x: number; y: number } {
  matrix.fromArray(p.viewProjection);
  scratch.set(x, y, z).applyMatrix4(matrix);
  return { x: ((scratch.x + 1) / 2) * p.rect.width, y: ((1 - scratch.y) / 2) * p.rect.height };
}

/** The screen direction (x right, y down) of a world direction, unit length or zero. */
export function screenDirection(
  p: Projection,
  d: [number, number, number],
): { x: number; y: number } {
  const x = d[0] * p.right[0] + d[1] * p.right[1] + d[2] * p.right[2];
  const y = -(d[0] * p.up[0] + d[1] * p.up[1] + d[2] * p.up[2]);
  const len = Math.hypot(x, y);
  return len < 1e-9 ? { x: 0, y: 0 } : { x: x / len + 0, y: y / len + 0 };
}

/**
 * Text angle that is never upside down: horizontal or reading from bottom to top [DIM-10].
 * Input and output in degrees, screen convention (clockwise positive, y down).
 */
export function readableAngle(degrees: number): number {
  let a = ((degrees % 360) + 360) % 360; // 0..360
  if (a > 90 && a <= 270) a -= 180; // flip text that would read right to left
  if (a > 180) a -= 360;
  // Vertical text reads bottom to top: −90°, not +90°.
  if (Math.abs(a - 90) < 1e-6) a = -90;
  return a;
}

/** Whether two snapshots project the same way (an overlay drawn for one fits the other). */
export function sameProjection(a: Projection, b: Projection): boolean {
  return (
    a.id === b.id &&
    a.kind === b.kind &&
    a.unitsPerPx === b.unitsPerPx &&
    a.rect.x === b.rect.x &&
    a.rect.y === b.rect.y &&
    a.rect.width === b.rect.width &&
    a.rect.height === b.rect.height &&
    a.viewProjection.every((v, i) => v === b.viewProjection[i])
  );
}
