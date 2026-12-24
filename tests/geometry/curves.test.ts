import { beforeAll, describe, expect, test } from "bun:test";
import { addShaping, createPart } from "../../src/commands/partCommands.ts";
import { createModelStore } from "../../src/commands/store.ts";
import {
  arcPoints,
  circleThrough,
  curveHandles,
  fairCurve,
  fairPoints,
  flattenCurve,
  moveHandle,
} from "../../src/geometry/curves/curves.ts";
import type { Kernel } from "../../src/geometry/kernel/interface.ts";
import { createManifoldKernel } from "../../src/geometry/kernel/manifold.ts";
import { jointContributions } from "../../src/joints/contributions.ts";
import { createEmptyModel, wrapFile } from "../../src/model/factory.ts";
import { validateFile } from "../../src/model/schema.ts";
import type { ArcFace, Curve2D, Model, Vec2 } from "../../src/model/types.ts";
import { defaultArc } from "../../src/tools/shape.tsx";
import { GeometryService } from "../../src/worker/service.ts";

let kernel: Kernel;
beforeAll(async () => {
  kernel = await createManifoldKernel();
});

const ERR = 0.002;
const dist = (a: readonly number[], b: readonly number[]) =>
  Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[1] ?? 0) - (b[1] ?? 0));

describe("3-point arcs [PART-05]", () => {
  test("the circle through three points", () => {
    const c = circleThrough([0, 0], [1, 1], [2, 0]);
    expect(c?.center[0]).toBeCloseTo(1, 12);
    expect(c?.center[1]).toBeCloseTo(0, 12);
    expect(c?.radius).toBeCloseTo(1, 12);
    expect(circleThrough([0, 0], [1, 1], [2, 2])).toBeUndefined();
  });

  test("the arc ends at its end, stays on the circle, and every chord is within the error", () => {
    const pts = arcPoints([0, 0], [8, 1], [16, 0], ERR);
    expect(pts.at(-1)).toEqual([16, 0]);
    const c = circleThrough([0, 0], [8, 1], [16, 0]);
    if (!c) throw new Error();
    let prev: Vec2 = [0, 0];
    for (const p of pts) {
      expect(dist(p, c.center)).toBeCloseTo(c.radius, 9);
      // The sagitta of each chord: radius minus the distance to the chord's middle.
      const midChord: Vec2 = [(p[0] + prev[0]) / 2, (p[1] + prev[1]) / 2];
      expect(c.radius - dist(midChord, c.center)).toBeLessThanOrEqual(ERR + 1e-9);
      prev = p;
    }
    // It bulges toward the middle point (y > 0), not the other way round.
    expect(Math.max(...pts.map((p) => p[1]))).toBeCloseTo(1, 2);
  });

  test("a middle point beyond the ends gives the long way round", () => {
    const pts = arcPoints([1, 0], [0, -1], [0, 1], ERR);
    // From (1, 0) clockwise through (0, −1) and (−1, 0) to (0, 1): three quarters of a turn.
    expect(Math.min(...pts.map((p) => p[0]))).toBeCloseTo(-1, 2);
  });

  test("three points in a line make a straight segment", () => {
    expect(arcPoints([0, 0], [1, 0], [2, 0], ERR)).toEqual([[2, 0]]);
  });
});

describe("fair curves [PART-05]", () => {
  test("pass through every point; straight through points in a line", () => {
    const pts: Vec2[] = [
      [0, 0],
      [3, 1.5],
      [6, 2],
      [10, 0],
    ];
    const f = fairCurve(pts);
    expect(dist(f(0), pts[0] as Vec2)).toBeLessThan(1e-9);
    expect(dist(f(1), pts[3] as Vec2)).toBeLessThan(1e-9);
    const flat = fairPoints(pts, ERR);
    for (const p of pts.slice(1))
      expect(Math.min(...flat.map((q) => dist(p, q)))).toBeLessThan(1e-9);
    const line = fairPoints(
      [
        [0, 0],
        [1, 1],
        [3, 3],
      ],
      ERR,
    );
    for (const p of line) expect(p[0]).toBeCloseTo(p[1], 9);
  });

  test("symmetric points make a symmetric curve, with no wiggles (one high point)", () => {
    const pts: Vec2[] = [
      [0, 0],
      [4, 1.5],
      [8, 2],
      [12, 1.5],
      [16, 0],
    ];
    const flat = [pts[0] as Vec2, ...fairPoints(pts, ERR)];
    const top = flat.reduce((a, b) => (b[1] > a[1] ? b : a));
    expect(top[0]).toBeCloseTo(8, 1);
    // Rising then falling: y increases to the top and decreases after.
    const i = flat.indexOf(top);
    for (let k = 1; k <= i; k++)
      expect((flat[k] as Vec2)[1]).toBeGreaterThanOrEqual((flat[k - 1] as Vec2)[1] - 1e-9);
    for (let k = i + 1; k < flat.length; k++)
      expect((flat[k] as Vec2)[1]).toBeLessThanOrEqual((flat[k - 1] as Vec2)[1] + 1e-9);
  });
});

describe("curves of segments", () => {
  const curve: Curve2D = {
    start: [0, 0],
    segs: [
      { kind: "line", to: [2, 1] },
      { kind: "arc", via: [5, 2], to: [8, 1] },
      { kind: "fair", via: [[9, 0.5]], to: [10, 0] },
    ],
  };
  test("flattened from the start through every segment's end", () => {
    const pts = flattenCurve(curve, ERR);
    expect(pts[0]).toEqual([0, 0]);
    expect(pts[1]).toEqual([2, 1]);
    expect(pts).toContainEqual([8, 1]);
    expect(pts.at(-1)).toEqual([10, 0]);
  });
  test("handles, in order; moving one moves only it", () => {
    expect(curveHandles(curve)).toEqual([
      [0, 0],
      [2, 1],
      [5, 2],
      [8, 1],
      [9, 0.5],
      [10, 0],
    ]);
    const moved = moveHandle(curve, 4, [9, 0.75]);
    expect(curveHandles(moved)[4]).toEqual([9, 0.75]);
    expect(curveHandles(curve)[4]).toEqual([9, 0.5]);
    expect(curveHandles(moveHandle(curve, 2, [5, 3]))[2]).toEqual([5, 3]);
  });
});

function apron(face: ArcFace, curve?: Curve2D) {
  const m = createEmptyModel({ units: "in" });
  const store = createModelStore(m);
  store.dispatch(createPart, {
    kind: "board",
    name: "Apron",
    shape: { length: 20, width: 4, thickness: 0.75 },
    placement: {
      position: [0, 0, 0],
      rotation: [Math.SQRT1_2, 0, 0, Math.SQRT1_2],
      mirrored: false,
    },
  } as never);
  const inst = Object.values(store.current().instances)[0];
  if (!inst) throw new Error();
  const op = defaultArc(store.current(), inst.id, face);
  if (curve && op.type === "arc") op.curve = curve;
  const r = store.dispatch(addShaping, { def: inst.defId, op });
  if (!r.ok) throw new Error(r.error);
  const svc = new GeometryService(kernel, jointContributions);
  svc.init(store.current());
  return { part: svc.partOf(inst.id)?.part, model: store.current() as Model };
}

describe("arcs cut from an edge [SHAPE-07]", () => {
  const arc: Curve2D = { start: [2, 0], segs: [{ kind: "arc", via: [10, 1], to: [18, 0] }] };
  // A circular segment with a 16″ chord and a 1″ rise: R = 32.5.
  const R = 32.5;
  const theta = 2 * Math.asin(8 / R);
  const segment = ((R * R) / 2) * (theta - Math.sin(theta));

  test("the segment between the arc and the edge is cut away, through the thickness", () => {
    for (const face of ["W-", "W+"] as const) {
      const { part } = apron(face, arc);
      expect(part?.errors).toEqual([]);
      // Faceted within the chord error: short by at most about ⅔ × error × arc length.
      const cut = 20 * 4 * 0.75 - (part?.volume ?? 0);
      expect(cut).toBeLessThanOrEqual(segment * 0.75 + 1e-6);
      expect(cut).toBeGreaterThan((segment - (2 / 3) * ERR * 16.3) * 0.75);
    }
  });

  test("cut from W−, the part's W− side is arched; from W+, its W+ side", () => {
    const low = apron("W-", arc).part;
    const high = apron("W+", arc).part;
    const yAtMiddle = (p: typeof low, pick: (a: number, b: number) => number) => {
      const pos = p?.mesh.positions ?? new Float32Array();
      let best = pick === Math.min ? Infinity : -Infinity;
      for (let i = 0; i < pos.length; i += 3)
        if (Math.abs((pos[i] ?? 0) - 10) < 1) best = pick(best, pos[i + 1] ?? 0);
      return best;
    };
    expect(yAtMiddle(low, Math.min)).toBeCloseTo(1, 1);
    expect(yAtMiddle(high, Math.max)).toBeCloseTo(3, 1);
  });

  test("a default arc on a new op: a tenth in from each end, a quarter of the width deep", () => {
    const { part, model } = apron("W-");
    expect(part?.errors).toEqual([]);
    const op = Object.values(model.definitions)[0]?.shaping[0];
    expect(op?.type === "arc" && op.curve).toEqual({
      start: [2, 0],
      segs: [{ kind: "arc", via: [10, 1], to: [18, 0] }],
    });
  });

  test("an arc that would cut the part in two is refused by the evaluator", () => {
    const deep: Curve2D = { start: [2, 0], segs: [{ kind: "arc", via: [10, 4.5], to: [18, 0] }] };
    expect(apron("W-", deep).part?.errors.length).toBeGreaterThan(0);
  });

  test("files keep arcs (3-point and fair)", () => {
    const fair: Curve2D = {
      start: [2, 0],
      segs: [
        {
          kind: "fair",
          via: [
            [6, 0.75],
            [10, 1],
            [14, 0.75],
          ],
          to: [18, 0],
        },
      ],
    };
    const { model } = apron("W-", fair);
    expect(validateFile(wrapFile(model)).ok).toBe(true);
    expect(apron("W-", fair).part?.errors).toEqual([]);
  });
});
