/**
 * Drawing primitives for vector export (design §13.3) [OUT-20]: a sheet or a single view as
 * polylines, filled triangles (arrowheads), circles and text, in paper units with y down. The
 * geometry follows the sheet SVG (`ui/sheets/SheetSvg.tsx`), so a DXF matches the printed sheet.
 */

import { formatForSettings } from "../../model/format.ts";
import type { Model, Sheet, SheetView, Vec2 } from "../../model/types.ts";
import type { ViewLines } from "../drawing/hlr.ts";
import { partsTableRows, titleBlockRows } from "./blocks.ts";
import { manualValue, type PaperDim, paperDims } from "./dims.ts";
import { detailCaption, sheetRegions, viewExtent } from "./layout.ts";

export type Layer = "VISIBLE" | "HIDDEN" | "DIM" | "TEXT";

export type Prim =
  | { kind: "poly"; layer: Layer; points: Vec2[]; closed?: boolean }
  | { kind: "tri"; layer: Layer; points: [Vec2, Vec2, Vec2] }
  | { kind: "circle"; layer: Layer; center: Vec2; r: number }
  | {
      kind: "text";
      layer: Layer;
      at: Vec2;
      height: number;
      text: string;
      /** Degrees, clockwise on paper (as SVG's rotate). */
      angle: number;
      align: "start" | "middle";
    };

/** Text heights and spacing, in inches; scaled for metric paper. */
export function paperMetrics(units: Model["settings"]["units"]) {
  const k = units === "mm" ? 25.4 : 1;
  return { k, text: 0.11 * k, small: 0.085 * k, pad: 0.06 * k };
}

function rect(layer: Layer, x: number, y: number, w: number, h: number): Prim {
  return {
    kind: "poly",
    layer,
    points: [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ],
    closed: true,
  };
}

/** View coordinates → paper, as `viewTransform` in the sheet SVG. */
function toPaper(model: Model, v: SheetView) {
  const e = viewExtent(model, v);
  return (x: number, y: number): Vec2 => [
    v.position[0] + (x - (e[0] + e[2]) / 2) * v.scale,
    v.position[1] - (y - (e[1] + e[3]) / 2) * v.scale,
  ];
}

/** A dimension: extension lines, the dimension line, arrowheads and the text. */
export function dimPrims(
  d: Pick<PaperDim, "a" | "b" | "la" | "lb" | "text" | "label">,
  units: Model["settings"]["units"],
): Prim[] {
  const { k, text } = paperMetrics(units);
  const out: Prim[] = [];
  const ext = (from: Vec2, to: Vec2) => {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-9) return;
    const ux = dx / len;
    const uy = dy / len;
    out.push({
      kind: "poly",
      layer: "DIM",
      points: [
        [from[0] + ux * 0.04 * k, from[1] + uy * 0.04 * k],
        [to[0] + ux * 0.06 * k, to[1] + uy * 0.06 * k],
      ],
    });
  };
  ext(d.a, d.la);
  ext(d.b, d.lb);
  out.push({ kind: "poly", layer: "DIM", points: [d.la, d.lb] });
  const arrow = (tip: Vec2, from: Vec2) => {
    const len = Math.hypot(tip[0] - from[0], tip[1] - from[1]) || 1;
    const ux = (tip[0] - from[0]) / len;
    const uy = (tip[1] - from[1]) / len;
    const l = 0.09 * k;
    const w = 0.03 * k;
    out.push({
      kind: "tri",
      layer: "DIM",
      points: [
        tip,
        [tip[0] - ux * l - uy * w, tip[1] - uy * l + ux * w],
        [tip[0] - ux * l + uy * w, tip[1] - uy * l - ux * w],
      ],
    });
  };
  arrow(d.la, d.lb);
  arrow(d.lb, d.la);
  out.push({
    kind: "text",
    layer: "DIM",
    at: [d.text.x, d.text.y],
    height: text,
    text: d.label,
    angle: d.text.angle,
    align: "middle",
  });
  return out;
}

/** A view's line work (and its dimensions), on paper. */
export function viewPrims(
  model: Model,
  v: SheetView,
  lines: ViewLines | undefined,
  options: { dims?: boolean } = {},
): Prim[] {
  const out: Prim[] = [];
  const t = toPaper(model, v);
  for (const pl of lines?.lines ?? []) {
    if (!pl.visible && v.hideHidden) continue;
    const points: Vec2[] = [];
    for (let i = 0; i + 1 < pl.points.length; i += 2)
      points.push(t(pl.points[i] ?? 0, pl.points[i + 1] ?? 0));
    if (points.length > 1)
      out.push({ kind: "poly", layer: pl.visible ? "VISIBLE" : "HIDDEN", points });
  }
  if (options.dims !== false)
    for (const d of paperDims(model, v)) out.push(...dimPrims(d, model.settings.units));
  return out;
}

/** A whole sheet: border, views, dimensions, annotations, title block and parts table. */
export function sheetPrims(
  model: Model,
  sheet: Sheet,
  index: number,
  count: number,
  linesOf: (v: SheetView) => ViewLines | undefined,
  today = new Date(),
): Prim[] {
  const units = model.settings.units;
  const m = paperMetrics(units);
  const r = sheetRegions(sheet, units);
  const out: Prim[] = [rect("VISIBLE", ...r.border)];

  for (const v of sheet.views) {
    out.push(...viewPrims(model, v, linesOf(v)));
    if (model.definitions[v.scope] && v.source === "front") {
      const e = viewExtent(model, v);
      const h = (e[3] - e[1]) * v.scale;
      out.push({
        kind: "text",
        layer: "TEXT",
        at: [v.position[0], v.position[1] + h / 2 + m.text * 2.6],
        height: m.text,
        text: detailCaption(model, v.scope) ?? "",
        angle: 0,
        align: "middle",
      });
    }
  }

  for (const a of sheet.annotations ?? []) {
    if (a.kind === "dim") {
      const v = sheet.views.find((x) => x.id === a.view);
      const o = v?.position ?? [0, 0];
      const pa: Vec2 = [o[0] + a.a[0], o[1] + a.a[1]];
      const pb: Vec2 = [o[0] + a.b[0], o[1] + a.b[1]];
      const len = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]) || 1;
      const n: Vec2 = [-(pb[1] - pa[1]) / len, (pb[0] - pa[0]) / len];
      const la: Vec2 = [pa[0] + n[0] * a.offset, pa[1] + n[1] * a.offset];
      const lb: Vec2 = [pb[0] + n[0] * a.offset, pb[1] + n[1] * a.offset];
      let angle = (Math.atan2(lb[1] - la[1], lb[0] - la[0]) * 180) / Math.PI;
      if (angle > 90.001) angle -= 180;
      if (angle <= -90.001) angle += 180;
      const rad = (angle * Math.PI) / 180;
      const s = m.text * 0.45;
      out.push(
        ...dimPrims(
          {
            a: pa,
            b: pb,
            la,
            lb,
            text: {
              x: (la[0] + lb[0]) / 2 + Math.sin(rad) * s,
              y: (la[1] + lb[1]) / 2 - Math.cos(rad) * s,
              angle,
            },
            label: formatForSettings(manualValue(a.a, a.b, v?.scale ?? 1), model.settings),
          },
          units,
        ),
      );
    } else {
      if (a.leader) {
        out.push({
          kind: "poly",
          layer: "DIM",
          points: [[a.at[0], a.at[1] - m.text * 0.35], a.leader],
        });
        out.push({ kind: "circle", layer: "DIM", center: a.leader, r: m.text * 0.22 });
      }
      a.text.split("\n").forEach((line, i) => {
        out.push({
          kind: "text",
          layer: "TEXT",
          at: [a.at[0], a.at[1] + i * m.text * 1.3],
          height: m.text,
          text: line,
          angle: 0,
          align: "start",
        });
      });
    }
  }

  // Title block.
  const tb = r.titleBlock;
  const rows = titleBlockRows(model, sheet, index, count, today);
  const rowH = tb[3] / rows.length;
  out.push(rect("VISIBLE", ...tb));
  rows.forEach((row, i) => {
    const y = tb[1] + i * rowH;
    if (i > 0)
      out.push({
        kind: "poly",
        layer: "VISIBLE",
        points: [
          [tb[0], y],
          [tb[0] + tb[2], y],
        ],
      });
    const base = tb[1] + (i + 0.7) * rowH;
    out.push({
      kind: "text",
      layer: "TEXT",
      at: [tb[0] + m.pad, base],
      height: m.small,
      text: row.label,
      angle: 0,
      align: "start",
    });
    if (row.value)
      out.push({
        kind: "text",
        layer: "TEXT",
        at: [tb[0] + tb[2] * 0.3, base],
        height: m.small,
        text: row.value,
        angle: 0,
        align: "start",
      });
  });

  // Parts table.
  if (r.partsTable) {
    const [x, y, w, h] = r.partsTable;
    const all = partsTableRows(model);
    const rh = m.small * 1.8;
    const fit = Math.max(0, Math.floor(h / rh) - 2);
    const cols = [x + m.pad, x + w * 0.1, x + w * 0.5, x + w * 0.58, x + w * 0.85];
    const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
    const cell = (text: string, c: number, yy: number) => {
      out.push({
        kind: "text",
        layer: "TEXT",
        at: [cols[c] ?? x, yy],
        height: m.small,
        text,
        angle: 0,
        align: "start",
      });
    };
    out.push(rect("VISIBLE", x, y, w, h));
    ["", "Part", "Qty", "Size (L × W × T)", "Material"].forEach((t, c) => {
      if (t) cell(t, c, y + rh * 0.75);
    });
    out.push({
      kind: "poly",
      layer: "VISIBLE",
      points: [
        [x, y + rh],
        [x + w, y + rh],
      ],
    });
    all.slice(0, fit).forEach((row, i) => {
      [row.label, row.name, row.qty, row.size, row.material].forEach((t, c) => {
        cell(clip(t, c === 1 ? 24 : c === 4 ? 14 : 40), c, y + rh * (i + 1.75));
      });
    });
    if (all.length > fit)
      cell(`… ${all.length - fit} more (see the cut list)`, 0, y + rh * (fit + 1.75));
  }
  return out;
}

/** The bounding box of primitives (text by its insertion point). */
export function primBounds(prims: readonly Prim[]): [number, number, number, number] {
  let b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  const add = ([x, y]: Vec2) => {
    b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)];
  };
  for (const p of prims) {
    if (p.kind === "text") add(p.at);
    else if (p.kind === "circle") {
      add([p.center[0] - p.r, p.center[1] - p.r]);
      add([p.center[0] + p.r, p.center[1] + p.r]);
    } else p.points.forEach(add);
  }
  return Number.isFinite(b[0]) ? b : [0, 0, 0, 0];
}
