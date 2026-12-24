import { describe, expect, test } from "bun:test";
import { demoTable } from "../../src/app/demo.ts";
import type { ViewLines } from "../../src/outputs/drawing/hlr.ts";
import { dxfText, toDxf } from "../../src/outputs/dxf.ts";
import { defaultSheets } from "../../src/outputs/sheets/layout.ts";
import {
  type Prim,
  primBounds,
  sheetPrims,
  viewPrims,
} from "../../src/outputs/sheets/primitives.ts";
import { toSvg } from "../../src/outputs/svg.ts";

/** DXF as [code, value] pairs. */
function pairs(dxf: string): [number, string][] {
  const lines = dxf.split("\r\n");
  const out: [number, string][] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) out.push([Number(lines[i]), lines[i + 1] ?? ""]);
  return out;
}
const entities = (dxf: string, type: string) =>
  pairs(dxf).filter(([c, v]) => c === 0 && v === type).length;

const sample: Prim[] = [
  {
    kind: "poly",
    layer: "VISIBLE",
    points: [
      [1, 2],
      [3, 2],
    ],
  },
  {
    kind: "poly",
    layer: "HIDDEN",
    points: [
      [1, 1],
      [2, 1],
      [2, 2],
    ],
    closed: true,
  },
  {
    kind: "tri",
    layer: "DIM",
    points: [
      [0, 0],
      [0.1, 0.03],
      [0.1, -0.03],
    ],
  },
  { kind: "circle", layer: "DIM", center: [5, 5], r: 0.02 },
  {
    kind: "text",
    layer: "TEXT",
    at: [4, 4],
    height: 0.11,
    text: "⌀3/8 × 2 <&>",
    angle: -90,
    align: "middle",
  },
];

describe("DXF R12 [OUT-20]", () => {
  const dxf = toDxf(sample, [11, 8.5], "in");
  const p = pairs(dxf);

  test("header: R12, inches, extents; layers with a dashed HIDDEN linetype; EOF", () => {
    expect(dxf.startsWith("0\r\nSECTION\r\n2\r\nHEADER")).toBe(true);
    expect(dxf.endsWith("0\r\nEOF\r\n")).toBe(true);
    const at = p.findIndex(([c, v]) => c === 9 && v === "$INSUNITS");
    expect(p[at + 1]).toEqual([70, "1"]);
    expect(p.some(([c, v]) => c === 1 && v === "AC1009")).toBe(true);
    const layers = p.filter(([c], i) => c === 2 && p[i - 1]?.[1] === "LAYER").map(([, v]) => v);
    expect(layers).toEqual(["VISIBLE", "HIDDEN", "DIM", "TEXT"]);
    const hidden = p.findIndex(
      ([c, v], i) => c === 2 && v === "HIDDEN" && p[i - 1]?.[1] === "LTYPE",
    );
    expect(p[hidden + 4]).toEqual([73, "2"]); // two dash elements
    expect(toDxf([], [210, 297], "mm")).toContain("$INSUNITS\r\n70\r\n4");
  });

  test("entities: a 2-point line is a LINE, longer ones POLYLINE; y is flipped", () => {
    expect(entities(dxf, "LINE")).toBe(1);
    expect(entities(dxf, "POLYLINE")).toBe(1);
    expect(entities(dxf, "VERTEX")).toBe(3);
    expect(entities(dxf, "SEQEND")).toBe(1);
    expect(entities(dxf, "SOLID")).toBe(1);
    expect(entities(dxf, "CIRCLE")).toBe(1);
    const line = p.findIndex(([c, v]) => c === 0 && v === "LINE");
    expect(p.slice(line + 1, line + 8)).toEqual([
      [8, "VISIBLE"],
      [10, "1"],
      [20, "6.5"],
      [30, "0"],
      [11, "3"],
      [21, "6.5"],
      [31, "0"],
    ]);
  });

  test("text: escaped for R12, rotated counterclockwise, centered", () => {
    const t = p.findIndex(([c, v]) => c === 0 && v === "TEXT");
    const body = p.slice(t, t + 14);
    expect(body).toContainEqual([1, "%%c3/8 x 2 <&>"]);
    expect(body).toContainEqual([50, "90"]);
    expect(body).toContainEqual([72, "1"]);
    expect(dxfText("27 1/4″ − 1°, é")).toBe('27 1/4" - 1%%d, \\U+00E9');
  });
});

describe("SVG [OUT-20]", () => {
  test("sized in inches with a matching viewBox; layers as groups; text escaped", () => {
    const svg = toSvg(sample, [11, 8.5], "in", "Side table");
    expect(svg).toContain('width="11in" height="8.5in" viewBox="0 0 11 8.5"');
    expect(svg).toContain('<g id="HIDDEN"');
    expect(svg).toContain("stroke-dasharray");
    expect(svg).toContain("⌀3/8 × 2 &lt;&amp;&gt;");
    expect(svg).toContain('transform="rotate(-90 4 4)"');
    expect(svg).toContain("<title>Side table</title>");
    expect(toSvg([], [210, 297], "mm")).toContain('width="210mm" height="297mm"');
  });
});

describe("sheet primitives [OUT-20]", () => {
  const m = demoTable();
  const [overall] = defaultSheets(m);
  if (!overall) throw new Error("no sheet");
  // A square in each view stands in for the line work.
  const lines: ViewLines = {
    lines: [
      { points: [0, 0, 10, 0, 10, 10, 0, 10, 0, 0], visible: true },
      { points: [2, 2, 8, 8], visible: false },
    ],
    bounds: [0, 0, 10, 10],
  };

  test("the overall sheet: border, line work, dimensions, title block and parts table", () => {
    const prims = sheetPrims(m, overall, 0, 2, () => lines, new Date("2026-03-04T00:00:00Z"));
    const texts = prims
      .filter((p) => p.kind === "text")
      .map((p) => (p.kind === "text" ? p.text : ""));
    expect(texts).toContain("Side table");
    expect(texts).toContain("Overall (1 of 2)");
    expect(texts).toContain("2026-03-04");
    expect(texts).toContain("Leg");
    expect(prims.filter((p) => p.kind === "poly" && p.layer === "HIDDEN")).toHaveLength(4);
    expect(prims.filter((p) => p.kind === "tri").length).toBeGreaterThan(4);
    // Everything lies on the paper.
    const [x0, y0, x1, y1] = primBounds(prims);
    expect(x0).toBeGreaterThanOrEqual(0);
    expect(y0).toBeGreaterThanOrEqual(0);
    expect(x1).toBeLessThanOrEqual(11);
    expect(y1).toBeLessThanOrEqual(8.5);
  });

  test("a view at 1:1 is true size; hidden lines can be left out", () => {
    const v = {
      ...overall.views[0],
      scale: 1,
      position: [0, 0],
      hideHidden: true,
    } as (typeof overall.views)[0];
    const prims = viewPrims(m, v, lines, { dims: false });
    expect(prims.every((p) => p.layer === "VISIBLE")).toBe(true);
    const [x0, y0, x1, y1] = primBounds(prims);
    expect(x1 - x0).toBeCloseTo(10, 9);
    expect(y1 - y0).toBeCloseTo(10, 9);
  });
});
