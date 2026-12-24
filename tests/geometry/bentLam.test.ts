import { beforeAll, describe, expect, test } from "bun:test";
import { createPart, setLamination } from "../../src/commands/partCommands.ts";
import { createModelStore } from "../../src/commands/store.ts";
import type { Kernel } from "../../src/geometry/kernel/interface.ts";
import { createManifoldKernel } from "../../src/geometry/kernel/manifold.ts";
import {
  bandPolygon,
  defaultBentLam,
  lamLength,
  lamProblem,
} from "../../src/geometry/parts/bentLam.ts";
import { jointContributions } from "../../src/joints/contributions.ts";
import { createEmptyModel, wrapFile } from "../../src/model/factory.ts";
import type { BentLamShape } from "../../src/model/types.ts";
import { cutList } from "../../src/outputs/cutlist.ts";
import { decodeFile, encodeFile } from "../../src/persistence/codec.ts";
import { GeometryService } from "../../src/worker/service.ts";
import { ok } from "../fixtures/build.ts";

let kernel: Kernel;
beforeAll(async () => {
  kernel = await createManifoldKernel();
});

/** A straight lamination: just a board, 20 × 1 thick × 3 tall. */
const straight: BentLamShape = {
  length: 20,
  width: 1,
  thickness: 3,
  stack: 1,
  plies: 4,
  path: { start: [0, 0.5], segs: [{ kind: "line", to: [1, 0.5] }] },
};

function make(shape: BentLamShape) {
  const store = createModelStore(createEmptyModel({ units: "in" }));
  ok(
    store.dispatch(createPart, {
      kind: "bentLam",
      shape,
      placement: { position: [0, 0, 0], rotation: [0, 0, 0, 1], mirrored: false },
      ids: { def: "d", inst: "i" },
    }),
    "lamination",
  );
  return store;
}
const built = (store: ReturnType<typeof make>) => {
  const svc = new GeometryService(kernel, jointContributions);
  svc.init(store.current());
  return svc.partOf("i")?.part;
};

describe("bent laminations [PART-06]", () => {
  test("a straight one is a board: the band is the stack thick, T tall, the path long", () => {
    const store = make(straight);
    const p = built(store);
    expect(p?.errors).toEqual([]);
    // The path runs from x = 1/2 to 19 1/2 (inside the half-thickness): 19 long.
    expect(lamLength(straight)).toBeCloseTo(19, 9);
    expect(p?.volume).toBeCloseTo(19 * 1 * 3, 6);
  });

  test("the cut list lists the plies: path length × height × stack ÷ plies", () => {
    const store = make(straight);
    const row = cutList(store.current())[0];
    expect(row).toMatchObject({ qty: 4, width: 3, thickness: 0.25 });
    expect(row?.length).toBeCloseTo(19, 9);
    expect(row?.notes).toContain("4-ply bent lamination");
  });

  test("the default bowed apron: a band of constant thickness along the arc, in its plan", async () => {
    const shape = defaultBentLam("in");
    expect(lamProblem(shape)).toBeUndefined();
    const store = make(shape);
    const p = built(store);
    expect(p?.errors).toEqual([]);
    // About centerline length × stack × height.
    const want = lamLength(shape) * shape.stack * shape.thickness;
    expect((p?.volume ?? 0) / want).toBeCloseTo(1, 1);
    const [, max] = p?.bbox ?? [
      [0, 0, 0],
      [0, 0, 0],
    ];
    expect(max[0]).toBeLessThanOrEqual(30 + 1e-4);
    expect(max[1]).toBeLessThanOrEqual(4 + 1e-4);
    const back = await decodeFile(await encodeFile(wrapFile(store.current()), true));
    expect(back.ok).toBe(true);
  });

  test("a band that folds over, a closed path, or a stack thicker than the plan is refused", () => {
    const store = make(defaultBentLam("in"));
    expect(store.dispatch(setLamination, { def: "d", changes: { stack: 5 } }).ok).toBe(false);
    expect(
      store.dispatch(setLamination, {
        def: "d",
        changes: {
          path: {
            start: [0, 0],
            segs: [
              { kind: "line", to: [1, 0] },
              { kind: "line", to: [0, 0] },
            ],
          },
        },
      }).ok,
    ).toBe(false);
    // A hairpin whose legs are closer than the band is thick.
    const tight: BentLamShape = {
      ...defaultBentLam("in"),
      width: 4,
      stack: 0.75,
      path: {
        start: [0, 0],
        segs: [
          { kind: "line", to: [0.5, 1] },
          { kind: "line", to: [0.52, 0] },
        ],
      },
    };
    expect(lamProblem(tight)).toMatch(/corner/);
    // A smooth hairpin tighter than half the stack.
    const hairpin: BentLamShape = {
      ...tight,
      length: 3,
      width: 3,
      stack: 1,
      path: { start: [0, 0], segs: [{ kind: "arc", via: [0.1, 0.1], to: [0.2, 0] }] },
    };
    expect(lamProblem(hairpin)).toMatch(/too tight/);
    expect(
      bandPolygon(
        [
          [0, 0],
          [1, 0],
        ],
        0.5,
      ),
    ).toHaveLength(4);
    ok(store.dispatch(setLamination, { def: "d", changes: { plies: 8 } }), "plies");
  });
});
