import { beforeAll, describe, expect, test } from "bun:test";
import type { Kernel } from "../../src/geometry/kernel/interface.ts";
import { createManifoldKernel } from "../../src/geometry/kernel/manifold.ts";
import {
  buildLegCorner,
  polygonArea,
  roundoverProfile,
  type SpikeResult,
} from "../../src/geometry/spike/legCorner.ts";

let kernel: Kernel;
let result: SpikeResult;

beforeAll(async () => {
  kernel = await createManifoldKernel();
  result = buildLegCorner(kernel);
});

describe("Phase 0 geometry spike: leg corner", () => {
  test("every check passes", () => {
    const failed = result.checks.filter((c) => !c.pass);
    expect(failed).toEqual([]);
    expect(result.checks.length).toBeGreaterThanOrEqual(9);
  });

  test("meshes are well formed", () => {
    for (const part of result.parts) {
      const { positions, indices, tags } = part.mesh;
      expect(indices.length % 3).toBe(0);
      expect(tags.length).toBe(indices.length / 3);
      const vertexCount = positions.length / 3;
      for (const i of indices) expect(i).toBeLessThan(vertexCount);
    }
  });

  test("whole corner evaluates well within the 100 ms edit budget", () => {
    // Report timings; the budget itself is checked on the baseline machine.
    console.log("leg corner timings (ms):", result.timingsMs);
    expect((result.timingsMs.aprons ?? 0) + (result.timingsMs.leg ?? 0)).toBeLessThan(100);
  });

  test("repeated builds do not grow (no leaked intermediates break later runs)", () => {
    for (let i = 0; i < 20; i++) {
      const r = buildLegCorner(kernel);
      expect(r.checks.every((c) => c.pass)).toBe(true);
    }
  });
});

describe("roundover profile", () => {
  test("is counter-clockwise for every corner orientation", () => {
    for (const inward of [
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ] as const) {
      expect(polygonArea(roundoverProfile([0, 0], inward, 0.25, 32))).toBeGreaterThan(0);
    }
  });
});
