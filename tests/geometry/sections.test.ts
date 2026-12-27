import { beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { Vector3 } from "three";
import type { Kernel } from "../../src/geometry/kernel/interface.ts";
import { createManifoldKernel } from "../../src/geometry/kernel/manifold.ts";
import { planeBasis, planeFrame } from "../../src/geometry/sections.ts";
import { jointContributions } from "../../src/joints/contributions.ts";
import { worldBox } from "../../src/model/transforms.ts";
import type { Model } from "../../src/model/types.ts";
import { decodeFile } from "../../src/persistence/codec.ts";
import { GeometryService } from "../../src/worker/service.ts";

// Section caps [VIEW-09] (design §10.8, R-8): exact cut faces from slicing each part's solid.

let kernel: Kernel;
let model: Model;
beforeAll(async () => {
  kernel = await createManifoldKernel();
  const r = await decodeFile(
    readFileSync(new URL("../fixtures/shaker-table.mnwd", import.meta.url)),
  );
  if (!r.ok) throw new Error(r.message);
  model = r.file.model;
});

/** Total area of a cap's triangles. */
function area(positions: Float32Array, indices: Uint32Array): number {
  let sum = 0;
  const p = (i: number) => new Vector3().fromArray(positions, i * 3);
  for (let t = 0; t < indices.length; t += 3) {
    const a = p(indices[t] ?? 0);
    const b = p(indices[t + 1] ?? 0);
    const c = p(indices[t + 2] ?? 0);
    sum += b.sub(a).cross(c.sub(a)).length() / 2;
  }
  return sum;
}

describe("section caps", () => {
  test("the plane frame maps the plane's point to the origin and its normal to +Z", () => {
    const f = planeFrame([0, 1, 0], [1, 2, 3]);
    expect(new Vector3(1, 2, 3).applyMatrix4(f).length()).toBeCloseTo(0);
    const q = new Vector3(1, 7, 3).applyMatrix4(f);
    expect(q.z).toBeCloseTo(5);
    const { u, v } = planeBasis([0, 1, 0]);
    expect(Math.abs(u.dot(new Vector3(0, 1, 0)))).toBeCloseTo(0);
    expect(Math.abs(v.dot(new Vector3(0, 1, 0)))).toBeCloseTo(0);
  });

  test("a level cut through the legs' middle gives each leg its cross-section", () => {
    const svc = new GeometryService(kernel, jointContributions);
    svc.init(model);
    const legs = Object.values(model.instances).filter((i) => /leg/i.test(i.name));
    expect(legs.length).toBe(4);
    const box = worldBox(model, legs[0]?.id ?? "");
    const z = (box.min.z + box.max.z) / 2;
    const ids = Object.keys(model.instances);
    const caps = svc.sectionCaps({ normal: [0, 0, 1], point: [0, 0, z], ids });
    // Only the legs reach that height.
    expect(caps.map((c) => c.instId).sort()).toEqual(legs.map((l) => l.id).sort());
    for (const cap of caps) {
      const b = worldBox(model, cap.instId);
      const size = b.getSize(new Vector3());
      // Tapered legs are smaller than their body box at mid-height, never larger.
      const a = area(cap.positions, cap.indices);
      expect(a).toBeGreaterThan(0);
      expect(a).toBeLessThanOrEqual(size.x * size.y + 1e-6);
      for (let i = 2; i < cap.positions.length; i += 3) expect(cap.positions[i]).toBeCloseTo(z, 4);
      // The outline closes: one segment per point.
      expect(cap.outline.length).toBe(cap.positions.length * 2);
    }
  });

  test("a cut through a whole box part gives exactly its cross-section", () => {
    const svc = new GeometryService(kernel, jointContributions);
    svc.init(model);
    const top = Object.values(model.instances).find((i) => /top/i.test(i.name));
    if (!top) throw new Error("no top");
    const b = worldBox(model, top.id);
    const x = (b.min.x + b.max.x) / 2;
    const [cap] = svc.sectionCaps({ normal: [1, 0, 0], point: [x, 0, 0], ids: [top.id] });
    expect(cap).toBeDefined();
    const size = b.getSize(new Vector3());
    // A rectangle W × T, unless the top is shaped at that spot (it isn't, at its middle).
    expect(
      area(cap?.positions ?? new Float32Array(), cap?.indices ?? new Uint32Array()),
    ).toBeCloseTo(size.y * size.z, 3);
    // Off the part: nothing.
    expect(
      svc.sectionCaps({ normal: [1, 0, 0], point: [b.max.x + 1, 0, 0], ids: [top.id] }),
    ).toEqual([]);
  });
});
