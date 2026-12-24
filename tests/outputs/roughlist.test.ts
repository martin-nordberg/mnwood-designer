import { describe, expect, test } from "bun:test";
import { demoTable } from "../../src/app/demo.ts";
import { updateDefinitions } from "../../src/commands/partCommands.ts";
import { createModelStore } from "../../src/commands/store.ts";
import { defaultSettings } from "../../src/model/factory.ts";
import { boardFeet, nominalLabel, roughList, roughThickness } from "../../src/outputs/roughlist.ts";

const inch = defaultSettings("in");

describe("nominal thickness, R-5 [OUT-12]", () => {
  test("the smallest nominal at least finished + 1/4″", () => {
    expect(roughThickness(0.75, inch).thickness).toBe(1); // 3/4 → 4/4
    expect(roughThickness(0.8, inch).thickness).toBe(1.25); // → 5/4
    expect(roughThickness(1, inch).thickness).toBe(1.25);
    expect(roughThickness(1.75, inch).thickness).toBe(2); // → 8/4
    expect(roughThickness(4, inch)).toEqual({ thickness: 4.25, fits: false });
    expect(nominalLabel(1, "in")).toBe("4/4");
    expect(nominalLabel(2, "in")).toBe("8/4");
    expect(nominalLabel(25, "mm")).toBe("25 mm");
    const mm = defaultSettings("mm");
    expect(roughThickness(19, mm).thickness).toBe(25); // 19 + 6 → 25
  });

  test("board feet: T × W × L / 144", () => {
    expect(boardFeet(1, 12, 12, "in")).toBe(1);
    expect(boardFeet(25.4, 304.8, 304.8, "mm")).toBeCloseTo(1, 9);
  });
});

describe("rough list of the side table, by hand [OUT-12, OUT-13]", () => {
  // Legs 27 1/4 × 1 3/4 × 1 3/4 (4); aprons 16 1/2 × 4 × 3/4 (2); top 22 × 18 × 3/4, cherry;
  // the shelf is Baltic birch plywood, 16 1/2 × 12 1/2.
  const r = roughList(demoTable());
  const row = (name: string) => r.rows.find((x) => x.name === name);

  test("rough sizes: +4″ length, +1/2″ width, nominal thickness", () => {
    expect(row("Leg")).toMatchObject({
      qty: 4,
      length: 31.25,
      width: 2.25,
      thickness: 2,
      nominal: "8/4",
    });
    expect(row("Top")).toMatchObject({
      qty: 1,
      length: 26,
      width: 18.5,
      thickness: 1,
      nominal: "4/4",
    });
    const apron = r.rows.find((x) => x.name.includes("apron"));
    expect(apron).toMatchObject({ qty: 2, length: 20.5, width: 4.5, nominal: "4/4" });
    expect(r.rows.some((x) => x.name === "Shelf")).toBe(false);
  });

  test("board feet per row, species and total, with 20% waste", () => {
    expect(row("Leg")?.boardFeet).toBeCloseTo((4 * (2 * 2.25 * 31.25)) / 144, 9); // 3.90625
    expect(row("Top")?.boardFeet).toBeCloseTo((18.5 * 26) / 144, 9); // 3.3403
    const four = r.species.find((s) => s.nominal === "4/4");
    expect(four?.boardFeet).toBeCloseTo((18.5 * 26 + 2 * 4.5 * 20.5) / 144, 9); // 4.6215
    const total = (4 * 2 * 2.25 * 31.25 + 18.5 * 26 + 2 * 4.5 * 20.5) / 144; // 8.5278
    expect(r.total.boardFeet).toBeCloseTo(total, 9);
    expect(r.total.withWaste).toBeCloseTo(total * 1.2, 9);
  });

  test("sheet goods: area and a sheet count", () => {
    expect(r.sheets).toHaveLength(1);
    expect(r.sheets[0]?.area).toBeCloseTo((16.5 * 12.5) / 144, 9);
    expect(r.sheets[0]?.sheets).toBe(1);
    expect(r.sheets[0]?.parts).toBe(1);
  });
});

describe("per-part rough stock [PART-14]", () => {
  test("a part's nominal and allowances take precedence", () => {
    const store = createModelStore(demoTable());
    const m = store.current();
    const top = Object.values(m.instances).find((i) => i.name === "Top");
    if (!top) throw new Error("no top");
    store.dispatch(updateDefinitions, {
      defs: [top.defId],
      changes: { roughStock: { nominal: 1.25, allowance: { length: 2, width: 1 } } },
    });
    const row = roughList(store.current()).rows.find((x) => x.name === "Top");
    expect(row).toMatchObject({ length: 24, width: 19, thickness: 1.25, nominal: "5/4" });
    expect(row?.boardFeet).toBeCloseTo((1.25 * 19 * 24) / 144, 9);
  });

  test("a glued-up panel is bought as its boards", () => {
    const m = structuredClone(demoTable());
    const top = Object.values(m.instances).find((i) => i.name === "Top");
    const def = top && m.definitions[top.defId];
    if (!def) throw new Error("no top");
    def.gluedUp = { boards: 3 };
    const rows = roughList(m).rows;
    expect(rows.some((x) => x.name === "Top")).toBe(false);
    // Each board: 18 / 3 + 1/4 jointing = 6 1/4, + 1/2 rough.
    expect(rows.find((x) => x.name === "Top board")).toMatchObject({
      qty: 3,
      width: 6.75,
      length: 26,
    });
  });
});
