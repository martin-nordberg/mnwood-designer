import { beforeAll, describe, expect, test } from "bun:test";
import { demoTable } from "../../src/app/demo.ts";
import { overlappingPairs } from "../../src/collision/broad.ts";
import { moveBy, updateInstances } from "../../src/commands/partCommands.ts";
import { createModelStore } from "../../src/commands/store.ts";
import type { Kernel } from "../../src/geometry/kernel/interface.ts";
import { createManifoldKernel } from "../../src/geometry/kernel/manifold.ts";
import type { Model } from "../../src/model/types.ts";
import { GeometryService } from "../../src/worker/service.ts";

let kernel: Kernel;
beforeAll(async () => {
  kernel = await createManifoldKernel();
});

const id = (m: Model, name: string) =>
  Object.values(m.instances).find((i) => i.name === name)?.id as string;
const names = (m: Model, pairs: { a: string; b: string }[]) =>
  pairs.map((p) => [m.instances[p.a]?.name, m.instances[p.b]?.name].sort().join(" × ")).sort();

describe("broad phase", () => {
  test("sweep and prune finds overlapping boxes, not touching ones", () => {
    const pairs = overlappingPairs(
      [
        { id: "a", min: [0, 0, 0], max: [2, 2, 2] },
        { id: "b", min: [1, 1, 1], max: [3, 3, 3] },
        { id: "c", min: [2, 0, 0], max: [4, 2, 2] }, // touches a
        { id: "d", min: [10, 0, 0], max: [11, 1, 1] },
      ],
      0.001,
    );
    expect(pairs).toEqual([
      ["a", "b"],
      ["b", "c"],
    ]);
  });
});

describe("narrow phase [COLL-01, COLL-04, COLL-08]", () => {
  test("the demo table has no overlaps: touching faces aren't errors", () => {
    const svc = new GeometryService(kernel);
    svc.init(demoTable());
    const r = svc.checkOverlaps();
    expect(r.overlaps).toEqual([]);
    expect(r.pairsTested).toBe(0);
  });

  test("a shelf pushed into a leg overlaps it, with an intersection mesh", () => {
    const store = createModelStore(demoTable());
    const svc = new GeometryService(kernel);
    svc.init(store.current());
    store.onPatches((p) => svc.applyPatches(p));
    const shelf = id(store.current(), "Shelf");
    store.dispatch(moveBy, { insts: [shelf], delta: [-0.5, -0.5, 0] });
    const r = svc.checkOverlaps();
    expect(names(store.current(), r.overlaps)).toEqual(["Leg 1 × Shelf"]);
    const leg1 = r.overlaps.find(
      (o) =>
        store.current().instances[o.a]?.name === "Leg 1" ||
        store.current().instances[o.b]?.name === "Leg 1",
    );
    // 0.5 × 0.5 × 23/32 inside Leg 1's corner.
    expect(leg1?.volume).toBeCloseTo(0.25 * (23 / 32), 6);
    expect(leg1?.mesh.indices.length).toBeGreaterThan(0);
    // Allowed pairs are skipped [COLL-08].
    store.dispatch(updateInstances, { insts: [shelf], changes: {} });
    const leg = id(store.current(), "Leg 1");
    const m = store.current();
    const allowed = {
      ...m,
      instances: {
        ...m.instances,
        [shelf]: { ...(m.instances[shelf] as object), allowOverlapWith: [leg] },
      },
    } as Model;
    svc.init(allowed);
    expect(names(allowed, svc.checkOverlaps().overlaps)).toEqual([]);
  });

  test("only checking some parts", () => {
    const store = createModelStore(demoTable());
    const svc = new GeometryService(kernel);
    const m = store.current();
    svc.init(m);
    store.onPatches((p) => svc.applyPatches(p));
    store.dispatch(moveBy, { insts: [id(m, "Top")], delta: [0, 0, -0.5] });
    store.dispatch(moveBy, { insts: [id(m, "Shelf")], delta: [-0.5, 0, 0] });
    expect(names(store.current(), svc.checkOverlaps([id(m, "Top")]).overlaps)).toEqual([
      "Back apron × Top",
      "Front apron × Top",
      "Leg 1 × Top",
      "Leg 2 × Top",
      "Leg 3 × Top",
      "Leg 4 × Top",
    ]);
  });
});
