import { describe, expect, test } from "bun:test";
import { createAssembly } from "../../src/commands/assemblyCommands.ts";
import { clipIds, clipRoots, copyParts, pasteParts } from "../../src/commands/clipboardCommands.ts";
import { applyJointPreset, setJointParam } from "../../src/commands/partCommands.ts";
import { createModelStore } from "../../src/commands/store.ts";
import { scaleParamLengths } from "../../src/joints/params.ts";
import { createEmptyModel } from "../../src/model/factory.ts";
import {
  insertOffset,
  libraryFile,
  parseLibraryFile,
  presetFromFamily,
  presetParams,
  uniqueLibraryName,
} from "../../src/model/library.ts";
import { modelBox } from "../../src/model/transforms.ts";
import type { JointFamily } from "../../src/model/types.ts";
import { FLAT, instId, ok, part } from "../fixtures/build.ts";

const family: JointFamily = {
  id: "f",
  type: "mortiseTenon",
  params: {
    thickness: { value: 0.25 },
    width: { auto: true },
    haunch: { value: true },
    length: { value: 1 },
  },
};

describe("joint presets [JOIN-11]", () => {
  test("a preset keeps only the pinned values", () => {
    const p = presetFromFamily(family, "Quarter tenon", "in", "p1");
    expect(p).toEqual({
      id: "p1",
      name: "Quarter tenon",
      type: "mortiseTenon",
      units: "in",
      params: { thickness: { value: 0.25 }, haunch: { value: true }, length: { value: 1 } },
    });
  });
  test("in a metric model its lengths convert; switches don't", () => {
    const p = presetFromFamily(family, "Q", "in", "p1");
    expect(presetParams(p, "mm")).toEqual({
      thickness: { value: 6.35 },
      haunch: { value: true },
      length: { value: 25.4 },
    });
    expect(presetParams(p, "in")).toEqual(p.params);
  });
  test("applying sets the pinned values, the rest automatic, and records the preset; an edit clears it", () => {
    const store = createModelStore(createEmptyModel({ units: "in" }));
    const m0 = store.current();
    store.reset({ ...m0, jointFamilies: { f: structuredClone(family) } });
    ok(
      store.dispatch(applyJointPreset, {
        family: "f",
        presetId: "p2",
        name: "Long",
        params: { length: { value: 2 } },
      }),
      "apply",
    );
    expect(store.current().jointFamilies.f).toEqual({
      id: "f",
      type: "mortiseTenon",
      params: {
        thickness: { auto: true },
        width: { auto: true },
        haunch: { auto: true },
        length: { value: 2 },
      },
      presetId: "p2",
    });
    ok(store.dispatch(setJointParam, { family: "f", key: "width", value: { value: 3 } }), "edit");
    expect(store.current().jointFamilies.f?.presetId).toBeUndefined();
  });
});

describe("saved assemblies [ORG-03, LIB-02]", () => {
  function door() {
    const store = createModelStore(createEmptyModel({ units: "in" }));
    part(store, "board", "Stile", [20, 2, 0.75], [0, 0, 0], FLAT);
    part(store, "board", "Rail", [10, 2, 0.75], [0, 5, 0], FLAT);
    const m = store.current();
    ok(
      store.dispatch(createAssembly, {
        items: [
          { kind: "inst", id: instId(m, "Stile") },
          { kind: "inst", id: instId(m, "Rail") },
        ],
        name: "Door",
        id: "door",
      }),
      "group",
    );
    return store;
  }

  test("a library file round-trips; other files are refused", () => {
    const store = door();
    const clip = copyParts(store.current(), Object.keys(store.current().instances));
    if (!clip) throw new Error("no clip");
    const text = libraryFile({
      assemblies: [{ id: "a", name: "Door", saved: "2026-12-23T00:00:00Z", clip }],
      presets: [presetFromFamily(family, "Q", "in", "p")],
    });
    const r = parseLibraryFile(text);
    expect(r.ok && r.assemblies[0]?.clip.assemblies?.[0]?.name).toBe("Door");
    expect(r.ok && r.presets[0]?.name).toBe("Q");
    expect(parseLibraryFile("{}")).toMatchObject({ ok: false });
    expect(parseLibraryFile("nope")).toMatchObject({ ok: false });
    expect(clipRoots(clip)).toEqual([{ kind: "asm", id: "door" }]);
  });

  test("inserting goes beside the model, on the floor, clear of it", () => {
    const store = door();
    const clip = copyParts(store.current(), Object.keys(store.current().instances));
    if (!clip) throw new Error("no clip");
    const offset = insertOffset(store.current(), clip);
    const before = modelBox(store.current(), Object.keys(store.current().instances));
    const ids = Object.fromEntries(clipIds(clip).map((id) => [id, `n${id}`]));
    ok(store.dispatch(pasteParts, { clip, offset, ids }), "paste");
    const m = store.current();
    const added = clip.instances.map((i) => ids[i.id] as string);
    const box = modelBox(m, added);
    expect(box.min.x).toBeCloseTo(before.max.x + 4, 9);
    expect(box.min.z).toBeCloseTo(0, 9);
    expect(m.rootItems.map((r) => m.assemblies[r.id]?.name)).toEqual(["Door", "Door 2"]);
  });

  test("names stay unique", () => {
    expect(uniqueLibraryName("Door", ["Door", "Door 2"])).toBe("Door 3");
    expect(uniqueLibraryName(" Drawer ", ["Door"])).toBe("Drawer");
  });
});

describe("joint parameters across units", () => {
  test("lengths convert; counts and switches don't", () => {
    const r = scaleParamLengths(
      "dowel",
      { count: { value: 3 }, diameter: { value: 0.5 }, x: { auto: true } },
      25.4,
    );
    expect(r).toEqual({ count: { value: 3 }, diameter: { value: 12.7 }, x: { auto: true } });
  });
});
