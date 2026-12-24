import { beforeAll, describe, expect, test } from "bun:test";
import { createPart, setOutline, setSize } from "../../src/commands/partCommands.ts";
import { createModelStore } from "../../src/commands/store.ts";
import type { Kernel } from "../../src/geometry/kernel/interface.ts";
import { createManifoldKernel } from "../../src/geometry/kernel/manifold.ts";
import {
  defaultProfile,
  outlineProblem,
  profilePolygon,
  signedArea2,
} from "../../src/geometry/parts/profile.ts";
import { jointContributions } from "../../src/joints/contributions.ts";
import { createEmptyModel, wrapFile } from "../../src/model/factory.ts";
import type { Curve2D, ProfileShape } from "../../src/model/types.ts";
import { cutList } from "../../src/outputs/cutlist.ts";
import { decodeFile, encodeFile } from "../../src/persistence/codec.ts";
import { GeometryService } from "../../src/worker/service.ts";
import { ok } from "../fixtures/build.ts";

let kernel: Kernel;
beforeAll(async () => {
  kernel = await createManifoldKernel();
});

/** A right triangle, clockwise (it's turned the right way round). */
const triangle: Curve2D = {
  start: [0, 0],
  segs: [
    { kind: "line", to: [0, 1] },
    { kind: "line", to: [1, 0] },
    { kind: "line", to: [0, 0] },
  ],
};

function make(shape: ProfileShape) {
  const store = createModelStore(createEmptyModel({ units: "in" }));
  ok(
    store.dispatch(createPart, {
      kind: "profile",
      shape,
      placement: { position: [0, 0, 0], rotation: [0, 0, 0, 1], mirrored: false },
      ids: { def: "d", inst: "i" },
    }),
    "profile",
  );
  return store;
}
const volume = (store: ReturnType<typeof make>) => {
  const svc = new GeometryService(kernel, jointContributions);
  svc.init(store.current());
  const p = svc.partOf("i")?.part;
  expect(p?.errors).toEqual([]);
  return p?.volume ?? 0;
};

describe("shaped (profile) parts [PART-05]", () => {
  test("the outline is cut through the thickness, and follows the part when it's resized", () => {
    const store = make({ length: 6, width: 4, thickness: 0.75, outline: triangle });
    expect(
      signedArea2(profilePolygon(store.current().definitions.d?.shape as ProfileShape, 0.01)),
    ).toBeGreaterThan(0);
    expect(volume(store)).toBeCloseTo(0.5 * 6 * 4 * 0.75, 9);
    ok(store.dispatch(setSize, { inst: "i", axis: "L", value: 12 }), "longer");
    expect(volume(store)).toBeCloseTo(0.5 * 12 * 4 * 0.75, 9);
    // The cut list shows the blank.
    const row = cutList(store.current())[0];
    expect([row?.length, row?.width, row?.thickness]).toEqual([12, 4, 0.75]);
  });

  test("the default bracket foot builds and round-trips through a file", async () => {
    const store = make(defaultProfile("in"));
    expect(outlineProblem(defaultProfile("in").outline)).toBeUndefined();
    const v = volume(store);
    expect(v).toBeGreaterThan(0.5 * 6 * 5 * 0.75);
    expect(v).toBeLessThan(6 * 5 * 0.75);
    const back = await decodeFile(await encodeFile(wrapFile(store.current()), true));
    expect(back.ok).toBe(true);
  });

  test("outlines must close, stay in the blank and not cross themselves", () => {
    expect(
      outlineProblem({
        start: [0, 0],
        segs: [
          { kind: "line", to: [1, 0] },
          { kind: "line", to: [1, 1] },
          { kind: "line", to: [0, 1] },
        ],
      }),
    ).toMatch(/must close/);
    expect(
      outlineProblem({
        start: [0, 0],
        segs: [
          { kind: "line", to: [1.5, 0] },
          { kind: "line", to: [0, 1] },
          { kind: "line", to: [0, 0] },
        ],
      }),
    ).toMatch(/outside/);
    const bowtie: Curve2D = {
      start: [0, 0],
      segs: [
        { kind: "line", to: [1, 1] },
        { kind: "line", to: [1, 0] },
        { kind: "line", to: [0, 0.5] },
        { kind: "line", to: [0, 0] },
      ],
    };
    expect(outlineProblem(bowtie)).toMatch(/crosses itself/);
    const store = make({ length: 6, width: 4, thickness: 0.75, outline: triangle });
    expect(store.dispatch(setOutline, { def: "d", outline: bowtie }).ok).toBe(false);
  });
});
