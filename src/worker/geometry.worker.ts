/// <reference lib="webworker" />
/**
 * Geometry worker [ARCH-11]: owns the manifold-3d WASM kernel. Phase 0 exposes only the spike.
 */
import * as Comlink from "comlink";
import wasmUrl from "manifold-3d/manifold.wasm?url";
import type { Kernel } from "../geometry/kernel/interface.ts";
import { createManifoldKernel } from "../geometry/kernel/manifold.ts";
import { buildLegCorner, type SpikeResult } from "../geometry/spike/legCorner.ts";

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
};

export type GeometryWorkerApi = typeof api;

Comlink.expose(api);
