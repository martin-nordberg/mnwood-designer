import { describe, expect, test } from "bun:test";
import {
  duplicateLinked,
  makeUnique,
  mirrorParts,
  moveRotateMatrix,
} from "../../src/commands/linkCommands.ts";
import { createPart, moveBy, setSize, updateDefinitions } from "../../src/commands/partCommands.ts";
import { createModelStore } from "../../src/commands/store.ts";
import { createEmptyModel } from "../../src/model/factory.ts";
import { matrixToAffine, worldBox } from "../../src/model/transforms.ts";
import type { Model } from "../../src/model/types.ts";

const id = (m: Model, name: string) =>
  Object.values(m.instances).find((i) => i.name === name)?.id as string;
const box = (m: Model, name: string) => {
  const b = worldBox(m, id(m, name));
  return [...b.min.toArray(), ...b.max.toArray()].map((v) => +v.toFixed(6) + 0);
};

function oneLeg() {
  const store = createModelStore(createEmptyModel({ units: "in" }));
  store.dispatch(createPart, {
    kind: "board",
    name: "Leg 1",
    shape: { length: 1.5, width: 1.5, thickness: 28 },
    placement: { position: [0, 0, 0], rotation: [0, 0, 0, 1], mirrored: false },
  } as never);
  return store;
}

describe("linked duplicates [DUP-01, DUP-04, DUP-07]", () => {
  test("duplicate by translation: a linked copy, named next, in one undo step", () => {
    const store = oneLeg();
    const r = store.dispatch(duplicateLinked, {
      insts: [id(store.current(), "Leg 1")],
      transform: matrixToAffine(moveRotateMatrix([10, 0, 0])),
    });
    expect(r.ok).toBe(true);
    const m = store.current();
    expect(box(m, "Leg 2")).toEqual([10, 0, 0, 11.5, 1.5, 28]);
    const [a, b] = [m.instances[id(m, "Leg 1")], m.instances[id(m, "Leg 2")]];
    expect(a?.defId).toBe(b?.defId as string);
    expect(a?.link?.groupId).toBe(b?.link?.groupId as string);
    expect(Object.values(m.linkGroups)[0]?.kind).toBe("translate");
    expect(m.rootItems.map((r) => m.instances[r.id]?.name)).toEqual(["Leg 1", "Leg 2"]);
    store.undo();
    expect(Object.keys(store.current().instances)).toHaveLength(1);
  });

  test("with rotation: about Z through the selection's center", () => {
    const store = oneLeg();
    store.dispatch(duplicateLinked, {
      insts: [id(store.current(), "Leg 1")],
      transform: matrixToAffine(moveRotateMatrix([5, 0, 0], 90, [0.75, 0.75, 14])),
    });
    const m = store.current();
    expect(box(m, "Leg 2")).toEqual([5, 0, 0, 6.5, 1.5, 28]);
    expect(Object.values(m.linkGroups)[0]?.kind).toBe("mixed");
  });

  test("linked copies share sizes and material; moving one keeps the pattern; make unique breaks it", () => {
    const store = oneLeg();
    store.dispatch(duplicateLinked, {
      insts: [id(store.current(), "Leg 1")],
      transform: matrixToAffine(moveRotateMatrix([10, 0, 0])),
    });
    const m = store.current();
    store.dispatch(setSize, { inst: id(m, "Leg 2"), axis: "T", value: 30 });
    expect(box(store.current(), "Leg 1")[5]).toBe(30);
    const def = store.current().instances[id(m, "Leg 1")]?.defId as string;
    store.dispatch(updateDefinitions, {
      defs: [def],
      changes: { material: { kind: "species", id: "cherry" } },
    });
    expect(store.current().definitions[def]?.material.id).toBe("cherry");
    // Moving the copy moves the base: both legs move the same way (a translation group).
    store.dispatch(moveBy, { insts: [id(m, "Leg 2")], delta: [0, 2, 0] });
    expect(box(store.current(), "Leg 1")[1]).toBe(2);
    store.dispatch(makeUnique, { inst: id(m, "Leg 2") });
    const n = store.current();
    const leg2 = n.instances[id(n, "Leg 2")];
    expect(leg2?.defId).not.toBe(def);
    expect(leg2?.link).toBeUndefined();
    // The group of one dissolved; Leg 1 keeps where it was.
    expect(n.instances[id(n, "Leg 1")]?.link).toBeUndefined();
    expect(Object.keys(n.linkGroups)).toHaveLength(0);
    expect(box(n, "Leg 1")).toEqual([0, 2, 0, 1.5, 3.5, 30]);
    expect(box(n, "Leg 2")).toEqual([10, 2, 0, 11.5, 3.5, 30]);
    store.dispatch(setSize, { inst: id(n, "Leg 2"), axis: "T", value: 20 });
    expect(box(store.current(), "Leg 1")[5]).toBe(30);
  });

  test("four legs by mirroring twice: ops I, Mx, My, MxMy; moving one moves all toward the center", () => {
    const store = oneLeg();
    const m0 = store.current();
    const m1 = mirrorParts([id(m0, "Leg 1")], [10, 0, 0], [1, 0, 0]);
    store.dispatch(m1.command, m1.args);
    const m2 = mirrorParts(
      [id(store.current(), "Leg 1"), id(store.current(), "Leg 2")],
      [0, 8, 0],
      [0, 1, 0],
    );
    store.dispatch(m2.command, m2.args);
    const m = store.current();
    expect(Object.keys(m.instances)).toHaveLength(4);
    expect(new Set(Object.values(m.instances).map((i) => i.link?.groupId)).size).toBe(1);
    expect(Object.values(m.linkGroups)[0]?.kind).toBe("mirror");
    expect(box(m, "Leg 2")).toEqual([18.5, 0, 0, 20, 1.5, 28]);
    expect(box(m, "Leg 3")).toEqual([0, 14.5, 0, 1.5, 16, 28]);
    expect(box(m, "Leg 4")).toEqual([18.5, 14.5, 0, 20, 16, 28]);
    expect(
      Object.values(m.instances)
        .map((i) => i.placement.mirrored)
        .filter(Boolean),
    ).toHaveLength(2);
    // Leg 1 moves 1″ toward the center (+X): its mirror moves −X, and so on [§5.2].
    store.dispatch(moveBy, { insts: [id(m, "Leg 1")], delta: [1, 0, 0] });
    const n = store.current();
    expect(box(n, "Leg 1")[0]).toBe(1);
    expect(box(n, "Leg 2")[3]).toBe(19);
    expect(box(n, "Leg 4")[3]).toBe(19);
    // Stretching one stretches all in their own frames: the mirrored ones too.
    store.dispatch(setSize, { inst: id(n, "Leg 4"), axis: "L", value: 2, fixed: "-" });
    const s = store.current();
    for (const leg of ["Leg 1", "Leg 2", "Leg 3", "Leg 4"]) {
      const b = box(s, leg);
      expect((b[3] as number) - (b[0] as number)).toBeCloseTo(2, 9);
    }
  });
});
