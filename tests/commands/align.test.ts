import { describe, expect, test } from "bun:test";
import { alignParts, distributeParts } from "../../src/commands/align.ts";
import { createModelStore } from "../../src/commands/store.ts";
import { createEmptyModel } from "../../src/model/factory.ts";
import { worldBox } from "../../src/model/transforms.ts";
import { FLAT, instId, ok, part } from "../fixtures/build.ts";

function three() {
  const store = createModelStore(createEmptyModel({ units: "in" }));
  part(store, "board", "A", [10, 2, 1], [0, 0, 0], FLAT);
  part(store, "board", "B", [6, 3, 1], [13, 5, 2], FLAT);
  part(store, "board", "C", [4, 4, 1], [30, 9, 7], FLAT);
  const m = store.current();
  return { store, ids: ["A", "B", "C"].map((n) => instId(m, n)) };
}

describe("align and distribute [SEL-19]", () => {
  test("faces flush and centers lined up with the last part picked, which stays put", () => {
    const { store, ids } = three();
    const [a, b, c] = ids as [string, string, string];
    ok(store.dispatch(alignParts, { insts: [a, b, c], axis: 1, mode: "min" }), "align");
    let m = store.current();
    for (const id of ids) expect(worldBox(m, id).min.y).toBeCloseTo(9, 9);
    expect(worldBox(m, c).min.x).toBe(30); // only along the axis
    ok(store.dispatch(alignParts, { insts: [c, b, a], axis: 2, mode: "max" }), "align top");
    m = store.current();
    for (const id of ids) expect(worldBox(m, id).max.z).toBeCloseTo(1, 9);
    ok(store.dispatch(alignParts, { insts: [b, a], axis: 0, mode: "center" }), "center");
    m = store.current();
    expect(worldBox(m, b).min.x + worldBox(m, b).max.x).toBeCloseTo(10, 9);
    expect(alignParts.label({ insts: [b, a], axis: 0, mode: "center" }, m)).toBe("Center on X");
  });

  test("even gaps, or evenly spaced centers, between the outer two", () => {
    const { store, ids } = three();
    ok(store.dispatch(distributeParts, { insts: ids, axis: 0, mode: "gaps" }), "gaps");
    let m = store.current();
    const [a, b, c] = ids.map((id) => worldBox(m, id));
    // Span 0..34, parts 10 + 6 + 4 wide: two gaps of 7.
    expect((b?.min.x ?? 0) - (a?.max.x ?? 0)).toBeCloseTo(7, 9);
    expect((c?.min.x ?? 0) - (b?.max.x ?? 0)).toBeCloseTo(7, 9);
    expect(a?.min.x).toBe(0);
    expect(c?.min.x).toBe(30);
    store.undo();
    ok(store.dispatch(distributeParts, { insts: ids, axis: 0, mode: "centers" }), "centers");
    m = store.current();
    const mid = (id: string) => (worldBox(m, id).min.x + worldBox(m, id).max.x) / 2;
    expect(mid(ids[1] as string)).toBeCloseTo((5 + 32) / 2, 9);
  });

  test("too few parts, or parts wider than the space, are refused", () => {
    const { store, ids } = three();
    expect(
      store.dispatch(distributeParts, { insts: ids.slice(0, 2), axis: 0, mode: "gaps" }).ok,
    ).toBe(false);
    expect(store.dispatch(alignParts, { insts: ids.slice(0, 1), axis: 0, mode: "min" }).ok).toBe(
      false,
    );
    // On Y the parts (2 + 3 + 4 deep) don't fit between A's front (0) and C's back (13)? They do;
    // on Z they don't: 0..8 holds three 1-thick boards fine, so squeeze them first.
    ok(store.dispatch(alignParts, { insts: ids, axis: 2, mode: "min" }), "flat");
    expect(store.dispatch(distributeParts, { insts: ids, axis: 2, mode: "gaps" }).ok).toBe(false);
  });
});
