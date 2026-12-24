import { beforeAll, describe, expect, test } from "bun:test";
import { createPart, setSize, setTurning } from "../../src/commands/partCommands.ts";
import { createModelStore } from "../../src/commands/store.ts";
import type { Kernel } from "../../src/geometry/kernel/interface.ts";
import { createManifoldKernel } from "../../src/geometry/kernel/manifold.ts";
import { defaultTurned, profileProblem, turnedPolygon } from "../../src/geometry/parts/turned.ts";
import { jointContributions } from "../../src/joints/contributions.ts";
import { createEmptyModel, wrapFile } from "../../src/model/factory.ts";
import { bodySize } from "../../src/model/transforms.ts";
import type { TurnedShape } from "../../src/model/types.ts";
import { cutList } from "../../src/outputs/cutlist.ts";
import { roughList } from "../../src/outputs/roughlist.ts";
import { decodeFile, encodeFile } from "../../src/persistence/codec.ts";
import { GeometryService } from "../../src/worker/service.ts";
import { ok } from "../fixtures/build.ts";

let kernel: Kernel;
beforeAll(async () => {
  kernel = await createManifoldKernel();
});

/** A plain spindle: a cylinder 1/2 the blank between two square ends. */
const spindle = (): TurnedShape => ({
  length: 10,
  diameter: 2,
  squares: [
    { from: 0, to: 2 },
    { from: 8, to: 10 },
  ],
  profile: { start: [0, 0.5], segs: [{ kind: "line", to: [1, 0.5] }] },
});

function make(shape: TurnedShape) {
  const store = createModelStore(createEmptyModel({ units: "in" }));
  ok(
    store.dispatch(createPart, {
      kind: "turned",
      shape,
      placement: { position: [0, 0, 0], rotation: [0, 0, 0, 1], mirrored: false },
      ids: { def: "d", inst: "i" },
    }),
    "turned",
  );
  return store;
}
const part = (store: ReturnType<typeof make>) => {
  const svc = new GeometryService(kernel, jointContributions);
  svc.init(store.current());
  return svc.partOf("i")?.part;
};

describe("turned parts [PART-04]", () => {
  test("the profile is revolved about L; the square sections stay full size", () => {
    const store = make(spindle());
    const p = part(store);
    expect(p?.errors).toEqual([]);
    // Two 2 × 2 × 2 squares + a ⌀1 × 6 cylinder (a polygon, a little under).
    const want = 2 * 8 + Math.PI * 0.25 * 6;
    expect((p?.volume ?? 0) / want).toBeCloseTo(1, 2);
    expect(p?.volume ?? 0).toBeLessThan(want);
    expect(bodySize(store.current().definitions.d as never)).toEqual([10, 2, 2]);
  });

  test("resizing keeps the profile in proportion and the squares where they were", () => {
    const store = make(spindle());
    ok(store.dispatch(setSize, { inst: "i", axis: "W", value: 3 }), "blank");
    ok(store.dispatch(setSize, { inst: "i", axis: "L", value: 12 }), "length");
    const def = store.current().definitions.d;
    expect(bodySize(def as never)).toEqual([12, 3, 3]);
    const p = part(store);
    // Squares now 2 + 2 of 3 × 3 (the second stops at 10), turned ⌀1.5 over the rest.
    const want = 2 * 9 + 2 * 9 + Math.PI * 0.75 ** 2 * 8;
    expect((p?.volume ?? 0) / want).toBeCloseTo(1, 2);
  });

  test("profiles must run end to end, not double back, and stay inside the blank", () => {
    expect(profileProblem(defaultTurned("in").profile)).toBeUndefined();
    expect(profileProblem(defaultTurned("mm").profile)).toBeUndefined();
    expect(profileProblem({ start: [0.1, 0.5], segs: [{ kind: "line", to: [1, 0.5] }] })).toMatch(
      /end of the part to the other/,
    );
    expect(
      profileProblem({
        start: [0, 0.5],
        segs: [
          { kind: "line", to: [0.6, 0.5] },
          { kind: "line", to: [0.4, 0.6] },
          { kind: "line", to: [1, 0.5] },
        ],
      }),
    ).toMatch(/double back/);
    expect(profileProblem({ start: [0, 1.2], segs: [{ kind: "line", to: [1, 0.5] }] })).toMatch(
      /wider than its blank/,
    );
    const store = make(spindle());
    expect(
      store.dispatch(setTurning, {
        def: "d",
        changes: { profile: { start: [0, 2], segs: [{ kind: "line", to: [1, 1] }] } },
      }).ok,
    ).toBe(false);
    expect(
      store.dispatch(setTurning, { def: "d", changes: { squares: [{ from: 3, to: 1 }] } }).ok,
    ).toBe(false);
  });

  test("the default leg builds; the cut list and rough list show its square blank", async () => {
    const store = make(defaultTurned("in"));
    const p = part(store);
    expect(p?.errors).toEqual([]);
    expect(turnedPolygon(defaultTurned("in"), 0.01)[0]).toEqual([0, 0]);
    const row = cutList(store.current())[0];
    expect([row?.length, row?.width, row?.thickness, row?.round]).toEqual([28, 1.75, 1.75, false]);
    expect(roughList(store.current()).rows[0]?.note).toBe("Square turning blank");
    const back = await decodeFile(await encodeFile(wrapFile(store.current()), true));
    expect(back.ok).toBe(true);
  });
});
