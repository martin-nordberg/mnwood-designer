import { describe, expect, test } from "bun:test";
import { demoTable } from "../../src/app/demo.ts";
import {
  clipIds,
  copyParts,
  deleteParts,
  parseClip,
  pasteParts,
} from "../../src/commands/clipboardCommands.ts";
import { updateInstances } from "../../src/commands/partCommands.ts";
import { createModelStore } from "../../src/commands/store.ts";
import { createEmptyModel } from "../../src/model/factory.ts";
import { integrityProblems } from "../../src/model/schema.ts";
import { worldBox } from "../../src/model/transforms.ts";
import type { Model } from "../../src/model/types.ts";

const byName = (m: Model, name: string) =>
  Object.values(m.instances).find((i) => i.name === name)?.id as string;
const box = (m: Model, id: string) => {
  const b = worldBox(m, id);
  const r = (v: number) => Math.round(v * 1e4) / 1e4 + 0;
  return [...b.min.toArray().map(r), ...b.max.toArray().map(r)];
};
let n = 0;
const fresh = (ids: string[]) => Object.fromEntries(ids.map((id) => [id, `new${++n}`]));

describe("copy and paste [SEL-21, FILE-11]", () => {
  test("four linked legs paste as a new linked group, moved, renamed, with new IDs", () => {
    const store = createModelStore(demoTable());
    const m = store.current();
    const legs = ["Leg 1", "Leg 2", "Leg 3", "Leg 4"].map((x) => byName(m, x));
    const clip = parseClip(JSON.stringify(copyParts(m, legs)));
    if (!clip) throw new Error("no clip");
    expect(clip.linkGroups).toHaveLength(1);
    const ids = fresh(clipIds(clip));
    expect(store.dispatch(pasteParts, { clip, offset: [30, 0, 0], ids }).ok).toBe(true);
    const after = store.current();
    expect(integrityProblems(after)).toEqual([]);
    expect(Object.keys(after.instances)).toHaveLength(12);
    const pasted = legs.map((id) => ids[id] as string);
    expect(pasted.map((id) => after.instances[id]?.name)).toEqual([
      "Leg 5",
      "Leg 6",
      "Leg 7",
      "Leg 8",
    ]);
    for (const [i, id] of legs.entries()) {
      const a = box(m, id);
      expect(box(after, pasted[i] as string)).toEqual(a.map((v, k) => (k % 3 === 0 ? v + 30 : v)));
    }
    // Still linked to each other, not to the originals.
    const g = after.instances[pasted[0] as string]?.link?.groupId;
    expect(g).toBeDefined();
    expect(pasted.every((id) => after.instances[id]?.link?.groupId === g)).toBe(true);
    expect(g).not.toBe(m.instances[legs[0] as string]?.link?.groupId);
  });

  test("one linked leg pastes as an ordinary part where it stood", () => {
    const store = createModelStore(demoTable());
    const m = store.current();
    const leg = byName(m, "Leg 3");
    const clip = copyParts(m, [leg]);
    if (!clip) throw new Error("no clip");
    expect(clip.linkGroups).toHaveLength(0);
    const ids = fresh(clipIds(clip));
    store.dispatch(pasteParts, { clip, offset: [0, 0, 0], ids });
    const pasted = store.current().instances[ids[leg] as string];
    expect(pasted?.link).toBeUndefined();
    expect(box(store.current(), pasted?.id as string)).toEqual(box(m, leg));
  });

  test("pasting inches into a metric model converts the sizes", () => {
    const m = demoTable();
    const clip = copyParts(m, [byName(m, "Top")]);
    if (!clip) throw new Error("no clip");
    const store = createModelStore(createEmptyModel({ units: "mm" }));
    const ids = fresh(clipIds(clip));
    store.dispatch(pasteParts, { clip, offset: [0, 0, 0], ids });
    const inst = store.current().instances[ids[byName(m, "Top")] as string];
    const def = inst && store.current().definitions[inst.defId];
    expect(def?.shape).toMatchObject({
      length: 22 * 25.4,
      width: 18 * 25.4,
      thickness: 0.75 * 25.4,
    });
    expect(inst?.placement.position[2]).toBeCloseTo(27.25 * 25.4, 9);
  });

  test("text that isn't ours is ignored", () => {
    expect(parseClip("hello")).toBeUndefined();
    expect(parseClip('{"format":"other"}')).toBeUndefined();
  });
});

describe("delete [SEL-21]", () => {
  test("deleting linked legs shrinks the group; the last one becomes ordinary in place", () => {
    const store = createModelStore(demoTable());
    const m = store.current();
    const legs = ["Leg 1", "Leg 2", "Leg 3", "Leg 4"].map((x) => byName(m, x));
    expect(store.dispatch(deleteParts, { insts: [legs[0] as string] }).ok).toBe(true);
    expect(Object.keys(store.current().linkGroups)).toHaveLength(1);
    store.dispatch(deleteParts, { insts: [legs[1] as string, legs[2] as string] });
    const after = store.current();
    expect(integrityProblems(after)).toEqual([]);
    expect(Object.keys(after.linkGroups)).toHaveLength(0);
    expect(after.instances[legs[3] as string]?.link).toBeUndefined();
    expect(box(after, legs[3] as string)).toEqual(box(m, legs[3] as string));
    expect(after.rootItems.some((r) => r.id === legs[0])).toBe(false);
  });

  test("unused definitions go; locked parts refuse [SEL-22]", () => {
    const store = createModelStore(demoTable());
    const m = store.current();
    const top = byName(m, "Top");
    const def = m.instances[top]?.defId as string;
    store.dispatch(deleteParts, { insts: [top] });
    expect(store.current().definitions[def]).toBeUndefined();
    const shelf = byName(m, "Shelf");
    store.dispatch(updateInstances, { insts: [shelf], changes: { locked: true } });
    expect(store.dispatch(deleteParts, { insts: [shelf] })).toMatchObject({
      ok: false,
      error: "Shelf is locked.",
    });
  });
});
