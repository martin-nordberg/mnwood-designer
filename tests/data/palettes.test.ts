import { describe, expect, test } from "bun:test";
import { loadSherwinWilliams, SW_PALETTE_ID } from "../../src/data/palettes/index.ts";
import { colorId } from "../../src/model/paint.ts";

describe("Sherwin-Williams palette [MAT-14]", () => {
  test("loads as a built-in, approximate palette of numbered colors", async () => {
    const p = await loadSherwinWilliams();
    if (!p) throw new Error("not included");
    expect(p).toMatchObject({
      id: SW_PALETTE_ID,
      name: "Sherwin-Williams",
      builtIn: true,
      approximate: true,
    });
    expect(p.colors.length).toBeGreaterThan(1500);
    for (const c of p.colors) {
      expect(c.number).toMatch(/^SW \d{4}$/);
      expect(c.name.length).toBeGreaterThan(0);
      expect(c.hex).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(p.colors.find((c) => c.number === "SW 7008")?.name).toBe("Alabaster");
  });

  test("numbers, and so color ids, are unique", async () => {
    const p = await loadSherwinWilliams();
    const ids = new Set((p?.colors ?? []).map((c) => colorId("Sherwin-Williams", c)));
    expect(ids.size).toBe(p?.colors.length ?? -1);
  });
});
