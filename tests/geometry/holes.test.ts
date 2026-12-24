import { beforeAll, describe, expect, test } from "bun:test";
import { addShaping, updateShaping } from "../../src/commands/partCommands.ts";
import { createModelStore } from "../../src/commands/store.ts";
import { holeCenters, holeProblem, holeSpecs } from "../../src/geometry/holes.ts";
import type { Kernel } from "../../src/geometry/kernel/interface.ts";
import { createManifoldKernel } from "../../src/geometry/kernel/manifold.ts";
import { jointContributions } from "../../src/joints/contributions.ts";
import { createEmptyModel, wrapFile } from "../../src/model/factory.ts";
import { cutList } from "../../src/outputs/cutlist.ts";
import { decodeFile, encodeFile } from "../../src/persistence/codec.ts";
import { GeometryService } from "../../src/worker/service.ts";
import { FLAT, instId, ok, part } from "../fixtures/build.ts";

let kernel: Kernel;
beforeAll(async () => {
  kernel = await createManifoldKernel();
});

function side() {
  const store = createModelStore(createEmptyModel({ units: "in" }));
  part(store, "panel", "Side", [30, 12, 0.75], [0, 0, 0], FLAT);
  const m = store.current();
  const inst = instId(m, "Side");
  const def = m.instances[inst]?.defId ?? "";
  return { store, inst, def };
}

function volume(store: ReturnType<typeof side>["store"], inst: string) {
  const svc = new GeometryService(kernel, jointContributions);
  svc.init(store.current());
  const p = svc.partOf(inst)?.part;
  expect(p?.errors).toEqual([]);
  return p?.volume ?? 0;
}

describe("holes and cutouts [PART-15]", () => {
  test("a row of shelf-pin holes, bored to depth into the inside face", () => {
    const { store, inst, def } = side();
    const before = volume(store, inst);
    const op = {
      type: "hole" as const,
      face: "T+" as const,
      shape: "round" as const,
      at: [6, 1.5] as [number, number],
      size: [0.25, 0.25] as [number, number],
      depth: 0.375,
      repeat: { count: 10, spacing: 1.25, along: "u" as const },
    };
    expect(holeCenters(op).at(-1)).toEqual([6 + 9 * 1.25, 1.5]);
    ok(store.dispatch(addShaping, { def, op }), "holes");
    // Round holes are polygons to the chord tolerance: within 3% of the true circles.
    const pin = Math.PI * 0.125 ** 2 * 0.375;
    expect((before - volume(store, inst)) / (10 * pin)).toBeCloseTo(1, 1);
    expect(before - volume(store, inst)).toBeLessThan(10 * pin);
    // The cut list keeps the blank.
    expect(cutList(store.current())[0]?.length).toBe(30);
  });

  test("a rectangular cutout through, a notch off an edge, a round cord hole", () => {
    const { store, inst, def } = side();
    const before = volume(store, inst);
    ok(
      store.dispatch(addShaping, {
        def,
        op: { type: "hole", face: "T-", shape: "rect", at: [15, 6], size: [4, 2], depth: null },
      }),
      "cutout",
    );
    expect(before - volume(store, inst)).toBeCloseTo(4 * 2 * 0.75, 6);
    // A toe-kick notch at the bottom front corner: half of it runs off the face.
    ok(
      store.dispatch(addShaping, {
        def,
        op: { type: "hole", face: "T+", shape: "rect", at: [0, 0], size: [8, 7], depth: null },
      }),
      "notch",
    );
    expect(before - volume(store, inst)).toBeCloseTo((8 + 4 * 3.5) * 0.75, 6);
    // A cord hole in the end.
    const v0 = volume(store, inst);
    ok(
      store.dispatch(addShaping, {
        def,
        op: {
          type: "hole",
          face: "L+",
          shape: "round",
          at: [9, 0.375],
          size: [0.5, 0.5],
          depth: 2,
        },
      }),
      "cord hole",
    );
    // 2 deep into the end, 1/2 across, centered in the thickness.
    expect((v0 - volume(store, inst)) / (Math.PI * 0.25 ** 2 * 2)).toBeCloseTo(1, 1);
  });

  test("the cutters sit on the face they're bored into", () => {
    const op = {
      type: "hole" as const,
      face: "W-" as const,
      shape: "rect" as const,
      at: [5, 0.375] as [number, number],
      size: [2, 0.25] as [number, number],
      depth: 1,
    };
    const [c] = holeSpecs(op, [30, 12, 0.75]);
    expect(c?.kind).toBe("box");
    if (c?.kind !== "box") return;
    expect(c.min[0]).toBe(4);
    expect(c.max[0]).toBe(6);
    expect(c.min[1]).toBeLessThan(0);
    expect(c.max[1]).toBe(1);
  });

  test("bad holes are refused; edits are checked too", () => {
    const { store, def } = side();
    const off = {
      type: "hole" as const,
      face: "T+" as const,
      shape: "round" as const,
      at: [40, 6] as [number, number],
      size: [1, 1] as [number, number],
      depth: 0.5,
    };
    expect(holeProblem(off, [30, 12, 0.75])).toBe("A hole is off the face.");
    expect(store.dispatch(addShaping, { def, op: off }).ok).toBe(false);
    ok(store.dispatch(addShaping, { def, op: { ...off, at: [10, 6] }, id: "h1" }), "hole");
    expect(store.dispatch(updateShaping, { def, op: "h1", changes: { size: [0, 0] } }).ok).toBe(
      false,
    );
    ok(
      store.dispatch(updateShaping, {
        def,
        op: "h1",
        changes: { repeat: { count: 3, spacing: 2, along: "v" } },
      }),
      "row",
    );
    ok(store.dispatch(updateShaping, { def, op: "h1", changes: { repeat: undefined } }), "no row");
    const h = store.current().definitions[def]?.shaping[0];
    expect(h && "repeat" in h).toBe(false);
  });

  test("a hole survives saving and opening", async () => {
    const { store, def } = side();
    ok(
      store.dispatch(addShaping, {
        def,
        op: { type: "hole", face: "T+", shape: "round", at: [10, 6], size: [1, 1], depth: null },
      }),
      "hole",
    );
    const back = await decodeFile(await encodeFile(wrapFile(store.current()), true));
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(back.file.model.definitions[def]?.shaping[0]).toMatchObject({
      type: "hole",
      depth: null,
    });
  });
});
