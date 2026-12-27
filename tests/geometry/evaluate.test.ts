import { beforeAll, describe, expect, test } from "bun:test";
import { flush } from "solid-js";
import { defineCommand } from "../../src/commands/command.ts";
import { createModelStore } from "../../src/commands/store.ts";
import { createGeometryClient } from "../../src/geometry/client.ts";
import { evalInputs, evaluatePart, evaluationKey } from "../../src/geometry/evaluate.ts";
import type { Kernel } from "../../src/geometry/kernel/interface.ts";
import { createManifoldKernel } from "../../src/geometry/kernel/manifold.ts";
import { faceOfTag } from "../../src/geometry/tags.ts";
import { createEmptyModel } from "../../src/model/factory.ts";
import type { Model, PartDefinition } from "../../src/model/types.ts";
import { GeometryService } from "../../src/worker/service.ts";

let k: Kernel;
beforeAll(async () => {
  k = await createManifoldKernel();
});

const def = (id: string, over: Partial<PartDefinition> = {}): PartDefinition =>
  ({
    id,
    kind: "board",
    shape: { length: 30, width: 4, thickness: 0.75 },
    material: { kind: "species", id: "cherry" },
    grain: "L",
    finish: { kind: "natural" },
    shaping: [],
    notes: "",
    ...over,
  }) as PartDefinition;

function modelWith(defs: PartDefinition[], insts: [string, string][]): Model {
  const m = createEmptyModel();
  for (const d of defs) m.definitions[d.id] = d;
  insts.forEach(([id, defId], i) => {
    m.instances[id] = {
      id,
      defId,
      name: id,
      placement: { position: [i * 10, 0, 0], rotation: [0, 0, 0, 1], mirrored: false },
      visible: true,
      locked: false,
      inCutList: true,
    };
    m.rootItems.push({ kind: "inst", id });
  });
  return m;
}

describe("evaluatePart", () => {
  test("a board blank is a valid box with six named faces and twelve feature edges", () => {
    const m = modelWith([def("d")], [["a", "d"]]);
    const p = evaluatePart(k, evalInputs(m, "a").inputs);
    expect(p.errors).toEqual([]);
    expect(p.volume).toBeCloseTo(30 * 4 * 0.75, 9);
    expect(p.bbox).toEqual([
      [0, 0, 0],
      [30, 4, 0.75],
    ]);
    const faces = new Set([...p.mesh.tags].map((t) => faceOfTag(p.tagTable, t)));
    expect([...faces].sort()).toEqual(["L+", "L-", "T+", "T-", "W+", "W-"]);
    expect(p.edges.length / 6).toBe(12);
    expect(p.overall).toEqual({ L: 30, W: 4, T: 0.75 });
  });

  test("a cylinder runs along L, centered in W and T, faceted within the chord error", () => {
    const m = modelWith(
      [def("c", { kind: "cylinder", shape: { diameter: 1, length: 6 } } as never)],
      [["a", "c"]],
    );
    const p = evaluatePart(k, evalInputs(m, "a").inputs);
    expect(p.bbox[1][0]).toBeCloseTo(6);
    expect(p.bbox[1][1]).toBeCloseTo(1, 2);
    const exact = Math.PI * 0.25 * 6;
    expect(p.volume).toBeLessThan(exact);
    expect(exact - p.volume).toBeLessThan(exact * 0.01);
    expect(new Set(p.mesh.tags).has(7)).toBe(true); // round surface
  });

  test("edge banding extends the panel beyond the banded faces", () => {
    const panel = def("p", {
      kind: "panel",
      shape: {
        length: 24,
        width: 12,
        thickness: 0.75,
        banding: { "W+": { thickness: 0.0625, material: { kind: "species", id: "maple" } } },
      },
    } as never);
    const p = evaluatePart(k, evalInputs(modelWith([panel], [["a", "p"]]), "a").inputs);
    expect(p.bbox[1][1]).toBeCloseTo(12.0625);
  });
});

describe("evaluation keys", () => {
  test("ignore IDs, names and position; change with the shape", () => {
    const m = modelWith(
      [
        def("d1"),
        def("d2"),
        def("d3", { shape: { length: 31, width: 4, thickness: 0.75 } } as never),
      ],
      [
        ["a", "d1"],
        ["b", "d2"],
        ["c", "d3"],
      ],
    );
    const key = (id: string) => evaluationKey(evalInputs(m, id).inputs);
    expect(key("a")).toBe(key("b"));
    expect(key("a")).not.toBe(key("c"));
  });
});

describe("GeometryService", () => {
  const setLength = defineCommand<{ defId: string; length: number }>({
    id: "test.len",
    label: () => "len",
    apply(d, a) {
      const dd = d.definitions[a.defId];
      if (dd && dd.kind === "board") dd.shape.length = a.length;
      return undefined;
    },
  });
  const rename = defineCommand<{ id: string; name: string }>({
    id: "test.rename",
    label: () => "rename",
    apply(d, a) {
      const i = d.instances[a.id];
      if (i) i.name = a.name;
      return undefined;
    },
  });
  const remove = defineCommand<string>({
    id: "test.remove",
    label: () => "remove",
    apply(d, id) {
      delete d.instances[id];
      d.rootItems = d.rootItems.filter((r) => r.id !== id);
      return undefined;
    },
  });

  test("evaluates once per distinct key, tracks dirt from patches, and reports removals", () => {
    const store = createModelStore(
      modelWith(
        [def("d"), def("e")],
        [
          ["a", "d"],
          ["b", "d"],
          ["c", "e"],
        ],
      ),
    );
    const svc = new GeometryService(k);
    store.onPatches((p) => svc.applyPatches(p));
    svc.init(store.current());
    const first = svc.evaluate();
    expect(first.results.length).toBe(3);
    expect(first.stats.evaluated).toBe(1); // all three share a key
    expect(Object.keys(first.parts).length).toBe(1);

    store.dispatch(rename, { id: "a", name: "Side" });
    expect(svc.dirtyCount()).toBe(0); // names don't change geometry

    store.dispatch(setLength, { defId: "d", length: 20 });
    expect(svc.dirtyCount()).toBe(2); // both users of d
    const second = svc.evaluate();
    expect(second.stats.evaluated).toBe(1);
    expect(second.results.find((r) => r.instId === "a")?.key).toBe(
      second.results.find((r) => r.instId === "b")?.key,
    );

    store.undo(); // back to the cached 30" key: no evaluation, nothing resent
    const third = svc.evaluate();
    expect(third.stats).toMatchObject({ evaluated: 0, cached: 2 });
    expect(Object.keys(third.parts).length).toBe(0);

    store.dispatch(remove, "c");
    const fourth = svc.evaluate();
    expect(fourth.results).toEqual([{ instId: "c" }]);
  });

  test("the client keeps per-instance keys and parts current", async () => {
    const store = createModelStore(
      modelWith(
        [def("d")],
        [
          ["a", "d"],
          ["b", "d"],
        ],
      ),
    );
    const svc = new GeometryService(k);
    const api = {
      init: async (m: Model) => svc.init(m),
      applyPatches: async (p: never) => svc.applyPatches(p),
      evaluate: async (ids?: string[]) => svc.evaluate(ids),
      forget: async (keys: string[]) => svc.forget(keys),
      checkOverlaps: async (ids?: string[]) => svc.checkOverlaps(ids),
      viewLines: async (req: Parameters<typeof svc.viewLines>[0]) => svc.viewLines(req),
      sectionCaps: async (req: Parameters<typeof svc.sectionCaps>[0]) => svc.sectionCaps(req),
    };
    const client = createGeometryClient(store, api, { schedule: queueMicrotask });
    await client.idle();
    flush();
    expect(client.instances().size).toBe(2);
    expect(client.partOf("a")?.volume).toBeCloseTo(90);
    store.dispatch(setLength, { defId: "d", length: 10 });
    store.dispatch(setLength, { defId: "d", length: 12 }); // coalesced
    await client.idle();
    flush();
    expect(client.partOf("b")?.volume).toBeCloseTo(36);
    expect(client.lastStats()?.evaluated).toBeLessThanOrEqual(1);
    client.dispose();
  });
});
