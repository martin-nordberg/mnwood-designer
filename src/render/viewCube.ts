/**
 * The view cube (design §10) [VIEW-03]: a unit cube turned with the camera, its faces labeled by
 * standard view. Each face is the one a standard view looks at, so clicking it picks that view.
 */

import { Vector3 } from "three";
import { STANDARD_VIEWS, type StandardView, viewBasis } from "./views.ts";

type V3 = [number, number, number];

export interface CubeFace {
  kind: StandardView;
  /** Corners on screen (x right, y down), for a cube of half-size 1. */
  points: [number, number][];
  center: [number, number];
  /** How squarely the face looks at the viewer: 1 head-on, 0 edge-on. */
  facing: number;
}

/** The visible faces for a camera basis, back to front. */
export function cubeFaces(b: { right: V3; up: V3; dir: V3 }): CubeFace[] {
  const right = new Vector3(...b.right);
  const up = new Vector3(...b.up);
  const toViewer = new Vector3(...b.dir).negate();
  const screen = (p: Vector3): [number, number] => [p.dot(right), -p.dot(up)];
  const faces: CubeFace[] = [];
  for (const kind of STANDARD_VIEWS) {
    // The face a view looks at faces against its direction.
    const n = viewBasis(kind).dir.clone().negate();
    const facing = n.dot(toViewer);
    if (facing < 0.02) continue;
    const u = new Vector3(n.y, n.z, n.x); // a perpendicular axis (n is a unit axis)
    const v = new Vector3().crossVectors(n, u);
    const corners = [
      [1, 1],
      [-1, 1],
      [-1, -1],
      [1, -1],
    ].map(([a = 0, c = 0]) => screen(n.clone().addScaledVector(u, a).addScaledVector(v, c)));
    faces.push({ kind, points: corners, center: screen(n), facing });
  }
  return faces.sort((a, c) => a.facing - c.facing);
}
