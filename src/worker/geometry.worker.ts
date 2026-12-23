/// <reference lib="webworker" />
/**
 * Geometry worker [ARCH-11]: owns the manifold-3d WASM kernel. Phase 0 exposes only the spike.
 */
import * as Comlink from "comlink";
import wasmUrl from "manifold-3d/manifold.wasm?url";
import type { Kernel } from "../geometry/kernel/interface.ts";
import { createManifoldKernel } from "../geometry/kernel/manifold.ts";
import { buildLegCorner, type SpikeResult } from "../geometry/spike/legCorner.ts";
import { BenchEvaluator, type EvalStats, type InstanceEval } from "../spike/bench/evaluate.ts";
import type { BenchModel } from "../spike/bench/model.ts";

let bench: BenchEvaluator | undefined;
let kernelPromise: Promise<Kernel> | undefined;
const kernel = () => {
  kernelPromise ??= createManifoldKernel({ wasmUrl });
  return kernelPromise;
};

export interface SpikeRun extends SpikeResult {
  /** Time to load and initialize the WASM module (first call only, else 0). */
  initMs: number;
}

const api = {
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

  /** Load a bench model and evaluate every instance (plan task 0.7). */
  async benchLoad(model: BenchModel, useCache: boolean): Promise<BenchResult> {
    const k = await kernel();
    bench = new BenchEvaluator(k, model);
    const r = bench.evaluate(undefined, useCache);
    return withMeshes(bench, r);
  },

  /** Widen one instance by `delta` (making it unique) and re-evaluate what it touches. */
  benchEdit(instId: string, delta: number): BenchResult {
    if (!bench) throw new Error("bench not loaded");
    const r = bench.editWidth(instId, delta);
    return withMeshes(bench, r);
  },
};

interface BenchResult {
  results: InstanceEval[];
  stats: EvalStats;
  /** Meshes for keys the main thread hasn't seen; typed arrays are transferred. */
  meshes: Record<string, { positions: Float32Array; indices: Uint32Array; tags: Uint16Array }>;
}

function withMeshes(
  ev: BenchEvaluator,
  r: { results: InstanceEval[]; stats: EvalStats; newKeys: string[] },
) {
  const meshes: BenchResult["meshes"] = {};
  const buffers: ArrayBuffer[] = [];
  for (const key of r.newKeys) {
    const m = ev.mesh(key);
    if (!m) continue;
    // Copy, so the worker's cache keeps its own arrays after the transfer.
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

export type { BenchResult };

export type GeometryWorkerApi = typeof api;

Comlink.expose(api);
