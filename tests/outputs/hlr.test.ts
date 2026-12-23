import { beforeAll, describe, expect, test } from "bun:test";
import { demoTable } from "../../src/app/demo.ts";
import { createPart } from "../../src/commands/partCommands.ts";
import { createModelStore } from "../../src/commands/store.ts";
import type { Kernel } from "../../src/geometry/kernel/interface.ts";
import { createManifoldKernel } from "../../src/geometry/kernel/manifold.ts";
import { jointContributions } from "../../src/joints/contributions.ts";
import { createEmptyModel } from "../../src/model/factory.ts";
import type { Model } from "../../src/model/types.ts";
import type { Polyline, V3, ViewBasis } from "../../src/outputs/drawing/hlr.ts";
import { viewBasis } from "../../src/render/views.ts";
import { GeometryService } from "../../src/worker/service.ts";

let kernel: Kernel;
beforeAll(async () => {
  kernel = await createManifoldKernel();
});

const basisOf = (v: "front" | "top" | "right" | "iso"): ViewBasis => {
  const b = viewBasis(v);
  return {
    right: b.right.toArray() as V3,
    up: b.up.toArray() as V3,
    dir: b.dir.toArray() as V3,
  };
};

function lines(model: Model, view: "front" | "top" | "right" | "iso", explode?: number) {
  const svc = new GeometryService(kernel, jointContributions);
  svc.init(model);
  return svc.viewLines({ view: basisOf(view), explode });
}

const len = (l: Polyline) =>
  Math.hypot((l.points[2] ?? 0) - (l.points[0] ?? 0), (l.points[3] ?? 0) - (l.points[1] ?? 0));
const total = (ls: Polyline[], visible: boolean) =>
  ls.filter((l) => l.visible === visible).reduce((s, l) => s + len(l), 0);

function boxes(list: { pos: V3; size: V3 }[], kind: "board" | "cylinder" = "board") {
  const m = createEmptyModel({ units: "in" });
  const store = createModelStore(m);
  for (const [i, b] of list.entries())
    store.dispatch(createPart, {
      kind,
      name: `P${i}`,
      shape:
        kind === "board"
          ? { length: b.size[0], width: b.size[1], thickness: b.size[2] }
          : { diameter: b.size[1], length: b.size[0] },
      placement: { position: b.pos, rotation: [0, 0, 0, 1], mirrored: false },
    } as never);
  return store.current();
}

describe("hidden-line removal [OUT-02, design §13.2]", () => {
  test("a box from the front: its outline, all visible, joined into 4 lines", () => {
    const r = lines(boxes([{ pos: [0, 0, 0], size: [10, 4, 2] }]), "front");
    const vis = r.lines.filter((l) => l.visible);
    expect(r.lines.filter((l) => !l.visible)).toHaveLength(0);
    expect(vis).toHaveLength(4);
    expect(total(vis, true)).toBeCloseTo(2 * (10 + 2), 6);
    expect(r.bounds[2] - r.bounds[0]).toBeCloseTo(10, 6);
    expect(r.bounds[3] - r.bounds[1]).toBeCloseTo(2, 6);
  });

  test("a box from iso: 9 visible edges, 3 hidden", () => {
    const r = lines(boxes([{ pos: [0, 0, 0], size: [3, 3, 3] }]), "iso");
    expect(r.lines.filter((l) => l.visible)).toHaveLength(9);
    expect(r.lines.filter((l) => !l.visible)).toHaveLength(3);
  });

  test("a box behind another: the covered part of its outline is hidden, split at the front box's edge", () => {
    // Front box x 0..4, z 0..4 at y 0..1; rear box x 2..8, z 0..2 at y 3..4 (behind, seen from the front).
    const r = lines(
      boxes([
        { pos: [0, 0, 0], size: [4, 1, 4] },
        { pos: [2, 3, 0], size: [6, 1, 2] },
      ]),
      "front",
    );
    // Rear box's outline: 2 × 6 + 2 × 2 = 16. Its top for x 2..4 and its left end are hidden; its
    // bottom there lies on the front box's bottom edge, which is visible (drawn once).
    expect(total(r.lines, false)).toBeCloseTo(2 + 2, 6);
    expect(total(r.lines, true)).toBeCloseTo(16 + 16 - 6, 6);
  });

  test("a cylinder from the side: silhouettes outline it", () => {
    const r = lines(boxes([{ pos: [0, 0, 0], size: [10, 2, 2] }], "cylinder"), "front");
    const long = r.lines.filter((l) => l.visible && len(l) > 9.9);
    expect(long).toHaveLength(2);
  });

  test("the demo table: from the top, the top hides the base; the explode spreads it out", () => {
    const m = demoTable();
    const top = lines(m, "top");
    // The legs, aprons and shelf are all under the top.
    expect(total(top.lines, false)).toBeGreaterThan(4 * 4 * 1.75);
    expect(total(top.lines, true)).toBeCloseTo(2 * (22 + 18), 6);
    const r = lines(m, "iso");
    const exploded = lines(m, "iso", 0.6);
    const area = (b: number[]) => ((b[2] ?? 0) - (b[0] ?? 0)) * ((b[3] ?? 0) - (b[1] ?? 0));
    expect(area(exploded.bounds)).toBeGreaterThan(area(r.bounds) * 1.5);
  });
});
