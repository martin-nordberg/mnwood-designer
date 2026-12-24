/**
 * Drawing sheets (design §13.3, §13.4) [OUT-01, OUT-02]: paper regions, view extents, standard
 * scales and the default sheet set. Paper coordinates are in the model's units with y down, from
 * the paper's top-left corner; a view's `position` is the center of its extent on the paper.
 */

import { type Box3, Matrix4, Vector3 } from "three";
import { explodeOffsets } from "../../model/explode.ts";
import { localBox, worldMatrix } from "../../model/transforms.ts";
import type {
  AsmId,
  DefId,
  InstId,
  ItemRef,
  Model,
  Sheet,
  SheetView,
  StandardViewName,
  Units,
  Vec2,
} from "../../model/types.ts";
import { cutList } from "../cutlist.ts";
import { paperDims } from "./dims.ts";
import { defaultPaper, paperSize } from "./paper.ts";
import { sourceBasis, sourceExplode, sourceInstances } from "./source.ts";

export type SheetSource = StandardViewName | "iso";

/** Standard drawing scales (design §13.4), largest first. */
export const STANDARD_SCALES: Record<Units, number[]> = {
  in: [1, 1 / 2, 1 / 4, 1 / 8, 1 / 12, 1 / 16, 1 / 24, 1 / 32],
  mm: [1, 1 / 2, 1 / 5, 1 / 10, 1 / 20, 1 / 25, 1 / 50],
};

/** "1:8", "1:1", "2:1". */
export function scaleLabel(scale: number): string {
  if (scale >= 1) return `${Math.round(scale * 100) / 100}:1`;
  return `1:${Math.round((1 / scale) * 100) / 100}`;
}

/** Inches to the model's units. */
const inch = (units: Units, x: number) => (units === "mm" ? x * 25.4 : x);

export interface Regions {
  paper: [number, number];
  /** The border: x, y, width, height. */
  border: [number, number, number, number];
  titleBlock: [number, number, number, number];
  partsTable?: [number, number, number, number];
  /** Where views go. */
  area: [number, number, number, number];
}

export function sheetRegions(
  sheet: Pick<Sheet, "paper" | "orientation" | "partsTable">,
  units: Units,
): Regions {
  const [W, H] = paperSize(sheet, units);
  const m = inch(units, 0.375);
  const border: Regions["border"] = [m, m, W - 2 * m, H - 2 * m];
  const tbW = Math.min(inch(units, 3.5), border[2] * 0.5);
  const tbH = inch(units, 1.1);
  const titleBlock: Regions["titleBlock"] = [W - m - tbW, H - m - tbH, tbW, tbH];
  const g = inch(units, 0.25);
  if (sheet.partsTable) {
    const partsTable: Regions["partsTable"] = [W - m - tbW, m, tbW, H - 2 * m - tbH];
    return {
      paper: [W, H],
      border,
      titleBlock,
      partsTable,
      area: [m + g, m + g, W - 2 * m - tbW - 2 * g, H - 2 * m - 2 * g],
    };
  }
  return {
    paper: [W, H],
    border,
    titleBlock,
    area: [m + g, m + g, W - 2 * m - 2 * g, H - 2 * m - tbH - 2 * g],
  };
}

/** The instances in a view's scope, and whether they're drawn in their own frame (a detail). */
export function scopeInstances(model: Model, scope: string): { ids: InstId[]; local: boolean } {
  if (scope === "model")
    return {
      ids: Object.keys(model.instances).filter((id) => model.instances[id]?.visible),
      local: false,
    };
  if (model.assemblies[scope]) {
    const walk = (items: ItemRef[]): InstId[] =>
      items.flatMap((i) =>
        i.kind === "inst" ? [i.id] : walk(model.assemblies[i.id]?.children ?? []),
      );
    return { ids: walk(model.assemblies[scope]?.children ?? []), local: false };
  }
  if (model.definitions[scope]) {
    const inst = Object.values(model.instances).find((i) => i.defId === scope);
    return { ids: inst ? [inst.id] : [], local: true };
  }
  return { ids: [], local: false };
}

/** A view's projected extent: [minX, minY, maxX, maxY] along the view's right and up. */
export function viewExtent(
  model: Model,
  view: Pick<SheetView, "source" | "scope" | "explode">,
): [number, number, number, number] {
  const b = sourceBasis(model, view.source ?? "front");
  const { ids, local } = sourceInstances(model, view);
  const explode = sourceExplode(model, view);
  const offsets = explode ? explodeOffsets(model, explode) : undefined;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const id of ids) {
    const inst = model.instances[id];
    const def = inst && model.definitions[inst.defId];
    if (!def) continue;
    const m = local ? new Matrix4() : worldMatrix(model, id);
    const o = offsets?.get(id);
    if (o && !local) m.premultiply(new Matrix4().makeTranslation(o[0], o[1], o[2]));
    const box: Box3 = localBox(def);
    for (const x of [box.min.x, box.max.x])
      for (const y of [box.min.y, box.max.y])
        for (const z of [box.min.z, box.max.z]) {
          const p = new Vector3(x, y, z).applyMatrix4(m);
          const px = p.dot(b.right);
          const py = p.dot(b.up);
          minX = Math.min(minX, px);
          maxX = Math.max(maxX, px);
          minY = Math.min(minY, py);
          maxY = Math.max(maxY, py);
        }
  }
  if (!Number.isFinite(minX)) return [0, 0, 0, 0];
  return [minX, minY, maxX, maxY];
}

const sizeOf = (e: [number, number, number, number]) => [e[2] - e[0], e[3] - e[1]] as const;

/** The largest standard scale at which `w × h` fits in `aw × ah`; the smallest if none does. */
export function fitScale(w: number, h: number, aw: number, ah: number, units: Units): number {
  const scales = STANDARD_SCALES[units];
  return (
    scales.find((s) => w * s <= aw + 1e-9 && h * s <= ah + 1e-9) ??
    (scales[scales.length - 1] as number)
  );
}

/**
 * Third-angle front, top and right views of a scope, plus an iso in the free corner, laid out
 * in `area` at a common fitted scale (the iso at its own).
 */
function threeViews(
  model: Model,
  idPrefix: string,
  scope: string,
  area: [number, number, number, number],
  options: { iso?: boolean; explodeIso?: number; dimRoom?: number } = {},
): SheetView[] {
  const units = model.settings.units;
  const gap = inch(units, options.dimRoom ?? 0.9); // room for dimensions between views
  // With extra room asked for, keep a third of a gap clear around the block too (dimensions stack
  // outward from the views on every side).
  const margin = options.dimRoom ? gap / 3 : 0;
  const ext = (source: SheetSource, explode?: number) =>
    viewExtent(model, { source, scope, explode });
  const [fw, fh] = sizeOf(ext("front"));
  const [, th] = sizeOf(ext("top"));
  const [rw] = sizeOf(ext("right"));
  const [ax, ay, aw, ah] = area;
  const isoRoom = options.iso ? 0.35 : 0;
  const s = fitScale(
    fw + rw * (1 + isoRoom),
    fh + th,
    aw - gap * (options.iso ? 2 : 1) - 2 * margin,
    ah - gap - 2 * margin,
    units,
  );
  const blockW = (fw + rw) * s + gap + 2 * margin;
  const blockH = (fh + th) * s + gap + 2 * margin;
  const left =
    ax + margin + Math.max(0, (aw - blockW - (options.iso ? rw * s * isoRoom + gap : 0)) / 2);
  const bottom = ay + ah - margin - Math.max(0, (ah - blockH) / 2);
  const view = (
    id: string,
    source: SheetSource,
    x: number,
    y: number,
    scale = s,
    explode?: number,
  ): SheetView => ({
    id: `${idPrefix}-${id}`,
    source,
    scale,
    position: [x, y] as Vec2,
    scope,
    dimOverrides: {},
    ...(explode ? { explode } : {}),
  });
  const front = view("front", "front", left + (fw * s) / 2, bottom - (fh * s) / 2);
  const top = view("top", "top", front.position[0], bottom - fh * s - gap - (th * s) / 2);
  const right = view("right", "right", left + fw * s + gap + (rw * s) / 2, front.position[1]);
  const out = [front, top, right];
  if (options.iso) {
    // The corner above the right view and beside the top view.
    const x0 = left + fw * s + gap;
    const y1 = bottom - fh * s - gap;
    const cw = ax + aw - x0;
    const ch = y1 - ay;
    const [iw, ih] = sizeOf(ext("iso", options.explodeIso));
    if (cw > 0 && ch > 0) {
      const is = fitScale(iw, ih, cw, ch, units);
      out.push(view("iso", "iso", x0 + cw / 2, ay + ch / 2, is, options.explodeIso));
    }
  }
  return out;
}

/** The default sheet set (design §13.4) [OUT-01]: overall, one per assembly, then details. */
export function defaultSheets(model: Model): Sheet[] {
  const units = model.settings.units;
  const paper = defaultPaper(units);
  const base = { paper, orientation: "landscape" as const, titleBlock: {} };
  const sheets: Sheet[] = [];
  if (!Object.keys(model.instances).length) return sheets;
  const overall: Sheet = { ...base, id: "overall", name: "Overall", partsTable: true, views: [] };
  overall.views = threeViews(model, "overall", "model", sheetRegions(overall, units).area, {
    iso: true,
  });
  sheets.push(overall);
  for (const asm of Object.values(model.assemblies)) {
    const ids = scopeInstances(model, asm.id).ids;
    if (ids.length < 2) continue;
    const hasJoints = Object.values(model.joints).some(
      (j) => ids.includes(j.host.inst) && ids.includes(j.guest.inst),
    );
    const sheet: Sheet = { ...base, id: `asm-${asm.id}`, name: asm.name, views: [] };
    sheet.views = threeViews(model, sheet.id, asm.id, sheetRegions(sheet, units).area, {
      iso: true,
      explodeIso: hasJoints ? 0.6 : undefined,
    });
    sheets.push(sheet);
  }
  // Details: one block per unique part, four to a sheet, in cut-list order [OUT-03].
  const defs: DefId[] = [];
  for (const row of cutList(model)) {
    if (row.kind !== "part") continue;
    const def = model.instances[row.insts[0] ?? ""]?.defId;
    if (def && !defs.includes(def)) defs.push(def);
  }
  // A part with joinery gets the smallest cell (a quarter, a full-width half, or the whole
  // sheet) that draws it at 1:4 (1:5 metric) or larger, so its joint dimensions stay legible.
  const area0 = sheetRegions(base, units).area;
  const [ax, ay, aw, ah] = area0;
  const minScale = units === "in" ? 1 / 4 : 1 / 5;
  const jointed = (def: DefId) =>
    Object.values(model.joints).some(
      (j) =>
        model.instances[j.host.inst]?.defId === def || model.instances[j.guest.inst]?.defId === def,
    );
  // Joint dimensions stack more rows around a part: leave them more room.
  const room = (def: DefId) => ({ dimRoom: jointed(def) ? 1.2 : 0.9 });
  const cellScale = (def: DefId, cw: number, ch: number) =>
    threeViews(model, "probe", def, [0, 0, cw, ch], room(def))[0]?.scale ?? 1;
  const need = (def: DefId): 1 | 2 | 4 => {
    if (!jointed(def) || cellScale(def, aw / 2, ah / 2) >= minScale - 1e-9) return 1;
    if (cellScale(def, aw, ah / 2) >= minScale - 1e-9) return 2;
    return cellScale(def, aw, ah) > cellScale(def, aw, ah / 2) + 1e-9 ? 4 : 2;
  };
  type Row = { half: boolean; defs: DefId[] };
  const pages: Row[][] = [];
  let page: Row[] = [];
  const newPage = () => {
    if (page.length) pages.push(page);
    page = [];
  };
  for (const def of defs) {
    const n = need(def);
    const last = page[page.length - 1];
    if (n === 1) {
      if (last && !last.half && last.defs.length === 1) last.defs.push(def);
      else {
        if (page.length >= 2) newPage();
        page.push({ half: false, defs: [def] });
      }
    } else if (n === 2) {
      if (page.length >= 2) newPage();
      page.push({ half: true, defs: [def] });
    } else {
      newPage();
      page.push({ half: true, defs: [def] }, { half: true, defs: [] });
      newPage();
    }
  }
  newPage();
  pages.forEach((rows, p) => {
    const sheet: Sheet = { ...base, id: `detail-${p + 1}`, name: `Details ${p + 1}`, views: [] };
    const whole = rows.length === 2 && rows[1]?.defs.length === 0;
    const rowH = whole ? ah : ah / 2;
    rows.forEach((row, r) => {
      row.defs.forEach((def, k) => {
        const cw = row.half ? aw : aw / 2;
        const cell: [number, number, number, number] = [ax + k * cw, ay + r * rowH, cw, rowH];
        const views = threeViews(model, `${sheet.id}-${def}`, def, cell, room(def));
        sheet.views.push(...keepInside(model, views, cell));
      });
    });
    sheets.push(sheet);
  });
  return sheets;
}

/**
 * Shift a block of views so the views and their dimensions lie inside `cell` (or centered on
 * it, when they're bigger): dimensions stack outward by an amount only known once laid out.
 */
function keepInside(
  model: Model,
  views: SheetView[],
  cell: [number, number, number, number],
): SheetView[] {
  const lo = [Infinity, Infinity];
  const hi = [-Infinity, -Infinity];
  const add = (x: number, y: number) => {
    lo[0] = Math.min(lo[0] ?? 0, x);
    lo[1] = Math.min(lo[1] ?? 0, y);
    hi[0] = Math.max(hi[0] ?? 0, x);
    hi[1] = Math.max(hi[1] ?? 0, y);
  };
  const text = inch(model.settings.units, 0.15);
  for (const v of views) {
    const e = viewExtent(model, v);
    const w = ((e[2] - e[0]) * v.scale) / 2;
    const h = ((e[3] - e[1]) * v.scale) / 2;
    add(v.position[0] - w, v.position[1] - h);
    add(v.position[0] + w, v.position[1] + h);
    for (const d of paperDims(model, v)) {
      for (const p of [d.la, d.lb]) add(p[0], p[1]);
      add(d.text.x - text, d.text.y - text);
      add(d.text.x + text, d.text.y + text);
    }
  }
  const shift = (k: 0 | 1) => {
    const start = cell[k];
    const size = cell[k + 2] ?? 0;
    const a = lo[k] ?? 0;
    const b = hi[k] ?? 0;
    if (b - a > size) return start + (size - (b - a)) / 2 - a;
    if (a < start) return start - a;
    if (b > start + size) return start + size - b;
    return 0;
  };
  const dx = shift(0);
  const dy = shift(1);
  if (!dx && !dy) return views;
  return views.map((v) => ({ ...v, position: [v.position[0] + dx, v.position[1] + dy] as Vec2 }));
}

/** The model's sheets: its own, or the default set until it has any [OUT-01]. */
export function sheetsOf(model: Model): Sheet[] {
  return model.sheets ?? defaultSheets(model);
}

/** A detail view's caption: the cut-list label and part name, e.g. "A — Leg (4)". */
export function detailCaption(model: Model, defId: DefId): string | undefined {
  const row = cutList(model).find(
    (r) => r.kind === "part" && r.insts.some((i) => model.instances[i]?.defId === defId),
  );
  if (!row) return undefined;
  return `${row.label} — ${row.name}${row.qty > 1 ? ` (${row.qty})` : ""}`;
}

export const isAsm = (model: Model, scope: string): scope is AsmId => !!model.assemblies[scope];
