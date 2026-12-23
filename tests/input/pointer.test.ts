import { describe, expect, test } from "bun:test";
import { createPressTracker } from "../../src/input/pointer.ts";

const ev = (type: string, x: number, y: number) =>
  ({ pointerType: type, clientX: x, clientY: y }) as PointerEvent;

describe("press tracking [INPUT-13, INPUT-14]", () => {
  test("movement within the jitter threshold is still a click", () => {
    const t = createPressTracker({ jitter: (type) => (type === "pen" ? 4 : 2) });
    t.down(ev("pen", 100, 100));
    t.move(ev("pen", 103, 102));
    expect(t.up(ev("pen", 103, 102))?.moved).toBe(false);
    t.down(ev("mouse", 100, 100));
    t.move(ev("mouse", 103, 100));
    expect(t.up(ev("mouse", 103, 100))?.moved).toBe(true);
  });
  test("a pen held still fires the hold once; movement or a mouse never does", async () => {
    const holds: number[] = [];
    const t = createPressTracker({ jitter: () => 4, holdMs: 20, onHold: (x) => holds.push(x) });
    t.down(ev("pen", 10, 10));
    await Bun.sleep(40);
    expect(t.up(ev("pen", 10, 10))?.held).toBe(true);
    t.down(ev("pen", 20, 20));
    t.move(ev("pen", 40, 20));
    await Bun.sleep(40);
    t.up(ev("pen", 40, 20));
    t.down(ev("mouse", 30, 30));
    await Bun.sleep(40);
    t.up(ev("mouse", 30, 30));
    expect(holds).toEqual([10]);
  });
});
