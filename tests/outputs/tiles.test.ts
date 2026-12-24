import { describe, expect, test } from "bun:test";
import { tileLayout } from "../../src/outputs/sheets/tiles.ts";

describe("1:1 tiling [OUT-04]", () => {
  test("content that fits takes one page, centered", () => {
    const t = tileLayout(4, 3, 8.5, 11, 0.25, 0.5);
    expect([t.rows, t.cols]).toEqual([1, 1]);
    expect(t.printable).toEqual([8, 10.5]);
    expect(t.tiles[0]?.window).toEqual([-2, -3.75, 8, 10.5]);
  });

  test("pages overlap by the overlap and cover the content", () => {
    // 22 × 28.75 on Letter portrait: 8 × 10.5 printable, 7.5 × 10 steps.
    const t = tileLayout(22, 28.75, 8.5, 11, 0.25, 0.5);
    expect([t.rows, t.cols]).toEqual([3, 3]);
    expect(t.tiles.map((x) => x.label)).toEqual([
      "A1",
      "A2",
      "A3",
      "B1",
      "B2",
      "B3",
      "C1",
      "C2",
      "C3",
    ]);
    const [a1, a2] = t.tiles;
    if (!a1 || !a2) throw new Error("tiles");
    // Neighbors overlap by exactly 0.5.
    expect(a1.window[0] + a1.window[2] - a2.window[0]).toBeCloseTo(0.5, 9);
    // Together they cover the content.
    const last = t.tiles.at(-1);
    if (!last) throw new Error("tiles");
    expect(a1.window[0]).toBeLessThanOrEqual(0);
    expect(a1.window[1]).toBeLessThanOrEqual(0);
    expect(last.window[0] + last.window[2]).toBeGreaterThanOrEqual(22);
    expect(last.window[1] + last.window[3]).toBeGreaterThanOrEqual(28.75);
  });

  test("exact fits don't add a page; too-small paper is refused", () => {
    expect(tileLayout(15.5, 1, 8.5, 11, 0.25, 0.5).cols).toBe(2);
    expect(tileLayout(15.51, 1, 8.5, 11, 0.25, 0.5).cols).toBe(3);
    expect(() => tileLayout(5, 5, 1, 1, 0.25, 0.5)).toThrow();
  });
});
