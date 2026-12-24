import { describe, expect, test } from "bun:test";
import {
  addParameter,
  removeParameter,
  updateParameter,
} from "../../src/commands/parameterCommands.ts";
import { moveBy, moveTo } from "../../src/commands/partCommands.ts";
import { stretchFace } from "../../src/commands/propagate.ts";
import { createModelStore } from "../../src/commands/store.ts";
import { createEmptyModel } from "../../src/model/factory.ts";
import { bodySize, resolvedPlacement } from "../../src/model/transforms.ts";
import { FLAT, instId, ok, part } from "../fixtures/build.ts";

function setup() {
  const store = createModelStore(createEmptyModel({ units: "in" }));
  part(store, "board", "Shelf", [20, 10, 0.75], [0, 0, 0], FLAT);
  part(store, "board", "Rail", [20, 2, 0.75], [0, 20, 0], FLAT);
  ok(store.dispatch(addParameter, { name: "case_width", expr: "30" }), "add");
  ok(store.dispatch(addParameter, { name: "stock", expr: "3/4" }), "add");
  const shelf = instId(store.current(), "Shelf");
  return { store, shelf };
}
const size = (store: ReturnType<typeof setup>["store"], name: string) => {
  const m = store.current();
  const inst = m.instances[instId(m, name)];
  const def = inst && m.definitions[inst.defId];
  return def ? bodySize(def) : [];
};

describe("parameter commands [PARAM-05]", () => {
  test("adding checks the name, duplicates and the expression", () => {
    const { store } = setup();
    expect(store.dispatch(addParameter, { name: "2x", expr: "1" }).ok).toBe(false);
    expect(store.dispatch(addParameter, { name: "stock", expr: "1" }).ok).toBe(false);
    expect(store.dispatch(addParameter, { name: "x", expr: "y + 1" }).ok).toBe(false);
    expect(store.dispatch(addParameter, { name: "inner", expr: "case_width - 2*stock" }).ok).toBe(
      true,
    );
    expect(store.current().parameters?.map((p) => p.name)).toEqual([
      "case_width",
      "stock",
      "inner",
    ]);
  });

  test("a bound size follows its parameters, in one undo step per change", () => {
    const { store, shelf } = setup();
    ok(
      store.dispatch(stretchFace, {
        inst: shelf,
        face: "L+",
        value: 28.5,
        expr: "case_width - 2*stock",
      }),
      "bind",
    );
    expect(size(store, "Shelf")[0]).toBe(28.5);
    ok(store.dispatch(updateParameter, { name: "case_width", next: { expr: "36" } }), "change");
    expect(size(store, "Shelf")[0]).toBe(34.5);
    ok(store.dispatch(updateParameter, { name: "stock", next: { expr: "1" } }), "change");
    expect(size(store, "Shelf")[0]).toBe(34);
    store.undo();
    expect(size(store, "Shelf")[0]).toBe(34.5);
    expect(store.current().parameters?.[1]?.expr).toBe("3/4");
    // Stretching by hand ends the binding.
    ok(store.dispatch(stretchFace, { inst: shelf, face: "L+", value: 20 }), "unbind");
    ok(store.dispatch(updateParameter, { name: "case_width", next: { expr: "40" } }), "change");
    expect(size(store, "Shelf")[0]).toBe(20);
  });

  test("a bound position follows; moving that coordinate by hand ends its binding", () => {
    const { store } = setup();
    const rail = instId(store.current(), "Rail");
    ok(
      store.dispatch(moveTo, { inst: rail, position: [0, 30, 0], exprs: { y: "case_width" } }),
      "bind",
    );
    ok(store.dispatch(updateParameter, { name: "case_width", next: { expr: "24" } }), "change");
    const at = () =>
      resolvedPlacement(store.current(), store.current().instances[rail] as never).position;
    expect(at()[1]).toBe(24);
    ok(store.dispatch(moveBy, { insts: [rail], delta: [5, 0, 0] }), "move x");
    expect(store.current().instances[rail]?.exprs).toEqual({ y: "case_width" });
    ok(store.dispatch(moveBy, { insts: [rail], delta: [0, 1, 0] }), "move y");
    expect(store.current().instances[rail]?.exprs).toBeUndefined();
  });

  test("renaming renames every use; a used parameter can't be deleted", () => {
    const { store, shelf } = setup();
    ok(store.dispatch(addParameter, { name: "inner", expr: "case_width - 2*stock" }), "add");
    ok(
      store.dispatch(stretchFace, { inst: shelf, face: "L+", value: 28.5, expr: "inner" }),
      "bind",
    );
    ok(store.dispatch(updateParameter, { name: "stock", next: { name: "thick" } }), "rename");
    expect(store.current().parameters?.[2]?.expr).toBe("case_width - 2*thick");
    ok(store.dispatch(updateParameter, { name: "inner", next: { name: "shelf_len" } }), "rename");
    const def = Object.values(store.current().definitions).find((d) => d.exprs);
    expect(def?.exprs).toEqual({ L: "shelf_len" });
    const r = store.dispatch(removeParameter, { name: "thick" });
    expect(r).toMatchObject({ ok: false, error: "thick is used by shelf_len." });
    expect(store.dispatch(removeParameter, { name: "shelf_len" })).toMatchObject({
      error: "shelf_len is used by Shelf.",
    });
  });

  test("a change that makes a cycle, or a bound size not positive, is refused whole", () => {
    const { store, shelf } = setup();
    ok(store.dispatch(addParameter, { name: "inner", expr: "case_width - 2*stock" }), "add");
    ok(
      store.dispatch(stretchFace, { inst: shelf, face: "L+", value: 28.5, expr: "inner" }),
      "bind",
    );
    expect(
      store.dispatch(updateParameter, { name: "case_width", next: { expr: "inner + 1" } }).ok,
    ).toBe(false);
    expect(store.dispatch(updateParameter, { name: "case_width", next: { expr: "1" } }).ok).toBe(
      false,
    );
    expect(size(store, "Shelf")[0]).toBe(28.5);
    expect(store.current().parameters?.[0]?.expr).toBe("30");
  });
});
