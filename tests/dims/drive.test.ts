import { describe, expect, test } from "bun:test";
import { demoTable } from "../../src/app/demo.ts";
import { createModelStore } from "../../src/commands/store.ts";
import { autoDimensions } from "../../src/dims/auto.ts";
import { drivenCommand } from "../../src/dims/drive.ts";
import { worldBox } from "../../src/model/transforms.ts";
import type { Model } from "../../src/model/types.ts";

const id = (m: Model, name: string) =>
  Object.values(m.instances).find((i) => i.name === name)?.id as string;

describe("driving dimensions [DIM-09, PARAM-04]", () => {
  test("a size stretches the part from its + face (and its linked copies)", () => {
    const store = createModelStore(demoTable());
    const m = store.current();
    const dim = autoDimensions(m, "front").find(
      (d) => d.kind === "size" && d.inst === id(m, "Leg 1") && d.axis === 2,
    );
    if (!dim) throw new Error("no leg height");
    const r = drivenCommand(m, dim, 30);
    if (!r.ok) throw new Error(r.message);
    expect(store.dispatch(r.command, r.args).ok).toBe(true);
    const after = store.current();
    // All four legs (linked) grow upward. The demo has no joints, so nothing else is carried
    // (propagation follows joints: tests/commands/propagate.test.ts).
    for (const n of ["Leg 1", "Leg 2", "Leg 3", "Leg 4"]) {
      expect(worldBox(after, id(after, n)).max.z).toBeCloseTo(30, 6);
      expect(worldBox(after, id(after, n)).min.z).toBeCloseTo(0, 6);
    }
  });

  test("a gap moves the far part", () => {
    const store = createModelStore(demoTable());
    const m = store.current();
    const dim = autoDimensions(m, "front").find((d) => d.kind === "gap" && d.axis === 2);
    if (!dim || dim.drive?.kind !== "gap") throw new Error("no shelf gap");
    const far = dim.drive.move;
    const before = worldBox(m, far).min.z;
    const r = drivenCommand(m, dim, 10);
    if (!r.ok) throw new Error(r.message);
    store.dispatch(r.command, r.args);
    expect(worldBox(store.current(), far).min.z).toBeCloseTo(before + 10 - dim.value, 6);
  });

  test("overall dimensions and bad values are refused with a reason", () => {
    const m = demoTable();
    const dims = autoDimensions(m, "front");
    const overall = dims.find((d) => d.kind === "overall");
    const size = dims.find((d) => d.kind === "size");
    const gap = dims.find((d) => d.kind === "gap");
    if (!overall || !size || !gap) throw new Error("missing dims");
    expect(drivenCommand(m, overall, 30)).toMatchObject({ ok: false });
    expect(drivenCommand(m, size, 0)).toMatchObject({ ok: false });
    expect(drivenCommand(m, gap, -1)).toMatchObject({ ok: false });
  });
});

import { Vector3 } from "three";
import { describeMeasurement } from "../../src/dims/measure.ts";

describe("measure [DIM-14]", () => {
  test("distance and its components", () => {
    const d = describeMeasurement({ a: new Vector3(0, 0, 0), b: new Vector3(3, -4, 0) }, (v) =>
      String(+v.toFixed(3)),
    );
    expect(d).toEqual({ distance: "5", parts: "ΔX 3, ΔY 4, ΔZ 0" });
  });
});
