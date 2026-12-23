/**
 * Texture coordinates for texture mode (design §10.3) [MAT-05]: box projection in the part's
 * local frame, aligned with the grain. Each triangle gets a surface: face (long) grain, end grain,
 * or a plywood edge, which picks the texture atlas cell; u runs along the grain.
 */

import type { Grain, Units } from "../model/types.ts";

export const SURFACE = { face: 0, end: 1, plyEdge: 2 } as const;
export type SurfaceMode = "wood" | "sheet" | "none";

/** Tile sizes in inches: long grain along × across, end grain, and the plies per ply tile. */
export const TILE = { along: 12, across: 4, end: 6, ply: 1 / 16, pliesPerTile: 8 };

/** For a triangle's normal (local frame), its surface and the axes for u and v. */
export function classify(
  normal: [number, number, number],
  grain: Grain,
  mode: SurfaceMode,
): { surface: number; u: 0 | 1 | 2; v: 0 | 1 | 2 } {
  const [x, y, z] = normal.map(Math.abs) as [number, number, number];
  const axis = (x >= y && x >= z ? 0 : y >= z ? 1 : 2) as 0 | 1 | 2;
  const along = grain === "W" ? 1 : 0;
  if (mode === "sheet" && axis !== 2)
    // Plywood edges: u along the edge, v through the thickness.
    return { surface: SURFACE.plyEdge, u: axis === 0 ? 1 : 0, v: 2 };
  if (mode === "wood" && grain !== "none" && axis === along) {
    const [u, v] = ([0, 1, 2] as const).filter((k) => k !== axis);
    return { surface: SURFACE.end, u: u ?? 1, v: v ?? 2 };
  }
  const across = ([0, 1, 2] as const).find((k) => k !== axis && k !== along) ?? 1;
  return { surface: SURFACE.face, u: axis === along ? 1 : along, v: across };
}

/** UVs (two per vertex) and surfaces (one per vertex) for unshared triangles. */
export function woodUvs(
  positions: Float32Array,
  grain: Grain,
  mode: SurfaceMode,
  units: Units,
): { uv: Float32Array; surface: Float32Array } {
  const k = units === "mm" ? 1 / 25.4 : 1;
  const triangles = positions.length / 9;
  const uv = new Float32Array(triangles * 6);
  const surface = new Float32Array(triangles * 3);
  for (let t = 0; t < triangles; t++) {
    const p = (c: number, i: number) => positions[t * 9 + c * 3 + i] ?? 0;
    const e1 = [p(1, 0) - p(0, 0), p(1, 1) - p(0, 1), p(1, 2) - p(0, 2)];
    const e2 = [p(2, 0) - p(0, 0), p(2, 1) - p(0, 1), p(2, 2) - p(0, 2)];
    const n: [number, number, number] = [
      (e1[1] ?? 0) * (e2[2] ?? 0) - (e1[2] ?? 0) * (e2[1] ?? 0),
      (e1[2] ?? 0) * (e2[0] ?? 0) - (e1[0] ?? 0) * (e2[2] ?? 0),
      (e1[0] ?? 0) * (e2[1] ?? 0) - (e1[1] ?? 0) * (e2[0] ?? 0),
    ];
    const c = classify(n, grain, mode);
    const [su, sv] =
      c.surface === SURFACE.end
        ? [TILE.end, TILE.end]
        : c.surface === SURFACE.plyEdge
          ? [TILE.along, TILE.ply * TILE.pliesPerTile]
          : [TILE.along, TILE.across];
    for (let v = 0; v < 3; v++) {
      uv[t * 6 + v * 2] = (p(v, c.u) * k) / su;
      uv[t * 6 + v * 2 + 1] = (p(v, c.v) * k) / sv;
      surface[t * 3 + v] = c.surface;
    }
  }
  return { uv, surface };
}
