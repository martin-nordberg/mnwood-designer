import { describe, expect, test } from "bun:test";
import { demoTable } from "../../src/app/demo.ts";
import { resetSheets, updateSheet, updateView } from "../../src/commands/sheetCommands.ts";
import { createModelStore } from "../../src/commands/store.ts";
import { wrapFile } from "../../src/model/factory.ts";
import type { SheetView } from "../../src/model/types.ts";
import { cutList } from "../../src/outputs/cutlist.ts";
import { partsTableRows, titleBlockRows } from "../../src/outputs/sheets/blocks.ts";
import {
  defaultSheets,
  STANDARD_SCALES,
  scaleLabel,
  sheetRegions,
  sheetsOf,
  viewExtent,
} from "../../src/outputs/sheets/layout.ts";
import { paperSize } from "../../src/outputs/sheets/paper.ts";
import { decodeFile, encodeFile } from "../../src/persistence/codec.ts";
import { buildBookcase } from "../fixtures/bookcase.ts";

const bookcase = () => buildBookcase().current();

/** A view's box on paper. */
function box(model: ReturnType<typeof demoTable>, v: SheetView) {
  const e = viewExtent(model, v);
  const w = (e[2] - e[0]) * v.scale;
  const h = (e[3] - e[1]) * v.scale;
  return [
    v.position[0] - w / 2,
    v.position[1] - h / 2,
    v.position[0] + w / 2,
    v.position[1] + h / 2,
  ];
}

describe("paper [OUT-04]", () => {
  test("sizes by orientation, in the model's units", () => {
    expect(paperSize({ paper: "letter", orientation: "landscape" }, "in")).toEqual([11, 8.5]);
    expect(paperSize({ paper: "a4", orientation: "portrait" }, "mm").map(Math.round)).toEqual([
      210, 297,
    ]);
    expect(scaleLabel(1 / 8)).toBe("1:8");
    expect(scaleLabel(1)).toBe("1:1");
  });
});

describe("default sheet set [OUT-01, design §13.4]", () => {
  test("overall: front, top, right and iso, third-angle, in the view area, at a standard scale", () => {
    const m = demoTable();
    const [overall] = defaultSheets(m);
    if (!overall) throw new Error("no sheets");
    expect(overall.partsTable).toBe(true);
    const by = Object.fromEntries(overall.views.map((v) => [v.source, v]));
    expect(Object.keys(by).sort()).toEqual(["front", "iso", "right", "top"]);
    const [front, top, right] = [by.front, by.top, by.right] as [SheetView, SheetView, SheetView];
    expect(STANDARD_SCALES.in).toContain(front.scale);
    expect(top.scale).toBe(front.scale);
    // Third angle: top above the front, right beside it.
    expect(top.position[0]).toBeCloseTo(front.position[0], 9);
    expect(top.position[1]).toBeLessThan(front.position[1]);
    expect(right.position[1]).toBeCloseTo(front.position[1], 9);
    expect(right.position[0]).toBeGreaterThan(front.position[0]);
    const [ax, ay, aw, ah] = sheetRegions(overall, "in").area;
    for (const v of overall.views) {
      const b = box(m, v);
      expect(b[0]).toBeGreaterThanOrEqual(ax - 1e-6);
      expect(b[1]).toBeGreaterThanOrEqual(ay - 1e-6);
      expect(b[2]).toBeLessThanOrEqual(ax + aw + 1e-6);
      expect(b[3]).toBeLessThanOrEqual(ay + ah + 1e-6);
    }
    // Views don't overlap.
    const boxes = overall.views.map((v) => box(m, v));
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i] as number[];
        const b = boxes[j] as number[];
        const apart =
          (a[2] as number) <= (b[0] as number) ||
          (b[2] as number) <= (a[0] as number) ||
          (a[3] as number) <= (b[1] as number) ||
          (b[3] as number) <= (a[1] as number);
        expect(apart).toBe(true);
      }
  });

  test("details: three views of each unique part, up to four to a sheet", () => {
    const m = bookcase();
    const sheets = defaultSheets(m);
    const parts = cutList(m).filter((r) => r.kind === "part").length;
    const details = sheets.filter((s) => s.id.startsWith("detail-"));
    expect(details.length).toBeGreaterThanOrEqual(Math.ceil(parts / 4));
    expect(details.flatMap((s) => s.views)).toHaveLength(parts * 3);
    for (const s of details) expect(s.views.length).toBeLessThanOrEqual(12);
  });

  test("a part with joinery gets room: 1:4 or larger, or a full-width row [OUT-03]", () => {
    const m = bookcase();
    const details = defaultSheets(m).filter((s) => s.id.startsWith("detail-"));
    const jointed = new Set(
      Object.values(m.joints).flatMap((j) =>
        [j.host.inst, j.guest.inst].map((i) => m.instances[i]?.defId),
      ),
    );
    // 1:4 or larger; or else a full-width half sheet or a whole one (a long part can't do
    // better), shared with one other part at most.
    for (const s of details)
      for (const v of s.views)
        if (jointed.has(v.scope) && v.scale < 1 / 4) expect(s.views.length).toBeLessThanOrEqual(6);
  });

  test("an empty model has no sheets", () => {
    const m = demoTable();
    expect(defaultSheets({ ...m, instances: {} })).toEqual([]);
  });
});

describe("sheet edits [OUT-01]", () => {
  test("the first edit stores the defaults; reset follows the model again; undo works", () => {
    const store = createModelStore(demoTable());
    expect(store.current().sheets).toBeNull();
    const defaults = sheetsOf(store.current());
    const v = defaults[0]?.views[0] as SheetView;
    store.dispatch(updateView, { sheet: "overall", view: v.id, changes: { position: [3, 3] } });
    const stored = store.current().sheets;
    expect(stored).toHaveLength(defaults.length);
    expect(stored?.[0]?.views[0]?.position).toEqual([3, 3]);
    store.dispatch(updateSheet, { sheet: "overall", changes: { paper: "tabloid" } });
    expect(store.current().sheets?.[0]?.paper).toBe("tabloid");
    store.dispatch(resetSheets, {});
    expect(store.current().sheets).toBeNull();
    store.undo();
    expect(store.current().sheets?.[0]?.paper).toBe("tabloid");
  });

  test("stored sheets travel in the file", async () => {
    const store = createModelStore(demoTable());
    store.dispatch(updateSheet, {
      sheet: "overall",
      changes: { titleBlock: { drawnBy: "M" }, partsTable: false },
    });
    const v = sheetsOf(store.current())[0]?.views[3] as SheetView;
    store.dispatch(updateView, {
      sheet: "overall",
      view: v.id,
      changes: { explode: 0.5, hideHidden: true },
    });
    const back = await decodeFile(await encodeFile(wrapFile(store.current()), false));
    if (!back.ok) throw new Error(back.message);
    expect(back.file.model.sheets).toEqual(store.current().sheets);
  });
});

describe("title block and parts table [OUT-02]", () => {
  test("project, sheet n of N, scale, date, units", () => {
    const m = demoTable();
    const sheets = defaultSheets(m);
    const rows = titleBlockRows(
      m,
      sheets[0] as never,
      0,
      sheets.length,
      new Date("2026-03-04T12:00:00Z"),
    );
    const get = (l: string) => rows.find((r) => r.label === l)?.value;
    expect(get("Project")).toBe(m.meta.title);
    expect(get("Sheet")).toBe(`Overall (1 of ${sheets.length})`);
    expect(get("Scale")).toBe("As shown"); // the iso has its own scale
    expect(get("Date")).toBe("2026-03-04");
    expect(get("Units")).toBe("Inches");
  });

  test("the parts table lists the cut list", () => {
    const m = bookcase();
    const rows = partsTableRows(m);
    expect(rows.map((r) => r.label)).toEqual(cutList(m).map((r) => r.label));
    expect(rows[0]).toMatchObject({ qty: "2", size: "36 × 11 1/4 × 3/4" });
  });
});
