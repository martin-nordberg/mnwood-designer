/**
 * GPU geometry for evaluated parts (design §10.2, §10.3). One BufferGeometry per evaluation key
 * and grain direction, shared by every instance with that key. Triangles are unshared (three
 * vertices each) so each can carry its own shade: end grain a little darker, joint cuts in the
 * highlight color when joint highlighting is on [JOIN-09].
 */

import { BufferAttribute, BufferGeometry, Float32BufferAttribute } from "three";
import { computeBoundsTree, disposeBoundsTree } from "three-mesh-bvh";
import type { EvaluatedPart } from "../geometry/evaluate.ts";
import type { Grain, Units } from "../model/types.ts";
import { type SurfaceMode, woodUvs } from "./woodUv.ts";

BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;

export const END_GRAIN_SHADE = 0.72;
export const JOINT_HIGHLIGHT: [number, number, number] = [1.35, 0.62, 0.35];

export interface PartGeometry {
  geometry: BufferGeometry;
  grain: Grain;
  edges: BufferGeometry;
  /** Per-triangle tags, for picking faces (§10.4). */
  tags: Uint16Array;
  users: number;
}

/** Shade multiplier for one triangle. */
export function triangleShade(
  part: Pick<EvaluatedPart, "tagTable">,
  tag: number,
  grain: Grain,
  highlightJoints: boolean,
): [number, number, number] {
  const info = part.tagTable[tag];
  if (highlightJoints && info?.kind === "joint") return JOINT_HIGHLIGHT;
  if (info?.kind === "face") {
    const endGrain =
      (grain === "L" && info.face[0] === "L") || (grain === "W" && info.face[0] === "W");
    if (endGrain) return [END_GRAIN_SHADE, END_GRAIN_SHADE, END_GRAIN_SHADE];
  }
  return [1, 1, 1];
}

export function buildPartGeometry(
  part: EvaluatedPart,
  grain: Grain,
  highlightJoints: boolean,
  surfaces: { mode: SurfaceMode; units: Units } = { mode: "none", units: "in" },
): PartGeometry {
  const { positions, indices, tags } = part.mesh;
  const triangles = indices.length / 3;
  const pos = new Float32Array(triangles * 9);
  for (let t = 0; t < triangles; t++)
    for (let c = 0; c < 3; c++) {
      const v = indices[t * 3 + c] ?? 0;
      pos[t * 9 + c * 3] = positions[v * 3] ?? 0;
      pos[t * 9 + c * 3 + 1] = positions[v * 3 + 1] ?? 0;
      pos[t * 9 + c * 3 + 2] = positions[v * 3 + 2] ?? 0;
    }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(pos, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(new Float32Array(triangles * 9), 3));
  // Texture mode [MAT-05]: grain-aligned UVs and the atlas cell per triangle.
  const { uv, surface } = woodUvs(pos, grain, surfaces.mode, surfaces.units);
  geometry.setAttribute("uv", new BufferAttribute(uv, 2));
  geometry.setAttribute("surface", new BufferAttribute(surface, 1));
  shadeGeometry(geometry, part, tags, grain, highlightJoints);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.computeBoundsTree();
  const edges = new BufferGeometry();
  edges.setAttribute("position", new BufferAttribute(part.edges, 3));
  return { geometry, grain, edges, tags, users: 0 };
}

/** Rewrite the per-triangle shades (joint highlight toggled). */
export function shadeGeometry(
  geometry: BufferGeometry,
  part: Pick<EvaluatedPart, "tagTable">,
  tags: Uint16Array,
  grain: Grain,
  highlightJoints: boolean,
): void {
  const color = geometry.getAttribute("color") as BufferAttribute;
  const arr = color.array as Float32Array;
  const triangles = tags.length;
  for (let t = 0; t < triangles; t++) {
    const [r, g, b] = triangleShade(part, tags[t] ?? 0, grain, highlightJoints);
    for (let c = 0; c < 3; c++) {
      arr[t * 9 + c * 3] = r;
      arr[t * 9 + c * 3 + 1] = g;
      arr[t * 9 + c * 3 + 2] = b;
    }
  }
  color.needsUpdate = true;
}

export function disposePartGeometry(g: PartGeometry): void {
  g.geometry.disposeBoundsTree?.();
  g.geometry.dispose();
  g.edges.dispose();
}
