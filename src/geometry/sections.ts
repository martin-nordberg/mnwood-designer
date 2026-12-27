/**
 * Section caps [VIEW-09] (design §10.8, R-8): where a section plane passes through a part, its
 * exact cut face, from slicing the part's solid. The worker runs this; the viewport draws each cap
 * as a flat face in the part's colour, and its outline as edges.
 */

import { Matrix4, Vector3 } from "three";
import { explodeOffsets } from "../model/explode.ts";
import { worldMatrix } from "../model/transforms.ts";
import type { InstId, Model, Vec3 } from "../model/types.ts";
import type { EvaluatedPart } from "./evaluate.ts";
import type { Kernel, Solid } from "./kernel/interface.ts";

export interface CapRequest {
  /** The plane: its normal (toward the cut-away side) and a point on it, world. */
  normal: Vec3;
  point: Vec3;
  /** The parts to cut. */
  ids: InstId[];
  /** Explode factor, so exploded views are cut where they're drawn [VIEW-06]. */
  explode?: number;
}

export interface Cap {
  instId: InstId;
  /** World xyz per vertex, on the plane. */
  positions: Float32Array;
  /** Three per triangle, facing the cut-away side. */
  indices: Uint32Array;
  /** The outlines as world segments (xyz pairs). */
  outline: Float32Array;
}

/** Two unit vectors spanning a plane, with `normal` = u × v. */
export function planeBasis(normal: Vec3): { u: Vector3; v: Vector3 } {
  const n = new Vector3(normal[0], normal[1], normal[2]).normalize();
  const helper = Math.abs(n.z) < 0.9 ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0);
  const u = new Vector3().crossVectors(helper, n).normalize();
  const v = new Vector3().crossVectors(n, u).normalize();
  return { u, v };
}

/** World → plane coordinates: x along u, y along v, z along the normal from `point`. */
export function planeFrame(normal: Vec3, point: Vec3): Matrix4 {
  const n = new Vector3(normal[0], normal[1], normal[2]).normalize();
  const o = new Vector3(point[0], point[1], point[2]);
  const { u, v } = planeBasis(normal);
  return new Matrix4().set(
    u.x,
    u.y,
    u.z,
    -u.dot(o),
    v.x,
    v.y,
    v.z,
    -v.dot(o),
    n.x,
    n.y,
    n.z,
    -n.dot(o),
    0,
    0,
    0,
    1,
  );
}

/** Slices parts' solids, keeping each solid (by evaluation key) for the next request. */
export class SectionCutter {
  private readonly solids = new Map<string, Solid>();

  constructor(private readonly kernel: Kernel) {}

  caps(
    model: Model,
    req: CapRequest,
    partOf: (id: InstId) => { key: string; part: EvaluatedPart } | undefined,
  ): Cap[] {
    const k = this.kernel;
    const frame = planeFrame(req.normal, req.point);
    const toWorld = frame.clone().invert();
    const offsets = req.explode ? explodeOffsets(model, req.explode) : undefined;
    const out: Cap[] = [];
    const used = new Set<string>();
    const corner = new Vector3();
    for (const id of req.ids) {
      const p = partOf(id);
      if (!p || !model.instances[id]) continue;
      used.add(p.key);
      const m = worldMatrix(model, id);
      const o = offsets?.get(id);
      if (o) m.premultiply(new Matrix4().makeTranslation(o[0], o[1], o[2]));
      m.premultiply(frame);
      // Only parts the plane passes through: their box has corners on both sides.
      const [lo, hi] = p.part.bbox;
      let below = false;
      let above = false;
      for (let i = 0; i < 8; i++) {
        corner
          .set(i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2])
          .applyMatrix4(m);
        if (corner.z < 0) below = true;
        if (corner.z > 0) above = true;
      }
      if (!below || !above) continue;
      let placed: Solid | undefined;
      try {
        placed = k.transform(this.local(p.key, p.part), m.elements);
        const { polygons, triangles } = k.slice(placed);
        if (!triangles.length) continue;
        const flat = polygons.flat();
        const positions = new Float32Array(flat.length * 3);
        const w = new Vector3();
        for (const [i, [x, y]] of flat.entries()) {
          w.set(x, y, 0).applyMatrix4(toWorld);
          positions.set([w.x, w.y, w.z], i * 3);
        }
        const segments: number[] = [];
        let start = 0;
        for (const poly of polygons) {
          for (let i = 0; i < poly.length; i++) {
            const a = start + i;
            const b = start + ((i + 1) % poly.length);
            segments.push(
              ...positions.subarray(a * 3, a * 3 + 3),
              ...positions.subarray(b * 3, b * 3 + 3),
            );
          }
          start += poly.length;
        }
        out.push({
          instId: id,
          positions,
          indices: triangles,
          outline: new Float32Array(segments),
        });
      } catch {
        // A part whose mesh can't be rebuilt is reported by evaluation; it just gets no cap.
      } finally {
        if (placed) k.dispose(placed);
      }
    }
    this.trim(used, Object.keys(model.instances).length);
    return out;
  }

  private local(key: string, part: EvaluatedPart): Solid {
    let s = this.solids.get(key);
    if (s)
      this.solids.delete(key); // refresh its place in the LRU
    else s = this.kernel.fromMesh(part.mesh);
    this.solids.set(key, s);
    return s;
  }

  /** Keep the solids just used, and a few more, up to one per part in the model. */
  private trim(used: Set<string>, parts: number): void {
    const capacity = Math.max(64, parts);
    for (const [key, s] of this.solids) {
      if (this.solids.size <= capacity) break;
      if (used.has(key)) continue;
      this.kernel.dispose(s);
      this.solids.delete(key);
    }
  }
}
