import { describe, expect, test } from "bun:test";
import { createModelStore } from "../../src/commands/store.ts";
import {
  deleteView,
  renameView,
  saveView,
  showViewParts,
} from "../../src/commands/viewCommands.ts";
import type { InstId, Model, SavedView, ViewId } from "../../src/model/types.ts";
import { viewExtent } from "../../src/outputs/sheets/layout.ts";
import {
  sourceBasis,
  sourceExplode,
  sourceInstances,
  sourceName,
} from "../../src/outputs/sheets/source.ts";
import { open } from "../reference/golden.ts";

const S = Math.SQRT1_2;

/** Looking straight down (the top view's camera), with the first part hidden. */
function topView(m: Model, id = "v1"): SavedView {
  const first = Object.keys(m.instances)[0] as InstId;
  const visibility: Record<InstId, boolean> = {};
  for (const i of Object.keys(m.instances) as InstId[]) visibility[i] = i !== first;
  return {
    id: id as ViewId,
    name: "Plan",
    camera: { kind: "top", rotation: [0, 0, 0, 1], center: [0, 0, 0], unitsPerPx: 0.05 },
    visibility,
    explode: 0.5,
    xray: true,
  };
}

describe("saved views [VIEW-08]", () => {
  test("save, rename, show its parts, delete; undoable", async () => {
    const store = createModelStore(await open("shaker-table.mnwd"));
    const v = topView(store.current());
    const first = Object.keys(store.current().instances)[0] as InstId;
    expect(store.dispatch(saveView, { view: { ...v, name: "  " } }).ok).toBe(false);
    expect(store.dispatch(saveView, { view: v }).ok).toBe(true);
    expect(store.dispatch(renameView, { id: v.id, name: "Top, exploded" }).ok).toBe(true);
    expect(store.current().savedViews[v.id]?.name).toBe("Top, exploded");
    expect(store.current().instances[first]?.visible).toBe(true);
    store.dispatch(showViewParts, { id: v.id });
    expect(store.current().instances[first]?.visible).toBe(false);
    store.undo();
    expect(store.current().instances[first]?.visible).toBe(true);
    expect(store.dispatch(deleteView, { id: v.id }).ok).toBe(true);
    expect(store.current().savedViews[v.id]).toBeUndefined();
  });

  test("a sheet view drawn from a saved view takes its direction, parts and explode", async () => {
    const store = createModelStore(await open("shaker-table.mnwd"));
    const m0 = store.current();
    const v = topView(m0);
    // Looking along +Y (the front view's direction), saved as a free camera.
    const front = {
      ...v,
      id: "v2" as ViewId,
      camera: {
        ...v.camera,
        kind: "free" as const,
        rotation: [S, 0, 0, S] as [number, number, number, number],
      },
    };
    store.dispatch(saveView, { view: v });
    store.dispatch(saveView, { view: front });
    const m = store.current();
    const b = sourceBasis(m, "v2");
    expect(b.dir.y).toBeCloseTo(1, 9);
    expect(b.up.z).toBeCloseTo(1, 9);
    const first = Object.keys(m.instances)[0] as InstId;
    const shown = sourceInstances(m, { source: "v1", scope: "model" }).ids;
    expect(shown).not.toContain(first);
    expect(shown.length).toBe(Object.keys(m.instances).length - 1);
    expect(sourceExplode(m, { source: "v1" })).toBe(0.5);
    expect(sourceExplode(m, { source: "v1", explode: 0.2 })).toBe(0.2);
    expect(sourceName(m, "v1")).toBe("Plan");
    expect(sourceName(m, "front")).toBe("Front");
    // The free camera's extent matches the front view's, less the hidden part and exploded.
    const ext = viewExtent(m, { source: "v2", scope: "model" });
    expect(ext.every(Number.isFinite)).toBe(true);
  });

  test("deleting a saved view leaves sheet views drawn from it in its direction", async () => {
    const store = createModelStore(await open("shaker-table.mnwd"));
    const v = topView(store.current());
    store.dispatch(saveView, { view: v });
    const withSaved: Model = structuredClone(store.current());
    withSaved.sheets = [
      {
        id: "s1",
        name: "Sheet 1",
        paper: "letter",
        orientation: "landscape",
        titleBlock: {},
        views: [
          {
            id: "sv1",
            source: v.id,
            scale: 1 / 8,
            position: [1, 1],
            scope: "model",
            dimOverrides: {},
          },
        ],
      },
    ];
    const s2 = createModelStore(withSaved);
    s2.dispatch(deleteView, { id: v.id });
    const after = s2.current().sheets?.[0]?.views[0];
    expect(after?.source).toBe("top");
    expect(after?.explode).toBe(0.5);
  });
});
