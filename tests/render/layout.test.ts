import { describe, expect, test } from "bun:test";
import { LAYOUT_VIEWS, layoutRects } from "../../src/render/layout.ts";

describe("viewport layouts [UI-06]", () => {
  test("quad defaults to Top / Iso over Front / Right (third-angle)", () => {
    expect(LAYOUT_VIEWS.quad).toEqual(["top", "iso", "front", "right"]);
  });
  test("rectangles tile the canvas with a gap and never overlap", () => {
    expect(layoutRects("single", 800, 600)).toEqual([{ x: 0, y: 0, width: 800, height: 600 }]);
    const side = layoutRects("side", 801, 600);
    expect(side).toEqual([
      { x: 0, y: 0, width: 399, height: 600 },
      { x: 402, y: 0, width: 399, height: 600 },
    ]);
    const quad = layoutRects("quad", 800, 600);
    expect(quad.map((r) => [r.x, r.y])).toEqual([
      [0, 0],
      [401, 0],
      [0, 301],
      [401, 301],
    ]);
    for (const r of quad) expect([r.width, r.height]).toEqual([399, 299]);
  });
});
