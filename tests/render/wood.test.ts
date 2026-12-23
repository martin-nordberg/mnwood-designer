import { describe, expect, test } from "bun:test";
import { stained } from "../../src/model/paint.ts";
import { figureFor, figurePixels } from "../../src/render/woodFigure.ts";
import { classify, SURFACE, TILE, woodUvs } from "../../src/render/woodUv.ts";

describe("grain-aligned texture coordinates [MAT-05]", () => {
  test("grain along L: L faces are end grain; others run u along L", () => {
    expect(classify([1, 0, 0], "L", "wood")).toEqual({ surface: SURFACE.end, u: 1, v: 2 });
    expect(classify([0, 0, -1], "L", "wood")).toEqual({ surface: SURFACE.face, u: 0, v: 1 });
    expect(classify([0, 1, 0], "L", "wood")).toEqual({ surface: SURFACE.face, u: 0, v: 2 });
  });

  test("grain along W: W faces are end grain", () => {
    expect(classify([0, -1, 0], "W", "wood").surface).toBe(SURFACE.end);
    expect(classify([0, 0, 1], "W", "wood")).toEqual({ surface: SURFACE.face, u: 1, v: 0 });
  });

  test("plywood: edges show plies through the thickness; faces are face grain", () => {
    expect(classify([1, 0, 0], "L", "sheet")).toEqual({ surface: SURFACE.plyEdge, u: 1, v: 2 });
    expect(classify([0, 0, 1], "L", "sheet").surface).toBe(SURFACE.face);
  });

  test("UVs are in tiles of real size: 12″ along the grain; the same in a metric model", () => {
    // One triangle on the T+ face, 12 along x and 4 along y.
    const tri = new Float32Array([0, 0, 1, 12, 0, 1, 0, 4, 1]);
    const { uv, surface } = woodUvs(tri, "L", "wood", "in");
    expect([...uv]).toEqual([0, 0, 1, 0, 0, 1]);
    expect([...surface]).toEqual([0, 0, 0]);
    const mm = woodUvs(
      tri.map((x) => x * 25.4),
      "L",
      "wood",
      "mm",
    );
    for (let i = 0; i < 6; i++) expect(mm.uv[i]).toBeCloseTo(uv[i] ?? 0, 5);
    expect(TILE.along).toBe(12);
  });
});

describe("procedural figure [MAT-05]", () => {
  test("woods with grain have a figure; MDF and glass don't", () => {
    expect(figureFor({ kind: "species", id: "red-oak" }, true)?.porous).toBe(true);
    expect(figureFor({ kind: "sheet", id: "mdf" }, false)).toBeUndefined();
  });

  test("the long-grain cell tiles seamlessly (its edges match across the wrap)", () => {
    const size = 64;
    const px = figurePixels(figureFor({ kind: "species", id: "cherry" }, true) as never, size, 8);
    const at = (i: number, j: number) => px[(j * size + i) * 4] ?? 0;
    let across = 0;
    let along = 0;
    let inside = 0;
    let insideRows = 0;
    for (let j = 0; j < size; j++) {
      across += Math.abs(at(0, j) - at(size - 1, j));
      inside += Math.abs(at(size / 2, j) - at(size / 2 - 1, j));
    }
    for (let i = 0; i < size; i++) {
      along += Math.abs(at(i, 0) - at(i, size - 1));
      for (let j = 1; j < size; j++) insideRows += Math.abs(at(i, j) - at(i, j - 1)) / (size - 1);
    }
    // Wrapping is no rougher than neighboring pixels anywhere else (with some slack for pores).
    expect(across / size).toBeLessThan(inside / size + 6);
    expect(along / size).toBeLessThan(insideRows / size + 6);
  });
});

describe("stain [MAT-09]", () => {
  test("a multiply blend mixed in by strength", () => {
    expect(stained("#c08040", "#808080", 0)).toBe("#c08040");
    expect(stained("#c08040", "#ffffff", 1)).toBe("#c08040");
    expect(stained("#ffffff", "#336699", 1)).toBe("#336699");
    expect(stained("#ffffff", "#000000", 0.5)).toBe("#808080");
  });
});
