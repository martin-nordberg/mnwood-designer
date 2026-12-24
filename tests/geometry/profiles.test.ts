import { beforeAll, describe, expect, test } from "bun:test";
import type { NewShapingOp } from "../../src/commands/partCommands.ts";
import { addShaping, createPart } from "../../src/commands/partCommands.ts";
import { createModelStore } from "../../src/commands/store.ts";
import type { Kernel } from "../../src/geometry/kernel/interface.ts";
import { createManifoldKernel } from "../../src/geometry/kernel/manifold.ts";
import { cutterProfile, polygonArea } from "../../src/geometry/shaping.ts";
import { jointContributions } from "../../src/joints/contributions.ts";
import { createEmptyModel } from "../../src/model/factory.ts";
import type { EdgeName } from "../../src/model/types.ts";
import { GeometryService } from "../../src/worker/service.ts";

let kernel: Kernel;
beforeAll(async () => {
  kernel = await createManifoldKernel();
});

/** A flat board, L × W × T, with one shaping op; returns the volume it lost and the part. */
function shaped(op: NewShapingOp, size: [number, number, number] = [20, 4, 0.75]) {
  const store = createModelStore(createEmptyModel({ units: "in" }));
  store.dispatch(createPart, {
    kind: "board",
    name: "Board",
    shape: { length: size[0], width: size[1], thickness: size[2] },
    placement: { position: [0, 0, 0], rotation: [0, 0, 0, 1], mirrored: false },
  } as never);
  const inst = Object.values(store.current().instances)[0];
  if (!inst) throw new Error();
  const r = store.dispatch(addShaping, { def: inst.defId, op });
  if (!r.ok) throw new Error(r.error);
  const svc = new GeometryService(kernel, jointContributions);
  svc.init(store.current());
  const part = svc.partOf(inst.id)?.part;
  return { lost: size[0] * size[1] * size[2] - (part?.volume ?? 0), part };
}
const edgeOp = (type: "cove" | "ogee" | "bead" | "bevel", size: number, edge: EdgeName = "W+T+") =>
  ({
    type,
    edges: [edge],
    params: { size: { value: size } },
    stops: { autoAtJoints: false, start: 0, end: 0 },
  }) as NewShapingOp;

// Faceted profiles are a little off the true area: within 1% (2% for small, round ones).
const near = (got: number, want: number, within = 0.01) => {
  expect(got).toBeGreaterThan(want * (1 - within));
  expect(got).toBeLessThan(want * (1 + within));
};

describe("router-bit profiles along an edge [SHAPE-04]", () => {
  test("profiles are counter-clockwise outlines", () => {
    for (const t of ["cove", "ogee", "bead", "bevel", "roundover", "chamfer"] as const)
      expect(polygonArea(cutterProfile(t, 0.25, 0.002, 0.75))).toBeGreaterThan(0);
  });

  test("cove: a quarter circle about the corner", () => {
    const r = shaped(edgeOp("cove", 0.375));
    expect(r.part?.errors).toEqual([]);
    near(r.lost, ((Math.PI * 0.375 ** 2) / 4) * 20);
  });

  test("ogee: a cove into a round, taking exactly half the square", () => {
    const r = shaped(edgeOp("ogee", 0.5));
    expect(r.part?.errors).toEqual([]);
    near(r.lost, (0.5 ** 2 / 2) * 20);
  });

  test("bead: a round with a quirk beside it", () => {
    const r0 = 0.25;
    const r = shaped(edgeOp("bead", r0));
    expect(r.part?.errors).toEqual([]);
    near(r.lost, (r0 ** 2 * (1 - Math.PI / 4) + (r0 / 4) * r0) * 20, 0.02);
  });
});

describe("bevel across the full thickness [SHAPE-05]", () => {
  test("a triangle the thickness tall, `size` in from the face", () => {
    const r = shaped(edgeOp("bevel", 0.2));
    expect(r.part?.errors).toEqual([]);
    near(r.lost, ((0.2 * 0.75) / 2) * 20);
  });

  test("auto: 15° off square", () => {
    const r = shaped({ ...edgeOp("bevel", 0), params: { size: { auto: true } } } as NewShapingOp);
    expect(r.part?.errors).toEqual([]);
    const d = Math.round((0.75 * Math.tan(Math.PI / 12)) / (1 / 32)) / 32;
    near(r.lost, ((d * 0.75) / 2) * 20);
  });
});

describe("raised panel [SHAPE-06]", () => {
  const panel = (style: "bevel" | "cove", B = 1.5, te = 0.25, sh = 0.0625) =>
    ({
      type: "raisedPanel",
      face: "T+",
      style,
      params: { bevel: { value: B }, edge: { value: te }, shoulder: { value: sh } },
    }) as NewShapingOp;
  const [L, W, T] = [16, 10, 0.75];

  test("bevel: the fall all round, mitered at the corners", () => {
    const B = 1.5;
    const te = 0.25;
    const sh = 0.0625;
    const r = shaped(panel("bevel", B, te, sh), [L, W, T]);
    expect(r.part?.errors).toEqual([]);
    // Depth removed at u in from the edge: (T − te) − (T − sh − te)·u/B.
    const a0 = T - te;
    const a1 = T - sh - te;
    const area = a0 * B - (a1 * B) / 2; // per unit of edge length
    const firstMoment = (a0 * B * B) / 2 - (a1 * B * B) / 3; // ∫ u·depth du
    near(r.lost, 2 * (L + W) * area - 8 * firstMoment);
  });

  test("the panel stays full thickness in the field and `edge` thick at its edges", () => {
    const r = shaped(panel("bevel"), [L, W, T]);
    const pos = r.part?.mesh.positions ?? new Float32Array();
    let atEdge = -Infinity;
    let field = -Infinity;
    for (let i = 0; i < pos.length; i += 3) {
      const x = pos[i] ?? 0;
      const z = pos[i + 2] ?? 0;
      if (Math.abs(x) < 1e-6) atEdge = Math.max(atEdge, z);
      if (x > 1.4 && x < L - 1.4) field = Math.max(field, z);
    }
    expect(atEdge).toBeCloseTo(0.25, 6);
    expect(field).toBeCloseTo(T, 6);
  });

  test("cove: concave, so it takes more than the straight bevel", () => {
    const bevel = shaped(panel("bevel"), [L, W, T]);
    const cove = shaped(panel("cove"), [L, W, T]);
    expect(cove.part?.errors).toEqual([]);
    expect(cove.lost).toBeGreaterThan(bevel.lost);
  });

  test("raised on T−: the same panel, upside down", () => {
    const up = shaped(panel("bevel"), [L, W, T]);
    const down = shaped({ ...panel("bevel"), face: "T-" } as NewShapingOp, [L, W, T]);
    expect(down.part?.errors).toEqual([]);
    expect(down.lost).toBeCloseTo(up.lost, 6);
  });

  test("a fall too wide for the panel is reported", () => {
    const r = shaped(panel("bevel", 6), [L, W, T]);
    expect(r.part?.errors.length).toBeGreaterThan(0);
  });

  test("one raised field per part: another replaces it", () => {
    const store = createModelStore(createEmptyModel({ units: "in" }));
    store.dispatch(createPart, {
      kind: "board",
      name: "Panel",
      shape: { length: L, width: W, thickness: T },
      placement: { position: [0, 0, 0], rotation: [0, 0, 0, 1], mirrored: false },
    } as never);
    const def = Object.values(store.current().definitions)[0]?.id ?? "";
    store.dispatch(addShaping, { def, op: panel("bevel") });
    store.dispatch(addShaping, { def, op: panel("cove") });
    const ops = store.current().definitions[def]?.shaping ?? [];
    expect(ops.map((o) => o.type === "raisedPanel" && o.style)).toEqual(["cove"]);
  });
});
