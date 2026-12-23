import { describe, expect, test } from "bun:test";
import { stretchLimiter } from "../../src/collision/limits.ts";
import { addJoint } from "../../src/commands/jointCommands.ts";
import { duplicateLinked, moveRotateMatrix } from "../../src/commands/linkCommands.ts";
import { createPart, updateInstances } from "../../src/commands/partCommands.ts";
import { planStretch, stretchFace } from "../../src/commands/propagate.ts";
import { createModelStore, type ModelStore } from "../../src/commands/store.ts";
import { createEmptyModel } from "../../src/model/factory.ts";
import { matrixToAffine, worldBox } from "../../src/model/transforms.ts";
import type { FaceName, Model, Quat, Vec3 } from "../../src/model/types.ts";

const id = (m: Model, name: string) =>
  Object.values(m.instances).find((i) => i.name === name)?.id as string;
const names = (m: Model, ids: string[]) => ids.map((x) => m.instances[x]?.name).sort();

function part(
  store: ModelStore,
  name: string,
  size: Vec3,
  at: Vec3,
  rotation: Quat = [0, 0, 0, 1],
) {
  store.dispatch(createPart, {
    kind: "board",
    name,
    shape: { length: size[0], width: size[1], thickness: size[2] },
    placement: { position: at, rotation, mirrored: false },
  } as never);
}
function butt(
  store: ModelStore,
  host: string,
  hostFace: FaceName,
  guest: string,
  guestFace: FaceName,
) {
  const m = store.current();
  const r = store.dispatch(addJoint, {
    type: "butt",
    host: { inst: id(m, host), face: hostFace },
    guest: { inst: id(m, guest), face: guestFace },
  });
  if (!r.ok) throw new Error(r.error);
}

/** A 25 1/2 × 12 × 30 case: sides, top, bottom and a shelf between them, all butt-joined. */
function caseModel() {
  const store = createModelStore(createEmptyModel({ units: "in" }));
  part(store, "Left", [0.75, 12, 30], [0, 0, 0]);
  part(store, "Right", [0.75, 12, 30], [24.75, 0, 0]);
  part(store, "Bottom", [24, 12, 0.75], [0.75, 0, 0]);
  part(store, "Top", [24, 12, 0.75], [0.75, 0, 29.25]);
  part(store, "Shelf", [24, 12, 0.75], [0.75, 0, 15]);
  for (const p of ["Bottom", "Top", "Shelf"]) {
    butt(store, "Left", "L+", p, "L-");
    butt(store, "Right", "L-", p, "L+");
  }
  return store;
}

const box = (m: Model, name: string) => {
  const b = worldBox(m, id(m, name));
  return {
    min: b.min.toArray().map((v) => +v.toFixed(6)),
    max: b.max.toArray().map((v) => +v.toFixed(6)),
  };
};

describe("stretch propagation [PARAM-01..03]", () => {
  test("widening the top carries the right side; the bottom and shelf stretch; the left stays", () => {
    const store = caseModel();
    const m = store.current();
    const plan = planStretch(m, id(m, "Top"), "L+");
    expect(plan.blocked).toBeUndefined();
    expect(names(m, plan.moves)).toEqual(["Right"]);
    expect(
      names(
        m,
        plan.stretches.map((s) => s.inst),
      ),
    ).toEqual(["Bottom", "Shelf"]);
    expect(plan.stretches.every((s) => s.face === "L+")).toBe(true);
    const r = store.dispatch(stretchFace, { inst: id(m, "Top"), face: "L+", value: 30 });
    expect(r.ok).toBe(true);
    const n = store.current();
    expect(box(n, "Right").min[0]).toBe(30.75);
    expect(box(n, "Left")).toEqual(box(m, "Left"));
    for (const p of ["Top", "Bottom", "Shelf"]) expect(box(n, p).max[0]).toBe(30.75);
    for (const p of ["Top", "Bottom", "Shelf"]) expect(box(n, p).min[0]).toBe(0.75);
    // One undo step puts it all back.
    store.undo();
    expect(box(store.current(), "Right")).toEqual(box(m, "Right"));
  });

  test("stretching from the left end carries the left side the other way; shrinking works too", () => {
    const store = caseModel();
    const m = store.current();
    store.dispatch(stretchFace, { inst: id(m, "Shelf"), face: "L-", value: 20 });
    const n = store.current();
    expect(box(n, "Left").max[0]).toBe(4.75);
    expect(box(n, "Top").min[0]).toBe(4.75);
    expect(box(n, "Right")).toEqual(box(m, "Right"));
  });

  test("a face with no joints stretches alone; parts that only touch it are ignored", () => {
    const store = caseModel();
    const m = store.current();
    // The right side's top end: nothing is joined there (the top only touches its inner face).
    const plan = planStretch(m, id(m, "Right"), "T+");
    expect(plan.moves).toEqual([]);
    expect(plan.stretches).toEqual([]);
    store.dispatch(stretchFace, { inst: id(m, "Right"), face: "T+", value: 34 });
    expect(box(store.current(), "Right").max[2]).toBe(34);
    expect(box(store.current(), "Top")).toEqual(box(m, "Top"));
  });

  test("a part hanging only on the moving side moves with it", () => {
    const store = caseModel();
    part(store, "Cleat", [0.75, 12, 2], [25.5, 0, 20]);
    butt(store, "Right", "L+", "Cleat", "L-");
    const m = store.current();
    const plan = planStretch(m, id(m, "Top"), "L+");
    expect(names(m, plan.moves)).toEqual(["Cleat", "Right"]);
    store.dispatch(stretchFace, { inst: id(m, "Top"), face: "L+", value: 26 });
    expect(box(store.current(), "Cleat").min[0]).toBe(27.5);
  });

  test("a bridge that isn't square to the stretch blocks it, saying why", () => {
    const store = caseModel();
    const s = Math.sin(Math.PI / 12);
    const c = Math.cos(Math.PI / 12);
    part(store, "Brace", [24, 2, 0.75], [0.75, 0, 10], [0, 0, s, c]);
    butt(store, "Left", "L+", "Brace", "L-");
    butt(store, "Right", "L-", "Brace", "L+");
    const m = store.current();
    const plan = planStretch(m, id(m, "Top"), "L+");
    expect(plan.blocked).toContain("Brace");
    const r = store.dispatch(stretchFace, { inst: id(m, "Top"), face: "L+", value: 30 });
    expect(r.ok).toBe(false);
    expect(store.current()).toBe(m);
  });

  test("the stretch stops when a carried part meets something outside the change [COLL-06]", () => {
    const store = caseModel();
    part(store, "Wall", [1, 12, 30], [28, 0, 0]);
    const m = store.current();
    const limit = stretchLimiter(m, id(m, "Top"), "L+");
    // The right side's outer face is at 25.5; the wall at 28.
    expect(limit(10)).toBeCloseTo(2.5, 9);
    expect(limit(1)).toBeCloseTo(1, 9);
    expect(limit(-3)).toBe(-3);
  });
});

describe("stretching with linked copies [PARAM-03, DUP-04]", () => {
  test("a moving part linked (not mirrored) to a part that stays blocks the stretch, saying why", () => {
    const store = createModelStore(createEmptyModel({ units: "in" }));
    part(store, "Left", [0.75, 12, 30], [0, 0, 0]);
    const left = id(store.current(), "Left");
    // A translated linked copy as the right side.
    store.dispatch(duplicateLinked, {
      insts: [left],
      transform: matrixToAffine(moveRotateMatrix([24.75, 0, 0])),
    });
    const right = Object.keys(store.current().instances).find((x) => x !== left) as string;
    store.dispatch(updateInstances, { insts: [right], changes: { name: "Right" } });
    part(store, "Shelf", [24, 12, 0.75], [0.75, 0, 15]);
    part(store, "Cleat", [3, 12, 0.75], [25.5, 0, 15]);
    butt(store, "Left", "L+", "Shelf", "L-");
    butt(store, "Right", "L-", "Shelf", "L+");
    butt(store, "Right", "L+", "Cleat", "L-");
    const m = store.current();
    // Widening the shelf would move Right, and with it its linked copy Left, which must stay.
    expect(planStretch(m, id(m, "Shelf"), "L+").blocked).toContain("linked copy of Left");
    const r = store.dispatch(stretchFace, { inst: id(m, "Shelf"), face: "L+", value: 30 });
    expect(r.ok).toBe(false);
    // Stretching the cleat carries the whole case, Left with it: no conflict.
    const cleat = planStretch(m, id(m, "Cleat"), "L-");
    expect(cleat.blocked).toBeUndefined();
    expect(names(m, cleat.moves)).toEqual(["Left", "Right", "Shelf"]);
  });
});
