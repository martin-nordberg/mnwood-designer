import { describe, expect, test } from "bun:test";
import { segmentDistance } from "../../src/render/picking.ts";

describe("edge picking distance", () => {
  test("distance to a screen segment, clamped to its ends", () => {
    expect(segmentDistance(5, 3, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(3);
    expect(segmentDistance(-4, 3, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(5);
    expect(segmentDistance(2, 2, { x: 2, y: 2 }, { x: 2, y: 2 })).toBe(0);
  });
});
