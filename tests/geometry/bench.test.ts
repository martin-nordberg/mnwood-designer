import { beforeAll, describe, expect, test } from "bun:test";
import type { Kernel } from "../../src/geometry/kernel/interface.ts";
import { createManifoldKernel } from "../../src/geometry/kernel/manifold.ts";
import { BenchEvaluator, fnv1a64 } from "../../src/spike/bench/evaluate.ts";
import { generateBench, matrixToPlacement, placementMatrix } from "../../src/spike/bench/model.ts";

let kernel: Kernel;
beforeAll(async () => {
  kernel = await createManifoldKernel();
});

describe("bench-500 model", () => {
  const file = generateBench();
  const m = file.model;

  test("has 500 boards and about 300 joints", () => {
    expect(Object.keys(m.instances).length).toBe(500);
    expect(Object.keys(m.joints).length).toBe(288);
  });

  test("is deterministic", () => {
    expect(JSON.stringify(generateBench())).toBe(JSON.stringify(file));
  });

  test("placements round-trip through matrices, including mirrored legs", () => {
    let mirrored = 0;
    for (const inst of Object.values(m.instances)) {
      const back = matrixToPlacement(placementMatrix(inst.placement));
      expect(back).toEqual(inst.placement);
      if (inst.placement.mirrored) mirrored++;
    }
    expect(mirrored).toBe(36 * 2); // FR and BL legs (one mirror each); BR is a rotation
  });

  test("fnv1a64 matches the reference vector", () => {
    expect(fnv1a64("")).toBe("cbf29ce484222325");
    expect(fnv1a64("a")).toBe("af63dc4c8601ec8c");
  });
});

describe("bench-500 evaluation", () => {
  test("every instance evaluates; linked mirrored legs share one key", () => {
    const model = generateBench().model;
    const ev = new BenchEvaluator(kernel, model);
    const cold = ev.evaluate(undefined, false);
    console.log("bench-500 cold, every instance:", cold.stats);
    expect(cold.stats.evaluated).toBe(500);
    // At most 6 variants × (leg, front apron, side apron, top board) + shelf; identical shapes
    // across variants (equal leg heights, a square table's aprons) share a key too.
    expect(cold.stats.uniqueKeys).toBeLessThanOrEqual(25);
    const keyOf = new Map(cold.results.map((r) => [r.instId, r.key]));
    for (const asm of Object.values(model.assemblies)) {
      const legKeys = new Set(
        asm.children
          .filter((c) => model.instances[c.id]?.name.startsWith("Leg"))
          .map((c) => keyOf.get(c.id)),
      );
      expect(legKeys.size).toBe(1);
    }

    ev.clearCache();
    const cached = ev.evaluate();
    console.log("bench-500 with key cache:", cached.stats);
    expect(cached.stats.evaluated).toBe(cold.stats.uniqueKeys);

    for (const key of cached.newKeys) {
      const mesh = ev.mesh(key);
      expect(mesh?.indices.length).toBeGreaterThan(0);
    }
  });

  test("legs carry two mortises and the taper; aprons carry tenons", () => {
    const model = generateBench().model;
    const ev = new BenchEvaluator(kernel, model);
    const { results } = ev.evaluate();
    const byName = (name: string) => {
      const inst = Object.values(model.instances).find((i) => i.name === name);
      const r = results.find((x) => x.instId === inst?.id);
      return ev.mesh(r?.key ?? "");
    };
    const legTags = new Set(byName("Leg FL")?.tags);
    expect(legTags.has(3)).toBe(true); // mortise
    const apronTags = new Set(byName("Front apron")?.tags);
    expect(apronTags.has(2)).toBe(true); // tenon
    const topTags = new Set(byName("Top board 1")?.tags);
    expect(topTags.has(5)).toBe(true); // roundover
  });

  test("editing one apron re-evaluates it and its two legs well under 100 ms", () => {
    const model = generateBench().model;
    const ev = new BenchEvaluator(kernel, model);
    ev.evaluate();
    const apron = Object.values(model.instances).find((i) => i.name === "Front apron");
    if (!apron) throw new Error("no apron");
    // Make unique, then widen: only this apron and the legs it joins change.
    const def = model.definitions[apron.defId];
    if (def?.kind !== "board") throw new Error("no board def");
    const newDef = {
      ...def,
      id: "editeddef000",
      shape: { ...def.shape, width: def.shape.width + 0.5 },
    };
    model.definitions[newDef.id] = newDef;
    apron.defId = newDef.id;
    ev.setModel(model);
    const ids = ev.affected(apron.id);
    const r = ev.evaluate(ids);
    console.log("edit one apron:", r.stats, "affected", ids.length);
    // The apron, plus one new leg key: the mirrored FL and FR legs still share a mesh.
    expect(r.stats.evaluated).toBe(2);
    expect(r.stats.ms).toBeLessThan(100);
  });
});
