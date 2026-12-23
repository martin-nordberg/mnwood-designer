import { describe, expect, test } from "bun:test";
import { Vector3 } from "three";
import { demoTable } from "../../src/app/demo.ts";
import {
  maxMove,
  maxRotate,
  maxStretch,
  movingSet,
  obbOf,
  obbOverlap,
  sharingDefinitions,
} from "../../src/collision/limits.ts";
import { moveBy, rotateAbout } from "../../src/commands/partCommands.ts";
import { createModelStore } from "../../src/commands/store.ts";
import { faceWorld, worldBox } from "../../src/model/transforms.ts";
import type { Model } from "../../src/model/types.ts";

const id = (m: Model, name: string) =>
  Object.values(m.instances).find((i) => i.name === name)?.id as string;
const v = (x: number, y: number, z: number) => new Vector3(x, y, z);

describe("drag limits [COLL-02, COLL-05, COLL-06]", () => {
  test("touching boxes don't overlap; boxes that pass into each other do", () => {
    const m = demoTable();
    const top = obbOf(m, id(m, "Top"));
    const leg = obbOf(m, id(m, "Leg 1"));
    if (!top || !leg) throw new Error("no boxes");
    expect(obbOverlap(top, leg, 0.001)).toBe(false);
    expect(obbOverlap({ ...top, c: top.c.clone().add(v(0, 0, -0.1)) }, leg, 0.001)).toBe(true);
  });

  test("an apron moving back stops flush against the back apron", () => {
    const m = demoTable();
    const set = movingSet(m, [id(m, "Front apron")]);
    const free = maxMove(set, v(0, 20, 0));
    const front = worldBox(m, id(m, "Front apron"));
    const back = worldBox(m, id(m, "Back apron"));
    expect(free.y).toBeCloseTo(back.min.y - front.max.y, 9);
    // Up is blocked by the top resting on it; down is free (the legs are beside it).
    expect(maxMove(set, v(0, 0, 5)).z).toBeCloseTo(0, 9);
    expect(maxMove(set, v(0, 0, -5)).z).toBeCloseTo(-5, 9);
    // The top can't go down at all: it sits on the legs and aprons.
    expect(maxMove(movingSet(m, [id(m, "Top")]), v(0, 0, -3)).z).toBeCloseTo(0, 9);
  });

  test("a part already overlapping can move freely until clear [COLL-05]", () => {
    const store = createModelStore(demoTable());
    const shelf = id(store.current(), "Shelf");
    store.dispatch(moveBy, { insts: [shelf], delta: [-0.5, -0.5, 0] });
    const set = movingSet(store.current(), [shelf]);
    expect(set.obstacles.some((o) => store.current().instances[o.id]?.name === "Leg 1")).toBe(
      false,
    );
    expect(maxMove(set, v(-0.5, 0, 0)).x).toBeCloseTo(-0.5, 9);
  });

  test("linked legs move as a group: a mirrored copy moving toward the other stops [COLL-06]", () => {
    const m = demoTable();
    // Leg 1 moving +X: its X-mirrored copy moves −X; nothing between them below the aprons, but
    // the shelf is in the way of both at z 6..6.7.
    const set = movingSet(m, [id(m, "Leg 1")]);
    expect(set.ids).toHaveLength(4);
    const free = maxMove(set, v(5, 0, 0));
    // The legs touch the shelf's corners only diagonally, so the shelf isn't across their path;
    // the aprons are (above, z 23.25..27.25): they're already touching the legs' inner faces.
    expect(free.x).toBeCloseTo(0, 9);
    // Moving outward (−X for Leg 1, +X for its mirror) is free.
    expect(maxMove(set, v(-2, 0, 0)).x).toBeCloseTo(-2, 9);
  });

  test("rotation stops before turning into a neighbour; stretch stops at the face it meets", () => {
    const store = createModelStore(demoTable());
    const m = store.current();
    const shelf = id(m, "Shelf");
    // The shelf can turn a full quarter about its center: its corners only graze the legs.
    const c = worldBox(m, shelf).getCenter(new Vector3());
    expect(maxRotate(movingSet(m, [shelf]), v(0, 0, 1), c, Math.PI / 2)).toBeCloseTo(
      Math.PI / 2,
      9,
    );
    // The front apron's ends sit against the legs: turning it about Z is blocked at once.
    const apron = id(m, "Front apron");
    const ac = worldBox(m, apron).getCenter(new Vector3());
    // (Within the touching tolerance: a few thousandths of a radian.)
    expect(maxRotate(movingSet(m, [apron]), v(0, 0, 1), ac, Math.PI / 6)).toBeLessThan(0.01);
    // After turning the shelf a little nothing overlaps it yet.
    store.dispatch(rotateAbout, {
      insts: [shelf],
      axis: [0, 0, 1],
      angle: 0.2,
      pivot: c.toArray() as [number, number, number],
    });
    expect(movingSet(store.current(), [shelf]).obstacles.length).toBe(7);
    // The apron's L+ end face growing meets Leg 2 at once.
    const set = movingSet(m, sharingDefinitions(m, [apron]));
    const lp = faceWorld(m, apron, "L+");
    expect(maxStretch(set, [{ id: apron, normal: lp.normal }], 3)).toBeCloseTo(0, 9);
  });
});

describe("property limits [MEAS-05]", () => {
  test("sizes and positions stop at the nearest part", async () => {
    const { sizeLimit, positionLimits } = await import("../../src/collision/limits.ts");
    const m = demoTable();
    // The apron's ends already touch the legs.
    expect(sizeLimit(m, id(m, "Front apron"), "L")).toBeCloseTo(16.5, 9);
    // The top rests on the legs and aprons: it can go up freely, not down.
    const top = positionLimits(m, id(m, "Top"), 2);
    expect(top.min).toBeCloseTo(27.25, 9);
    expect(top.max).toBeUndefined();
    // The shelf can drop to the floor? Nothing is under it: no lower limit.
    expect(positionLimits(m, id(m, "Shelf"), 2).min).toBeUndefined();
  });
});
