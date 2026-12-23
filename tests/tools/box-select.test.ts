import { describe, expect, test } from "bun:test";
import type { Vector3 } from "three";
import { demoTable } from "../../src/app/demo.ts";
import {
  boxMode,
  boxSelect,
  convexHull,
  normalizeRect,
  polygonTouchesRect,
} from "../../src/tools/boxSelect.ts";

describe("box selection [SEL-11]", () => {
  test("drag direction picks the mode", () => {
    expect(boxMode({ x: 0, y: 0 }, { x: 10, y: -5 })).toBe("window");
    expect(boxMode({ x: 10, y: 0 }, { x: 0, y: 5 })).toBe("crossing");
  });

  test("convex polygons against rectangles", () => {
    const diamond = convexHull([
      { x: 0, y: 5 },
      { x: 5, y: 0 },
      { x: 10, y: 5 },
      { x: 5, y: 10 },
      { x: 5, y: 5 },
    ]);
    expect(diamond).toHaveLength(4);
    // A rectangle in the diamond's bounding box corner but outside the diamond.
    expect(polygonTouchesRect(diamond, normalizeRect({ x: 0, y: 0 }, { x: 2, y: 2 }))).toBe(false);
    expect(polygonTouchesRect(diamond, normalizeRect({ x: 0, y: 0 }, { x: 3, y: 3 }))).toBe(true);
    expect(polygonTouchesRect(diamond, normalizeRect({ x: 4, y: 4 }, { x: 6, y: 6 }))).toBe(true);
  });

  test("Front view of the demo table: window takes whole parts, crossing takes touched ones", () => {
    const m = demoTable();
    // Front view: x right, z up; 10 px per inch, y flipped.
    const front = (p: Vector3) => ({ x: p.x * 10, y: -p.z * 10 });
    const names = (ids: string[]) => ids.map((id) => m.instances[id]?.name).sort();
    const all = Object.keys(m.instances);
    // Around the left legs' tops and the aprons' left ends.
    const r = normalizeRect({ x: -5, y: -285 }, { x: 25, y: -225 });
    expect(names(boxSelect(m, all, front, r, "window"))).toEqual([]);
    expect(names(boxSelect(m, all, front, r, "crossing"))).toEqual(
      ["Back apron", "Front apron", "Leg 1", "Leg 3", "Top"].sort(),
    );
    // Everything below the top, fully.
    const big = normalizeRect({ x: -15, y: 10 }, { x: 225, y: -274 });
    expect(names(boxSelect(m, all, front, big, "window"))).toEqual(
      ["Back apron", "Front apron", "Leg 1", "Leg 2", "Leg 3", "Leg 4", "Shelf"].sort(),
    );
  });
});
