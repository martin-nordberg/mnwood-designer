import { describe, expect, test } from "bun:test";
import { demoTable } from "../../src/app/demo.ts";
import { addAnnotation, updateView } from "../../src/commands/sheetCommands.ts";
import { createModelStore } from "../../src/commands/store.ts";
import { autoDimensions } from "../../src/dims/auto.ts";
import { wrapFile } from "../../src/model/factory.ts";
import { formatForSettings } from "../../src/model/format.ts";
import { bodySize } from "../../src/model/transforms.ts";
import type { SheetView } from "../../src/model/types.ts";
import { manualValue, paperDims } from "../../src/outputs/sheets/dims.ts";
import { defaultSheets, sheetsOf } from "../../src/outputs/sheets/layout.ts";
import { decodeFile, encodeFile } from "../../src/persistence/codec.ts";

const viewOf = (id: string) => {
  const m = demoTable();
  const v = defaultSheets(m)
    .flatMap((s) => s.views)
    .find((x) => x.id === id);
  if (!v) throw new Error(id);
  return { m, v };
};

describe("dimensions in paper space [DIM-01, DIM-02]", () => {
  test("a standard view gets the model's auto dimensions, measured true to scale", () => {
    const { m, v } = viewOf("overall-front");
    const dims = paperDims(m, v);
    expect(dims.length).toBe(autoDimensions(m, "front").length);
    for (const d of dims) {
      const auto = autoDimensions(m, "front").find((x) => x.key === d.key);
      // Paper length / scale is the dimension's value.
      expect(manualValue(d.la, d.lb, v.scale)).toBeCloseTo(auto?.value ?? -1, 6);
      // Text reads left to right or bottom to top.
      expect(Math.abs(d.text.angle)).toBeLessThanOrEqual(90.001);
    }
  });

  test("iso and exploded views get none", () => {
    const { m, v } = viewOf("overall-iso");
    expect(paperDims(m, v)).toEqual([]);
    const front = viewOf("overall-front").v;
    expect(paperDims(m, { ...front, explode: 0.5 })).toEqual([]);
  });

  test("a detail view dimensions the part's own L, W and T", () => {
    const m = demoTable();
    const details = defaultSheets(m).filter((s) => s.id.startsWith("detail-"));
    const def = Object.values(m.instances).find((i) => i.name === "Top")?.defId;
    const top = details
      .flatMap((s) => s.views)
      .find((x) => x.source === "front" && x.scope === def);
    if (!top || !def) throw new Error("no detail of the top");
    const d = m.definitions[def];
    if (!d) throw new Error("no definition");
    const [L, , T] = bodySize(d);
    const values = paperDims(m, top).map((x) => x.label);
    expect(values).toContain(formatForSettings(L, m.settings));
    expect(values).toContain(formatForSettings(T, m.settings));
  });

  test("deleting and moving follow the view's overrides [DIM-03, DIM-07]", () => {
    const { m, v } = viewOf("overall-front");
    const [first, second] = paperDims(m, v);
    if (!first || !second) throw new Error("too few");
    const edited: SheetView = {
      ...v,
      dimOverrides: { [first.key]: { deleted: true }, [second.key]: { offset: [0.5, 0] } },
    };
    const after = paperDims(m, edited);
    expect(after.map((d) => d.key)).not.toContain(first.key);
    const moved = after.find((d) => d.key === second.key);
    if (!moved) throw new Error("missing");
    expect(Math.hypot(moved.la[0] - second.la[0], moved.la[1] - second.la[1])).toBeCloseTo(0.5, 6);
  });
});

describe("manual dimensions and notes [DIM-11, DIM-12]", () => {
  test("added on a sheet, undoable, saved in the file", async () => {
    const store = createModelStore(demoTable());
    store.dispatch(addAnnotation, {
      sheet: "overall",
      annotation: {
        id: "d1",
        kind: "dim",
        view: "overall-front",
        a: [0, 0],
        b: [0.5, 0],
        offset: 0.3,
      },
    });
    store.dispatch(addAnnotation, {
      sheet: "overall",
      annotation: {
        id: "n1",
        kind: "note",
        at: [1, 1],
        text: "Ease all edges\nOil finish",
        leader: [2, 2],
      },
    });
    const v = sheetsOf(store.current())[0]?.views.find((x) => x.id === "overall-front");
    expect(manualValue([0, 0], [0.5, 0], v?.scale ?? 0)).toBeCloseTo(0.5 / (v?.scale ?? 1), 9);
    store.dispatch(updateView, {
      sheet: "overall",
      view: "overall-front",
      changes: { dimOverrides: {} },
    });
    const back = await decodeFile(await encodeFile(wrapFile(store.current()), false));
    if (!back.ok) throw new Error(back.message);
    expect(back.file.model.sheets?.[0]?.annotations).toHaveLength(2);
    store.undo();
    store.undo();
    expect(store.current().sheets?.[0]?.annotations).toHaveLength(1);
  });
});
