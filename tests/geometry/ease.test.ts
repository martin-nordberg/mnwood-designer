import { beforeAll, describe, expect, test } from "bun:test";
import { demoTable } from "../../src/app/demo.ts";
import { CHORD_ERROR, evalInputs, evaluatePart, withEase } from "../../src/geometry/evaluate.ts";
import type { Kernel } from "../../src/geometry/kernel/interface.ts";
import { createManifoldKernel } from "../../src/geometry/kernel/manifold.ts";
import { jointContributions } from "../../src/joints/contributions.ts";

let kernel: Kernel;
beforeAll(async () => {
  kernel = await createManifoldKernel();
});

const auto = { autoAtJoints: true, clearance: 0 } as const;

describe("ease edges [SHAPE-11]", () => {
  test("a chamfer on every edge other ops leave alone, capped at a third of the smallest size", () => {
    expect(withEase([], 0, [10, 2, 1])).toEqual([]);
    const all = withEase([], 1 / 32, [10, 2, 1]);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({
      type: "chamfer",
      params: { size: { value: 1 / 32 } },
      stops: auto,
    });
    expect(all[0] && "edges" in all[0] ? all[0].edges : []).toHaveLength(12);
    const round = {
      type: "roundover" as const,
      edges: ["W+T+" as const],
      params: { size: { value: 0.25 } },
      stops: auto,
    };
    const some = withEase([round], 1 / 32, [10, 2, 1]);
    const ease = some[1];
    expect(ease && "edges" in ease ? ease.edges : []).toHaveLength(11);
    const thin = withEase([], 1, [10, 2, 0.3])[0];
    const thinSize =
      thin && "params" in thin && "size" in thin.params ? thin.params.size : undefined;
    expect(thinSize && "value" in thinSize ? Number(thinSize.value) : 0).toBeCloseTo(0.1, 9);
  });

  test("an eased board loses r²/2 per unit of edge length, less the corners", () => {
    const r = 1 / 16;
    const part = { kind: "board" as const, shape: { length: 10, width: 2, thickness: 1 } };
    const plain = evaluatePart(kernel, {
      part: { ...part, shaping: [] },
      contributions: [],
      chordError: CHORD_ERROR.in,
    });
    const eased = evaluatePart(kernel, {
      part: { ...part, shaping: withEase([], r, [10, 2, 1]) },
      contributions: [],
      chordError: CHORD_ERROR.in,
    });
    expect(eased.errors).toEqual([]);
    const edgeLength = 4 * (10 + 2 + 1);
    const removed = plain.volume - eased.volume;
    expect(removed / ((r * r * edgeLength) / 2)).toBeCloseTo(1, 1);
  });

  test("model-wide, with a part's own setting taking precedence; the evaluation key changes", () => {
    const m = structuredClone(demoTable());
    const top = Object.values(m.instances).find((i) => i.name === "Top");
    const leg = Object.values(m.instances).find((i) => i.name === "Leg 1");
    if (!top || !leg) throw new Error("demo");
    const shaping = (id: string) => evalInputs(m, id, jointContributions).inputs.part.shaping;
    expect(shaping(top.id)).toHaveLength(0);
    m.settings.easeEdges = 1 / 32;
    expect(shaping(top.id)).toHaveLength(1);
    const def = m.definitions[top.defId];
    if (!def) throw new Error("demo");
    def.ease = 0;
    expect(shaping(top.id)).toHaveLength(0);
    expect(shaping(leg.id)).toHaveLength(1);
  });
});

describe("ease edges re-evaluate [SHAPE-11]", () => {
  test("changing the model's ease marks every part dirty; a part's own ease marks its copies", async () => {
    const { affectedInstances } = await import("../../src/worker/dirty.ts");
    const { createModelStore } = await import("../../src/commands/store.ts");
    const { setSettings } = await import("../../src/commands/modelCommands.ts");
    const { updateDefinitions } = await import("../../src/commands/partCommands.ts");
    const store = createModelStore(demoTable());
    let patches: Parameters<typeof affectedInstances>[2] = [];
    store.onPatches((p) => {
      patches = p;
    });
    const affected = (run: () => void) => {
      const prev = store.current();
      run();
      return affectedInstances(prev, store.current(), patches);
    };
    expect(affected(() => store.dispatch(setSettings, { easeEdges: 1 / 32 }))).toBe("all");
    const leg = Object.values(store.current().instances).find((i) => i.name === "Leg 1");
    if (!leg) throw new Error("demo");
    const some = affected(() =>
      store.dispatch(updateDefinitions, { defs: [leg.defId], changes: { ease: 0 } }),
    );
    expect(some === "all" ? 0 : some.size).toBeGreaterThanOrEqual(4);
  });
});
