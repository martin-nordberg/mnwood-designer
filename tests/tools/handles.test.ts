import { describe, expect, test } from "bun:test";
import { Vector3 } from "three";
import { demoTable } from "../../src/app/demo.ts";
import { createModelStore } from "../../src/commands/store.ts";
import { worldBox } from "../../src/model/transforms.ts";
import { dragCommand } from "../../src/tools/handleDrag.ts";
import { type Glyph, glyphAt, handleSet, screenAngle } from "../../src/tools/handles.ts";

const FRONT = { right: [1, 0, 0], up: [0, 0, 1], dir: [0, 1, 0] };
const round = (v: Vector3) => v.toArray().map((x) => Math.round(x * 1e4) / 1e4 + 0);

function setup(name: string) {
  const store = createModelStore(demoTable());
  const m = store.current();
  const id = Object.values(m.instances).find((i) => i.name === name)?.id as string;
  const set = handleSet(m, [id]);
  if (!set) throw new Error("no handles");
  return { store, id, set };
}

function run(store: ReturnType<typeof createModelStore>, c: ReturnType<typeof dragCommand>) {
  if (!c) throw new Error("no command");
  const r = store.dispatch(c.command, c.args);
  expect(r.ok).toBe(true);
  return c;
}

describe("handle drags [SEL-14, SEL-15, PART-11]", () => {
  test("stretching a face keeps the opposite face fixed; the size snaps to the step", () => {
    const { store, id, set } = setup("Shelf");
    const before = worldBox(store.current(), id);
    const spec = set.stretch.find((s) => s.face === "L-");
    if (!spec) throw new Error("no L- handle");
    // 10 px per inch; drag the L- arrow (pointing −X) 31 px outward: +3.1 → 3 1/8 on the 1/8 step.
    const glyph: Glyph = {
      kind: "stretch",
      id: "s",
      spec,
      base: { x: 0, y: 0 },
      tip: { x: -26, y: 0 },
      unit: { x: -1, y: 0 },
      pxPerUnit: 10,
    };
    const c = run(
      store,
      dragCommand({
        model: store.current(),
        glyph,
        set,
        start: { x: 0, y: 0 },
        now: { x: -31, y: 4 },
        unitsPerPx: 0.1,
        view: FRONT,
        angle: 0,
        step: 0.125,
        snap: true,
      }),
    );
    expect(c.what).toBe("Length");
    const after = worldBox(store.current(), id);
    expect(after.max.x).toBeCloseTo(before.max.x, 9);
    expect(after.min.x).toBeCloseTo(before.min.x - 3.125, 9);
  });

  test("move arrows go along one axis; the plane square moves in the view's plane", () => {
    const { store, id, set } = setup("Shelf");
    const before = worldBox(store.current(), id);
    const glyph: Glyph = {
      kind: "move",
      id: "m",
      axis: 2,
      dir: new Vector3(0, 0, 1),
      base: { x: 0, y: 0 },
      tip: { x: 0, y: -62 },
      unit: { x: 0, y: -1 },
      pxPerUnit: 10,
    };
    run(
      store,
      dragCommand({
        model: store.current(),
        glyph,
        set,
        start: { x: 0, y: 0 },
        now: { x: 40, y: -21 },
        unitsPerPx: 0.1,
        view: FRONT,
        angle: 0,
        step: 0.125,
        snap: true,
      }),
    );
    expect(round(worldBox(store.current(), id).min)).toEqual(
      round(before.min.clone().add(new Vector3(0, 0, 2.125))),
    );
    const plane: Glyph = {
      kind: "plane",
      id: "p",
      normal: new Vector3(0, -1, 0),
      axes: [0, 2],
      base: { x: 0, y: 0 },
      at: { x: 18, y: -18 },
    };
    run(
      store,
      dragCommand({
        model: store.current(),
        glyph: plane,
        set: handleSet(store.current(), [id]) ?? set,
        start: { x: 0, y: 0 },
        now: { x: 20, y: 10 },
        unitsPerPx: 0.1,
        view: FRONT,
        angle: 0,
        step: 0.125,
        snap: true,
      }),
    );
    expect(round(worldBox(store.current(), id).min)).toEqual(
      round(before.min.clone().add(new Vector3(2, 0, 2.125 - 1))),
    );
  });

  test("the ring rotates about the view axis through the center, in 15° steps", () => {
    const { store, id, set } = setup("Shelf");
    const before = worldBox(store.current(), id);
    const glyph: Glyph = {
      kind: "rotate",
      id: "r",
      axis: new Vector3(0, 0, 1),
      base: { x: 0, y: 0 },
      radius: 84,
    };
    const c = run(
      store,
      dragCommand({
        model: store.current(),
        glyph,
        set,
        start: { x: 84, y: 0 },
        now: { x: 0, y: -84 },
        unitsPerPx: 0.1,
        view: FRONT,
        angle: (88 * Math.PI) / 180,
        step: 0.125,
        snap: true,
      }),
    );
    expect(c.value).toBeCloseTo(90, 9);
    const after = worldBox(store.current(), id);
    expect(round(after.getCenter(new Vector3()))).toEqual(round(before.getCenter(new Vector3())));
    expect(after.max.x - after.min.x).toBeCloseTo(before.max.y - before.min.y, 6);
  });

  test("hit-testing and ring angles", () => {
    const glyphs: Glyph[] = [
      { kind: "rotate", id: "r", axis: new Vector3(0, 0, 1), base: { x: 100, y: 100 }, radius: 84 },
      {
        kind: "move",
        id: "m",
        axis: 0,
        dir: new Vector3(1, 0, 0),
        base: { x: 100, y: 100 },
        tip: { x: 162, y: 100 },
        unit: { x: 1, y: 0 },
        pxPerUnit: 10,
      },
    ];
    expect(glyphAt(glyphs, { x: 160, y: 103 })?.id).toBe("m");
    expect(glyphAt(glyphs, { x: 100, y: 18 })?.id).toBe("r");
    expect(glyphAt(glyphs, { x: 120, y: 120 })).toBeUndefined();
    expect(screenAngle({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: -1 })).toBeCloseTo(
      Math.PI / 2,
      9,
    );
  });

  test("locked parts get no handles", () => {
    const { store, id } = setup("Top");
    const m = store.current();
    const locked = {
      ...m,
      instances: { ...m.instances, [id]: { ...(m.instances[id] as object), locked: true } },
    };
    expect(handleSet(locked as never, [id])).toBeUndefined();
  });
});
