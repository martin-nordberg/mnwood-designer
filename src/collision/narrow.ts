/**
 * Narrow phase (design §9.1) [COLL-01, COLL-04]: intersect the two parts' evaluated solids (joinery
 * included) in world space. A pair is an error when the intersection's volume exceeds EPS³·1000,
 * so faces that touch, and a tenon in its mortise, don't count.
 */

import { type Matrix4, Vector3 } from "three";
import type { EvaluatedPart } from "../geometry/evaluate.ts";
import type { Kernel, MeshData, Solid } from "../geometry/kernel/interface.ts";
import { worldMatrix } from "../model/transforms.ts";
import type { InstId, Model } from "../model/types.ts";
import { eps } from "../model/units.ts";
import { type Aabb, overlappingPairs } from "./broad.ts";

export interface Overlap {
  a: InstId;
  b: InstId;
  volume: number;
  /** The intersection, world space. */
  mesh: Pick<MeshData, "positions" | "indices">;
}

export interface CheckResult {
  overlaps: Overlap[];
  pairsTested: number;
  ms: number;
}

/**
 * Parts allowed to overlap each other [COLL-08]. Hardware always is: a screw or a pull's post
 * runs into the wood, and its hole isn't modeled.
 */
export function allowedPair(model: Model, a: InstId, b: InstId): boolean {
  const kind = (id: InstId) => model.definitions[model.instances[id]?.defId ?? ""]?.kind;
  if (kind(a) === "hardware" || kind(b) === "hardware") return true;
  return !!(
    model.instances[a]?.allowOverlapWith?.includes(b) ||
    model.instances[b]?.allowOverlapWith?.includes(a)
  );
}

/** World bounding box of an evaluated part placed by `m`. */
export function worldAabb(id: string, part: EvaluatedPart, m: Matrix4): Aabb {
  const [lo, hi] = part.bbox;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  const v = new Vector3();
  for (let i = 0; i < 8; i++) {
    v.set(i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]).applyMatrix4(m);
    for (const k of [0, 1, 2] as const) {
      min[k] = Math.min(min[k], v.getComponent(k));
      max[k] = Math.max(max[k], v.getComponent(k));
    }
  }
  return { id, min, max };
}

export class CollisionChecker {
  /** Local solids by evaluation key (shared by linked copies). */
  private readonly solids = new Map<string, Solid>();

  constructor(private readonly kernel: Kernel) {}

  /**
   * Check `ids` (default: every instance) against everything. `partOf` gives each instance's
   * evaluated part and its key.
   */
  check(
    model: Model,
    partOf: (id: InstId) => { key: string; part: EvaluatedPart } | undefined,
    ids?: readonly InstId[],
  ): CheckResult {
    const t0 = performance.now();
    const k = this.kernel;
    const tol = eps(model.settings.units);
    const threshold = tol * tol * tol * 1000;
    const boxes: Aabb[] = [];
    const placed = new Map<InstId, { key: string; part: EvaluatedPart; m: Matrix4 }>();
    for (const id of Object.keys(model.instances)) {
      const p = partOf(id);
      if (!p || p.part.volume <= 0) continue;
      const m = worldMatrix(model, id);
      placed.set(id, { ...p, m });
      boxes.push(worldAabb(id, p.part, m));
    }
    const only = ids ? new Set(ids) : undefined;
    const pairs = overlappingPairs(boxes, tol).filter(
      ([a, b]) => (!only || only.has(a) || only.has(b)) && !allowedPair(model, a, b),
    );
    const world = new Map<InstId, Solid>();
    const worldSolid = (id: InstId): Solid => {
      let s = world.get(id);
      if (!s) {
        const p = placed.get(id) as { key: string; part: EvaluatedPart; m: Matrix4 };
        s = k.transform(this.local(p.key, p.part), p.m.toArray());
        world.set(id, s);
      }
      return s;
    };
    const overlaps: Overlap[] = [];
    try {
      for (const [a, b] of pairs) {
        let x: Solid | undefined;
        try {
          x = k.intersect(worldSolid(a), worldSolid(b));
          const volume = k.volume(x);
          if (volume > threshold) {
            const mesh = k.toMesh(x);
            overlaps.push({
              a,
              b,
              volume,
              mesh: { positions: mesh.positions, indices: mesh.indices },
            });
          }
        } catch {
          // A part whose mesh can't be rebuilt is reported by evaluation, not here.
        } finally {
          if (x) k.dispose(x);
        }
      }
    } finally {
      for (const s of world.values()) k.dispose(s);
    }
    this.trim(new Set([...placed.values()].map((p) => p.key)));
    return { overlaps, pairsTested: pairs.length, ms: performance.now() - t0 };
  }

  private local(key: string, part: EvaluatedPart): Solid {
    let s = this.solids.get(key);
    if (!s) {
      s = this.kernel.fromMesh(part.mesh);
      this.solids.set(key, s);
    }
    return s;
  }

  /** Free solids no instance uses any more. */
  private trim(used: Set<string>): void {
    for (const [key, s] of this.solids)
      if (!used.has(key)) {
        this.kernel.dispose(s);
        this.solids.delete(key);
      }
  }
}
