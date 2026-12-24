import { describe, expect, test } from "bun:test";
import { createModelStore } from "../../src/commands/store.ts";
import { createEmptyModel } from "../../src/model/factory.ts";
import type { Model } from "../../src/model/types.ts";
import { cuttingDiagrams, cuttingSvg, layoutSvg } from "../../src/outputs/cutting.ts";
import { buildBookcase } from "../fixtures/bookcase.ts";
import { FLAT, part } from "../fixtures/build.ts";

const overlaps = (m: Model) => {
  for (const l of cuttingDiagrams(m).layouts) {
    const r = l.pieces.map((p) => ({
      x0: p.x,
      y0: p.y,
      x1: p.x + (p.turned ? p.width : p.length),
      y1: p.y + (p.turned ? p.length : p.width),
    }));
    for (const a of r) {
      expect(a.x1).toBeLessThanOrEqual(l.length + 1e-9);
      expect(a.y1).toBeLessThanOrEqual(l.width + 1e-9);
      for (const b of r)
        if (
          a !== b &&
          a.x0 < b.x1 - 1e-9 &&
          b.x0 < a.x1 - 1e-9 &&
          a.y0 < b.y1 - 1e-9 &&
          b.y0 < a.y1 - 1e-9
        )
          return true;
    }
  }
  return false;
};

function boards(sizes: [number, number][]) {
  const store = createModelStore(createEmptyModel({ units: "in" }));
  sizes.forEach(([l, w], i) => {
    part(store, "board", `P${i + 1}`, [l, w, 0.75], [0, i * 20, 0], FLAT, {
      kind: "species",
      id: "cherry",
    });
  });
  return store;
}

describe("cutting diagrams [OUT-10]", () => {
  test("with no stock, everything is on the extra-stock list, with a count of standard boards", () => {
    const m = boards([
      [30, 3],
      [30, 3],
      [20, 5],
    ]).current();
    const r = cuttingDiagrams(m);
    expect(r.layouts).toEqual([]);
    expect(r.short).toHaveLength(1);
    const s = r.short[0];
    expect(s?.group).toBe("Cherry 4/4");
    // Rough sizes: +4 length, +1/2 width; on 96 × 8 boards: 34, 34, 24 long.
    expect(s?.pieces.reduce((n, p) => n + p.qty, 0)).toBe(3);
    expect(s?.buy).toMatchObject({ length: 96, width: 8 });
    expect(s?.buy.count).toBe(1);
  });

  test("narrow boards (no width given): first-fit decreasing along the length, with the kerf", () => {
    const store = boards([
      [40, 3],
      [30, 3],
      [30, 3],
      [20, 3],
    ]);
    const m = {
      ...store.current(),
      stock: {
        boards: [{ species: "cherry", thickness: 1, length: 80, count: 3 }],
        sheets: [],
        kerf: 0.125,
      },
    };
    const r = cuttingDiagrams(m);
    // Rough lengths 44, 34, 34, 24: 44 + 34 on the first (78.125), 34 + 24 on the second.
    expect(r.layouts).toHaveLength(2);
    expect(r.layouts[0]?.pieces.map((p) => p.length)).toEqual([44, 34]);
    expect(r.layouts[0]?.pieces[1]?.x).toBeCloseTo(44.125, 9);
    expect(r.layouts[1]?.pieces.map((p) => p.length)).toEqual([34, 24]);
    expect(r.short).toEqual([]);
    expect(overlaps(m)).toBe(false);
  });

  test("wide boards: 2-D, several pieces across, never turned; the shortfall says what to buy", () => {
    const store = boards([
      [30, 3],
      [30, 3],
      [30, 3],
      [30, 3],
      [70, 3],
    ]);
    const m = {
      ...store.current(),
      stock: {
        boards: [{ species: "cherry", thickness: 1, length: 72, width: 8, count: 1 }],
        sheets: [],
        kerf: 0.125,
      },
    };
    const r = cuttingDiagrams(m);
    const l = r.layouts[0];
    expect(l?.pieces.every((p) => !p.turned)).toBe(true);
    // 74-long rough piece doesn't fit a 72 board: it's short, and the board to buy is 74 long.
    expect(r.short[0]?.pieces.map((p) => p.length)).toContain(74);
    expect(r.short[0]?.buy.length).toBe(74);
    // Four 34 × 3.5 fit on one 72 × 8: two across, two along.
    expect(l?.pieces).toHaveLength(4);
    expect(overlaps(m)).toBe(false);
  });

  test("sheets: the bookcase on 4 × 8 Baltic birch, rips first; hardboard (no grain) may turn", () => {
    const base = buildBookcase().current();
    const m: Model = {
      ...base,
      stock: {
        boards: [],
        sheets: [{ material: "baltic-birch", thickness: 0.75, length: 96, width: 48, count: 2 }],
        kerf: 0.125,
      },
    };
    const r = cuttingDiagrams(m);
    const ply = r.layouts.filter((l) => l.kind === "sheet");
    expect(ply.length).toBeGreaterThanOrEqual(1);
    expect(ply.every((l) => l.pieces.every((p) => !p.turned))).toBe(true);
    expect(overlaps(m)).toBe(false);
    // The 1/4 back is on the extra list, on a standard sheet.
    const back = r.short.find((s) => s.kind === "sheet");
    expect(back?.buy).toMatchObject({ count: 1, length: 96, width: 48 });
    const svg = cuttingSvg(r, (v) => v.toFixed(2), 4, "Bookcase");
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain('data-label="A"');
    expect(layoutSvg(ply[0] as never, (v) => String(v), 4)).toContain("% used");
  });
});
