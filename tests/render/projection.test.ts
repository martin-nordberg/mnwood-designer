import { describe, expect, test } from "bun:test";
import { readableAngle, screenDirection } from "../../src/render/projection.ts";

describe("overlay projection helpers", () => {
  test("text is never upside down; vertical text reads bottom to top [DIM-10]", () => {
    expect(readableAngle(0)).toBe(0);
    expect(readableAngle(180)).toBe(0);
    expect(readableAngle(30)).toBe(30);
    expect(readableAngle(210)).toBe(30);
    expect(readableAngle(-30)).toBe(-30);
    expect(readableAngle(90)).toBe(-90);
    expect(readableAngle(270)).toBe(-90);
    expect(readableAngle(-90)).toBe(-90);
  });
  test("screen direction of world axes in the Front view", () => {
    const front = { right: [1, 0, 0], up: [0, 0, 1] } as unknown as Parameters<
      typeof screenDirection
    >[0];
    expect(screenDirection(front, [1, 0, 0])).toEqual({ x: 1, y: 0 });
    expect(screenDirection(front, [0, 0, 1])).toEqual({ x: 0, y: -1 });
    expect(screenDirection(front, [0, 1, 0])).toEqual({ x: 0, y: 0 });
  });
});
