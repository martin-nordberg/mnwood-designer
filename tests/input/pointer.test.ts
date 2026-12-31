import { describe, expect, test } from "bun:test";
import { createPressTracker } from "../../src/input/pointer.ts";

const ev = (type: string, x: number, y: number) =>
  ({ pointerType: type, clientX: x, clientY: y }) as PointerEvent;

describe("press tracking [INPUT-13]", () => {
  test("movement within the jitter threshold is still a click", () => {
    const t = createPressTracker({ jitter: (type) => (type === "pen" ? 4 : 2) });
    t.down(ev("pen", 100, 100));
    t.move(ev("pen", 103, 102));
    expect(t.up(ev("pen", 103, 102))?.moved).toBe(false);
    t.down(ev("mouse", 100, 100));
    t.move(ev("mouse", 103, 100));
    expect(t.up(ev("mouse", 103, 100))?.moved).toBe(true);
  });
});
