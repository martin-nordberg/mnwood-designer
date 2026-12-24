import { describe, expect, test } from "bun:test";
import { PIE_ITEMS, pieSector, pressureScale } from "../../src/input/pie.ts";

describe("pie menu sectors [INPUT-21]", () => {
  test("eight sectors clockwise from the top", () => {
    expect(PIE_ITEMS).toHaveLength(8);
    expect(pieSector(0, -50)).toBe(0); // up
    expect(pieSector(40, -40)).toBe(1);
    expect(pieSector(50, 0)).toBe(2); // right
    expect(pieSector(0, 50)).toBe(4); // down
    expect(pieSector(-50, 0)).toBe(6); // left
    expect(pieSector(-40, -40)).toBe(7);
  });
  test("a flick a little off an axis still picks it; the dead zone picks nothing", () => {
    expect(pieSector(15, -50)).toBe(0);
    expect(pieSector(-15, -50)).toBe(0);
    expect(pieSector(5, 5)).toBeUndefined();
  });
});

describe("pen pressure fine control [INPUT-20]", () => {
  test("a quarter at a light touch, all of it pressed firmly, linear between", () => {
    expect(pressureScale(0)).toBe(0.25);
    expect(pressureScale(0.2)).toBe(0.25);
    expect(pressureScale(0.5)).toBeCloseTo(0.625);
    expect(pressureScale(0.8)).toBe(1);
    expect(pressureScale(1)).toBe(1);
  });
});
