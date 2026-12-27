/**
 * The geometry service (design §7.1): a mirror of the model kept current by patches, dirty
 * tracking, evaluation keys and an LRU of evaluated parts. The worker exposes it through Comlink;
 * tests use it directly.
 */

import { applyPatches, enablePatches, type Patch } from "immer";
import { Matrix4 } from "three";
import { type CheckResult, CollisionChecker } from "../collision/narrow.ts";
import {
  type ContributionSource,
  type EvaluatedPart,
  evalInputs,
  evaluatePart,
  evaluationKey,
  noContributions,
} from "../geometry/evaluate.ts";
import type { Kernel } from "../geometry/kernel/interface.ts";
import { type Cap, type CapRequest, SectionCutter } from "../geometry/sections.ts";
import { explodeOffsets } from "../model/explode.ts";
import { worldMatrix } from "../model/transforms.ts";
import type { InstId, JointId, Model } from "../model/types.ts";
import { eps } from "../model/units.ts";
import {
  type HlrPart,
  hiddenLines,
  type ViewBasis,
  type ViewLines,
} from "../outputs/drawing/hlr.ts";
import { affectedInstances } from "./dirty.ts";

enablePatches();

export interface EvalResult {
  instId: InstId;
  /** Absent when the instance was removed. */
  key?: string;
  /** Joint IDs in the order of the key's contributions (tag table "joint" entries). */
  jointIds?: JointId[];
}

export interface ViewRequest {
  view: ViewBasis;
  scope?: InstId[];
  /** Explode factor for exploded-view drawings [OUT-05]. */
  explode?: number;
  /** Draw each part in its own frame (detail views) [OUT-03]. */
  local?: boolean;
}

export interface EvalResponse {
  results: EvalResult[];
  /** Parts for keys the caller hasn't been sent yet. */
  parts: Record<string, EvaluatedPart>;
  stats: { evaluated: number; cached: number; ms: number };
}

export class GeometryService {
  private model: Model | undefined;
  private dirty = new Set<InstId>();
  private readonly cache = new Map<string, EvaluatedPart>();
  private readonly sent = new Set<string>();
  private readonly collisions: CollisionChecker;
  private readonly cutter: SectionCutter;

  constructor(
    private readonly kernel: Kernel,
    private readonly contributions: ContributionSource = noContributions,
  ) {
    this.collisions = new CollisionChecker(kernel);
    this.cutter = new SectionCutter(kernel);
  }

  /** The evaluated part of an instance as the model stands (evaluating it if needed). */
  partOf(instId: InstId): { key: string; part: EvaluatedPart } | undefined {
    const model = this.requireModel();
    if (!model.instances[instId]) return undefined;
    const { inputs } = evalInputs(model, instId, this.contributions);
    const key = evaluationKey(inputs);
    let part = this.cache.get(key);
    if (!part) {
      part = evaluatePart(this.kernel, inputs);
      this.cache.set(key, part);
    }
    return { key, part };
  }

  /**
   * Drawing line work for a view (design §13.2) [OUT-02]: the visible instances in `scope`
   * (default: all), optionally exploded, with hidden lines removed.
   */
  viewLines(req: ViewRequest): ViewLines {
    const model = this.requireModel();
    const ids = (req.scope ?? Object.keys(model.instances)).filter(
      (id) => model.instances[id]?.visible,
    );
    const offsets = req.explode ? explodeOffsets(model, req.explode) : undefined;
    const parts: HlrPart[] = [];
    for (const id of ids) {
      const p = this.partOf(id);
      if (!p) continue;
      const m = req.local ? new Matrix4() : worldMatrix(model, id);
      const o = offsets?.get(id);
      if (o) m.premultiply(new Matrix4().makeTranslation(o[0], o[1], o[2]));
      parts.push({ mesh: p.part.mesh, edges: p.part.edges, matrix: m.elements });
    }
    return hiddenLines(parts, req.view, eps(model.settings.units) / 10);
  }

  /** The cut faces of a section plane through the given parts [VIEW-09] (design §10.8). */
  sectionCaps(req: CapRequest): Cap[] {
    return this.cutter.caps(this.requireModel(), req, (id) => this.partOf(id));
  }

  /** Overlapping pairs among `ids` (default: all) and everything else [COLL-01, COLL-10]. */
  checkOverlaps(ids?: InstId[]): CheckResult {
    return this.collisions.check(this.requireModel(), (id) => this.partOf(id), ids);
  }

  init(model: Model): void {
    this.model = model;
    this.sent.clear();
    this.markAll();
  }

  applyPatches(patches: Patch[]): void {
    const prev = this.requireModel();
    const next = applyPatches(prev, patches);
    this.model = next;
    const affected = affectedInstances(prev, next, patches);
    if (affected === "all") this.markAll(prev);
    else for (const id of affected) this.dirty.add(id);
  }

  /** Evaluate the given instances, or everything dirty. */
  evaluate(ids?: InstId[]): EvalResponse {
    const t0 = performance.now();
    const model = this.requireModel();
    const todo = ids ?? [...this.dirty];
    for (const id of todo) this.dirty.delete(id);
    const results: EvalResult[] = [];
    const parts: Record<string, EvaluatedPart> = {};
    let evaluated = 0;
    let cached = 0;
    for (const instId of todo) {
      if (!model.instances[instId]) {
        results.push({ instId });
        continue;
      }
      const { inputs, jointIds } = evalInputs(model, instId, this.contributions);
      const key = evaluationKey(inputs);
      let part = this.cache.get(key);
      if (part) {
        cached++;
        this.cache.delete(key); // refresh LRU position
      } else {
        part = evaluatePart(this.kernel, inputs);
        evaluated++;
      }
      this.cache.set(key, part);
      if (!this.sent.has(key)) {
        parts[key] = part;
        this.sent.add(key);
      }
      results.push({ instId, key, jointIds });
    }
    this.trim(Object.keys(model.instances).length);
    return { results, parts, stats: { evaluated, cached, ms: performance.now() - t0 } };
  }

  /** The caller dropped these keys; send them again if they come back. */
  forget(keys: string[]): void {
    for (const k of keys) this.sent.delete(k);
  }

  dirtyCount(): number {
    return this.dirty.size;
  }

  current(): Model | undefined {
    return this.model;
  }

  private markAll(prev?: Model): void {
    for (const id of Object.keys(this.requireModel().instances)) this.dirty.add(id);
    if (prev) for (const id of Object.keys(prev.instances)) this.dirty.add(id);
  }

  private trim(instanceCount: number): void {
    const capacity = Math.max(64, instanceCount * 2);
    for (const key of this.cache.keys()) {
      if (this.cache.size <= capacity) break;
      this.cache.delete(key);
    }
  }

  private requireModel(): Model {
    if (!this.model) throw new Error("GeometryService: init() first");
    return this.model;
  }
}
