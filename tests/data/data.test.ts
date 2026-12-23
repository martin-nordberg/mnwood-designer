import { describe, expect, test } from "bun:test";
import * as v from "valibot";
import {
  boardThicknesses,
  cylinderDiameters,
  materialInfo,
  nearestTool,
  nominalThickness,
  SHEET_MATERIALS,
  SPECIES,
  sheetThicknesses,
  toolAtMost,
  toolSizes,
} from "../../src/data/index.ts";

const hex = v.pipe(v.string(), v.hexColor());
const pos = v.pipe(v.number(), v.gtValue(0));

describe("species", () => {
  test("cover the Phase 1 core list and the extra species [MAT-01, MAT-02]", () => {
    const core = SPECIES.filter((s) => s.core).map((s) => s.name);
    expect(core).toEqual(["Cherry", "Walnut", "Maple (hard)", "Poplar", "Pine (eastern white)"]);
    expect(SPECIES.length).toBeGreaterThanOrEqual(20);
    expect(SPECIES.find((s) => s.id === "white-oak")?.quartersawn).toBe(true);
  });
  test("every entry is well formed, and tangential movement exceeds radial", () => {
    const schema = v.object({
      id: v.pipe(v.string(), v.regex(/^[a-z-]+$/)),
      name: v.string(),
      group: v.picklist(["hardwood", "softwood"]),
      color: hex,
      density: v.pipe(v.number(), v.minValue(300), v.maxValue(1000)),
      janka: pos,
      coefficients: v.object({ radial: pos, tangential: pos }),
    });
    const ids = new Set<string>();
    for (const s of SPECIES) {
      expect(v.safeParse(schema, s).success).toBe(true);
      expect(s.coefficients.tangential).toBeGreaterThan(s.coefficients.radial);
      expect(ids.has(s.id)).toBe(false);
      ids.add(s.id);
    }
  });
});

describe("sheet goods and materials", () => {
  test("five sheet materials with ascending actual thicknesses in both unit systems [MAT-03]", () => {
    expect(SHEET_MATERIALS.map((m) => m.id)).toEqual([
      "baltic-birch",
      "veneer-plywood",
      "mdf",
      "melamine",
      "hardboard",
    ]);
    for (const m of SHEET_MATERIALS)
      for (const units of ["in", "mm"] as const) {
        const t = sheetThicknesses(m.id, units).map((x) => x.value);
        expect(t.length).toBeGreaterThan(0);
        expect([...t].sort((a, b) => a - b)).toEqual(t);
      }
    // 3/4" veneer plywood is actually 23/32".
    expect(sheetThicknesses("veneer-plywood", "in").find((x) => x.label === "3/4″")?.value).toBe(
      23 / 32,
    );
  });
  test("materialInfo resolves every kind, and quartersawn is named", () => {
    expect(materialInfo({ kind: "species", id: "white-oak", quartersawn: true }).name).toBe(
      "White oak, quartersawn",
    );
    expect(materialInfo({ kind: "sheet", id: "mdf" }).hasGrain).toBe(false);
    expect(materialInfo({ kind: "nonwood", id: "glass" }).opacity).toBeLessThan(1);
    expect(materialInfo({ kind: "species", id: "nope" }).name).toBe("Unknown material");
  });
});

describe("stock lists [SEL-02, SEL-03]", () => {
  test("board thicknesses and cylinder diameters match the requirements", () => {
    expect(boardThicknesses("in")).toEqual([0.25, 0.375, 0.5, 0.75, 1, 1.25, 1.5, 2]);
    expect(boardThicknesses("mm")).toEqual([6, 9, 12, 15, 18, 19, 25, 32, 38, 50]);
    expect(cylinderDiameters("in")).toEqual([
      0.25, 0.3125, 0.375, 0.5, 0.625, 0.75, 1, 1.5, 1.75, 2, 2.5, 3,
    ]);
    expect(cylinderDiameters("mm")).toEqual([6, 8, 10, 12, 16, 20, 25, 38, 45, 50, 75]);
  });
  test("rough thickness follows R-5", () => {
    expect(nominalThickness(0.75, 0.25, "in")).toEqual({ value: 1, label: "4/4" });
    expect(nominalThickness(0.875, 0.25, "in")).toEqual({ value: 1.25, label: "5/4" });
    expect(nominalThickness(1.75, 0.25, "in")).toEqual({ value: 2, label: "8/4" });
    expect(nominalThickness(19, 6, "mm")).toEqual({ value: 25, label: "4/4" });
    expect(nominalThickness(5, 0.25, "in")).toBeUndefined();
  });
});

describe("tools [JOIN-08]", () => {
  test("dado widths span 1/4 to 13/16 in 1/32 steps", () => {
    const d = toolSizes("dadoWidths", "in");
    expect(d[0]).toBe(0.25);
    expect(d[d.length - 1]).toBe(0.8125);
    expect(d.length).toBe(19);
  });
  test("snapping finds the nearest size and marks non-tool values", () => {
    expect(nearestTool("chisels", 0.26, "in")).toEqual({ size: 0.25, matched: false });
    expect(nearestTool("chisels", 0.25, "in")).toEqual({ size: 0.25, matched: true });
    expect(nearestTool("dadoWidths", 23 / 32, "in")).toEqual({ size: 0.71875, matched: true });
    expect(toolAtMost("mortiseChisels", 0.3, "in")).toBe(0.25);
  });
});
