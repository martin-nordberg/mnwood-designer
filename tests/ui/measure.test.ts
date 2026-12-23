import { describe, expect, test } from "bun:test";
import {
  clampValue,
  fixedMax,
  repeatDelay,
  sliderRange,
  snapToStep,
  stepValue,
} from "../../src/ui/measure/logic.ts";

describe("MeasureInput rules", () => {
  test("fixed ranges by field [MEAS-05]", () => {
    expect(fixedMax("thickness", "in")).toBe(4);
    expect(fixedMax("thickness", "mm")).toBe(100);
    expect(fixedMax("length", "in")).toBe(96);
    expect(fixedMax("length", "mm")).toBe(1500);
  });
  test("range grows to 1.5× the value and stops at the collision limit", () => {
    expect(sliderRange("length", 30, "in")).toEqual({ min: 0, max: 96 });
    expect(sliderRange("length", 80, "in")).toEqual({ min: 0, max: 120 });
    expect(sliderRange("length", 30, "in", { max: 42 })).toEqual({ min: 0, max: 42 });
    // A value typed past the limit is kept in range.
    expect(sliderRange("length", 50, "in", { max: 42 })).toEqual({ min: 0, max: 50 });
    expect(sliderRange("position", 10, "in", { min: 4 })).toEqual({ min: 4, max: 58 });
  });
  test("slider stops at 1/8 in or 5 mm [MEAS-02]", () => {
    expect(snapToStep(3.06, 1 / 8)).toBe(3);
    expect(snapToStep(3.07, 1 / 8)).toBe(3.125);
    expect(snapToStep(27, 5)).toBe(25);
  });
  test("arrows step by 1/16 in, ×10 with Shift, and land on the grid first [MEAS-03, MEAS-07]", () => {
    expect(stepValue(3, 1 / 16, 1, false)).toBe(3.0625);
    expect(stepValue(3, 1 / 16, -1, false)).toBe(2.9375);
    expect(stepValue(3, 1 / 16, 1, true)).toBe(3.625);
    expect(stepValue(0.71875, 1 / 16, 1, false)).toBe(0.75);
    expect(stepValue(0.71875, 1 / 16, -1, false)).toBe(0.6875);
    expect(stepValue(18, 1, 1, false)).toBe(19);
  });
  test("hold repeats start after 400 ms and reach 20 per second", () => {
    expect(repeatDelay(0)).toBe(400);
    expect(repeatDelay(1)).toBeLessThan(400);
    expect(repeatDelay(100)).toBe(50);
    expect(clampValue(5, 0, 4)).toBe(4);
  });
});
