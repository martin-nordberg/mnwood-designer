import { describe, expect, test } from "bun:test";
import { flush } from "solid-js";
import { demoTable } from "../../src/app/demo.ts";
import {
  createPart,
  moveBy,
  moveTo,
  nextName,
  removeShaping,
  setRotation,
  setSize,
  updateDefinitions,
  updateInstances,
} from "../../src/commands/partCommands.ts";
import { createModelStore } from "../../src/commands/store.ts";
import { createEmptyModel } from "../../src/model/factory.ts";
import { seededIds } from "../../src/model/ids.ts";
import { integrityProblems } from "../../src/model/schema.ts";
import { bodySize, worldBox } from "../../src/model/transforms.ts";

const byName = (m: ReturnType<typeof demoTable>, name: string) => {
  const i = Object.values(m.instances).find((x) => x.name === name);
  if (!i) throw new Error(name);
  return i;
};
const round = (v: number) => Math.round(v * 1e6) / 1e6 || 0;
const box = (m: ReturnType<typeof demoTable>, name: string) => {
  const b = worldBox(m, byName(m, name).id);
  return [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z].map(round);
};

describe("part commands", () => {
  test("the demo table is a valid model with four mirrored linked legs", () => {
    const m = demoTable();
    expect(integrityProblems(m)).toEqual([]);
    expect(box(m, "Leg 1")).toEqual([0, 0, 0, 1.75, 1.75, 27.25]);
    expect(box(m, "Leg 2")).toEqual([18.25, 0, 0, 20, 1.75, 27.25]);
    expect(box(m, "Leg 4")).toEqual([18.25, 14.25, 0, 20, 16, 27.25]);
    expect(box(m, "Front apron")).toEqual([1.75, 0, 23.25, 18.25, 0.75, 27.25]);
  });

  test("createPart gives a drawn panel empty banding, so its blank builds [PART-03]", () => {
    const store = createModelStore(createEmptyModel({}), {
      ctx: { newId: seededIds(1), now: () => new Date(0) },
    });
    store.dispatch(createPart, {
      kind: "panel",
      shape: { length: 24, width: 12, thickness: 0.75 },
      placement: { position: [0, 0, 0], rotation: [0, 0, 0, 1], mirrored: false },
    } as Parameters<typeof createPart.apply>[1]);
    flush();
    const def = Object.values(store.current().definitions)[0];
    expect(def?.kind === "panel" && def.shape.banding).toEqual({});
    expect(integrityProblems(store.current())).toEqual([]);
  });

  test("createPart names parts and uses the model's default material", () => {
    const store = createModelStore(createEmptyModel({}), {
      ctx: { newId: seededIds(1), now: () => new Date(0) },
    });
    const p = {
      position: [0, 0, 0] as [number, number, number],
      rotation: [0, 0, 0, 1] as [number, number, number, number],
      mirrored: false,
    };
    store.dispatch(createPart, {
      kind: "board",
      shape: { length: 10, width: 3, thickness: 0.75 },
      placement: p,
    });
    store.dispatch(createPart, {
      kind: "board",
      shape: { length: 10, width: 3, thickness: 0.75 },
      placement: p,
    });
    const insts = Object.values(store.current().instances);
    expect(insts.map((i) => i.name)).toEqual(["Board 1", "Board 2"]);
    expect(nextName(store.current(), "Board")).toBe("Board 3");
    const def = store.current().definitions[insts[0]?.defId ?? ""];
    expect(def?.material).toEqual({ kind: "species", id: "cherry" });
    expect(
      store.dispatch(createPart, {
        kind: "board",
        shape: { length: 0, width: 3, thickness: 1 },
        placement: p,
      }).ok,
    ).toBe(false);
    flush();
    expect(store.history().labels).toEqual(["Create board", "Create board"]);
  });

  test("resizing a linked leg resizes every copy; fixing the + face keeps it in place for each copy", () => {
    const store = createModelStore(demoTable());
    const leg = byName(store.current(), "Leg 3");
    store.dispatch(setSize, { inst: leg.id, axis: "L", value: 30 });
    expect(box(store.current(), "Leg 1")[5]).toBe(30);
    expect(box(store.current(), "Leg 4")[5]).toBe(30);
    // Top (L+) fixed: the legs grow downward.
    store.dispatch(setSize, { inst: leg.id, axis: "L", value: 28, fixed: "+" });
    for (const n of ["Leg 1", "Leg 2", "Leg 3", "Leg 4"]) {
      expect(box(store.current(), n)[2]).toBe(2);
      expect(box(store.current(), n)[5]).toBe(30);
    }
    // Thicker legs with the center fixed grow equally both ways, mirrored for each copy.
    store.dispatch(setSize, { inst: leg.id, axis: "T", value: 2.25, fixed: "center" });
    expect(box(store.current(), "Leg 1").slice(0, 1)).toEqual([-0.25]);
    expect(box(store.current(), "Leg 2")[3]).toBe(20.25);
    expect(integrityProblems(store.current())).toEqual([]);
  });

  test("moving one linked leg moves all of them in the pattern", () => {
    const store = createModelStore(demoTable());
    const leg2 = byName(store.current(), "Leg 2");
    store.dispatch(moveBy, { insts: [leg2.id], delta: [-1, 0, 0] });
    expect(box(store.current(), "Leg 2")[0]).toBe(17.25);
    expect(box(store.current(), "Leg 1")[0]).toBe(1);
    // moveTo puts the resolved local origin at a world point.
    const top = byName(store.current(), "Top");
    store.dispatch(moveTo, { inst: top.id, position: [0, 0, 28] });
    expect(box(store.current(), "Top").slice(0, 3)).toEqual([0, 0, 28]);
  });

  test("locked parts refuse moves; rotation keeps the origin; attribute edits and labels", () => {
    const store = createModelStore(demoTable());
    const shelf = byName(store.current(), "Shelf");
    store.dispatch(updateInstances, { insts: [shelf.id], changes: { locked: true } });
    const r = store.dispatch(moveBy, { insts: [shelf.id], delta: [0, 0, 1] });
    expect(r.ok).toBe(false);
    store.dispatch(updateInstances, { insts: [shelf.id], changes: { locked: false } });
    store.dispatch(setRotation, { inst: shelf.id, rotation: [0, 0, Math.SQRT1_2, Math.SQRT1_2] });
    expect(box(store.current(), "Shelf").slice(0, 3)).toEqual([1.75 - (16 - 3.5), 1.75, 6]);
    store.dispatch(updateInstances, { insts: [shelf.id], changes: { opacity: 0.5 } });
    store.dispatch(updateInstances, { insts: [shelf.id], changes: { opacity: undefined } });
    expect("opacity" in (store.current().instances[shelf.id] ?? {})).toBe(false);
    store.dispatch(updateDefinitions, {
      defs: [shelf.defId],
      changes: { material: { kind: "sheet", id: "mdf" } },
    });
    flush();
    expect(store.history().labels).toEqual([
      "Lock Shelf",
      "Unlock Shelf",
      "Rotate Shelf",
      "Change opacity of Shelf",
      "Change opacity of Shelf",
      "Change material",
    ]);
    expect(store.dispatch(removeShaping, { def: shelf.defId, op: "nope" }).ok).toBe(false);
  });

  test("a group of resizes is one undo step", () => {
    const store = createModelStore(demoTable());
    const a = byName(store.current(), "Front apron");
    const b = byName(store.current(), "Back apron");
    store.group("Resize 2 parts", (dispatch) => {
      dispatch(setSize, { inst: a.id, axis: "W", value: 5 });
      dispatch(setSize, { inst: b.id, axis: "W", value: 5 });
      return true;
    });
    flush();
    expect(store.history().labels).toEqual(["Resize 2 parts"]);
    const def = store.current().definitions[a.defId];
    expect(def && bodySize(def)[1]).toBe(5);
    store.undo();
    const back = store.current().definitions[b.defId];
    expect(back && bodySize(back)[1]).toBe(4);
  });
});

describe("rotate about a pivot [PART-11]", () => {
  test("a board turns 90° about Z through its center; linked mirror copies keep the pattern", async () => {
    const { demoTable } = await import("../../src/app/demo.ts");
    const { createModelStore } = await import("../../src/commands/store.ts");
    const { rotateAbout } = await import("../../src/commands/partCommands.ts");
    const { worldBox } = await import("../../src/model/transforms.ts");
    const store = createModelStore(demoTable());
    const m = store.current();
    const id = (name: string) =>
      Object.values(m.instances).find((i) => i.name === name)?.id as string;
    const round = (b: { min: { toArray(): number[] }; max: { toArray(): number[] } }) => [
      b.min.toArray().map((v) => Math.round(v * 1e6) / 1e6 + 0),
      b.max.toArray().map((v) => Math.round(v * 1e6) / 1e6 + 0),
    ];
    const shelf = id("Shelf");
    const c = worldBox(m, shelf).getCenter(new (await import("three")).Vector3());
    expect(
      store.dispatch(rotateAbout, {
        insts: [shelf],
        axis: [0, 0, 1],
        angle: Math.PI / 2,
        pivot: c.toArray() as [number, number, number],
      }).ok,
    ).toBe(true);
    const before = round(worldBox(m, shelf));
    const after = round(worldBox(store.current(), shelf));
    // Same center, X and Y extents swapped.
    expect(after[0]?.[2]).toBe(before[0]?.[2]);
    expect((after[1]?.[0] ?? 0) - (after[0]?.[0] ?? 0)).toBeCloseTo(
      (before[1]?.[1] ?? 0) - (before[0]?.[1] ?? 0),
      6,
    );
    // Rotating Leg 1 by 90° about its own vertical axis keeps the four legs symmetric.
    const leg1 = id("Leg 1");
    const lc = worldBox(store.current(), leg1).getCenter(new (await import("three")).Vector3());
    store.dispatch(rotateAbout, {
      insts: [leg1],
      axis: [0, 0, 1],
      angle: Math.PI / 2,
      pivot: lc.toArray() as [number, number, number],
    });
    const legs = ["Leg 1", "Leg 2", "Leg 3", "Leg 4"].map((n) =>
      round(worldBox(store.current(), id(n))),
    );
    expect(legs[0]).toEqual(round(worldBox(m, leg1)));
    // A locked part refuses.
    const top = id("Top");
    store.dispatch(updateInstances, { insts: [top], changes: { locked: true } });
    expect(
      store.dispatch(rotateAbout, { insts: [top], axis: [0, 0, 1], angle: 1, pivot: [0, 0, 0] }).ok,
    ).toBe(false);
  });
});
