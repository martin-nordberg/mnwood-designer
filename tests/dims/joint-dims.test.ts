import { describe, expect, test } from "bun:test";
import { jointDimensions } from "../../src/dims/jointDims.ts";
import { formatForSettings } from "../../src/model/format.ts";
import type { Model, StandardViewName } from "../../src/model/types.ts";
import { paperDims } from "../../src/outputs/sheets/dims.ts";
import { defaultSheets } from "../../src/outputs/sheets/layout.ts";
import { instId } from "../fixtures/build.ts";
import { buildDovetailBox } from "../fixtures/dovetailBox.ts";
import { buildShakerTable } from "../fixtures/shakerTable.ts";

const table = buildShakerTable().current();
const box = buildDovetailBox().current();
const labels = (m: Model, name: string, view: StandardViewName) =>
  jointDimensions(m, instId(m, name), view).map(
    (d) => `${d.prefix ?? ""}${formatForSettings(d.value, m.settings, { joinery: true })}`,
  );

describe("joinery on detail views [OUT-03]", () => {
  test("a tenon: its width and thickness, and where it sits, face on; its length beside", () => {
    // The side apron's tenons (on L− and L+) seen end on, and from the front.
    expect(labels(table, "Left apron", "right")).toEqual(["4 1/4", "3/8", "1/4", "1/4"]);
    expect(labels(table, "Left apron", "front")).toEqual(["1", "1"]);
    expect(labels(table, "Left apron", "top")).toEqual([]);
  });

  test("a mortise: its size and position on the face it opens on; its depth beside", () => {
    const top = labels(table, "Leg FL", "top");
    expect(top).toContain("4 1/2−"); // from the leg's top end to the mortise
    expect(labels(table, "Leg FL", "right")).toEqual(["1+", "1+"]);
  });

  test("dovetails: the layout and one of them, with the count", () => {
    const right = labels(box, "Front", "right");
    expect(right).toContain("3 1/2+");
    expect(right).toContain("3× 1 3/64−");
  });

  test("no sizes the part's own dimensions already give (tongues along a whole edge)", () => {
    expect(labels(table, "Drawer bottom", "front")).toEqual(["1/8", "1/8"]);
    expect(labels(box, "Bottom", "top")).toEqual([]);
  });

  test("detail sheets carry them, at joinery precision; overall sheets don't", () => {
    const sheets = defaultSheets(table);
    const detail = sheets.filter((s) => s.id.startsWith("detail-")).flatMap((s) => s.views);
    const joint = detail.flatMap((v) => paperDims(table, v)).filter((d) => d.key.startsWith("j:"));
    expect(joint.length).toBeGreaterThan(20);
    expect(joint.some((d) => d.label.endsWith("+") || d.label.endsWith("−"))).toBe(true);
    const overall = sheets[0]?.views.flatMap((v) => paperDims(table, v)) ?? [];
    expect(overall.some((d) => d.key.startsWith("j:"))).toBe(false);
  });
});
