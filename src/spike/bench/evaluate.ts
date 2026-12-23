/**
 * Phase 0 bench evaluator (plan task 0.7): the per-instance pipeline of docs/design.md §7.3 for
 * boards with mortise-and-tenon joints, a two-face taper and roundovers, with evaluation keys
 * (§5.7) and a key cache (§7.4).
 */

import { Box3, type Matrix4, Vector3 } from "three";
import type { Kernel, MeshData, Solid } from "../../geometry/kernel/interface.ts";
import { roundoverProfile } from "../../geometry/spike/legCorner.ts";
import type { BoardShape, Joint, ParamValue } from "../../model/types.ts";
import {
  type BenchModel,
  type PartDefinition,
  type PartInstance,
  placementMatrix,
} from "./model.ts";

/** The bench uses boards only. */
function boxShape(def: PartDefinition): BoardShape {
  if (def.kind === "cylinder") throw new Error("bench evaluator: boards only");
  return def.shape;
}

type BoxSpec = { min: [number, number, number]; max: [number, number, number] };

export interface InstanceEval {
  instId: string;
  key: string;
  /** World matrix, column-major. */
  matrix: number[];
}

export interface EvalStats {
  instances: number;
  evaluated: number;
  uniqueKeys: number;
  ms: number;
}

/** Tags (design §7.2): faces of the blank, tenons, mortises and shaping cutters. */
export const BENCH_TAG = { blank: 1, tenon: 2, mortise: 3, taper: 4, roundover: 5 } as const;

const SEGMENTS_PER_CIRCLE = 32;

/** 64-bit FNV-1a, as 16 hex digits. */
export function fnv1a64(text: string): string {
  let h = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < text.length; i++) {
    h ^= BigInt(text.charCodeAt(i));
    h = (h * prime) & mask;
  }
  return h.toString(16).padStart(16, "0");
}

const r6 = (x: number) => Math.round(x * 1e6) / 1e6 + 0;

export class BenchEvaluator {
  private readonly cache = new Map<string, MeshData>();
  private jointsByInst = new Map<string, Joint[]>();
  private worldCache = new Map<string, Matrix4>();

  constructor(
    private readonly k: Kernel,
    private model: BenchModel,
  ) {
    this.index();
  }

  setModel(model: BenchModel): void {
    this.model = model;
    this.index();
  }

  clearCache(): void {
    this.cache.clear();
  }

  mesh(key: string): MeshData | undefined {
    return this.cache.get(key);
  }

  private index(): void {
    this.jointsByInst.clear();
    this.worldCache.clear();
    for (const j of Object.values(this.model.joints)) {
      for (const id of [j.host.inst, j.guest.inst]) {
        const list = this.jointsByInst.get(id) ?? [];
        list.push(j);
        this.jointsByInst.set(id, list);
      }
    }
  }

  world(instId: string): Matrix4 {
    let m = this.worldCache.get(instId);
    if (!m) {
      m = placementMatrix(this.inst(instId).placement);
      this.worldCache.set(instId, m);
    }
    return m;
  }

  private inst(id: string): PartInstance {
    const i = this.model.instances[id];
    if (!i) throw new Error(`No instance ${id}`);
    return i;
  }

  private def(id: string): PartDefinition {
    const d = this.model.definitions[id];
    if (!d) throw new Error(`No definition ${id}`);
    return d;
  }

  /** Instances affected by a change to `instId`: itself, its definition's users and joint partners. */
  affected(instId: string): string[] {
    const out = new Set<string>([instId]);
    const defId = this.inst(instId).defId;
    for (const i of Object.values(this.model.instances)) if (i.defId === defId) out.add(i.id);
    for (const id of [...out]) {
      for (const j of this.jointsByInst.get(id) ?? []) {
        out.add(j.host.inst);
        out.add(j.guest.inst);
      }
    }
    return [...out];
  }

  /** Tenon on a guest end face, in the guest's local frame. Auto params: rules of thumb. */
  private tenon(def: PartDefinition, joint: Joint): BoxSpec {
    const { length: L, width: W, thickness: T } = boxShape(def);
    const fam = this.model.jointFamilies[joint.familyId];
    const val = (p: ParamValue | undefined, auto: number) =>
      p && "value" in p && typeof p.value === "number" ? p.value : auto;
    const tt = val(fam?.params.tenonThickness, T / 3);
    const tl = val(fam?.params.tenonLength, 1.25);
    const sh = val(fam?.params.shoulder, Math.min(0.5, W / 6));
    const [x0, x1] = joint.guest.face === "L-" ? [-tl, 0] : [L, L + tl];
    return { min: [x0, sh, (T - tt) / 2], max: [x1, W - sh, (T + tt) / 2] };
  }

  /** A box given in one instance's frame, as an axis-aligned box in another's. */
  private boxInto(box: BoxSpec, from: string, to: string): BoxSpec {
    const m = this.world(to).clone().invert().multiply(this.world(from));
    const b = new Box3(new Vector3(...box.min), new Vector3(...box.max)).applyMatrix4(m);
    return {
      min: [r6(b.min.x), r6(b.min.y), r6(b.min.z)],
      max: [r6(b.max.x), r6(b.max.y), r6(b.max.z)],
    };
  }

  /** Everything that shapes an instance in its local frame; its hash is the evaluation key. */
  private inputs(instId: string) {
    const inst = this.inst(instId);
    const def = this.def(inst.defId);
    const tenons: BoxSpec[] = [];
    const mortises: BoxSpec[] = [];
    for (const j of this.jointsByInst.get(instId) ?? []) {
      if (j.guest.inst === instId) tenons.push(this.tenon(def, j));
      else {
        const guestDef = this.def(this.inst(j.guest.inst).defId);
        mortises.push(this.boxInto(this.tenon(guestDef, j), j.guest.inst, instId));
      }
    }
    const sortBoxes = (a: BoxSpec, b: BoxSpec) =>
      JSON.stringify(a).localeCompare(JSON.stringify(b));
    tenons.sort(sortBoxes);
    mortises.sort(sortBoxes);
    const { id: _id, notes: _notes, ...shapeInputs } = def;
    return { def: shapeInputs, tenons, mortises };
  }

  key(instId: string): string {
    return fnv1a64(JSON.stringify(this.inputs(instId)));
  }

  /**
   * Make an instance's definition unique and widen it (a typical single-part edit), then
   * re-evaluate the instances it affects. Returns the keys the caller hasn't seen.
   */
  editWidth(instId: string, delta: number) {
    const inst = this.inst(instId);
    const def = this.def(inst.defId);
    const id = `${def.id.slice(0, 6)}${Math.random().toString(36).slice(2, 8)}`;
    const shape = boxShape(def);
    this.model.definitions[id] = {
      ...def,
      id,
      shape: { ...shape, width: shape.width + delta },
    } as PartDefinition;
    inst.defId = id;
    this.worldCache.delete(instId);
    return this.evaluate(this.affected(instId));
  }

  /** Evaluate the given instances (all when omitted). */
  evaluate(
    instIds?: readonly string[],
    useCache = true,
  ): { results: InstanceEval[]; stats: EvalStats; newKeys: string[] } {
    const t0 = performance.now();
    const ids = instIds ?? Object.keys(this.model.instances);
    const results: InstanceEval[] = [];
    const newKeys: string[] = [];
    let evaluated = 0;
    for (const id of ids) {
      const inputs = this.inputs(id);
      const key = fnv1a64(JSON.stringify(inputs));
      if (!useCache || !this.cache.has(key)) {
        const mesh = this.build(inputs);
        evaluated++;
        if (!this.cache.has(key)) newKeys.push(key);
        this.cache.set(key, mesh);
      }
      results.push({ instId: id, key, matrix: this.world(id).toArray() });
    }
    const uniqueKeys = new Set(results.map((r) => r.key)).size;
    return {
      results,
      newKeys,
      stats: { instances: ids.length, evaluated, uniqueKeys, ms: performance.now() - t0 },
    };
  }

  private build(inputs: ReturnType<BenchEvaluator["inputs"]>): MeshData {
    const k = this.k;
    const arena: Solid[] = [];
    const own = <S extends Solid>(s: S): S => {
      arena.push(s);
      return s;
    };
    const boxSolid = (b: BoxSpec, tag: number) => {
      const size: [number, number, number] = [
        b.max[0] - b.min[0],
        b.max[1] - b.min[1],
        b.max[2] - b.min[2],
      ];
      return own(k.tag(own(k.translate(own(k.box(size)), b.min)), tag));
    };
    try {
      const { length: L, width: W, thickness: T } = boxShape(inputs.def as PartDefinition);
      // 1. Blank.  2. Joint additions.
      let solid = boxSolid({ min: [0, 0, 0], max: [L, W, T] }, BENCH_TAG.blank);
      if (inputs.tenons.length)
        solid = own(k.union([solid, ...inputs.tenons.map((t) => boxSolid(t, BENCH_TAG.tenon))]));
      // 3. Taper.
      for (const op of inputs.def.shaping) {
        if (op.type !== "taper") continue;
        const span = op.startFrom === "L+" ? L - op.startOffset : L - op.startOffset;
        const xs = op.startFrom === "L+" ? L - op.startOffset : op.startOffset;
        const sign = op.startFrom === "L+" ? 1 : -1; // taper toward L- when measured from L+
        for (const face of op.faces) {
          const along = face.startsWith("W") ? 1 : 2;
          const full = along === 1 ? W : T;
          const end = (along === 1 ? op.endSize.w : op.endSize.t) ?? full;
          const slope = (full - end) / span;
          // Keep: coord ≤ full − slope·(xs − x)·sign  for the + face.
          const n: [number, number, number] = [sign * slope, 0, 0];
          n[along] = -1;
          const len = Math.hypot(...n);
          solid = own(
            k.trimByPlane(
              solid,
              [n[0] / len, n[1] / len, n[2] / len],
              (sign * slope * xs - full) / len,
            ),
          );
        }
      }
      // 4. Shaping cutters (roundovers along L edges).
      const cutters: Solid[] = [];
      for (const op of inputs.def.shaping) {
        if (op.type !== "roundover") continue;
        const r =
          "value" in op.params.size && typeof op.params.size.value === "number"
            ? op.params.size.value
            : 0.25;
        for (const edge of op.edges) {
          const corner: [number, number] = [edge[1] === "+" ? W : 0, edge[3] === "+" ? T : 0];
          const inward: [1 | -1, 1 | -1] = [edge[1] === "+" ? -1 : 1, edge[3] === "+" ? -1 : 1];
          const profile = roundoverProfile(corner, inward, r, SEGMENTS_PER_CIRCLE);
          // Extrude along +Z, then map (X, Y, Z) → (Y, Z, X) so the sweep runs along L.
          const swept = own(k.extrude([profile], L));
          cutters.push(
            own(
              k.tag(
                own(k.transform(swept, [0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1])),
                BENCH_TAG.roundover,
              ),
            ),
          );
        }
      }
      // 5. Joint subtractions, batched with the shaping cutters.
      for (const m of inputs.mortises) cutters.push(boxSolid(m, BENCH_TAG.mortise));
      if (cutters.length) solid = own(k.subtract(solid, cutters));
      // 6. Mesh.
      if (!k.isValid(solid)) throw new Error("invalid solid");
      return k.toMesh(solid);
    } finally {
      k.dispose(...arena);
    }
  }
}
