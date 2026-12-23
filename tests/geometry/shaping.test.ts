import { beforeAll, describe, expect, test } from "bun:test";
import {
  CHORD_ERROR,
  type EvalInputs,
  evaluatePart,
  type ShapingInput,
} from "../../src/geometry/evaluate.ts";
import type { Kernel } from "../../src/geometry/kernel/interface.ts";
import { createManifoldKernel } from "../../src/geometry/kernel/manifold.ts";
import {
  cutterProfile,
  edgeFrame,
  polygonArea,
  stopIntervals,
} from "../../src/geometry/shaping.ts";

let kernel: Kernel;
beforeAll(async () => {
  kernel = await createManifoldKernel();
});

const board = (
  shaping: ShapingInput[],
  footprint: EvalInputs["contributions"] = [],
): EvalInputs => ({
  part: { kind: "board", shape: { length: 10, width: 2, thickness: 1 }, shaping },
  contributions: footprint,
  chordError: CHORD_ERROR.in,
});
const plain = () => evaluatePart(kernel, board([])).volume;
const auto = { autoAtJoints: true, clearance: 0 } as const;

describe("shaping framework [SHAPE-08, SHAPE-09, SHAPE-10]", () => {
  test("cutter profiles are counter-clockwise; the roundover is faceted within the chord error", () => {
    for (const t of ["roundover", "chamfer"] as const)
      expect(polygonArea(cutterProfile(t, 0.25, 0.002))).toBeGreaterThan(0);
    const p = cutterProfile("roundover", 0.25, 0.002);
    // Every arc point is on the circle about (−r, −r).
    const arc = p.slice(2, -1);
    for (const [x, y] of arc) expect(Math.hypot(x + 0.25, y + 0.25)).toBeCloseTo(0.25, 9);
    expect(arc.length).toBeGreaterThanOrEqual(3);
  });

  test("a roundover removes the square less the quarter circle along the whole edge", () => {
    const r = 0.25;
    const e = evaluatePart(
      kernel,
      board([{ type: "roundover", edges: ["W+T+"], params: { size: { value: r } }, stops: auto }]),
    );
    expect(e.errors).toEqual([]);
    const removed = plain() - e.volume;
    expect(removed / ((r * r - (Math.PI * r * r) / 4) * 10)).toBeCloseTo(1, 1);
    expect(e.tagTable.some((t) => t.kind === "shaping" && t.index === 0)).toBe(true);
  });

  test("a chamfer removes a right triangle; on two edges, twice", () => {
    const e = evaluatePart(
      kernel,
      board([
        {
          type: "chamfer",
          edges: ["W+T+", "W-T+"],
          params: { size: { value: 0.25 } },
          stops: auto,
        },
      ]),
    );
    expect(plain() - e.volume).toBeCloseTo(((2 * (0.25 * 0.25)) / 2) * 10, 6);
  });

  test("manual stops leave the ends square [SHAPE-09]", () => {
    const e = evaluatePart(
      kernel,
      board([
        {
          type: "chamfer",
          edges: ["W+T+"],
          params: { size: { value: 0.25 } },
          stops: { autoAtJoints: false, start: 1, end: 2 },
        },
      ]),
    );
    expect(plain() - e.volume).toBeCloseTo(((0.25 * 0.25) / 2) * 7, 6);
  });

  test("automatic stops skip where a joint's footprint meets the edge, plus the clearance [SHAPE-08]", () => {
    const f = edgeFrame("W+T+");
    // A mating part on T+ from x 4..6, reaching the W+ side.
    const fp = [
      {
        face: "T+" as const,
        min: [4, 1, 1] as [number, number, number],
        max: [6, 2, 1] as [number, number, number],
      },
    ];
    expect(stopIntervals([10, 2, 1], f, { autoAtJoints: true, clearance: 0.5 }, fp, 0.25)).toEqual([
      [-0.01, 3.5],
      [6.5, 10.01],
    ]);
    // One set back from the edge further than the cutter doesn't stop it.
    const back = [
      {
        face: "T+" as const,
        min: [4, 0, 1] as [number, number, number],
        max: [6, 1.5, 1] as [number, number, number],
      },
    ];
    expect(stopIntervals([10, 2, 1], f, auto, back, 0.25)).toEqual([[-0.01, 10.01]]);
    const e = evaluatePart(
      kernel,
      board(
        [
          {
            type: "chamfer",
            edges: ["W+T+"],
            params: { size: { value: 0.25 } },
            stops: { autoAtJoints: true, clearance: 0.5 },
          },
        ],
        [
          {
            type: "butt",
            role: "host",
            params: {},
            add: [],
            cut: [],
            extensions: [],
            footprint: fp,
          },
        ],
      ),
    );
    expect(plain() - e.volume).toBeCloseTo(((0.25 * 0.25) / 2) * (10 - 3), 6);
  });

  test("a cutter bigger than the part is an error, and the part is built without it [NFR-23]", () => {
    const e = evaluatePart(
      kernel,
      board([{ type: "roundover", edges: ["W+T+"], params: { size: { value: 3 } }, stops: auto }]),
    );
    expect(e.errors.map((x) => x.feature)).toEqual(["shaping 0"]);
    expect(e.volume).toBeCloseTo(20, 6);
  });
});
