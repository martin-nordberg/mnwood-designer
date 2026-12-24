import { describe, expect, test } from "bun:test";
import { createAssembly } from "../../src/commands/assemblyCommands.ts";
import { arrayLinear, arrayPolar } from "../../src/commands/linkCommands.ts";
import { createModelStore } from "../../src/commands/store.ts";
import { createEmptyModel } from "../../src/model/factory.ts";
import { resolvedPlacement, worldBox } from "../../src/model/transforms.ts";
import type { Model } from "../../src/model/types.ts";
import { FLAT, instId, ok, part } from "../fixtures/build.ts";

function setup() {
  const store = createModelStore(createEmptyModel({ units: "in" }));
  part(store, "board", "Slat", [10, 2, 0.75], [0, 0, 0], FLAT);
  return { store, slat: instId(store.current(), "Slat") };
}
const names = (m: Model) =>
  m.rootItems.map((r) => m.instances[r.id]?.name ?? m.assemblies[r.id]?.name);
const at = (m: Model, name: string) => {
  const inst = m.instances[instId(m, name)];
  return inst ? resolvedPlacement(m, inst).position.map((v) => Math.round(v * 1e9) / 1e9) : [];
};

describe("linear array [DUP-05]", () => {
  test("count in all, each a step on; linked; in order; one undo step", () => {
    const { store, slat } = setup();
    ok(store.dispatch(arrayLinear, { insts: [slat], count: 4, step: [0, 3, 0] }), "array");
    const m = store.current();
    expect(names(m)).toEqual(["Slat", "Slat 2", "Slat 3", "Slat 4"]);
    expect(["Slat", "Slat 2", "Slat 3", "Slat 4"].map((n) => at(m, n)[1])).toEqual([0, 3, 6, 9]);
    const groups = new Set(Object.values(m.instances).map((i) => i.link?.groupId));
    expect(groups.size).toBe(1);
    store.undo();
    expect(names(store.current())).toEqual(["Slat"]);
  });
  test("spread: the last one at the distance, the rest evenly between", () => {
    const { store, slat } = setup();
    ok(
      store.dispatch(arrayLinear, { insts: [slat], count: 5, step: [0, 20, 0], spread: true }),
      "array",
    );
    expect(
      ["Slat", "Slat 2", "Slat 3", "Slat 4", "Slat 5"].map((n) => at(store.current(), n)[1]),
    ).toEqual([0, 5, 10, 15, 20]);
  });
  test("bad counts and no spacing are refused", () => {
    const { store, slat } = setup();
    expect(store.dispatch(arrayLinear, { insts: [slat], count: 1, step: [1, 0, 0] }).ok).toBe(
      false,
    );
    expect(store.dispatch(arrayLinear, { insts: [slat], count: 2.5, step: [1, 0, 0] }).ok).toBe(
      false,
    );
    expect(store.dispatch(arrayLinear, { insts: [slat], count: 3, step: [0, 0, 0] }).ok).toBe(
      false,
    );
  });
  test("an array of a whole assembly makes assemblies, named in order", () => {
    const { store, slat } = setup();
    part(store, "board", "Cleat", [2, 2, 0.75], [0, 0, 0.75], FLAT);
    const m0 = store.current();
    ok(
      store.dispatch(createAssembly, {
        items: [
          { kind: "inst", id: slat },
          { kind: "inst", id: instId(m0, "Cleat") },
        ],
        name: "Rung",
        id: "r",
      }),
      "group",
    );
    ok(
      store.dispatch(arrayLinear, {
        insts: [slat, instId(m0, "Cleat")],
        count: 3,
        step: [0, 4, 0],
      }),
      "array",
    );
    expect(names(store.current())).toEqual(["Rung", "Rung 2", "Rung 3"]);
  });
});

describe("polar array [DUP-06]", () => {
  test("six around Z over a full turn, every 60°", () => {
    const { store, slat } = setup();
    ok(
      store.dispatch(arrayPolar, { insts: [slat], count: 6, center: [5, 10, 0], axis: [0, 0, 1] }),
      "array",
    );
    const m = store.current();
    expect(names(m)).toHaveLength(6);
    // Each copy's box center sits on the circle about (5, 10) through the slat's center (5, 1).
    const centers = Object.keys(m.instances).map((id) => {
      const b = worldBox(m, id);
      return [(b.min.x + b.max.x) / 2 - 5, (b.min.y + b.max.y) / 2 - 10];
    });
    for (const [x, y] of centers) expect(Math.hypot(x ?? 0, y ?? 0)).toBeCloseTo(9, 9);
    const angles = centers
      .map(([x, y]) => Math.round((Math.atan2(y ?? 0, x ?? 0) * 180) / Math.PI))
      .sort((a, b) => a - b);
    expect(angles).toEqual([-150, -90, -30, 30, 90, 150]);
  });
  test("over less than a turn, both ends included", () => {
    const { store, slat } = setup();
    ok(
      store.dispatch(arrayPolar, {
        insts: [slat],
        count: 3,
        center: [0, 0, 0],
        axis: [0, 0, 1],
        angle: 90,
      }),
      "array",
    );
    const m = store.current();
    const q = Object.values(m.instances).map((i) => resolvedPlacement(m, i).rotation);
    // 0°, 45°, 90° about Z: quaternion z = sin(θ/2).
    const round = (v: number) => Math.round(v * 1e6) / 1e6;
    const expected = [0, 22.5, 45].map((d) => round(Math.sin((d * Math.PI) / 180)));
    expect(q.map((r) => round(Math.abs(r[2]))).sort()).toEqual(expected);
  });
});
