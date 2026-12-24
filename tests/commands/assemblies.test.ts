import { describe, expect, test } from "bun:test";
import {
  createAssembly,
  deleteAssembly,
  dissolveAssembly,
  moveItems,
  updateAssembly,
} from "../../src/commands/assemblyCommands.ts";
import {
  clipIds,
  copyParts,
  deleteParts,
  pasteParts,
} from "../../src/commands/clipboardCommands.ts";
import { duplicateLinked } from "../../src/commands/linkCommands.ts";
import { createModelStore } from "../../src/commands/store.ts";
import { jointsToCopy } from "../../src/joints/duplicate.ts";
import { coveredAssemblies, instancesUnder, treeOrder } from "../../src/model/assemblies.ts";
import { explodeOffsets } from "../../src/model/explode.ts";
import { createEmptyModel } from "../../src/model/factory.ts";
import type { ItemRef, Model } from "../../src/model/types.ts";
import { FLAT, instId, join, ok, part, UPRIGHT } from "../fixtures/build.ts";

const T = (x: number, y = 0, z = 0) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];

/** A door (two stiles and a rail, joined) and a loose shelf. */
function setup() {
  const store = createModelStore(createEmptyModel({ units: "in" }));
  // Upright: x from position − 3/4 to position; the rail fits between, x 3/4 to 10.
  part(store, "board", "Stile L", [20, 2, 0.75], [0.75, 0, 0], UPRIGHT);
  part(store, "board", "Stile R", [20, 2, 0.75], [10.75, 0, 0], UPRIGHT);
  part(store, "board", "Rail", [9.25, 2, 0.75], [0.75, 0, 0], FLAT);
  part(store, "board", "Shelf", [10, 8, 0.75], [30, 0, 0], FLAT);
  const m = store.current();
  const ref = (n: string): ItemRef => ({ kind: "inst", id: instId(m, n) });
  return { store, ref };
}
const names = (m: Model, r: ItemRef) => instancesUnder(m, r).map((i) => m.instances[i]?.name);
const tree = (m: Model): unknown =>
  m.rootItems.map(function show(r: ItemRef): unknown {
    if (r.kind === "inst") return m.instances[r.id]?.name;
    const a = m.assemblies[r.id];
    return { [a?.name ?? "?"]: a?.children.map(show) };
  });

describe("assemblies [ORG-01]", () => {
  test("group where the first item was; nest; ungroup in place", () => {
    const { store, ref } = setup();
    ok(
      store.dispatch(createAssembly, {
        items: [ref("Stile R"), ref("Stile L")],
        name: "Stiles",
        id: "s",
      }),
      "g",
    );
    expect(tree(store.current())).toEqual([{ Stiles: ["Stile R", "Stile L"] }, "Rail", "Shelf"]);
    ok(
      store.dispatch(createAssembly, {
        items: [{ kind: "asm", id: "s" }, ref("Rail")],
        name: "Door",
        id: "d",
      }),
      "g",
    );
    expect(tree(store.current())).toEqual([
      { Door: [{ Stiles: ["Stile R", "Stile L"] }, "Rail"] },
      "Shelf",
    ]);
    expect(treeOrder(store.current()).map((i) => store.current().instances[i]?.name)).toEqual([
      "Stile R",
      "Stile L",
      "Rail",
      "Shelf",
    ]);
    ok(store.dispatch(dissolveAssembly, { asm: "s" }), "ungroup");
    expect(tree(store.current())).toEqual([{ Door: ["Stile R", "Stile L", "Rail"] }, "Shelf"]);
    store.undo();
    expect(tree(store.current())).toEqual([
      { Door: [{ Stiles: ["Stile R", "Stile L"] }, "Rail"] },
      "Shelf",
    ]);
  });

  test("drag and drop: into an assembly, before an item, to the top; never into itself", () => {
    const { store, ref } = setup();
    ok(
      store.dispatch(createAssembly, {
        items: [ref("Stile L"), ref("Stile R"), ref("Rail")],
        name: "Door",
        id: "d",
      }),
      "g",
    );
    ok(
      store.dispatch(moveItems, { items: [ref("Shelf")], into: "d", before: ref("Rail") }),
      "into",
    );
    expect(tree(store.current())).toEqual([{ Door: ["Stile L", "Stile R", "Shelf", "Rail"] }]);
    ok(store.dispatch(moveItems, { items: [ref("Shelf")], into: null }), "out");
    expect(tree(store.current())).toEqual([{ Door: ["Stile L", "Stile R", "Rail"] }, "Shelf"]);
    ok(store.dispatch(createAssembly, { items: [ref("Rail")], name: "Inner", id: "i" }), "g");
    const r = store.dispatch(moveItems, { items: [{ kind: "asm", id: "d" }], into: "i" });
    expect(r).toMatchObject({ ok: false, error: "An assembly can't go inside itself." });
  });

  test("rename, explode spacing, delete with its parts; deleting every part removes it", () => {
    const { store, ref } = setup();
    ok(
      store.dispatch(createAssembly, {
        items: [ref("Stile L"), ref("Stile R")],
        name: "Door",
        id: "d",
      }),
      "g",
    );
    expect(store.dispatch(updateAssembly, { asm: "d", changes: { name: " " } }).ok).toBe(false);
    ok(
      store.dispatch(updateAssembly, {
        asm: "d",
        changes: { name: "Left door", explode: { factor: 0 } },
      }),
      "u",
    );
    expect(store.current().assemblies.d).toMatchObject({
      name: "Left door",
      explode: { factor: 0 },
    });
    ok(store.dispatch(deleteAssembly, { asm: "d" }), "del");
    expect(tree(store.current())).toEqual(["Rail", "Shelf"]);
    store.undo();
    ok(store.dispatch(deleteParts, { insts: [ref("Stile L").id, ref("Stile R").id] }), "del parts");
    expect(store.current().assemblies).toEqual({});
  });

  test("an assembly's explode factor scales how far its own parts spread [PROP-06]", () => {
    const { store, ref } = setup();
    ok(
      store.dispatch(createAssembly, {
        items: [ref("Stile L"), ref("Stile R")],
        name: "Door",
        id: "d",
      }),
      "g",
    );
    const spread = () => {
      const o = explodeOffsets(store.current(), 1);
      const a = o.get(ref("Stile L").id) ?? [0, 0, 0];
      const b = o.get(ref("Stile R").id) ?? [0, 0, 0];
      return b[0] - a[0];
    };
    expect(spread()).toBeGreaterThan(0);
    ok(store.dispatch(updateAssembly, { asm: "d", changes: { explode: { factor: 0 } } }), "u");
    expect(spread()).toBeCloseTo(0, 9);
  });

  test("copy and paste rebuild assemblies all of whose parts were copied", () => {
    const { store, ref } = setup();
    ok(
      store.dispatch(createAssembly, {
        items: [ref("Stile L"), ref("Stile R")],
        name: "Stiles",
        id: "s",
      }),
      "g",
    );
    ok(
      store.dispatch(createAssembly, {
        items: [{ kind: "asm", id: "s" }, ref("Rail")],
        name: "Door",
        id: "d",
      }),
      "g",
    );
    const m = store.current();
    expect(coveredAssemblies(m, [ref("Stile L").id, ref("Stile R").id])).toEqual(["s"]);
    expect(coveredAssemblies(m, instancesUnder(m, { kind: "asm", id: "d" }))).toEqual(["d"]);
    const clip = copyParts(m, instancesUnder(m, { kind: "asm", id: "d" }));
    if (!clip) throw new Error("no clip");
    expect(clip.assemblies?.map((a) => a.name).sort()).toEqual(["Door", "Stiles"]);
    const ids = Object.fromEntries(clipIds(clip).map((id) => [id, `n-${id}`]));
    ok(store.dispatch(pasteParts, { clip, offset: [0, 20, 0], ids }), "paste");
    expect(tree(store.current())).toEqual([
      { Door: [{ Stiles: ["Stile L", "Stile R"] }, "Rail"] },
      "Shelf",
      { "Door 2": [{ "Stiles 2": ["Stile L 2", "Stile R 2"] }, "Rail 2"] },
    ]);
  });

  test("a linked duplicate of a whole assembly is a new assembly; its joints are offered [DUP-11]", () => {
    const { store, ref } = setup();
    join(store, "butt", "Stile L", "Rail");
    ok(
      store.dispatch(createAssembly, {
        items: [ref("Stile L"), ref("Stile R"), ref("Rail")],
        name: "Door",
        id: "d",
      }),
      "g",
    );
    const m = store.current();
    const insts = instancesUnder(m, { kind: "asm", id: "d" });
    const ids = Object.fromEntries(insts.map((i) => [i, `c-${i}`]));
    ok(store.dispatch(duplicateLinked, { insts, transform: T(15), ids }), "dup");
    const after = store.current();
    expect(tree(after)).toEqual([
      { Door: ["Stile L", "Stile R", "Rail"] },
      { "Door 2": ["Stile L 2", "Stile R 2", "Rail 2"] },
      "Shelf",
    ]);
    expect(jointsToCopy(after, ids)).toHaveLength(1);
    // Linked: the copies share the definitions.
    expect(after.instances[`c-${ref("Rail").id}`]?.defId).toBe(
      after.instances[ref("Rail").id]?.defId,
    );
    expect(names(after, after.rootItems[1] as ItemRef)).toEqual([
      "Stile L 2",
      "Stile R 2",
      "Rail 2",
    ]);
  });

  test("duplicating some parts of an assembly keeps the copies in it", () => {
    const { store, ref } = setup();
    ok(
      store.dispatch(createAssembly, {
        items: [ref("Stile L"), ref("Stile R")],
        name: "Door",
        id: "d",
      }),
      "g",
    );
    ok(store.dispatch(duplicateLinked, { insts: [ref("Stile L").id], transform: T(1) }), "dup");
    expect(tree(store.current())).toEqual([
      { Door: ["Stile L", "Stile L 2", "Stile R"] },
      "Rail",
      "Shelf",
    ]);
  });
});
