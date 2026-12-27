/// <reference lib="webworker" />
/**
 * Geometry worker [ARCH-11]: owns the manifold-3d kernel and the GeometryService (design §7.1).
 */

import * as Comlink from "comlink";
import type { Patch } from "immer";
import wasmUrl from "manifold-3d/manifold.wasm?url";
import type { CheckResult } from "../collision/narrow.ts";
import type { EvaluatedPart } from "../geometry/evaluate.ts";
import type { Kernel } from "../geometry/kernel/interface.ts";
import { createManifoldKernel } from "../geometry/kernel/manifold.ts";
import type { Cap, CapRequest } from "../geometry/sections.ts";
import { buildLegCorner, type SpikeResult } from "../geometry/spike/legCorner.ts";
import { jointContributions } from "../joints/contributions.ts";
import type { InstId, Model } from "../model/types.ts";
import type { ViewLines } from "../outputs/drawing/hlr.ts";
import { BenchEvaluator, type EvalStats, type InstanceEval } from "../spike/bench/evaluate.ts";
import type { BenchModel } from "../spike/bench/model.ts";
import { type EvalResponse, GeometryService, type ViewRequest } from "./service.ts";

let kernelPromise: Promise<Kernel> | undefined;
const kernel = () => {
  kernelPromise ??= createManifoldKernel({ wasmUrl });
  return kernelPromise;
};
let servicePromise: Promise<GeometryService> | undefined;
const service = () => {
  servicePromise ??= kernel().then((k) => new GeometryService(k, jointContributions));
  return servicePromise;
};
let bench: BenchEvaluator | undefined;

/** Copy a cached part's arrays so they can be transferred (the cache keeps its own). */
function transferable(parts: Record<string, EvaluatedPart>): {
  parts: Record<string, EvaluatedPart>;
  buffers: ArrayBuffer[];
} {
  const out: Record<string, EvaluatedPart> = {};
  const buffers: ArrayBuffer[] = [];
  for (const [key, p] of Object.entries(parts)) {
    const mesh = {
      positions: p.mesh.positions.slice(),
      indices: p.mesh.indices.slice(),
      tags: p.mesh.tags.slice(),
    };
    const edges = p.edges.slice();
    out[key] = { ...p, mesh, edges };
    buffers.push(mesh.positions.buffer, mesh.indices.buffer, mesh.tags.buffer, edges.buffer);
  }
  return { parts: out, buffers };
}

export interface SpikeRun extends SpikeResult {
  initMs: number;
}

interface BenchResult {
  results: InstanceEval[];
  stats: EvalStats;
  meshes: Record<string, { positions: Float32Array; indices: Uint32Array; tags: Uint16Array }>;
}

const api = {
  async init(model: Model): Promise<void> {
    (await service()).init(model);
  },
  async applyPatches(patches: Patch[]): Promise<void> {
    (await service()).applyPatches(patches);
  },
  async evaluate(ids?: InstId[]): Promise<EvalResponse> {
    const r = (await service()).evaluate(ids);
    const { parts, buffers } = transferable(r.parts);
    return Comlink.transfer({ ...r, parts }, buffers);
  },
  async forget(keys: string[]): Promise<void> {
    (await service()).forget(keys);
  },
  async viewLines(req: ViewRequest): Promise<ViewLines> {
    return (await service()).viewLines(req);
  },

  async sectionCaps(req: CapRequest): Promise<Cap[]> {
    const caps = (await service()).sectionCaps(req);
    const buffers = caps.flatMap((c) => [c.positions.buffer, c.indices.buffer, c.outline.buffer]);
    return Comlink.transfer(caps, buffers as ArrayBuffer[]);
  },

  async checkOverlaps(ids?: InstId[]): Promise<CheckResult> {
    const r = (await service()).checkOverlaps(ids);
    const buffers = r.overlaps.flatMap((o) => [o.mesh.positions.buffer, o.mesh.indices.buffer]);
    return Comlink.transfer(r, buffers as ArrayBuffer[]);
  },

  // ---- Phase 0 spikes ----
  async legCorner(): Promise<SpikeRun> {
    const t0 = performance.now();
    const first = !kernelPromise;
    const k = await kernel();
    const initMs = first ? performance.now() - t0 : 0;
    const result = buildLegCorner(k);
    const buffers = result.parts.flatMap((p) => [
      p.mesh.positions.buffer,
      p.mesh.indices.buffer,
      p.mesh.tags.buffer,
    ]);
    return Comlink.transfer({ ...result, initMs }, buffers as ArrayBuffer[]);
  },
  async benchLoad(model: BenchModel, useCache: boolean): Promise<BenchResult> {
    const k = await kernel();
    bench = new BenchEvaluator(k, model);
    return withMeshes(bench, bench.evaluate(undefined, useCache));
  },
  benchEdit(instId: string, delta: number): BenchResult {
    if (!bench) throw new Error("bench not loaded");
    return withMeshes(bench, bench.editWidth(instId, delta));
  },
};

function withMeshes(
  ev: BenchEvaluator,
  r: { results: InstanceEval[]; stats: EvalStats; newKeys: string[] },
) {
  const meshes: BenchResult["meshes"] = {};
  const buffers: ArrayBuffer[] = [];
  for (const key of r.newKeys) {
    const m = ev.mesh(key);
    if (!m) continue;
    const copy = {
      positions: m.positions.slice(),
      indices: m.indices.slice(),
      tags: m.tags.slice(),
    };
    meshes[key] = copy;
    buffers.push(copy.positions.buffer, copy.indices.buffer, copy.tags.buffer);
  }
  return Comlink.transfer({ results: r.results, stats: r.stats, meshes }, buffers);
}

export type GeometryWorkerApi = typeof api;
export type { BenchResult };

Comlink.expose(api);
