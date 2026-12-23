import { describe, expect, test } from "bun:test";
import { demoTable } from "../../src/app/demo.ts";
import { restoreDims, setDimOverride } from "../../src/commands/dimCommands.ts";
import { createModelStore } from "../../src/commands/store.ts";

describe("dimension overrides [DIM-03, DIM-07, DIM-08]", () => {
  test("set, delete, restore by part and restore all", () => {
    const store = createModelStore(demoTable());
    store.dispatch(setDimOverride, { key: "size:defA:L:front", override: { offset: [1, 0] } });
    store.dispatch(setDimOverride, { key: "gap:i1|i2:x:front", override: { deleted: true } });
    store.dispatch(setDimOverride, { key: "overall:x:top", override: { deleted: true } });
    expect(Object.keys(store.current().dimensions.overrides)).toHaveLength(3);
    // By part: matches either side of a gap.
    expect(store.dispatch(restoreDims, { match: ["i2"] }).ok).toBe(true);
    expect(Object.keys(store.current().dimensions.overrides).sort()).toEqual([
      "overall:x:top",
      "size:defA:L:front",
    ]);
    // By view.
    store.dispatch(restoreDims, { match: ["top"] });
    expect(Object.keys(store.current().dimensions.overrides)).toEqual(["size:defA:L:front"]);
    // Nothing to restore for an unrelated part.
    expect(store.dispatch(restoreDims, { match: ["zzz"] }).ok).toBe(false);
    store.dispatch(restoreDims, { match: [] });
    expect(store.current().dimensions.overrides).toEqual({});
    store.undo();
    expect(Object.keys(store.current().dimensions.overrides)).toEqual(["size:defA:L:front"]);
  });
});
